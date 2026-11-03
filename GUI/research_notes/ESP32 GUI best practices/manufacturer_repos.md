# Board manufacturers' GitHub repositories: verification and display-bring-up guidance

Research note for the GUI guide's Practice 15 and its display-type router. Starting point: a third-party "ESP32 Development Board Manufacturers" directory (November 2026) that lists seven manufacturers, Espressif and two independent collections. Every repository it names was checked through the GitHub API on 2026-11-03, and each manufacturer's display-relevant repositories were read for bring-up guidance. All commits named below are the `HEAD` of the default branch on that date.

Tags as in the GUI guide: (d) vendor documentation, read on the date given; (s) read in library or core source at a pinned commit.

## 1. Verification of the directory's repositories

| Repository | Exists | Licence | Last push | Stars | Note |
|---|---|---|---|---|---|
| m5stack/M5Unified | yes | MIT | 2026-10-30 | 724 | Arduino and ESP-IDF |
| m5stack/M5GFX | yes | MIT (LovyanGFX inside, FreeBSD) | 2026-10-30 | 388 | |
| m5stack/M5Stack, M5Core2, M5Atom | yes | MIT | 2026-10-29 | 1414 / 293 / 266 | **M5Stack's README is headed "Deprecated, use M5GFX & M5Unified"** |
| m5stack/M5Stack-Avatar | **no (404)** | | | | The project is `meganetaaan/m5stack-avatar` (MIT, 241 stars, last push 2024-09-13) |
| Seeed-Studio/OSHW-XIAO-Series | yes | MIT | 2026-11-03 | 94 | hardware files |
| Seeed-Studio/platform-seeedboards | yes | Apache-2.0 | 2026-10-30 | 41 | |
| Seeed-Studio/Seeed_Arduino_CAN | yes | MIT | 2026-05-26 | 933 | |
| Seeed-Studio/Seeed_Arduino_SSCMA | yes | MIT | 2025-06-06 | 49 | |
| adafruit/Adafruit_CircuitPython_Bundle | yes | MIT | 2026-11-03 | 1009 | |
| adafruit/Adafruit_BusIO | yes | MIT | 2025-09-22 | 386 | |
| adafruit/Adafruit-GFX-Library | yes | BSD (`license.txt`) | 2026-11-03 | 2866 | |
| adafruit/Adafruit_NeoPixel | yes | LGPL-3.0 | 2026-05-12 | 3431 | |
| adafruit/Adafruit_TinyUSB_Arduino | yes | MIT | 2026-11-03 | 653 | |
| adafruit/awesome-feather | yes | none | 2026-03-27 | 157 | |
| waveshareteam/ESP32-P4-Platform | yes | Apache-2.0 | 2026-08-31 | 70 | ESP-IDF and Arduino examples with CI |
| sparkfun/SparkFun_Thing_Plus_ESP32-S3 | yes | CC BY-SA 4.0 hardware, MIT code | 2024-11-15 | 12 | two years without a push |
| sparkfun/SparkFun_u-blox_GNSS_Arduino_Library | yes | SparkFun dual | 2026-07-15 | 285 | |
| sparkfun/SparkFun_ICM-20948_ArduinoLibrary | yes | SparkFun dual | 2025-05-07 | 209 | |
| Xinyuan-LilyGO/T-Display-S3 | yes | MIT | 2026-10-13 | 1209 | |
| Xinyuan-LilyGO/T-Deck | yes | **no licence file** | 2026-11-03 | 620 | |
| Xinyuan-LilyGO/LilyGo-LoRa-Series | yes | **no licence file** | 2026-10-12 | 1012 | the directory lists it twice, once as "T-Beam" |
| Xinyuan-LilyGO/T-Embed | yes | MIT | 2026-04-27 | 271 | |
| espressif/esp-bsp | yes | Apache-2.0 per component | 2026-10-30 | 471 | |
| espressif/esp-iot-solution | yes | Apache-2.0 | 2026-11-02 | 2724 | |
| espressif/esp-adf | yes | custom (see repo) | 2026-10-29 | 2333 | |
| espressif/esp-iot-bridge | yes | none reported | 2026-11-03 | 241 | |
| espressif/esp-protocols | yes | none reported (per component) | 2026-11-03 | 311 | |
| espressif/esp-matter | yes | Apache-2.0 | 2026-11-03 | 1096 | |
| espressif/esp-rainmaker | yes | Apache-2.0 | 2026-10-12 | 650 | |
| espressif/esp-hosted | yes | custom (see repo) | 2026-09-09 | 1065 | |
| s0lness/awesome-esp32 | yes | CC0-1.0 | 2026-11-03 | 692 | |
| platformio/platform-espressif32 | yes | Apache-2.0 | 2026-10-22 | 1211 | **v8.0.0 (2026-10-19) added Arduino core 3.3.12**; the pioarduino fork (55.03.312-1, 2026-09-22) is no longer the only way to build on the 3.x core with PlatformIO |

Organisation links all resolve: m5stack (392 public repos), Seeed-Studio (510), adafruit (2043), waveshareteam (179), sparkfun (1491), DFRobot (498), Xinyuan-LilyGO (261), espressif (346).

Two corrections to the directory, then: the M5Stack-Avatar URL is wrong, and SparkFun's "ESP32-S3 board hardware and firmware examples" repository is dormant. One omission matters more than either: **espressif/esp-bsp** is in the directory's Espressif table but not in its display recommendations, and it is the one vendor-neutral display bring-up path for ESP-IDF.

## 2. What each manufacturer's repositories say about getting a display up (d)

### M5Stack

- `M5Unified` (`44952cb`): "provides access to the built-in hardware of M5Stack controllers" through one `#include "M5Unified.h"`; LCD, touch, buttons, speaker, microphone, power, IMU and RTC. Requires `M5GFX`. Frameworks: ESP-IDF and Arduino IDE. Supported-device lists per chip: ESP32, S3, C3, C5, C6, H2, P4. Its examples folder has a `Displays` sketch that prints on each supported display, the natural first flash.
- `M5GFX` (`7cb26b4`): LovyanGFX-based; supports Core/Core2/CoreS3, StickC family, Paper, Tough, AtomS3, Dial, DinMeter, Cardputer, Tab5 and the Unit displays. Its README's one technical note is about using arduino-esp32 as an ESP-IDF component: the library links the Arduino component automatically so both sides see the same class layout, and `M5GFX_ARDUINO_COMPONENT` overrides the name.
- The older per-device libraries (`M5Stack`, `M5Core2`, `M5Atom`) are the ones most tutorials still cite; `M5Stack`'s README now opens with a deprecation notice pointing at M5GFX and M5Unified.
- On ESP-IDF, esp-bsp carries BSPs for M5Stack Core, Core2, CoreS3, Dial, AtomS3 and Tab5 (see Espressif below).

### Waveshare

- One repository per board, named after the product (`ESP32-S3-Touch-AMOLED-2.06`, `-1.75C`, `-1.8`, `-2.16`, `ESP32-S3-Touch-LCD-4`, `-7`, `-1.83`, `ESP32-C6-Touch-AMOLED-2.06`, the `ESP32-P4-WIFI6-Touch-LCD-*` family, e-paper boards), mostly Apache-2.0, pushed in the last three months.
- `ESP32-S3-Touch-AMOLED-2.06` (`30f3b23`) is the pattern: ESP-IDF examples (6, on v5.5.5 and v6.0.2) and Arduino examples (8, on arduino-esp32 3.3.11), ready-to-flash `*-combined.zip` packages with `flash_combined.sh`, the factory firmware with its source under `examples/factory`, the schematic, and a managed component for the board (`waveshare/esp32_s3_touch_amoled_2_06`). The bring-up step the README gives first is flashing the combined package.
- `ESP32-P4-Platform` (`6f78fa8`): ESP-IDF and Arduino examples with CI for both. Its Arduino guide pins core 3.3.11, `ESP32P4 Dev Module`, PSRAM on, the `3MB APP/9.9MB FATFS` scheme, and a `ChipVariant` that must match the silicon revision: `postv3` (v3.00+, 400 MHz) or `prev3` (v1.3 and earlier, 360 MHz), with the warning that outputs from the two cannot be mixed and that a successful compile "does not prove the connected board or peripherals are electrically compatible". Each CI build packages its segments with a manifest, offsets and SHA-256 sums.
- `ESP32-display-support` (`c784f6c`, 2025-09-27) is the index of display products and their code; `Waveshare-ESP32-components` (`23a6012`) holds the component-registry sources. Product wikis carry the configuration detail.

### Espressif (esp-bsp)

- `esp-bsp` (`67f41a1`): board support packages in C with one API for Espressif and M5Stack boards; ESP-IDF 5.2 to 6.1. Thirty BSPs listed (including ESP-BOX-3, ESP32-S3-LCD-EV-Board, ESP32-P4 Function EV Board, ESP32-C3-LCDKit, M5Stack Core/Core2/CoreS3/Dial/AtomS3/Tab5) plus a **Generic BSP** configured from `menuconfig` for st7789, ili9341 and gc9a01 panels and tt21100, gt1151, gt911, cst816s and ft5x06 touch controllers, "with an easy path to migrate to custom hardware".
- Every BSP defines `BSP_CAPS_*` capability macros and `BSP_LCD_*`, `BSP_I2C_*` pin macros, so application code can be compiled for several boards. `esp_lvgl_port` is the LVGL integration; `docu/LCD.md` lists the LCD drivers.
- The `display` example (Espressif logo plus a label through LVGL) builds for 21 boards with one command, `idf.py -D SDKCONFIG_DEFAULTS=sdkconfig.bsp.{board} flash monitor`, and is also available through ESP Launchpad in a browser. That is the ESP-IDF equivalent of "run the vendor demo first".

### Adafruit

- Board definitions for the Feather ESP32 V2/S2/S3 (plain, TFT, Reverse TFT), QT Py, Metro, MatrixPortal, Qualia S3 RGB-666 and others are in arduino-esp32 itself (25 `adafruit_*` variants at 3.3.12, `94afccf`), so the pin map comes from the core.
- Display code is `Adafruit-GFX-Library` (`95e0b5c`, BSD) plus a per-controller driver (`Adafruit_ILI9341` `1871d95`, MIT; ST7789 for the TFT Feathers). The learn.adafruit.com guide for each board is the vendor example; GitHub holds the PCB files per board (`Adafruit-ESP32-S3-TFT-Feather-PCB` and so on).

### Seeed Studio

- XIAO ESP32-C3/C5/C6/S3 board definitions are in arduino-esp32 (5 `XIAO_*` variants at 3.3.12); `platform-seeedboards` is their PlatformIO platform; `OSHW-XIAO-Series` has the hardware files.
- The display product is the Round Display for XIAO. `Seeed_Arduino_RoundDisplay` (`e811877`, MIT) is LVGL on TFT_eSPI or Arduino_GFX; its README's bring-up is "run the `HardTest` example", with two setup traps: with TFT_eSPI you must switch `User_Setup_Select.h` to `Setup66_Seeed_XIAO_RoundDisplay.h`, and `lv_conf.h` must be copied into the Arduino libraries directory. The wiki source is `wiki-documents` (GPL-3.0).

### DFRobot

- FireBeetle 2 (ESP32-E, S3, C5, C6, P4), Beetle and Romeo variants are in arduino-esp32 (10 `dfrobot_*` variants). `DFRobot_GDL` (`bf7d0c4`, MIT) is their display framework: Adafruit-GFX-style primitives, BMP/JPEG, built-in fonts, touch and UI widgets for their own LCD, e-ink and monochrome modules. The old `FireBeetle-ESP32` repository (2019) is historical.

### SparkFun

- Thing Plus ESP32-S3/C6/C5 and the Qwiic Pocket are in arduino-esp32 (7 `sparkfun_*` variants). The board repositories are hardware files (CC BY-SA 4.0) with example code (MIT); the S3 one has not been pushed since 2024-11-15. No display products; SparkFun matters for Qwiic sensor libraries, not for this guide.

### LilyGO

Covered in `../../reports/ESP32 GUI best practices.md` Practice 15 (T-Display-S3, AMOLED series, LilyGoLib, LilyGo-Display-IDF, lilygo_device_driver, LILYGO-Spark). 11 `lilygo_*` variants in arduino-esp32 3.3.12.

## 3. Cross-manufacturer facts worth a line in the guide

- **arduino-esp32 3.3.12 ships 118 vendor board variants** across Adafruit (25), DFRobot (10), LilyGO (11), M5Stack (26), Seeed XIAO (5), SparkFun (7) and Waveshare (33) (s, `variants/` at `94afccf`). Start a pin map from the variant's `pins_arduino.h`, not from a forum post.
- **Vendor examples pin the core they were tested on** (Waveshare 3.3.11, LilyGO AMOLED "2.0.16 or later", T-Display-S3 2.0.14) and sometimes a silicon revision (Waveshare P4 `ChipVariant`). Record the pin with the first working flash.
- **Ready-to-flash factory firmware is the common last resort**: LilyGO `firmware/`, Waveshare `*-combined.zip` and `FactoryOnly` images, esp-bsp through ESP Launchpad, M5Stack's per-product user demos.
- **PlatformIO**: the official `platform-espressif32` v8.0.0 (2026-10-19) supports Arduino core 3.3.12 on ESP-IDF 5.5.5; the pioarduino fork that UI-mon and the GUI guide's measurements used is no longer the only route. The `memory_type = qio_opi` gotcha is about board definitions, not the platform, and still applies.

## 4. Cheap Yellow Display (checked 2026-11-03)

A second third-party report listed 15 CYD repositories. All exist and the star counts were close; most are applications built on the board rather than bring-up material, so only the four that matter for getting a board working are read here (d).

- **witnessmenow/ESP32-Cheap-Yellow-Display** (`0564a14`, MIT, 4592 stars, last push 2026-09-18): the community hub for the Sunton ESP32-2432S028R. `cyd.md` says what counts as a CYD (the model number printed on the back, beside the speaker connector) and documents the two-USB-port board, whose colours are inverted and whose gamma needs a two-step `GAMMASET`; `TROUBLESHOOTING.md` opens with "first, make sure it's a CYD", then web-flash a known project before suspecting your own code, warns that display, touch and SD cannot all have hardware SPI, that IO21 is the backlight, and gives the EN-capacitor fix (0.1 µF to 1–10 µF) for esptool's "wrong boot mode 0x13"; `PINS.md` lists the three usable GPIOs (35 input-only, 22, 27) and the connectors; `SETUP.md` is the TFT_eSPI `User_Setup.h` copy; `Examples/Basics` 1 to 8 step through hello world, touch, SD, backlight, LDR, LED, radio and buttons; `Variants/` holds PlatformIO configs for look-alike boards that are not CYDs.
- **rzeldent/esp32-smartdisplay** (`38e9eba`, GPL-3.0, 706 stars, last push 2026-10-31): a PlatformIO library giving LVGL 9 display, touch and rotation on `esp_lcd` for 11 Sunton boards (1732S019, 2424S012, 2432S022/S024/S028/S032, 3248S035, 4827S043, 4848S040, 8048S050/S070), without TFT_eSPI or LovyanGFX. Its README lists why it exists (too much configuring, no touch, no rotation, no LVGL integration in the vendor examples), pins `LV_CONF_PATH` as an absolute path, and sets `CORE_DEBUG_LEVEL=ARDUHAL_LOG_LEVEL_INFO` in its recommended flags.
- **rzeldent/platformio-espressif32-sunton** (`e49cbfe`, GPL-3.0): board definitions used as a `boards/` submodule, with a table of every Sunton board's USB connector, module, flash, PSRAM, panel and interface. Its ESP32-2432S028R notes name the three variants: original, `v2` (USB-C, different screen init) and `v3` (boxes marked 7789: an ST7789 instead of the ILI9341).
- **rzeldent/esp32-smartdisplay-demo** (`fa80201`, GPL-3.0): the worked PlatformIO project for the library.

Not read: the application repositories in that report (dashboards, printer monitors, Home Assistant screens, radio tools). They are what people build on the board, not how to bring it up.

## Sources

Read 2026-11-03 through the GitHub API; commits are the default-branch `HEAD` on that date.

- M5Unified `44952cb8e4ac88bf04ad23b9dfd6f4b05c788348`: https://github.com/m5stack/M5Unified
- M5GFX `7cb26b44ab31bb41a0a597196dd2c6d868869a21`: https://github.com/m5stack/M5GFX
- M5Stack (deprecation notice): https://github.com/m5stack/M5Stack
- esp-bsp `67f41a169401d1f23e827188dd08fb351cb0febe`: https://github.com/espressif/esp-bsp (README, `docu/how_to_use.md`, `bsp/esp_bsp_generic/README.md`, `examples/display/README.md`)
- Waveshare ESP32-S3-Touch-AMOLED-2.06 `30f3b23b3d4bb38d32f7d0cddffb66759668a855`: https://github.com/waveshareteam/ESP32-S3-Touch-AMOLED-2.06
- Waveshare ESP32-P4-Platform `6f78fa810ec505048c1941e3d09cefc9f29129bd`: https://github.com/waveshareteam/ESP32-P4-Platform (README, `examples/arduino/README.md`)
- Waveshare ESP32-display-support `c784f6cc45b7fa446cef759ff862586e5665d786`: https://github.com/waveshareteam/ESP32-display-support
- Waveshare-ESP32-components `23a6012d5e87d27399cf90fb851cab3689e29159`: https://github.com/waveshareteam/Waveshare-ESP32-components
- Adafruit-GFX-Library `95e0b5c16ee47153a08b93727fc4d7d83b91bd77`: https://github.com/adafruit/Adafruit-GFX-Library; Adafruit_ILI9341 `1871d9597f0d67cd15e3a331b8952c5dd3d3c418`: https://github.com/adafruit/Adafruit_ILI9341
- Seeed_Arduino_RoundDisplay `e811877f5b150981a481c39abd9c7ee0a029cd1c`: https://github.com/Seeed-Studio/Seeed_Arduino_RoundDisplay; OSHW-XIAO-Series `fb563ce52dff3101939ce3cfb62a0e1a94362168`; platform-seeedboards `a6fd41debbbcda13b5340fff50c9092ed3289194`; wiki-documents `a127af984f39238a4e01d3acaa8a2391e53d75bd`
- DFRobot_GDL `bf7d0c40d630abf93bb9b8d21d49f4eda557072d`: https://github.com/DFRobot/DFRobot_GDL
- SparkFun_Thing_Plus_ESP32-S3 `c9fc69fc1d79e1f3e45f7f2e50d5e357b4dd9242`: https://github.com/sparkfun/SparkFun_Thing_Plus_ESP32-S3
- meganetaaan/m5stack-avatar `7a90083edd9bbdc1a52ea13afe4d5c3b7fc7bfa8`: https://github.com/meganetaaan/m5stack-avatar
- s0lness/awesome-esp32 `0d889aa59f714771700d322b8bb1bc64367f232f`: https://github.com/s0lness/awesome-esp32
- platformio/platform-espressif32 v8.0.0 release (2026-10-19): https://github.com/platformio/platform-espressif32/releases/tag/v8.0.0; pioarduino 55.03.312-1: https://github.com/pioarduino/platform-espressif32
- witnessmenow/ESP32-Cheap-Yellow-Display `0564a140c76de76ef34a8b7115044e7c6c852695`: https://github.com/witnessmenow/ESP32-Cheap-Yellow-Display/tree/0564a140c76de76ef34a8b7115044e7c6c852695
- rzeldent/esp32-smartdisplay `38e9ebabe3e4044159c4e95192d432607ed70588`: https://github.com/rzeldent/esp32-smartdisplay/tree/38e9ebabe3e4044159c4e95192d432607ed70588; platformio-espressif32-sunton `e49cbfed45800d22e3d38c3dfd7b4a1e5a3b3e47`: https://github.com/rzeldent/platformio-espressif32-sunton/blob/e49cbfed45800d22e3d38c3dfd7b4a1e5a3b3e47/README.md; esp32-smartdisplay-demo `fa802014e3b9ee4553cb75473d3770af3bea5e4d`: https://github.com/rzeldent/esp32-smartdisplay-demo
- arduino-esp32 3.3.12 `variants/` at `94afccf35fb1e401facddbcf9e13bcf7c76a31d8`: https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/variants
