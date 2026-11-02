# Target NimBLE and check your silicon first

Before writing a single line of ESP32 Bluetooth code, answer two questions the hardware and the toolchain have already decided for you: **which variant are you on, and which host stack will compile?** Among the chips Arduino-ESP32 3.3.12 targets, only the original **ESP32** has Bluetooth Classic (BR/EDR) (the newer **ESP32-S31**, announced March 2026, also has BR/EDR but has no board or precompiled target in that release); the **ESP32-S2 has no Bluetooth at all**; every other variant (S3, C3, C6, H2, C2, C5, C61) is **BLE-only**, so `BluetoothSerial` and A2DP audio simply fail to build on them ([ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html), [Arduino-ESP32 issue #7937](https://github.com/espressif/arduino-esp32/issues/7937)). On the software side, arduino-esp32 core 3.3.12's bundled `BLE` library is a **hybrid** — it uses Bluedroid on the classic ESP32 and NimBLE on all newer SoCs, chosen at compile time — and **Bluedroid plus Bluetooth Classic are slated for removal in Arduino Core 4.0.0** ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)). The settled recommendation for new BLE work is therefore to **write against the NimBLE API now** (h2zero's NimBLE-Arduino 2.x for a richer standalone library, or the bundled library's NimBLE path), which cuts flash roughly in half and RAM by about 100 kB versus Bluedroid ([esp-nimble-cpp docs](https://h2zero.github.io/esp-nimble-cpp/)). The rest of this guide turns those facts into numbered practices — peripheral and central reference patterns, the callback-context rule, MTU and connection tuning, security, battery-power design, WiFi coexistence, BLE 5 features, and Classic audio — each with real API names, short verbatim code, reference tables, a per-scenario matrix, a pre-flight checklist, and a common-mistakes list. Two themes recur: the single 2.4 GHz radio makes WiFi+BLE a time-sharing compromise, and the scarcest resource in any multi-device design is **connection slots**, not flash.

## How to read this guide: three tiers of evidence

Every non-obvious claim is tagged with one of three provenance tiers. **(e) Primary source** marks behaviour stated in Espressif's ESP-IDF documentation, in arduino-esp32 core source/README/examples verified at commit `94afccf35fb1e401facddbcf9e13bcf7c76a31d8` (`ESP_ARDUINO_VERSION` **3.3.12**, bundling ESP-IDF 5.5), or in the primary documentation/source of the recommended third-party library, **NimBLE-Arduino 2.x** (docs reference esp-nimble-cpp **2.5.0**) ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md), [NimBLE README](https://github.com/h2zero/NimBLE-Arduino)). **(v) Validated in the field** marks advice corroborated by widely-used production repositories (ESPHome, OpenMQTTGateway, ESP32-A2DP, the ESP32-BLE-Keyboard/Mouse/Gamepad HID libraries) or by community measurement. **(h) Hardware fact** marks a claim drawn from a SoC datasheet or Espressif product page. Where a research note flagged a figure as an **inference** or **unverified**, that flag is carried through here rather than papered over — most conspicuously the quantified WiFi+BLE coexistence cost, which no primary source in this corpus supplies.

One caveat frames everything below: **the correct API depends on the SoC and the library.** The bundled library exposes the classic "Kolban" C++ surface (`BLEDevice`, `BLECharacteristic::PROPERTY_*`, `BLE2902` for the CCCD), while NimBLE-Arduino 2.x exposes a near-parallel but renamed surface (`NimBLEDevice`, `NIMBLE_PROPERTY::*`, auto-created CCCD, `NimBLEConnInfo` in every callback). Because the bundled library already routes non-ESP32 SoCs through NimBLE and 4.0.0 drops Bluedroid entirely, the reference sketches in this guide use the **NimBLE-Arduino 2.x** API, with the Bluedroid/bundled equivalents noted inline ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md), [NimBLE 1.x→2.x migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md)).

## Practice 1: know your silicon before you choose a radio feature

**What.** Look up your exact SoC's Bluetooth capability *first*. Confirm whether it has Classic (BR/EDR), which BLE version it certifies, and whether it implements BLE 5 PHYs and extended advertising. Do not assume "ESP32" means one thing.

**Why (e/h).** The variant differences are absolute, not tunable. "The only Espressif chip that supports Bluetooth Classic is the original ESP32"; the original ESP32 is dual-mode **Bluetooth 4.2 + BR/EDR, LE**, and although it is certified for Bluetooth LE 5.0 it "does not support Bluetooth LE 5.0 features such as 2M PHY, LE Long Range, and ADV Extensions" ([ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)). That "only original ESP32" statement predates the **ESP32-S31** (dual-core RISC-V, 2.4 GHz WiFi 6, Bluetooth 5.4 with both LE and Classic BR/EDR, 802.15.4), announced 26 March 2026 and in mass production from 27 July 2026; Arduino-ESP32 3.3.12 has no S31 board entry or precompiled libraries, so its Classic support in Arduino is unverified (checked 2026-10-15) ([Espressif ESP32-S31 announcement](https://www.espressif.com/en/news/ESP32_S31_Release), [mass-production announcement](https://www.espressif.com/en/news/ESP32_S31_Mass_Production)). The **ESP32-S2 has no Bluetooth radio whatsoever** — it is WiFi-only ([Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32)). The S3 and the RISC-V parts (C2, C3, C6, H2, C5, C61) are BLE-only but BLE-5-capable, so they gain 2M PHY, Coded PHY long range, and extended advertising that the classic ESP32 lacks ([Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)). Two of these parts pair BLE with an 802.15.4 radio for Thread/Zigbee — the **C6** (plus WiFi 6) and the **H2** (no WiFi at all) — which makes them the parts to reach for when combining BLE with a mesh protocol ([Espressif ESP32-C6 product page](https://www.espressif.com/en/products/socs/esp32-c6), [Espressif ESP32-H2 product page](https://www.espressif.com/en/products/socs/esp32-h2)).

**How.** Use the variant matrix below as the gate for every radio-feature decision in this guide. The headline gotchas: a `BluetoothSerial`/A2DP sketch that runs on your desk ESP32 will not compile for an S3 or C3; any design needing extended advertising, 2M throughput, or Coded-PHY range must target a BLE-5 SoC and cannot run on the classic ESP32; and an S2 board is a dead end for any Bluetooth feature.

**Gaps to carry through.** Per-chip BLE certification numbers diverge between Wikipedia, per-chip datasheets, and IDF releases (5.0 vs 5.3 vs 5.4) — cite the specific chip datasheet when a precise cert number matters. Wikipedia's comparison table erroneously lists the **C61 as having no Bluetooth**, contradicting Espressif's own product page (BLE 5 LE); treat Espressif as authoritative. One WebFetch during research falsely reported "ESP32-S3 supports Classic Bluetooth" and mentioned an "ESP32-H4" with BLE Audio/ISO; the S3-Classic claim is verified **false**. The **ESP32-H4 is real**: Espressif's announcement lists Bluetooth 5.4 with LE Audio and LE Isochronous Channels (BIS/CIS) ([Espressif ESP32-H4 news](https://www.espressif.com/en/news/ESP32-H4)); ESP-IDF v6.1 publishes preview LE Audio guides for it ([ESP32-H4 LE Audio intro](https://docs.espressif.com/projects/esp-idf/en/stable/esp32h4/api-guides/esp-ble-audio/ble-audio-introduction.html)), but they mention LC3 only in their general description of the standard, so LC3 on the H4 itself remains unverified (see the companion novel-implementations survey).

### ESP32-family Bluetooth capability matrix

| Variant | Classic (BR/EDR) | BLE | BLE 5 PHYs / ext. adv. | Other radio | Headline gotcha |
|---|---|---|---|---|---|
| **ESP32** (original) | **Yes** (dual-mode 4.2) | 4.2 (LE) | **No** 2M/Coded/ext-adv (BLE 4.2 controller) | WiFi 4 | Only Classic part with an Arduino-ESP32 3.3.12 target; "5.0" cert is misleading — no BLE 5 PHY features ([e](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)) |
| **ESP32-S2** | No | **None** | — | WiFi 4 | **No Bluetooth at all** ([h](https://en.wikipedia.org/wiki/ESP32)) |
| **ESP32-S3** | No | 5.0 (LE) | Yes | WiFi 4 | Classic sketches fail to build ([h](https://www.espressif.com/en/products/socs/esp32-s3)) |
| **ESP32-C2** (ESP8684) | No | 5.x (LE) | Yes | WiFi 4 | BLE-only ([e](https://docs.espressif.com/projects/esp-idf/en/stable/esp32c2/api-guides/ble/overview.html)) |
| **ESP32-C3** | No | 5.x (LE) | Yes | WiFi 4 | **Single-core** — worst case for WiFi+BLE coexistence ([h](https://en.wikipedia.org/wiki/ESP32)) |
| **ESP32-C6** | No | 5.x (LE) | Yes | WiFi 6 + 802.15.4 | Reach for BLE+Thread/Zigbee ([h](https://www.espressif.com/en/products/socs/esp32-c6)) |
| **ESP32-H2** | No | 5.x (LE) | Yes | 802.15.4, **no WiFi** | BLE+Thread/Zigbee with no WiFi contention ([h](https://www.espressif.com/en/products/socs/esp32-h2)) |
| **ESP32-C5** | No | 5.x (LE) | Yes | Dual-band WiFi 6 + 802.15.4 | Only dual-band WiFi ESP32 ([h](https://en.wikipedia.org/wiki/ESP32)) |
| **ESP32-C61** | No | **5 (LE)** | Yes (adv-extension, Coded PHY, 2M) + Mesh 1.1 | WiFi 6 | Wikipedia wrongly says "no BT" — trust Espressif ([h](https://www.espressif.com/en/products/socs/esp32-c61)) |
| **ESP32-S31** | **Yes** (hardware) | 5.4 (LE, incl. LE Audio) | Not verified per feature | WiFi 6 + 802.15.4 | No target in Arduino-ESP32 3.3.12 — hardware Classic ≠ Arduino Classic support ([h](https://www.espressif.com/en/news/ESP32_S31_Release)) |

## Practice 2: choose your stack deliberately, and target NimBLE for new BLE code

**What.** Pick a host stack before you pick a library. **Bluedroid** is dual-mode (Classic BR/EDR + BLE) and larger; **NimBLE** is BLE-only and markedly smaller. Choose NimBLE for any BLE-only design; stay on Bluedroid only when you need Bluetooth Classic (A2DP/SPP/HFP) or must integrate with ESPHome's Bluedroid-based BLE components.

**Why (e).** ESP-IDF ships both host stacks: **ESP-Bluedroid** (default, Classic + BLE) and **ESP-NimBLE** (Apache NimBLE, BLE-only). "Although both support Bluetooth LE, ESP-NimBLE requires less heap and flash size," and Espressif recommends NimBLE for BLE-only, resource-constrained designs ([ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)). NimBLE-Arduino "significantly reduces resource usage and improves performance ... as compared with the bluedroid based library," with the maintainer's own docs citing **"nearly 50% reduction in flash use"** and **"approx. 100kB less ram consumed vs the original"** ([NimBLE README](https://github.com/h2zero/NimBLE-Arduino), [esp-nimble-cpp docs](https://h2zero.github.io/esp-nimble-cpp/)). The critical roadmap fact is in the bundled library's own README: **"Bluedroid will be replaced by NimBLE in version 4.0.0 of the Arduino Core. Bluetooth Classic and Bluedroid will no longer be supported but can be used by using Arduino as an ESP-IDF component"** ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)).

**Why (v).** The field has converged accordingly. The ESP32-BLE-Gamepad library switched to NimBLE-Arduino as of v3; ESP32-BLE-Keyboard offers NimBLE via `#define USE_NIMBLE`, cutting flash from 994 KB to 579 KB and freeing ~117 KB heap; OpenMQTTGateway's BLE path uses NimBLE ([ESP32-BLE-Gamepad README](https://raw.githubusercontent.com/lemmingDev/ESP32-BLE-Gamepad/master/README.md), [ESP32-BLE-Keyboard README](https://raw.githubusercontent.com/T-vK/ESP32-BLE-Keyboard/master/README.md), [OpenMQTTGateway BLE docs](https://docs.openmqttgateway.com/use/ble.html)). NimBLE also raises the connection ceiling: Bluedroid typically limits the ESP32 to roughly 3–7 simultaneous connections depending on settings, while NimBLE can support up to 9 ([LastMinuteEngineers ESP32 NimBLE guide](https://lastminuteengineers.com/esp32-nimble-arduino-tutorial/)). The one hard exception is ESPHome, whose `esp32_ble`, `esp32_ble_tracker`, and `bluetooth_proxy` components are **Bluedroid-based and cannot coexist with standalone NimBLE** ([LastMinuteEngineers](https://lastminuteengineers.com/esp32-nimble-arduino-tutorial/)).

**How.** On the classic ESP32, the bundled Arduino `BLE` library defaults to **Bluedroid** and pays its flash/RAM tax whether or not you use Classic; NimBLE's savings there require either Arduino-as-IDF-component or h2zero's library ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md), inference from the stack-architecture note). Because the RAM delta between stacks is **config-dependent and even reverses in some reports** (one measurement found NimBLE using 6–7 kB *more* heap for identical code), treat the ~50% flash / ~100 kB RAM figures as the primary claim and expect your mileage to vary ([aws/amazon-freertos issue #1495](https://github.com/aws/amazon-freertos/issues/1495), [ESP32 forum: reduce NimBLE RAM](https://esp32.com/viewtopic.php?t=33783)). Note the NimBLE **1.x → 2.x API break** before adopting: `Nim`-prefixed classes, callbacks now take `NimBLEConnInfo`, `NIMBLE_PROPERTY::` constants replace `BLECharacteristic::PROPERTY_*`, `subscribe()` replaces `registerForNotify()`, discovery returns `std::vector` (was `std::map`) and is manual, and scan durations are in **milliseconds** (was seconds) ([NimBLE 1.x→2.x migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md)). Every snippet in this guide targets 2.x.

Two portability rules follow. First, keep server code out of backend-specific permission idioms: characteristic access permissions differ between backends (Bluedroid `setAccessPermissions()` vs NimBLE characteristic properties), so a sketch moved from ESP32 to C3/S3 can break silently ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)). Second, remember NimBLE-Arduino is **Arduino-only** — for ESP-IDF projects use esp-nimble-cpp instead ([NimBLE README](https://github.com/h2zero/NimBLE-Arduino)). See the [stack-selection decision table](#stack-selection-decision-table) below.

## Practice 3: build the peripheral (GATT server) with the canonical flow

**What.** The peripheral flow is identical in shape across both libraries: **init → createServer → set server callbacks → createService → createCharacteristic(properties) → [descriptors] → service.start() → advertise the service UUID → re-advertise on disconnect.** In NimBLE 2.x you pass `NIMBLE_PROPERTY::` flags, the stack auto-creates the CCCD, and every callback receives a `NimBLEConnInfo&` ([NimBLE_Server example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Server/NimBLE_Server.ino)).

**Why (e).** Advertising a service UUID lets centrals filter for your device without connecting, and restarting advertising on disconnect is what makes a peripheral reconnectable — a disconnected server that never re-advertises is invisible. NimBLE **auto-creates the 0x2902 CCCD descriptor** from a characteristic's NOTIFY/INDICATE properties, so you must not add it manually as the Bluedroid path does; the bundled example even carries the comment "Descriptor 2902 is not required when using NimBLE as it is automatically added based on the characteristic properties" ([NimBLE migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md), [bundled Server/Notify examples](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)).

**How (e).** Set the property flags at creation, expressing encryption as properties in NimBLE ([NimBLE_Server example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Server/NimBLE_Server.ino)):

```cpp
NimBLEService* pService = pServer->createService("DEAD");
pService->createCharacteristic("BEEF",
    NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::WRITE |
    NIMBLE_PROPERTY::READ_ENC | NIMBLE_PROPERTY::WRITE_ENC);
```

Advertising in 2.x uses `enableScanResponse(true)` (the older `setScanResponse(true)` is the bundled-library spelling):

```cpp
NimBLEAdvertising* pAdvertising = NimBLEDevice::getAdvertising();
pAdvertising->addServiceUUID(pService->getUUID());
pAdvertising->setName("NimBLE-Server");
pAdvertising->enableScanResponse(true);
pAdvertising->start();
```

The **re-advertise-on-disconnect idiom** is classic. The bundled `Notify` example runs it from `loop()` off a pair of flags, and the bundled `Server` example offers a built-in `pServer->advertiseOnDisconnect(true);` convenience ([bundled Server/Notify examples](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)):

```cpp
if (!deviceConnected && oldDeviceConnected) {
    delay(500);                   // give the bluetooth stack the chance to get things ready
    pServer->startAdvertising();  // restart advertising
    oldDeviceConnected = deviceConnected;
}
```

In NimBLE the equivalent is to restart advertising from the `onDisconnect` server callback (`NimBLEDevice::getAdvertising()->start();`). Send notifications by setting the value then calling `pChr->notify();` (templated overloads and `indicate(...)` also exist). **Prefer NOTIFY over INDICATE** unless you need delivery confirmation: notify is unacknowledged and fast, indicate is acknowledged, one-outstanding-at-a-time, and slower (inference from the library-patterns note) ([NimBLECharacteristic.h](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLECharacteristic.h)). A consolidated server sketch appears in the [reference implementations](#reference-implementation-a-nimble-gatt-server) below.

**Bluedroid/bundled equivalents.** Use `BLECharacteristic::PROPERTY_READ | ..._WRITE | ..._NOTIFY | ..._INDICATE`, add the CCCD explicitly with `pCharacteristic->addDescriptor(new BLE2902());`, and set the peripheral-side connection-interval hint plus scan response (`setScanResponse(true)`, `setMinPreferred(0x06)`, `setMaxPreferred(0x12)` — the "helps with iPhone connection issues" idiom) ([bundled Server example](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)). In 3.x, `BLEDevice::init()` returns a bool — check it: `if (!BLEDevice::init("BLE Server Example")) { ... }`.

**Field-validated warning (v).** Set **both** the advertising Local Name and the GATT Device Name (UUID **0x2A00**); operating systems cache and update the displayed name from GATT only after connecting, so a mismatch causes temporary display inconsistencies ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).

## Practice 4: build the central (GATT client) and never connect from the scan callback

**What.** The central flow is **init → getScan → set scan callbacks + active/passive + interval/window → start → filter in the result callback and stop the scan → createClient → connect → getService/getCharacteristic → subscribe/read/write → clean disconnect + reconnect.** Crucially, **do the connect from `loop()`, not inside the scan callback** — set a `doConnect` flag and stash the device, then act on it in `loop()` ([NimBLE_Client example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Client/NimBLE_Client.ino), inference from the library-patterns note).

**Why (e).** The scan result callback runs on the NimBLE host task (see Practice 5), so connecting inside it blocks the stack. Both libraries' own client examples encode the fix with a `doConnect` flag, which is the reason the pattern is canonical ([bundled Client example](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)). Choose **active vs passive scanning** deliberately: active scanning sends scan requests to pull extra data and "uses more power, but gets results faster," draining the remote device too, while passive scanning omits them — so **passive is the default for reading broadcast sensors, active only for devices whose data lives in the scan response or that need two-way setup** ([bundled Scan example](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md), [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)).

**How (e).** NimBLE 2.x scan setup (duration in **milliseconds**), with `setScanCallbacks`:

```cpp
NimBLEScan* pScan = NimBLEDevice::getScan();
pScan->setScanCallbacks(&scanCallbacks, false);
pScan->setActiveScan(true);      // false = passive (default for broadcast sensors)
pScan->setInterval(100);
pScan->setWindow(100);           // window must not exceed interval
pScan->start(scanTimeMs);
```

Filter in `onResult`, stop the scan, and defer the connect via a flag; connect and discover in `loop()`:

```cpp
pClient = NimBLEDevice::createClient();
pClient->connect(advDevice);
NimBLERemoteService* pSvc = pClient->getService("DEAD");
NimBLERemoteCharacteristic* pChr = pSvc->getCharacteristic("BEEF");
pChr->subscribe(true, notifyCB);   // registerForNotify() was removed in 2.x
```

The notify callback signature and value access:

```cpp
void notifyCB(NimBLERemoteCharacteristic* pRemoteCharacteristic,
              uint8_t* pData, size_t length, bool isNotify);
pChr->readValue().c_str();
pChr->writeValue("Tasty");         // returns bool — check it
```

NimBLE 2.x client callbacks carry disconnect **reason codes** and add `onConnectFail`, which let you decide retry-vs-give-up: `onConnect(NimBLEClient*)`, `onDisconnect(NimBLEClient*, int reason)`, `onConnectFail(NimBLEClient*, int reason)`. The full connect signature supports reconnect and async use: `connect(address, deleteAttributes=true, asyncConnect=false, exchangeMTU=true)`, and `setSelfDelete(deleteOnDisconnect, deleteOnConnectFail)` frees one-shot clients you will not reuse; for a peer you reconnect to, reuse the client instead (below) ([NimBLEClient.h](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h)). A consolidated client sketch appears in the [reference implementations](#reference-implementation-b-nimble-gatt-client) below.

**Field-validated efficiency rules (v).** Do **not** delete and recreate client instances on every reconnect — that forces repeated service discovery, costing battery and time; keep instances alive if you will reconnect within ~5 minutes. And use **targeted** `getService(UUID)`/`getCharacteristic(UUID)` rather than bulk `getServices(true)`/`getCharacteristics(true)`, which waste energy and memory ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)). Free the scan buffer with `clearResults()` when you are done with it ([bundled Scan example](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)). Above all, **check return values** — null-pointer and bool checks on every BLE call — because "many user issues can be avoided by checking if a function returned successfully" is the maintainer's single most-emphasised crash-avoidance rule ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).

## Practice 5: keep every BLE callback short — they run on the host task

**What.** Server callbacks (`onConnect`/`onDisconnect`/`onSubscribe`), characteristic callbacks (`onRead`/`onWrite`), scan callbacks (`onResult`), and notify callbacks all execute on the **NimBLE host task**, not in `loop()`. Inside them: set flags, copy small values, optionally `Serial.print()`. Do not block, do not `delay()`, do not connect, do not do TLS or heavy `String` work. Act on the flags in `loop()` or a dedicated task.

**Why (e/v).** This mirrors the WiFi guide's event-handler rule exactly: the callbacks run on a stack-limited host task, so blocking one stalls the entire BLE stack. Every library example encodes the discipline — the `doConnect` flag in both client examples and the `deviceConnected` flag in both server examples exist precisely so no real work happens in a callback ([bundled Client/Server examples, NimBLE examples](https://github.com/h2zero/NimBLE-Arduino/tree/master/examples)). Non-blocking scanners in production (ESPHome's `on_ble_advertise` trigger, OpenMQTTGateway's scan-result callbacks) are callback/trigger-driven and defer heavy parsing out of the scan callback for the same reason ([ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/), inference from the popular-projects note).

**How.** Follow the flag idiom the reference sketches use. In the scan callback, filter and set `doConnect = true`; in a characteristic `onWrite`, copy the payload into a queue and return; run the actual work — connecting, decoding, publishing to MQTT, writing NVS — from `loop()`. Because the callback and `loop()` run in different tasks, every variable they share must be synchronized: a plain or `volatile` variable gives no cross-task ordering guarantee and is a data race in C++. Make independent flags `std::atomic<bool>`; hand related data (a device pointer plus its "connect now" flag, a payload plus its length) across with release/acquire ordering on the flag or through a FreeRTOS queue or mutex-protected copy, as the reference sketches do ([C++ data-race rules](https://eel.is/c++draft/intro.races), [GCC volatile semantics](https://gcc.gnu.org/onlinedocs/gcc/Volatiles.html)). Note one honesty flag carried from the notes: NimBLE-Arduino's README describes the library as threadsafe, but the fetched usage-tips text **did not contain an explicit "don't block in callbacks" quote** — the rule is universal BLE practice and is enforced structurally by every example, but treat the specific phrasing as inference rather than a verbatim library statement (unverified quote; validated pattern) ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).

## Practice 6: negotiate MTU, tune connection parameters, and budget connection slots

**What.** The default ATT MTU is **23 bytes**, leaving roughly **20 usable bytes** per payload (23 − 3 ATT header); negotiate up (commonly to 517) when you move more than 20 bytes at a time. Tune the connection interval, peripheral latency, and supervision timeout for your power/latency balance, and respect that **connection slots are the scarce resource** — the default maximum is 3.

**Why (e).** "Default is 23 otherwise," as the bundled client example notes when it raises the MTU; NimBLE exposes `NimBLEDevice::setMTU(...)`, and NimBLE-Arduino 2.5.0's `nimconfig.h` falls back to a preferred MTU of **255** (`CONFIG_BT_NIMBLE_ATT_PREFERRED_MTU`) when nothing else defines it — but `nimconfig.h` includes the core's `sdkconfig.h` first, and Arduino-ESP32 3.3.12's precompiled `sdkconfig.h` for the NimBLE-based targets (S3, C3, C5, C6, H2) already sets it to **256**. 23 is the ATT MTU before any exchange; 517 is the protocol maximum you can request, not a library default ([bundled Client example, nimconfig.h @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/nimconfig.h)). Connection parameters are Bluetooth SIG ranges: **connection interval is a multiple of 1.25 ms from 7.5 ms to 4.0 s**; **peripheral (slave) latency is 0–499** but cannot exceed `((supervisionTimeout / connInterval) − 1)`; **supervision timeout is 100 ms to 32 s** and must satisfy `supervisionTimeout > (1 + peripheralLatency) × connInterval × 2` or you get spurious disconnects ([Punchthrough: BLE Connection Parameters Guide](https://punchthrough.com/ble-connection-parameters-guide/)). Because **the central owns the final decision**, a peripheral's requested parameters are only hints — iOS in particular may reject them and impose its own ([Silicon Labs: Suitable Connection Parameters for Apple Devices](https://docs.silabs.com/bluetooth/9.1.1/mobile-apps-suitable-connection-parameters/)).

**Why (v).** Slot scarcity is the constraint that shapes multi-device designs. NimBLE's default max connections is **3** (`CONFIG_BT_NIMBLE_MAX_CONNECTIONS`), configurable up to 9; ESPHome's `bluetooth_proxy` defaults to 3 connection slots with a max of 9 but recommends **5 or fewer for stability**, and each slot costs roughly **1 KB of RAM** on the ESP32 ([NimBLE README](https://github.com/h2zero/NimBLE-Arduino), [ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/)). Devices needing a continuous connection (locks) occupy a slot permanently, while sensors that briefly connect and disconnect free slots for others — so the reusable pattern is to keep advertisement-only devices **connectionless** and connect only briefly when GATT read/write is actually required ([ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/), [OpenMQTTGateway BLE docs](https://docs.openmqttgateway.com/use/ble.html)).

**How (e).** Raise the MTU on the client (`pClient->setMTU(517);` in the bundled API) and, on the peripheral, raise `NimBLEDevice::setMTU`; **negotiate before relying on single-write payloads larger than 20 bytes** (inference from the library-patterns note). Set initial parameters with `setConnectionParams(minInterval, maxInterval, latency, timeout, ...)` and change them live with `updateConnParams(uint16_t minInterval, uint16_t maxInterval, uint16_t latency, uint16_t timeout)` ([NimBLEClient.h](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h)). Raise `CONFIG_BT_NIMBLE_MAX_CONNECTIONS` only as far as you need, and use connHandle-parameterized `notify()`/`indicate()` for multi-connection servers; the bundled `Client_multiconnect`/`Server_multiconnect` and role toggles (`CONFIG_BT_NIMBLE_ROLE_CENTRAL/OBSERVER/PERIPHERAL/BROADCASTER`, set to 0 to drop an unused role) support these patterns. In NimBLE-Arduino 2.5.0 these are `CONFIG_BT_NIMBLE_*` names, not `MYNEWT_VAL_*` (those are internal); set them by editing the library's `src/nimconfig.h` as its README directs — a `#define` in your sketch does not reach the library's separately compiled sources ([nimconfig.h @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/nimconfig.h), [README @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/README.md)). For iOS compatibility, Apple's current rules (Apple staff answer, April 2026, citing Accessory Design Guidelines §55.6) are: interval min ≥ 15 ms, a multiple of 15 ms, and ≤ 2 s; interval max ≥ interval min + 15 ms (unless both are 15 ms); **peripheral latency ≤ 30**; **`IntervalMax × (Latency + 1) ≤ 6 s`**; **supervision timeout 6–18 s**; and **`SupervisionTimeout > IntervalMax × (Latency + 1) × 3`** ([Apple Developer Forums thread 822187](https://developer.apple.com/forums/thread/822187)). The older rules in Apple's archived QA1931 (updated 2017-09-26 for Accessory Design Guidelines R8) were stricter — product ≤ 2 s and timeout 2–6 s — but used the same ×3 multiplier ([QA1931](https://developer.apple.com/library/archive/qa/qa1931/_index.html)). Apple's ×3 is an Apple acceptance rule layered on top of the Bluetooth core-spec constraint `SupervisionTimeout > (1 + Latency) × ConnInterval × 2`; satisfying only the ×2 spec inequality is not enough for iOS. The current Accessory Design Guidelines PDF itself was not retrieved in this pass, so the April 2026 figures rest on the Apple staff answer. See the [connection-parameter reference table](#connection-parameter-reference-sig-ranges) below.

**Advertising size (e).** Legacy advertising PDUs cap the payload at **31 bytes** — put the service UUID and a short name in the advertisement, overflow the full name, extra UUIDs, or manufacturer data into the scan response, and switch to BLE 5 extended advertising (Practice 10) for anything larger. The 31-byte legacy cap is a BLE spec fact and was **not quoted verbatim from a fetched project source** in this corpus; the extended-advertising numbers are sourced in Practice 10 (partially unverified from project sources; sourced to spec/ESP-IDF).

## Practice 7: secure the link with LE Secure Connections, bonding, and privacy

**What.** For anything beyond a public beacon, use **LE Secure Connections (LESC, ECDH-based)** with **bonding**, and enable **MITM protection** through an authenticated pairing method (Passkey Entry or Numeric Comparison) whenever the device has any input/output UI. Encrypt or authenticate sensitive characteristics via per-characteristic permissions, persist bonds in NVS, and add privacy (RPA/IRK) to resist tracking.

**Why (e/v).** BLE offers two pairing modes — **LE Legacy** (4.0+) and **LE Secure Connections** (4.2+, ECDH, FIPS-compliant) — and four methods: Just Works, Passkey Entry, Out Of Band, and Numeric Comparison (the last available only under LESC) ([Rtone/Medium: A closer look at BLE pairing](https://medium.com/rtone-iot-security/a-closer-look-at-ble-pairing-33f3ccd0a3d7), [Argenox BLE Security Guide](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)). **Just Works gives encryption but no authentication** and is highly vulnerable to MITM — in LE Legacy its Temporary Key is all zeroes, i.e. 0 bits of entropy. Passkey Entry (a 6-digit passkey entered on the other device, never transmitted over the air) and Numeric Comparison (both devices display a 6-digit value the user confirms) add MITM protection ([Rtone/Medium](https://medium.com/rtone-iot-security/a-closer-look-at-ble-pairing-33f3ccd0a3d7)). The pairing method is **selected automatically from the two peers' IO capabilities**, so a UI-bearing device must advertise its IO capability accurately ([Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)). The **Long Term Key (LTK)** is the key that matters most — if leaked, past and future connections can be decrypted — and is stored during bonding for reconnection; **Resolvable Private Addresses (RPAs)**, generated from the **Identity Resolving Key (IRK)**, let bonded devices recognise each other while staying opaque to outside trackers ([Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)).

**How (e) — NimBLE.** Configure security statically on `NimBLEDevice`, then handle pairing interaction in callbacks:

```cpp
NimBLEDevice::setSecurityAuth(true, true, true);  // bonding, MITM, Secure Connections
NimBLEDevice::setSecurityIOCap(BLE_HS_IO_DISPLAY_ONLY);
NimBLEDevice::setSecurityPasskey(123456);
```

IO-capability constants are `BLE_HS_IO_DISPLAY_ONLY`, `BLE_HS_IO_DISPLAY_YESNO`, `BLE_HS_IO_KEYBOARD_ONLY`, `BLE_HS_IO_NO_INPUT_OUTPUT`, `BLE_HS_IO_KEYBOARD_DISPLAY` ([NimBLE-Arduino issue #588](https://github.com/h2zero/NimBLE-Arduino/issues/588), [migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md)). The pairing callbacks differ by role in NimBLE-Arduino 2.5.0 — note the capital-K `onConfirmPassKey` on the server versus `onConfirmPasskey` on the client, and the server's argument-less `onPassKeyDisplay()` — so declare them with `override` and let the compiler catch a mismatch (without `override`, a misspelt name silently leaves the base handler active) ([NimBLEServer.h @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/NimBLEServer.h), [NimBLEClient.h @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/NimBLEClient.h)):

```cpp
// in a NimBLEServerCallbacks subclass (peripheral)
uint32_t onPassKeyDisplay() override;                                     // return the passkey to show
void     onPassKeyEntry(NimBLEConnInfo& connInfo) override;
void     onConfirmPassKey(NimBLEConnInfo& connInfo, uint32_t pin) override; // numeric comparison
void     onAuthenticationComplete(NimBLEConnInfo& connInfo) override;

// in a NimBLEClientCallbacks subclass (central)
uint32_t onPassKeyDisplay(NimBLEConnInfo& connInfo) override;
void     onPassKeyEntry(NimBLEConnInfo& connInfo) override;
void     onConfirmPasskey(NimBLEConnInfo& connInfo, uint32_t pin) override; // numeric comparison
void     onAuthenticationComplete(NimBLEConnInfo& connInfo) override;
```

Attach encryption/authentication **per characteristic** as properties — `NIMBLE_PROPERTY::READ_ENC`, `WRITE_ENC`, `READ_AUTHEN`, `WRITE_AUTHEN`, `READ_AUTHOR`, `WRITE_AUTHOR` — remembering that a Just-Works pairing **cannot satisfy an authenticated (MITM) permission** ([NimBLE_Server example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Server/NimBLE_Server.ino), inference from the security note). Persist bonds so devices reconnect after a power cycle without re-bonding: bonds survive in NVS only when `CONFIG_BT_NIMBLE_NVS_PERSIST=y` ([NimBLE-Arduino issue #720](https://github.com/h2zero/NimBLE-Arduino/issues/720)).

**How (e) — Bluedroid equivalents.** Use the `BLESecurity` object: `setCapability(ESP_IO_CAP_KBDISP)` (from `ESP_IO_CAP_NONE/OUT/IN/IO/KBDISP`), `setAuthenticationMode(ESP_LE_AUTH_REQ_SC_MITM_BOND)` (or the readable `setAuthenticationMode(bool bonding, bool mitm, bool sc)`), `setPassKey(true, 123456)`. Auth-request flags are `ESP_LE_AUTH_NO_BOND`, `ESP_LE_AUTH_BOND`, `ESP_LE_AUTH_REQ_MITM`, `ESP_LE_AUTH_REQ_SC_ONLY`, and the combined `ESP_LE_AUTH_REQ_SC_MITM_BOND`; at the ESP-IDF level these are set via `esp_ble_gap_set_security_param()`, with `esp_ble_passkey_reply()` and `esp_ble_confirm_reply()` handling passkey and numeric-comparison replies ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md), [ESP-IDF GAP BLE API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)). For privacy, ESP-IDF exposes `esp_ble_gap_config_local_privacy()`, `esp_ble_gap_get_local_irk()`, `esp_ble_gap_add_device_to_resolving_list()`, and `esp_ble_gap_set_resolvable_private_address_timeout()` ([ESP-IDF GAP BLE API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)). The Bluedroid `BLESecurity`/`ESP_IO_CAP_*`/`ESP_LE_AUTH_*` model **does not carry over to NimBLE** — a migration writes `NimBLEDevice::setSecurity*` plus `NIMBLE_PROPERTY::*_ENC/_AUTHEN` instead (inference from the security note).

**Field-validated warning (v).** NVS bond storage must be sized or **bonds are silently lost**: an insufficient `CONFIG_BT_NIMBLE_MAX_CCCDS` overwrites older CCCD values, so set it to roughly `(max bonds × max subscribable characteristics)`; each CCCD costs ~40 bytes in NVS, and nimconfig defaults are `CONFIG_BT_NIMBLE_MAX_BONDS 3` and `CONFIG_BT_NIMBLE_MAX_CCCDS 8` ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md), [nimconfig.h @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/nimconfig.h)). Terminology to keep straight: **pairing** establishes encryption keys; **bonding** stores them for reconnection; OOB pairing is "Not supported by this library" ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)).

**Gaps to carry through.** Exact numeric bitmask values for `ESP_LE_AUTH_*` were not individually verified beyond names, and the default RPA rotation period (commonly cited as 15 minutes / 900 s) was **not confirmed from a primary SIG/Espressif page** — `esp_ble_gap_set_resolvable_private_address_timeout()` configures it, but the default is **unverified**. The OTA-over-BLE posture (require LESC+MITM+bonding for the link *and* sign the firmware image) is **inference** from general practice, not a cited Espressif checklist. This section is educational/defensive only; it contains no attack how-to.

## Practice 8: design battery devices around advertise-only broadcasting and deep sleep

**What.** For battery-powered sensors, prefer a **connectionless, advertise-only design**: never accept connections, emit periodic advertisements, deep-sleep between them, and have receivers use **passive** scanning. The open standard for this is **BTHome v2**, adopted by Home Assistant.

**Why (e/v).** Average current is dominated by radio duty cycle, so the biggest levers are the advertising interval and deep sleep. The advertising-interval range is **20 ms to 10.24 s**; increasing it from 100 ms to 1000 ms cuts TX spikes about 90% and drops average current from ~4 mA to ~1.1 mA on an ESP32-S3 ([Hubble: ESP32 BLE Power Consumption](https://hubble.com/community/guides/esp32-power-consumption-in-ble-mode-what-to-expect-from-advertising-scanning-and-connected-states/), [Hubble: Advertising Interval vs Battery Life](https://hubble.com/community/guides/ble-advertising-interval-vs-battery-life-how-to-model-the-tradeoff-before-you-build/)). Deep sleep is the dominant lever: deep sleep draws ~10 µA versus ~100 mA active advertising (a ~10,000× reduction), and a **5 s advertise + 5 min sleep** duty cycle can average ~1.65 mA — roughly **25 days on a 1000 mAh cell** ([Hubble: Deep Sleep with BLE Advertising](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)). **Treat that figure as a worst case (independent-review correction):** it assumes the 5 s advertising window draws a near-continuous ~100 mA, which is the *peak* TX current, not the average. Advertising packets are themselves duty-cycled (a few ms of TX per advertising interval), but that does not by itself put the rest of the chip into low power: the average *while advertising* is set by CPU activity, the modem-sleep/light-sleep configuration, the sleep clock source, regulator/board losses, and wake/init work. Espressif's own BLE table for the ESP32-S3 spans **17.9 mA** (modem sleep), **3.3 mA** (light sleep, main XTAL), and **230 µA** (light sleep, 32 kHz XTAL), with test conditions unstated ([Espressif BLE power data](https://docs.espressif.com/projects/esp-techpedia/en/latest/esp-friends/advanced-development/ble-application-note/performance.html), [ESP32-S3 BLE low-power mode](https://docs.espressif.com/projects/esp-idf/en/latest/esp32s3/api-guides/low-power-mode/low-power-mode-ble.html)). So the battery estimate is conditional arithmetic, not an established outcome: *if* the 5 s advertising window averages 1.1–4 mA (the Hubble figures above, which imply light sleep between events) and deep sleep draws 10 µA, the 5 s / 5 min cycle averages (5 × I + 300 × 0.01 mA) / 305 s ≈ 28–75 µA, i.e. roughly 1.5–4 years on 1000 mAh before self-discharge and wake/boot cost; at a modem-sleep 17.9 mA it is ≈ 300 µA, about 4–5 months. The lesson stands — deep sleep dominates — but measure the complete wake–advertise–sleep cycle on your board, and state the power configuration alongside the number. Passive scanning on the receiver is what keeps the sensor low-power: active scan requests force the sensor to answer, costing it extra energy ([ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)). BTHome v2 encodes this whole pattern: it uses the 16-bit service **UUID 0xFCD2** (use `0xFCD2` in code; over the air the two bytes are transmitted little-endian as `D2 FC` — do not pass the byte-swapped value to your UUID constructor), broadcasts sensor data with no connection required, and each measurement is a 1-byte object ID plus little-endian data with object IDs in **ascending order** ([BTHome format](https://bthome.io/format/)).

**How.** Build an advertise-only broadcaster (no GATT server), choose the longest advertising interval your discovery latency tolerates, and deep-sleep between adverts. The beacon pattern is: wake on timer, advertise ~2–10 s, deep-sleep 30 s to several minutes; the ESP32 reboots and re-runs `setup()` on each wake ([Hubble: Deep Sleep with BLE Advertising](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)). Enable a timer wake with `esp_sleep_enable_timer_wakeup()` — its argument is in **microseconds**, a common pitfall ([Hubble: Deep Sleep with BLE Advertising](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)). Set the **TX power** to the minimum that reaches your receiver: NimBLE uses `NimBLEDevice::setPower()`; Bluedroid uses `esp_ble_tx_power_set()` with levels from `ESP_PWR_LVL_N12` (−12 dBm) to `ESP_PWR_LVL_P9` (+9 dBm) in 3 dBm steps, defaulting to `ESP_PWR_LVL_P3` (+3 dBm) when unset — note some reports that NimBLE TX-power changes did not take effect on certain IDF versions, so verify on your target ([ESP-IDF Controller/VHCI API](https://docs.espressif.com/projects/esp-idf/en/v5.4/esp32/api-reference/bluetooth/controller_vhci.html), [ESP-IDF issue #11001](https://github.com/espressif/esp-idf/issues/11001)). BTHome supports optional AES-CCM encryption (16-byte key, device-info byte bit 0 = encrypted), and its "trigger based" flag (bit 2) tells receivers whether advertisements arrive at a regular interval so they don't treat an irregular event-driven sensor's silence as offline ([BTHome format](https://bthome.io/format/)). A popular real-world example is the Xiaomi LYWSD03MMC reflashed with ATC/PVVX or BTHome v2 firmware ([Theengs Decoder device pages](https://decoder.theengs.io/devices/LYWSD03MMC.html)).

**Gap to carry through.** No project source in this corpus gives a specific advertising-interval-vs-measured-battery-life reference design (ms interval vs µA at a fixed payload); the Hubble figures above are the closest, and per-variant max TX power (the C6/H2 may differ and expose separate power-level enums) was **not verified per variant**.

## Practice 9: treat WiFi + BLE as a single-radio time-sharing problem

**What.** All ESP32 radios share **one 2.4 GHz RF front-end**, so WiFi, BT/BLE, and 802.15.4 are time-division multiplexed and only one can transmit or receive at a time. Software coexistence must be explicitly enabled, and you must budget for reduced BLE duty cycle, extra RAM, and — on single-core parts — real contention.

**Why (e/v).** Only one protocol uses the radio at a time, arbitrated by "time-division multiplexing," and software coexistence requires `CONFIG_ESP_COEX_SW_COEXIST_ENABLE`. Espressif's WiFi+BLE matrix (ESP-IDF 5.5, identical rows for ESP32 and ESP32-S3) is **not** uniformly stable: STA scan/connecting/connected and SoftAP *beacon transmission* are `Y` (supported, stable) against BLE scan, advertising, and connected, but **SoftAP connecting and SoftAP connected are `C1` — "supported but the performance is unstable"** — as is sniffer RX; all at an inherent throughput/latency cost ([ESP-IDF 5.5 coexistence guide, ESP32-S3](https://docs.espressif.com/projects/esp-idf/en/v5.5/esp32s3/api-guides/coexist.html), [ESP32](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)). Check the table for your chip and IDF version, and test the actual traffic mix, before shipping a SoftAP-with-clients + BLE design. **ESPHome is the flagship simultaneous WiFi+BLE project** and documents the practical mitigations: software coexistence (default on) briefly prioritises Bluetooth during connection setup; with WiFi configured, the BLE **scan window defaults to equal the interval** (versus 30 ms without WiFi); the BLE stack uses significant RAM, so "Crashes are likely to occur if you include too many additional components"; and the **single-core ESP32-C3 needs workarounds because WiFi and BLE compete for the same core** ([ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)).

**How.** Espressif's optimisation guidance: on dual-core parts run the WiFi stack and BT controller/host on **separate cores**, enable full-scan support to avoid BLE scan interruption, and keep connectionless power-save parameters at defaults unless well tested ([ESP-IDF coexistence guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)). The single-core RISC-V parts (C2/C3/C6/H2/C61) cannot use the separate-cores mitigation, so coexistence pressure is highest there — **prefer dual-core ESP32/S3 for concurrent WiFi+BLE** (inference). In practice: prefer passive scanning, expect a reduced BLE duty cycle under WiFi load, budget RAM tightly, and consider taking WiFi off the shared radio entirely via Ethernet where a proxy supports it ([ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/), [ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)). Remember the memory dimension: BLE-plus-WiFi sketches routinely exceed the default ~1.2 MB app partition, so choose "Minimal SPIFFS" (~1.9 MB app, keeps OTA) or "Huge APP" (3 MB, no OTA) or a custom `partitions.csv`; the Bluedroid ESP32 build is the tightest fit ([Robot Zero One: Arduino IDE partitions](https://robotzero.one/arduino-ide-partitions/), [arduino-esp32 issue #339](https://github.com/espressif/arduino-esp32/issues/339)).

**Gaps to carry through — this is the biggest research gap in the corpus.** No primary source found in this pass gives **quantified** WiFi+BLE coexistence numbers (percent WiFi throughput lost under active BLE, or the mA cost of running both) — Espressif presents scenario stability tables, not benchmark percentages ([ESP-IDF coexistence guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)). Arduino-ESP32 3.3.12 does not expose the option at sketch level, but its precompiled `sdkconfig.h` files already set `CONFIG_ESP_COEX_SW_COEXIST_ENABLE 1` for every WiFi+BT target variant inspected (ESP32, S3, C3, C5, C6, H2; checked locally 2026-10-15) — a custom-built or Arduino-as-component configuration must be checked separately. The coexistence power impact is likewise **unverified** for lack of a primary source with mA figures.

## Practice 10: reach for BLE 5 PHYs and extended advertising only on capable silicon

**What.** On BLE-5 SoCs (S3, C3, C6, H2, and the other newer parts), use **2M PHY** for throughput, **Coded PHY** for long range, and **extended advertising** for payloads beyond 31 bytes. These need a BLE-5-capable chip and ESP-IDF 5.x; the original ESP32 supports none of them — its "5.0" certification label does not mean it implements these controller features.

**Why (e/h).** ESP32-C3, S3, C6, and H2 support 2M PHY, Coded PHY, and extended advertising ([Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)); the original ESP32 "does not support ... 2M PHY, LE Long Range, and ADV Extensions" ([ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)), and NimBLE-Arduino 2.5.0 stops the build with `#error Extended advertising is not supported on ESP32.` if you enable extended or periodic advertising for that target ([nimconfig.h @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/nimconfig.h)). The PHY tradeoffs are concrete: **2M ≈ 2 Mbps (~0.8× range), 1M = baseline, Coded S=2 = 500 kbps (~1.5× range), Coded S=8 = 125 kbps (~4× range)** — a 200-byte payload takes ~1 ms over the air on 2M versus ~13 ms on Coded S=8 (1600 payload bits at 125 kbps ≈ 12.8 ms, before preamble/header overhead; an independent-review correction to a source figure that read ~8 ms) ([Hubble](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)). And extended advertising smashes the legacy limit: **legacy is capped at 31 bytes; extended supports up to 254 bytes in a single PDU and up to 1650 bytes via chained PDUs** ([Hubble](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)).

**How (e).** Enable extended advertising by uncommenting `#define CONFIG_BT_NIMBLE_EXT_ADV 1` (and, if needed, `CONFIG_BT_NIMBLE_MAX_EXT_ADV_DATA_LEN`, default 1650, range 31–1650) in the library's `src/nimconfig.h` — the same name as ESP-IDF's `CONFIG_BT_NIMBLE_EXT_ADV=y`; the C++ extended-advertising classes are compiled in only when this `CONFIG_` setting is on, so the internal `MYNEWT_VAL_*` defines are not an equivalent switch ([nimconfig.h @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/nimconfig.h)). In NimBLE-Arduino the extended-advertising path is wrapped by the `NimBLEExtAdvertisement` / `NimBLEExtAdvertising` classes (over the NimBLE C functions `ble_gap_ext_adv_configure()`, `ble_gap_ext_adv_set_data()`, `ble_gap_ext_adv_start()`); Bluedroid uses `esp_ble_gap_ext_adv_set_params()`, `esp_ble_gap_config_ext_adv_data_raw()`, `esp_ble_gap_ext_adv_start()`, and related calls ([Hubble](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/), [ESP-IDF GAP BLE API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)). Both libraries ship BLE 5 examples: NimBLE's `Bluetooth_5`, and the bundled `BLE5_extended_scan`, `BLE5_multi_advertising`, `BLE5_periodic_advertising` ([NimBLE examples](https://github.com/h2zero/NimBLE-Arduino/tree/master/examples), [bundled examples](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)).

**When to use which.** Choose extended advertising when the payload exceeds 31 bytes, when using Coded PHY for range or 2M for throughput, or when running multiple advertising sets or periodic advertising; keep **legacy advertising for maximum interoperability** with older phones and scanners that don't implement BLE 5 scanning extensions (inference from the BLE 5 note). Periodic advertising plus multiple advertising sets let one device broadcast several payloads on different intervals/PHYs at once — useful for a combined connectable-plus-long-range-broadcast role.

**Gaps to carry through.** Per-variant confirmation that H2/C6 support the identical 2M/Coded/extended feature set was **inferred** from the Hubble guide and the ESP-IDF C6 GAP page, not each SoC datasheet — mark as needing datasheet verification. The exact maximum number of simultaneous advertising sets and periodic-advertising limits per controller is Kconfig-dependent and **was not verified**.

### BLE 5 PHY tradeoffs

| PHY | Data rate | Relative range | Use when |
|---|---|---|---|
| 1M | 1 Mbps | baseline | Default, maximum interoperability |
| 2M | ~2 Mbps | ~0.8× | Throughput on BLE-5 parts |
| Coded S=2 | 500 kbps | ~1.5× | Moderate range extension |
| Coded S=8 | 125 kbps | ~4× | Maximum long range |

_Source: [Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/). Example: a 200-byte payload ≈ 1 ms on 2M vs ≈ 13 ms on Coded S=8 (payload air time; the source's ~8 ms is physically low for 1600 bits at 125 kbps)._

## Practice 11: Bluetooth Classic (A2DP, SPP) needs the original ESP32 and Bluedroid

**What.** Bluetooth Classic (BR/EDR) — A2DP audio, SPP serial (RFCOMM), HFP — runs **only on the original ESP32** among the chips Arduino-ESP32 3.3.12 targets, and **requires the Bluedroid stack**; NimBLE cannot provide Classic profiles at all. If you need Classic on a BLE-only variant, bridge an external Classic module (HC-05/HC-06) over UART instead.

**Why (e/v).** The original ESP32 has the BR/EDR hardware; the S3, C3, C6, H2 and the other newer parts Arduino-ESP32 3.3.12 targets are BLE-only, so `BluetoothSerial` (SPP over RFCOMM) fails there (and the S2 has no Bluetooth radio at all, while the P4 has no wireless radio at all — see the [variant matrix](#esp32-family-bluetooth-capability-matrix)) — on an S3 you get "Serial Bluetooth not available or not enabled. It is only available for the ESP32 chip," and a `SerialToSerialBT` sketch fails to compile ([Arduino-ESP32 issue #7937](https://github.com/espressif/arduino-esp32/issues/7937), [PlatformIO Community: ESP32S3 cannot use Bluetooth Serial](https://community.platformio.org/t/esp32s3-cannot-use-bluetooth-serial-under-arduino-framework/43563)). The Arduino `BluetoothSerial` library implements Classic SPP and is documented as ESP32-only ([Arduino-ESP32 Bluetooth docs](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/bluetooth.html)). For audio, pschatzmann's **ESP32-A2DP** implements `BluetoothA2DPSink` (receive audio → I2S/DAC) and `BluetoothA2DPSource` (send audio to a speaker), wrapping the ESP-IDF Bluedroid A2DP examples in a C++ API; HFP/HSP and standalone AVRCP are not supported ([pschatzmann/ESP32-A2DP](https://github.com/pschatzmann/ESP32-A2DP), [ESP-IDF A2DP API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_a2dp.html)).

**How (e).** On the classic ESP32, a BLE-only sketch that never needs Classic can reclaim the unused BR/EDR RAM with `esp_bt_controller_mem_release(ESP_BT_MODE_CLASSIC_BT)` — "it is safe to call ... at initialization time to free unused BT Classic memory," freeing roughly one-third of the shared 64 KiB controller window ([ESP-IDF Controller & HCI](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html)). The rules are strict and **irreversible**: release is permanent ("you cannot use the bluetooth mode which you have released"), it must be called while the controller is in `ESP_BT_CONTROLLER_STATUS_IDLE` (at init, before enable), and you must not call it if the firmware might later switch modes ([ESP-IDF Controller & HCI](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html)). The related `esp_bt_mem_release(ESP_BT_MODE_BTDM)` frees *all* BT controller+host memory when Bluetooth won't be used at all. **Arduino caveat (independent-review, verified in core source):** on the classic ESP32 the Arduino `btStart()` path initializes the controller in dual-mode `ESP_BT_MODE_BTDM` (`cores/esp32/esp32-hal-bt.c` defines `BT_MODE` as `ESP_BT_MODE_BTDM` when Classic is supported), so releasing `ESP_BT_MODE_CLASSIC_BT` and then letting the bundled `BLE` library start the controller in BTDM hits an invalid state and can abort at boot. Reclaiming Classic RAM this way is reliable only when the controller is actually brought up BLE-only (Arduino-as-IDF-component with `ESP_BT_MODE_BLE`, or plain ESP-IDF) — verify on your target before shipping it. **Gap to carry through:** the arduino-esp32 built-in `BLE` library does **not** itself call `mem_release` (a grep of `libraries/BLE/src` found none), so reclaiming Classic RAM in Arduino requires you to call it manually — a real Arduino-vs-IDF gap ([arduino-esp32 issue #6451](https://github.com/espressif/arduino-esp32/issues/6451)).

**Gaps to carry through.** A primary ESP-IDF HFP API page was **not retrieved** in this pass — confirm `esp_hf_client`/`esp_hf_ag` details against the ESP-IDF docs if HFP matters. The ESP32-S31 (2026) has Classic BR/EDR in hardware, but whether a future Arduino-ESP32 release exposes `BluetoothSerial`/A2DP on it is **unverified** (no S31 target in 3.3.12, checked 2026-10-15); re-check Classic status against Espressif's product selector and the Arduino release notes as the lineup evolves.

## Reference implementation A: NimBLE GATT server

The sketch below composes the verbatim snippets from the NimBLE-Arduino 2.x `NimBLE_Server` example into a minimal connectable peripheral with one readable/writable/notifying characteristic, the callback-flag discipline of Practice 5, and re-advertise-on-disconnect. The service and characteristic UUIDs (`"DEAD"`/`"BEEF"`) are the example's own placeholders — replace them with your assigned UUIDs. Verified against NimBLE-Arduino 2.x / esp-nimble-cpp 2.5.0 ([NimBLE_Server example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Server/NimBLE_Server.ino)).

```cpp
#include <NimBLEDevice.h>
#include <atomic>

static NimBLEServer*         pServer          = nullptr;
static NimBLECharacteristic* pChr             = nullptr;
static std::atomic<bool>     deviceConnected{false};     // set in callbacks (host task), read in loop()
static bool                  oldDeviceConnected = false; // loop() only

class ServerCallbacks : public NimBLEServerCallbacks {
    void onConnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo) override {
        deviceConnected = true;                            // flag only — no work here
    }
    void onDisconnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo, int reason) override {
        deviceConnected = false;
        NimBLEDevice::getAdvertising()->start();           // re-advertise on disconnect
    }
};

class ChrCallbacks : public NimBLECharacteristicCallbacks {
    void onWrite(NimBLECharacteristic* pCharacteristic, NimBLEConnInfo& connInfo) override {
        // copy pCharacteristic->getValue() into a queue; do the real work in loop()
    }
    void onSubscribe(NimBLECharacteristic* pCharacteristic, NimBLEConnInfo& connInfo,
                     uint16_t subValue) override {
        // subValue != 0 means the central subscribed to notify/indicate
    }
};

void setup() {
    Serial.begin(115200);
    if (!NimBLEDevice::init("NimBLE-Server")) {             // also sets the GATT device name (0x2A00)
        Serial.println("BLE init failed");                  // returns bool in 2.x; check it
        return;
    }

    pServer = NimBLEDevice::createServer();
    pServer->setCallbacks(new ServerCallbacks());

    NimBLEService* pService = pServer->createService("DEAD");
    pChr = pService->createCharacteristic("BEEF",
        NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::NOTIFY);
    // CCCD (0x2902) is auto-created from the NOTIFY property — do NOT add BLE2902 in NimBLE.
    pChr->setCallbacks(new ChrCallbacks());
    pService->start();

    NimBLEAdvertising* pAdvertising = NimBLEDevice::getAdvertising();
    pAdvertising->addServiceUUID(pService->getUUID());
    pAdvertising->setName("NimBLE-Server");                 // match the advertised & GATT names
    pAdvertising->enableScanResponse(true);
    pAdvertising->start();
}

void loop() {
    if (deviceConnected) {
        pChr->setValue("hello");
        pChr->notify();                                     // prefer notify over indicate
        delay(1000);                                        // demo pacing only
    }
    // (Optional) also restart advertising here off the oldDeviceConnected flag if you
    // do not restart it in onDisconnect — see the bundled Notify idiom in Practice 3.
    oldDeviceConnected = deviceConnected;
}
```

## Reference implementation B: NimBLE GATT client

This central scans, filters in the scan callback, and uses the **`doConnect` flag idiom** so the connect happens in `loop()`, never in the callback (Practices 4 and 5). It then discovers a service/characteristic and subscribes to notifications. Verified against NimBLE-Arduino 2.x ([NimBLE_Client example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Client/NimBLE_Client.ino), [NimBLEClient.h](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h)).

```cpp
#include <NimBLEDevice.h>
#include <atomic>

// advDevice is written by the scan callback (host task) before the release store to
// doConnect, and read by loop() only after the acquire exchange that consumes it.
static const NimBLEAdvertisedDevice* advDevice = nullptr;
static std::atomic<bool> doConnect{false};

void notifyCB(NimBLERemoteCharacteristic* pRemoteCharacteristic,
              uint8_t* pData, size_t length, bool isNotify) {
    // keep short: copy pData/length into a queue, handle in loop()
}

class ScanCallbacks : public NimBLEScanCallbacks {
    void onResult(const NimBLEAdvertisedDevice* advertisedDevice) override {
        if (advertisedDevice->isAdvertisingService(NimBLEUUID("DEAD"))) {
            NimBLEDevice::getScan()->stop();
            advDevice = advertisedDevice;                   // stash it (scan is stopped)
            doConnect.store(true, std::memory_order_release);  // publish; connect in loop()
        }
    }
    void onScanEnd(const NimBLEScanResults& results, int reason) override {}
};

class ClientCallbacks : public NimBLEClientCallbacks {
    void onDisconnect(NimBLEClient* pClient, int reason) override {
        NimBLEDevice::getScan()->start(0);                  // look for the peer again
    }
    void onConnectFail(NimBLEClient* pClient, int reason) override { /* decide retry */ }
};
static ClientCallbacks clientCallbacks;                     // one static instance shared by every client

void setup() {
    Serial.begin(115200);
    if (!NimBLEDevice::init("")) {                          // returns bool in 2.x; check it
        Serial.println("BLE init failed");
        return;
    }
    NimBLEScan* pScan = NimBLEDevice::getScan();
    pScan->setScanCallbacks(new ScanCallbacks(), false);
    pScan->setActiveScan(true);                             // passive for broadcast-only sensors
    pScan->setInterval(100);
    pScan->setWindow(100);                                  // window <= interval
    pScan->start(0);                                        // 0 = scan until stopped (ms in 2.x)
}

void loop() {
    if (!doConnect.exchange(false, std::memory_order_acquire)) return;  // sees advDevice

    // Reuse clients across reconnects (Practice 4): first one that already knows this
    // peer, then any idle one; create only when neither exists.
    NimBLEClient* pClient = NimBLEDevice::getClientByPeerAddress(advDevice->getAddress());
    bool knownPeer = pClient != nullptr;
    if (!pClient) pClient = NimBLEDevice::getDisconnectedClient();
    if (!pClient) {
        pClient = NimBLEDevice::createClient();
        if (!pClient) return;                               // max connections reached
        pClient->setClientCallbacks(&clientCallbacks, false);
    }
    // Always check the return value. For a known peer, false keeps its discovered services.
    if (!pClient->connect(advDevice, !knownPeer)) {
        NimBLEDevice::getScan()->start(0);                  // nothing connected: resume scanning
        return;
    }

    NimBLERemoteService* pSvc = pClient->getService("DEAD");   // targeted, not bulk discovery
    NimBLERemoteCharacteristic* pChr = pSvc ? pSvc->getCharacteristic("BEEF") : nullptr;
    if (!pChr) { pClient->disconnect(); return; }          // don't sit connected; onDisconnect rescans

    if (pChr->canNotify()) pChr->subscribe(true, notifyCB);   // registerForNotify() gone in 2.x
    if (pChr->canRead())   Serial.println(pChr->readValue().c_str());
    if (pChr->canWrite())  pChr->writeValue("Tasty");         // returns bool
}
```

## Stack-selection decision table

| Your requirement | Stack | Library / API | Why |
|---|---|---|---|
| BLE-only, any newer SoC (S3/C3/C6/H2/…) | **NimBLE** | NimBLE-Arduino 2.x (or bundled lib's NimBLE path) | Smaller, actively maintained, the 4.0 default ([e](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)) |
| BLE-only, classic ESP32, want the RAM back | **NimBLE** | NimBLE-Arduino or Arduino-as-IDF-component | Bundled lib defaults to Bluedroid on ESP32 ([e](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)) |
| Bluetooth Classic (A2DP/SPP/HFP) | **Bluedroid** | ESP32-A2DP / BluetoothSerial | NimBLE has no Classic; original ESP32 only in Arduino-ESP32 3.3.12 ([e/v](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)) |
| ESPHome BLE proxy/tracker | **Bluedroid** | ESPHome `esp32_ble*` components | Cannot coexist with standalone NimBLE ([v](https://lastminuteengineers.com/esp32-nimble-arduino-tutorial/)) |
| Many concurrent connections (>3) | **NimBLE** | NimBLE-Arduino | Up to 9 vs Bluedroid ~3–7 ([v](https://lastminuteengineers.com/esp32-nimble-arduino-tutorial/)) |
| ESP-IDF (not Arduino) | either | esp-nimble-cpp (not NimBLE-Arduino) | NimBLE-Arduino is Arduino-only ([e](https://github.com/h2zero/NimBLE-Arduino)) |

## Connection-parameter reference (SIG ranges)

| Parameter | Range | Rule | Source |
|---|---|---|---|
| ATT MTU | 23 before exchange → up to 517 | ~20 usable bytes at 23 (MTU − 3); NimBLE preferred MTU 255 (256 via Arduino 3.3.12 sdkconfig on NimBLE targets) | [e](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/nimconfig.h) |
| Connection interval | 7.5 ms – 4.0 s (×1.25 ms) | central decides final value | [e](https://punchthrough.com/ble-connection-parameters-guide/) |
| Peripheral latency | 0 – 499 | ≤ ((supTimeout / connInterval) − 1) | [e](https://punchthrough.com/ble-connection-parameters-guide/) |
| Supervision timeout | 100 ms – 32 s | > (1 + latency) × connInterval × 2 | [e](https://punchthrough.com/ble-connection-parameters-guide/) |
| Advertising interval | 20 ms – 10.24 s | longer = lower current, slower discovery | [e](https://hubble.com/community/guides/esp32-power-consumption-in-ble-mode-what-to-expect-from-advertising-scanning-and-connected-states/) |
| Legacy adv. payload | 31 bytes | overflow to scan response or ext. adv. | spec (unverified from project source) |
| Extended adv. payload | 254 bytes (1 PDU) / 1650 (chained) | BLE-5 SoC + `CONFIG_BT_NIMBLE_EXT_ADV` | [e](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/) |
| Max connections (NimBLE) | default 3, up to 9 | `CONFIG_BT_NIMBLE_MAX_CONNECTIONS`; ~1 KB RAM/slot | [e/v](https://esphome.io/components/bluetooth_proxy/) |

**Apple/iOS constraints (peripheral must design for these; Apple staff answer, April 2026):** interval min ≥ 15 ms, a multiple of 15 ms, and ≤ 2 s; interval max ≥ interval min + 15 ms (unless both 15 ms); peripheral latency ≤ 30; **`IntervalMax × (Latency + 1) ≤ 6 s`**; **supervision timeout 6–18 s**; **`SupervisionTimeout > IntervalMax × (Latency + 1) × 3`** — stricter than the core-spec ×2 rule in the table above ([Apple Developer Forums thread 822187](https://developer.apple.com/forums/thread/822187)). Apple's archived QA1931 (2017-09-26, guidelines R8) had product ≤ 2 s and timeout 2–6 s with the same ×3 multiplier ([QA1931](https://developer.apple.com/library/archive/qa/qa1931/_index.html)).

## TX power reference (Bluedroid `ESP_PWR_LVL_*`)

| Level | dBm | Note |
|---|---|---|
| `ESP_PWR_LVL_N12` | −12 | Minimum |
| `ESP_PWR_LVL_N9` … `ESP_PWR_LVL_N3` | −9, −6, −3 | 3 dBm steps |
| `ESP_PWR_LVL_N0` | 0 | |
| `ESP_PWR_LVL_P3` | +3 | **Default when unset** |
| `ESP_PWR_LVL_P6` | +6 | |
| `ESP_PWR_LVL_P9` | +9 | Max on classic ESP32 (per-variant may differ — unverified) |

_NimBLE: `NimBLEDevice::setPower()`; Bluedroid: `esp_ble_tx_power_set()`. Sources: [ESP-IDF Controller/VHCI API](https://docs.espressif.com/projects/esp-idf/en/v5.4/esp32/api-reference/bluetooth/controller_vhci.html), [ESP32 Forum: BLE TX power](https://esp32.com/viewtopic.php?t=14706)._

## Choosing patterns by deployment scenario

| Scenario | Stack / SoC | Role & scanning | Connection strategy | Power | Notable APIs |
|---|---|---|---|---|---|
| **Advertise-only battery sensor** | NimBLE, any BLE SoC | Broadcaster; receiver uses **passive** scan | **None** — connectionless (BTHome v2, UUID 0xFCD2) | Deep sleep between adverts (~10 µA); long adv. interval; min TX power | `NimBLEDevice::getAdvertising()`, `esp_sleep_enable_timer_wakeup()` (µs), `NimBLEDevice::setPower()` |
| **Connected BLE peripheral (HID/sensor)** | NimBLE, any BLE SoC | Peripheral; re-advertise on disconnect | Single central; negotiate MTU; iOS-safe conn params | Non-zero peripheral latency; modem sleep | `createServer`, `NIMBLE_PROPERTY::*`, `notify()`, `updateConnParams()` |
| **Central / hub scanning many devices** | NimBLE (up to 9 conns) | Central + observer; `doConnect` flag | Keep client objects alive; connect briefly to free slots; targeted discovery | Mains typical | `getScan`, `setScanCallbacks`, `connect`, `subscribe`, `setSelfDelete` |
| **WiFi + BLE gateway** | Bluedroid (ESPHome) or NimBLE; **dual-core ESP32/S3** | Central/observer + WiFi STA | Budget slots (≤5); window == interval under WiFi | Mains; RAM-budget critical | `CONFIG_ESP_COEX_SW_COEXIST_ENABLE`, larger partition scheme |
| **Classic audio / serial** | **Bluedroid, original ESP32 only** (Arduino-ESP32 3.3.12) | A2DP sink/source or SPP | Classic connection | Mains typical | `BluetoothA2DPSink/Source`, `BluetoothSerial`, `esp_bt_controller_mem_release` |

## Pre-flight checklist

Tick every box before you call an ESP32 Bluetooth sketch done.

- [ ] **(e) Confirm the SoC's capability** — Classic vs BLE-only, BLE version, BLE 5 PHYs — against the [variant matrix](#esp32-family-bluetooth-capability-matrix) before choosing any radio feature ([ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)).
- [ ] **(e) New BLE code targets the NimBLE API** (2.x), not Bluedroid-specific idioms, because Bluedroid is removed in Arduino Core 4.0.0 ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)).
- [ ] **(e) `BLEDevice::init()` / `NimBLEDevice::init()` is called first** and its return value checked in 3.x ([bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)).
- [ ] **(e) No CCCD added manually in NimBLE** — it auto-creates 0x2902 from NOTIFY/INDICATE ([migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md)).
- [ ] **(e) Peripheral re-advertises on disconnect** (in `onDisconnect` or a loop flag) ([bundled Server/Notify examples](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md)).
- [ ] **(e) Central connects from `loop()` via a `doConnect` flag**, never inside the scan callback ([NimBLE_Client example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Client/NimBLE_Client.ino)).
- [ ] **(e/v) Every BLE callback is short** — set flags, no blocking, no connect, no TLS; act in `loop()` ([NimBLE examples](https://github.com/h2zero/NimBLE-Arduino/tree/master/examples)).
- [ ] **(e) MTU negotiated before moving >20-byte payloads** (`setMTU`) ([bundled Client example, nimconfig.h @2.5.0](https://github.com/h2zero/NimBLE-Arduino/blob/2.5.0/src/nimconfig.h)).
- [ ] **(e) Connection parameters satisfy the SIG inequalities** and Apple's rules if iOS is a client (April 2026: supervision timeout 6–18 s, `IntervalMax × (Latency+1) ≤ 6 s`, timeout > 3 × that product) ([Apple Developer Forums thread 822187](https://developer.apple.com/forums/thread/822187)).
- [ ] **(v) Connection slots budgeted** (≤5 for stability; ~1 KB RAM each); connectionless devices stay connectionless ([ESPHome bluetooth_proxy](https://esphome.io/components/bluetooth_proxy/)).
- [ ] **(v) Every BLE call's return value checked** (null / bool) ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).
- [ ] **(v) Client objects reused across reconnects**; targeted (not bulk) service discovery; scan buffer freed with `clearResults()` ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).
- [ ] **(v) Advertising Local Name matches the GATT Device Name (0x2A00)** ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).
- [ ] **(e/v) Security: LESC + bonding + MITM** where a UI exists; per-characteristic `*_ENC`/`*_AUTHEN`; NVS bond persistence on; `CONFIG_BT_NIMBLE_MAX_CCCDS` sized to `(bonds × subscribable chars)` ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md), [security note](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)).
- [ ] **(e) Battery devices deep-sleep between adverts**; `esp_sleep_enable_timer_wakeup()` argument is **microseconds** ([Hubble](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)).
- [ ] **(e) Partition scheme sized for BLE(+WiFi)** — Minimal SPIFFS / Huge APP / custom `partitions.csv` ([arduino-esp32 issue #339](https://github.com/espressif/arduino-esp32/issues/339)).
- [ ] **(e) WiFi+BLE: coexistence enabled, dual-core preferred, RAM budgeted**; expect reduced BLE duty cycle; SoftAP with connecting/connected clients is `C1` (unstable) in Espressif's matrix — test it ([ESP-IDF coexistence guide](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html)).
- [ ] **(e) Classic (A2DP/SPP): original ESP32 + Bluedroid only** (in Arduino-ESP32 3.3.12); `esp_bt_controller_mem_release()` can reclaim Classic RAM only when the controller is actually started BLE-only (it can abort under the Arduino `btStart()` BTDM path — see Practice 11) ([ESP-IDF Controller & HCI](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html)).

## Common mistakes to avoid

**Expecting Classic Bluetooth on an S3/C3/etc. (e).** `BluetoothSerial` and A2DP need BR/EDR hardware that, among Arduino-ESP32 3.3.12's targets, only the original ESP32 has; on an S3 the sketch fails with "It is only available for the ESP32 chip" ([Arduino-ESP32 issue #7937](https://github.com/espressif/arduino-esp32/issues/7937), [PlatformIO Community](https://community.platformio.org/t/esp32s3-cannot-use-bluetooth-serial-under-arduino-framework/43563)). Verify the [variant matrix](#esp32-family-bluetooth-capability-matrix) first.

**Expecting any Bluetooth on the S2 (h).** The ESP32-S2 has no Bluetooth radio at all ([Wikipedia ESP32 table](https://en.wikipedia.org/wiki/ESP32)).

**Assuming "ESP32 = BLE 5" (e).** The original ESP32 carries a "BLE 5.0" certification stamp but implements neither 2M/Coded PHY nor advertising extensions; extended advertising and long range require a newer SoC ([ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html)).

**Manually adding a `BLE2902` CCCD in NimBLE (e).** NimBLE auto-creates the 0x2902 descriptor from NOTIFY/INDICATE; the manual add is Bluedroid-only and the CCCD class was removed in NimBLE 2.x ([migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md)).

**Doing work inside a scan/notify/GATT callback (e/v).** Callbacks run on the NimBLE host task; connecting, blocking, or heavy parsing there stalls the stack. Set a flag and act in `loop()` — the reason both libraries' examples use `doConnect`/`deviceConnected` ([NimBLE examples](https://github.com/h2zero/NimBLE-Arduino/tree/master/examples)).

**Sending >20 bytes without negotiating MTU (e).** Default MTU 23 leaves ~20 usable bytes; raise it with `setMTU` before relying on larger single writes ([bundled Client example](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/nimconfig.h)).

**Stuffing >31 bytes into a legacy advertisement (e).** Overflow into the scan response, or use BLE 5 extended advertising on a capable SoC ([Hubble](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)).

**Deleting and recreating client objects on every reconnect (v).** That forces repeated service discovery (battery + time); keep instances alive if reconnecting within ~5 minutes ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).

**Bulk service discovery (v).** `getServices(true)`/`getCharacteristics(true)` waste energy and memory; use targeted `getService(UUID)` ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).

**Not checking return values (v).** Null/bool checks are the top crash-avoidance rule — "many user issues can be avoided by checking if a function returned successfully" ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).

**Under-sizing NVS bond storage (v).** An insufficient `CONFIG_BT_NIMBLE_MAX_CCCDS` overwrites older CCCDs and loses bonds; size it to `(max bonds × max subscribable characteristics)` ([NimBLE Usage_tips](https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md)).

**Shipping Just Works on a device with a UI (e).** Just Works gives no MITM protection and cannot satisfy an authenticated characteristic permission; advertise real IO capabilities and use Passkey Entry or Numeric Comparison ([Rtone/Medium](https://medium.com/rtone-iot-security/a-closer-look-at-ble-pairing-33f3ccd0a3d7), [Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)).

**Static public MAC on a device you don't want tracked (e).** A constant address (or static name/ID in the advertisement) lets passive observers track the device; use RPA/IRK privacy ([Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)).

**Active-scanning broadcast-only sensors (v).** Active scan requests force the sensor to respond and drain its battery; use passive scanning for broadcast sensors ([ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)).

**Passing seconds to `esp_sleep_enable_timer_wakeup()` (e).** Its argument is microseconds — a common off-by-10⁶ bug ([Hubble](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)).

**Treating `esp_bt_controller_mem_release()` as reversible (e).** The release is permanent and must occur while the controller is IDLE; call it only if the firmware will never use the released mode ([ESP-IDF Controller & HCI](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html)).

**"Sketch too big" on BLE+WiFi (e).** The default ~1.2 MB partition is too small — choose Minimal SPIFFS, Huge APP, or a custom `partitions.csv` ([arduino-esp32 issue #339](https://github.com/espressif/arduino-esp32/issues/339)).

**Expecting a single core to run WiFi and BLE smoothly (v).** The single-core C3 makes WiFi and BLE fight for one core; prefer dual-core ESP32/S3 for concurrent use ([ESPHome esp32_ble_tracker](https://esphome.io/components/esp32_ble_tracker/)).

## Conclusion

The through-line of this corpus is that ESP32 Bluetooth decisions are made *before* the code: the SoC fixes whether Classic even exists and whether BLE 5 features are reachable, and the toolchain has already begun retiring the stack most tutorials still teach. The bundled Arduino `BLE` library being a Bluedroid/NimBLE hybrid — Bluedroid on the classic ESP32, NimBLE everywhere else, with Bluedroid gone in Core 4.0 — means the safest bet a developer can make today is to write against the NimBLE 2.x surface regardless of which chip is on the bench, because that is the surface that survives the next core upgrade. The second recurring lesson is that the scarce resource is never flash; it is **connection slots and the single 2.4 GHz radio**. The best-scaling designs in the field (BTHome broadcasters, ESPHome proxies, OpenMQTTGateway) win by staying connectionless where they can and connecting briefly where they must, which is the same insight from two directions — advertise-only sensors sidestep both slot scarcity and connection-event power, while hubs treat slots as a pool to schedule.

Two gaps are worth naming because they bound what any guide can honestly promise. There is **no primary, quantified source for WiFi+BLE coexistence cost** — not the percent WiFi throughput lost under active BLE, not the mA penalty of running both — so coexistence guidance here is architectural (dual-core, passive scan, RAM budget, window==interval) rather than numeric, and a developer who needs a firm number must measure it on their own board. And **per-variant BLE 5 and TX-power specifics remain partly inferred** from feature guides rather than confirmed against each SoC datasheet. Both are reminders that the stable interface on the ESP32, exactly as on its WiFi side, is the symbolic one: capability matrices, `NIMBLE_PROPERTY::` flags, `ESP_PWR_LVL_*` constants, and the SIG parameter inequalities — never a remembered number.

## Sources

**Verification baseline.** arduino-esp32 core **3.3.12**, commit `94afccf35fb1e401facddbcf9e13bcf7c76a31d8` (bundling ESP-IDF 5.5); **NimBLE-Arduino 2.x** (docs reference esp-nimble-cpp **2.5.0**). Bundled `BLE` library `library.properties`: name=BLE, version=3.3.12 (authors Neil Kolban, Ryan Powell, lucasssvaz).

**Espressif / ESP-IDF documentation**
- BLE overview / support matrix — https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/overview.html
- BLE introduction (controller/host architecture) — https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/ble/get-started/ble-introduction.html
- Controller & HCI (modes, `esp_bt_controller_*`, `mem_release`, TX power) — https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/controller_vhci.html and https://docs.espressif.com/projects/esp-idf/en/v5.4/esp32/api-reference/bluetooth/controller_vhci.html
- GAP BLE API (security params, privacy/RPA/IRK, extended advertising) — https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html
- A2DP API — https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_a2dp.html
- WiFi/BT/802.15.4 coexistence guide — https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-guides/coexist.html
- ESP32-C2 BLE overview — https://docs.espressif.com/projects/esp-idf/en/stable/esp32c2/api-guides/ble/overview.html
- arduino-esp32 Bluetooth (BluetoothSerial) docs — https://docs.espressif.com/projects/arduino-esp32/en/latest/api/bluetooth.html
- Product pages / datasheets — ESP32-S3 https://www.espressif.com/en/products/socs/esp32-s3 ; ESP32-C6 https://www.espressif.com/en/products/socs/esp32-c6 ; ESP32-H2 https://www.espressif.com/en/products/socs/esp32-h2 ; ESP32-C61 https://www.espressif.com/en/products/socs/esp32-c61
- Wikipedia ESP32 comparison table — https://en.wikipedia.org/wiki/ESP32

**arduino-esp32 core (verified at commit 94afccf)**
- Bundled BLE library README (stack backend, roadmap, security terminology) — https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md
- Bundled BLE library tree (examples: Server, Notify, Client, Scan, *_multiconnect, *_secure_*, BLE5_*) — https://github.com/espressif/arduino-esp32/tree/master/libraries/BLE
- Issues: #7937 (S3 no Classic), #9835 (NimBLE backend/coex), #11822 (NimBLE on classic ESP32), #6451 (`esp_bt_mem_release`), #339 (partitions) — https://github.com/espressif/arduino-esp32/issues/7937 , https://github.com/espressif/arduino-esp32/issues/9835 , https://github.com/espressif/arduino-esp32/issues/11822 , https://github.com/espressif/arduino-esp32/issues/6451 , https://github.com/espressif/arduino-esp32/issues/339

**NimBLE-Arduino (h2zero) and esp-nimble-cpp**
- NimBLE-Arduino README — https://github.com/h2zero/NimBLE-Arduino
- esp-nimble-cpp docs (flash/RAM savings) — https://h2zero.github.io/esp-nimble-cpp/
- 1.x→2.x migration guide — https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md
- Usage tips (CCCD/NVS sizing, return-value checks, client reuse, targeted discovery, name matching) — https://raw.githubusercontent.com/h2zero/NimBLE-Arduino/master/docs/Usage_tips.md
- Source headers `src/NimBLEClient.h`, `src/NimBLECharacteristic.h`, `src/nimconfig.h` — https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h , https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLECharacteristic.h , https://github.com/h2zero/NimBLE-Arduino/blob/master/src/nimconfig.h
- Examples (Server, Client, Secure_*, Bond_Migration, Bluetooth_5, Scan_*) — https://github.com/h2zero/NimBLE-Arduino/tree/master/examples
- Issues #588 (IO cap / security API), #158 (`setSecurityAuth`), #720 (NVS bond persist) — https://github.com/h2zero/NimBLE-Arduino/issues/588 , https://github.com/h2zero/NimBLE-Arduino/issues/158 , https://github.com/h2zero/NimBLE-Arduino/issues/720

**Production and reference projects**
- ESPHome `esp32_ble_tracker` — https://esphome.io/components/esp32_ble_tracker/ ; `bluetooth_proxy` — https://esphome.io/components/bluetooth_proxy/
- OpenMQTTGateway BLE docs — https://docs.openmqttgateway.com/use/ble.html
- pschatzmann/ESP32-A2DP — https://github.com/pschatzmann/ESP32-A2DP
- ESP32-BLE-Keyboard — https://raw.githubusercontent.com/T-vK/ESP32-BLE-Keyboard/master/README.md ; ESP32-BLE-Gamepad — https://raw.githubusercontent.com/lemmingDev/ESP32-BLE-Gamepad/master/README.md
- Theengs Decoder — https://decoder.theengs.io/ ; LYWSD03MMC device page — https://decoder.theengs.io/devices/LYWSD03MMC.html
- BTHome v2 format — https://bthome.io/format/
- LastMinuteEngineers ESP32 NimBLE guide — https://lastminuteengineers.com/esp32-nimble-arduino-tutorial/
- NimBLE vs Bluedroid footprint aggregation — https://hackaday.io/project/177896/log/241437-bluedroid-vs-nimble-and-blekeyboard

**Connection tuning, security, power, and BLE 5 references**
- Punchthrough: BLE Connection Parameters Guide — https://punchthrough.com/ble-connection-parameters-guide/
- Silicon Labs: Suitable Connection Parameters for Apple Devices — https://docs.silabs.com/bluetooth/9.1.1/mobile-apps-suitable-connection-parameters/
- Rtone/Medium: A closer look at BLE pairing — https://medium.com/rtone-iot-security/a-closer-look-at-ble-pairing-33f3ccd0a3d7
- Argenox: BLE Security & Privacy Guide (2025) — https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide
- Bluetooth SIG: LE Secure Connections – numeric comparison — https://www.bluetooth.com/blog/bluetooth-pairing-part-4/
- Hubble: BLE power consumption — https://hubble.com/community/guides/esp32-power-consumption-in-ble-mode-what-to-expect-from-advertising-scanning-and-connected-states/ ; deep sleep with BLE advertising — https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/ ; advertising interval vs battery — https://hubble.com/community/guides/ble-advertising-interval-vs-battery-life-how-to-model-the-tradeoff-before-you-build/ ; BLE5 extended advertising — https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/
- ESP32 forum: BLE TX power — https://esp32.com/viewtopic.php?t=14706 ; ESP-IDF issue #11001 (NimBLE TX power) — https://github.com/espressif/esp-idf/issues/11001

**Research notes synthesized for this guide** (in `bluetooth/research_notes/ESP32 Bluetooth best practices/`): `espressif_stack_architecture.md`, `ble_arduino_library_patterns.md`, `popular_projects.md`, `security_power_ble5_classic.md`.
