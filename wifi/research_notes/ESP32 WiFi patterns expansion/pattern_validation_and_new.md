# ESP32 WiFi Patterns — Validation of Practices 1–7 and Net-New Patterns/Scenarios

Scope note: Arduino-core focus. Where advice is ESP-IDF-only it is flagged. Where a source targets a specific core era (2.x vs 3.x), that is noted. "Corroboration", "Dissent", and "Net-new" are distinguished in each finding. Version currency verified against searches performed Sept 2026; several primary GitHub issues are from the 2.0.x era and are flagged as such.

---

## KQ1: Do reputable sources agree with practices 1–7? Any dissent?

### Takeaway
Practices 1, 2, 6, and 7 are broadly corroborated by RNT, Espressif examples, and the wider community. Practices 3 (event-handler thread model) is technically correct but under-documented in popular tutorials and widely misunderstood (some sources wrongly call it ISR context). Practices 4 (disable auto-reconnect + own retry, suppress ASSOC_LEAVE) and 5 (persistent(false)) are the most contested: the single most popular tutorial (Random Nerd) explicitly recommends the OPPOSITE — `setAutoReconnect(true)` + `persistent(true)` — and an arduino-esp32 issue argues the core should auto-reconnect on ALL reasons including ASSOC_LEAVE.

### Cited Findings

**Practice 1 (event-driven, register onEvent before begin, don't block on status()):**
- Random Nerd Tutorials explicitly recommends the event-driven approach with `WiFi.onEvent()` registering `ARDUINO_EVENT_WIFI_STA_CONNECTED`, `ARDUINO_EVENT_WIFI_STA_GOT_IP`, and `ARDUINO_EVENT_WIFI_STA_DISCONNECTED`, calling this "more resource-efficient" than polling `WiFi.status()` — [RNT: Reconnect ESP32 to WiFi](https://randomnerdtutorials.com/solved-reconnect-esp32-to-wifi/)
- Espressif ships this as a first-class example: `WiFiClientEvents.ino` in the core demonstrates registering handlers via `WiFi.onEvent()` — [arduino-esp32 WiFiClientEvents.ino](https://github.com/espressif/arduino-esp32/blob/master/libraries/WiFi/examples/WiFiClientEvents/WiFiClientEvents.ino)

**Practice 2 (treat GOT_IP as connected, DISCONNECTED as not, keep a volatile bool):**
- RNT and multiple tutorials treat `ARDUINO_EVENT_WIFI_STA_GOT_IP` as the "ready to do network I/O" signal and `..._DISCONNECTED` as the loss signal — [RNT: Reconnect ESP32 to WiFi](https://randomnerdtutorials.com/solved-reconnect-esp32-to-wifi/)
- Corroboration that GOT_IP (not CONNECTED) is the correct "usable" trigger: NTP/`configTime()` must not be called until "Wi-Fi is fully connected" i.e. IP obtained, or time sync fails — [ESPboards: NTP sync failure](https://www.espboards.dev/troubleshooting/issues/wifi/esp32-ntp-sync-failure/); [Zbotic NTP](https://zbotic.in/esp32-ntp-time-sync-get-accurate-time-without-rtc-module/)
- Caveat/nuance corroborated: the DISCONNECTED event "fires way too soon" and should be double-checked against `WiFi.isConnected()` before acting — supports keeping a flag but validating it — [RNT/community summary](https://randomnerdtutorials.com/solved-reconnect-esp32-to-wifi/)

**Practice 3 (handler is tiny, thread-aware; runs on arduino_events FreeRTOS task; mutex held; don't call onEvent/removeEvent or block inside):**
- The correct model is a FreeRTOS task, not an ISR: WiFi events "are triggered by lower layers" and dispatched via the Arduino event loop / event task — [ESP-IDF esp_event / Event Loop Library](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/system/esp_event.html)
- MISCONCEPTION FOUND (dissent that is actually wrong): a 2020 Arduino Forum thread claims onEvent callbacks "run in ISR context" and should be marked `IRAM_ATTR` with work deferred via `xQueueSendToBackFromISR()`. This is inaccurate for arduino-esp32 (callbacks run on the `arduino_events` task, IRAM_ATTR is not required), but the underlying advice — keep the handler tiny and defer heavy work — coincidentally matches the guide — [Arduino Forum: Context of ESP32 WiFi Callbacks](https://forum.arduino.cc/t/context-of-esp32-wifi-callbacks/683525)
- Corroborating the "keep it small / don't crash it" point: historical crashes in `WiFiGeneric.cpp` from bad indexing into `system_event_reasons[]` and reason-0 handling show the event path is fragile — [Issue #7406: reason 0 crash](https://github.com/espressif/arduino-esp32/issues/7406); [PR #8043](https://github.com/espressif/arduino-esp32/pull/8043)

**Practice 4 (disable core auto-reconnect, own retry from loop, suppress ASSOC_LEAVE + first disconnect):**
- DISSENT (strong, from the most-read tutorial): Random Nerd Tutorials lists `WiFi.setAutoReconnect(true); WiFi.persistent(true);` as a valid "automatic reconnection without manual intervention" approach — the opposite of disabling it — [RNT: Reconnect ESP32 to WiFi](https://randomnerdtutorials.com/solved-reconnect-esp32-to-wifi/)
- DISSENT (design-level): arduino-esp32 issue #7210 argues the core SHOULD auto-reconnect on ALL disconnect reasons (except intentional `esp_wifi_disconnect()`), aligning with ESP-IDF examples — i.e. the community pushes toward MORE auto-reconnect, not less. As of v2.0.4 the core excluded `WIFI_REASON_ASSOC_EXPIRE`, `WIFI_REASON_NOT_ASSOCED`, `WIFI_REASON_4WAY_HANDSHAKE_TIMEOUT`, `WIFI_REASON_GROUP_KEY_UPDATE_TIMEOUT`, and only reconnected for AUTH_EXPIRE and BEACON_TIMEOUT-onward (excluding AUTH_FAIL) — [Issue #7210](https://github.com/espressif/arduino-esp32/issues/7210)
- CORROBORATION of the ASSOC_LEAVE concern: reason 8 (ASSOC_LEAVE) means "the sending STA is leaving BSS" — the ESP32 initiated the disconnect itself; users see repeated reason-8 drops. This supports the guide's instinct to handle reason 8 specially (the guide suppresses reconnect on it) — [ESPEasy #1447](https://github.com/letscontrolit/ESPEasy/issues/1447); [ESP32 forum reason codes](https://www.esp32.com/viewtopic.php?t=349)
- CORROBORATION that manual/owned retry is a legitimate strategy: RNT's timer-based loop pattern uses `if ((WiFi.status()!=WL_CONNECTED) && (millis-prev>=30000)) { WiFi.disconnect(); WiFi.reconnect(); }` — a 30s owned retry cadence — [RNT: Reconnect ESP32 to WiFi](https://randomnerdtutorials.com/solved-reconnect-esp32-to-wifi/)
- The long-standing "guarantee connection" debate originates in issue #653 (2017): auto-reconnect was historically unreliable, motivating owned reconnect logic — [Issue #653](https://github.com/espressif/arduino-esp32/issues/653)

**Practice 5 (persistent(false) before first begin; NVS skips identical writes):**
- CORROBORATION: `WiFi.persistent(false)` "prevents writing to the NV FLASH when there is no need to, hence maximising its life" — [community summary via RNT search](https://randomnerdtutorials.com/solved-reconnect-esp32-to-wifi/)
- PARTIAL DISSENT: RNT's automatic-reconnect variant uses `WiFi.persistent(true)` — so persistent(false) is not universal advice; it is a deliberate wear/determinism tradeoff — [RNT: Reconnect ESP32 to WiFi](https://randomnerdtutorials.com/solved-reconnect-esp32-to-wifi/)

**Practice 6 (credentials out of source; runtime config in Preferences):**
- CORROBORATED by every provisioning approach found — the whole point of provisioning (soft-AP, BLE, SmartConfig) is to avoid hardcoded credentials and store them in NVS. e.g. the ESP WiFi Config library stores "multi-network storage in NVS with priority-based connect order" — [esp_wifi_config](https://github.com/WiFiConfig/esp_wifi_config)

**Practice 7 (provision via soft-AP + WebServer + optional captive-portal DNS):**
- CORROBORATED as the dominant pattern: tzapu/WiFiManager implements exactly this — falls back to AP mode, serves a captive portal at 192.168.4.1, saves creds, reboots. "Maintained and ESP32 compatible" as of 2024 — [tzapu/WiFiManager](https://github.com/tzapu/WiFiManager)
- RNT's own WiFiManager tutorial builds soft-AP + AsyncWebServer provisioning storing creds for reuse — [RNT: ESP32 WiFi Manager (AsyncWebServer)](https://randomnerdtutorials.com/esp32-wi-fi-manager-asyncwebserver/)
- ALTERNATIVE (dissent on transport): Espressif's own provisioning uses BLE or SoftAP via the `WiFiProv` library, not a hand-rolled WebServer: `WiFiProv.beginProvision(WIFI_PROV_SCHEME_BLE, ...)` — a more "official" path than a custom captive portal — [RNT: WiFi Provisioning via BLE](https://randomnerdtutorials.com/esp32-wi-fi-provisioning-ble-arduino/); [WiFiProv.cpp](https://github.com/espressif/arduino-esp32/blob/master/libraries/WiFiProv/src/WiFiProv.cpp)

### Inferences
- The guide's practices 1, 2, 6, 7 are mainstream and defensible with primary sources.
- Practice 4 is the guide's most differentiated (and most contestable) stance. It is defensible for deterministic, backoff-controlled behavior, but it runs against both the most popular tutorial and the direction the core maintainers are moving (reconnect on more reasons). The guide should present it as a deliberate tradeoff and acknowledge `setAutoReconnect(true)` as the simpler mainstream default.
- Practice 3 is correct but the guide adds real value because popular tutorials (RNT) do NOT warn about handler thread-safety at all, and at least one widely-read forum source actively spreads the "ISR context" misconception. Worth explicitly debunking IRAM_ATTR.

### Gaps
- Could not independently verify the exact numeric attributes cited in the guide (arduino_events stack = 4096 bytes, priority ~19, non-recursive mutex). These come from the guide's reading of the 3.3.12 source; searches confirmed the FreeRTOS-task (not ISR) model conceptually but not the specific stack/priority constants. Report-writer should treat those constants as source-derived, not corroborated by third parties.
- No Andreas Spiess or LastMinuteEngineers primary page was directly fetched for the reconnect debate; his position on auto-reconnect was not located in this pass.

---

## KQ2: What additional widely-recommended patterns does the guide omit?

### Takeaway
Many high-value patterns are absent from the 7 practices: exponential backoff + restart fallback, NTP after GOT_IP, ArduinoOTA/mDNS, watchdog interaction, deep-sleep fast-reconnect (BSSID+channel in RTC), static IP, modem/light sleep, WiFiMulti, TxPower/sleep tuning, WPA2-Enterprise, alternative provisioning (BLE/SmartConfig/Improv), TLS/PSRAM memory, and dedicating WiFi to its own task/core.

### Cited Findings

**Exponential backoff + retry cap + ESP.restart() fallback (net-new; strongly recommended):**
- "Use exponential backoff — wait 1s, then 2s, then 4s, capping at 60s — before each retry." Two-layer recovery: software watchdog (restart radio after N minutes of no network) + hardware watchdog — [RoboDIB: ESP32 WiFi reconnect in production](https://robodib.com/blog/esp32-wifi-reconnect-production)
- Restart-radio fallback: "If still not connected after 3 attempts, restart the WiFi radio with `WiFi.mode(WIFI_OFF)` then `WiFi.mode(WIFI_STA)`"; full `ESP.restart()` as last resort — [Microcontrollerslab](https://microcontrollerslab.com/reconnect-esp32-to-wifi-after-lost-connection/); [Zbotic reconnect](https://zbotic.in/troubleshoot-esp32-wifi-drops-and-reconnection-issues/)

**NTP / SNTP time sync after GOT_IP (net-new):**
- Use `configTime(0, 0, ntpServer1, ntpServer2)` (offsets 0, TZ handled separately via `setenv("TZ",...)`); include `esp_sntp.h`/`time.h` (bundled in core, no extra lib). Must run AFTER WiFi is connected. Sync is asynchronous — `getLocalTime()` may be empty immediately after; retry. Default re-sync interval 1 hour, tunable via `sntp_set_sync_interval()` — [RNT NTP](https://randomnerdtutorials.com/esp32-date-time-ntp-client-server-arduino/); [ESP-IDF System Time](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/system/system_time.html); [ElectricalFlux SNTP](https://electricalflux.com/mcu-general/esp32-ntp-time-sntp-sync-explained)

**OTA over WiFi — ArduinoOTA + mDNS (net-new):**
- `#include <ArduinoOTA.h>` (part of core); requires `WiFi.h`, `ESPmDNS.h`, `NetworkUdp.h`. Advertises via mDNS; `setHostname()`, `setPassword()`, and callbacks must all be set BEFORE `ArduinoOTA.begin()`. Must call `ArduinoOTA.handle()` in loop — [LastMinuteEngineers OTA](https://lastminuteengineers.com/esp32-ota-updates-arduino-ide/); [jandrassy/ArduinoOTA](https://github.com/jandrassy/ArduinoOTA)
- (ESP-IDF-only path for HTTPS pull-OTA: `esp_https_ota` — not fetched in depth this pass; flagged as IDF-side alternative to ArduinoOTA push.)

**Task/hardware watchdog interaction with WiFi (net-new; important):**
- Arduino `loop()` runs in FreeRTOS task `loopTask`, subscribed to the Task WDT with a ~5s timeout; a single `loop()` iteration >5s can trigger a WDT reset. This is a direct argument FOR the guide's non-blocking practices 1/4 — [Zbotic watchdog](https://zbotic.in/esp32-watchdog-timer-prevent-system-freeze-in-production/)
- The TWDT is configured by default to IGNORE the Wi-Fi/IDF tasks; the risk is user code blocking (e.g. `WiFiClient.connect()` with no timeout can block and trip the WDT) — [Zbotic watchdog](https://zbotic.in/esp32-watchdog-timer-prevent-system-freeze-in-production/)
- Enable an explicit hardware/task WDT with `esp_task_wdt_init()` + `esp_task_wdt_add()` and reset with `esp_task_wdt_reset()` — [IoT Assistant: hardware WDT](https://iotassistant.net/esp32/enable-hardware-watchdog-timer-esp32-arduino-ide/)

**Deep sleep + fast reconnect for battery devices (net-new; high value):**
- Deep sleep ~10 µA vs 150–240 mA active. To cut wake latency: store SSID BSSID + channel in RTC memory and call `WiFi.begin(ssid, pass, channel, bssid)` — reconnects in ~400 ms vs 2–3 s for a full scan — [MyEmbeddedSystems deep sleep](https://www.myembeddedsystems.com/how-to-tutorials/how-to-implement-esp32-deep-sleep-mode-for-battery-efficient-iot-monitoring/); [Zbotic proximity wake](https://zbotic.in/esp32-proximity-sensor-wake-ultra-low-power-iot-design/)
- Static IP eliminates DHCP negotiation, saving ~0.5–1 s (some sources 1–3 s) per wake — [ByteWires static IP](https://bytewires.com/en/article/setting-a-static-ip-address-on-esp32-wi-fi-L24G1A4); [Zbotic proximity wake](https://zbotic.in/esp32-proximity-sensor-wake-ultra-low-power-iot-design/)
- Battery pattern: connect, send, disconnect as fast as possible, then deep sleep.

**Modem sleep / light sleep / TxPower / setSleep (net-new; for always-on battery/mains):**
- `WiFi.setSleep(true)` enables modem sleep (default `WIFI_PS_MIN_MODEM`). Modem sleep only works in STA mode; station wakes every DTIM to catch beacons. Max modem sleep saves more but can drop broadcast frames — [Mischianti power saving](https://mischianti.org/esp32-practical-power-saving-manage-wifi-and-cpu-1/); [ESP-IDF power_save example](https://github.com/espressif/esp-idf/tree/master/examples/wifi/power_save)
- ESPHome default `power_save_mode` is LIGHT on ESP32 (NONE on ESP8266); HIGH saves more but increases latency/disconnects — [ESPHome WiFi component](https://esphome.io/components/wifi/)
- `fast_connect` (ESPHome): skip full scan, connect directly to remembered AP — faster connect / lower power, but "off by default and often unsuitable for mesh" because it may pick the first AP not the best — [ESPHome WiFi component](https://esphome.io/components/wifi/)
- (TxPower: `WiFi.setTxPower()` exists in the Arduino API but no strong reputable guidance page located this pass — flagged as gap.)

**WiFiMulti — roaming/fallback across APs (net-new):**
- `WiFiMulti` is built into the core. `wifiMulti.addAP(ssid,pass)` to register several; `wifiMulti.run()` scans, picks strongest RSSI, connects within a default 5 s timeout, and fails over to the next AP on loss. In STA mode ESP32 associates with only one AP at a time; scan+connect typically 3–10 s — [RNT WiFiMulti](https://randomnerdtutorials.com/esp32-wifimulti/); [arduino-esp32 WiFiMulti.ino](https://github.com/espressif/arduino-esp32/blob/master/libraries/WiFi/examples/WiFiMulti/WiFiMulti.ino)

**WPA2-Enterprise (net-new; enterprise/campus scenario):**
- ESP32 supports Enterprise (unlike ESP8266). Modern core: `#include "esp_eap_client.h"` (older: `esp_wpa2.h`) then `WiFi.begin(ssid, WPA2_AUTH_PEAP, EAP_IDENTITY, EAP_USERNAME, EAP_PASSWORD)`. Core ships `WiFiClientEnterprise.ino` example — [arduino-esp32 WiFiClientEnterprise.ino](https://github.com/espressif/arduino-esp32/blob/master/libraries/WiFi/examples/WiFiClientEnterprise/WiFiClientEnterprise.ino); [martinius96/ESP32-eduroam](https://github.com/martinius96/ESP32-eduroam)

**Alternative provisioning: BLE / SmartConfig / Improv / ESP RainMaker (net-new):**
- `WiFiProv` library provides BLE and SoftAP provisioning with the Espressif phone app; SmartConfig broadcasts creds over UDP and ESP32 sniffs them in monitor mode — [RNT WiFi Provisioning BLE](https://randomnerdtutorials.com/esp32-wi-fi-provisioning-ble-arduino/); [Zbotic provisioning](https://zbotic.in/esp32-wifi-provisioning-smartconfig-and-bluetooth-setup/)
- Improv WiFi (BLE-based, browser-driven) is a cross-vendor standard used to provision from a web page — [idf-improv-wifi-ble](https://github.com/zehnm/idf-improv-wifi-ble)
- Full-featured combo library: `esp_wifi_config` offers captive portal + Improv + BLE + serial CLI, multi-network NVS store with priority order and "auto-reconnect with exponential backoff and failover between saved networks" (ESP-IDF, not Arduino) — [WiFiConfig/esp_wifi_config](https://github.com/WiFiConfig/esp_wifi_config)

**mDNS as a standalone pattern (net-new):**
- `ESPmDNS.h` / `MDNS.begin(hostname)` gives a `.local` name so clients/OTA/web UIs find the device without a fixed IP — [LastMinuteEngineers OTA](https://lastminuteengineers.com/esp32-ota-updates-arduino-ide/)

**TLS / heap / PSRAM memory (net-new; reliability):**
- `WiFiClientSecure`/mbedTLS runs on INTERNAL heap only — it does NOT use PSRAM by default, so large cert chains can exhaust heap ("Memory allocation failed") — [Discussion #9305](https://github.com/espressif/arduino-esp32/discussions/9305); [Issue #4523](https://github.com/espressif/arduino-esp32/issues/4523)
- Known leaks: failed `WiFiClientSecure` connects can leak ~4 KB each until allocation fails; cert-verification failure paths historically didn't free memory — argues for reusing one client and checking free heap — [Issue #3808](https://github.com/espressif/arduino-esp32/issues/3808); [Issue #5480](https://github.com/espressif/arduino-esp32/issues/5480)

**Dedicated WiFi/networking FreeRTOS task and core pinning (net-new; advanced):**
- IDF WiFi/BT tasks are pinned to CPU0 (PRO_CPU); the Arduino app runs on CPU1 (APP_CPU). You can create dedicated networking tasks with `xTaskCreatePinnedToCore()` to isolate blocking network work from the main loop — [ESP-IDF FreeRTOS SMP](https://docs.espressif.com/projects/esp-idf/en/v5.0/esp32/api-guides/freertos-smp.html)

**esp_wifi_* direct vs Arduino wrapper (net-new; advanced):**
- WPA2-Enterprise, provisioning schemes, and power-save tuning all reach through to `esp_wifi_*`/IDF calls; some capabilities (e.g. per-connection TLS buffer sizing, deeper power-save config) are only exposed at the IDF level — [Issue #7210 references IDF behavior](https://github.com/espressif/arduino-esp32/issues/7210); [ESP-IDF power_save example](https://github.com/espressif/esp-idf/tree/master/examples/wifi/power_save)

### Inferences
- The single most impactful additions for a "reliability" guide are: (a) exponential backoff + restart-radio + reboot ladder, (b) explicit watchdog discussion tied to why blocking is dangerous, and (c) NTP-after-GOT_IP as the canonical "do this in the GOT_IP handler" example.
- For battery guides, RTC-cached BSSID+channel + static IP + fast_connect are the standard latency-cutting trio and belong together.
- WiFiClientSecure's internal-heap-only behavior is a frequent real-world crash cause and pairs naturally with practice 6/7 (secure comms after provisioning).

### Gaps
- `esp_https_ota` (IDF pull-OTA) not researched in depth — flagged as IDF-only alternative worth a dedicated pass.
- No strong reputable source located for concrete `WiFi.setTxPower()` / country-code / 802.11 protocol-mode (`esp_wifi_set_protocol`) tuning guidance in an Arduino context.
- BluFi specifically (vs generic BLE provisioning) not separately verified.
- ESP RainMaker mentioned in the task but not found as a distinct provisioning result this pass.

---

## KQ3: Which additional deployment scenarios deserve their own guidance?

### Takeaway
The evidence supports distinct guidance for at least: (1) periodic battery sensor, (2) always-on mains device, (3) enterprise/campus networks, (4) mesh/many-AP roaming, and (5) captive-portal / provisioning-first devices. Mobile-hotspot and noisy-RF scenarios are implied by findings but less directly sourced.

### Cited Findings
- **Battery sensor waking periodically:** deep sleep + RTC-cached BSSID/channel + static IP + fast connect + immediate disconnect. Connect ~400 ms with cached BSSID vs 2–3 s cold; deep sleep ~10 µA — [MyEmbeddedSystems deep sleep](https://www.myembeddedsystems.com/how-to-tutorials/how-to-implement-esp32-deep-sleep-mode-for-battery-efficient-iot-monitoring/); [Zbotic proximity wake](https://zbotic.in/esp32-proximity-sensor-wake-ultra-low-power-iot-design/)
- **Always-on mains device:** modem/light sleep for modest savings, robust reconnect ladder, OTA + mDNS + NTP + watchdog. LIGHT power-save is ESPHome's always-on default on ESP32 — [ESPHome WiFi component](https://esphome.io/components/wifi/); [Mischianti power saving](https://mischianti.org/esp32-practical-power-saving-manage-wifi-and-cpu-1/)
- **Mesh / many devices / roaming:** WiFiMulti for AP fallback; note it associates to only one AP at a time and does NOT do fast 802.11r roaming; `fast_connect` is "often unsuitable for mesh" because it may not pick the strongest AP — [RNT WiFiMulti](https://randomnerdtutorials.com/esp32-wifimulti/); [ESPHome WiFi component](https://esphome.io/components/wifi/)
- **Captive-portal / enterprise networks:** enterprise = WPA2-Enterprise/PEAP path with `esp_eap_client`/`esp_wpa2` + `WiFiClientEnterprise.ino`; captive portal provisioning = tzapu/WiFiManager or WiFiProv — [arduino-esp32 WiFiClientEnterprise.ino](https://github.com/espressif/arduino-esp32/blob/master/libraries/WiFi/examples/WiFiClientEnterprise/WiFiClientEnterprise.ino); [tzapu/WiFiManager](https://github.com/tzapu/WiFiManager)
- **Provisioning-first consumer devices:** BLE/Improv/SoftAP provisioning so a non-technical user sets creds from a phone/browser — [RNT WiFi Provisioning BLE](https://randomnerdtutorials.com/esp32-wi-fi-provisioning-ble-arduino/); [idf-improv-wifi-ble](https://github.com/zehnm/idf-improv-wifi-ble)
- **Reason-8/hidden-SSID/router-quirk (noisy or picky network) scenario:** repeated reason-8 ASSOC_LEAVE drops and hidden-SSID reconnection issues are common; ESPHome recommends `fast_connect` for hidden networks — [ESPEasy #1447](https://github.com/letscontrolit/ESPEasy/issues/1447); [ESPHome WiFi component](https://esphome.io/components/wifi/)

### Inferences
- A scenario matrix (battery / always-on / enterprise / roaming / provisioning-first) mapping each to the relevant patterns from KQ2 would make the guide substantially more actionable than the current flat list of 7 practices.
- "Own the retry with backoff" (practice 4) matters most for always-on mains devices; battery devices instead care about single-shot fast connect + timeout + sleep, so practice 4's loop-timer model is less relevant there — worth splitting by scenario.

### Gaps
- Mobile-hotspot-specific guidance (phone AP behavior, DHCP quirks, captive-portal detection) not found as a dedicated reputable source this pass.
- Noisy-RF / channel-selection / antenna guidance not sourced in depth (only TxPower API existence noted; no channel-planning source located).
- No single reputable "scenario matrix" source found; the matrix above is synthesized/inferred from the individual pattern sources.
