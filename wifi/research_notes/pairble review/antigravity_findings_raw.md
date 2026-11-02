<!-- Raw output of the Antigravity (Gemini, model gemini-4-argon-high) review, 2026-10-27, as returned; file:// links stripped. Its input was cut off at packages/core/src/proto/messages.ts:277, so the web app, CLI and csp.mjs were not seen by it. Judged in ../../reports/pairble provisioning review.md; this file is the record, not the conclusions. -->

# Security Review Report: `pairble`

> **Scope note:** The prompt input was truncated (`<truncated 28683 bytes>`) at `pairble/packages/core/src/proto/messages.ts:277`. All firmware C files, `arduino/build.sh`, `security1.ts`, `session.ts`, and `messages.ts` (lines 1–277) were reviewed in full from the inlined text without running commands or reading external files.

---

## Part 1: Confirmed from Code

### [HIGH-1] Active Rogue BLE Device / MitM Recovers PoP Offline (~10,000× Faster Than WPA2-PSK)
- **File:** `pairble/packages/core/src/crypto/security1.ts:134-148`, `pairble/components/pairble/src/pairble.c:760-765`, `pairble/components/pairble/src/pairble_text.c:24-36`
- **Threat Model:** #1 (BLE attacker without PoP), #5 (Crypto weakness)
- **Severity:** High
- **Concrete Attack Scenario:**
  1. Protocomm Security 1 derives the session key without a PAKE or salted KDF:
     $$\text{sym\_key} = \text{X25519}(\text{priv}, \text{pub}) \oplus \text{SHA-256}(\text{pop})$$
  2. In `ProvisioningSession.establish()`, the client authenticates **first** by sending `SessionCmd1(clientVerify)` where:
     $$\text{clientVerify} = \text{devicePublicKey} \oplus \text{AES-256-ECB}(\text{sym\_key}, \text{deviceRandom}) \quad (\text{1st} + \text{2nd block})$$
  3. An attacker in radio range who knows only the public device name (broadcast in BLE advertisements or printed on the box) stands up a rogue BLE peripheral advertising `s_device_name` (or performs a BLE MitM). When the owner scans the QR code and initiates setup, the phone connects to the rogue peripheral and sends `clientPublicKey` and `clientVerify`.
  4. Because the rogue device chose its own X25519 private key, it knows `shared` and recovers the exact 32-byte keystream $\text{KS} = \text{clientVerify} \oplus \text{devicePublicKey}$.
  5. Unlike WPA2-PSK (which uses 4,096 iterations of PBKDF2-HMAC-SHA1 = 8,192 SHA-1 compressions per guess), testing a candidate `pop` against Security 1 costs **1 unsalted SHA-256 + 1 single block of AES-256-ECB** (~10,000× cheaper than WPA2).
  6. Furthermore, `pairble_valid_pop()` allows custom PoPs as short as 8 characters (`n < 8 || n > 63`). An 8-character alphanumeric PoP (~47.6 bits) or 8-character base32 PoP (40 bits) can be cracked offline from a single captured `SessionCmd1` in seconds to minutes on a single consumer GPU, after which the attacker can join the SoftAP or provision the real device onto their own network.
- **Suggested Fix:**
  - Migrate BLE provisioning from `NETWORK_PROV_SECURITY_1` to `NETWORK_PROV_SECURITY_2` (SRP6a PAKE + AES-256-GCM, supported natively by `espressif/network_provisioning`), which eliminates offline PoP guessing against a rogue peripheral/MitM and adds authenticated encryption.
  - If Security 1 must be retained for compatibility, enforce a minimum entropy/length of 12 random characters in `pairble_valid_pop()` (or warn loudly on `< 12` chars).

---

### [HIGH-2] Stored Working Wi-Fi Credentials Can Be Permanently Lost When Setup Closes or Fails Mid-Attempt
- **File:** `pairble/components/pairble/src/pairble.c:539-549`, `pairble/components/pairble/src/pairble.c:663-687`
- **Threat Model:** #6 (State-machine races / NVS `"prev"` backup vs. power cut)
- **Severity:** High
- **Concrete Failure Scenario:**
  There are three interacting bugs in how `s_stored` and NVS key `"prev"` are restored when reopened setup (`s_recovery == true`) fails or closes:
  1. **`restore_stored()` does not wait for `esp_wifi_disconnect()` to complete before calling `set_station(&s_stored, true)`:**
     In [`quiet_station()` (`pairble.c:878-891`)], the code explicitly polls `set_station()` for up to 1000 ms in 20 ms steps after `esp_wifi_disconnect()` because `esp_wifi_disconnect()` is asynchronous and `esp_wifi_set_config()` returns `ESP_ERR_WIFI_STATE` (`"sta is connecting"`) until the Wi-Fi task processes the disconnect.
     However, in [`restore_stored()` (`pairble.c:539-549`)]:
     ```c
     static bool restore_stored(void)
     {
         if (set_station(&s_stored, true) == ESP_OK) {
             return false;
         }
         /* "sta is connecting": one of our retries is in flight. */
         s_self_disconnect = true;
         esp_wifi_disconnect();
         set_station(&s_stored, true);
         return true;
     }
     ```
     When the first `set_station(&s_stored, true)` fails with `ESP_ERR_WIFI_STATE` (e.g., `s_window_timer` or `pairble_stop()` fires while a connection attempt is in flight), the second `set_station(&s_stored, true)` is called immediately on the next line without waiting, and its return value is ignored. If the Wi-Fi task has not yet finished disconnecting, the flash write of `s_stored` silently fails.
  2. **`NETWORK_PROV_END` erases `"prev"` from NVS *before* calling `restore_stored()`:**
     In [`on_prov_event(NETWORK_PROV_END)` (`pairble.c:663-678`)], `pairble_nvs_erase("prev")` is executed at line 663, **before** `restore_stored()` at line 678. If power is cut between lines 663 and 678—or if `restore_stored()` fails due to (1) above—both the Wi-Fi flash config and the `"prev"` NVS backup are gone.
  3. **`NETWORK_PROV_END` skips `restore_stored()` if `s_online` is `true`, even if `s_online` was established using RAM-only config (`set_station(&s_stored, false)`):**
     During `SETUP_MANUAL` (or `SETUP_AUTO`), [`retry_cb()` (`pairble.c:509`)] reconnects to `s_stored` using `set_station(&s_stored, false)` (**RAM only**). If a phone submitted bad credentials during that session (wiping the flash config in `network_prov_mgr`) and `restore_stored()` failed in `CRED_FAIL`, and then `retry_cb()` reconnected to `s_stored` in RAM (`s_online = true`), when `s_window_timer` expires and triggers `NETWORK_PROV_END`, line 675 checks `else if (was_recovery && !s_online)`. Because `s_online` is `true`, `restore_stored()` is not called, `"prev"` is erased at line 663, and the flash config remains empty on the next reboot.
- **Suggested Fix:**
  - In `restore_stored()`, wait for `set_station(&s_stored, true) != ESP_ERR_WIFI_STATE` in a loop (just like `quiet_station()`).
  - In `on_prov_event(NETWORK_PROV_END)`, if `was_recovery && !s_succeeded`, always call `restore_stored()` (even if `s_online` is true, to ensure flash matches RAM) **before** calling `pairble_nvs_erase("prev")`.

---

### [MEDIUM-1] Unauthenticated BLE Connection Drops Active Wi-Fi in `SETUP_MANUAL` and Blocks Stored-Network Retries in `SETUP_AUTO`
- **File:** `pairble/components/pairble/src/pairble.c:165-174`, `pairble/components/pairble/src/pairble.c:484-513`
- **Threat Model:** #1 (BLE attacker without PoP — DoS on owner and active Wi-Fi)
- **Severity:** Medium
- **Concrete Attack Scenario:**
  1. `on_ble_transport_event()` handles `PROTOCOMM_TRANSPORT_BLE_CONNECTED`, which fires on an **unauthenticated link-layer BLE connection** (before any `prov-session` PoP handshake).
  2. It immediately sets `s_client_connected = true` and calls `phone_arrived()`:
     ```c
     static void phone_arrived(void)
     {
         if (s_provisioning && s_recovery && !s_creds_received) {
             esp_wifi_disconnect();
         }
     }
     ```
  3. And [`retry_cb()` (`pairble.c:507`)] suppresses reconnecting to `s_stored` whenever `phone_present()` (`s_client_connected || s_ap_clients > 0`) is true.
  4. **Consequence 1 (Wi-Fi DoS):** If `SETUP_MANUAL` is triggered (e.g., accidental power-cycle count from brownouts, or button press), an attacker in BLE range without the PoP can send a single unauthenticated BLE `CONNECT_IND` to immediately kick the device off its working home Wi-Fi network (`PAIRBLE_EVENT_OFFLINE`) and keep it offline for the entire 600-second recovery window.
  5. **Consequence 2 (Setup & Recovery DoS):** While connected over BLE, NimBLE stops advertising so the legitimate owner cannot discover the device over BLE, and `retry_cb()` will not retry the stored home network during `SETUP_AUTO` (so the device cannot auto-recover when the home router finishes rebooting). The idle timer (`CONFIG_PAIRBLE_BLE_IDLE_TIMEOUT_SECONDS`) waits **300 seconds (5 minutes)** before disconnecting a BLE peer that never even started a `prov-session` handshake, and an attacker can reconnect immediately upon disconnect. (On Bluedroid, where `PAIRBLE_BLE_IDLE_TIMEOUT_SECONDS` is unavailable, a single connection holds the slot until the window expires.)
- **Suggested Fix:**
  - Do not treat a raw BLE link connection as an authenticated `phone_arrived()` event. Wait until `prov-session` completes (`Session_Command1` verified with the PoP) or until a `prov-scan` / `prov-config` command is actually invoked before disconnecting the station via `phone_arrived()`.
  - Enforce a short handshake timeout (e.g., 10–15 seconds) from `PROTOCOMM_TRANSPORT_BLE_CONNECTED` to `prov-session` completion; only extend to the 300-second `CONFIG_PAIRBLE_BLE_IDLE_TIMEOUT_SECONDS` after the client has proven possession of the PoP.

---

### [MEDIUM-2] Unauthenticated BLE Disconnect (`0x13`) Prematurely Closes Setup After SoftAP or Improv Provisioning Succeeds
- **File:** `pairble/components/pairble/src/pairble.c:175-186`, `pairble/components/pairble/src/pairble.c:212-218`
- **Threat Model:** #1 (BLE attacker without PoP), #6 (State-machine races)
- **Severity:** Medium
- **Concrete Attack / Failure Scenario:**
  In [`on_ble_transport_event()` (`pairble.c:182-185`)]:
  ```c
  uint16_t reason = data != NULL ? ((const protocomm_ble_event_t *)data)->disconnect_reason : 0;
  if (reason == 0x13 || reason == 0x213) {  /* remote user terminated */
      finish_soon(300);
  }
  ```
  If the owner provisions the device over the **SoftAP HTTP API**, and when `NETWORK_PROV_WIFI_CRED_SUCCESS` sets `s_succeeded = true`, any unauthenticated BLE device that connected and disconnects with `BLE_ERR_REM_USER_CONN_TERM` (`0x13`) triggers `finish_soon(300)`. This stops provisioning and tears down the SoftAP and HTTP server in 300 ms—before the SoftAP browser client's 1000 ms `/api/status` poll can receive the `"connected"` status and IP address.
- **Suggested Fix:**
  - Track whether the active provisioning attempt came via BLE vs. SoftAP (`s_from_softap`) vs. `s_from_app`, and only trigger `finish_soon(300)` on `PROTOCOMM_TRANSPORT_BLE_DISCONNECTED` if the BLE client is the one that authenticated and submitted the credentials.

---

### [MEDIUM-3] Home-Network Access to SoftAP HTTP Server (Single-Worker DoS on Any Subnet, Full API Bypass on `192.168.4.0/24` or L2 Alias)
- **File:** `pairble/components/pairble/src/pairble_softap.c:45-94`, `pairble/components/pairble/src/pairble_softap.c:292-321`, `pairble/components/pairble/src/pairble_softap.c:353-358`
- **Threat Model:** #2 (Can a host on the HOME network reach the HTTP API while STA is up?)
- **Severity:** Medium
- **Concrete Attack Scenario:**
  The HTTP server (`s_server`) binds to `INADDR_ANY:80` while both `WIFI_STA_DEF` and `WIFI_AP_DEF` are up (e.g., during `SETUP_MANUAL` while connected to the home network, or after joining the home network before setup closes).
  1. **Single-Worker HTTP DoS from any Home LAN subnet:**
     `esp_http_server` is single-threaded with `max_open_sockets = 5` (`pairble_softap.c:355`). `from_softap()` only runs *inside* the URI handlers—after `httpd` has already accepted the TCP connection on `<device_sta_ip>:80` and parsed the full HTTP request header. Any host on the home LAN can connect to `<device_sta_ip>:80` and send an incomplete HTTP header (`GET / HTTP/1.1\r\n` without the trailing `\r\n`), stalling the single `httpd` worker thread in `httpd_req_new()` for `recv_wait_timeout` (5s per socket) and starving legitimate SoftAP clients.
  2. **Full `from_softap()` Bypass when the Home Network uses `192.168.4.0/24`:**
     [`from_softap()` (`pairble_softap.c:86`)] only checks IP addresses:
     ```c
     return to == ap.ip.addr && from != 0 && (from & ap.netmask.addr) == (ap.ip.addr & ap.netmask.addr);
     ```
     If the home Wi-Fi network itself uses `192.168.4.0/24`, any host on the home LAN has `(from & 255.255.255.0) == 192.168.4.0`. By routing `192.168.4.1` via the ESP32's STA MAC address, the TCP handshake completes over `WIFI_STA_DEF` (or if the host is L2-adjacent and lwIP selects `WIFI_STA_DEF` as the default netif), and `from_softap()` returns `true`—granting an unauthenticated host on the home LAN full access to `/api/scan`, `/api/connect` (with header `X-Pairble: 1`), and `/api/status` without knowing the PoP!
  3. **Captive Portal DNS (`dns_task`) has no source check:**
     [`dns_task()` (`pairble_softap.c:292-321`)] binds UDP port 53 to `192.168.4.1`, which lwIP accepts from `WIFI_STA_DEF` if a home LAN host routes a packet for `192.168.4.1:53` to the ESP32's STA MAC, and replies to any source IP without checking `(from.sin_addr.s_addr & netmask)`.
- **Suggested Fix:**
  - Verify that the peer IP belongs to a station actually associated with the SoftAP by checking `esp_wifi_ap_get_sta_list(&sta_list)` and `esp_netif_dhcps_get_clients_by_mac(s_ap_netif, ...)` (so even a `192.168.4.0/24` home LAN host cannot pass unless its MAC completed the WPA2 handshake with the SoftAP).
  - Perform the `from_softap` check in `httpd_config_t.open_fn` (returning `ESP_FAIL` to immediately close non-SoftAP sockets upon `accept()` before `httpd` reads headers on the worker thread), or bind the `httpd` listening socket to the AP interface (`SO_BINDTODEVICE` / custom `open_fn`).

---

### [MEDIUM-4] Race Between `s_retry_timer` / `api_connect()` and `network_prov_mgr` Credential Application
- **File:** `pairble/components/pairble/src/pairble.c:498-513`, `pairble/components/pairble/src/pairble.c:578-595`, `pairble/components/pairble/src/pairble_softap.c:205-217`
- **Threat Model:** #3 (Client with PoP), #6 (State-machine races)
- **Severity:** Medium
- **Concrete Failure Scenario:**
  Compare [`pairble_set_network()` (`pairble.c:1211-1221`)] with [`api_connect()` (`pairble_softap.c:205-217`)]:
  - `pairble_set_network()` sets `s_creds_received = true`, stops `s_retry_timer`, calls `quiet_station()`, and calls `pairble_result_set_connecting()` **before** calling `network_prov_mgr_configure_wifi_sta(&cfg)`.
  - `api_connect()` does **none** of those before calling `network_prov_mgr_configure_wifi_sta(&cfg)`:
    1. It calls `pairble_result_set_connecting()` *after* `network_prov_mgr_configure_wifi_sta(&cfg)`.
    2. Neither `phone_arrived()` nor `on_prov_event(NETWORK_PROV_WIFI_CRED_RECV)` stops `s_retry_timer`.
    3. If `retry_cb()` started a connection attempt just before the SoftAP/BLE client connected (or in the window between `network_prov_mgr_configure_wifi_sta(&cfg)` and the asynchronous `NETWORK_PROV_WIFI_CRED_RECV` event), `esp_wifi_set_config()` inside `network_prov_mgr_configure_wifi_sta()` can fail with `ESP_ERR_WIFI_STATE` because `quiet_station()` was not called, or an in-flight connection to `s_stored` completing DHCP (`IP_EVENT_STA_GOT_IP`) after `network_prov_mgr` transitions to `CONNECTING` will be misattributed by `network_prov_mgr` as `NETWORK_PROV_WIFI_CRED_SUCCESS` for the new credentials.
- **Suggested Fix:**
  - Stop `s_retry_timer` in `phone_arrived()` and in `on_prov_event(NETWORK_PROV_WIFI_CRED_RECV)`.
  - Have `api_connect()` route through a shared internal helper (or `pairble_set_network(ssid, pass, 0)`) that calls `quiet_station()`, sets `s_creds_received = true`, and calls `pairble_result_set_connecting()` *before* `network_prov_mgr_configure_wifi_sta()`.

---

### [MEDIUM-5] AES-256-CTR Without MAC Allows Ciphertext Bit-Flipping and Stream Desynchronization
- **File:** `pairble/packages/core/src/crypto/security1.ts:56-97`, `pairble/packages/core/src/session.ts:101-106`
- **Threat Model:** #5 (Lack of integrity — CTR has no MAC)
- **Severity:** Medium
- **Concrete Attack Scenario:**
  - Protocomm Security 1 uses unauthenticated AES-256-CTR with a single continuous keystream shared across both client-to-device and device-to-client messages (`Sec1Cipher.offset`).
  - Because the protobuf wire format of `setConfig(ssid, passphrase)` (`messages.ts:207-214`) has known field tags and lengths (and the target SSID from `scanResult` is often predictable), an active BLE MitM without the PoP can XOR a mask into the `prov-config` write payload to alter the SSID or passphrase into an attacker-controlled open/known network without detection.
- **Suggested Fix:**
  - This is inherent to ESP-IDF's Protocomm Security 1 (`security1.c`). Upgrading to Protocomm Security 2 (`NETWORK_PROV_SECURITY_2`, which uses AES-256-GCM with per-message authentication tags) resolves both key-exchange and ciphertext-integrity weaknesses.

---

### [MEDIUM-6] Unbounded `status.resultCount` Loop in `ProvisioningSession.scan()`
- **File:** `pairble/packages/core/src/session.ts:122-130`, `pairble/packages/core/src/proto/messages.ts:159-169`
- **Threat Model:** #3 (Malformed/malicious protobuf input → client hang / DoS)
- **Severity:** Medium
- **Concrete Attack Scenario:**
  In [`ProvisioningSession.scan()` (`session.ts:124-129`)]:
  ```ts
  const entries: msg.ScanEntry[] = [];
  for (let index = 0; index < status.resultCount; index += batch) {
    const count = Math.min(batch, status.resultCount - index);
    entries.push(
      ...msg.parseScanResult(await this.secureRequest("prov-scan", msg.scanResult(index, count))),
    );
  }
  ```
  `status.resultCount` is decoded via `asUint32(g.varint)` (up to `4,294,967,295`). If a malicious or corrupted device (or bit-flipped CTR response) reports a huge `resultCount` (or returns `0` entries per `scanResult` batch), the client loops up to $10^9$ times issuing GATT requests and allocating `entries`, hanging the web app / App Clip indefinitely with no overall timeout or cap.
- **Suggested Fix:**
  - Clamp `status.resultCount` to a reasonable upper bound (e.g., `Math.min(status.resultCount, 64)`) and break out of the loop if a `scanResult` batch returns 0 entries.

---

### [MEDIUM-7] `arduino/build.sh` Downloads Firmware Code (`network_provisioning` & `protocomm_nimble.c`) Without Hash Pinning and Trusts Unverified Local Cache
- **File:** `pairble/arduino/build.sh:47-85`
- **Threat Model:** #8 (Supply chain / build)
- **Severity:** Medium
- **Concrete Attack Scenario:**
  1. `arduino/build.sh` downloads `espressif__network_provisioning-v1.2.5.zip` from `components-file.espressif.com` and `protocomm_nimble.c` / `protocomm_priv.h` from `raw.githubusercontent.com` (using an abbreviated 11-char commit prefix `b774170ff46` rather than a full 40-char SHA-1 or 64-char SHA-256) with **no cryptographic digest verification (`shasum -a 256 -c`)**.
  2. Downloaded files are stored in `${XDG_CACHE_HOME:-$HOME/.cache}/pairble` and reused unconditionally on subsequent builds (`if [ ! -f "$zip" ]; then ...`). Any compromise of the upstream S3/CDN bucket or local cache poisoning silently injects malicious C code into the packaged Arduino firmware release.
- **Suggested Fix:**
  - Pin the full 40-character git commit hash for `IDF_COMMIT` and verify fixed SHA-256 checksums (`shasum -a 256 -c`) on `$zip` and every cached file *every time* `build.sh` runs (not only on download).

---

### [LOW-1] Undefined Behavior: `memcpy(cfg.sta.password, NULL, 0)` in `pairble_set_network()` for Open Networks
- **File:** `pairble/components/pairble/src/pairble.c:1200-1217`, `pairble/components/pairble/include/pairble.h:224`
- **Threat Model:** #3 / #6 (API contract & memory safety)
- **Severity:** Low
- **Concrete Failure Scenario:**
  `pairble.h:224` documents: `` `password` may be NULL or "" for an open network. ``
  In [`pairble_set_network()` (`pairble.c:1200-1217`)]:
  ```c
  size_t pass_len = password != NULL ? strnlen(password, 64) : 0;
  ...
  memcpy(cfg.sta.password, password, pass_len);
  ```
  When `password == NULL`, `memcpy(cfg.sta.password, NULL, 0)` is invoked. Passing a `NULL` pointer to `memcpy` is Undefined Behavior in C99/C11 (7.24.1p2) even when `n == 0`, and causes GCC with `__attribute__((nonnull))` on `memcpy` to assume `password != NULL` for downstream optimizations or trap under UBSan.
- **Suggested Fix:**
  - Guard with `if (pass_len > 0) { memcpy(cfg.sta.password, password, pass_len); }`.

---

### [LOW-2] `pairble_json_string()` Emits Raw Unescaped Bytes `>= 0x80`, Producing Invalid UTF-8 in `/api/scan` JSON
- **File:** `pairble/components/pairble/src/pairble_text.c:71-92`, `pairble/components/pairble/src/pairble_softap.c:135-138`
- **Threat Model:** #3 (Malformed input from nearby Wi-Fi beacons / SoftAP JSON API)
- **Severity:** Low
- **Concrete Failure Scenario:**
  IEEE 802.11 SSIDs are 0–32 arbitrary octets and are not required to be valid UTF-8. [`pairble_json_string()` (`pairble_text.c:80-88`)] escapes `"` , `\`, and `< 0x20`, but copies any byte `>= 0x80` raw into the JSON buffer (`out[o++] = (char)*p;`).
  - If a nearby AP broadcasts non-UTF-8 bytes in its SSID, `/api/scan` returns invalid UTF-8 in an `application/json` response. Strict JSON parsers reject the entire `/api/scan` response (breaking SoftAP scan for all networks in range), while browser `fetch().json()` replaces invalid sequences with `U+FFFD` (`\xEF\xBF\xBD`), corrupting the SSID.
- **Suggested Fix:**
  - Validate UTF-8 sequences in `pairble_json_string()` and escape invalid bytes (or escape `>= 0x7F` if non-UTF-8).

---

### [LOW-3] Wall-Clock Jump (`gettimeofday`) Causes Immediate Setup Reopen on Next Disconnect
- **File:** `pairble/components/pairble/src/pairble.c:236-241`, `pairble/components/pairble/src/pairble.c:380-395`
- **Threat Model:** #6 (Recovery timers)
- **Severity:** Low
- **Concrete Failure Scenario:**
  `now_us()` uses `gettimeofday()`, which reflects wall-clock time (starting near `0` / 1970 at power-on before SNTP/RTC sync).
  In [`arm_recovery()` (`pairble.c:387-390`)]:
  ```c
  int64_t now = now_us();
  if (s_offline_since_us == 0 || s_offline_since_us > now) {  /* > now: the clock was set back */
      s_offline_since_us = now;
  }
  int64_t left = (int64_t)s_config.recovery_after_seconds * 1000000 - (now - s_offline_since_us);
  ```
  If the device starts offline at boot (`s_offline_since_us` recorded near `0` in 1970) and the application subsequently initializes system time from an external RTC, cellular modem, or saved epoch in NVS (`now` jumps forward to 2026), `now - s_offline_since_us` jumps by ~56 years. On the next `arm_recovery(0)` call, `left` is negative, gets clamped to `0`, and setup reopens **immediately** rather than waiting `recovery_after_seconds`.
- **Suggested Fix:**
  - Use ESP-IDF's monotonic RTC clock (`esp_clk_rtc_time()` or `esp_time_impl_get_boot_time() + esp_timer_get_time()`) instead of `gettimeofday()` so wall-clock adjustments cannot skew `s_offline_since_us`.

---

### [LOW-4] `s_ap_clients` Desynchronization and `s_closing` Race When Reopening Setup
- **File:** `pairble/components/pairble/src/pairble.c:698-706`, `pairble/components/pairble/src/pairble.c:1156-1164`, `pairble/components/pairble/src/pairble_improv.c:156-162`
- **Threat Model:** #6 (State-machine races)
- **Severity:** Low
- **Concrete Failure Scenario:**
  1. In [`on_wifi_event()` (`pairble.c:698-706`)], `WIFI_EVENT_AP_STACONNECTED` increments `s_ap_clients` unconditionally even when `!s_provisioning`, and `open_setup()` does not reset `s_ap_clients = 0`. If an `AP_STACONNECTED` event is processed on the event queue just after `NETWORK_PROV_END` (or if the application uses AP mode outside setup), `s_ap_clients` stays `> 0` into the next reopened setup session, causing `phone_present()` to remain permanently `true` and disabling all stored-network retries in `retry_cb()`.
  2. When setup is in the process of closing (`s_provisioning && s_closing`), `pairble_is_setup_open()` still returns `true`, while [`request_setup()` (`pairble.c:1160-1162`)] and [`pairble_set_network()` (`pairble.c:1203`)] both reject calls with `ESP_ERR_INVALID_STATE`. If Improv [`set_network()` (`pairble_improv.c:156-162`)] or [`button_poll()` (`pairble_triggers.c:78-82`)] runs during that teardown window, Improv fails immediately and the button hold is ignored.
- **Suggested Fix:**
  - Reset `s_ap_clients = 0` and `s_client_connected = false` inside `open_setup()`.
  - Have `pairble_is_setup_open()` return `s_provisioning && !s_closing`, and in `pairble_improv.c:156-161` call `pairble_open_setup()` inside the wait loop until `pairble_is_setup_open()` becomes true.

---

### [LOW-5] `CONFIG_PAIRBLE_LOG_SETUP_URL` Defaults to `y` Even When a Pre-Provisioned PoP Exists in NVS
- **File:** `pairble/components/pairble/Kconfig:57-79`, `pairble/components/pairble/src/pairble.c:952-967`
- **Threat Model:** #7 (Privacy / secret leakage in logs)
- **Severity:** Low
- **Concrete Scenario:**
  `Kconfig:69` sets `default y if PAIRBLE_POP_GENERATE`, and `PAIRBLE_POP_GENERATE` defaults to `y`. Consequently, unless the developer explicitly turns off `PAIRBLE_POP_GENERATE` or `PAIRBLE_LOG_SETUP_URL` (especially on Arduino where `menuconfig` is not used), `pairble` logs the full `s_setup_url` and `s_wifi_qr` (containing the secret PoP) over serial every time setup opens—even on production units where the PoP was pre-provisioned in NVS via `@pairble/cli`.
- **Suggested Fix:**
  - Record a boolean `s_pop_generated` when `generate_pop()` is actually used, or default `PAIRBLE_LOG_SETUP_URL` to `n` unless explicitly enabled or `s_pop_generated` is true.

---

### [LOW-6] Plaintext Passphrase Remnants in Static Buffers, Stack, and NVS Flash Pages
- **File:** `pairble/components/pairble/src/pairble_improv.c:40`, `pairble/components/pairble/src/pairble_improv.c:176-231`, `pairble/components/pairble/src/pairble_softap.c:174`, `pairble/components/pairble/src/pairble.c:534`
- **Threat Model:** #3, #4, #7 (Credential hygiene in RAM and NVS)
- **Severity:** Low
- **Concrete Scenario:**
  - In `pairble_improv.c`, `set_network()` wipes `password[64]`, but the plaintext passphrase remains permanently in global/static BSS (`s_parser.buf`, `pairble_improv_input`'s `static improv_rpc_t rpc`, and `improv_task`'s `static improv_rpc_t rpc`).
  - In [`api_connect()` (`pairble_softap.c:174`, `186`)], early error returns on line 174 (`n <= 0` after partial `recv`) and line 186 (`raw` not wiped) do not zero `body` / `raw`.
  - In [`keep_stored_while_trying()` (`pairble.c:534`)], every reopened setup writes `s_stored.sta` (including the plaintext Wi-Fi passphrase) to NVS key `"prev"`. Calling `nvs_erase_key` only marks the NVS entry header as erased; unless NVS encryption is enabled, copies of the passphrase persist in raw flash sectors until NVS page compaction.
- **Suggested Fix:**
  - Zero `rpc` after processing in `improv_task()` and `pairble_improv_input()`, and zero `p->buf` in `improv_parse_byte()` after copying into `rpc`.
  - Zero `body` and `raw` on all error paths in `api_connect()`.

---

### [LOW-7] `security1.ts` Silently Accepts an Empty PoP (`pop === ""`), and `messages.ts` Defaults Missing `sr0`/`sr1` Status to `Success`
- **File:** `pairble/packages/core/src/crypto/security1.ts:135-140`, `pairble/packages/core/src/proto/messages.ts:102-129`
- **Threat Model:** #3 (Malformed protobuf), #5 (Crypto downgrade)
- **Severity:** Low
- **Concrete Scenario:**
  1. In `security1.ts:135`, `if (pop.length > 0)` silently skips XORing `SHA-256(pop)` when `pop` is `""`, downgrading the client to unauthenticated X25519 if a caller passes an empty PoP.
  2. In [`parseSessionResp0()` and `parseSessionResp1()` (`messages.ts:102-129`)], if the response protobuf does not contain field `21` (`sr0`) or field `23` (`sr1`) at all, `out.status` still defaults to `Status.Success` (`0`). For `parseSessionResp1`, an empty or malformed packet without `sr1` passes the `resp1.status !== msg.Status.Success` check and fails inside `verifyDevice()`, misreporting a protocol error as `"wrong-pop"`.
- **Suggested Fix:**
  - Require `pop.length >= 8` inside `beginSec1().complete()` (or `ProvisioningSession` constructor).
  - Return `null` from `parseSessionResp0` / `parseSessionResp1` if the `sr0` / `sr1` submessage (field 21 / 23) is absent, just as [`parseStatus()` (`messages.ts:260`)] does.

---

### [INFO-1] Privacy: MAC Suffix in Device Name and PoP in Browser History
- **File:** `pairble/components/pairble/src/pairble.c:821-822`, `pairble/components/pairble/src/pairble.c:1010-1011`
- **Threat Model:** #7 (Privacy)
- **Severity:** Info
- **Details:**
  - Default device names (`PAIRBLE-XXXXXX`) expose the lower 3 bytes of `ESP_MAC_WIFI_STA`, allowing correlation across BLE advertisements, SoftAP SSID, and Improv serial `GET_INFO`.
  - Placing `#name=...&pop=...` in the URL fragment prevents HTTP `GET` / `Referer` leakage to `pairble.com`, though the fragment remains in local/synced browser history unless cleared via `history.replaceState` by the web app after reading `location.hash`.

---

## Part 2: Needs Hardware / Runtime Stack to Confirm

1. **Cross-Interface Routing of `192.168.4.1` in lwIP When Home LAN Is Not `192.168.4.0/24` (`pairble_softap.c:69-87`):**
   - If an attacker on the same L2 home Wi-Fi LAN (say `192.168.1.0/24`) adds a secondary IP `192.168.4.50/32` to their host and sends a TCP SYN with `src=192.168.4.50, dst=192.168.4.1` to the ESP32's STA MAC address: whether lwIP's `ip4_route_src()` / `ip4_route()` always sends the SYN-ACK out `s_ap_netif` (blocking the handshake) or can ever route via `s_sta_netif` depends on the ESP-IDF lwIP build configuration (`LWIP_HOOK_IP4_ROUTE_SRC`). Testing on hardware with `WIFI_MODE_APSTA` will confirm whether L2 source-IP spoofing in `192.168.4.0/24` is blocked when the home subnet is not `192.168.4.0/24`.
2. **Thread Safety of Arduino `Stream` Across `improvReader` and `improvWrite` Tasks (`pairble_arduino.cpp:67-91`):**
   - `improvReader` (`"pairble_serial"` task) calls `serial->available()` / `serial->read()` while `improvWrite` (`"pairble_improv"` task) and the sketch (`loopTask`) call `serial->write()`. While `HardwareSerial` uses ESP-IDF UART ringbuffers, `HWCDC` / `USBCDC` (`Serial` on ESP32-S3/C3/C6 over native USB) should be tested on hardware under concurrent serial logging + Improv traffic to confirm no TX/RX ringbuffer corruption occurs.
3. **Timing of `restore_stored()` After `esp_wifi_disconnect()` (`pairble.c:539-549`):**
   - Confirm on hardware how often `set_station(&s_stored, true)` immediately after `esp_wifi_disconnect()` in `restore_stored()` returns `ESP_ERR_WIFI_STATE` when `s_window_timer` or `pairble_stop()` fires mid-connection attempt.
