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

Product names and trademarks belong to their owners.
