# Espressif Bluetooth Stack Architecture on the ESP32 Family (current as of 2026)

> Scope note: "ESP-IDF-only" facts are marked; "arduino-exposed" facts are drawn directly from the
> pinned arduino-esp32 clone. Pinned clone verified at:
> [espressif/arduino-esp32 @ 94afccf](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/)
> - **Commit:** `94afccf` — "change(version): Update core version to 3.3.12"
> - **ESP_ARDUINO_VERSION:** 3.3.12 (MAJOR 3 / MINOR 3 / PATCH 12), from `cores/esp32/esp_arduino_version.h`
> - BLE library version (`libraries/BLE/library.properties`): 3.3.12, maintainer `lucasssvaz`, original author Neil Kolban.

## Variant support matrix (Classic vs BLE, BLE version, BLE 5 features)

### Takeaway
Only the original **ESP32** has Bluetooth Classic (BR/EDR); every other variant is BLE-only. **ESP32-S2 has no Bluetooth at all.** Newer RISC-V parts (C2/C3/C6/H2/C5/C61) are BLE 5.x. The original ESP32 is BLE 4.2 and does *not* implement BLE 5 PHY/adv-extension features despite carrying a "BLE 5.0" certification stamp.

### Cited Findings
- **Classic Bluetooth (BR/EDR): ESP32 only.** Espressif's own guide states only ESP32 (and, per one aggregated fetch, historically the discussion around S3) — but authoritative sources confirm **ESP32-S3 does NOT support Classic**; "The only Espressif chip that supports Bluetooth Classic is the original ESP32." — [ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html); [B4X / ESP32 forum discussion](https://www.b4x.com/android/forum/threads/esp32-s3-no-classic-bluetooth.145742/)
- **ESP32 (original):** Dual-mode "4.2 + BR/EDR, LE". "ESP32 supports Dual-Mode Bluetooth 4.2 and is certified for Dual-Mode Bluetooth 4.2 and Bluetooth LE 5.0. However, it does not support Bluetooth LE 5.0 features such as 2M PHY, LE Long Range, and ADV Extensions." — [ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html); [Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32)
- **ESP32-S2:** No Bluetooth (Wi-Fi only). — [Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32)
- **ESP32-S3:** BLE 5.0 (LE only), certified Bluetooth LE 5.0; no Classic. Supports BLE 5.0 features. — [Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32); [Espressif ESP32-S3 product page](https://www.espressif.com/en/products/socs/esp32-s3); [ESP32-S3 datasheet](https://cdn-shop.adafruit.com/product-files/5477/esp32-s3_datasheet_en.pdf)
- **ESP32-C2 (ESP8684):** BLE only, certified BLE 5.3. ESP-Bluedroid on C2 supports BLE only. — [ESP-IDF C2 BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32c2/api-guides/ble/overview.html); [Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32)
- **ESP32-C3:** BLE only, certified BLE 5.0 (Wikipedia lists "5.3 + LE"; per-chip certification commonly cited as 5.0). — [Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32); [ESP-IDF C3 Bluetooth overview](https://docs.espressif.com/projects/esp-idf/en/v5.3/esp32c3/api-guides/bluetooth.html)
- **ESP32-C6:** BLE 5 (LE) + 802.15.4 (Zigbee 3.0 / Thread 1.3) + Wi-Fi 6. Wikipedia lists "5.3 + LE". — [Espressif ESP32-C6 product page](https://www.espressif.com/en/products/socs/esp32-c6); [ESP32-C6 datasheet](https://www.espressif.com/sites/default/files/documentation/esp32-c6_datasheet_en.pdf)
- **ESP32-H2:** BLE 5 (LE) + 802.15.4 (Zigbee/Thread), **no Wi-Fi**. First ESP32 with Zigbee/Thread. Wikipedia lists "5.3 + LE". — [Espressif ESP32-H2 product page](https://www.espressif.com/en/products/socs/esp32-h2); [Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32)
- **ESP32-C5:** BLE 5.x (Wikipedia table renders "6 + LE") + Wi-Fi 6 (dual-band 2.4/5 GHz) + 802.15.4. — [Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32)
- **ESP32-C61:** Wi-Fi 6 + **Bluetooth 5 (LE)**. "Bluetooth 5 (LE) radio supports long-range operation through advertisement extension and coded PHY, while also supporting 2 Mbps of high throughput PHY. ESP32-C61 also supports the Bluetooth Mesh 1.1 protocol." No 802.15.4. — [Espressif ESP32-C61 product page](https://www.espressif.com/en/products/socs/esp32-c61); [LinuxGizmos ESP32-C61 launch](https://linuxgizmos.com/espressif-launches-esp32-c61-with-advanced-wi-fi-6-and-bluetooth-5-technologies/)

### Inferences
- BLE 5 features (2M PHY, Coded PHY long-range, extended advertising, periodic advertising) are available on all BLE-5 parts (S3, C2, C3, C6, H2, C5, C61) but **not** on the original ESP32 (BLE 4.2 controller). Firmware needing extended/periodic advertising or long range must target a BLE-5 SoC.
- H2 and C6 are the parts to reach for when combining BLE with Thread/Zigbee (dual 2.4 GHz protocol stacks over the shared radio).

### Gaps
- **Discrepancy: Wikipedia's comparison table lists ESP32-C61 as "No" Bluetooth**, which is contradicted by Espressif's own product page (BLE 5 LE). Treat Espressif's page as authoritative; Wikipedia appears stale/incorrect for C61.
- Exact per-chip BLE certification versions (5.0 vs 5.3 vs 5.4) vary between Wikipedia and per-chip datasheets and between IDF releases; the report should cite the specific chip datasheet for a precise cert number rather than a single blanket "5.3".
- One WebFetch of the ESP-IDF overview erroneously reported "ESP32-S3 supports Classic Bluetooth" and mentioned an "ESP32-H4" with BLE Audio/ISO. The S3-Classic claim is **false** (verified against datasheet/forum). ESP32-H4 could not be independently confirmed here and is flagged as **unverified**.

## Host stacks: ESP-Bluedroid vs ESP-NimBLE

### Takeaway
ESP-IDF ships two Bluetooth host stacks: **Bluedroid** (default; dual-mode — Classic BR/EDR + BLE) and **Apache NimBLE** (BLE-only, smaller flash/RAM). Espressif recommends NimBLE for BLE-only, resource-constrained designs. Crucially, **arduino-esp32 core 3.3.x's built-in `BLE` library uses Bluedroid on the classic ESP32 and NimBLE on all other SoCs**, selected at compile time.

### Cited Findings
- ESP-IDF supports two host stacks: **ESP-Bluedroid** (default, supports both Classic BT and BLE) and **ESP-NimBLE** (Apache NimBLE-based, BLE only). "Although both support Bluetooth LE, ESP-NimBLE requires less heap and flash size." — [ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)
- **Kconfig switches** (ESP-IDF): `CONFIG_BT_ENABLED` (master Bluetooth on/off), then mutually-exclusive `CONFIG_BT_BLUEDROID_ENABLED` vs `CONFIG_BT_NIMBLE_ENABLED`; enabling NimBLE typically: `CONFIG_BT_ENABLED=y`, `CONFIG_BT_BLE_ENABLED=y`, `CONFIG_BT_BLUEDROID_ENABLED=n`, `CONFIG_BT_NIMBLE_ENABLED=y`; extended advertising adds `CONFIG_BT_NIMBLE_EXT_ADV=y`. — [taks/esp32-nimble README](https://github.com/taks/esp32-nimble); [arduino-esp32 issue #9835](https://github.com/espressif/arduino-esp32/issues/9835)
- **Flash footprint:** NimBLE is markedly smaller. Reported figures: ~254 KB smaller binary for the heart-rate-server example; another report ~215 KB flash saved (nearly 20% of total flash); earlier work cited ~170 KB less program memory. — [aws/amazon-freertos issue #1495](https://github.com/aws/amazon-freertos/issues/1495); [Moddable blog](https://moddable.com/blog/moddable-sdk-improvements-for-esp32-projects/)
- **RAM footprint (mixed results):** one measurement found ~33 KB more free system memory with NimBLE after a connection; another found NimBLE needs ~6–7 KB *more* heap than Bluedroid with identical code. Net RAM depends heavily on config. — [aws/amazon-freertos issue #1495](https://github.com/aws/amazon-freertos/issues/1495); [ESP32 forum: reduce NimBLE RAM](https://esp32.com/viewtopic.php?t=33783)
- **Feature difference:** Bluedroid = Classic BT + BLE dual-mode (needed for BR/EDR, A2DP, SPP, HFP, classic HID); NimBLE = BLE only. — [ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)

### arduino-esp32 built-in BLE library backend (verified from clone)
- The `libraries/BLE` source compiles for **both** backends via preprocessor guards `CONFIG_BLUEDROID_ENABLED` and `CONFIG_NIMBLE_ENABLED` (see `BLEDevice.cpp`, e.g. lines 34, 73, 86, 304, 413; parallel Bluedroid/NimBLE branches throughout). A `BLEStack` enum (`BLUEDROID`, `NIMBLE`, `UNKNOWN`) exists in `BLEDevice.h`. — clone `libraries/BLE/src/BLEDevice.cpp`, `BLEDevice.h`
- **Backend selection per SoC (from the library README):** "It covers both Bluedroid (ESP32) and NimBLE (other SoCs) implementations." "Bluedroid ... is used by the ESP32 in the Arduino Core." "NimBLE ... is used by all SoCs that are not the ESP32." So classic ESP32 → Bluedroid; C3/S3/C6/H2/C2/C5/C61 → NimBLE, chosen by the per-target precompiled sdkconfig. — clone `libraries/BLE/README.md` (lines 7, 18, 87–104)
- **Roadmap / lag warning:** "Bluedroid will be replaced by NimBLE in version 4.0.0 of the Arduino Core. Bluetooth Classic and Bluedroid will no longer be supported but can be used by using Arduino as an ESP-IDF component." — clone `libraries/BLE/README.md` (line 99)
- Bluedroid remains the default on the classic ESP32 in 3.x; switching the classic ESP32's built-in library to NimBLE is a point of friction (community requests). — [arduino-esp32 issue #11822](https://github.com/espressif/arduino-esp32/issues/11822); [arduino-esp32 issue #9835](https://github.com/espressif/arduino-esp32/issues/9835)
- For a richer/independent NimBLE API on Arduino, h2zero's NimBLE-Arduino is the common third-party option; the built-in library's NimBLE branch is partly based on h2zero's work. Note: NimBLE-Arduino historically could not support C6/H2 on 3.x because "libbt has Bluedroid enabled and the controller is NimBLE based, which causes conflicts." — [h2zero/NimBLE-Arduino](https://github.com/h2zero/NimBLE-Arduino); [arduino-esp32 issue #9835](https://github.com/espressif/arduino-esp32/issues/9835)

### Inferences
- On the classic ESP32 the built-in Arduino `BLE` library pays the Bluedroid flash/RAM tax whether or not Classic is used; developers wanting NimBLE's savings on the classic ESP32 today must use Arduino-as-IDF-component or the h2zero library.
- Because backend differs by SoC, portable Arduino BLE code should avoid Bluedroid- or NimBLE-specific access-permission idioms; the README notes permission APIs differ between backends (`setAccessPermissions()` vs characteristic properties).

### Gaps
- No single authoritative Espressif number for NimBLE-vs-Bluedroid RAM delta; figures conflict and are config-dependent (report should present a range, not a point value).

## Controller / Host architecture and controller-memory release

### Takeaway
The stack splits into a hardware-facing **Controller** (PHY + Link Layer, communicates via HCI) and a **Host** (L2CAP, ATT/GATT, SMP, GAP; Bluedroid or NimBLE), coexisting on-chip through a Virtual HCI. Controller is brought up with `esp_bt_controller_init()` + `esp_bt_controller_enable(mode)`; BLE-only apps can permanently reclaim Classic-BT RAM via `esp_bt_controller_mem_release(ESP_BT_MODE_CLASSIC_BT)`, but ordering/state rules are strict and irreversible.

### Cited Findings
- **Layering:** Controller = PHY + Link Layer, interfaces to hardware and talks upward over HCI. Host = "low-level Bluetooth protocols such as L2CAP, GATT/ATT, SMP, and GAP," exposes APIs to apps, talks to the Controller over HCI. Layers may be separated (SDIO/USB/UART) or coexist on one chip via **VHCI**. — [ESP-IDF BLE introduction](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/get-started/ble-introduction.html)
- **BT controller modes** (arg to `esp_bt_controller_enable`): `ESP_BT_MODE_BLE` (BLE only), `ESP_BT_MODE_CLASSIC_BT` (Classic only), `ESP_BT_MODE_BTDM` (dual mode; ESP32 only). — [ESP-IDF Controller & HCI](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html)
- **arduino-esp32 init flow (verified from clone `BLEDevice::init`, `BLEDevice.cpp` ~L288–360):**
  - On classic ESP32 with Bluedroid it calls the Arduino helper `btStart()` (which wraps controller init/enable + Bluedroid init), guarded by `#if defined(ARDUINO_ARCH_ESP32)`.
  - Other SoCs / IDF-component path call `nvs_flash_init()` → `esp_bt_controller_init(&bt_cfg)` (with `BT_CONTROLLER_INIT_CONFIG_DEFAULT()`) → `esp_bt_controller_enable(ESP_BT_MODE_BLE)` (or `ESP_BT_MODE_BTDM` when `CONFIG_BT_CLASSIC_ENABLED`) → `esp_bluedroid_init()` + `esp_bluedroid_enable()`; the NimBLE branch calls `nimble_port_init()` then `nimble_port_freertos_init()`.
  - `init()` first checks `btMemReleased(BT_MODE_BLE)` and aborts if BLE controller memory was already released.
  - `deinit(bool release_memory=false)` tears down host + controller (`esp_bluedroid_disable/deinit`, `nimble_port_stop/deinit`, `esp_bt_controller_disable/deinit`).
- **Reclaiming Classic-BT RAM (ESP-IDF):** For a BLE-only app that enables `ESP_BT_MODE_BLE`, "it is safe to call `esp_bt_controller_mem_release(ESP_BT_MODE_CLASSIC_BT)` at initialization time to free unused BT Classic memory." On the classic ESP32 this frees the EM BR/EDR + EM SYNC (SCO/eSCO) region (roughly one-third of the 64 KiB shared window) that BLE never uses. — [ESP-IDF Controller & HCI](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html); [esp-hal PR #14 (memory map detail)](https://github.com/emobotics-dev/esp-hal/pull/14)
- **Ordering / irreversibility rules:** Release is **permanent** — "the process cannot be reversed ... you cannot use the bluetooth mode which you have released." Do **not** call it if firmware may later switch modes (BLE→Classic or disabled→enabled). It "should only be called when the Controller is in `ESP_BT_CONTROLLER_STATUS_IDLE` status" (i.e., before `esp_bt_controller_init`/at init time, not after enable). — [ESP-IDF Controller & HCI](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html); [SourceVu esp_bt_mem_release](https://sourcevu.sysprogs.com/espressif/esp-idf/symbols/esp_bt_mem_release); [arduino-esp32 issue #6451](https://github.com/espressif/arduino-esp32/issues/6451)
- Related helper `esp_bt_mem_release(ESP_BT_MODE_BTDM)` releases *all* BT controller + host memory when Bluetooth will not be used at all (e.g., freeing ~common tens of KB to give back to the app heap). — [SourceVu esp_bt_mem_release](https://sourcevu.sysprogs.com/espressif/esp-idf/symbols/esp_bt_mem_release); [arduino-esp32 issue #6451](https://github.com/espressif/arduino-esp32/issues/6451)

### Inferences
- Why ordering matters: `mem_release` must precede (or occur at) controller init while status is IDLE; once the controller is enabled the region is in use and cannot be reclaimed. Releasing Classic memory on a dual-mode build, or before deciding to use Classic, permanently disables BR/EDR for that boot.
- On the classic ESP32, a BLE-only Arduino sketch that never needs Classic can recover meaningful RAM by releasing `ESP_BT_MODE_CLASSIC_BT`; the built-in library defaults to Bluedroid+BLE mode there, so this is the main RAM lever.

### Gaps
- The arduino-esp32 built-in `BLE` library does not itself call `esp_bt_controller_mem_release` (grep of `libraries/BLE/src` found no `mem_release`/`controller_mem` references); reclaiming Classic RAM in Arduino requires the developer to call it manually (or use `BluetoothSerial`'s `esp_bt_mem_release` pattern from issue #6451). This is a real arduino-vs-IDF gap worth flagging.

## arduino-esp32 BLE API surface (verified from clone)

### Takeaway
The built-in `BLE` library exposes the classic "Kolban" C++ API centered on the static `BLEDevice` factory, with server (peripheral), client (central), advertising, and scanning objects plus GATT service/characteristic/descriptor classes and callback base classes. `SimpleBLE` is a tiny advertising-only beacon helper.

### Cited Findings
- **Init:** `BLEDevice::init(String deviceName = "")` (static). `BLEDevice::deinit(bool release_memory = false)`. — clone `BLEDevice.h` (L203, L232)
- **Factory / accessor methods (all static on `BLEDevice`):** `createClient()` → `BLEClient*`; `createServer()` → `BLEServer*`; `getScan()` → `BLEScan*`; `getAdvertising()` → `BLEAdvertising*`. — clone `BLEDevice.h` (L197–222)
- **Core classes present** (`libraries/BLE/src`): `BLEDevice`, `BLEServer`, `BLEClient`, `BLEAdvertising`, `BLEAdvertisedDevice`, `BLEScan`, `BLEService`, `BLECharacteristic`, `BLEDescriptor`, `BLERemoteService/Characteristic/Descriptor`, `BLEAddress`, `BLEUUID`, `BLEValue`, `BLESecurity`, `BLEBeacon`, `BLEHIDDevice`, `BLEEddystoneURL`, `BLEEddystoneTLM`, standard descriptors `BLE2901`/`BLE2902` (CCCD)/`BLE2904`. Callback base classes include `BLEDeviceCallbacks`, `BLESecurityCallbacks` (plus per-object `BLEServerCallbacks`, `BLECharacteristicCallbacks`, `BLEAdvertisedDeviceCallbacks` used in examples). — clone `libraries/BLE/src/` directory listing; `BLEDevice.h` (L146–153, L317)
- **Library header exports** (`library.properties includes=`): `BLEDevice.h, BLEUtils.h, BLEScan.h, BLEAdvertisedDevice.h`. Architecture restricted to `esp32`. — clone `libraries/BLE/library.properties`
- **SimpleBLE:** a minimal advertising-only helper class — `SimpleBLE::begin(String localName = "")` starts BLE advertising, `end()` stops it. Guarded by `SOC_BLE_SUPPORTED` and backend macros; works on both Bluedroid and NimBLE builds. It is a beacon/advertiser convenience, not a full GATT stack. — clone `libraries/SimpleBLE/src/SimpleBLE.h`

### Inferences / gotchas
- `BLEDevice::init()` must be called before any other BLE call — the library logs `"BLE is not initialized. Call BLEDevice::init() first"` from every accessor if skipped (seen dozens of times in `BLEDevice.cpp`).
- Access-permission APIs differ by backend (Bluedroid `setAccessPermissions()` vs NimBLE characteristic properties per the README) — a portability gotcha when moving a sketch from ESP32 to C3/S3.

### Gaps
- Full per-method signatures for BLEServer/BLECharacteristic notify/indicate, security IO-cap setup, etc. were not exhaustively extracted here (available in the respective headers if the report needs them).

## Memory & partitions

### Takeaway
BLE (especially Bluedroid) is a heavy library; BLE-plus-WiFi sketches routinely exceed the default 1.2 MB app partition, so a larger partition scheme (or custom `partitions.csv`) is commonly required.

### Cited Findings
- Default Arduino partition gives ~1.2 MB app; **"Minimal SPIFFS"** raises usable program space to ~1.9 MB (two OTA app slots of 0x1E0000); **"Huge APP"** provides a single 3 MB app partition (0x300000) with no OTA. — [Robot Zero One: Arduino IDE partitions](https://robotzero.one/arduino-ide-partitions/); [arduino-esp32 issue #339](https://github.com/espressif/arduino-esp32/issues/339)
- Arduino derives max sketch size from the selected partition scheme, so BLE+WiFi builds hitting "Sketch too big" are resolved by choosing Minimal SPIFFS / Huge APP or supplying a custom `partitions.csv` in the sketch folder. — [arduino-esp32 issue #339](https://github.com/espressif/arduino-esp32/issues/339); [Dots and Brackets: arduino-cli partition scheme](https://codeblog.dotsandbrackets.com/arduino-cli-partition-scheme/)

### Inferences
- Choosing Huge APP disables OTA (single app slot) — a trade-off for BLE+WiFi products that also want OTA; those should size a custom partition table instead.
- NimBLE-backed builds (all non-ESP32 SoCs in the built-in library) fit more easily in default partitions than Bluedroid ESP32 builds because of NimBLE's smaller binary.

### Gaps
- No single official Espressif "BLE needs X KB heap at connection" figure was captured; heap depends on stack (Bluedroid/NimBLE), number of connections, and MTU. Report should cite ranges from the footprint section above rather than a fixed number.

## WiFi/BT coexistence

### Takeaway
All ESP32 radios share one 2.4 GHz RF front-end, so Wi-Fi, BT/BLE, and 802.15.4 are time-division multiplexed. Software coexistence must be explicitly enabled (`CONFIG_ESP_COEX_SW_COEXIST_ENABLE`); Wi-Fi+BLE is officially supported and stable, with an inherent throughput/latency cost from time-slicing.

### Cited Findings
- Single shared 2.4 GHz ISM RF module across Wi-Fi / BT-BLE / 802.15.4; only one can TX/RX at a time, managed by "time-division multiplexing." — [ESP-IDF coexistence guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)
- **Enable switch:** `CONFIG_ESP_COEX_SW_COEXIST_ENABLE` (menuconfig); without it software coexistence does not operate. — [ESP-IDF coexistence guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)
- **Arbitration:** fixed time slices per protocol within a coexistence period, ordered Wi-Fi → BT → BLE, each protocol prioritized in its slice; period/slice proportions adapt to Wi-Fi state (IDLE → BT controls; CONNECTED → period >100 ms aligned to TBTT; SCAN/CONNECTING → longer Wi-Fi slices). High-priority BLE advertising events can preempt a Wi-Fi slice. — [ESP-IDF coexistence guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)
- **Supported scenarios:** Wi-Fi + BLE = fully stable across STA scan/connect/connected and SoftAP; Wi-Fi + Classic BT = stable for inquiry/page/connected; SoftAP connecting/connected and sniffer modes are marked unstable. — [ESP-IDF coexistence guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)
- **Espressif optimization guidance:** run the Wi-Fi stack and BT controller/host on separate CPU cores (dual-core parts); enable full-scan support to avoid BLE scan interruption; keep connectionless power-save params at defaults unless well tested. — [ESP-IDF coexistence guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)

### Inferences
- Because one radio is shared, simultaneous Wi-Fi throughput and BLE connection interval/latency degrade under coexistence; latency-sensitive BLE (e.g., HID) should widen tolerances or schedule Wi-Fi activity.
- Single-core RISC-V parts (C2/C3/C6/H2/C61) cannot use the "separate cores" mitigation, so coexistence pressure is higher there than on dual-core ESP32/S3.

### Gaps
- Quantified throughput-impact numbers (e.g., % Wi-Fi loss under active BLE) were not found in official docs during this pass; Espressif presents scenario stability tables rather than benchmark percentages.
- Whether/how much of this coexistence config is exposed through arduino-esp32 (vs requiring IDF menuconfig) was not verified; in Arduino the precompiled libs generally ship with coexistence enabled, but this is **unverified** here.

## Espressif official best-practice documentation (link set)

### Cited Findings (reference links for the report)
- Bluetooth API index (ESP-IDF, stable): https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/index.html
- BLE overview / support matrix: https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html
- BLE "Get Started" / Introduction (controller-host architecture): https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/get-started/ble-introduction.html
- Controller & HCI (modes, `esp_bt_controller_*`, `mem_release`): https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html
- Wi-Fi/BT/802.15.4 Coexistence guide: https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html
- ESP-FAQ Bluetooth LE & Bluetooth: https://docs.espressif.com/projects/esp-faq/en/latest/software-framework/bt/ble.html
- NimBLE API reference (path pattern; confirm exact slug per IDF version): https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/nimble/index.html
- arduino-esp32 built-in BLE library source/README: https://github.com/espressif/arduino-esp32/tree/master/libraries/BLE
- h2zero NimBLE-Arduino (third-party, richer NimBLE API): https://github.com/h2zero/NimBLE-Arduino

### Gaps
- The exact NimBLE guide URL slug and a dedicated "BLE low power" application-note URL were not directly fetched/confirmed in this pass (NimBLE link is by convention). The report writer should verify the NimBLE and low-power/GATT-server guide slugs against the current IDF version index before publishing.
