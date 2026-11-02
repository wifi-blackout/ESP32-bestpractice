# ESP32 Bluetooth HID / Computer-Input-Device Projects

Scope: open-source GitHub projects and libraries for ESP32 acting as (or hosting) Bluetooth
HID computer input devices — keyboards, mice, trackpads, gamepads, presenters, macropads,
media remotes, knobs, accessibility inputs, and HID hosts/bridges. Emphasis on newer SoCs
(S3, C3, C6) and novel implementations. Star counts / metadata gathered via `gh api` and
`gh search` on 2026-09-19; marked unverified where not directly confirmed. Architectural /
educational framing only.

---

## KQ1: HID peripheral libraries (keyboard / mouse / combo) — stack, maintenance, HID-over-GATT pattern

### Takeaway
The Arduino-ecosystem "big three" (T-vK ESP32-BLE-Keyboard, T-vK ESP32-BLE-Mouse,
lemmingDev ESP32-BLE-Gamepad) plus ESP32-BLE-Combo forks dominate. All implement the
HID-over-GATT (HOGP) pattern: a 0x1812 HID service carrying a Report Map descriptor plus
input/output report characteristics, a battery service (0x180F), and notifications on input
reports. The ecosystem is mid-migration from Bluedroid to NimBLE for RAM/flash savings; the
gamepad library has already made NimBLE mandatory.

### Cited Findings
- **T-vK/ESP32-BLE-Keyboard** — ~3,155 stars (`gh api`, 2026-09-19). Arduino IDE library.
  Supports both Bluedroid (default) and NimBLE; NimBLE is enabled by uncommenting the first
  line in `BleKeyboard.h` (or via a PlatformIO build flag). NimBLE mode saves ~415 KB flash
  and frees ~117 KB more heap at runtime. Exposes `press()/release()/write()/print()`. README
  notes macOS/iOS support is "not stable, some people have issues, doesn't work with old
  devices." Shows ~241 open issues / 27 PRs — heavy community engagement but the original repo
  is widely reported as slow-moving. — [T-vK/ESP32-BLE-Keyboard](https://github.com/T-vK/ESP32-BLE-Keyboard); [NimBLE config issue #258](https://github.com/T-vK/ESP32-BLE-Keyboard/issues/258)
- **T-vK/ESP32-BLE-Mouse** — ~1,025 stars. Companion mouse library, same HOGP pattern and
  Bluedroid/NimBLE toggle. — [T-vK/ESP32-BLE-Mouse](https://github.com/T-vK/ESP32-BLE-Mouse)
- **NimBLE-Arduino (h2zero)** — ~1,124 stars. The underlying NimBLE C++ wrapper most forks
  depend on; provides `NimBLEHIDDevice`. In v2.0.1+ the API was renamed: `reportMap`→
  `setReportMap`, `inputReport`→`getInputReport`, `featureReport`→`getFeatureReport`,
  `hidService`→`getHidService` — a breaking change that stale keyboard/mouse forks trip over.
  — [NimBLEHIDDevice class ref](https://h2zero.github.io/NimBLE-Arduino/class_nim_b_l_e_h_i_d_device.html); [NimBLE-Arduino changelog](https://h2zero.github.io/NimBLE-Arduino/md__2github_2workspace_2_c_h_a_n_g_e_l_o_g.html)
- **wakwak-koba/ESP32-NimBLE-Keyboard** — ~56 stars. A NimBLE-native drop-in fork of the T-vK
  keyboard for lower memory footprint. — [wakwak-koba/ESP32-NimBLE-Keyboard](https://github.com/wakwak-koba/ESP32-NimBLE-Keyboard)
- **sakul-the-one/sakuls-ESP32-BLE-Keyboard** — ~8 stars, last pushed 2026-04-14. A more
  actively maintained T-vK fork "updated to [core] 3.x" to keep compatibility with newer
  ESP32 Arduino cores. — [gh api metadata]
- **oden-umaru/ESP32C3-BLE-Keyboard** — ~20 stars (last pushed 2023-07). C3-specific port of
  the keyboard library. — [gh api metadata]
- **ESP32-BLE-Combo** — no single canonical repo; the name is a family of forks combining
  keyboard+mouse on one HID device. Active forks include **BlynkGO/ESP32-BLE-Combo** (~40),
  **ixysoft/ESP32-BLE-Combo** (~14, Chinese-language "蓝牙键鼠库"), **Cemu0/ESP32-BLE-Combo**
  (~7). **blackketter/ESP32-BLE-Combo** = ~147 stars. — [gh search repos "ESP32-BLE-Combo"]
- **Official Bluedroid peripheral pattern** — ESP-IDF ships `examples/bluetooth/esp_hid_device`
  (generic `esp_hidd_*` API, transport-agnostic) and the lower-level
  `examples/bluetooth/bluedroid/ble/ble_hid_device_demo`. Canonical HID service structure:
  HID Information char, Report Map char, Report chars (Mouse/Keyboard/Consumer), and HID
  Control Point char; init via `esp_hidd_dev_init(&ble_hid_config, ESP_HID_TRANSPORT_BLE,
  callback, &dev)`. — [esp_hid_device_main.c](https://github.com/espressif/esp-idf/blob/master/examples/bluetooth/esp_hid_device/main/esp_hid_device_main.c); [ble_hidd_demo_main.c](https://github.com/espressif/esp-idf/blob/master/examples/bluetooth/bluedroid/ble/ble_hid_device_demo/main/ble_hidd_demo_main.c)

### Canonical HOGP report-map + createHIDDevice pattern (NimBLE-Arduino, educational)
1. `NimBLEDevice::init(name)` → `NimBLEServer* s = createServer()`.
2. `NimBLEHIDDevice* hid = new NimBLEHIDDevice(s)`.
3. `hid->setManufacturer(...)`, `hid->setPnp(...)`, `hid->setHidInfo(0x00, 0x01)`.
4. `hid->setReportMap((uint8_t*)reportMap, sizeof(reportMap))` — the USB HID report
   descriptor (usage page/collection, report IDs, input/output/feature items).
5. `NimBLECharacteristic* input = hid->getInputReport(reportId)` (NOTIFY);
   `hid->getOutputReport(reportId)` for keyboard LEDs.
6. `hid->startServices()`; battery via `hid->setBatteryLevel(n)` (service 0x180F).
7. Advertise with HID appearance and the 0x1812 service UUID; on key event set the report
   bytes on `input` and call `notify()`.
(Method names above are v2.0.1+; older code uses `inputReport()/reportMap()/startServices()`.)

### Inferences
- The whole Arduino HID ecosystem is a thin wrapper over one HOGP pattern; the differentiator
  between libraries is stack (Bluedroid vs NimBLE) and how current the report-map/API calls
  are versus the fast-moving ESP32 Arduino core and NimBLE-Arduino 2.x rename.
- Fork proliferation (many ESP32-BLE-Combo repos with single/double-digit stars) signals the
  originals are maintenance-lagging, pushing users to patch locally.

### Gaps
- Exact latest release version/date of the T-vK keyboard could not be pulled cleanly from the
  releases page in this pass (SourceForge mirror shows historical 0.3.0).

---

## KQ2: Gamepad novelty — Xbox/PS/Switch emulation, multi-axis/many-button

### Takeaway
lemmingDev/ESP32-BLE-Gamepad is the reference project and is unusually feature-rich: since v3
it is NimBLE-only, CI-tested on ESP32/S3/C3/C6, and offers three emulation profiles including
true XInput (Xbox) and SDL3-native (SInput) modes, plus a generic mode with up to 128 buttons.

### Cited Findings
- **lemmingDev/ESP32-BLE-Gamepad** — ~1,585 stars, 259 forks, 527 commits. Since v3 uses
  **NimBLE** (replacing default Bluedroid BLE). CI-tested on ESP32, ESP32-S3, ESP32-C3,
  ESP32-C6 (C2/H2 "likely work"; plain S2 has no Bluetooth). — [lemmingDev/ESP32-BLE-Gamepad](https://github.com/lemmingDev/ESP32-BLE-Gamepad)
- Three emulation profiles: (1) **Generic HID** — up to 128 buttons, 2 configurable axes,
  dual analog triggers, up to 4 hat switches; (2) **SInput** — SDL3-native, advertises a
  Raspberry Pi Pico VID/PID, up to 25 buttons + dual sticks + IMU + dual touchpads;
  (3) **XInput** — Xbox emulation (Series X or One S variants), 11 standard Xbox buttons +
  rumble motors. **PlayStation and Switch Pro emulation are NOT supported** by this library.
  — [lemmingDev/ESP32-BLE-Gamepad](https://github.com/lemmingDev/ESP32-BLE-Gamepad)
- Switch Pro Controller emulation is instead done in the HID-host/bridge project
  finger563/esp-usb-ble-hid via `espp::SwitchPro` over USB (see KQ3). — [finger563/esp-usb-ble-hid](https://github.com/finger563/esp-usb-ble-hid)

### Inferences
- The novelty in 2026 gamepad work is less about button counts and more about protocol
  fidelity: SDL3-native (SInput) advertising real VID/PID and XInput mode indicate the field
  has moved toward being recognized as a specific console/PC controller class, not a generic
  HID joystick.

### Gaps
- No high-quality open project found that emulates a genuine DualSense/DualShock over BLE at
  the peripheral level (contradicting fidelity claims would require the console's crypto
  handshake, which these projects do not implement).

---

## KQ3: HID host (ESP32 as BLE/BT HID HOST) and BT-HID ↔ USB/serial bridges

### Takeaway
HID host is the more novel and less crowded space. The canonical reference is ESP-IDF's
`esp_hid_host` example (generic `esp_hidh_*` API over Bluedroid). The standout community
project is finger563/esp-usb-ble-hid — a BLE-central-to-USB-device bridge on the S3 that
reads a real Xbox BLE controller and re-presents it as a Switch Pro controller over USB.

### Cited Findings
- **ESP-IDF `esp_hid_host` example** — demonstrates a Bluetooth Classic, BLE, or dual-mode
  HID host that scans, connects to the most recently discovered HID device, dumps HID info,
  and receives input. Uses generic `esp_hid` APIs built on the Bluetooth HID APIs.
  `esp_hidh_dev_open()` takes the device address, transport type, and (for BLE) address type;
  Classic host init via `esp_bt_hid_host_init()` after `esp_bluedroid_enable()`. — [ESP-IDF esp_hid_host example](https://github.com/espressif/esp-idf/tree/master/examples/bluetooth/esp_hid_host); [esp_hidh API docs](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_hidh.html)
- **finger563/esp-usb-ble-hid** — ~20 stars, actively maintained (last pushed 2026-09-18).
  Architecture: BLE HID **central** ── notify ──▶ Xbox report parser ──▶ GamepadInputs ──▶
  `espp::SwitchPro` ──▶ `espp::UsbDevice` (composite). Framework **ESP-IDF v6.1**; deps
  **esp-nimble-cpp** (BLE), **esp_tinyusb/TinyUSB** (USB device), and **espp** components
  (switch_pro, usb_device, ota, dispatcher). Target board **LilyGo T-Dongle-S3** (has screen);
  alt **Adafruit QT Py ESP32-S3**. Bonds up to 5 controllers with auto-reconnect; browser
  config + WebUSB firmware update + crash-dump analysis over a single USB connection. Lets you
  use an Xbox Wireless Controller on a Nintendo Switch driverless. — [finger563/esp-usb-ble-hid](https://github.com/finger563/esp-usb-ble-hid)
- **asterics/esp32_mouse_keyboard** — ~902 stars. BLE HID **peripheral** with a UART/serial
  "AT command"-style API (`$`-prefixed: `$ID`, `$GP` list pairings, `$SW` switch device,
  `$PM` pairing mode), Adafruit-EZKey-compatible. Bluedroid/`esp_hidd`, tested on ESP-IDF
  release/v5.0. This is the serial-bridge pattern (external MCU drives HID over UART). — [asterics/esp32_mouse_keyboard](https://github.com/asterics/esp32_mouse_keyboard)
- **rtek1000/ESP32-S3_USB_Host_HID_Keyboard** — ~8 stars. ESP32-S3 as a **USB host** reading
  a mini keyboard with built-in touchpad (USB-HID host, not BT), useful as the front end of a
  USB-HID ↔ BLE-HID bridge. — [gh api metadata]

### Inferences
- The `esp_hidh_*` (host) API is the natural building block for BT-keyboard/mouse-to-serial
  or -to-USB bridges, but few polished repos exist — this remains a genuinely novel niche.
- The S3's native USB is what unlocks the most interesting bridges (BLE-central-in / USB-device-out),
  since it can be a real USB HID device to the downstream host while acting as BLE central upstream.

### Gaps
- Did not locate a widely used, well-starred general-purpose "BT-HID keyboard → USB-HID
  passthrough" library (as opposed to gamepad-specific finger563 or accessibility-specific
  asterics). May not exist as a mature standalone lib.

---

## KQ4: Dual-mode / USB combos on the S3 (TinyUSB USB-HID alongside BLE-HID)

### Takeaway
The ESP32-S3's native USB OTG changes the design: projects pair TinyUSB (USB-HID device) with
NimBLE (BLE-HID) so one board is both a USB and Bluetooth keyboard/mouse. Several small-to-mid
repos demonstrate this; hhuysqt/esp32s3-keyboard is the most complete open example.

### Cited Findings
- **hhuysqt/esp32s3-keyboard** — ~165 stars (last pushed 2023-02). USB/BLE keyboard driver on
  ESP32-S3-WROOM-1: keyboard + LED, mouse (trackpoint), Fn consumer/multimedia keys, both USB
  and BLE connection. — [hhuysqt/esp32s3-keyboard](https://github.com/hhuysqt/esp32s3-keyboard)
- **ChandimaJayaneththi/ESP32-USB-HID-Keyboard-Series** — ESP32-S3 USB HID keyboard via
  TinyUSB + ESP-IDF: basic HID, advanced modifier handling, and a WebApp → WebSocket → USB
  keystroke workflow. Explicitly "for learning and experimentation only." — [ChandimaJayaneththi/ESP32-USB-HID-Keyboard-Series](https://github.com/ChandimaJayaneththi/ESP32-USB-HID-Keyboard-Series)
- **AndreCouture/Tiny-ESP32-S3-USB-HID** — ~24 stars. Waveshare ESP32-S3 Zero as a USB HID;
  described as a BLE-to-USB bridge (send keystrokes from BLE to a USB host). — [gh api metadata]
- **mhamidjamil/ESP32-S3_work** — ~10 stars, actively pushed (2026-09-06). Turns S3 into a USB
  HID keyboard driven over WiFi or BLE (type text, run commands, launch apps from a phone/
  browser). Note: input-injection-flavored ("run Windows commands"); treat architecturally. — [gh api metadata]
- **omar-faruk/esp32_ble_kb** — converts a wired USB keyboard into a Bluetooth keyboard using
  an ESP32-S3 (USB host in, BLE HID out). — [WebSearch result]
- **ZMK on ESP32-S3** — only a proof-of-concept; ESP32-S3 can currently talk to the host only
  over Bluetooth because Zephyr v3.6 does not yet support ESP32 USB OTG, so ZMK does not
  consider the S3 a suitable keyboard MCU yet. Community fork **norguhtar/zmk-esp32** exists;
  main **zmkfirmware/zmk** = ~4,270 stars. — [ZMK ESP32-S3 PoC issue #2173](https://github.com/zmkfirmware/zmk/issues/2173); [ZMK Bluetooth docs](https://zmk.dev/docs/features/bluetooth)

### Inferences
- Native USB on the S3 makes the "one firmware, two transports" combo cheap; the design
  pattern is TinyUSB HID descriptor + NimBLE HOGP sharing the same key-scan layer, with a
  runtime switch or simultaneous output.
- Zephyr's incomplete ESP32 USB support is why the mature keyboard-firmware world (ZMK/Zephyr)
  hasn't embraced the S3, leaving Arduino/ESP-IDF + TinyUSB as the practical S3 combo path.

### Gaps
- Whether hhuysqt/esp32s3-keyboard drives USB and BLE simultaneously vs. selectable at boot
  was not confirmed from the repo page.

---

## KQ5: Oddball / novel input devices (knobs, macropads, accessibility, presenters)

### Takeaway
Beyond keyboards/mice, the interesting ESP32 HID work is knob controllers, macropads with
gesture/menu configuration, and assistive-technology inputs (sip-and-puff, strain-gauge
mouthpiece). Newer entries use S3/C3 and even Zephyr for HOGP.

### Cited Findings
- **Biruk-aki/esp32s3-ble-macro-knob** — new (0 stars at survey). ESP32-S3 + **Zephyr RTOS**,
  BLE HID (HOGP) for native volume/scroll/media, "continuous rotary analog control with signal
  conditioning and filtering." Notable for Zephyr-on-S3 HOGP rather than Arduino. — [Biruk-aki/esp32s3-ble-macro-knob](https://github.com/Biruk-aki/esp32s3-ble-macro-knob)
- **ShocKwav3/MultifunctionalKnob** — configurable BLE HID rotary encoder on **ESP32-C3** with
  OLED + on-device menu to switch wheel behavior (scroll/volume/zoom) and button actions
  without reflashing. — [ShocKwav3/MultifunctionalKnob](https://github.com/ShocKwav3/MultifunctionalKnob)
- **rederyk/MacroPad_esp32** — ESP32 macropad with gesture recognition, programmable key
  combos, and WiFi+BLE connectivity. — [rederyk/MacroPad_esp32](https://github.com/rederyk/MacroPad_esp32)
- **asterics/FLipMouse** (~43 stars) + **asterics/esp32_mouse_keyboard** (~902) — assistive
  tech: a mouthpiece joystick moved by very low force (strain gauges) with sip/puff (pressure
  sensor) clicks, presented as mouse/keyboard/joystick HID. FLipMouse v3 uses an Arduino Nano
  RP2040 Connect (RP2040 + ESP32 on one board); the ESP32 firmware provides the BLE HID over
  the serial AT-command API. Developed by the AsTeRICS Academy (UAS Technikum Wien). — [asterics/FLipMouse](https://github.com/asterics/FLipMouse); [Lipmouse | AsTeRICS](https://www.asterics.eu/plugins/sensors/Lipmouse.html); [FLipMouse-esp32 AT command API](https://github.com/asterics/FLipMouse-esp32/blob/master/main/README_AT_command_API.md)
- **Echooff3/ESP32Clicker** — a hardware BLE HID auto-clicker/presenter-style device (built
  because iOS forbids software auto-clickers). Simple presenter/clicker archetype. — [Echooff3/ESP32Clicker](https://github.com/Echooff3/ESP32Clicker)
- **atollis/Trackball** — ESP32-BLE-Combo + PMW3389 optical sensor: a DIY BLE trackball
  (novel pointing device). — [gh search result]

### Inferences
- Config-without-reflash (on-device OLED menus, WebUSB/web config) is a recurring novelty
  theme across knobs, macropads, and the finger563 bridge — a maturity signal.
- Accessibility devices are the most mature "oddball" category because of the long-running
  AsTeRICS project; they reuse the same serial-AT-command HID peripheral firmware.

### Gaps
- Chorded keyboards and foot-pedal HID on ESP32 returned no notable maintained repos in
  `gh search` — appears to be a thin/absent niche as of survey.

---

## KQ6: Common pitfalls (pairing/bonding by OS, report-descriptor correctness, NimBLE vs Bluedroid)

### Takeaway
The recurring documented pitfalls are OS-specific bonding (iOS RPA, Windows 11 encryption
requirement, Android random-address quirks), report-descriptor correctness (media/consumer
descriptor affects OS behavior like the iOS on-screen keyboard), and NimBLE-vs-Bluedroid API
differences — including a confirmed ESP-IDF bug where the NimBLE HID *host* never reads the
Report Map.

### Cited Findings
- **iOS** uses Resolvable Private Addresses (RPA) and changes address; bonds show "Peer
  removed pairing information" and are not re-detected after the address rotates. iOS enforces
  stricter bonding than other OSes. — [espressif/esp-nimble issue #33 (iOS/Android bonding)](https://github.com/espressif/esp-nimble/issues/33)
- **Windows 11** strictly requires BLE keyboards to exchange encrypted passwords (bonding
  keys). A common failure: after reconnect Windows shows CONNECTED but the keyboard stops
  working, requiring re-pair each time. — [T-vK/ESP32-BLE-Keyboard issue #115](https://github.com/T-vK/ESP32-BLE-Keyboard/issues/115); [WebSearch summary]
- **Android** — with random addresses disabled on ESP32, occasional bonding-persistence
  problems; with random addresses enabled, connection can fail entirely. — [espressif/esp-nimble issue #33](https://github.com/espressif/esp-nimble/issues/33)
- **Report descriptor correctness affects OS behavior**: on iOS, an external HID keyboard
  correctly suppresses the on-screen keyboard; removing the media/consumer HID descriptor
  changes that behavior — i.e., descriptor content is load-bearing for OS recognition. — [WebSearch summary]
- **NimBLE vs Bluedroid tradeoff**: NimBLE greatly reduces RAM/flash (T-vK keyboard: ~415 KB
  less flash, ~117 KB more heap; gamepad went NimBLE-only in v3), at the cost of API churn —
  NimBLE-Arduino 2.0.1 renamed HID device methods, breaking older sketches. — [T-vK/ESP32-BLE-Keyboard](https://github.com/T-vK/ESP32-BLE-Keyboard); [NimBLE-Arduino changelog](https://h2zero.github.io/NimBLE-Arduino/md__2github_2workspace_2_c_h_a_n_g_e_l_o_g.html)
- **Confirmed ESP-IDF NimBLE HID-host bug (2025-era)**: the NimBLE HID *host* never reads the
  HID Report Map — Report Map / Report characteristic handling is dead code inside the DIS
  branch of `read_device_services()`. Directly relevant to anyone building a BLE HID host on
  NimBLE. — [espressif/esp-idf issue #19011 (IDFGH-18187)](https://github.com/espressif/esp-idf/issues/19011)
- **NimBLE PnP/manufacturer reporting bug**: `NimBLEHIDDevice` historically did not report PnP
  info and manufacturer string properly. — [NimBLE-Arduino issue #492](https://github.com/h2zero/NimBLE-Arduino/issues/492)

### Inferences
- For cross-OS keyboards/mice, correct bonding + LE Secure Connections and a correct report
  map matter more than raw feature count; iOS RPA handling is the single hardest interop area.
- NimBLE is the default choice for new peripherals (memory), but host-side NimBLE HID on
  ESP-IDF is still buggy (issue #19011), so Bluedroid `esp_hidh_*` remains the safer host path.

### Gaps
- No single authoritative cross-OS compatibility matrix was found; pitfalls are scattered
  across issue trackers and forum threads rather than consolidated documentation.

---

## Summary reference table (repo | ~stars | SoC(s) | stack | role)

- T-vK/ESP32-BLE-Keyboard | ~3155 | ESP32 family | Bluedroid or NimBLE | KB peripheral lib
- T-vK/ESP32-BLE-Mouse | ~1025 | ESP32 family | Bluedroid or NimBLE | mouse peripheral lib
- lemmingDev/ESP32-BLE-Gamepad | ~1585 | ESP32/S3/C3/C6 | NimBLE (v3+) | gamepad (XInput/SInput/generic)
- h2zero/NimBLE-Arduino | ~1124 | ESP32 family | NimBLE | BLE/HOGP stack (NimBLEHIDDevice)
- asterics/esp32_mouse_keyboard | ~902 | ESP32 | Bluedroid esp_hidd | HID peripheral + serial AT API (accessibility)
- hhuysqt/esp32s3-keyboard | ~165 | ESP32-S3 | TinyUSB + BLE | USB+BLE keyboard/trackpoint combo
- blackketter/ESP32-BLE-Combo | ~147 | ESP32 | Bluedroid/NimBLE | KB+mouse combo lib
- wakwak-koba/ESP32-NimBLE-Keyboard | ~56 | ESP32 | NimBLE | NimBLE-native KB fork
- asterics/FLipMouse | ~43 | ESP32 (+RP2040 in v3) | via esp32_mouse_keyboard | sip-and-puff assistive mouse
- BlynkGO/ESP32-BLE-Combo | ~40 | ESP32 | Arduino BLE | KB+mouse combo fork
- AndreCouture/Tiny-ESP32-S3-USB-HID | ~24 | ESP32-S3 | TinyUSB | BLE→USB HID bridge
- finger563/esp-usb-ble-hid | ~20 | ESP32-S3 | esp-nimble-cpp + TinyUSB (IDF v6.1) | BLE-central → USB Switch-Pro bridge (novel, active)
- oden-umaru/ESP32C3-BLE-Keyboard | ~20 | ESP32-C3 | Arduino BLE | C3 KB port
- ESP-IDF esp_hid_host / esp_hid_device examples | (in esp-idf ~19k) | ESP32 family | Bluedroid esp_hidh_/esp_hidd_ | official host + device references
- ShocKwav3/MultifunctionalKnob | new | ESP32-C3 | BLE HID | configurable knob w/ OLED menu
- Biruk-aki/esp32s3-ble-macro-knob | new | ESP32-S3 | Zephyr RTOS, HOGP | media/volume knob

Note: several "novel device" repos (knobs, macropads) were at 0–single-digit stars at survey
(2026-09-19) — recent/low-adoption; included for architectural interest, not popularity.
