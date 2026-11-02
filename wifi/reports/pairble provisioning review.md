# pairble: BLE provisioning without an app, and a security review

A sub-topic of the [WiFi best practices](ESP32%20WiFi%20best%20practices.md) guide. Part 1 describes the provisioning flow and what is worth copying from it; Part 2 is a read-only security review of version 0.3.0 with a bug list for submission.

# Part 1: the flow

pairble (Apache-2.0, by Pajenicko) is an ESP-IDF component with an Arduino build. The box carries a QR code such as `https://pairble.com/s#name=PAIRBLE-BA6550&pop=K3F9Q2M7ZX4P`. On Android the phone's camera opens a hosted page that talks to the device over Web Bluetooth; on iPhone an App Clip opens. Either shows the networks the device itself can see, so a 2.4 GHz-only part never offers the 5 GHz SSID; the user picks one and types the password, and wrong password and network not found are reported separately. Integration is one call, `pairble_start(NULL)`, plus printing `pairble_setup_url()` on the label or a display ([README](https://github.com/pairble/pairble/blob/6b7e0743c77d64a037417341fcc0f181afc5a6c2/README.md)).

## How the pieces fit

- **BLE path.** The QR code carries the device name and a proof of possession (PoP). The phone connects over GATT, runs protocomm security 1 (X25519, then `sym_key = shared XOR SHA-256(pop)`, AES-256-CTR with one continuous keystream), asks the device to scan, sends SSID and password, polls the result.
- **SoftAP path.** At the same time the device runs a WPA2 access point named after itself with the PoP as passphrase, and serves the same setup page from flash over plain HTTP. No protocomm here: joining the WPA2 network is the proof. A JSON API (`/api/scan`, `/api/connect`, `/api/status`, `/api/info`) is guarded by `from_softap()` (peer inside the AP subnet, local address the AP's) and, for the POST, a custom `X-Pairble: 1` header. A captive-portal DNS answers every A query with the AP address.
- **Improv path.** Optional Improv Wi-Fi over UART or an Arduino `Stream`; the cable is trusted by design.
- **Stored-network recovery.** When the stored network is unreachable for 120 s the device reopens setup without erasing anything: the old credentials are copied to NVS key `prev`, retried every 30 s while no phone is present, restored after a failed attempt, and dropped only when a new network has worked.

## Worth copying, whatever you provision with

- **Keep the stored network until the new one works.** When the stored network has been unreachable for 120 s, setup reopens without erasing anything; the old credentials are backed up to NVS before a phone can send new ones, retried every 30 s while no phone is present, and restored after a failed attempt (`keep_stored_while_trying`, `restore_stored`, `recover_interrupted_attempt` in [pairble.c](https://github.com/pairble/pairble/blob/6b7e0743c77d64a037417341fcc0f181afc5a6c2/components/pairble/src/pairble.c)). See items 13 to 15 below for the edges.
- **Read the failure reason from the raw `WIFI_EVENT_STA_DISCONNECTED` code**, not from the provisioning manager's `CRED_FAIL` event, which on ESP-IDF 5.x carries the previous failure's reason; and budget two connection attempts, not the stock five, which made a wrong password take 54 s to report (their measurement).
- **Run a plan B next to BLE**: a WPA2 SoftAP named after the device with the proof of possession as passphrase, the same setup page from flash, a captive-portal DNS, and "open http://192.168.4.1" printed on the label because the portal sheet is not reliable (their Kconfig help says iOS 26 has been reported not to show it).

## Arduino specifics

arduino-esp32 3.3 or newer (ESP-IDF 5.5), which in PlatformIO means the pioarduino platform; Bluetooth on NimBLE-Arduino on every chip, including the original ESP32 (about 106 KB free with setup open against 45 KB on Bluedroid, per the README); about 1.1 to 1.2 MB of flash for Wi-Fi, Bluetooth and the page, so choose a Huge APP partition; never call `WiFi.begin()`, because pairble owns the station and reconnects with its own back-off (it uses up Arduino's one-off `first_connect` reconnect on purpose); `WiFi.status()`, `localIP()`, `SSID()`, `RSSI()` and `scanNetworks()` keep working. Two interactions with the WiFi guide's advice: `WiFi.persistent(false)` (Practice 5) is silently overridden because pairble restores flash storage after every write, and Wi-Fi must be switched off before deep sleep with `esp_wifi_stop()`, not `WiFi.disconnect()`, or the sleep counts as time offline ([pairble-arduino README](https://github.com/pairble/pairble-arduino/blob/e8a04ccadc5cd58f9f0bb7b72c050383f9ebdda3/README.md), [pairble_arduino.cpp](https://github.com/pairble/pairble/blob/6b7e0743c77d64a037417341fcc0f181afc5a6c2/arduino/src/pairble_arduino.cpp)).

## Limits

ESP-IDF 5.1 or later (5.5 for the C5); the ESP32-S2 has no Bluetooth and is unsupported; the iPhone path depends on an App Clip that pairble hosts, and your own domain needs your own App Clip; the default service UUID is the ESP-IDF example's, so set your own for a product.

# Part 2: security review of 0.3.0

*Reviewed 2026-10-27.* Repositories: [pairble/pairble](https://github.com/pairble/pairble) at commit `6b7e0743c77d64a037417341fcc0f181afc5a6c2` (ESP-IDF component, TypeScript client, CLI) and [pairble/pairble-arduino](https://github.com/pairble/pairble-arduino) at `e8a04ccadc5cd58f9f0bb7b72c050383f9ebdda3` (the same firmware built for Arduino, plus a vendored `espressif/network_provisioning` 1.2.5). The seven firmware source files are byte-identical in the two repositories, so every firmware finding applies to both. Neither repository had any open or closed issue at review time.

**Method.** One full read of the firmware, the client and the CLI by the author of this note; two independent model-based reviews (OpenAI Codex, and Google Antigravity running Gemini) of the same files with the same written brief (Antigravity's input was cut off after the firmware, `security1.ts`, `session.ts` and most of `messages.ts`, so it did not see the web app, the CLI or `csp.mjs`); then every external finding was checked against the source, and the author's own findings were re-checked the same way. Rejected findings are listed at the end with the reason. No hardware was run and no fuzzing was done; items marked **needs hardware** are logic that is correct on paper but whose impact depends on ESP-IDF or browser behaviour that only a test can settle. The component's own host tests (`test/host/run.sh`, address and undefined-behaviour sanitizers over the parsers) were not run here. Severity is the reviewer's judgement for a product shipping on pairble with default settings.

Line numbers refer to the files at the commits above. `pairble.c` means `components/pairble/src/pairble.c`.

## Bug list for submission

Severity: **M** medium, **L** low, **I** informational. Source: **C** own reading, **X** Codex, **A** Antigravity; a finding both found is listed once.

### Authorization and denial of service

1. **M, confirmed (C, X, A).** *An unauthenticated BLE connection counts as "a phone".* `pairble.c:165-173` sets `s_client_connected` on `PROTOCOMM_TRANSPORT_BLE_CONNECTED` and calls `phone_arrived()` (`:489-496`), which disconnects the station when setup was reopened and no credentials have arrived; `retry_cb()` (`:498-513`) skips the stored network while `phone_present()`. Any BLE central in range, with no PoP and no handshake, therefore (a) makes a provisioned device drop its Wi-Fi when setup was opened by the button, by power cycles or by `pairble_open_setup()`, which keep the device online until "a phone connects"; (b) during automatic recovery keeps the stored network from being retried; and (c) stops advertising so the owner's phone cannot find the device. The idle guard (`CONFIG_PAIRBLE_BLE_IDLE_TIMEOUT_SECONDS`, 300 s, NimBLE only) is the only limit and the attacker reconnects at once. An attacker who deauthenticates the station for 120 s and then holds BLE connections keeps a device offline for the whole 600 s recovery window, and the cycle repeats. **Fix:** treat a client as present only after a successful security 1 handshake (a protocomm session-established hook, or the first secure request); give unauthenticated connections a short lifetime (10 to 20 s) and resume advertising.

2. **M, needs hardware (C).** *The same via Wi-Fi association.* `pairble.c:698-701` increments `s_ap_clients` and calls `phone_arrived()` on `WIFI_EVENT_AP_STACONNECTED`, which ESP-IDF raises at association, before the WPA2 four-way handshake proves the passphrase. A station with a wrong passphrase associates, triggers the station disconnect, is deauthenticated when the handshake times out, and repeats. **Confirm** by associating with a wrong passphrase and watching the station drop. **Fix:** count access-point clients on `IP_EVENT_AP_STAIPASSIGNED` (after the handshake and DHCP) instead.

3. **M, needs browser testing (X).** *The SoftAP HTTP API checks addresses and a custom header but not `Host` or `Origin`.* `pairble_softap.c:151-159`. The captive-portal DNS resolves every name to the device, so a page the phone already has open from any origin, once its DNS entry is re-resolved, is same-origin with `http://<that-host>/api/connect` as far as the browser is concerned: no CORS preflight, custom header allowed, and the device accepts it. Whether a browser lets a public-origin page reach a private address without a preflight depends on its private-network-access rules, which have changed several times. **Fix:** require `Host: 192.168.4.1` (or the AP address) on `/api/*` and reject state-changing requests whose `Origin`, if present, is not the device's.

4. **M-L, confirmed logic, needs hardware for the routing (C, A).** *The origin check is defeated when the home LAN is also 192.168.4.0/24.* `from_softap()` (`pairble_softap.c:62-87`) accepts any peer inside the AP subnet. If the station is assigned an address in the same /24 (the ESP default AP subnet collides with some routers and hotspots), a LAN host can address 192.168.4.1 at the device's station MAC; lwIP accepts packets for any local address on any interface, both interfaces match the return route, and if lwIP picks the station interface the TCP handshake completes and the API is open to the LAN without the PoP. The DNS task is bound to the AP address but accepts the same packets. Related (A): the server accepts the TCP connection and parses headers on its single worker *before* any handler runs `from_softap()`, so a host on the home LAN can tie up the worker with incomplete requests (`max_open_sockets` 5, 5 s receive timeout each) while the device is online during manually opened setup. **Fix:** after `IP_EVENT_STA_GOT_IP`, detect the collision and renumber the AP (`esp_netif_set_ip_info`); reject or close non-SoftAP sockets in `httpd_config_t.open_fn` before headers are read; and, strongest, accept only peers whose MAC is in `esp_wifi_ap_get_sta_list()` and holds a DHCP lease from the AP. **Test** (A): with the LAN on another subnet, give a LAN host a secondary address 192.168.4.50/32 and send a SYN to 192.168.4.1 at the device's station MAC; the SYN-ACK should leave by the AP interface and the handshake fail.

### Proof of possession and crypto

5. **M, confirmed (C, X, A).** *8-character PoPs are accepted, and the offline guessing cost is set by security 1, not WPA2.* `pairble_text.c:24-36` and `tools/cli/src/lib.ts:37` accept 8 to 63 characters; `generatePop()` (`lib.ts:27`) allows a length of 8. A rogue device advertising the unit's name receives the client verifier `AES-CTR(k, device_pub)` after command 0 (`session.ts:60-73`; the firmware verifies the client first), with `k = X25519(shared) XOR SHA-256(pop)` and the X25519 secret the impostor's own, so one guess costs one SHA-256 and one AES block, fully offline. 32^8 = 2^40 guesses is minutes on one GPU; the default 32^12 = 2^60 is GPU-years. The WPA2 handshake path is roughly a thousand times slower per guess (PBKDF2), so the BLE path is the one to size for. **Fix:** raise the minimum to 12 characters (or warn below 12) in both validators; longer term offer protocomm security 2 (SRP6a key exchange, AES-256-GCM), which has no offline guess from a transcript and authenticates every message (see item 6).

6. **I, upstream design (X, A).** *Security 1 has no message authentication.* AES-CTR without a MAC (`security1.ts:72-96`, protocomm `security1.c`) lets an active attacker who can relay BLE flip bits in known plaintext positions. Over BLE that needs an impostor device plus an impostor central; the realistic outcome is a corrupted SSID and a failed attempt, which is no worse than jamming. Espressif's protocol, not pairble's bug; noted so that nobody reads "encrypted" as "authenticated".

7. **L, confirmed (X).** *`Sec1Cipher.xor()` is not serialized.* `security1.ts:73-96` reads `this.offset` before awaiting WebCrypto and updates it after. `ProvisioningSession` always awaits one request before the next, but the class is exported from `@pairble/core` and a consumer that overlaps two calls reuses keystream and desynchronizes the session. **Fix:** reserve the offset before the `await`, or queue operations on a promise chain.

8. **I, confirmed (C).** *No online rate limit on PoP guesses.* Each guess costs a BLE connection and a handshake, and protocomm drops the link on a bad verifier; fine at 60 bits, worth a back-off after a few failures if shorter PoPs stay allowed.

### Secret handling

9. **M-L, confirmed (C, X).** *The PoP reaches the setup host on the Android "Open in Chrome" hand-off, and for codes printed with query parameters.* `env.ts:74-80` (`chromeIntentUrl`) merges the URL fragment into the query because an Android intent URL has no fragment slot; `params.ts:39-54` reads the query as a fallback. `pairble.c:1007-1009` and `lib.ts:71-74` state that the PoP "stays out of the host's access logs"; for users who land in an in-app browser and tap "Open in Chrome" it does not. **Fix:** a hand-off that keeps the secret client-side (or ask the user to open the code in Chrome), do not log query strings on the hosted copy, and drop the query fallback once old labels are gone.

10. **L, confirmed (C, X, A).** *The default configuration logs the secret.* Kconfig `PAIRBLE_LOG_SETUP_URL` defaults to `y` whenever `PAIRBLE_POP_GENERATE` is `y` (the default); `pairble_arduino_config.h:31-33` mirrors it; `pairble.c:952-953` and `:965-967` print the setup URL and the `WIFI:` QR string, both containing the PoP, on every setup open. Documented in the Kconfig help, but a product that generates PoPs and ships defaults leaks the PoP into every serial log and support ticket. The default is meant for devices that generate their own PoP, but it also fires when the PoP came from NVS (a label). **Fix:** default `n`, or log only when `generate_pop()` actually ran this boot.

11. **L, confirmed (X).** *The CLI writes the PoP to `nvs.csv` and `unit.json` with default file permissions and prints it to stdout* (`tools/cli/src/cli.ts:85-96`). It does warn that `unit.json` holds the PoP in clear text. **Fix:** write with mode 0600.

12. **I, upstream (X).** *The vendored manager's debug log prints the first and last character of the password* (`np_manager.c:1208-1219`, `ESP_LOGD`, masked). Harmless at the default log level; Espressif's code.

### Stored-network recovery (data loss, not security)

13. **L, confirmed (X).** *A failed write of the `prev` backup is ignored.* `keep_stored_while_trying()` (`pairble.c:532-535`) discards the return value of `pairble_nvs_set_blob()`; the manager then writes new credentials to flash the moment they arrive (`np_manager.c:1298`, with `WIFI_STORAGE_FLASH`). If the backup write failed (NVS full or failing) a power cut during the attempt loses the old network. **Fix:** check the result and refuse to reopen setup (or warn loudly) when the backup cannot be committed.

14. **L to M-L, confirmed, narrow (X, A).** *`prev` is erased before the old network is restored when setup closes mid-attempt.* In `NETWORK_PROV_END` (`pairble.c:647-689`) `pairble_nvs_erase("prev")` runs at `:663` and `restore_stored()` at `:678`. In the usual cases flash already holds the old network (the manager clears RAM only at start, `np_manager.c:2130-2149`, and `CRED_FAIL` restores flash at `:620`). The window is a window timer or `pairble_stop()` that closes setup while new credentials are in flash untested: a power cut between `:663` and `:678` leaves the untested network and no backup. Two related weaknesses (A): `restore_stored()` (`:539-549`) issues `esp_wifi_disconnect()` and calls `set_station(&s_stored, true)` again on the next line without the wait loop that `quiet_station()` (`:878-891`) uses for exactly this case, and ignores the result, so if a retry was in flight the flash write can fail with `ESP_ERR_WIFI_STATE` and the station is left with the manager's RAM configuration (empty, or the failed credentials) until the next reboot; and `END` skips the flash restore whenever `s_online` is true (`:675`), although `retry_cb()` connects with a RAM-only copy (`:509`), so a flash copy left wrong by an earlier failed restore stays wrong. **Fix:** at `END` with `!s_succeeded`, always write `s_stored` to flash (waiting out `ESP_ERR_WIFI_STATE` as `quiet_station()` does, checking the result), then erase `prev`.

15. **L, confirmed (X).** *Boot recovery erases `prev` even when the restore failed.* `recover_interrupted_attempt()` (`pairble.c:553-565`) ignores the result of `set_station(&cfg, true)` and erases the backup unconditionally. **Fix:** erase only after a successful write (and read-back).

16. **L, confirmed (C).** *Library-level NVS erase.* `ensure_system()` (`pairble.c:838-852`) calls `nvs_flash_erase()` on `ESP_ERR_NVS_NO_FREE_PAGES` or `ESP_ERR_NVS_NEW_VERSION_FOUND`, wiping every application namespace and the manufacturing PoP. The comment acknowledges it. Reasonable in an example, surprising in a library another application links. **Fix:** return the error and let the application decide, or gate it behind a Kconfig option that defaults off.

### Behaviour that contradicts common Arduino advice (documentation)

17. **L, confirmed (C).** *`WiFi.persistent(false)` is silently overridden.* `set_station()` (`pairble.c:271-279`) restores `WIFI_STORAGE_FLASH` after every write and the manager does the same (`np_manager.c:1291`), because pairble keeps credentials where `esp_wifi` does. The Arduino README says "pairble owns the station" but not this. **Fix:** document it, or honour the application's storage mode and keep pairble's own copy in its NVS namespace.

### Hardening and housekeeping

18. **L, needs hardware (X).** *AP mode is enabled before its WPA2 configuration is installed.* `pairble_softap.c:341-343` calls `esp_wifi_set_mode(WIFI_MODE_APSTA)` with Wi-Fi already running, then `esp_wifi_set_config(WIFI_IF_AP, ...)`; between the two the AP interface is up with whatever configuration flash holds (the driver default is an open `ESP_xxxxxx`). ESP-IDF refuses an AP configuration while the mode excludes the AP, so the order cannot simply be swapped. **Fix:** pre-stage the AP configuration (name and PoP) once at boot, or measure the window and document it.

19. **L, confirmed (X).** *The device-served page has no `frame-ancestors`.* `csp.mjs` puts the policy in a `<meta>` tag, which cannot carry `frame-ancestors`; the hosted copy adds it as a header, the embedded server (`pairble_softap.c:256-263`) does not. **Fix:** `httpd_resp_set_hdr(req, "Content-Security-Policy", "frame-ancestors 'none'")` on `page_root`.

20. **L, confirmed (C).** *Hard-coded 192.168.4.1.* The captive-portal redirect (`pairble_softap.c:281`) and the log line (`:384`) assume the default AP address while `from_softap()` reads it from the netif.

21. **I, confirmed (C, X, A).** *Supply chain.* `arduino/build.sh:47` fetches `espressif__network_provisioning-v1.2.5.zip` by version with no checksum and reuses a cache without verifying it; the ESP-IDF files are pinned by an 11-character commit prefix (`b774170ff46`) and also unverified. **Fix:** pin a SHA-256 for every fetched artifact and check it on every build.

22. **I, confirmed (C).** *`pairble_softap_stop()` busy-waits on the event loop.* `pairble_softap.c:399-402` sleeps up to 1.5 s waiting for the DNS task, on the default event loop task (called from `NETWORK_PROV_END`), stalling every other handler meanwhile.

23. **I, needs hardware (X).** *Races around automatic recovery.* A `GOT_IP` already queued when a phone connects can close setup under it (`pairble.c:726-730`), and a phone's own disconnect during an attempt is classified like a network failure (`:710-719`). Plausible, unobserved; a generation counter per station attempt would make both impossible.


### Added from the Antigravity review (checked against the source)

24. **L, confirmed (A).** *Any BLE disconnect closes setup after a success, not only the provisioning client's.* `pairble.c:182-185`: a `PROTOCOMM_TRANSPORT_BLE_DISCONNECTED` with reason 0x13/0x213 calls `finish_soon(300)` whenever `s_succeeded`. If the owner provisioned over the SoftAP page, an unrelated BLE client (or an attacker) disconnecting in the second after success tears the access point down before the page's 1 s status poll reads "connected"; the page reports lost contact for a device that is in fact online. **Fix:** act only on the disconnect of the client that submitted the credentials.

25. **L, confirmed (A).** *Unbounded scan loop in the client.* `session.ts:122-130` iterates to `status.resultCount`, a `uint32` from the device, with no cap and no exit when a batch returns nothing; a rogue device reporting 2^32 results hangs the page or App Clip in a loop of GATT requests. **Fix:** cap at a sane maximum (64) and stop on an empty batch.

26. **L, confirmed (A).** *`memcpy` from NULL.* `pairble_set_network()` (`pairble.c:1216-1217`) calls `memcpy(cfg.sta.password, password, 0)` when `password` is NULL, which `pairble.h` allows; undefined behaviour in C and a UBSan trap. **Fix:** guard the copy with `pass_len > 0`.

27. **L, confirmed (A).** *Non-UTF-8 SSIDs cannot be joined.* `pairble_json_string()` (`pairble_text.c:80-88`) escapes quotes, backslashes and control bytes but copies bytes 0x80 and above raw; a beacon with non-UTF-8 bytes in its SSID yields invalid UTF-8 in `/api/scan`, which browsers decode with U+FFFD, so the submitted SSID no longer matches. The BLE path has the same limit (`TextDecoder` in `messages.ts:193`). Rare, functional, worth a note in the docs or a `\uXXXX` escape of such bytes plus a byte-exact SSID field.

28. **L, confirmed logic (A).** *Offline time is measured on the wall clock.* `now_us()` (`pairble.c:236-241`) uses `gettimeofday()`, chosen because it survives deep sleep; the code corrects a clock set *back* (`:387`) but not one set *forward*. A device that boots offline near epoch 0 and then has its time set from an RTC chip or NVS sees decades of "offline" and reopens setup at the next `arm_recovery()` call with the timer inactive (for example after `esp_wifi_stop()`/start). **Fix:** `esp_rtc_get_time_us()` or another sleep-surviving monotonic source.

29. **L, confirmed (A).** *Window during teardown.* `pairble_is_setup_open()` returns true while `s_closing`, yet `pairble_set_network()` (`:1203`) and `request_setup()` (`:1159-1162`) refuse; Improv's `set_network()` (`pairble_improv.c:156-162`) then fails immediately instead of waiting for the reopen. **Fix:** `pairble_is_setup_open()` returns `s_provisioning && !s_closing`, and the Improv wait loop re-requests setup. (A second claim, that `s_ap_clients` leaks into the next session because `open_setup()` does not reset it, is moot: `END` resets it at `:658` and the manager switches to station mode in its stop path, `np_manager.c:667`, so the access point is gone.)

30. **L, confirmed (A).** *Client-side robustness.* `security1.ts:135` skips the PoP mix-in when `pop` is `""`, silently running unauthenticated X25519 if a library consumer passes an empty string; `parseSessionResp0/1` (`messages.ts:102-129`) default `status` to Success when the `sr0`/`sr1` submessage is absent, so a malformed reply is reported as "wrong PoP". **Fix:** require a PoP of at least 8 characters in `beginSec1().complete()`; return null when the submessage is missing, as `parseStatus()` does.

31. **I, confirmed (A).** *Secret remnants.* The Improv parser buffer and the two static `improv_rpc_t` copies keep the last passphrase in BSS after `set_network()` zeroes its stack copy (`pairble_improv.c:40, 176, 231`); `api_connect()` returns at `:174` without zeroing a partial body; the `prev` backup puts the passphrase in NVS, where it already lives in `esp_wifi`'s namespace, and `nvs_erase_key` leaves the bytes in flash until the page is reclaimed (flash encryption covers all of this).

32. **I (A).** *Privacy.* The default name carries the lower three bytes of the station MAC across BLE, the SoftAP SSID and Improv `GET_INFO`; the PoP in the URL fragment stays in browser history unless the page calls `history.replaceState()` after reading it.

33. **I, needs hardware (A).** Arduino `HWCDC`/`USBCDC` (`Serial` on native-USB S3/C3/C6) is read from one task and written from another while the sketch also logs (`pairble_arduino.cpp:67-91`); confirm there is no ring-buffer corruption under load.

## External findings rejected or downgraded, with reasons

- **Codex: "a PoP longer than 63 characters is silently truncated to 63 and still passes validation" (`pairble.c:789`).** Rejected. `s_pop` is 65 bytes, so `strlcpy` keeps 64 characters of a longer input and `pairble_valid_pop()` rejects anything over 63; the truncated value never validates.
- **Codex: `prev` erased before restore at `NETWORK_PROV_END`.** Kept, but downgraded to "narrow": in the two common paths flash already holds the old network when `END` runs (see item 14).
- **Antigravity HIGH-2 "stored credentials can be permanently lost": severity.** The three mechanisms are real (items 14 and 15) but each needs setup to close while a connection attempt is in flight, or a flash write to fail, plus a power cut in a window of milliseconds; kept at low to medium-low, not high.
- **Antigravity MEDIUM-4 "race between the retry timer, `api_connect()` and the manager": downgraded to a consistency note.** `phone_arrived()` disconnects the station the moment a client associates with the SoftAP or connects over BLE, and `retry_cb()` does not connect while `phone_present()`, so by the time a page can POST there is no attempt in flight. `api_connect()` nevertheless takes a different path from `pairble_set_network()` (no `quiet_station()`, result set to connecting after the manager call rather than before); routing both through one helper would remove the question.
- **Antigravity LOW-4 (part): `s_ap_clients` leaking into the next session.** Moot; see item 29.
- **Antigravity MEDIUM-3 (part): single-worker HTTP DoS from the home LAN.** Kept, folded into item 4 at low: it needs a host already on the home network and only bites while setup is open.
- **Own, withdrawn: "the manager wipes flash on a failed attempt".** `network_prov_mgr_reset_wifi_sm_state_on_failure()` switches storage to RAM before writing the empty configuration (`np_manager.c:2399-2423`), so flash keeps the *new, failed* credentials until pairble's `restore_stored()` overwrites them; pairble's restore is needed, for a different reason than its comment gives.

## Checked and found sound

`pairble_text.c` (URL decoding rejects malformed escapes and `%00`; the JSON escaper reserves room for a six-byte escape, the closing quote and the NUL; the DNS answer rejects compression pointers in the question, bounds the name walk and checks capacity before appending); `pairble_improv_proto.c` (frame length bounded by the 265-byte parser buffer, inner length checked against the outer, result builder refuses strings that do not fit); `api_connect` (320-byte body cap, 200-byte value buffers, truncation reported as an error, lengths checked before every `memcpy`, buffers zeroed after use); `api_scan` JSON sizing; `s_result` under a critical section; `wire.ts` (throws on truncated or over-long varints and lengths); the page builds its DOM with `createElement` and text nodes, no `innerHTML`; the manager's credential debug line is masked and at debug level; `network_prov_mgr_stop_provisioning()` is non-blocking (spawns a task), so the timer and event-loop callers cannot deadlock; home-network hosts outside 192.168.4.0/24 cannot pass `from_softap()`.

## Suggested issue titles (one issue each, pairble/pairble)

1. BLE client counts as present before the security1 handshake: unauthenticated central knocks a provisioned device offline (items 1, 2)
2. SoftAP API: check Host/Origin, and handle a home LAN that is also 192.168.4.0/24 (items 3, 4)
3. Minimum PoP length should be 12: 8 characters fall to an offline search via the security1 verifier (item 5)
4. "Open in Chrome" puts the PoP in the query string (item 9)
5. CONFIG_PAIRBLE_LOG_SETUP_URL defaults to logging the PoP (item 10)
6. `prev` backup: check the write, restore before erase, keep it when the restore fails (items 13 to 15)
7. ensure_system() erases the whole NVS partition on a version mismatch (item 16)
8. Document that WiFi.persistent(false) is overridden under Arduino (item 17)
9. Hardening: frame-ancestors header on the device page, AP config order, hard-coded 192.168.4.1, CLI file modes, build.sh checksums, Sec1Cipher serialization (items 7, 11, 18 to 21)
10. Setup closes 300 ms after any BLE disconnect once credentials succeeded, before the SoftAP page has read the result (item 24)
11. Client: cap the scan result count, require a PoP, return null for missing session submessages (items 25, 30)
12. Small firmware fixes: memcpy from NULL for open networks, non-UTF-8 SSIDs in JSON, wall-clock offline timer, pairble_is_setup_open() during teardown (items 26 to 29)

## Raw external outputs

- Codex: [codex_findings_raw.md](../research_notes/pairble%20review/codex_findings_raw.md) (17 findings as relayed, with its file:line references).
- Antigravity: [antigravity_findings_raw.md](../research_notes/pairble%20review/antigravity_findings_raw.md) (17 findings plus a needs-hardware section, as returned, links stripped).
