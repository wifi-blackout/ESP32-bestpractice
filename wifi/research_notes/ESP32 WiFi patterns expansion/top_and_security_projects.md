# ESP32 WiFi Patterns from Top-Starred and Security-Oriented GitHub Projects

Scope: WiFi software patterns and lower-level `esp_wifi_*` techniques in the most-referenced ESP32 projects plus a few security/pentest firmwares. Framework (Arduino vs ESP-IDF), star counts, and specific files/APIs recorded. Star counts pulled live via `gh api` on 2026-09-19. Security content is kept architectural (modes, APIs, structure) per constraints.

Reference star/framework table (all verified via `gh api repos/<name>` on 2026-09-19):

| Repo | Stars | Framework | Notes |
|---|---|---|---|
| arendst/Tasmota | 24,765 | Arduino (ESP8266+ESP32) | C; alt firmware |
| espressif/esp-idf | 19,053 | ESP-IDF | official framework |
| wled/WLED (was Aircoookie/WLED) | 18,685 | Arduino (ESP32/8266) | C++ |
| espressif/arduino-esp32 | 17,399 | Arduino core | wraps ESP-IDF |
| justcallmekoko/ESP32Marauder | 12,397 | Arduino (PlatformIO) | security suite; latest v1.17.0 (2026-09-16) |
| esphome/esphome | 11,709 | ESP-IDF + Arduino | Python-generated C++ |
| tzapu/WiFiManager | 7,261 | Arduino | captive-portal provisioning |
| BruceDevices/firmware (Bruce, was pr3y/Bruce) | 6,775 | Arduino (PlatformIO) | "predatory" firmware; latest 1.16.1 (2026-08-11) |
| m5stack/M5Unified | 698 | Arduino | hardware abstraction (not WiFi) |
| espressif/esp-rainmaker | 635 | ESP-IDF | cloud + provisioning agent |
| m5stack/M5GFX | 378 | Arduino | graphics (not WiFi) |
| m5stack/M5Cardputer | 382 | Arduino | board support |

## How mainstream high-star projects manage WiFi (ESPHome, WLED, Tasmota, arduino-esp32/esp-idf)

### Takeaway
Production projects converge on an explicit connection state machine driven off WiFi events (not blind `WiFi.status()` polling), a timed reconnect with distinct intervals, and a fallback SoftAP + captive portal for provisioning. ESPHome runs the richest state machine (ESP-IDF `esp_event` based); WLED and Tasmota use the Arduino `WiFi` class with their own state/scan machines layered on top.

### Cited Findings
- **ESPHome uses an explicit `WiFiComponentState` enum**: `WIFI_COMPONENT_STATE_OFF`, `_DISABLED`, `_COOLDOWN` ("something went wrong, scanning will begin after a short period"), `_STA_SCANNING`, `_STA_CONNECTING`, `_STA_CONNECTED`, `_AP` — plus a separate `WiFiRetryPhase` enum (initial / fast-connect config-only cycling / hidden-network / scan-based best-AP / retry-not-found) and a `RoamingState` enum — [wifi_component.h](https://raw.githubusercontent.com/esphome/esphome/dev/esphome/components/wifi/wifi_component.h).
- **ESPHome on ESP-IDF registers real driver events** via `esp_event_handler_instance_register(WIFI_EVENT, ESP_EVENT_ANY_ID, ...)` and `IP_EVENT`, handling `WIFI_EVENT_STA_START/STOP/CONNECTED/DISCONNECTED`, `WIFI_EVENT_STA_AUTHMODE_CHANGE`, `IP_EVENT_STA_GOT_IP`, `IP_EVENT_GOT_IP6`, `IP_EVENT_STA_LOST_IP`, `WIFI_EVENT_SCAN_DONE`, `WIFI_EVENT_AP_START/STOP/PROBEREQRECVED/STACONNECTED/STADISCONNECTED`; the disconnect handler `memcpy`s `wifi_event_sta_disconnected_t` (which carries the reason code) — [wifi_component_esp_idf.cpp](https://raw.githubusercontent.com/esphome/esphome/dev/esphome/components/wifi/wifi_component_esp_idf.cpp).
- **ESPHome forces RAM-only WiFi storage** with `esp_wifi_set_storage(WIFI_STORAGE_RAM)` and notes netif creation + `esp_wifi_init()` "allocate ~15-30KB" of heap, guarding each `esp_netif_create_default_wifi_sta/ap()` against partial init — memory-conscious init ordering — [wifi_component_esp_idf.cpp](https://raw.githubusercontent.com/esphome/esphome/dev/esphome/components/wifi/wifi_component_esp_idf.cpp).
- **ESPHome has platform-specific WiFi backends**: `wifi_component_esp_idf.cpp`, `wifi_component_esp8266.cpp`, `wifi_component_libretiny.cpp`, `wifi_component_pico_w.cpp` behind a common `wifi_component.cpp`/`.h`; also `wpa2_eap.py` for WPA2-Enterprise and `scan_list.h` — [wifi component dir](https://github.com/esphome/esphome/tree/dev/esphome/components/wifi).
- **WLED registers a WiFi event callback** `WiFi.onEvent(WiFiEvent)` and switches on Arduino `ARDUINO_EVENT_WIFI_*` events (STA_CONNECTED, STA_GOT_IP, STA_DISCONNECTED, SCAN_DONE, AP_START, etc.), with `#define` shims mapping ESP8266 `WIFI_EVENT_STAMODE_*` to the ESP32 `ARDUINO_EVENT_*` names — [network.cpp](https://raw.githubusercontent.com/wled/WLED/main/wled00/network.cpp).
- **WLED reconnect intervals are tiered**: in its connection handler it forces reconnect on `forceReconnect`; reconnects if `now - lastReconnectAttempt > ((stac) ? 300000 : 18000)` (i.e. 5 min if an AP client is connected, else 18 s) and starts/keeps the fallback AP if `now - lastReconnectAttempt > 12000` when not yet connected — [wled.cpp ~line 1024-1034](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp).
- **WLED picks the strongest AP from a scan**: `selectedWiFi = findWiFi()` ("find strongest WiFi"), keeps a `multiWiFi` vector of `WiFiConfig` credentials, uses `WiFi.setScanMethod(WIFI_ALL_CHANNEL_SCAN)`, and on STA disconnect (only if `multiWiFi.size() > 1`) re-runs `findWiFi(true)` and sets `forceReconnect` — [wled.cpp](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp), [network.cpp](https://raw.githubusercontent.com/wled/WLED/main/wled00/network.cpp).
- **WLED fallback AP + captive portal**: `initAP()` calls `WiFi.softAPConfig(4.3.2.1, 4.3.2.1, 255.255.255.0)`, `WiFi.softAP(apSSID, apPass, apChannel, apHide)`, then `dnsServer.start(53, "*", WiFi.softAPIP())` for the captive portal; `apBehavior` modes include `AP_BEHAVIOR_BUTTON_ONLY` and `AP_BEHAVIOR_NO_CONN` — [wled.cpp initAP](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp).
- **WLED power-save / TX power**: uses `noWifiSleep` flag to gate WiFi sleep, sets `WiFi.setTxPower(wifi_power_t(txPower))`, and forces a clean STA transition on reconnect by first `WiFi.mode(WIFI_MODE_NULL)` then re-applying hostname/TX power (comment: needed so hostname/TX power actually apply on reconnect) — [wled.cpp](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp).
- **WLED heap watchdog tied to WiFi recovery**: every 5 s it checks contiguous free heap (`heap_caps_get_largest_free_block(MALLOC_CAP_8BIT|MALLOC_CAP_INTERNAL)` on ESP32; needs ~10k contiguous for UI) and, if heap stays dangerously low, sets `forceReconnect = true` "to clear stale allocations" — a documented reconnect-to-recover-heap pattern — [wled.cpp ~line 194](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp).
- **WLED credential persistence nuance**: sets `WiFi.persistent(true)` before first connect ("storing credentials in NVM fixes boot-up pause as connection is much faster"), then disables it after — [wled.cpp ~line 562](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp).
- **Tasmota implements a numeric scan/connect state machine** (`Wifi.scan_state` 0-69): state 1-5 for auto-connect (async `WiFi.scanNetworks(true)`, `WiFi.scanComplete()`, then pick best by RSSI vs `Wifi.best_network_db`), states 6-69 for the `wifiscan` command; cleans up with `WiFi.scanDelete()` — [support_wifi.ino](https://raw.githubusercontent.com/arendst/Tasmota/development/tasmota/tasmota_support/support_wifi.ino).
- **Tasmota reconnect/backoff**: `#define WIFI_RETRY_SECONDS 20` with `WIFI_RETRY_OFFSET_SEC`; sets `WiFi.setAutoReconnect(true)`, `WiFi.persistent(false)` ("solve possible wifi init errors"), `WiFi.disconnect(true)` to delete SDK config before reconfiguring, and `WiFi.waitForConnectResult(1000)` (with an inline link to issue #14985) — [support_wifi.ino](https://raw.githubusercontent.com/arendst/Tasmota/development/tasmota/tasmota_support/support_wifi.ino).
- **Tasmota static IP & IPv6**: `WiFi.config(...)` with `Settings->ipv4_address[...]` when a static IP is set; `WiFi.enableIPv6(true)`; sets hostname before `WiFi.mode()` on ESP32 (comment: "ESP32 needs this here before WiFi.mode for core 2.0.0") — [support_wifi.ino](https://raw.githubusercontent.com/arendst/Tasmota/development/tasmota/tasmota_support/support_wifi.ino).
- **Tasmota sleep modes**: `WiFiHelper::setSleepMode(WIFI_LIGHT_SLEEP | WIFI_MODEM_SLEEP | WIFI_NONE_SLEEP)` selectable, with `wifi_stay_asleep` flag — configurable power-save — [support_wifi.ino](https://raw.githubusercontent.com/arendst/Tasmota/development/tasmota/tasmota_support/support_wifi.ino).
- **Tasmota provisioning modes** via `WifiConfig(type)` enum (`WIFI_MANAGER`, `WIFI_MANAGER_RESET_ONLY`, `WIFI_SERIAL`, `WIFI_RETRY`, `WIFI_WAIT`, `WIFI_SMARTCONFIG`); `WifiManagerBegin()` starts the web AP portal; falls back to `WIFI_SERIAL` if the webserver is disabled — [support_wifi.ino](https://raw.githubusercontent.com/arendst/Tasmota/development/tasmota/tasmota_support/support_wifi.ino).
- **Tasmota AP+STA coexistence**: guards `WiFi.mode()` change with `if (WiFi.getMode() != WIFI_AP_STA || !RgxApUp())` "Preserve range extender connections (#17103)" — shows deliberate AP_STA handling — [support_wifi.ino](https://raw.githubusercontent.com/arendst/Tasmota/development/tasmota/tasmota_support/support_wifi.ino).
- **ESP-IDF ships canonical WiFi examples**: `getting_started` (STA+AP), `scan`, `fast_scan`, `power_save` ("how to use power save mode of Wi-Fi"), `roaming`, `smart_config` (ESPTOUCH), `wps`, `wifi_enterprise` (WPA2-Enterprise), `wifi_eap_fast`, `ftm`, `espnow`, `iperf` — [esp-idf examples/wifi](https://github.com/espressif/esp-idf/tree/master/examples/wifi). A promiscuous-mode packet capture example lives under networking: `examples/network/simple_sniffer` (writes pcap) — [simple_sniffer](https://github.com/espressif/esp-idf/tree/master/examples/network/simple_sniffer).

### Inferences
- All four mainstream projects treat `WiFi.status()` polling as insufficient on its own; they layer event callbacks (WLED/ESPHome) or an explicit tick-driven state machine (Tasmota, ESPHome) so reconnects, scans, and AP fallback are orchestrated rather than reactive.
- The recurring "tear down to `WIFI_MODE_NULL` before re-applying config" idiom (WLED) and "`WiFi.disconnect(true)` to delete SDK config" (Tasmota) both exist to work around Arduino-core state that otherwise makes hostname/TX-power/reconnect changes silently no-op — a concrete reconnect pitfall a best-practices guide should call out.
- WLED's heap-driven forced reconnect is evidence that long-running STA connections leak/fragment heap in practice, motivating the guide's heap-management section.

### Gaps
- I did not extract ESPHome's exact default reconnect/cooldown timer values (the enum and phases are confirmed; numeric constants live deeper in `wifi_component.cpp`, not fetched).
- I did not confirm which specific WiFi disconnect reason codes each project logs/branches on (ESPHome captures `wifi_event_sta_disconnected_t.reason`, but the mapping to behavior was not read in full).

## Provisioning ecosystems: WiFiManager, ESP RainMaker, Espressif unified provisioning, Improv

### Takeaway
Four distinct provisioning patterns: (1) WiFiManager = self-hosted SoftAP + captive-portal web form (Arduino); (2) Espressif's `wifi_prov_mgr` = unified SoftAP-or-BLE credential exchange over secure protocomm (ESP-IDF); (3) ESP RainMaker builds its phone-app provisioning on top of that unified manager; (4) Improv = an open cross-vendor standard for Wi-Fi setup over BLE or Serial, used by ESPHome/WLED/Tasmota via ESP Web Tools in the browser.

### Cited Findings
- **WiFiManager (tzapu, Arduino, ESP8266+ESP32)** promotes autoConnect-then-captive-portal: primary API surface is `autoConnect()`, `startConfigPortal()`, `startWebPortal()` (non-blocking mode), `setConfigPortalTimeout()`, `setConnectTimeout()`, `setAPCallback()`, `setSaveConfigCallback()`; build flags include `WM_ERASE_NVS` (ESP32 erase NVS), `WM_MDNS`, `WM_NOASYNC` (ESP8266 no async scan) — [WiFiManager.h](https://raw.githubusercontent.com/tzapu/WiFiManager/master/WiFiManager.h). Repo self-describes as "ESP8266 WiFi Connection manager with web captive portal" (7,261 stars) — [repo](https://github.com/tzapu/WiFiManager).
- **Espressif unified provisioning (`wifi_prov_mgr`, ESP-IDF)**: "provides APIs that control Wi-Fi provisioning service for receiving and configuring Wi-Fi credentials over SoftAP or BLE transport via secure Protocol Communication (protocomm) sessions"; you declare the transport (BLE or SoftAP) and the manager handles advertising, credential exchange, security handshake, connection attempt, and result reporting — [ESP-IDF Wi-Fi Provisioning docs](https://docs.espressif.com/projects/esp-idf/en/v5.1/esp32/api-reference/provisioning/wifi_provisioning.html).
- **`wifi_prov_mgr` init/teardown behavior**: `wifi_prov_mgr_init()` must precede all other `wifi_prov_mgr_` calls and depends on NVS, TCP/IP, Event Loop, Wi-Fi (optionally mDNS) already initialized; the service auto-stops (BLE/SoftAP off) after a successful `apply_config` + next `get_status`, or after a 30 s timeout if no `get_status` arrives — [ESP-IDF docs](https://docs.espressif.com/projects/esp-idf/en/v5.1/esp32/api-reference/provisioning/wifi_provisioning.html).
- **ESP RainMaker (espressif/esp-rainmaker, ESP-IDF, 635 stars)** is the "ESP RainMaker Agent for firmware development" and layers cloud connectivity + phone-app provisioning on the unified provisioning stack — [repo](https://github.com/espressif/esp-rainmaker).
- **Improv Wi-Fi** is an open standard by ESPHome/Home Assistant (funded by Nabu Casa) to get a device onto Wi-Fi over BLE or Serial; ESP Web Tools combines Web Serial + Improv + a firmware manifest so a browser prompts the user to join a network right after flashing — [improv-wifi.com](https://www.improv-wifi.com/), [ESP Web Tools](https://esphome.github.io/esp-web-tools/).
- **ESPHome Improv components**: `improv_serial` (requires the logger component and shares the logger's serial port) and `esp32_improv` (BLE) which "implements the Improv BLE GATT service" via the `esp32_ble_server` component with characteristics for status/error/RPC — [Improv via Serial](https://esphome.io/components/improv_serial/), [Improv via BLE](https://esphome.io/components/esp32_improv/), [ESPHome provisioning overview](https://deepwiki.com/esphome/esphome/9.2-device-provisioning-(improv-and-captive-portal)).

### Inferences
- The ecosystem splits by layer: WiFiManager and captive portals are the Arduino-native DIY pattern; `wifi_prov_mgr` is the ESP-IDF "batteries-included" pattern with real security (protocomm handshake); Improv is the transport-agnostic UX standard that sits above either and is what makes one-click browser flashing+provisioning work for ESPHome/WLED/Tasmota.
- A best-practices guide can recommend Improv for the user-facing setup UX while using `wifi_prov_mgr` (IDF) or a captive portal (Arduino) as the underlying mechanism.

### Gaps
- Did not enumerate `wifi_prov_mgr`'s security scheme names (Security0/1/2 / SRP6a) from a current v5.x page (the fetched doc list skewed to v4.x); the SoftAP/BLE + protocomm architecture is confirmed but the exact security-version options are unverified for 2026.

## Security/pentest firmware architecture and the extra WiFi modes it needs (Marauder, Bruce)

### Takeaway
Security firmwares (Marauder, Bruce — both Arduino/PlatformIO) require WiFi capabilities a normal app never touches: promiscuous (monitor) mode with an RX callback, manual channel setting/hopping, and raw 802.11 frame transmit. These bypass the Arduino `WiFi` class and call ESP-IDF `esp_wifi_*` directly, because the Arduino class only exposes managed STA/AP operation.

### Cited Findings (architectural — modes and APIs only)
- **ESP32 Marauder (justcallmekoko, 12,397 stars, Arduino/PlatformIO, latest v1.17.0 2026-09-16)** self-describes as "A suite of WiFi/Bluetooth offensive and defensive tools for the ESP32"; WiFi logic centralized in `WiFiScan.cpp`/`.h` — [repo](https://github.com/justcallmekoko/ESP32Marauder), [WiFiScan.cpp](https://raw.githubusercontent.com/justcallmekoko/ESP32Marauder/master/esp32_marauder/WiFiScan.cpp).
- **Marauder's reusable monitor-mode helper** encapsulates the full promiscuous setup:
  ```cpp
  void WiFiScan::setWiFiMode(wifi_mode_t mode, wifi_promiscuous_cb_t cb) {
    esp_wifi_set_storage(WIFI_STORAGE_RAM);
    esp_wifi_set_mode(mode);           // often WIFI_MODE_NULL for pure monitor
    esp_wifi_start();
    this->setMac();
    esp_wifi_set_promiscuous(true);
    esp_wifi_set_promiscuous_filter(&filt);
    esp_wifi_set_promiscuous_rx_cb(cb);
  }
  ```
  — [WiFiScan.cpp ~line 3652](https://raw.githubusercontent.com/justcallmekoko/ESP32Marauder/master/esp32_marauder/WiFiScan.cpp).
- **Marauder uses the raw promiscuous packet type** `wifi_promiscuous_pkt_t` in its RX callbacks and counts management frames (`num_beacon`, `num_deauth`, `num_probe`); it maintains a `probe_req_ssids` list for probe-request visualization — [WiFiScan.cpp](https://raw.githubusercontent.com/justcallmekoko/ESP32Marauder/master/esp32_marauder/WiFiScan.cpp).
- **Marauder switches modes explicitly** across `esp_wifi_set_mode(WIFI_MODE_STA / WIFI_MODE_AP / WIFI_MODE_AP_STA / WIFI_MODE_NULL)` for different tools, and tears down monitor mode by `esp_wifi_set_promiscuous(false)` then `esp_wifi_set_mode(WIFI_MODE_NULL)` — coexistence handling — [WiFiScan.cpp](https://raw.githubusercontent.com/justcallmekoko/ESP32Marauder/master/esp32_marauder/WiFiScan.cpp).
- **Marauder channel control / hopping**: a `changeChannel(set_channel)` wrapper around `esp_wifi_set_channel(set_channel, WIFI_SECOND_CHAN_NONE)`; channel chosen randomly (`random(1,15)`) for hopping or from a `dual_band_channels[]` table (dual-band capable SoCs) or an AP's own channel — [WiFiScan.cpp](https://raw.githubusercontent.com/justcallmekoko/ESP32Marauder/master/esp32_marauder/WiFiScan.cpp).
- **Marauder raw frame transmit** uses `esp_wifi_80211_tx(WIFI_IF_STA, frame, len, false)` (checked against `ESP_OK`) — the low-level inject API — [WiFiScan.cpp ~line 8561](https://raw.githubusercontent.com/justcallmekoko/ESP32Marauder/master/esp32_marauder/WiFiScan.cpp).
- **Bruce firmware (BruceDevices/firmware, 6,775 stars, Arduino/PlatformIO, latest 1.16.1 2026-08-11)** organizes WiFi into `src/core/wifi/` (common: `wifi_common`, `wifi_mac`, `webInterface`, WireGuard `wg`) and `src/modules/wifi/` (`sniffer`, `deauther`, `wifi_atks`, `beacon`-related, `channel_analyzer`, `ap_info`, `clients`, `evil_portal`, `karma_attack`, `jam_detect`, `netcut`, `responder`, `socks4_proxy`, `wifi_recover`) — a clean module-per-tool layout — [Bruce tree](https://github.com/BruceDevices/firmware).
- **Bruce's sniffer** uses `wifi_promiscuous_pkt_t` and `wifi_promiscuous_pkt_type_t` (with `WIFI_PKT_MISC`), channel hopping controlled by `#define CHANNEL_HOPPING true` and `#define HOP_INTERVAL 214` ms, and writes captures to `.pcap` files on SD (`/BrucePCAP/...`) — same promiscuous-RX-callback architecture as Marauder — [sniffer.cpp](https://raw.githubusercontent.com/BruceDevices/firmware/main/src/modules/wifi/sniffer.cpp).
- **Bruce raw TX layer**: a `wifiRawTx(WIFI_IF_AP, frame, size)` wrapper plus an `extern "C" int ieee80211_raw_frame_sanity_check(...)` override (the well-known trick to let the IDF accept arbitrary raw frames), and `esp_wifi_set_channel(chan, WIFI_SECOND_CHAN_NONE)` before transmitting — [wifi_atks.cpp](https://raw.githubusercontent.com/BruceDevices/firmware/main/src/modules/wifi/wifi_atks.cpp).
- **Why the IDF layer is required (educational)**: the Arduino `WiFi` class exposes only managed station/AP roles (connect, scan, softAP) and no monitor mode, no per-frame RX callback, no manual channel lock, and no raw injection; those exist only as `esp_wifi_set_promiscuous*`, `esp_wifi_set_channel`, and `esp_wifi_80211_tx` in ESP-IDF (which arduino-esp32 is built on), so security tools drop to the IDF API beneath the Arduino class — [ESP-IDF is the base of arduino-esp32](https://github.com/espressif/arduino-esp32); promiscuous + raw-frame APIs demonstrated in [esp-idf simple_sniffer](https://github.com/espressif/esp-idf/tree/master/examples/network/simple_sniffer).
- **Coexistence with normal STA**: both firmwares show that promiscuous/monitor and normal STA are mutually exclusive at any instant — they call `esp_wifi_set_promiscuous(true)` (usually with `WIFI_MODE_NULL` or a dedicated mode) and must disable it to return to managed STA/AP; a single ESP32 radio cannot simultaneously stay associated as a station and capture on hopping channels — [Marauder WiFiScan.cpp](https://raw.githubusercontent.com/justcallmekoko/ESP32Marauder/master/esp32_marauder/WiFiScan.cpp), [Bruce sniffer.cpp](https://raw.githubusercontent.com/BruceDevices/firmware/main/src/modules/wifi/sniffer.cpp).

### Inferences
- The reusable, guide-worthy pattern is Marauder's `setWiFiMode(mode, cb)` helper: it captures the exact ordering the IDF requires (set storage → set mode → start → set MAC → enable promiscuous → set filter → set RX callback). Getting this order wrong is a common failure, so it is a good "how to enter monitor mode" reference for legitimate WiFi analysis.
- Writing captures as standard `.pcap` (Bruce) is the interoperability pattern for legitimate analysis: output feeds Wireshark rather than a bespoke viewer.
- Legitimate/defensive framings these architectures support: channel occupancy/analysis (`channel_analyzer`), rogue-AP/own-network visibility (`ap_info`, beacon/probe counting), and jamming detection (`jam_detect`) — all read-only monitor use, distinct from the transmit paths.

### Gaps
- I deliberately did not extract or summarize the frame-crafting/attack step logic (deauth/beacon/karma/evil-portal payload construction) beyond noting the API surface, per the educational/architectural constraint.
- Whether newer ESP32 variants (C6/dual-band) change the promiscuous/channel API semantics is not verified here (Marauder references a `dual_band_channels[]` table but I did not confirm the SoC-specific behavior).

## M5 Cardputer ecosystem: shared WiFi patterns/libraries and hardware constraints

### Takeaway
Cardputer projects are keyboard-driven ESP32-S3 tools built on M5Unified/M5GFX for I/O and the standard Arduino `WiFi` class (or Marauder/Bruce ports) for networking; the hardware constrains them to 2.4 GHz-only 802.11 b/g/n with a small onboard antenna.

### Cited Findings
- **Cardputer hardware**: ESP32-S3FN8 (dual-core Xtensa LX7 @240 MHz, 512 KB SRAM, 8 MB flash), **2.4 GHz Wi-Fi 4 (802.11 b/g/n) only**, Bluetooth 5.0 BLE + Mesh; 1.14" TFT + 56-key keyboard — [CNX Software](https://www.cnx-software.com/2023/10/14/m5stack-cardputer-a-30-card-sized-esp32-s3-computer-with-display-and-keyboard/), [M5Stack docs](https://docs.m5stack.com/en/core/Cardputer).
- **Cardputer-Adv (2025)** keeps ESP32-S3 (Stamp-S3A / ESP32-S3FN8) and 2.4 GHz Wi-Fi but adds an **improved antenna design**, larger 1,750 mAh battery, ES8311 audio codec, BMI270 IMU — [CNX Software Adv](https://www.cnx-software.com/2025/10/23/m5stack-cardputer-adv-esp32-s3-computer-gains-improved-antenna-larger-1750-mah-battery-es8311-audio-codec/).
- **Top Cardputer-tagged WiFi projects** (via `gh` `topic:m5cardputer` sorted by stars, 2026-09-19): geo-tp/Ultimate-Remote (201★, IR remote, WiFi for config), geo-tp/M5Cardputer-Audio-Stream-Server (105★, "streaming it over a Wi-Fi connection to a web page"), henriquesebastiao/saturn (83★, "cool things" firmware), aat440hz/SSHClient-M5Cardputer (63★, SSH over WiFi), geo-tp/Open-Wifi-Scanner (62★, "detect open networks, continuously scanning... display reports on nearby Wi-Fi networks"), Retr0Kr0dy/BeamStalker (15★, RF experimentation firmware), Retr0Kr0dy/non-magical-csi (11★, ESP32 CSI) — [GitHub topic:m5cardputer](https://github.com/topics/m5cardputer).
- **Shared library stack**: M5Unified ("Unified library for M5Stack series", 698★) and M5GFX ("Graphics library", 378★) are the common HAL/graphics dependencies; they handle keyboard/display/power, not WiFi, so WiFi is delegated to the Arduino `WiFi` class or IDF `esp_wifi_*` — [M5Unified](https://github.com/m5stack/M5Unified), [M5GFX](https://github.com/m5stack/M5GFX).
- **Marauder and Bruce both target the Cardputer** as a build variant (Marauder has M5Stick/Cardputer/board build flags; Bruce is explicitly ESP32 multi-board "predatory" firmware run heavily on Cardputer) — [Marauder repo](https://github.com/justcallmekoko/ESP32Marauder), [Bruce repo](https://github.com/BruceDevices/firmware).

### Inferences
- The Cardputer's single 2.4 GHz radio + small antenna means the same coexistence rule applies as any ESP32: monitor/scan and associated-STA are time-shared, and the compact antenna makes RSSI/range weaker than a board with an external antenna — relevant when a guide discusses scan reliability and TX power on this class of device. (Antenna-quality claim is inferred from M5's own "improved antenna" marketing on the Adv, not from measured data.)
- The recurring Cardputer WiFi pattern is: M5Unified for keyboard-driven network selection UI + Arduino `WiFi.scanNetworks()`/`WiFi.begin()` for connect + (for security tools) a Marauder/Bruce-style IDF monitor layer.

### Gaps
- No measured antenna/RSSI comparison between Cardputer and Cardputer-Adv was found (only vendor "improved antenna" wording).
- I did not read individual Cardputer app source to confirm each uses M5Unified specifically vs older per-peripheral libs (M5Cardputer/M5Stack-Core libraries); the dependency is inferred from ecosystem norms plus the library repos' stated scope.

## Cross-cutting: WiFi task isolation, heap/TLS memory, OTA, NVS, reconnect pitfalls

### Takeaway
Mature projects push WiFi onto ESP-IDF's own event/wifi tasks (rather than a hand-rolled task), watch heap around TLS/UI, store credentials in NVS but disable Arduino "persistent" writes after first connect, and treat "tear down before reconfigure" as the fix for reconnect stalls.

### Cited Findings
- **WiFi already runs on its own IDF tasks**: ESPHome hooks `esp_event` (the IDF WiFi/IP driver events run on the event task, not the main loop), so it does not spin its own WiFi thread — it reacts to driver callbacks and advances its state machine in `loop()` — [wifi_component_esp_idf.cpp](https://raw.githubusercontent.com/esphome/esphome/dev/esphome/components/wifi/wifi_component_esp_idf.cpp).
- **Heap accounting around WiFi init**: ESPHome's comment that netif + `esp_wifi_init()` allocate "~15-30KB", and its use of `esp_wifi_set_storage(WIFI_STORAGE_RAM)` to avoid NVS writes, are explicit memory-management choices — [wifi_component_esp_idf.cpp](https://raw.githubusercontent.com/esphome/esphome/dev/esphome/components/wifi/wifi_component_esp_idf.cpp).
- **Heap watchdog → reconnect**: WLED tracks contiguous free heap and forces a WiFi reconnect when it stays low, explicitly to "clear stale allocations if heap is too low for too long" — a documented mitigation for WiFi/TLS heap fragmentation — [wled.cpp](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp).
- **NVS credential storage nuance (reconnect pitfall)**: WLED enables `WiFi.persistent(true)` only for the first connect (faster boot from NVM) then disables it; Tasmota keeps `WiFi.persistent(false)` and `WiFi.disconnect(true)` "to delete SDK wifi config" — both are guarding against stale/corrupt SDK-stored credentials causing reconnect failures — [wled.cpp](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp), [support_wifi.ino](https://raw.githubusercontent.com/arendst/Tasmota/development/tasmota/tasmota_support/support_wifi.ino).
- **Reconnect pitfall — mode must be reset**: WLED comment: resetting to `WIFI_MODE_NULL` before `WiFi.mode(WIFI_STA)` "is required on reconnects when mode is already WIFI_STA" so hostname/TX power actually apply — [wled.cpp initConnection](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp).
- **Reconnect pitfall — waitForConnectResult bug link**: Tasmota calls `WiFi.waitForConnectResult(1000)` with an inline reference to arduino-esp32 issue #14985 — evidence of a known reconnect/timeout defect in the core — [support_wifi.ino](https://raw.githubusercontent.com/arendst/Tasmota/development/tasmota/tasmota_support/support_wifi.ino).
- **OTA coexistence with WiFi**: WLED guards forced reconnect with `if (!Update.isRunning()) forceReconnect = true;` so an in-progress OTA is not interrupted by the heap-recovery reconnect — [wled.cpp](https://raw.githubusercontent.com/wled/WLED/main/wled00/wled.cpp).

### Inferences
- The dominant guidance across projects: do NOT create a bespoke "WiFi task"; ride the IDF WiFi/event tasks and keep your logic event-driven, reserving `loop()`/tick handlers for state transitions. This directly supports a best-practices recommendation.
- Two concrete reconnect pitfalls recur and match the guide's reason-code angle: (a) Arduino core not re-applying hostname/config when already in `WIFI_STA` (fix: cycle to `WIFI_MODE_NULL`), and (b) stale SDK-persisted credentials (fix: `disconnect(true)` / control `persistent()`). ESPHome capturing `wifi_event_sta_disconnected_t.reason` shows the production way to observe disconnect reason codes.

### Gaps
- I did not find a single project that publishes an explicit table mapping WiFi disconnect **reason codes** (e.g., 15 = 4-way-handshake timeout, 201 = NO_AP_FOUND, 205 = CONNECTION_FAIL) to remediation; ESPHome captures the reason field but the branch-by-reason logic and any documented reason→backoff mapping were not extracted from source (would need a deeper read of `wifi_component.cpp`).
- TLS-specific heap sizing numbers (e.g., mbedTLS handshake RAM per connection) were not found in these repos' WiFi files; that concern surfaces in their HTTPS/MQTT components not reviewed here.
