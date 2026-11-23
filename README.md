# ESP32 best practices

Source-verified best-practice guides for ESP32 firmware, mostly written with the Arduino framework (arduino-esp32 3.3.12, ESP-IDF 5.5), with two companion notes for the ESP8266 (core 3.1.2) and one ESP-IDF appliance case study. Every non-obvious claim is checked against pinned library and core source, or tagged with where it came from.

| Guide | Covers |
|---|---|
| [Board inventory](board/reports/ESP32%20board%20inventory.md) | The step before the routers: the core's own boot report (chip, memory, flash, partitions, board, GPIO table), runtime probes for what it omits (reset reason, security state, capability macros by chip, I2C scan, SD, a real PSRAM test, running image), identifying the board rather than the chip, and a one-screen starting report |
| [ESP32 ADC practices](board/reports/ESP32%20ADC%20practices.md) | Reading analog inputs so the number means something: ADC1 versus ADC2 and the radio, attenuation ranges and errors from the datasheets, eFuse calibration, the capacitor and averaging the datasheet figures assume, pin conflicts, continuous mode and ULP; worked for the ESP32-S3 with a table for the ESP32, S2, C3, C6, H2, C5, C61 and P4 |
| [WiFi best practices](wifi/reports/ESP32%20WiFi%20best%20practices.md) | Event-driven connection, reconnect policy, provisioning, NTP, TLS, enterprise WiFi, band and antenna choice |
| [WiFi errata](wifi/reports/ESP32%20WiFi%20errata.md) | Access-point and router settings that break ESP32 WiFi (UniFi, Cisco/Meraki, Ruckus, Aruba, TP-Link, ASUS, NETGEAR, eero, Google, ISP gateways), and the device-side symptoms that point to each one |
| [ESP8266 WiFi configuration options](wifi/reports/ESP8266%20WiFi%20configuration%20options.md) | Station-side options on ESP8266 core 3.1.2: `persistent`, stored credentials, reconnect, sleep, PHY/hostname, `WiFiMulti`, and a three-stage connect with a recovery updater |
| [pairble provisioning review](wifi/reports/pairble%20provisioning%20review.md) | BLE provisioning from a browser page or App Clip with no app to install (pairble): how the flow works, what to copy, Arduino notes, and a security review with a bug list |
| [Bluetooth best practices](bluetooth/reports/ESP32%20Bluetooth%20best%20practices.md) | Chip and stack choice (NimBLE vs Bluedroid), GATT server and client, pairing, power, WiFi+BLE coexistence, Classic |
| [Bluetooth novel implementations](bluetooth/reports/ESP32%20Bluetooth%20novel%20implementations.md) | Survey of unusual open-source ESP32 Bluetooth projects: audio, HID bridges, Find My interop, mesh, LE Audio |
| [GUI best practices](GUI/reports/ESP32%20GUI%20best%20practices.md) | TFT/AMOLED dashboards with TFT_eSPI and Arduino_GFX: sprites, PSRAM, smooth fonts, redraw-on-change, scrolling graphs, touch confirms, LCD burn-in, vendor bring-up before your own UI |
| [ESP8266 small display memory and performance](GUI/reports/ESP8266%20small%20display%20memory%20and%20performance.md) | The no-PSRAM case: a 240x240 panel, a web server and TLS in 80 KB of RAM; redraw on change without a framebuffer, the TLS heap budget and guard, `CertStore`, the IRAM second heap, literals in flash |
| [Networked appliance case study](appliance/reports/ESP32%20networked%20appliance%20best%20practices.md) | An ESP32-S3 UPS bridge in ESP-IDF: staleness and health, USB host recovery, descriptor-driven HID parsing, serving NUT, PSRAM placement for TLS, signed OTA with earned rollback, privacy defaults, board-level lessons, and what changes on Arduino |
| [Camera modules and boards](camera/reports/ESP32%20camera%20best%20practices.md) | Sub-topic: which PSRAM bus the board has and why it sets the frame rate, the driver's buffer and format rules, sensor choice and heat, pin budgets for SD and audio, a router across seven camera projects by job, board identification, and a worked no-name ESP32-S3 camera board |
| [Crash capture and debugging practices](debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md) | Getting from "it reboots" to a symbolized crash: reset-reason ring with a previous-run snapshot, a pinned serial logger, where panic output goes, archiving the exact ELF, which crashes leave a core dump, deliberate crash tests, inherited watchdog settings, cross-core hardware locks, a remote health signal |
| [Battery and power practices](power/reports/ESP32%20battery%20and%20power%20practices.md) | Adding a LiPo to a mains appliance: what the charger and sense circuit really provide (read the schematic), ADC1 reads calibrated against a meter, a cell log on 5-minute boundaries that survives reboots, the USB-serial timeout that stalls firmware once the cable is pulled, and a low-battery cutoff with a save-notify-sleep sequence, timer and button wakes and a resume threshold |

**Start with [USAGE.md](USAGE.md).** It explains how the guides are laid out, what the evidence tags mean, and which versions everything is pinned to.

## Status

These guides come from source and documentation research. The field measurements come from two ESP32-S3 projects (a display dashboard for most guides, a NerdMiner_v2 fork for the debugging and battery guides) and, for the ESP8266 notes, one ESP8266 project; they are not portable constants. The appliance case study reports the UPS project author's measurements and design notes, not measurements made for this repository. Radio coexistence, battery life and long-outage recovery have not been tested on hardware. Corrections are welcome: open an issue with a primary source or a reproducer. Past corrections are listed in [CHANGELOG.md](CHANGELOG.md).

## License

MIT for the original text and code; see [LICENSE](LICENSE). Quoted third-party material keeps its own terms; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
