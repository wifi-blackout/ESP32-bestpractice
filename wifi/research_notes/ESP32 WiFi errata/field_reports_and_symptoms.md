# ESP32 WiFi errata: field reports and device-side symptoms of AP settings

Research D (community and field evidence). Compiled 2026-10-20.

## Scope, method and labels

- **Question:** which access point (AP) or router settings hurt ESP-class WiFi reliability, and which device-side symptoms (log lines, disconnect reason codes, behaviour patterns) point to each one.
- **Sources mined:** ESPHome docs (WiFi component, FAQ) and ESPHome source; Tasmota docs (FAQ, Commands) and source; the GitHub trackers esphome/issues, esphome/esphome, espressif/esp-idf, espressif/arduino-esp32, espressif/esp-at and arendst/Tasmota; Home Assistant community forum; SNBForums; vendor and vendor-adjacent pages (ASUS FAQ, shelly.guide, HostiFi on UniFi).
- **Not reachable:** reddit.com (blocked for this agent's search and fetch), esp32.com (bot-check page), help.ui.com (HTTP 403). These communities are not represented except where a search-engine summary named them, and those items are marked.
- **Labels used on every item:**
  - **(v) community/field.** Every item in this file is (v) unless marked otherwise.
  - **[doc]** project or vendor documentation (ESPHome, Tasmota, ASUS, Espressif source headers).
  - **[maint]** a statement by a project maintainer or an Espressif engineer inside an issue thread. This is still field evidence, but better informed.
  - **[summary-only]** seen only through a search-engine summary; I did not open the page. Lower weight.
  - **n =** number of *independent* reporters (different people or different threads), not number of comments. When two threads come from the same reporter, they count once.
- **Verdict scale:**
  - **Well-supported pattern:** multiple independent reports plus a plausible mechanism.
  - **Moderate:** a few reports, or one strong report with a maintainer-confirmed mechanism.
  - **Anecdote:** a single report, contradicted reports, or advice with no outcome reported.
- **Privacy:** usernames and handles of posters are not recorded. SSIDs, BSSIDs and MACs inside quoted logs are replaced with `<ssid>`, `<bssid>` or `<mac>` where the source showed a real one.

## Primer: how the device reports a disconnect

These mappings come from source code, not from field reports.

- **ESPHome log format (ESP-IDF builds):** `Disconnected ssid='<ssid>' bssid=<bssid> reason='<string>'`. Older builds print `[W][wifi_esp32:NNN]: Event: Disconnected ...`.
- **One special case:** ESPHome logs reason 201 (`WIFI_REASON_NO_AP_FOUND`) as `reason='Probe Request Unsuccessful'` with no BSSID. A log that shows "Probe Request Unsuccessful" therefore means "AP not found in scan", not a probe-specific failure. Source: `esphome/components/wifi/wifi_component_esp_idf.cpp` (dev branch, read 2026-10-20).
- **Arduino-ESP32 format:** `[W][WiFiGeneric.cpp:NNN] _eventCallback(): Reason: <n> - <NAME>`.

| IDF reason (number) | ESPHome string | Arduino name |
|---|---|---|
| 2 | `Auth Expired` | AUTH_EXPIRE |
| 3 | `Auth Leave` | AUTH_LEAVE |
| 4 | `Disassociated Due to Inactivity` | DISASSOC_DUE_TO_INACTIVITY |
| 5 | `Too Many Associations` | ASSOC_TOOMANY |
| 8 | `Association Leave` | ASSOC_LEAVE |
| 15 | `4-Way Handshake Timeout` | 4WAY_HANDSHAKE_TIMEOUT |
| 16 | `Group Key Update Timeout` | GROUP_KEY_UPDATE_TIMEOUT |
| 200 | `Beacon Timeout` | BEACON_TIMEOUT |
| 201 | `Probe Request Unsuccessful` (special-cased) | NO_AP_FOUND |
| 202 | `Authentication Failed` | AUTH_FAIL |
| 203 | `Association Failed` | ASSOC_FAIL |
| 204 | `Handshake Failed` | HANDSHAKE_TIMEOUT |
| 205 | `Connection Failed` | CONNECTION_FAIL |
| 208 | `Association comeback time too long` | ASSOC_COMEBACK_TIME_TOO_LONG |
| 209 | `SA query timeout` | SA_QUERY_TIMEOUT |
| 210 | `No AP found with compatible security` | NO_AP_FOUND_W_COMPATIBLE_SECURITY |
| 211 | `No AP found in auth mode threshold` | NO_AP_FOUND_IN_AUTHMODE_THRESHOLD |
| 212 | `No AP found in RSSI threshold` | NO_AP_FOUND_IN_RSSI_THRESHOLD |

Numbers are from `esp_wifi_types_generic.h` (esp-idf master). Strings are from the ESPHome source cited above.

**Big caveat from the field: `Auth Expired` (2) is very often not an AP setting.**
- **ESP32-C3 SuperMini boards.** esphome/issues#4893 (opened 2023-09-18, 31 comments, closed as hardware) shows bad-antenna C3 SuperMini boards failing with `reason='Auth Expired'` on any network. The workaround that sometimes helped was `output_power: 8.5`.
  - https://github.com/esphome/issues/issues/4893
  - Same pattern on HA community: https://community.home-assistant.io/t/esp32-c3-supermini-frequent-wi-fi-disconnects-handshake-failed-auth-expired-while-esp32-wroom-is-stable/923903 and https://community.home-assistant.io/t/esp32-c3-super-mini-wi-fi-auth-expired-no-tx-current-spikes-wroom-32d-works-perfectly/1021889 (titles and search summary; not opened).
- **ESP32-S2 mini clones.** esphome/issues#4368 (2023-03-29) reports S2 mini clones fixed by a capacitor on EN.
- **Power supply.** esphome/issues#5754 (2024-05-01) ended with a supercap power filter fixing an apparently router-related disconnect.
- **Implication for the guide:** do not map `Auth Expired` straight to an AP setting. Rule out RF and hardware first: check RSSI and compare with a known-good board.

---

## 1. Channel width 40 MHz on 2.4 GHz

**Reported symptom**
- ESP devices on an AP set to 20/40 MHz auto "disconnect and then immediately reconnect" about every 3 minutes.
- In HA, entities "toggled to 'unavailable' every minute or two".
- No specific reason code was quoted.

**Evidence**
- esphome/issues#1237, "ESPHOME disconnects from Home assistant constantly (SOLVED w workaround)", opened 2020-05-22. https://github.com/esphome/issues/issues/1237
  - The title workaround: "change the channel's bandwidth to be FIXED at 20mhz, not AUTO. Restart you AP."
  - Fixed it: n≈2. One reporter used a TP-Link Archer C2600 on OpenWrt. The fix applied to ESP8266 and ESP32.
  - Retracted: the OpenWrt reporter later wrote "it seems to just be restarting the interface which resolves the issue - for a time".
  - Did not help: n≥4. One of these was an Ubiquiti AmpliFi mesh; another was a Zyxel mesh.
  - Two later fixes in the same thread were different ones: `power_save_mode` and replacing the AP.
- shelly.guide (written by Shelly employees, updated 2026-08) recommends "20 MHz" [doc-adjacent]. https://shelly.guide/en/getting-started/wifi-router-setup/
- An OpenWrt Tuya thread reportedly needed a dedicated 2.4 GHz SSID plus 20 MHz [summary-only]. https://forum.openwrt.org/t/devices-wont-connect-to-wi-fi-smart-life-tuya/18362

**Verdict:** anecdote with mixed results. 20 MHz is near-universal advice, but the only ESP-specific "fix" thread has as many failures as successes, and one retraction. The guide should present it as low-cost hygiene, not as a diagnosed cause.

## 2. WPA3 / WPA2-WPA3 transition mode and PMF required

**Reported symptoms**
- **Never connects on a transition-mode SSID; WPA2-only works.**
  - ESPHome on ESP-IDF: `[W][wifi:442]: No matching network found!`
  - Source: esphome/issues#2736, comment from 2022 on an ESPHome 2022.8.0 build. https://github.com/esphome/issues/issues/2736
  - In the same thread, another user reports transition ("Mixed Mode") works on ESP8266 and ESP32 with the Arduino framework.
- **ESP32-CAM on WPA2/WPA3 fails; WPA2-only works.**
  - Log: `[16:17:21][W][wifi_esp32:633]: Event: Disconnected ssid='IoTNetwork' bssid=redacted reason='Authentication Failed'`, preceded by `state: auth -> init (600)`.
  - The reporter: "if i switch the nework to wpa2 it's fine, with wpa3 enabled -> auth failed".
  - Source: esphome/issues#4362, 2023-03-27. https://github.com/esphome/issues/issues/4362
- **ESP8266 NodeMCU fails on WPA2/WPA3 after an ESPHome update; WPA2-only works.** esphome/issues#4192, 2023-02-17. https://github.com/esphome/issues/issues/4192
- **ESP8266 cannot use WPA3 at all on the Arduino SDK** [maint-ish]. esphome/issues#3971, 2022-12-27. https://github.com/esphome/issues/issues/3971
- **PMF "force" in transition mode (Synology MR2200ac).**
  - With PMF forced, the ESP32 scan lists the SSID with authmode 0 and cannot connect.
  - With PMF optional, it connects over WPA2.
  - Source: espressif/esp-at#498, 2021-01-06. https://github.com/espressif/esp-at/issues/498
- **Espressif explanation of the "not found" codes** [maint], espressif/esp-idf#13542, 2024-04-04. https://github.com/espressif/esp-idf/issues/13542
  - Reason 211 `NO_AP_FOUND_IN_AUTHMODE_THRESHOLD` is emitted on "Received WPA3-Personal disable transition bit".
  - Reason 210 `NO_AP_FOUND_W_COMPATIBLE_SECURITY` covers, among others, "WPA AP beacon recieved but sta has set PMF required configuration", "Station SAE H2E disabled, which is required by AP" and "AP's AKM suite is 'SAE Extended Key' but AP does not have H2E enabled".
  - In that thread, end customers hit 210/211 after a firmware rebase, and a later rebase fixed it. The stack itself changed behaviour across versions.
- **PMF with UniFi: slow reconnect and repeated deauths** [maint], espressif/esp-idf#8192, 2022-01-04. https://github.com/espressif/esp-idf/issues/8192
  - ESP log: `E (7394) wifi:Association refused temporarily, comeback time 1048 mSec`
  - AP log (UniFi nanoHD): `kernel: ra0: (MlmeDeAuthAction)Send DEAUTH frame with ReasonCode(2) to <mac>`
  - Pattern: connection time "went from 2s to 10-20-40s".
  - Espressif: "the AP responds with the Assoc resp ,with a come back time of 1 sec. This is expected as PMF is enabled and the STA info is not cleared from the AP". With STA PMF off, it connects at once.
  - The IDF-side fix was a ~20 ms delay between the station's Deauth and Auth, in release/v4.4.
  - Same UniFi "Association refused temporarily" pattern: espressif/arduino-esp32#7968, 2023-03-16. https://github.com/espressif/arduino-esp32/issues/7968
- **Vendor guidance [doc]:** ASUS "How to improve compatibility of IoT device with ASUS WiFi 6 (802.11ax) router" (updated 2024-07-22) says to disable "Protected Management Frames". https://www.asus.com/us/support/FAQ/1042475
- **shelly.guide [doc-adjacent]:** "WPA3 and mixed WPA2/WPA3 modes cause connection failures on several Shelly generations."
- **Other vendor communities [summary-only]:**
  - Shelly EM fixed by switching WPA2/WPA3 to WPA/WPA2. https://community.home-assistant.io/t/solved-shelly-em-wont-connect-to-wifi/664813
  - Tuya/Teckin plugs could not join an eero Pro 6 with WPA3 enabled. https://community.eero.com/t/35hw8vm/teckin-smart-life-tuya-wifi-plugs-and-wpa3
- **Counter-report [summary-only]:** one ESP8266 user said moving *to* WPA2/WPA3-Personal fixed their connection (same search set).

**Fix that worked:** WPA2-PSK (AES)-only SSID for IoT, or PMF "optional/capable" instead of "required". ESPHome's default `min_auth_mode: WPA2` [doc] still allows WPA3.

**Count:** n≥7 independent across ESPHome, Espressif, Shelly and Tuya ecosystems, 2021–2024.

**Verdict:** well-supported pattern.
- Strongest for ESP8266, which has no WPA3 on the Arduino SDK.
- Strongest for "PMF required" or "transition disable" APs, where 210/211 behaviour is documented by Espressif.
- The UniFi plus PMF reconnect delay was confirmed by Espressif from captures.

## 3. Band steering / one SSID across 2.4 and 5 GHz

**Reported symptoms**
- **Intermittent never-connect on a dual-band single-SSID router, cleared by disabling 5 GHz.**
  - Log: `[W][WiFiGeneric.cpp:353] _eventCallback(): Reason: 202 - AUTH_FAIL`
  - The condition is sticky: "When it fails, it is consistent".
  - Source: espressif/esp-idf#5935, opened 2020-10-02, 40 comments. https://github.com/espressif/esp-idf/issues/5935
  - Reproduced on a Synology AC2600, TP-Link EAP225 pairs and Google WiFi, plus "a site that uses Ubiquiti routers".
  - A product vendor in the thread: "hundreds of issues where customers are having this issue on select equipment in dual band... Only occurs with our esp32-wroom product."
  - Another poster: "I was unable to connect until I disabled the 5ghz on my router."
- **"Connects only every second time" (Fritz!Box "double-hit").** espressif/arduino-esp32#2501, opened 2019-02-24, 401 comments. https://github.com/espressif/arduino-esp32/issues/2501
  - Logs: `[W][WiFiGeneric.cpp:357] _eventCallback(): Reason: 202 - AUTH_FAIL` and `[W][WiFiGeneric.cpp:391] _eventCallback(): Reason: 15 - 4WAY_HANDSHAKE_TIMEOUT`
  - A 2020-06-14 tally in the thread lists "Bad" routers: FritzBox 6490/7490/7590, Fritz repeaters 2400/1160, Netgear WN2000RPTv3. Most are dual band. "Good" routers are mostly single band. The poster: "This table seems to suggest that 'dual band' does play a role." https://github.com/espressif/arduino-esp32/issues/2501#issuecomment-643733428
  - The thread's practical workaround was "disconnect, delay a few seconds for the router to drop its negotiation queue and try again" and/or turn off "PMF ..., band steering ..., wpa2 not 3".
- **Tasmota FAQ [doc]:** "Band steering works by responding only to 5 GHz association requests and not the 2.4 GHz requests". "Disabling band steering may resolve connectivity issues." https://tasmota.github.io/docs/FAQ/
- **Tasmota on ASUS.** arendst/Tasmota#7770, 2020-02-22, 223 comments. https://github.com/arendst/Tasmota/issues/7770
  - Pattern: after power-cycling, devices "refuse to reconnect ... The only remedy is to reboot router".
  - Fixes that worked for different posters: adding the ESP MAC to the 5 GHz reject list; turning off Smart Connect; separate SSIDs; on a TP-Link AX20, disabling "intelligent connection".
- **Tasmota on UniFi.** arendst/Tasmota#12676, 2021-07-18. Band steering "Prefer 5G" was in place; the maintainer: "Band Steering is very bad for all devices that are 2.4GHz". The thread's actual fix was SetOption56 0. https://github.com/arendst/Tasmota/issues/12676
- **ESPHome comments:**
  - On #1658 (2020-11-27, Ruckus), a commenter says devices "dying regularly" suggests band steering "ignoring few association requests ... over and over again". https://github.com/esphome/issues/issues/1658
  - On #4893, a commenter blames UniFi "Band Steering for 2.4 GHz only devices".
  - On #6311 (2025), one poster: "everything was solved with setting on wifi radio to 2.4G only".
- **Vendors:**
  - UniFi "Enhanced IoT Connectivity" turns band steering off, per HostiFi's test (updated 2026-10-09). https://www.hostifi.com/support/unifi-what-does-enhanced-iot-connectivity-do-in-unifi
  - ASUS FAQ: turn off Smart Connect [doc].
  - shelly.guide: avoid band steering [doc-adjacent].

**Fix:** a dedicated 2.4 GHz-only SSID for IoT, or disable band steering. Some ASUS routers allow a 5 GHz MAC reject.

**Count:** n≥10 independent, 2019–2025.

**Verdict:** well-supported pattern. The device-side signature is one of:
- (a) repeated 202 `Authentication Failed` or 15 `4-Way Handshake Timeout` on a network whose credentials are correct;
- (b) it connects on the second attempt or after a router reboot;
- (c) it works immediately once 5 GHz is off.

## 4. Minimum RSSI / client steering / "roaming assistant"

**Reported symptom:** repeated forced disconnects of weak-signal clients.
- A UniFi user "tried values from -70 to -85, and any setting got them booted off the WiFi altogether repeatedly". Disabling min RSSI stopped it [summary-only]. https://community.ui.com/questions/Minimum-RSSI-values-are-not-being-honored-/1499fca9-9045-4c38-9433-2431349e29ac
- Counter-example in the same search set: raising the threshold from -67 to -75 fixed a garage device [summary-only].
- Tasmota#12676 poster had already "Disabled meshing, Airtime Fairness and Mininmum RSSI" on UniFi. The disable is not tied to a result.
- No device-side log line was found that is attributed to min-RSSI kicks.

**Verdict:** anecdote; no ESP-specific evidence. The likely signature would be an AP-initiated deauth or disassoc while RSSI is near the threshold, followed by an immediate reconnect to the same AP. That is unverified in the sources.

## 5. 802.11r / 802.11k / 802.11v (fast roaming, BSS Transition)

**Reported symptoms**
- **ESP32-C6 with FT enabled in STA config cannot join a TP-Link WPA2-PSK SSID with 802.11r on.** It disconnects with reason 211 `NO_AP_FOUND_IN_AUTHMODE_THRESHOLD`. With 802.11r off it connects. Espressif reproduced and fixed this in IDF ≥5.3, backported [maint]. espressif/esp-idf#13849, 2024-05-24. https://github.com/espressif/esp-idf/issues/13849
- **TP-Link Deco mesh, same SSID on both bands.** esphome/issues#5509, 2024-02-22. https://github.com/esphome/issues/issues/5509
  - A commenter: "disable fast roaming if it is not allowed (only esp32 supports that), disable BSS (the same)".
  - The OP's companion HA thread says disabling fast roaming gave "no immediate change". https://community.home-assistant.io/t/esphome-device-wifi-connection-issues-within-a-mesh-environment/693002 (same reporter; counts once).
- **UniFi "Enhanced IoT Connectivity" disables BSS Transition (802.11v) and Fast Roaming (802.11r)** per HostiFi's test. "Some can't handle 802.11v."
- **On #6311,** a maintainer posted "known working settings for an IoT network" (screenshot). A user replied they "disable `BSS Transition`" on a single-AP network.
- **ESPHome docs [doc]:** `enable_btm` (802.11v) and `enable_rrm` (802.11k) exist "Only on `esp32`". They are opt-in, so default firmware does not use 11k/v.

**Verdict:** anecdote for "11r/k/v on the AP breaks a non-FT ESP". No clean ESP report shows a plain (non-FT) ESP failing only because the AP advertises 11r. Moderate for the specific IDF bug (FT-enabled STA with FT AP gives 211, now fixed). The common advice to disable these features for IoT SSIDs is precautionary.

## 6. DTIM and power save (`power_save_mode` LIGHT vs NONE)

**Reported symptoms**
- **Associated, but slow or unreachable; entities go "unavailable" while the router still shows the client.**
  - HA write-up, 2026-10-12, single detailed report with captures. https://community.home-assistant.io/t/why-power-save-mode-can-lead-to-slow-or-flaky-esphome-devices-with-some-mediatek-based-aps/1028573
  - Symptoms: "70–95% packet loss", replies "0.5–3 seconds late", ESPHome API "Handshake timed out.", OTA failing partway, sensor updates on time but commands to the device slow.
  - Mechanism claimed: the AP fails to set the client's bit in the beacon TIM under certain AID combinations. This was seen on MediaTek-based UniFi nanoHD and the original UDM. Stale AIDs after a channel change make it worse.
  - Fix: `power_save_mode: none` on mains-powered ESP32s. ESP8266 is unaffected, since its default is NONE.
  - No replies yet. Treat it as one strong report.
- **ESP-IDF builds disconnect from HA unless `power_save_mode: none` or `fast_connect: true` (UniFi v6 APs).** esphome/issues#5754, 2024-05-01. https://github.com/esphome/issues/issues/5754 (Later comments found PSU noise was also involved.)
- **Beacon timeout, then a dead network stack, under `WIFI_PS_MIN_MODEM` with Ubiquiti APs** [maint]. espressif/esp-idf#11615, 2023-06-07. https://github.com/espressif/esp-idf/issues/11615
  - Logs: `wifi:m f null` and `wifi:bcn_timout,ap_probe_send_start`
  - Reporter: "It seems that using the 'WIFI_PS_MIN_MODEM' power saving mode and connecting to Ubiquiti appliances trigger the problem more often."
  - Espressif found a "mistake for Wi-Fi power-save state machine". The reporter confirmed it gone after v4.4.4. This was an ESP bug that the AP environment exposed.
- **Beacon timing shift with UniFi multi-BSSID** [maint], esp-idf#8192. Espressif from a capture: "couple of beacons have not been transmitted by the AP after STA comes out of power save ... Can you disable the power save on esp32 and check".
- **ARP stops being answered while sleeping (Tasmota/ESP8266, Mikrotik hAP AC and wAP; also seen with Aruba at work).** arendst/Tasmota#7098, 2019-12-03. https://github.com/arendst/Tasmota/issues/7098
  - `Sleep 0` fixed it.
  - Maintainer: "The actual default of DTIM is 3 in most routers' default... the router is not respecting the DTIM time ... and it is requesting the ARP while the device is sleeping?"
- **26-device Ubiquiti test (ESP8266).** arendst/Tasmota#5469, 2019-03-14. "0 WiFi reconnects during over 1400+ tested hours with sleep disabled" vs "roughly every 10 hour" with dynamic sleep 50. https://github.com/arendst/Tasmota/issues/5469
- **ESP32 ignores the AP's 24 Mbps minimum rate and falls to 6 Mbps; `power_save_mode: none` helps.** esphome/issues#6764, 2025-02-18. https://github.com/esphome/issues/issues/6764
- **Asus RT-AC68U with ESP8266.** SNBForums, 2019-03-28: "For me fixed that I disabled powersaving on the devices, wifi powersave to off." https://www.snbforums.com/threads/problems-with-esp8266-devices-using-merlin-rt-ac68u.55796/
- **Docs [doc]:**
  - ESPHome WiFi docs: `LIGHT` is "Default for ESP32"; power saving modes "generally also decrease the reliability of the WiFi connection". https://esphome.io/components/wifi/
  - ESPHome FAQ: "Reducing the Delivery Traffic Indication Message (DTIM) interval in the Wi-Fi access point ... may help improve Wi-Fi reliability and responsiveness." https://esphome.io/guides/faq/
  - shelly.guide: "Leave DTIM at 1–3"; avoid U-APSD ("causes dropped packets on several Shelly generations").
- **Constraint [doc/field]:** `power_save_mode: none` cannot be used with ESP32 BLE/Bluetooth proxy, because the coexistence stack requires modem sleep (esphome/issues#5754; HA write-up).

**Count:** n≥8 independent, 2019–2026, plus Espressif-confirmed ESP-side PS bugs.

**Verdict:** well-supported pattern. Signature:
- the AP shows the client associated with good RSSI;
- ping is lossy and slow (hundreds of ms to seconds) or ARP goes unanswered;
- HA/API timeouts, "unavailable" flapping, OTA failures;
- occasionally `Beacon Timeout`;
- traffic from the device keeps flowing while traffic to it stalls;
- all of it clears with `power_save_mode: none` or Tasmota `Sleep 0`.

Lower DTIM (1–3) is the AP-side lever. AP firmware bugs in TIM handling (MediaTek) are a newer, single-source claim.

## 7. Multicast enhancement, mDNS, IGMP snooping, multicast-to-unicast, proxy ARP

**Reported symptoms**
- **"Offline" in the ESPHome dashboard (mDNS `.local` resolution fails) a few minutes after boot, while still pingable by IP and working in HA.** esphome/issues#6311, opened 2024-10-07, 147 comments. https://github.com/esphome/issues/issues/6311
  - OP: "the ESP32 all drop off after some amount of time. When I reboot the ESP32 they work for some time again ... Devices do not go down, are pingable and usable in Home Assistant".
  - With avahi: device shown but "failed to resolve" / "timeout reached".
  - AP reboot fixed it, at least temporarily, on: UniFi NanoHD plus UDM SE ("I enabled IGMP Snooping ... Resolution was to reboot the AP"); TP-Link Archer C6 on OpenWrt; UniFi (via "reconnect" client).
  - Maintainer [maint]: "Some of the older 7.x unifi releases drop multicast traffic after they have been running for an extended period of time."
  - Maintainer on a capture: "outbound multicast works from the device since you can see it after it sends its initial announcement, but questions are either never received (seems most likely) or fail to parse".
  - Maintainer: "we have at least 3 distinct potential issues going on in this issue report."
  - The ESP-side mdns stack swap (esphome/esphome PR 8378, ESPHome 2025.3) fixed it for several posters but not all.
- **mDNS only for a few minutes after boot.** esphome/issues#6076, 2024-07-24. https://github.com/esphome/issues/issues/6076
  - Log: `WARNING Can't connect to ESPHome API for <name>.local: Error resolving IP address: [Errno -5] No address associated with hostname (APIConnectionError)`
  - A commenter points at ASUS "LAN - IPTV - 'Enable multicast routing'" being off by default on mesh setups.
- **UniFi Multicast Enhancement.**
  - HA thread (OP 2023-02-07): one poster fixed offline ESP32s by "Turning off 'Multicast Enhancement' on the SSID". Another said Multicast Enhancement "keeps turning ON at random intervals". https://community.home-assistant.io/t/if-you-run-a-unifi-access-point-and-your-esp32s-keep-going-offline/531982
  - UniFi community: `.local` names unresolvable for hours with Multicast Enhancement enabled and IGMP Snooping disabled; unresolved [summary-only]. https://community.ui.com/questions/Multicast-Enhancement-and-HomeKit/a7d63912-36fd-4e07-8ce1-317f3e6c1ffd
- **Mechanism hint (non-ESP device, Realtek AmebaZ2):** a UniFi AP with Multicast Enhancement "delivers IPv4 mDNS to IGMP members and no IPv6 mDNS at all" [summary-only]. https://github.com/AndrewDemsDS/hisense-w41h1/pull/135
- **Switch multicast filtering.** HA thread "ESPHome Devices 'Offline' but only for dashboard status" (2022-03 to 2025): "My solution was to allow 'unregistered forward' in the multicast filter-rule of my switch" (2023-09-29). Other posters fixed it with an Avahi reflector, multicast forwarding (224.0.0.251) between VLANs, or ping-based status. https://community.home-assistant.io/t/esphome-devices-offline-but-only-for-dashboard-status/403141
- **IGMP query handling (mechanism).** espressif/arduino-esp32#12408 (2026-02-25, Ethernet path) shows the ESP not answering IGMP General Queries, so the UniFi IGMP snooping table entry expires. "After some time, the timer expires because the 'IGMP General Query' is not answered." The reporter confirms Wi-Fi answered correctly in their test. https://github.com/espressif/arduino-esp32/issues/12408
- **ARP / multicast helper.** Tasmota#7770: on Mikrotik, "Multicast helper" (ARP handling) settings mattered ("Mikrotik routers do not have any problems anymore with enabling ARP treatment"). Tasmota FAQ [doc]: "WebUI unavailable but device can be controlled: Some routers have issues with ARP implementation". Tasmota offers `SetOption41` "Force sending gratuitous ARP (Wi-Fi keep alive) every x seconds".
- **Conflicting advice:**
  - shelly.guide says avoid IGMP snooping ("designed for streaming traffic and interfere with small, infrequent IoT packets").
  - A Tasmota#7770 poster recommends "Enable IGMP Snooping, DTIM Interval 1, Disable WMM ...".
- **Proxy ARP:** a UniFi user listed Proxy ARP among enabled settings on an ESP IoT SSID [summary-only]; no outcome. No ESP evidence found either way.
- **Confounder (ESP-side, not AP).** "mDNS stops working after two minutes" (espressif/arduino-esp32#3886 2020-04-09; #4406 2020-10-10) was an ESP mDNS announce/TTL bug, "mostly fixed in ESP32-Arduino 2.0.2". https://github.com/espressif/arduino-esp32/issues/4406
  - Log there: `Failed to resolve host name 'esp32.local': Timeout reached`.
  - The 3h20m mDNS loss in esphome/issues#1196 was traced to DHCP (see §16).

**Count:** n≥8 independent for the "mDNS fails, IP works, AP reboot temporarily fixes" pattern (2022–2025).

**Verdict:** well-supported symptom pattern, but the root cause is split between AP/switch multicast handling (Multicast Enhancement, IGMP snooping pruning, old UniFi firmware) and ESP mDNS stack bugs. Diagnostic split used in the field:
- if a Linux `avahi-browse` never sees the device's *answer* to a query, but did see its boot announcement, suspect inbound multicast delivery (AP/IGMP/power save);
- if the device answers but resolvers drop it, suspect the ESP stack.

## 8. Client isolation, guest network, IoT VLAN

**Reported symptom:** the device is online (in the router client list, cloud works) but HA cannot discover or reach it, and ESPHome shows it "offline".

**Evidence**
- **ESPHome FAQ [doc]:** "ESPHome uses mDNS to discover devices ... Anything that stops multicast reaching ESPHome breaks it". For subnets: "Enable Avahi on both subnets ... Enable UDP traffic from your ESPHome device's subnet to 224.0.0.251/32 on port 5353." It also says a node "whose address cannot be resolved at all is shown as 'offline'".
- **TP-Link Deco.** esphome/issues#5509: on the guest network, "devices on the main network and the guest network can't speak to each other out of the box".
- **shelly.guide [doc-adjacent]:** client isolation means devices "can reach the internet but not each other"; avoid captive portals and guest networks.
- **IoT VLAN.** HA thread 403141: an IoT VLAN DHCP DNS change brought nodes online (1); multicast forwarding between VLANs (1).
- **Lumiastream Tuya help: AP isolation blocks local control** [summary-only].

**Verdict:** well-supported by mechanism and documentation, though not a "reliability" fault. Signature: unicast to the internet works, local discovery and control fail from day one rather than after minutes.

## 9. Airtime fairness

- SNBForums 2019 (RT-AC68U, ESP8266): the Asuswrt-Merlin developer advised "disabling airtime fairness, beamforming, etc..." No outcome was reported for that change.
- HA "ESP8266 Wifi and Asus AX routers" (2023–2025): turning Airtime Fairness off gave "Some relief" (1 poster). https://community.home-assistant.io/t/esp8266-wifi-and-asus-ax-routers/558938
- Tasmota#7770: "I tried disabling airtime fairness and universall beamforming, did nothing!" (1 poster).
- Tuya third-party help page says airtime fairness/WMM can make devices "fall off" [summary-only].

**Verdict:** anecdote. No device-side signature found.

## 10. Minimum data rates / disabling 802.11b

- **UniFi "Minimum Data Rate Control" on auto; ESP32s with BLE go offline "despite the ESP's still remaining connected to the AP".** HA thread, OP 2023-02-07. Fixed rate 11 or 12 Mbps. Outcomes: 3 confirmed, 2 mixed, 4 disputed or unresolved. https://community.home-assistant.io/t/if-you-run-a-unifi-access-point-and-your-esp32s-keep-going-offline/531982
- **ESP32 does not honour an AP's 24 Mbps minimum and falls to 6 Mbps** (ESP8266 does honour it). esphome/issues#6764, 2025-02-18.
- **shelly.guide [doc-adjacent]:** minimum rate "6–12 Mbps", "Do not set it higher than 12 Mbps". A too-high minimum makes edge devices "fail to associate at all".
- **UniFi community:** a minimum above 11 Mbps effectively blocks 802.11b-only clients [summary-only].

**Verdict:** moderate for "do not set the minimum rate above 12 Mbps on IoT SSIDs" (mechanism plus vendor advice). Anecdote for "fixed 11–12 Mbps fixes UniFi offline": the thread is split. The likely signature is association failures at edge RSSI, or loss of frames the ESP sends at low rates. No log line was attributed.

## 11. WiFi 6-only / 802.11ax features (TWT, OFDMA, Agile Multiband)

**Evidence**
- **ASUS FAQ [doc] (2024-07-22).** For IoT devices: disable "802.11ax / WiFi 6 mode", "Wi-Fi Agile Multiband", "Target Wake Time", "Protected Management Frames", and turn off "Smart Connect". https://www.asus.com/us/support/FAQ/1042475
- **Tasmota FAQ [doc]:** "Some Tasmota devices also have issues with OFDMA (WiFi 6) enabled on the 2.4GHz band. Disabling OFDMA can solve problems with WiFi failing to connect."
  - This entry was added after Tasmota#7770, where one poster wrote: "Disabling OFDMA on the 2.4GHz band solves the wifi connectivity issues for me ... just started happening when I upgraded to WiFi6".
- **ASUS AX routers.** Tasmota#7770, another poster: "the only required change was disabling WiFI 6".
- **HA "ESP8266 Wifi and Asus AX routers" (2023-04 to 2025-09; RT-AX88U, ZenWiFi XT8, RT-AX68U, RP-AX58, RT-BE3600 and others).**
  - n=7 reporting drop-and-no-reconnect.
  - Router syslog: `wlceventd_proc_event(503): eth4: Deauth_ind <mac>, status: 0, reason: Deauthenticated` right after a successful auth and assoc.
  - The most-confirmed fix (4 posters) was device-side: force ESP8266 to 802.11g (`WiFi.setPhyMode(WIFI_PHY_MODE_11G)`).
  - Router-side "Legacy" 2.4 GHz mode fixed it for 1 poster.
- **ESPHome docs [doc]:** "There is a known compatibility issue with some routers when ESP8266 devices use 802.11n; you can work around it by limiting the ESP to 802.11g with `phy_mode: 11G`."
  - Tasmota#7770 traced it to the ESP8266 NONOS SDK disabling WMM from Arduino core 2.6.0: "WMM is supported only in 802.11n. By disabling 11n in the client device ... the router won't try to use WMM".
- **UniFi U6-Lite (WiFi 6).** Tasmota#24374, 2026-01-20. Symptoms: ping "3ms to 2869ms", "MQTT reconnects every 3-5 minutes despite WiFi showing connected". Replacing the U6-Lite with a UAP-AC-M "immediately and permanently resolved" it (1 poster). Firmware vs AP class is not separable. https://github.com/arendst/Tasmota/issues/24374
- **TWT itself.** The ESP-side iTWT bugs (espressif/esp-idf#13344, #18352, #18623) only matter when the firmware negotiates TWT (ESP32-C6/C5 with explicit TWT setup). They are not triggered by the AP merely offering TWT. No field report ties AP-advertised TWT to ESP32 (non-ax) failures.

**Verdict:**
- Well-supported for ESP8266 on AX routers: the 11n/WMM interaction; force 11g or Legacy mode.
- Moderate for ESP32-class: vendor advice (ASUS), a Tasmota docs entry and a few anecdotes.
- No ESP32 log signature found beyond "drops without clear reason, AP logs a deauth right after assoc".

## 12. Auto channel optimization moving channels

**Evidence**
- **HA MediaTek write-up (2026-10-12):** "turn off the nightly Channel AI automation, and restart the AP after any channel change". A channel change leaves stale AIDs that worsen the TIM bug (§6).
- **Tasmota FAQ [doc]:** "Disable Auto Channel in your Wi-Fi router"; "Disable any channel surfing, band changing and similar features."
- **shelly.guide [doc-adjacent]:** "Automatic channel selection means the router may move mid-operation".
- **HA 531982:** fixed channel and TX power instead of auto helped (1 poster).
- **esphome/issues#6311:** on a Keenetic mesh, mDNS trouble "due to WiFi channel was overloaded, solved by channel change" (1).
- **UniFi community:** "every night at midnight I have multiple devices disconnect and reconnect" [summary-only]. https://community.ui.com/questions/Nightly-Channel-Optimisation/275d8fb0-7aac-48bb-9d22-502ebf83bd42
- **ESPHome docs [doc], related mechanism:** `fast_connect` (and the stored BSSID/channel, default `flash` on ESP32) can try the old channel first; "if the connection attempt fails, ESPHome will still perform a scan".

**Verdict:** anecdote to moderate. Signature: disconnect clusters at a fixed clock time (the optimization schedule), or problems starting after the AP changed channel and clearing after an AP reboot.

## 13. Mesh: node hopping and wireless backhaul

**Reported symptoms**
- **Different failure reason on each attempt, each against a different BSSID of the same SSID (TP-Link Deco mesh, 5 nodes, both bands on one SSID).** esphome/issues#5509 (2024-02-22) and the same reporter's HA thread 693002 (n=1). Verbatim lines with SSID and BSSID redacted:
  - `[W][wifi_esp32:458]:	Event: Disconnected ssid='<ssid>' bssid=<bssid> reason='Not Authenticated'`
  - `[W][wifi_esp32:458]:	Event: Disconnected ssid='<ssid>' bssid=<bssid> reason='Authentication Failed'`
  - `[W][wifi_esp32:455]:	Event: Disconnected ssid='<ssid>' reason='Probe Request Unsuccessful'`
  - `[W][wifi_esp32:458]:	Event: Disconnected ssid='<ssid>' bssid=<bssid> reason='Auth Expired'`
  - `[W][wifi_esp32:458]:	Event: Disconnected ssid='<ssid>' bssid=<bssid> reason='4-Way Handshake Timeout'`
  - `[W][wifi_esp32:458]:	Event: Disconnected ssid='<ssid>' bssid=<bssid> reason='Association Expired'`
  - Behaviour: it often tries a weaker node first, lands on a distant node, and OTA fails mid-update.
  - Counter-report in the same HA thread: a 6-node Deco with 80+ clients (about 20 ESPHome/Tasmota) "working fine".
- **ASUS ZenWiFi BE30000 WiFi 7 mesh with MLO wireless backhaul.** esphome/issues#6202, 2024-08-24, plus 1 confirming poster on ASUS AiMesh. ESP32-C3 could not connect at all. Once the network was "one-SSID-per-AP it finally worked, and kept working even when I upped the security to WPA2/WPA3-Personal". https://github.com/esphome/issues/issues/6202
- **Google Nest WiFi mesh (router ch 11, point ch 1).** espressif/esp-idf#8192 comment (thread 2022): the device bounces between nodes:
  - `I (10209) nwifi: Disconnected from <ssid>, bssid: <bssid>, reason: 2`
  - `I (12279) nwifi: Disconnected from <ssid>, bssid: 00:00:00:00:00:00, reason: 205`
  - "I think the device is trying to connect to both APs on the mesh network and keeps getting bounced around."
- **Google WiFi with multiple 2.4 GHz BSSIDs.** esp-idf#5935: a device moved to another room has "a *very* small chance" of associating properly.
- **UniFi mesh (Sonoff T1, Tasmota).** Tasmota#24374: "Device stays connected to distant AP instead of switching to closer ones", with latency spikes and MQTT reconnects.
- **UniFi multi-AP, hidden SSID plus `fast_connect`.** "some devices connected to the wrong AP". Fix: `bssid:` plus `fast_connect: true`, or a separate SSID per AP (HA, 2023-09-09, n=2). https://community.home-assistant.io/t/issues-with-esps-and-unifi-aps/612275
- **Tasmota FAQ [doc]:** "Disable Wi-Fi Repeaters and Mesh Networks." "The same Mesh may be stable in one area and lead to unwanted Tasmota reconnects in other areas".
- **ESPHome docs [doc]:** `fast_connect` "connects to the first network the ESP sees". With hidden networks "ESPHome cannot determine which access point has the best signal strength".
- **Tasmota SetOption56/57 [doc]:** scan for the strongest AP on restart / re-scan every 44 min. In Tasmota#12676, SO56 itself caused a failure to reconnect after an AP restart, and turning SO56 off fixed it.

**Count:** n≥7 independent, 2020–2026.

**Verdict:** well-supported pattern. Signature:
- the reason code varies from attempt to attempt and the BSSID changes between attempts;
- or the device sticks to a far node with poor RSSI while a near node exists;
- or nothing works until the network presents one SSID per AP or the device is pinned to a BSSID.

ESP stations do not roam proactively without 11k/v (opt-in on ESP32), and wireless backhaul adds latency. These are plausible mechanisms.

## 14. GTK (group key) rekey interval

**Evidence**
- **Some ESP8266 nodes lose connectivity exactly at each GTK rekey (UniFi nanoHD), with a ~30 s blackout; other nodes on the same AP are unaffected.** esphome/issues#3415, 2022-07-01. https://github.com/esphome/issues/issues/3415
  - Tested at 3600 s and 28800 s.
  - The reporter later found the affected nodes all had more than one 1-Wire sensor *configured*: "Blackouts on GTK rekey interval happen only on chips with 1-Wire devices present". This points to CPU blocking during the group-key handshake rather than to the AP. n=1, confounded.
- **OpenWrt forum: clients appear connected but lose connectivity after a rekey.** The workaround is a longer `wpa_group_rekey`, or 0 at a security cost [summary-only]. https://forum.openwrt.org/t/xiaomi-wifi-r3p-pro-19-07-x-permanent-wifi-clients-unreachable-after-1-day/55844?page=2
- **Turris forum:** power-save clients may miss rekeying [summary-only]. https://forum.turris.cz/t/solution-found-for-wifi-clients-disconnects/6065
- **hostapd defaults** (quoted in a create_ap issue): group rekey defaults to 86400 s for CCMP and 600 s for TKIP [summary-only]. UniFi has an "Enable GTK rekeying every X seconds" option; a UniFi thread reports its 1-hour default caused hourly drops on *mesh APs* (not ESP).
- **Device-side code exists:** ESPHome would log `reason='Group Key Update Timeout'` (IDF 16). No field log with this string was found in the sources reviewed.

**Verdict:** anecdote; only one ESP report, and it was confounded. Signature to look for: drops or blackouts at exactly the AP's rekey period (often 3600 s on UniFi), possibly `Group Key Update Timeout`. Broadcast/multicast-dependent functions (ARP, mDNS) can fail while unicast still works.

## 15. Inactivity timeout (AP ages out idle stations)

- **Espressif engineer [maint]** in esp-idf#8192: "There should be a QoS NULL keep alive frame sent from ESP32 every 5s". An ESP32 STA normally refreshes the AP's inactivity timer, so AP inactivity kicks should be rare unless those frames are lost.
- **esp32.com threads "Wifi repeatedly disconnects after 291.992 seconds"** [summary-only; site bot-blocked]. ~300 s matches the common AP default, and one user traced it to reason code 4 (`Disassociated Due to Inactivity`). https://esp32.com/viewtopic.php?p=7076
- **Tasmota FAQ [doc]:** "keeping the network busy, e.g. by issuing a Ping from another host every 20 seconds"; `SetOption41` gratuitous-ARP keep-alive.
- **Unattributed pattern:** esphome/issues#3152 (2022-03-17, OpenWrt AR9330) logged a disconnect every 15 minutes, then the device vanished: `daemon.info hostapd: wlan0: STA <mac> IEEE 802.11: disassociated` (repeated). Cause unresolved; the poster reported a router restart and removing `api:` helped. https://github.com/esphome/issues/issues/3152

**Verdict:** anecdote. If it occurs, look for `reason='Disassociated Due to Inactivity'` (4) at ~300 s multiples.

## 16. DHCP problems (lease time, lease/ARP tables)

**Reported symptoms**
- **ESP32 loses connection after exactly 3 h 20 min (200 min), every time.** esphome/issues#1196, 2020-05-05. https://github.com/esphome/issues/issues/1196
  - Uptimes "00:48-04:09 = 3h21m / 04:24-07:44 = 3h20m ...".
  - Ping by IP keeps working; mDNS resolution then fails.
  - Several posters had Fritz!Box 7530/7590. One saw it on an Ethernet ESP32 with DHCP: "When using a static IP and no DHCP it works for more than 3 hours and 20 minutes ... If I switch back to DHCP I see every 200 minutes the disconnect."
  - n≈4.
- **Hourly drop equal to half the 7200 s lease (T1 renewal); a 3600 s lease fixed it** (MicroPython ESP32) [summary-only]. https://forum.micropython.org/viewtopic.php?p=62060
- **ASUS: the device shows in the router for 7–10 s and then disappears, until the router reboots.** Tasmota#7770.
  - Maintainer: "Probably your router is too blame. It stores leases (in arp table) which are not valid anymore."
  - Several posters (ASUS RT-AC86U, RT-AC2900, Merlin) were fixed by a device-side static IP outside the DHCP range. One also needed the guest network.
- **ASUS ZenWiFi XT8 / GT-AC5300.** Nodes "still appear online in the router ... but can't be pinged"; `manual_ip` fixed it (HA, 2022-04, n=1). https://community.home-assistant.io/t/esphome-nodes-randomly-disconnecting-from-asus-2-4ghz-band/409563
- **HA "ESP8266 Wifi and Asus AX routers":** static IPs "helped connecting and reconnecting" (n=2).
- **HA 2024-07-23:** repeated `reason='Auth Expired'`, `'Association Leave'`, `'4-Way Handshake Timeout'`, `'Probe Request Unsuccessful'` across router hardware. Fixed by a never-used static IP plus a new hostname (n=1, cause unexplained). https://community.home-assistant.io/t/esp32-wifi-connection-issue-across-multiple-devices-auth-expired-4-way-handshake/752694
- **SNBForums 2019 (RT-AC68U):** "Looks like they can authenticate with the router but cannot get an IP."
- **ESPHome FAQ [doc]** for random reconnects: "Give your ESPHome device a static IP."
- **Confounders:**
  - Arduino-ESP32 3.2.0 regression: an IP was obtained, then the device fell to `169.254.x.x` (espressif/arduino-esp32#11340, 2025-05-07; ESP-side).
  - IDF v4.4.5 issue where routers with >5 devices stopped serving DHCP and the ESP logged `D (134175) wifi:Send disconnect event, reason=201` (espressif/esp-idf#12178, 2023-09-01; firmware-side; resolved for the reporter on IDF v5.2).

**Count:** n≥7 independent.

**Verdict:** well-supported that a device-side static IP (`manual_ip`) fixes recurring drops on certain ASUS and Fritz!Box setups. The mechanism is not established: lease renewal timing at T1, or router ARP/lease-table staleness. Signatures:
- disconnects at a fixed period related to the lease (T1 = lease/2);
- the router lists the client but it has no IP or is unpingable;
- reconnection blocked until a router reboot after the ESP power-cycles.

## 17. Max clients per AP

- **HA community threads [summary-only]:** a TP-Link Archer C7 spec says "32+32" max but "recommended 25", and "about 15" in AP mode. Users saw drops at ~15 clients on an old AP. Practitioner rule of thumb: ~30 clients per 2.4 GHz radio. Some consumer routers have DHCP pools of ~128. https://community.home-assistant.io/t/maximum-wifi-smart-devices-that-can-be-connected-to-router/169645 and https://community.home-assistant.io/t/best-router-for-iot-misleading-wi-fi-specs/468861
- **shelly.guide [doc-adjacent]:** "Some ISP routers cap Wi-Fi clients at ten". The limit often cannot be changed.
- **SNBForums 2019:** the Merlin developer suggested keeping fewer than 32 clients per AP. For that poster it "did not help".
- **Counter-reports:** 46 ESPHome devices on a 3-node Keenetic mesh fine (esphome/issues#6311); 80+ clients on Deco fine.
- **Device-side code:** a full AP would show `reason='Too Many Associations'` (IDF 5) or association failure. No field log with that string was found.

**Verdict:** anecdote. Signature: new or rebooted devices cannot join while existing ones stay up; the count of associated clients sits at a round number (10/16/32).

## 18. Hidden SSID

- **ESPHome docs/FAQ [doc]:** "If you're using a hidden Wi-Fi network, make sure to enable `fast_connect` mode". With hidden networks "ESPHome cannot determine which access point has the best signal strength".
- **ESPHome 2025.8.0 regression:** hidden-SSID devices without `fast_connect: true` "will fail to connect". Fixed by a PR; `hidden: true` per network is also available. esphome/esphome#10361, 2025-08-21. https://github.com/esphome/esphome/issues/10361
- **Hidden SSID on channel 12 or 13 never connects; visible works** [maint]. espressif/esp-idf#18307, 2026-03-04, ESPHome 2026.2.4 / IDF 5.5.2. https://github.com/espressif/esp-idf/issues/18307
  - Espressif: "channel 12 -14 are not allowed in some country, so in default, sta will not use active scan in these channel, just recv beacon. If ap is hidden, it's beacon will not contian ssid, then sta can not scan it."
  - Fix: newer IDF with `ESP_WIFI_PASSIVE_HIDDEN_AP_SUPPORT`.
- **UniFi multi-AP, hidden plus `fast_connect`:** connects to the wrong (first-seen) AP (HA 612275, n=2).
- **Arduino WiFiMulti cannot use hidden SSIDs** (espressif/arduino-esp32#3325, #8217, #8272; titles only).

**Verdict:** well-supported (documented, plus several reports). Signature:
- `Probe Request Unsuccessful` / reason 201 (AP not found) on every attempt;
- or a connection to a far AP in a multi-AP network;
- worst on channels 12–13.

## 19. Channel 12/13 and country code

- **esp-idf#18307 (above):** passive-only scanning on 12–13 by default breaks hidden SSIDs there.
- **HA hidden-SSID thread:** a router that had moved to channel 13 broke ESP32-C3 devices while ESP8266 worked. Moving to channel 1 fixed it, confounded by an underscore in the SSID [summary-only]. https://community.home-assistant.io/t/esphome-esp32-unable-to-connect-wifi/621494
- **Counter-example:** a Tasmota ESP8266 device was happily on channel 13 in Tasmota#5469 status output.

**Verdict:** moderate for hidden SSID plus channel 12/13 (Espressif-explained); anecdote otherwise. Signature: 201 / `Probe Request Unsuccessful` even though phones see the network, especially after auto-channel lands on 12/13.

## 20. Beamforming / MU-MIMO

- **SNBForums 2019 (Merlin developer):** "I would disable Universal Beamforming as well as TurboQAM - both are non-standard extensions." No outcome reported.
- **Tasmota#7770:** one poster's ASUS checklist includes "Multiuser MIMO Disable, All Beamforming Disable", with initial testing "OK". Another poster says disabling universal beamforming "did nothing!".
- **ESP-side note:** ESP32-C6 beamforming-feedback questions (espressif/esp-idf#15839) concern ax-capable chips, not AP settings.

**Verdict:** anecdote. No ESP-specific symptom found.

---

## Vendor-specific patterns not tied to a single setting

- **Fritz!Box "connects only every second boot".** arduino-esp32#2501 (2019–2022): 202 `AUTH_FAIL` or 15 `4WAY_HANDSHAKE_TIMEOUT` on the first attempt after a reset, success on the retry. A Fritz OS beta and PMF on/off "does NOT help" (several posters).
  - Tasmota#14985 (2022-02-27, ESP32 vs Fritz!Box 7530; TP-Link fine): the fix was a new option.
  - Tasmota source [doc]: `SetOption142 - (Wifi) Wait 1 second for wifi connection solving some FRITZ!Box modem issues`, implemented as `WiFi.waitForConnectResult(1000)`. https://github.com/arendst/Tasmota/issues/14985
  - Arduino-ESP32 contributor (#11340): "Some access points, like some FritzBox (not limited to these) may need upto 1000 msec delay after `WiFi.begin`."
  - Espressif's IDF fix in #8192 (20 ms delay between the STA's pre-connect Deauth and Auth) addresses the same class: the AP had not finished processing the old association.
  - **Verdict:** well-supported. Signature: first connect after a reset fails with 202 or 15; an immediate retry succeeds.
- **ASUS: after an ESP power cycle, the AP refuses it until the router reboots.** Tasmota#7770 (many posters, 2020–2022). Fixes were spread across band-steering off, WiFi 6 off, and above all static IP outside the DHCP range (see §3, §11, §16).
- **UniFi:** recurring in #6311 (mDNS), #4893 (suspected but disproven), #5754 (power save), #3415 (GTK), HA 531982 (min data rate, multicast enhancement), esp-idf#8192 (PMF deauth) and #11615 (beacon timeout).
  - HostiFi's test of UniFi "Enhanced IoT Connectivity" (it disables band steering, BSS Transition and Fast Roaming, forces WPA2, and disables 5 GHz on the SSID) is the vendor's own packaged answer.

## Symptom → suspect AP setting (built only from the reports above)

| Device-side symptom (log text / reason / pattern) | Suspect AP setting(s) | Strength | Key sources |
|---|---|---|---|
| Never connects; `No matching network found!` or reason 210 `No AP found with compatible security` / 211 `No AP found in auth mode threshold`; WPA2-only SSID works | WPA3-only, WPA2/WPA3 transition with "transition disable", PMF **required**, SAE H2E/extended-key AKM | Well-supported | esphome#2736, esp-at#498, esp-idf#13542, ASUS FAQ |
| `reason='Authentication Failed'` (202) on WPA2/WPA3 transition, fine on WPA2 | Transition mode (ESP8266 or older stacks) | Well-supported | esphome#4362, #4192, #3971, shelly.guide |
| `Association refused temporarily, comeback time ~1000 mSec`; AP logs deauth ReasonCode(2); connect takes 10–40 s instead of 2 s after a reset | PMF enabled (capable/required) with an AP that keeps the stale STA (UniFi) | Moderate (Espressif-confirmed) | esp-idf#8192, arduino-esp32#7968 |
| 202 `AUTH_FAIL` / 15 `4-Way Handshake Timeout` with correct password, sticky for a while; works when 5 GHz is disabled | Band steering / single SSID on 2.4+5 GHz | Well-supported | esp-idf#5935, arduino-esp32#2501, Tasmota FAQ, Tasmota#7770 |
| First connect after a reset fails (202/15), retry seconds later succeeds | Fritz!Box (and some dual-band) AP state handling; PMF stale-association | Well-supported | arduino-esp32#2501, Tasmota#14985 (SetOption142) |
| Reason code changes on every attempt (`Not Authenticated`, `Authentication Failed`, `Auth Expired`, `4-Way Handshake Timeout`, `Association Expired`), BSSID changes each time; sticks to far node | Mesh with one SSID across nodes (same channel), wireless backhaul, fast roaming | Well-supported | esphome#5509, #6202, esp-idf#8192 (Nest), Tasmota FAQ |
| Associated with good RSSI but 70–95 % ping loss, 0.5–3 s replies, API "Handshake timed out", OTA fails; ARP unanswered; fixed by `power_save_mode: none` / `Sleep 0` | High DTIM / AP power-save buffering bugs (TIM), U-APSD | Well-supported (TIM claim single-source) | HA MediaTek post, Tasmota#7098, #5469, esphome#5754 |
| `Beacon Timeout` (200) / `bcn_timout,ap_probe_send_start` then dead stack under modem sleep | Power save interaction with AP beaconing (UniFi multi-BSSID); ESP PS bug (fixed IDF 4.4.4) | Moderate | esp-idf#11615, #8192 |
| `.local` stops resolving minutes after boot; IP ping and HA still work; AP reboot fixes it temporarily | Multicast Enhancement / multicast-to-unicast, IGMP snooping pruning (unregistered multicast dropped), old UniFi 7.x firmware; also ESP mDNS stack bugs | Well-supported pattern, split cause | esphome#6311, #6076, HA 403141, HA 531982 |
| Device online and has internet but never discoverable or controllable locally | Client/AP isolation, guest SSID, VLAN without mDNS reflection | Well-supported (documented) | ESPHome FAQ, shelly.guide, esphome#5509 |
| Drops at a fixed period (e.g. exactly 3 h 20 min, or every hour = lease/2); router lists the client but no IP or unpingable; fixed by on-device static IP | DHCP lease timing / router lease-ARP table (ASUS, Fritz!Box) | Well-supported (mechanism unclear) | esphome#1196, Tasmota#7770, HA 409563 |
| After an ESP power cycle, it cannot rejoin until the router reboots (ASUS) | Band steering / Smart Connect, WiFi 6 mode, router lease/ARP state | Well-supported (mixed fixes) | Tasmota#7770 |
| ESP8266 on an AX router drops and does not reconnect; router logs `Deauth_ind ... reason: Deauthenticated` right after assoc; fixed by forcing 11g | 802.11ax/WiFi 6 mode, WMM with 11n on ESP8266, OFDMA on 2.4 GHz | Well-supported (ESP8266) | HA 558938, Tasmota#7770, ESPHome docs `phy_mode: 11G`, Tasmota FAQ |
| ESP32 offline although still associated, on UniFi with min data rate "auto" | Minimum data rate control (set fixed ≤12 Mbps) | Anecdote (split thread) | HA 531982, esphome#6764 |
| `Probe Request Unsuccessful` (= reason 201) every attempt on a hidden SSID, especially on ch 12/13; or connects to a far AP | Hidden SSID (+ channel 12/13 passive scan) | Well-supported | esp-idf#18307, esphome#10361, ESPHome docs |
| Unavailability every few minutes on 20/40 auto, cleared by fixed 20 MHz (or just by AP restart) | 40 MHz / auto width on 2.4 GHz | Anecdote (mixed) | esphome#1237 |
| Disconnect cluster at a fixed clock time; trouble starts after a channel change, cleared by AP reboot | Auto/nightly channel optimization (Channel AI) | Anecdote–moderate | HA MediaTek post, Tasmota FAQ, shelly.guide |
| Blackout of ~30 s exactly at the rekey period (e.g. 3600 s); possible `Group Key Update Timeout` | GTK rekey interval | Anecdote (1 report, confounded) | esphome#3415 |
| `Disassociated Due to Inactivity` (4) at ~300 s | AP station inactivity timeout | Anecdote | esp32.com [summary-only], Tasmota FAQ |
| New devices cannot join while old ones stay; possible `Too Many Associations` (5) | Max clients per radio / DHCP pool size | Anecdote | HA threads [summary-only], shelly.guide |
| Repeated forced disconnects of weak clients | Minimum RSSI / roaming assistant | Anecdote | UI community [summary-only] |
| No ESP-specific signature found | Airtime fairness, beamforming/MU-MIMO, 802.11k/v advertised by AP | Anecdote | SNBForums, Tasmota#7770, HostiFi |
| `Auth Expired` (2) on every network, low RSSI vs a sibling board, fixed by `output_power: 8.5` or a different board | **Not an AP setting:** board RF/antenna/power | Well-supported confounder | esphome#4893, #4368, HA C3 threads |
