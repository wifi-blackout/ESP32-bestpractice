# BLE on ESP32 with Arduino: Library Patterns (NimBLE-Arduino vs built-in BLE)

_Scope: Arduino-core BLE peripheral (GATT server) and central (client) implementation patterns, comparing h2zero/NimBLE-Arduino (primary) with the arduino-esp32 bundled "BLE" library. Current as of 2026. Versions noted inline. Snippets are attributed to source; verbatim where quoted._

**Version baseline used for this note:**
- Bundled `libraries/BLE` in the arduino-esp32 clone: **name=BLE, version=3.3.12**, authors "Neil Kolban, Ryan Powell, lucasssvaz", maintainer lucasssvaz — [`library.properties`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/library.properties). This ships with arduino-esp32 core 3.x.
- NimBLE-Arduino: **2.x** (docs reference esp-nimble-cpp **2.5.0**; PlatformIO dep example `^2.5.1`) — [NimBLE README](https://github.com/h2zero/NimBLE-Arduino), [esp-nimble-cpp docs](https://h2zero.github.io/esp-nimble-cpp/).

---

## Q1: Why prefer NimBLE-Arduino over the built-in BLE library; migration path (1.x vs 2.x)

### Takeaway
NimBLE-Arduino is preferred mainly for large flash/RAM savings (~50% less flash, ~100 kB less RAM per the maintainer's docs) and active maintenance, while keeping a near-compatible C++ API. Critically, arduino-esp32 3.x's own bundled BLE library is already partly NimBLE-derived, and **Bluedroid is slated to be replaced by NimBLE in Arduino core 4.0.0**. The NimBLE 1.x→2.x jump is a significant API break (new callback signatures with `NimBLEConnInfo`, `NIMBLE_PROPERTY::` constants, `subscribe()` replacing `registerForNotify()`, vectors instead of maps).

### Cited Findings
- NimBLE-Arduino "significantly reduces resource usage and improves performance for ESP32 BLE applications as compared with the bluedroid based library" — [NimBLE README](https://github.com/h2zero/NimBLE-Arduino).
- Concrete savings from the maintainer's own docs (esp-nimble-cpp 2.5.0): **"nearly 50% reduction in flash use"** and **"approx. 100kB less ram consumed vs the original"** (docs add "Testing results may vary") — [esp-nimble-cpp docs](https://h2zero.github.io/esp-nimble-cpp/).
- Third-party/community figures (secondary, treat as ballpark): ~50% less flash, in a heart-rate-server example ~254 kB smaller firmware and ~33 kB more free heap after connect; another report cites 167 kB flash reduction vs an optimized Bluedroid config; some users report NimBLE needing 6–7 kB *more* heap for the same code — [WebSearch aggregation of Hackaday/forum sources](https://hackaday.io/project/177896/log/241437-bluedroid-vs-nimble-and-blekeyboard). (Numbers vary widely by config; use the maintainer's ~50%/~100 kB as the primary claim.)
- Bundled library README (a security guide) states: **"Bluedroid requires more flash and RAM than NimBLE"** and **"Bluedroid will be replaced by NimBLE in version 4.0.0 of the Arduino Core. Bluetooth Classic and Bluedroid will no longer be supported but can be used by using Arduino as an ESP-IDF component."** — [bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md).
- The original Bluedroid-based library (nkolban/ESP32_BLE_Arduino / esp32-snippets) is **"not maintained anymore"** — [bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md).
- NimBLE-Arduino tracks upstream esp-nimble (nimble-1.5.0-idf branch) and supports ESP32, ESP32C3/S3/C6/H2/C2/C5 plus Nordic nRF51/nRF52 (via n-able core) — [NimBLE README](https://github.com/h2zero/NimBLE-Arduino).
- In arduino-esp32 3.x, the bundled BLE library is a **hybrid**: it uses **Bluedroid on the classic ESP32** but **NimBLE on all other SoCs** ("NimBLE...is used by all SoCs that are not the ESP32"), and its NimBLE parts are "based on the work of h2zero" — [bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md).

### NimBLE 1.x → 2.x API changes (migration path)
Source: [NimBLE 1.x→2.x migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md).
- **Headers/naming:** all classes carry a `Nim` prefix (`NimBLEDevice`, `NimBLEServer`, `NimBLECharacteristic`, …); convenience aliases still allow old names; include `NimBLEDevice.h`.
- **Server callbacks gained `NimBLEConnInfo`:**
  - `void onConnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo)`
  - `void onDisconnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo, int reason)`
  - `onMTUChange(...)` replaces `onMtuChanged` (now takes `NimBLEConnInfo&`).
- **Property constants:** `NIMBLE_PROPERTY::READ` / `WRITE` / `NOTIFY` / `INDICATE` / `BROADCAST` / `WRITE_NR` / `READ_ENC` / `WRITE_ENC` / `READ_AUTHEN` / `WRITE_AUTHEN` / `READ_AUTHOR` / `WRITE_AUTHOR` replace `BLECharacteristic::PROPERTY_*`. (Encryption/auth is expressed as characteristic *properties* in NimBLE rather than separate permission calls.)
- **Characteristic callbacks:** `onRead(NimBLECharacteristic*, NimBLEConnInfo&)`, `onWrite(NimBLECharacteristic*, NimBLEConnInfo&)`, new `onSubscribe(NimBLECharacteristic*, NimBLEConnInfo&, uint16_t subValue)`; `onStatus()` lost its status param (success == 0).
- **Descriptors:** the 0x2902 (CCCD) class was **removed — NimBLE creates the CCCD automatically** from NOTIFY/INDICATE properties; use `createDescriptor()` for others and `create2904()` for the 0x2904 presentation-format descriptor.
- **Client `connect()` signature changed** (type param removed; async + optional MTU exchange added):
  `bool connect(const NimBLEAddress& address, bool deleteAttributes = true, bool asyncConnect = false, bool exchangeMTU = true);` (also an overload taking `const NimBLEAdvertisedDevice*`) — verbatim from [`src/NimBLEClient.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h).
- **Discovery:** `getServices()`/`getCharacteristics()`/`getDescriptors()` now return **`std::vector`** (was `std::map`); automatic discovery removed — call `discoverAttributes()` manually.
- **Client notify subscription:** `registerForNotify()` **removed**; use `subscribe()` / `unsubscribe()`. Type-specific reads (`readUInt8` etc.) replaced by template `readValue<T>()`; `readRawData()` removed (use `readValue()` → `NimBLEAttValue`). `writeValue()` now returns bool.
- **Client callback:** `onDisconnect(NimBLEClient*, int reason)` gained a reason code; `onConnectFail(NimBLEClient*, int reason)` exists.
- **Scan:** duration is now **milliseconds** (was seconds); blocking overload removed — use `getResults()`; added a `bool restart` param.
- **Config:** menuconfig options moved to `src/nimconfig.h` for Arduino users.

### Inferences
- Because the bundled 3.x library already routes non-ESP32 SoCs through NimBLE and 4.0.0 will drop Bluedroid entirely, new Arduino BLE code should target the NimBLE API surface now to minimize future churn.
- The 1.x→2.x break is large enough that guides/snippets must state which NimBLE major version they target; 2.x is the current recommendation.

### Gaps
- The maintainer's headline ~50%/~100 kB figures are not accompanied by a documented test methodology in the sources fetched; community numbers diverge (even a case of *more* heap), so exact savings are configuration-dependent.

---

## Q2: GATT server (peripheral) best pattern

### Takeaway
The canonical peripheral flow is identical in shape across both libraries — init → createServer → set server callbacks → createService → createCharacteristic(properties) → [descriptors] → service.start() → advertising with the service UUID → re-advertise on disconnect — but NimBLE uses `NIMBLE_PROPERTY::` flags, auto-creates the CCCD, and passes `NimBLEConnInfo` to callbacks.

### Cited Findings — NimBLE-Arduino (2.x)
Source: [NimBLE_Server example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Server/NimBLE_Server.ino).
- Init + server: `NimBLEDevice::init("NimBLE");` → `pServer = NimBLEDevice::createServer();`
- Server callbacks:
  ```cpp
  void onConnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo)
  void onDisconnect(NimBLEServer* pServer, NimBLEConnInfo& connInfo, int reason)
  ```
- Service + characteristic with property flags (encryption expressed as properties):
  ```cpp
  NimBLEService* pDeadService = pServer->createService("DEAD");
  pDeadService->createCharacteristic("BEEF",
      NIMBLE_PROPERTY::READ | NIMBLE_PROPERTY::WRITE |
      NIMBLE_PROPERTY::READ_ENC | NIMBLE_PROPERTY::WRITE_ENC);
  ```
- Characteristic callbacks:
  ```cpp
  void onRead(NimBLECharacteristic* pCharacteristic, NimBLEConnInfo& connInfo)
  void onWrite(NimBLECharacteristic* pCharacteristic, NimBLEConnInfo& connInfo)
  void onSubscribe(NimBLECharacteristic* pCharacteristic, NimBLEConnInfo& connInfo, uint16_t subValue)
  ```
- Advertising:
  ```cpp
  NimBLEAdvertising* pAdvertising = NimBLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(pDeadService->getUUID());
  pAdvertising->setName("NimBLE-Server");
  pAdvertising->enableScanResponse(true);
  pAdvertising->start();
  ```
- Notify: `pChr->notify();` (also templated overloads `notify(const T&, connHandle)`; `indicate(...)` for indications) — [`src/NimBLECharacteristic.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLECharacteristic.h).
- **CCCD (0x2902) is auto-created** for NOTIFY/INDICATE characteristics — no manual descriptor add — [migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md).
- Advertising API note (2.x): `enableScanResponse(true)` is the current method name (older `setScanResponse(true)` in the bundled lib) — [NimBLE_Server example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Server/NimBLE_Server.ino).

### Cited Findings — bundled BLE library (v3.3.12, Bluedroid/NimBLE-hybrid API)
Source: [`examples/Server/Server.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Server/Server.ino) and [`examples/Notify/Notify.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Notify/Notify.ino).
- Init returns bool in 3.x (check it): `if (!BLEDevice::init("BLE Server Example")) { ... }`
- Server/service/characteristic:
  ```cpp
  BLEServer *pServer = BLEDevice::createServer();
  BLEService *pService = pServer->createService(SERVICE_UUID);
  BLECharacteristic *pCharacteristic = pService->createCharacteristic(
      CHARACTERISTIC_UUID,
      BLECharacteristic::PROPERTY_READ | BLECharacteristic::PROPERTY_WRITE
      | BLECharacteristic::PROPERTY_NOTIFY | BLECharacteristic::PROPERTY_INDICATE);
  ```
- Server callbacks (old signature, no ConnInfo):
  ```cpp
  class MyServerCallbacks : public BLEServerCallbacks {
    void onConnect(BLEServer *pServer) { deviceConnected = true; }
    void onDisconnect(BLEServer *pServer) { deviceConnected = false; }
  };
  pServer->setCallbacks(new MyServerCallbacks());
  ```
- **CCCD handling differs by backend**: the example explicitly adds `BLE2902` for the CCCD, with the comment **"Descriptor 2902 is not required when using NimBLE as it is automatically added based on the characteristic properties"**: `pCharacteristic->addDescriptor(new BLE2902());`. Also `BLE2901` (User Description) and `BLE2904` (Presentation Format) classes exist; `descriptor_2901->setAccessPermissions(ESP_GATT_PERM_READ);`.
- Advertising (with the classic iPhone-compatibility tweak):
  ```cpp
  BLEAdvertising *pAdvertising = BLEDevice::getAdvertising();
  pAdvertising->addServiceUUID(SERVICE_UUID);
  pAdvertising->setScanResponse(true);
  pAdvertising->setMinPreferred(0x06);  // helps with iPhone connection issues
  pAdvertising->setMaxPreferred(0x12);
  BLEDevice::startAdvertising();
  ```
- **Re-advertise-on-disconnect idiom** (classic pattern, done in `loop()` in the Notify example):
  ```cpp
  if (!deviceConnected && oldDeviceConnected) {
    delay(500);                   // give the bluetooth stack the chance to get things ready
    pServer->startAdvertising();  // restart advertising
    oldDeviceConnected = deviceConnected;
  }
  ```
  The bundled `Server` example also shows a built-in convenience: `pServer->advertiseOnDisconnect(true);` which auto-restarts advertising — [`examples/Server/Server.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Server/Server.ino).
- Notify vs indicate in loop: set value then `pCharacteristic->notify();` — [`examples/Notify/Notify.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Notify/Notify.ino).

### Inferences
- Best practice for portable server code: rely on the stack to auto-create the CCCD (NimBLE) and gate notifications on subscription state (`onSubscribe` / a `deviceConnected` flag) rather than pushing notifies blindly.
- Notify = unacknowledged (fast, may be dropped); Indicate = acknowledged (one outstanding at a time, slower). Choose INDICATE only where delivery confirmation matters.

### Gaps
- The exact numeric values of `NIMBLE_PROPERTY::*` constants were not extracted from source (defined in a separate namespace/file not opened); names are confirmed via the migration guide.

---

## Q3: GATT client (central) best pattern

### Takeaway
Central flow: init → getScan → set scan callbacks + active scan + interval/window → start → in the result callback filter by name/UUID/manufacturer data and stop the scan → createClient → connect → getService/getCharacteristic → subscribe (with callback) / read / write → clean disconnect + reconnect. NimBLE 2.x uses `setScanCallbacks`, `subscribe(true, cb)`, disconnect **reason codes**, and an `onConnectFail` callback; the bundled lib uses `setAdvertisedDeviceCallbacks` and `registerForNotify`.

### Cited Findings — NimBLE-Arduino (2.x)
Source: [NimBLE_Client example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Client/NimBLE_Client.ino), [`src/NimBLEClient.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h).
- Scan setup (duration in **ms**):
  ```cpp
  NimBLEScan* pScan = NimBLEDevice::getScan();
  pScan->setScanCallbacks(&scanCallbacks, false);
  pScan->setActiveScan(true);
  pScan->setInterval(100);
  pScan->setWindow(100);
  pScan->start(scanTimeMs);
  ```
- Scan callbacks:
  ```cpp
  void onResult(const NimBLEAdvertisedDevice* advertisedDevice)
  void onScanEnd(const NimBLEScanResults& results, int reason)
  ```
- Connect + discovery:
  ```cpp
  pClient = NimBLEDevice::createClient();
  pClient->connect(advDevice);
  pSvc = pClient->getService("DEAD");
  pChr = pSvc->getCharacteristic("BEEF");
  ```
- Subscribe / read / write:
  ```cpp
  pChr->subscribe(true, notifyCB);   // registerForNotify() removed in 2.x
  void notifyCB(NimBLERemoteCharacteristic* pRemoteCharacteristic, uint8_t* pData, size_t length, bool isNotify)
  pChr->readValue().c_str();
  pChr->writeValue("Tasty");         // returns bool
  ```
- Client callbacks with reason/connect-fail:
  ```cpp
  void onConnect(NimBLEClient* pClient)
  void onDisconnect(NimBLEClient* pClient, int reason)
  void onConnectFail(NimBLEClient* pClient, int reason)   // src/NimBLEClient.h
  ```
- `connect()` params for reconnect/async use: `connect(address, deleteAttributes=true, asyncConnect=false, exchangeMTU=true)` — [`src/NimBLEClient.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h).
- Auto-cleanup of client objects on failure/disconnect: `setSelfDelete(bool deleteOnDisconnect, bool deleteOnConnectFail);` — [`src/NimBLEClient.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h).
- Additional client examples exist for advanced patterns: `NimBLE_Async_Client`, `NimBLE_Scan_Continuous` (scan-while-connected), `NimBLE_Scan_Whitelist`, `NimBLE_Secure_Client` — [NimBLE examples dir](https://github.com/h2zero/NimBLE-Arduino/tree/master/examples).

### Cited Findings — bundled BLE library (v3.3.12)
Source: [`examples/Client/Client.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Client/Client.ino), [`examples/Scan/Scan.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Scan/Scan.ino).
- Scan setup (duration in **seconds**, old callback class):
  ```cpp
  BLEScan *pBLEScan = BLEDevice::getScan();
  pBLEScan->setAdvertisedDeviceCallbacks(new MyAdvertisedDeviceCallbacks());
  pBLEScan->setInterval(1349);
  pBLEScan->setWindow(449);
  pBLEScan->setActiveScan(true);      // "uses more power, but gets results faster"
  pBLEScan->start(5, false);
  ```
- Scan result callback + filtering by service UUID, then stop:
  ```cpp
  void onResult(BLEAdvertisedDevice advertisedDevice) {
    if (advertisedDevice.haveServiceUUID() &&
        advertisedDevice.isAdvertisingService(serviceUUID)) {
      BLEDevice::getScan()->stop();
      myDevice = new BLEAdvertisedDevice(advertisedDevice);
      doConnect = true;
    }
  }
  ```
- Connect + discovery + MTU request + notify subscription (old API):
  ```cpp
  BLEClient *pClient = BLEDevice::createClient();
  pClient->setClientCallbacks(new MyClientCallback());
  pClient->connect(myDevice);   // accepts BLEAdvertisedDevice or address
  pClient->setMTU(517);         // request max MTU (default 23 otherwise)
  BLERemoteService *pRemoteService = pClient->getService(serviceUUID);
  pRemoteCharacteristic = pRemoteService->getCharacteristic(charUUID);
  if (pRemoteCharacteristic->canRead())   { pRemoteCharacteristic->readValue(); }
  if (pRemoteCharacteristic->canNotify()) { pRemoteCharacteristic->registerForNotify(notifyCallback); }
  ```
- Notify callback signature (bundled): `void notifyCallback(BLERemoteCharacteristic*, uint8_t* pData, size_t length, bool isNotify)`.
- Scan buffer memory hygiene: `pBLEScan->clearResults(); // delete results from BLEScan buffer to release memory` — [`examples/Scan/Scan.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Scan/Scan.ino).

### Inferences
- Robust central pattern: never do the connect inside the scan callback (it runs on the host task) — set a flag and connect from `loop()`, exactly as both `Client.ino` examples do (`doConnect`).
- For reconnect, keep the target address/`NimBLEAdvertisedDevice` and re-`connect()`; in NimBLE 2.x prefer `onConnectFail` + reason codes to decide retry vs give up, and `setSelfDelete` to avoid leaking client objects.

### Gaps
- Manufacturer-data filtering: both libraries expose advertised-device accessors (e.g., `getManufacturerData()`/`haveManufacturerData()`), but the fetched examples filter by service UUID only; exact manufacturer-data filter method names were not verified from source in this pass.

---

## Q4: Cross-cutting idioms & pitfalls (MTU, conn params, multi-connection, callback context, memory, adv size)

### Takeaway
Default MTU is 23 bytes → ~20-byte usable payload; negotiate up to 517. Advertising payload is capped at 31 bytes (use scan response, or BLE5 extended advertising for more). Callbacks run on the NimBLE host task — don't block them. Multiple connections are bounded by a compile-time config (default 3).

### Cited Findings
- **MTU:** default is **23**; use `NimBLEDevice::setMTU(...)` to raise it — [NimBLE README](https://github.com/h2zero/NimBLE-Arduino). Bundled client raises per-connection with `pClient->setMTU(517);` and notes "default is 23 otherwise" — [`examples/Client/Client.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Client/Client.ino). NimBLE nimconfig default preferred MTU option: `MYNEWT_VAL_BLE_ATT_PREFERRED_MTU 517` (commented example) — [`src/nimconfig.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/nimconfig.h).
- **Connection parameters:** `setConnectionParams(minInterval, maxInterval, latency, timeout, ...)` (initial) and `updateConnParams(uint16_t minInterval, uint16_t maxInterval, uint16_t latency, uint16_t timeout)` (live) — [NimBLE README](https://github.com/h2zero/NimBLE-Arduino) and verbatim signature from [`src/NimBLEClient.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h). Bundled advertising uses `setMinPreferred(0x06)`/`setMaxPreferred(0x12)` as the peripheral-side connection-interval preference (iPhone compatibility idiom) — [`examples/Server/Server.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Server/Server.ino).
- **Max simultaneous connections:** controlled by `CONFIG_BT_NIMBLE_MAX_CONNECTIONS`, **default 3** on ESP32 — [NimBLE README](https://github.com/h2zero/NimBLE-Arduino). nimconfig exposes `MYNEWT_VAL_BLE_MAX_CONNECTIONS 3`, plus `MYNEWT_VAL_BLE_STORE_MAX_BONDS 3`, `MYNEWT_VAL_BLE_STORE_MAX_CCCDS 8`, and role toggles `MYNEWT_VAL_BLE_ROLE_CENTRAL/OBSERVER/PERIPHERAL/BROADCASTER` — [`src/nimconfig.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/nimconfig.h). Multi-connection examples: bundled `Client_multiconnect`, `Server_multiconnect`; NimBLE covers via connHandle-parameterized `notify()`/`indicate()`.
- **BLE5 / extended advertising:** enabled via `MYNEWT_VAL_BLE_EXT_ADV 1` with `MYNEWT_VAL_BLE_EXT_ADV_MAX_SIZE 1650` in nimconfig — [`src/nimconfig.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/nimconfig.h). Both libraries ship BLE5 examples (`Bluetooth_5` in NimBLE; `BLE5_extended_scan`, `BLE5_multi_advertising`, `BLE5_periodic_advertising` in the bundled lib) — [NimBLE examples](https://github.com/h2zero/NimBLE-Arduino/tree/master/examples) / [bundled examples dir](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples).
- **Memory management:** free the scan buffer with `clearResults()` (bundled example comment) — [`examples/Scan/Scan.ino`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples/Scan/Scan.ino); NimBLE clients can auto-free via `setSelfDelete(deleteOnDisconnect, deleteOnConnectFail)` — [`src/NimBLEClient.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/NimBLEClient.h). MSYS buffer pool tunable `MYNEWT_VAL_MSYS_1_BLOCK_COUNT 12` for prepare-write throughput — [`src/nimconfig.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/nimconfig.h).
- **Task pinning:** `MYNEWT_VAL_NIMBLE_PINNED_TO_CORE 0` (NimBLE host task core) — [`src/nimconfig.h`](https://github.com/h2zero/NimBLE-Arduino/blob/master/src/nimconfig.h).

### Inferences
- 20-byte usable payload at default MTU (23 − 3 ATT header). For >20-byte characteristic transfers, negotiate MTU **before** relying on single-write payloads; the peripheral should also raise `NimBLEDevice::setMTU`.
- 31-byte advertising limit is inherent to legacy advertising PDUs: put the service UUID + short name in the adv packet, overflow (full name, extra UUIDs, manufacturer data) into the scan response, or switch to BLE5 extended advertising for larger payloads.
- Callback-context rule mirrors the WiFi event-handler rule: BLE callbacks execute on the NimBLE host task, so do no blocking/long work there — set flags and act in `loop()` or a dedicated task (as every example's `doConnect`/`deviceConnected` pattern shows).

### Gaps
- The maintainer's docs describe MTU/conn-param/max-connections at a summary level; exact `setConnectionParams` full argument list (beyond min/max/latency/timeout) was seen only for `updateConnParams`. The 31-byte advertising cap is a BLE spec fact (well established) but was not quoted verbatim from a fetched source in this pass.

---

## Q5: Security API surface (library level only)

### Takeaway
NimBLE 2.x concentrates security configuration on `NimBLEDevice` (`setSecurityAuth`, `setSecurityIOCap`, `setSecurityPasskey`) and moves pairing interaction into callback methods. The bundled Bluedroid library uses a `BLESecurity` object with `ESP_IO_CAP_*` / `ESP_LE_AUTH_*` constants. (Deep security analysis is another agent's scope — this is the API surface only.)

### Cited Findings — NimBLE-Arduino (2.x)
Source: [NimBLE README](https://github.com/h2zero/NimBLE-Arduino), [migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md).
- Configuration (static, on `NimBLEDevice`): `setSecurityAuth` (bonding/MITM/secure-connections flags), `setSecurityIOCap` (IO capabilities), `setSecurityPasskey` (passkey). Migration guide also lists `setSecurityInitKey()` / `setSecurityRespKey()`.
- Pairing interaction callbacks (in server/client callback classes):
  - `onConfirmPasskey(NimBLEConnInfo& connInfo, uint32_t pin)` (numeric comparison)
  - `onPassKeyEntry(NimBLEConnInfo& connInfo)` (client passkey input)
  - `onPassKeyDisplay()` (server returns the passkey)
  - `onAuthenticationComplete(NimBLEConnInfo& connInfo)`
- Encryption/authorization can be attached per-characteristic via properties: `NIMBLE_PROPERTY::READ_ENC`, `WRITE_ENC`, `READ_AUTHEN`, `WRITE_AUTHEN`, `READ_AUTHOR`, `WRITE_AUTHOR` — [migration guide](https://github.com/h2zero/NimBLE-Arduino/blob/master/docs/1.x_to2.x_migration_guide.md) & [NimBLE_Server example](https://github.com/h2zero/NimBLE-Arduino/blob/master/examples/NimBLE_Server/NimBLE_Server.ino) (`READ_ENC | WRITE_ENC`).
- Security examples: `NimBLE_Secure_Server`, `NimBLE_Secure_Client`, `NimBLE_Bond_Migration` — [NimBLE examples](https://github.com/h2zero/NimBLE-Arduino/tree/master/examples).

### Cited Findings — bundled BLE library (v3.3.12)
Source: [bundled BLE README (security guide)](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples) and `src/BLESecurity.*`.
- `BLESecurity` object model:
  ```cpp
  BLESecurity *pSecurity = new BLESecurity();
  pSecurity->setCapability(ESP_IO_CAP_KBDISP);        // ESP_IO_CAP_NONE/OUT/IN/IO/KBDISP
  pSecurity->setAuthenticationMode(ESP_LE_AUTH_REQ_SC_MITM_BOND);
  // or readable form: setAuthenticationMode(bool bonding, bool mitm, bool sc);
  pSecurity->setPassKey(true, 123456);                // static passkey (static=true)
  ```
- Auth-mode constants: `ESP_LE_AUTH_NO_BOND`, `ESP_LE_AUTH_BOND`, `ESP_LE_AUTH_REQ_MITM | ESP_LE_AUTH_BOND`, `ESP_LE_AUTH_REQ_SC_MITM_BOND` — [bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md).
- Terminology note from the README: **Pairing** = establishing encryption keys; **Bonding** = storing them for reconnection. OOB pairing is "Not supported by this library." Descriptor access permissions use `setAccessPermissions()` on both backends; characteristic permissions differ (Bluedroid `setAccessPermissions()` vs NimBLE exclusive properties) — [bundled BLE README](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/README.md).
- Security examples: `Server_secure_authorization`, `Server_secure_static_passkey`, `Client_secure_static_passkey` — [bundled examples dir](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/BLE/examples).

### Inferences
- Migration implication: Bluedroid's `BLESecurity`/`ESP_IO_CAP_*`/`ESP_LE_AUTH_*` model does **not** carry over to NimBLE; NimBLE code uses `NimBLEDevice::setSecurity*` + `NIMBLE_PROPERTY::*_ENC/_AUTHEN` on characteristics. Guides should present both.

### Gaps
- Exact NimBLE `setSecurityAuth` argument form (flag bitmask vs 3-bool overload) was not quoted verbatim from source in this pass; README confirms the method name and purpose. Deeper security semantics are deliberately out of scope (assigned to another agent).

---

## Summary notes for the report writer
- Two distinct API families to keep separate: (1) **NimBLE-Arduino 2.x** — the recommended standalone library, `NimBLEDevice.h`, `NIMBLE_PROPERTY::`, callbacks take `NimBLEConnInfo`, `subscribe()`, vectors, ms scan durations, auto-CCCD. (2) **Bundled `libraries/BLE` v3.3.12** — ships with arduino-esp32 3.x, `BLEDevice.h`, `BLECharacteristic::PROPERTY_*`, `BLE2902` for CCCD (Bluedroid path only), `BLESecurity`, seconds scan durations. On non-ESP32 SoCs the bundled lib is itself NimBLE-backed, and Bluedroid is being removed in core 4.0.0.
- The bundled library's own docs explicitly point serious users to NimBLE-Arduino for "a more customizable and feature-rich implementation."
- All snippets above are reproduced from the cited example/source files; where a WebFetch summarized rather than returned raw text, method names are quoted from that summary and cross-checked against source headers where possible.
