# Third-party notices

The guides in this repository quote and link third-party code and documentation. The repository's [MIT license](LICENSE) covers only the original text and code written for it. Quoted material stays under its owner's terms, listed below.

## OhioIoT example repositories (MIT)

The WiFi guide reproduces the `wifi_tools` library and sketch from [OhioIoT-ESP32-WiFi-Examples/Final-Checklist](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist). `wifi/research_notes/ESP32 WiFi best practices/repo_readmes/` contains copies of the README files of these repositories in the same organization:

- [Final-Checklist](https://github.com/OhioIoT-ESP32-WiFi-Examples/Final-Checklist): Copyright (c) 2025 OhioIoT Examples
- [Intro-To-Events](https://github.com/OhioIoT-ESP32-WiFi-Examples/Intro-To-Events), [Reconnect-The-Right-Way](https://github.com/OhioIoT-ESP32-WiFi-Examples/Reconnect-The-Right-Way), [Dont-Upload-Your-Credentials](https://github.com/OhioIoT-ESP32-WiFi-Examples/Dont-Upload-Your-Credentials), [Clock-Your-Connectivity-Check](https://github.com/OhioIoT-ESP32-WiFi-Examples/Clock-Your-Connectivity-Check): Copyright (c) 2025 OhioIoT, LLC

All are distributed under the MIT License:

```
Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Quotations from the Ohio IoT YouTube channel ([@ohioiot](https://www.youtube.com/@ohioiot)) are short excerpts used for commentary, each linked to the video at its timestamp.

## Volos Projects repositories (no license)

The GUI guide and `GUI/research_notes/ESP32 GUI best practices/volos_repos.md` quote short excerpts (3–10 lines each) from [VolosR](https://github.com/VolosR) repositories to illustrate and critique rendering patterns. Those repositories publish no license: checked on 2026-11-01 through the GitHub licence API, all 15 sampled repositories (`serverMonitor`, `spectrum24`, `tDisplayS3WeatherStation`, `TDisplayDashboard`, `CircularDialAMOLED`, `TDisplayAmoled`, `T4AMOLEDui`, `BoatGauges`, `M5Dial`, `desktopGauges`, `TDisplayS3MeterClock`, `Knob18Meters`, `meterClock`, `rssiMonitor`, `WaveShareC6lvglexample`) return no licence, so all rights remain with the author. Each excerpt is short, attributed, and linked to the source file and lines at a pinned commit; it is used for commentary and criticism, not as a substitute for the original. The excerpts are not covered by this repository's MIT license, and you may not reuse them under it. If you are the author and want an excerpt removed, open an issue.

## aronreid/ups-to-esp32 (GPL-3.0-or-later; CERN-OHL-S v2)

[`appliance/reports/ESP32 networked appliance best practices.md`](appliance/reports/ESP32%20networked%20appliance%20best%20practices.md) analyses [aronreid/ups-to-esp32](https://github.com/aronreid/ups-to-esp32) at commit [`5f875f7`](https://github.com/aronreid/ups-to-esp32/tree/5f875f7d2f668cd6eab8013ebcae739b40b007dd) (2026-10-31). Three different sets of terms apply:

- **Firmware**: GPL-3.0-or-later.
- **Rev A hardware** (schematic, layout, bill of materials, case): CERN-OHL-S v2.
- **Rev B hardware**: not published.
- The project name and logo are trademarks and are not covered by either license.

**No firmware or hardware source from this project is reproduced in this repository.** The case study describes the project, quotes short phrases with attribution, and links to files at the pinned commit. GPL-3.0 and CERN-OHL-S v2 material cannot be relicensed under this repository's MIT license, and you may not reuse it under it. The project's own files carry the authoritative notices; start with its [`README.md`](https://github.com/aronreid/ups-to-esp32/blob/5f875f7d2f668cd6eab8013ebcae739b40b007dd/README.md).

The project in turn vendors or depends on other work, including NUT, MicroLink, wireguard-lwip and ESP-IDF. Those relationships are documented in the project itself and are not restated here as license conclusions.

## NerdMiner_v2 (MIT)

[`debugging/reports/ESP32 crash capture and debugging practices.md`](debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md) and [`power/reports/ESP32 battery and power practices.md`](power/reports/ESP32%20battery%20and%20power%20practices.md) come from a fork of [BitMaker-hub/NerdMiner_v2](https://github.com/BitMaker-hub/NerdMiner_v2), Copyright (c) 2023 Bitmaker, MIT License (the same permission notice as above). The guide describes the upstream firmware's behaviour (its watchdog calls, its read of the coredump partition offset) and reproduces no upstream code. The reference implementations they show (reset log, crash-test and coredump console commands, the post-build ELF archive, the cooperative crypto-lock release, the battery sampler and low-battery shutdown) is the fork author's own addition and is covered by this repository's MIT license; the one line elided as "hash one nonce" is upstream's.

## Browser flasher (`tools/web-flasher`)

`tools/web-flasher/web-flasher.html` is a build output that contains [espressif/esptool-js](https://github.com/espressif/esptool-js) 0.7.1 (Apache-2.0, Copyright Espressif Systems, unmodified), the flasher stub binaries that package ships (Apache-2.0 or MIT by the README beside them in esptool-js at tag v0.7.1; copied there from esp-flasher-stub v1.2.2, where their sources are; the ESP8266 stub contains miniz 2.1.0, MIT, Copyright RAD Game Tools and Valve Software, Rich Geldreich and Tenacious Software LLC), [nodeca/pako](https://github.com/nodeca/pako) 2.1.0 (MIT and Zlib) and [hughsk/atob-lite](https://github.com/hughsk/atob-lite) 2.0.0 (MIT). The licence texts are in [`tools/web-flasher/LICENSES/`](tools/web-flasher/LICENSES/README.md) and are embedded at the end of the built file.

`tools/web-flasher/test/fixtures/nvs/` holds NVS test images from [espressif/esp-idf](https://github.com/espressif/esp-idf) (Apache-2.0, Copyright Espressif Systems; licence text in `tools/web-flasher/LICENSES/esptool-js-Apache-2.0.txt`, the same Apache-2.0 text). Changes made here: `two_namespaces.bin` and `multipage_blob.bin` are IDF's encrypted images decrypted with IDF's published test keys; the others are copied unchanged. `basic.csv` and `two_namespaces.csv` are IDF's generator inputs; `multipage_blob.csv` and `legacy_blob.csv` were written for this repository from the values IDF's own test asserts (see `regenerate.sh` there). The images under `test/fixtures/fs/` were generated for this repository with the tools named in `regenerate.sh`. No code was taken from the other flashers that were read while designing it.

## Libraries and frameworks quoted for reference

Short excerpts, API signatures and line-referenced links come from the following projects. Each remains under its own license:

| Project | License |
|---|---|
| [espressif/arduino-esp32](https://github.com/espressif/arduino-esp32) | LGPL-2.1 |
| [espressif/esp-idf](https://github.com/espressif/esp-idf) | Apache-2.0 |
| [h2zero/NimBLE-Arduino](https://github.com/h2zero/NimBLE-Arduino) | Apache-2.0 |
| [Bodmer/TFT_eSPI](https://github.com/Bodmer/TFT_eSPI) | Mixed FreeBSD/MIT; see its `license.txt` |
| [moononournation/Arduino_GFX](https://github.com/moononournation/Arduino_GFX) | BSD (Adafruit GFX-derived); see its `LICENSE` |
| [meshtastic/firmware](https://github.com/meshtastic/firmware) | GPL-3.0 (described, not reproduced) |
| [networkupstools/nut](https://github.com/networkupstools/nut) | GPL-2.0-or-later, with per-file exceptions listed in its `COPYING` (protocol described, no code reproduced) |
| [espressif/esp-coredump](https://github.com/espressif/esp-coredump) | Apache-2.0 (host tool, invoked, not reproduced) |
| [Xinyuan-LilyGO/T-Display-S3](https://github.com/Xinyuan-LilyGO/T-Display-S3), [LilyGo-AMOLED-Series](https://github.com/Xinyuan-LilyGO/LilyGo-AMOLED-Series), [LilyGoLib](https://github.com/Xinyuan-LilyGO/LilyGoLib), [LilyGo-Display-IDF](https://github.com/Xinyuan-LilyGO/LilyGo-Display-IDF) | MIT (READMEs and FAQs described and linked; a two-line GPIO15 snippet from the FAQ is quoted) |
| [Xinyuan-LilyGO/lilygo_device_driver](https://github.com/Xinyuan-LilyGO/lilygo_device_driver), [lilygo_device_driver_example](https://github.com/Xinyuan-LilyGO/lilygo_device_driver_example), [Llgok/cpp_bus_driver](https://github.com/Llgok/cpp_bus_driver) | GPL-3.0 (described and linked, no code reproduced) |
| [Xinyuan-LilyGO/LilyGo-LoRa-Series](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series) | No licence file at the commit read (pin table and notes described and linked; one sentence from a source comment and one from the hardware page quoted) |
| [Xinyuan-LilyGO/T-Dongle-ESP32S2](https://github.com/Xinyuan-LilyGO/T-Dongle-ESP32S2) | MIT (schematic, factory sketch, README and issues described and linked; one loop condition from the sketch is quoted; the firmware image is not redistributed) |
| [m5stack/M5Unified](https://github.com/m5stack/M5Unified), [m5stack/M5GFX](https://github.com/m5stack/M5GFX) | MIT (M5GFX bundles LovyanGFX, FreeBSD); described and linked |
| [olikraus/u8g2](https://github.com/olikraus/u8g2) | BSD 2-Clause, fonts under their own licences; see its `LICENSE` (a build dependency of `board/c3_oled042_test`, fetched by PlatformIO and not included here; one driver file described and linked) |
| [espressif/esp-bsp](https://github.com/espressif/esp-bsp) | Apache-2.0 per component; described and linked |
| [waveshareteam](https://github.com/waveshareteam) board repositories (ESP32-S3-Touch-AMOLED-2.06, ESP32-P4-Platform, ESP32-display-support) | Apache-2.0; described and linked |
| [adafruit/Adafruit-GFX-Library](https://github.com/adafruit/Adafruit-GFX-Library), [Adafruit_ILI9341](https://github.com/adafruit/Adafruit_ILI9341) | BSD / MIT; described and linked |
| [Seeed-Studio/Seeed_Arduino_RoundDisplay](https://github.com/Seeed-Studio/Seeed_Arduino_RoundDisplay) | MIT; described and linked |
| [DFRobot/DFRobot_GDL](https://github.com/DFRobot/DFRobot_GDL) | MIT; described and linked |
| [sparkfun/SparkFun_Thing_Plus_ESP32-S3](https://github.com/sparkfun/SparkFun_Thing_Plus_ESP32-S3) | CC BY-SA 4.0 hardware, MIT code; described and linked |
| [witnessmenow/ESP32-Cheap-Yellow-Display](https://github.com/witnessmenow/ESP32-Cheap-Yellow-Display) | MIT; described and linked, no `User_Setup.h` or example code reproduced |
| [s60sc/ESP32-CAM_MJPEG2SD](https://github.com/s60sc/ESP32-CAM_MJPEG2SD) | AGPL-3.0; described and linked, pin values quoted as facts, no code reproduced |
| [rzeldent/esp32cam-rtsp](https://github.com/rzeldent/esp32cam-rtsp), [luc-github/ESP3D](https://github.com/luc-github/ESP3D) | GPL-3.0; described and linked, no code reproduced |
| [rjsachse/ESP32-RTSPServer](https://github.com/rjsachse/ESP32-RTSPServer), [nopnop2002/esp-idf-*-camera](https://github.com/nopnop2002), [cnadler86/micropython-camera-API](https://github.com/cnadler86/micropython-camera-API) | MIT (esp-idf-mqtt-camera has no licence file); described and linked |
| [espressif/esp32-camera](https://github.com/espressif/esp32-camera) | Apache-2.0; README guidance quoted in short phrases |
| [rzeldent/esp32-smartdisplay](https://github.com/rzeldent/esp32-smartdisplay), [platformio-espressif32-sunton](https://github.com/rzeldent/platformio-espressif32-sunton), [esp32-smartdisplay-demo](https://github.com/rzeldent/esp32-smartdisplay-demo) | GPL-3.0; described and linked, no code reproduced |
| [espressif/esptool](https://github.com/espressif/esptool) | GPL-2.0 (host tool, invoked, not reproduced) |

Product names and trademarks belong to their owners.
