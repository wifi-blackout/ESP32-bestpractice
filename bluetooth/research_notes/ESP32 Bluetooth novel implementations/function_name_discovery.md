# Function-Name-Driven Discovery of ESP32 Bluetooth (BLE) Implementations

Method note: Findings come from GitHub code search (`gh search code '<symbol>' --language=C --limit 50`),
owner-deduped, with star counts from `gh api repos/<owner>/<repo> --jq .stargazers_count` (fetched 2026-09-19),
plus WebSearch/WebFetch for LE Audio. Symbols beginning `esp_ble_*` / `esp_hidd_*` / `esp_hidh_*` are the
**Bluedroid** IDF host API; symbols beginning `ble_gap_*` / `ble_l2cap_*` / `ble_hs_*` are the **NimBLE** host
API (Apache Mynewt NimBLE, cross-platform — many NimBLE hits are actually nRF52, not ESP32; flagged below).
"Star ballpark" is approximate. Heavy caveat: for most Bluedroid symbols the top hits are **mirrors/SDK dumps
of espressif/esp-idf or Arduino cores** (e.g. `deneyapkart/deneyapkart-arduino-core`, `*/esp-idf`,
`Ai-Thinker-Open/*_SDK`, `RogoSolutions/rogo-esp32-sdk`, `Elecrow-RD/CrowPanel-*`), which prove nothing about
real-world use; those are excluded from "notable" lists. `esp_ble_gap_set_channels` returned **zero** hits
(with and without a language filter) — either genuinely unused in public code or the query was rate-limited
(UNVERIFIED).

## Key Question 1: Which advanced BLE capabilities are actually used in the wild on ESP32, and on which SoCs?

### Takeaway
The genuinely differentiated, non-boilerplate ESP32 BLE work clusters in a few capabilities: **custom random
addresses for beacon/Find-My spoofing** (Bluedroid `esp_ble_gap_set_rand_addr`), **HID host** (`esp_hidh_dev_open`),
**HID device** (`esp_hidd_dev_init`), **NimBLE L2CAP servers** (`ble_l2cap_create_server`), and **LE Audio /
ISO** which exists only as Espressif's own examples and only for the newest SoCs. Extended/periodic advertising
and PHY-control symbols appear widely but almost entirely inside SDK mirrors, not application code — real
independent users are rare. Most notable projects run on classic ESP32 or ESP32-S3; LE Audio work is confined
to ESP32-H4 / ESP32-S31.

### Cited Findings

**Extended & periodic advertising (BLE 5, Bluedroid): `esp_ble_gap_ext_adv_start`, `esp_ble_gap_periodic_adv_start`, `esp_ble_gap_periodic_adv_create_sync`**
- These symbols exist only on ESP32 chips with the BLE 5.0 controller (C3/S3/C6/H2, not the original ESP32) — the code-search hits are dominated by espressif/esp-idf and by SDK/Arduino-core mirrors, indicating the API is shipped far more than it is independently used. — [gh search code esp_ble_gap_ext_adv_start](https://github.com/search?q=esp_ble_gap_ext_adv_start+language%3AC&type=code)
- `BlagojeBlagojevic/iBeaconGateway` (~2★) is a rare non-mirror hit across ext-adv, periodic-adv, PHY and mesh symbols — a beacon gateway project. — [repo](https://github.com/BlagojeBlagojevic/iBeaconGateway)
- Espressif's own LE-Audio/ISO examples are the main real consumers of ext/periodic advertising: `examples/bluetooth/esp_ble_iso/big_broadcaster`, `esp_ble_audio/bap/broadcast_source`, `esp_ble_audio/cap/initiator`, `esp_ble_audio/tmap/bms` all call `esp_ble_gap_ext_adv_start` (periodic advertising underlies BIS/Auracast broadcast). — [esp-idf code hits](https://github.com/espressif/esp-idf/tree/master/examples/bluetooth)

**Periodic-advertising SYNC (a scanner following a periodic train): `esp_ble_gap_periodic_adv_create_sync`**
- Non-mirror application hits are essentially absent; every ballpark hit is an esp-idf fork or SDK mirror, so independent periodic-sync receivers on ESP32 appear very rare in public code. — [gh search](https://github.com/search?q=esp_ble_gap_periodic_adv_create_sync+language%3AC&type=code)

**PHY control (2M / Coded / long-range, Bluedroid): `esp_ble_gap_set_preferred_phy`**
- Every distinct non-SDK hit is either a mirror or a general project that merely carries the IDF header; no notable project surfaced whose headline feature is Coded-PHY long range or 2M-PHY throughput. Closest real users are audio/decoder projects (`WillyBilly06/LHDC-V5-Decoder`, `WillyBilly06/ESP32-A2DP-SINK-WITH-CODECS-UPDATED`) that set PHY as part of a larger stack. — [gh search](https://github.com/search?q=esp_ble_gap_set_preferred_phy+language%3AC&type=code)

**HID device (Bluedroid): `esp_hidd_dev_init`**
- `sharandac/arduino-esp32-hedge-ng` (~2★) — custom Arduino-ESP32 core exercising the HID device API (4 hits). — [repo](https://github.com/sharandac/arduino-esp32-hedge-ng)
- `StryderUK/BluetoothHID` (~25★) — BLE HID keyboard/device work. — [repo](https://github.com/StryderUK/BluetoothHID)
- `WikDra/esp32-hid-gamepad-bridge` (~1★) — bridges to expose a HID gamepad. — [repo](https://github.com/WikDra/esp32-hid-gamepad-bridge)
- `m5stack/M5DualKey-UserDemo`, `k0sci3j/BinOwl_Td5Gauge` (~10★, Land-Rover Td5 automotive gauge), `opiopan/elflet` also appear. — [gh search](https://github.com/search?q=esp_hidd_dev_init+language%3AC&type=code)

**HID HOST (Bluedroid, less common than device): `esp_hidh_dev_open`**
- `dmatking/esp32-ble-kbd-host` (~1★) — ESP32 acting as a BLE keyboard **host** (novel; most projects are HID peripherals, not hosts). — [repo](https://github.com/dmatking/esp32-ble-kbd-host)
- `SyXavier/ESP_Player`, `lxy9527git/SmartWatch`, `Neol00/OpenWatchFace`, `m5stack/M5DualKey-UserDemo` use the HID host API (watch/player devices consuming HID peripherals). — [gh search](https://github.com/search?q=esp_hidh_dev_open+language%3AC&type=code)
- `espressif/esp-dev-kits` and `espressif/esp-iot-solution` carry HID host reference code. — [esp-iot-solution](https://github.com/espressif/esp-iot-solution)

**Privacy / security / positioning (Bluedroid): `esp_ble_gap_config_local_privacy`, `esp_ble_gap_add_device_to_resolving_list`, `esp_ble_gap_read_rssi`, `esp_ble_set_encryption`**
- These are widely present but almost entirely inside IDF/SDK mirrors and general BLE demos; no project surfaced whose distinctive purpose is RPA privacy or the resolving list. — [gh search resolving_list](https://github.com/search?q=esp_ble_gap_add_device_to_resolving_list+language%3AC&type=code)
- RSSI-for-positioning real users: `trichl/WildFiOpenSource` (~14★, open-source wildlife-tracking tag) reads RSSI; `iltis42/XCVario` (~75★, glider variometer) and `KMTech-id/Mappi32` also call `esp_ble_gap_read_rssi`. Most other hits are mirrors. — [WildFi](https://github.com/trichl/WildFiOpenSource); [XCVario](https://github.com/iltis42/XCVario)

**Custom / random addresses (Bluedroid): `esp_ble_gap_set_rand_addr`**
- `seemoo-lab/openhaystack` (~13,562★) — the standout novel user: sets a **custom BLE address to broadcast Apple "Find My" (offline finding) beacons**, turning an ESP32 into a DIY AirTag-style tracker for research/interoperability. This is the single highest-impact "custom address" use found. — [repo](https://github.com/seemoo-lab/openhaystack)
- Other hits (`trichl/WildFiOpenSource`, `retro-esp32/RetroESP32`, audio-sink forks) set a static random address as ordinary setup, not as a headline feature. — [gh search](https://github.com/search?q=esp_ble_gap_set_rand_addr+language%3AC&type=code)

**BLE Mesh (Bluedroid): `esp_ble_mesh_init`**
- Non-mirror hits are thin: `chegewara/arduino-esp32-custom` (custom core), `trichl/WildFiOpenSource`, `BlagojeBlagojevic/iBeaconGateway`, plus watch/weather demos. Mesh is well-supported by Espressif but public third-party mesh apps are uncommon relative to the API's prominence. — [gh search](https://github.com/search?q=esp_ble_mesh_init+language%3AC&type=code)

**L2CAP CoC / connection-oriented channels (NimBLE): `ble_l2cap_create_server`** (cross-platform — verify ESP32 per repo)
- `prunkdump/GNUVario-TTGO-T5` (~54★) — glider variometer on TTGO T5 (ESP32) that opens an L2CAP CoC server, a genuinely uncommon higher-throughput BLE-streaming pattern on ESP32. — [repo](https://github.com/prunkdump/GNUVario-TTGO-T5)
- `caa1211/esp32-gt7-dashboard` (~51★) — Gran Turismo 7 telemetry dashboard using NimBLE. — [repo](https://github.com/caa1211/esp32-gt7-dashboard)
- `h2zero/NimBLE-Arduino` (~1,124★) — the widely-used NimBLE Arduino wrapper (library, exposes L2CAP). — [repo](https://github.com/h2zero/NimBLE-Arduino)
- `peng-zhihui/ESP32-PicoDK` (~1,239★) and `peng-zhihui/Peak` (~1,839★) — popular maker boards/firmware built on NimBLE. — [ESP32-PicoDK](https://github.com/peng-zhihui/ESP32-PicoDK)
- CROSS-PLATFORM CAUTION: several top hits are **nRF52, not ESP32** — `InfiniTimeOrg/InfiniTime` (~3,373★, PineTime), `Foundation-Devices/passport-firmware` (hardware wallet), `Zero-Free/nrf52832-nimble`, `apache/mynewt-nimble` (upstream). Do not count these as ESP32 usage. — [InfiniTime](https://github.com/InfiniTimeOrg/InfiniTime)

**MTU / throughput / DLE: `esp_ble_gap_set_prefer_conn_params`, MTU 517**
- Only ordinary connection-parameter tuning surfaced; no project stood out as a dedicated high-throughput/DLE/MTU-517 benchmark beyond Espressif's own `gatt_client`/`gattc_multi_connect` throughput examples in esp-idf. — [gh search](https://github.com/search?q=esp_ble_gap_set_prefer_conn_params+language%3AC&type=code)

### Inferences
- SoC mapping: BLE-5 features (ext/periodic adv, 2M/Coded PHY, ISO) are only present on the newer controllers (C3/S3/C6/H2/C5/H4/S31), while the original ESP32 is BLE 4.2; the code hits reflect this because they carry the newer IDF headers even when unused.
- The gap between "symbol appears in many repos" and "symbol drives a real feature" is large for Bluedroid — most matches are vendored SDK copies. NimBLE symbols (`ble_*`) are a better novelty signal because NimBLE is opt-in and is chosen by hobbyist/firmware projects.
- HID host (`esp_hidh_dev_open`) and L2CAP CoC (`ble_l2cap_create_server`) are the two Bluedroid/NimBLE symbols that most reliably surface higher-effort, less-common ESP32 projects.

### Gaps
- `esp_ble_gap_set_channels` returned no hits — cannot confirm whether that is true rarity or a rate-limited query (UNVERIFIED).
- Could not quantify how many `ble_l2cap_create_server` hits are ESP32 vs nRF52 without opening each repo's build target; flagged the known-nRF ones.
- Did not separately sweep VHCI/`esp_vhci_host_*` / raw HCI usage in depth (out of time budget); noted as a gap for the raw/low-level capability.

## Key Question 2: Which symbols surface genuinely novel or high-effort projects?

### Takeaway
Ranked by novelty-per-hit: (1) `esp_ble_gap_set_rand_addr` -> OpenHaystack Find-My beacons; (2) `ble_l2cap_create_server`
(NimBLE) -> L2CAP-CoC streaming in niche instruments/telemetry; (3) `esp_hidh_dev_open` -> BLE HID *host* work;
(4) NimBLE ext-adv (`ble_gap_ext_adv_configure`) -> BLE security-research tooling. RSSI positioning and
periodic-advertising sync surface fewer standout independent projects than expected.

### Cited Findings
- **Custom-address beacons -> OpenHaystack** `seemoo-lab/openhaystack` (~13,562★): ESP32 firmware that emulates Apple Find My accessories by setting a crafted BLE address — the most-starred novel use in this sweep. — [repo](https://github.com/seemoo-lab/openhaystack)
- **L2CAP CoC streaming -> GNUVario** `prunkdump/GNUVario-TTGO-T5` (~54★): open-source paragliding/glider vario streaming sensor data over an L2CAP connection-oriented channel on ESP32. — [repo](https://github.com/prunkdump/GNUVario-TTGO-T5)
- **HID host -> keyboard host** `dmatking/esp32-ble-kbd-host` (~1★): ESP32 as a BLE keyboard host rather than a peripheral. — [repo](https://github.com/dmatking/esp32-ble-kbd-host)
- **NimBLE ext-adv (`ble_gap_ext_adv_configure`) surfaces BLE security research/tooling** (architectural framing — these are legitimate protocol-analysis/pentest instruments; capability = crafting/observing extended advertising and BLE link behavior):
  - `justcallmekoko/ESP32Marauder` (~12,397★) and `Fr4nkFletcher/ESP32-Marauder-Cheap-Yellow-Display` (~1,759★) — WiFi/BLE analysis and testing firmware (BLE scanning, advertising, spoof-detection features). Legitimate use: security assessment, education, spectrum/traffic analysis. — [Marauder](https://github.com/justcallmekoko/ESP32Marauder)
  - `darkmentorllc/jackbnimble` (~17★) — a NimBLE-based BLE research/exploitation-testing tool (from a BLE security educator). Legitimate use: interoperability and defensive testing. — [repo](https://github.com/darkmentorllc/jackbnimble)
  - `W0rthlessS0ul/nRF24_jammer`, `FernandoHansen666/ScaryRF-315-433mhz`, `hardrive9000/ESP32MarauderCustom` also appear on this symbol (RF/BLE testing). — [gh search](https://github.com/search?q=ble_gap_ext_adv_configure+language%3AC&type=code)
- **Automotive / instrument niche projects** recurring across HID/adv symbols: `Va1tel/ESP32-Volvo-MELBUS` (~3★, Volvo MELBUS bus emulation), `k0sci3j/BinOwl_Td5Gauge` (~10★, Land Rover Td5 gauge), `iltis42/XCVario` (~75★, glider vario), `caa1211/esp32-gt7-dashboard` (~51★, GT7 telemetry). — [Volvo-MELBUS](https://github.com/Va1tel/ESP32-Volvo-MELBUS)
- **Wearables / badges** on NimBLE + HID: `frankcohen/ReflectionsOS` (~116★, wearable OS), `nsec/nsec-badge-controller-screen` (~3★, NorthSec conference badge), `peng-zhihui/Peak` (~1,839★). — [ReflectionsOS](https://github.com/frankcohen/ReflectionsOS)

### Inferences
- The strongest novelty signal is a **NimBLE symbol appearing in a firmware repo with its own build system** (not a vendored SDK), because NimBLE is a deliberate choice; Bluedroid symbols need manual filtering of mirrors.
- Security-research tooling (Marauder family, jackbnimble) is the dominant "advanced BLE" category by stars after OpenHaystack; the underlying capability is crafting/observing extended advertising and link-layer behavior — legitimately used for assessment and education.

### Gaps
- Star counts for security tools reflect the whole project, not the specific advanced-BLE feature; cannot attribute stars to the symbol itself.
- Some high-star NimBLE hits (`InfiniTime`, `passport-firmware`) are nRF52 and were excluded from ESP32 novelty claims.

## Key Question 3: What is the honest state of LE Audio on ESP32 in 2026?

### Takeaway
As of 2026, LE Audio on ESP32 is **real and shipping, but only on the newest SoCs — ESP32-H4 and ESP32-S31 —
via a binary library derived from Zephyr**; it is **not** available on classic ESP32, C3, S3, H2, or C6.
ESP-IDF ships working BAP/CAP/TMAP and ISO (CIS/BIS) examples, but only built for those new targets. Verdict:
shipping on H4/S31 (S31 reached mass production July 2026), roadmap/absent on all mainstream older parts.

### Cited Findings
- ESP-IDF provides **ESP-BLE-AUDIO and ESP-BLE-ISO components**; ESP-BLE-ISO exposes LE Isochronous Channels APIs for connection-oriented **CIS** and connectionless **BIS** streaming and ISO data paths (e.g. LC3 audio). — [ESP-IDF LE Audio intro](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s31/api-guides/esp-ble-audio/ble-audio-introduction.html); [ESP-BLE-ISO reference](https://docs.espressif.com/projects/esp-idf/en/latest/esp32s31/api-reference/bluetooth/esp-ble-iso.html)
- The ESP-IDF docs for LE Audio / ESP-BLE-ISO are published **only under the `esp32s31` target path**, indicating the feature is built for the new S31 (and H4) rather than mainstream chips. — [docs URL path esp32s31](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s31/api-guides/esp-ble-audio/ble-audio-introduction.html)
- ESP-IDF contains concrete LE Audio / ISO examples: `examples/bluetooth/esp_ble_audio/{bap/broadcast_source, cap/initiator, tmap/bms}` and `examples/bluetooth/esp_ble_iso/{big_broadcaster, cis_peripheral}` — i.e. **BAP, CAP, TMAP profiles and CIS/BIS ISO** are demonstrated. — [esp-idf examples/bluetooth](https://github.com/espressif/esp-idf/tree/master/examples/bluetooth) (verified via code-search hits during this sweep)
- LE Audio is delivered through `espressif/esp-ble-audio-lib`, described as **binary libraries** for Bluetooth Audio Profiles under Apache-2.0, whose "majority of the code ... is derived from the **Zephyr Project**." — [esp-ble-audio-lib](https://github.com/espressif/esp-ble-audio-lib)
- **ESP32-H4** (announced 2024-04-11) is Bluetooth 5.4 and explicitly supports "LE Audio, LE Isochronous Channels (BIS and CIS), Connection Subrating, Periodic Advertising with Responses (PAwR)" plus AoA/AoD direction finding. The announcement gives no LC3/Auracast wording and no dated availability. — [Espressif ESP32-H4 news](https://www.espressif.com/en/news/ESP32-H4)
- **ESP32-S31** (announced ~March–April 2026) is a dual-core RISC-V Wi-Fi 6 + Bluetooth 5.4 + 802.15.4 SoC; BT 5.4 "adds LE Audio for high-quality wireless audio streaming ... with LC3 codec and multi-stream audio," alongside BR/EDR and dual I2S with hardware Bluetooth audio synchronization. — [Espressif ESP32-S31 release](https://www.espressif.com/en/news/ESP32_S31_Release)
- **ESP32-S31 entered mass production and is available for purchase** (announced 2026; Adafruit confirmation dated 2026-07-27). — [Espressif ESP32-S31 mass production](https://www.espressif.com/en/news/ESP32_S31_Mass_Production); [Adafruit 2026-07-27](https://blog.adafruit.com/2026/07/27/esp32-s31-now-in-mass-production-and-available-for-purchase/)
- Independent assessment: "Do not treat classic ESP32 as a production Auracast radio"; classic ESP32 and common variants are "a weak choice," while H4/S31 are "more interesting ... but only after project-specific validation" — advises pairing legacy ESP32 with a dedicated bridge MCU (Nordic nRF5340 / STM32WBA) for Auracast. — [bluesbrackets: ESP32 Auracast](https://bluesbrackets.com/blogs/auracast_mcu)
- Community demand for LE Audio on older parts is unmet: there are open ESP-IDF issues requesting LE Audio on ESP32-C6 and an esp-adf Auracast ticket, consistent with it not being available there. — [esp-idf issue #12277 (LE Audio on C6)](https://github.com/espressif/esp-idf/issues/12277); [esp-adf Auracast issue #1544](https://github.com/espressif/esp-adf/issues/1544)
- A third-party ESP32 LE Audio / Auracast project exists — `sskoog/ble_audio` ("Bluetooth 5.3+ Low Energy Audio, Auracast implementation on ESP32 devices") — indicating hobbyist experimentation beyond Espressif's own examples. — [sskoog/ble_audio](https://github.com/sskoog/ble_audio) (contents UNVERIFIED — listing only)

### Inferences
- The 2026 verdict is a clean split: **LE Audio ships on ESP32-H4 (low-power BT-5.4 part) and ESP32-S31 (high-end Wi-Fi-6 part, now in mass production)** through the Zephyr-derived binary lib, while every mainstream chip already in the field (original ESP32, C3, S3, C6, H2) does **not** get LE Audio. Auracast/BIS broadcast is therefore only a realistic ESP32 target on H4/S31.
- Because the audio stack is a binary blob derived from Zephyr, ESP32 LE Audio maturity effectively tracks Zephyr's LE Audio profiles rather than a from-scratch Espressif implementation.

### Gaps
- `esp-ble-audio-lib` README could not be scraped (WebFetch returned only the boilerplate license/Zephyr note); the exact per-chip profile matrix (which of BAP/CAP/TMAP/CSIP/HAP/VCP on H4 vs S31) is UNVERIFIED from primary text — inferred from the esp-idf example set (BAP/CAP/TMAP + CIS/BIS confirmed present).
- No primary Espressif source explicitly states LC3 support for ESP32-H4 (the H4 news page omitted it); LC3 is stated for S31. Whether H4 and S31 share identical LE Audio feature sets is UNVERIFIED.
- Real-world third-party ESP32 LE Audio products (vs. examples) are essentially absent from search as of this sweep; adoption appears to be at the reference-example/early-adopter stage.
