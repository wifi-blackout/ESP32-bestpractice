# ESP32 best practices

Source-verified best-practice guides for ESP32 firmware written with the Arduino framework (arduino-esp32 3.3.12, ESP-IDF 5.5), with two companion notes for the ESP8266 (core 3.1.2). Every non-obvious claim is checked against pinned library and core source, or tagged with where it came from.

| Guide | Covers |
|---|---|
| [WiFi best practices](wifi/reports/ESP32%20WiFi%20best%20practices.md) | Event-driven connection, reconnect policy, provisioning, NTP, TLS, enterprise WiFi, band and antenna choice |
| [WiFi errata](wifi/reports/ESP32%20WiFi%20errata.md) | Access-point and router settings that break ESP32 WiFi (UniFi, Cisco/Meraki, Ruckus, Aruba, TP-Link, ASUS, NETGEAR, eero, Google, ISP gateways), and the device-side symptoms that point to each one |
| [ESP8266 WiFi configuration options](wifi/reports/ESP8266%20WiFi%20configuration%20options.md) | Station-side options on ESP8266 core 3.1.2: `persistent`, stored credentials, reconnect, sleep, PHY/hostname, `WiFiMulti`, and a three-stage connect with a recovery updater |
| [pairble provisioning review](wifi/reports/pairble%20provisioning%20review.md) | BLE provisioning from a browser page or App Clip with no app to install (pairble): how the flow works, what to copy, Arduino notes, and a security review with a bug list |
| [Bluetooth best practices](bluetooth/reports/ESP32%20Bluetooth%20best%20practices.md) | Chip and stack choice (NimBLE vs Bluedroid), GATT server and client, pairing, power, WiFi+BLE coexistence, Classic |
| [Bluetooth novel implementations](bluetooth/reports/ESP32%20Bluetooth%20novel%20implementations.md) | Survey of unusual open-source ESP32 Bluetooth projects: audio, HID bridges, Find My interop, mesh, LE Audio |
| [GUI best practices](GUI/reports/ESP32%20GUI%20best%20practices.md) | TFT/AMOLED dashboards with TFT_eSPI and Arduino_GFX: sprites, PSRAM, smooth fonts, redraw-on-change, scrolling graphs, touch confirms, LCD burn-in |
| [ESP8266 small display memory and performance](GUI/reports/ESP8266%20small%20display%20memory%20and%20performance.md) | The no-PSRAM case: a 240x240 panel, a web server and TLS in 80 KB of RAM; redraw on change without a framebuffer, the TLS heap budget and guard, `CertStore`, the IRAM second heap, literals in flash |

**Start with [USAGE.md](USAGE.md).** It explains how the guides are laid out, what the evidence tags mean, and which versions everything is pinned to.

## Status

These guides come from source and documentation research. The field measurements come from one ESP32-S3 project and, for the ESP8266 notes, one ESP8266 project; they are not portable constants. Radio coexistence, battery life and long-outage recovery have not been tested on hardware. Corrections are welcome: open an issue with a primary source or a reproducer. Past corrections are listed in [CHANGELOG.md](CHANGELOG.md).

## License

MIT for the original text and code; see [LICENSE](LICENSE). Quoted third-party material keeps its own terms; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
