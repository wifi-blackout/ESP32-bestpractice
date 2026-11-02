# Popular ESP32 Bluetooth Projects: Reusable Implementation Patterns

Scope: survey of the most-referenced ESP32 Bluetooth/BLE open-source projects to extract
battle-tested implementation patterns. Star counts pulled via `gh api repos/<owner>/<repo>`
on 2026-09-19; treat them as ballparks. Framework, stack, and API details are cited to
project docs/source. Educational/architectural framing only.

Reference star/framework table (via `gh api`, 2026-09-19):

| Repo | Stars | Lang/Framework | Last push | Role |
|---|---|---|---|---|
| justcallmekoko/ESP32Marauder | ~12,400 | C++ (Arduino) | 2026-09-17 | WiFi/BT security testing suite |
| esphome/esphome | ~11,710 | C++ (ESP-IDF/Arduino) | active daily | BLE proxy/tracker for Home Assistant |
| BruceDevices/firmware (was pr3y/Bruce) | ~6,780 | C++ (Arduino) | 2026-09-18 | Predatory/security ESP32 firmware |
| 1technophile/OpenMQTTGateway | ~4,094 | C++ (Arduino/PlatformIO) | 2026-09-14 | BLE-to-MQTT bridge |
| T-vK/ESP32-BLE-Keyboard | ~3,155 | C++ (Arduino) | 2024-08 (stale) | HID keyboard peripheral |
| pschatzmann/ESP32-A2DP | ~2,749 | C++ (Arduino/IDF) | 2026-09-14 | BT Classic A2DP audio |
| lemmingDev/ESP32-BLE-Gamepad | ~1,585 | C++ (Arduino) | 2026-09-17 | HID gamepad peripheral |
| h2zero/NimBLE-Arduino | ~1,124 | C/C++ (Arduino) | 2026-09-13 | Lightweight BLE stack/library |
| T-vK/ESP32-BLE-Mouse | ~1,025 | C++ (Arduino) | 2024-01 (stale) | HID mouse peripheral |
| nkolban/ESP32_BLE_Arduino | ~960 | C++ (Arduino) | 2024-08 (legacy) | Original Arduino BLE lib (Bluedroid) |
| theengs/decoder | ~208 | C/C++ | 2026-09-07 | Portable BLE payload decoder lib |
| theengs/gateway | ~177 | Python | 2026-08-16 | BLE-to-MQTT gateway (uses decoder) |
| espressif/esp-nimble | ~108 | C | 2026-09-18 | Espressif's NimBLE fork (upstream) |

## What stack does each project choose (NimBLE vs Bluedroid) and why?

### Takeaway
The field has largely converged on NimBLE for BLE-only work (peripherals, scanners) because
it cuts flash ~50% and RAM ~100KB and supports more concurrent connections; Bluedroid remains
mandatory anywhere Bluetooth Classic is needed (A2DP audio) and inside ESPHome's proxy/tracker
components, which are Bluedroid-based and cannot coexist with NimBLE.

### Cited Findings
- ESP-Bluedroid supports both Classic Bluetooth and BLE; ESP-NimBLE is BLE-only and requires less heap and flash — [ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)
- NimBLE saved 215KB flash and 7KB RAM vs Bluedroid ("nearly 20% of total flash"); other reports: firmware ~254KB smaller for a heart-rate server, ~50% less flash, ~100KB less RAM; ~33KB more free system memory after connection with NimBLE — [NimBLE vs Bluedroid comparisons via search](https://hackaday.io/project/177896/log/241437-bluedroid-vs-nimble-and-blekeyboard)
- Bluedroid typically limits ESP32 to ~3–7 simultaneous connections depending on settings; NimBLE natively supports up to 9 concurrent BLE connections — [LastMinuteEngineers ESP32 NimBLE guide](https://lastminuteengineers.com/esp32-nimble-arduino-tutorial/)
- NimBLE default max connections is 3, configurable via `nimconfig.h` (`CONFIG_BT_NIMBLE_MAX_CONNECTIONS`) — [NimBLE-Arduino README](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/README.md)
- ESP32-BLE-Keyboard: default backend is Bluedroid/nkolban ESP32 BLE Arduino; NimBLE mode is opt-in via `#define USE_NIMBLE`, cutting flash from 994KB to 579KB and ~117KB runtime heap — [ESP32-BLE-Keyboard README](https://raw.githubusercontent.com/T-vK/ESP32-BLE-Keyboard/master/README.md)
- ESP32-BLE-Gamepad: since v3 uses NimBLE-Arduino instead of the default BLE implementation — [ESP32-BLE-Gamepad README](https://raw.githubusercontent.com/lemmingDev/ESP32-BLE-Gamepad/master/README.md)
- In ESPHome, NimBLE is standalone and CANNOT coexist with esp32_ble, esp32_ble_tracker, or bluetooth_proxy; those require the default Bluedroid stack — [ESPHome stack notes via search](https://lastminuteengineers.com/esp32-nimble-arduino-tutorial/)
- ESP32-A2DP is Bluetooth Classic (A2DP sink/source + AVRCP), depends purely on ESP-IDF; HFP/HSP and standalone AVRCP not supported — [ESP32-A2DP README](https://raw.githubusercontent.com/pschatzmann/ESP32-A2DP/main/README.md)
- OpenMQTTGateway's BLE path uses NimBLE (lightweight, supports the scanner + Theengs Decoder on-device) — [OpenMQTTGateway BLE docs](https://docs.openmqttgateway.com/use/ble.html)

### Inferences
- Rule of thumb for a best-practices guide: choose NimBLE for any BLE-only design; only stay on Bluedroid if you need BT Classic (A2DP/SPP/HFP) or must integrate with the ESPHome BLE components.
- A2DP forces Bluedroid because NimBLE has no Classic support at all (README doesn't state the "why" explicitly, but it follows from A2DP being a Classic profile and NimBLE being BLE-only).
- nkolban/ESP32_BLE_Arduino is effectively legacy (last push 2024); NimBLE-Arduino is the de-facto successor for Arduino BLE.

### Gaps
- ESP32-A2DP README does not explicitly state "Classic requires Bluedroid / BLE stacks can't do A2DP" — inferred, not quoted.

## Scanning patterns: passive vs active, continuous vs windowed, parsing, filtering, non-blocking

### Takeaway
Passive scanning is the default best practice for reading broadcast sensors (lower power on
both sides); active scanning (which sends scan requests) is reserved for devices that only put
data in the scan response or need two-way setup. Mature projects use interval/window tuning,
adaptive scan modes, whitelist filtering, and event/callback-driven parsing to stay non-blocking.

### Cited Findings
- ESPHome `esp32_ble_tracker` scan_parameters: interval 2.5ms–10,240ms in 0.625ms steps (default 320ms); window must not exceed interval; window defaults to 30ms without WiFi, or equals interval when WiFi is configured — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- ESPHome active scanning sends scan requests for extra data and drains remote-device power more; passive omits them — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- ESPHome guidance: use passive for broadcast-only sensors (Xiaomi, Govee, Inkbird); use active only for devices needing two-way comms (SwitchBot, Fingerbots, locks); active needed only when initially adding devices — [ESPHome bluetooth_proxy docs / search](https://esphome.io/components/bluetooth_proxy/)
- ESPHome parses three advertisement types with matching filters: generic (filter by MAC), manufacturer-specific data (MAC + 16/32/128-bit manufacturer ID), and service data (MAC + 16/32/128-bit service UUID); an `x` variable carries device details into automation triggers — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- ESPHome `continuous` scanning defaults on (runs indefinitely); disabling allows manual `start_scan`/`stop_scan`; `duration` (default 5 min) is mainly a debug/restart cadence — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- OpenMQTTGateway: passive scan via `interval`; active via `intervalacts` (must be >= passive interval); `scanduration` sets scan length; continuous scanning for beacon tracking by setting `interval` to 100ms — [OpenMQTTGateway BLE docs](https://docs.openmqttgateway.com/use/ble.html)
- OpenMQTTGateway adaptive scanning (default on): pulls device specs from Theengs Decoder and auto-adjusts params per detected device (e.g., door sensors → continuous scanning; some devices → periodic active scanning) — [OpenMQTTGateway BLE docs](https://docs.openmqttgateway.com/use/ble.html)
- Theengs Decoder is an efficient, portable, lightweight C/C++ library decoding 100+ BLE devices into JSON; runs on ESP32/ESP8266/Arduino, PC, or Unix — [Theengs Decoder site](https://decoder.theengs.io/)
- BLE advertising PDU types exposed by the ESP32 HCI report: ADV_IND, ADV_DIRECT, ADV_NONCONN, ADV_SCAN_IND, SCAN_RSP — [ESP32Marauder BLE architecture via search](https://github.com/justcallmekoko/ESP32Marauder/wiki/bluetooth-sniffer)

### Inferences
- Best-practice default: passive + whitelist filtering for sensor networks; switch to active only per-device and briefly. ESPHome and OpenMQTTGateway both encode this as the recommended posture.
- Non-blocking is achieved by callback/trigger-driven advertisement handling (ESPHome's `on_ble_advertise`/`x` variable; OpenMQTTGateway's scan-result callbacks) rather than polling — heavy work should be deferred out of the scan callback (see pitfalls section).
- Adaptive scanning (OpenMQTTGateway) is a notable reusable pattern: derive scan strategy from a device database rather than one global setting.

### Gaps
- Exact OpenMQTTGateway default numeric values (`config_BT.h`) not captured verbatim; docs point to source constants.

## Connection management: reconnect, many devices, connection slots

### Takeaway
The hard constraint is the small number of concurrent BLE connections (Bluedroid ~3–7, NimBLE
up to 9). Best practice is to keep advertisement-only devices connectionless, reserve/pool
connection slots, connect briefly then disconnect to free slots, and avoid destroying client
objects on every reconnect.

### Cited Findings
- ESPHome bluetooth_proxy `connection_slots`: ESP32 default 3, max 9 (5 or fewer recommended for stability); RP2040/RP2350 max/default 3; Ethernet proxies reliably handle 4; each slot ~1KB RAM on ESP32 — [ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/)
- ESPHome: devices needing continuous connections (locks) occupy a slot permanently; sensors that briefly connect/disconnect free slots for others — [ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/)
- ESPHome `max_connections` was moved from esp32_ble_tracker to the `esp32_ble` component — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- ESPHome proxy modes: advertisement-only (all platforms, no connection) vs active connections (`active: true`, ESP32/RP2040 only) for GATT read/write — [ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/)
- NimBLE tip: deleting/recreating client instances forces repeated service discovery (battery + performance cost) — keep instances alive if reconnecting within ~5 minutes — [NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)
- NimBLE tip: avoid bulk `getServices(true)`/`getCharacteristics(true)`; use targeted `getService(UUID)` to cut energy and memory — [NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)
- OpenMQTTGateway connects to devices needing connection (e.g. LYWSD03MMC for encrypted/connect-only data) on a schedule via `TimeBtwConnect` (default 60 min, tunable via `intervalcnct`), separate from scanning — [OpenMQTTGateway BLE docs](https://docs.openmqttgateway.com/use/ble.html)

### Inferences
- Pattern for tracking dozens of beacons (ESPHome): tracking = parsing advertisements (unbounded number of devices, no connection), while GATT read/write is what consumes the scarce connection slots. Keep the two mentally separate.
- Reconnect strategy best practice: cache the client/service handles and reconnect rather than tearing down; schedule connect-only reads infrequently (OpenMQTTGateway's hourly connect cadence) to avoid slot starvation.

### Gaps
- No single project documents a formal slot-scheduler algorithm; ESPHome's slot model + OpenMQTTGateway's connect cadence are the closest reusable references.

## Power patterns for battery BLE sensors (advertise-only designs)

### Takeaway
The dominant low-power pattern is advertise-only / connectionless broadcasting (BTHome v2 is
the open standard adopted by Home Assistant): the sensor never accepts connections, just emits
periodic advertisements and can deep-sleep between them, and receivers use passive scanning.

### Cited Findings
- BTHome v2 uses UUID 0xFCD2 (advertised as 0xD2FC little-endian), free to use; broadcasts sensor data with no connection required — devices broadcast continuously — [BTHome format](https://bthome.io/format/)
- BTHome encoding: each measurement = 1-byte object ID + variable-length little-endian data, object IDs applied low→high; fixed-point scaling (e.g. temp 0x02 = 2-byte signed ×0.01; humidity 0x03 = 2-byte unsigned ×0.01) — [BTHome format](https://bthome.io/format/)
- BTHome supports optional AES-CCM encryption (16-byte key); device-info byte bit 0 = encrypted flag — [BTHome format](https://bthome.io/format/)
- BTHome device-info byte bit 2 "trigger based" flag tells receivers whether advertisements come at a regular interval (relevant for battery devices sending irregularly) — [BTHome format](https://bthome.io/format/)
- Passive scanning is sufficient for broadcast-only sensors and avoids draining remote-device power (active scan requests cost the sensor extra power) — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- Xiaomi LYWSD03MMC/MJWSD05MMC commonly reflashed with ATC/PVVX or BTHome v2 firmware to become advertise-only sensors — [Theengs Decoder device pages](https://decoder.theengs.io/devices/LYWSD03MMC.html)

### Inferences
- Best-practice battery sensor design: advertise-only (no GATT server), BTHome v2 payload, choose a longer advertising interval and deep-sleep between adverts; receivers must use passive scanning to keep the sensor low-power.
- The "trigger based" flag is a concrete design lever: irregular/event-driven advertisers save power vs. fixed-interval ones and should signal it so the receiver doesn't treat silence as offline.

### Gaps
- No project source captured gives specific advertising-interval numbers or measured battery life for a reference design (e.g. ms interval vs µA); this is a numeric gap for the guide.

## WiFi + BLE coexistence in practice (ESPHome as the key example)

### Takeaway
WiFi and BLE share one radio on the ESP32, so coexistence is a time-sharing problem. ESPHome
is the flagship simultaneous-WiFi+BLE project and documents concrete mitigations: software
coexistence prioritization, window==interval when WiFi is on, RAM budgeting, and physical
placement. Single-core parts (C3) are the hardest case.

### Cited Findings
- ESPHome software coexistence (default on) briefly prioritizes Bluetooth during initial connection setup because WiFi and BT share the radio; a separate `connection_scan_window` prevents active connections from starving during WiFi use — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- With WiFi configured, ESPHome's scan window defaults to equal the interval (vs 30ms without WiFi) — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- ESPHome caveat: the BLE stack uses significant RAM; "Crashes are likely to occur if you include too many additional components" — voice assistants and audio are particular risks — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- ESPHome caveat: single-core ESP32-C3 needs workarounds since WiFi and BLE compete for the same core — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- ESPHome placement guidance: keep proxy >=3m from routers/network gear to reduce EMI; Ethernet-connected proxies offload the radio from WiFi and improve BT reception (can run 4 slots reliably) — [ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/)
- ESPHome: switching from active to passive scanning can reduce WiFi instability when devices don't need active scans; default scan params recommended, aggressive settings mostly waste CPU — [ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/)
- First-time enabling of BLE tracker requires USB flashing to resize code partitions (OTA works afterward) — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)

### Inferences
- Practical coexistence recipe from ESPHome: prefer passive scanning, keep window<=interval and expect reduced BLE duty cycle under WiFi load, budget RAM tightly, prefer dual-core (ESP32/S3) over single-core (C3) for concurrent WiFi+BLE, and consider Ethernet to take WiFi off the shared radio entirely.

### Gaps
- No captured source gives quantified throughput/latency degradation numbers for concurrent WiFi+BLE (only qualitative "instability"/"starvation").

## Documented BLE pitfalls a guide should warn about (MTU, CCCD, adv size, callback context, NVS bonding)

### Takeaway
NimBLE-Arduino's usage tips are the richest source of concrete pitfalls: CCCD/NVS bond
storage sizing, avoiding bulk discovery, checking return values, and client-lifetime reuse.
ESPHome adds the RAM-budget and partition pitfalls. MTU and advertising-size-limit warnings
are under-documented in the sources I found and should be sourced from the BLE spec/ESP-IDF.

### Cited Findings
- NimBLE: insufficient `CONFIG_BT_NIMBLE_MAX_CCCDS` overwrites older CCCD values → bond loss; set it to ~(max bonds × max subscribable characteristics); each CCCD ~40 bytes in NVS — [NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)
- NimBLE: not checking return values (nullptr / bool) is a top crash cause; "many user issues can be avoided by checking if a function returned successfully" — [NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)
- NimBLE: set BOTH advertising Local Name and GATT Device Name (UUID 0x2A00); OSes cache/update the name from GATT only after connection, so mismatches cause temporary display inconsistencies — [NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)
- NimBLE: don't delete/recreate client instances (repeated service discovery); avoid bulk `getServices(true)`/`getCharacteristics(true)` (energy + memory) — [NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)
- NimBLE README describes the library as threadsafe with freely manipulated attributes (but usage tips do not give explicit "don't block in callbacks" guidance in the fetched text) — [NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)
- ESPHome: BLE stack RAM pressure causes crashes when too many components are added; partition-resize needed on first flash — [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)
- BTHome pitfall (implicit spec rule): object IDs must be in ascending numerical order in the payload — [BTHome format](https://bthome.io/format/)

### Inferences
- Guide-ready warnings with strong project backing: (1) size CCCD/NVS bond storage or lose bonds; (2) always null/bool-check BLE calls; (3) reuse client objects across reconnects; (4) do targeted (not bulk) service discovery; (5) budget RAM against the BLE stack; (6) match advertising name to GATT device name.
- MTU negotiation and 31-byte legacy advertising payload limits are standard BLE pitfalls but were NOT well-documented in the specific project sources fetched — the guide should cite the BLE spec / ESP-IDF docs for those rather than these repos. Mark as partially unverified from project sources.

### Gaps
- MTU negotiation specifics and the 31-byte (legacy) / extended-advertising size limits were not found in the fetched NimBLE/ESPHome pages (both were explicitly silent on MTU). Needs ESP-IDF/BLE-spec sourcing.
- Explicit "don't block or do heavy work inside scan/notify callbacks" is widely-known BLE advice but I did not capture a direct project-doc quote for it — mark unverified.

## Security-testing firmware BLE features (architectural / educational only)

### Takeaway
Security-analysis firmwares (ESP32Marauder, Bruce) exercise the same low-level BLE advertising
and scanning primitives as legitimate scanners; architecturally they demonstrate that raw
advertising/scan control requires the low-level stack (HCI-level advertising report access),
and that the ESP32 radio only exposes advertising-channel events, not connected-link traffic.

### Cited Findings
- ESP32Marauder passively scans surrounding BLE devices, showing RSSI + MAC; the ESP32 can act as a BLE device or host — [ESP32Marauder wiki via search](https://github.com/justcallmekoko/ESP32Marauder/wiki/bluetooth-sniffer)
- The ESP32 HCI advertising report exposes ADV_IND / ADV_DIRECT / ADV_NONCONN / ADV_SCAN / SCAN_RSP; connected-device pairing traffic, encryption negotiation, and post-connection PDUs are NOT captured — [ESP32Marauder architecture via search](https://github.com/justcallmekoko/ESP32Marauder/wiki/bluetooth-sniffer)
- Marauder is a modular WiFi/BT toolkit integrating scanning, analysis, and interface components — [DeepWiki ESP32Marauder](https://deepwiki.com/justcallmekoko/ESP32Marauder)
- Bruce (BruceDevices/firmware, ~6,780 stars) is a general ESP32 security firmware including BLE features — [gh api repos/pr3y/Bruce → BruceDevices/firmware](https://github.com/BruceDevices/firmware)

### Inferences
- Legitimate takeaway for a guide: to enumerate/parse arbitrary advertisement types or craft custom advertising payloads you need low-level stack/HCI access (raw adv data), which is why these tools sit close to the controller rather than using high-level convenience wrappers.
- Architectural boundary worth stating: the ESP32 BLE radio only surfaces advertising-channel events to firmware; it is not a link-layer sniffer of established connections. This bounds what any ESP32 "BLE sniffer" can legitimately do.

### Gaps
- I deliberately did not collect attack how-to (BLE spam payloads, target lists); only API/architecture per the constraint. Fine as an intentional omission.

## Reference example sets (reusable patterns)

### Takeaway
NimBLE-Arduino's bundled examples are the canonical starting points for peripheral, central,
and beacon patterns on ESP32.

### Cited Findings
- NimBLE-Arduino examples include NimBLE_Server, NimBLE_Client, BLE_Beacon_Scanner, BLE_EddystoneTLM_Beacon (covering GATT server, GATT client/central, and iBeacon/Eddystone beacon scan patterns) — [NimBLE-Arduino README](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/README.md)
- NimBLE-Arduino v2.x supports ESP32, C3, S3, C6, H2, C2, C5 and Nordic nRF51/nRF52 (via n-able core); NOT for ESP-IDF (use esp-nimble-cpp instead) — [NimBLE-Arduino README](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/README.md)
- HID-over-GATT peripheral pattern is shared by ESP32-BLE-Keyboard, ESP32-BLE-Mouse, and ESP32-BLE-Gamepad: a HID Service exposes standardized HID reports over GATT so host OS/game engines interpret input via native HID stacks — [ESP32-BLE-Gamepad README](https://raw.githubusercontent.com/lemmingDev/ESP32-BLE-Gamepad/master/README.md)

### Inferences
- For a guide's "starter patterns" section: point to NimBLE_Server (peripheral/GATT server), NimBLE_Client (central), and the beacon examples for iBeacon/Eddystone; point to ESP32-BLE-Gamepad/Keyboard for HID-over-GATT.

### Gaps
- Did not fetch the HID report-descriptor source verbatim (ESP32-BLE-Keyboard README lacked internal detail); the GattVsHid.md guide in ESP32-BLE-Gamepad is the pointer for deeper HID-over-GATT structure but was not fetched.
