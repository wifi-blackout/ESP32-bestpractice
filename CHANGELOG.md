# Changelog

Notable changes to the guides, newest first. Each correction was checked against primary sources (pinned library or core source, vendor documentation) before it went in.

## 2026-11-02: Networked appliance case study

- Added `appliance/reports/ESP32 networked appliance best practices.md`, an analysis of `aronreid/ups-to-esp32` at commit `5f875f7` and the transferable practices for turning a USB peripheral into an unattended network appliance: staleness and health, USB host recovery, descriptor-driven HID parsing, serving a standard protocol (NUT), PSRAM placement for TLS, signed OTA with earned rollback, privacy defaults, and board-level lessons.
- Linked the case study from the README and USAGE, and recorded the project's GPL-3.0-or-later firmware and CERN-OHL-S v2 Rev A hardware in `THIRD_PARTY_NOTICES.md` as described, not reproduced. The report is ESP-IDF-focused and includes an explicit Arduino 3.3.12 bridge section.
- No project code was copied: every claim links to the pinned source, and the report states what it did not build or test.

## 2026-11-01: Publication preparation

- Moved the ESP8266 WiFi configuration note from the repository root to `wifi/reports/ESP8266 WiFi configuration options.md`, and linked it from the README and USAGE. It is a separate note from the ESP8266 small-display note, not a duplicate.
- Checked the licences of the 15 VolosR repositories sampled by the GUI research: all report no licence. `THIRD_PARTY_NOTICES.md` records the check and keeps the excerpts as short, attributed quotations for commentary.
- Re-ran the privacy scrub over the publish set: no local paths, e-mail addresses, credentials, private SSIDs or third-party handles remain.

## 2026-10-27: WiFi guide, pairble provisioning flow and its security review

- Part II, "Patterns the original guide omits": new paragraph on pairble (ESP-IDF component with an Arduino build, Apache-2.0, 0.3.0, read at commit 6b7e074): QR code to a Web Bluetooth page on Android or an App Clip on iPhone, protocomm security 1, device-side network list, WPA2 SoftAP fallback with the proof of possession as passphrase, Improv over serial; the three design choices worth copying (stored network kept until the new one works, failure reason from the raw disconnect code, two connection attempts); Arduino specifics (arduino-esp32 3.3, pioarduino, NimBLE-Arduino, Huge APP partition, `WiFi.persistent(false)` overridden, `esp_wifi_stop()` before deep sleep); limits.
- Practice 7 cross-references it (the "install an app" objection to BLE provisioning no longer holds); scenario table and sources updated.
- New sub-topic report, `wifi/reports/pairble provisioning review.md`: the flow, what is worth copying, Arduino specifics and limits, then a read-only security review of the firmware and client, own reading plus two independent model-based reviews reconciled against the source. 33 numbered findings (none high; the medium ones: an unauthenticated BLE connection counts as a phone and knocks a provisioned device offline, 8-character proofs of possession fall to an offline search through the security 1 verifier, the SoftAP API trusts addresses but not Host/Origin and assumes the home LAN is not 192.168.4.0/24, the PoP reaches the setup host on the Android "Open in Chrome" hand-off), rejected external findings with reasons, a list of what was checked and found sound, and suggested issue titles. Raw reviewer outputs in `wifi/research_notes/pairble review/`.
- Not done: no hardware run; the component's host tests were not executed here.

## 2026-10-27: GUI guide, scrolling graphs, touch confirms and LCD burn-in

- Practice 8 corrected: it said to sample the series at each pixel column's time. In UI-mon that made spikes change height from frame to frame ("throb") as the window scrolled, because about 2 s samples slid across a grid moving about 0.97 px/s. Graphs are now drawn through the samples (new Practice 12). The "nice y-axis" rule now points to Practice 12 as well.
- New Practice 12, scrolling graphs:
  - A scale that rises at once and eases down (10 s time constant), and a square-root axis for spiky data, labelled in real units.
  - Why axis choice doesn't change redraw cost on a full-frame panel.
  - Per-frame scratch in PSRAM: as internal statics, about 6 KB of arrays lowered the minimum free heap from 49 to 33 KB next to two TLS sessions (m).
- Practice 9:
  - AXS15231B tap positions, with the report layout from Espressif's `esp_lcd_axs15231b` driver (s). The screen mapping follows the R1 push and is not yet checked on hardware.
  - An on-screen confirm for destructive actions: hold, then tap 1 then 2, at opposite ends of the screen, with stray taps and a 30 s timeout cancelling.
- New Practice 13, LCD image retention, from ESPHome's LVGL cookbook and its `components/lvgl` source at a pinned commit (s): idle backlight-off with wake on touch release, and a nightly "snow" window (four 30-minute sessions, 02:05–02:35 on hours 2–5). Includes an adaptation for full-frame sprite displays. Its cost was measured in UI-mon on 2026-10-30 (snow frame about 17.5 ms + 44 ms push, heap unchanged); the effect on image retention was not.
- New Practice 14: host-tested layout maths, text widths measured with freetype before flashing, and field tips (large must-read text, UTF-8-safe trimming, OTA progress from the callback, WiFi QR codes).
- Tables, checklist, common mistakes, sources and the UI-mon field notes updated.

## 2026-10-27: ESP8266 small display memory and performance (new note)

- New note, `GUI/reports/ESP8266 small display memory and performance.md`: the ESP8266 companion to the GUI guide, for boards with no PSRAM. Redraw on change without a framebuffer (text padding, arcs, a "shown" struct); why `.rodata` is RAM on this chip and how to measure it per object; the TLS heap budget (about 27 KB, with one 16.7 KB block, because Microsoft's endpoints do not negotiate smaller TLS records) and a guard that checks block and total the way BearSSL allocates; `BearSSL::CertStore` in LittleFS instead of a resident `X509List` (7 KB); the IRAM second heap (`PIO_FRAMEWORK_ARDUINO_MMU_CACHE16_IRAM48_SECHEAP_SHARED`) for byte-access buffers, with the rules that keep it safe; streaming tokens and JSON; one HTTP status line for diagnostics without serial.
- Measured on one private ESP8266 field project (GeekMagic SmallTV Ultra, 240x240 panel): static RAM 41,508 to 36,188 bytes, free heap at request time 18 KB to 33 KB, and a first working sign-in, token renewal and calendar fetch over TLS next to a web server. The cache-size cost of the second heap was not measured.
- README and USAGE list the note; USAGE pins ESP8266 core 3.1.2 for it.

## 2026-10-25: WiFi errata, power save and UniFi channel changes (bench-tested)

- Power save section: `WiFi.setSleep(false)` measured against the default `WIFI_PS_MIN_MODEM` on ten boards, with a crossover. Gateway ping loss fell from 11–21 % to 0–1.2 %, downlink delay (95th percentile) from about 0.5–0.7 s to about 40 ms, and missed broadcasts and multicasts from 65–93 to 1–31 per hour; no disconnects in either mode. The symptom-table row is now marked bench-tested.
- Automatic channel changes section: a channel change on a UniFi U6 Lite dropped every ESP32 on the radio at the same instant (reason 200); none followed the switch, and each lost 14–26 s. UniFi's IoT channel lock blocks channel changes, and turning it off resets the channel to auto. Checklist and symptom table updated.
- The (t) tag now covers up to ten boards and firmware settings (here and in USAGE.md).

## 2026-10-25: WiFi errata, UniFi SSID changes (bench-tested)

- Automatic channel changes section: adding an SSID on the UniFi controller took a U6 Lite's 2.4 GHz radio off the air, 3 times in 3 tries. Every ESP32-family board on it lost 24–47 s; boards on a Dream Router 7 saw nothing, and removing the unused SSID did nothing. Treat any SSID change on such an AP as an outage and make it in quiet hours.
- New row in the symptom table: every board on one radio drops at the same moment.

## 2026-10-24: WiFi errata, DTIM and `WIFI_PS_MAX_MODEM` (bench-tested)

- New evidence tag (t), bench-tested, also listed in USAGE.md.
- Power save and DTIM section: `WIFI_PS_MAX_MODEM` wakes every `listen_interval` beacons, and Arduino leaves that at the IDF default of 3. On nine boards (ESP32, S2, S3, C3, C6, C5), DTIM 1 delivered 34–37 % of broadcasts and multicasts and DTIM 3 delivered 99 %, with nothing else changed. Unicast hardly changed and nothing disconnected.
- Advice: DTIM 3 (or a matching `listen_interval`) for `WIFI_PS_MAX_MODEM` devices; DTIM 1 for the default `WIFI_PS_MIN_MODEM`. Added to the short version, the symptom table and the checklist.

## 2026-10-22: WiFi guide, slow connects and the 10 s retry timer

- New note under the reference implementation: a retry that lands between association and GOT_IP disconnects the station (reason 8), so a connect taking more than 10 s is cut short. An ESP32-C5 on 5 GHz with an all-channel scan needed about 9.6 s to associate, plus about 1 s for DHCP.
- The reference library still connects, because its reason-8 check disarms the retry, but it wastes an attempt and can stay disarmed. An optional patch retries 10 s after a failed attempt and gives an attempt in progress 30 s. It compiles for ESP32, S3, C3, C6 and C5 on core 3.3.12. It has not been run on hardware yet.
- New entry under Common mistakes.

## 2026-10-20: WiFi errata (new report)

- New report, `wifi/reports/ESP32 WiFi errata.md`: the access-point and router settings that break ESP32 WiFi, and how to tell from the device which one to check.
- Covers 14 setting groups: security mode and PMF, band steering, mesh, power save and DTIM, multicast and isolation, automatic channel changes, channel width, client steering, fast roaming, WiFi 6/7 features, minimum rates, group rekey, hidden SSIDs and channels 12–14, and DHCP.
- Vendor setting names and defaults are taken from UniFi, Cisco, Meraki, Ruckus, Aruba, TP-Link, ASUS, NETGEAR, eero, Google and ISP-gateway documentation, checked 2026-10-20.
- A symptom-to-setting table maps reason codes, the connected-AP record, IDF events and timing patterns to the settings to check.
- A read-only diagnostic sketch prints that evidence. It compiles without warnings for ESP32, S3, C3 and C6 on arduino-esp32 3.3.12.
- The WiFi guide's reason-code and band-selection sections now link to it.
- Correction from the first hardware run (ESP32-C6): `WIFI_EVENT_HOME_CHANNEL_CHANGE` also fires while the station tunes to the AP's channel during a connection, so the sketch now counts it only while connected. AP records now print the channel width as `20MHz` or `40MHz(2nd above/below)` instead of `+`/`-`.

## 2026-10-20: Prepared for publication

- Added README, MIT license, third-party notices and `.gitignore`.
- Removed local paths, personal network details and third-party personal data from the guides and research notes. Links to local source clones now point to the pinned upstream commit on GitHub.
- Full video transcripts are no longer distributed. Quotes keep their timestamped YouTube links.

## 2026-10-15: Second accuracy review (24 findings, all integrated in full or part)

**All guides**
- Flags shared between tasks are now `std::atomic<bool>`, not plain or `volatile` bools. Related data goes through a queue or a mutex-protected snapshot.
- The signed timestamp comparison `(int32_t)(now - stamp)` is now documented as valid only for ages under 2^31 ms (about 24.8 days), with remedies.

**WiFi**
- The WPA2-Enterprise recipe now installs the CA certificate and checks the server name. The no-CA form never authenticates the RADIUS server.
- `persistent(false)` now comes before any call that initializes WiFi, including `mode()` and `config()`.
- `is_connected` is now also cleared on `STA_LOST_IP` and `STA_STOP`, and an intentional stop is not retried.
- `setInsecure()` is described as removing server authentication, even on a LAN.
- `getLocalTime()` is documented as blocking for up to 5 s by default.
- Sniffing while connected as a station is allowed; the limit is the shared radio and channel.
- Modem sleep is now a receive-latency/power tradeoff rather than "gains nothing".
- Added the ESP32-S31 (WiFi 6) to the band table.

**Bluetooth**
- Apple connection-parameter rules updated to the April 2026 guidance: supervision timeout 6–18 s, `IntervalMax × (Latency + 1) ≤ 6 s`, and a timeout greater than 3× that product. The old 2 s / 6 s limits and the ×2 multiplier were wrong.
- NimBLE settings now use the 2.5.0 `CONFIG_BT_NIMBLE_*` names. The preferred MTU is 255 (256 under the Arduino 3.3.12 prebuilt config), not 517.
- Server and client pairing callbacks are now listed separately (`onConfirmPassKey` vs `onConfirmPasskey`).
- The original ESP32 no longer claims extended-advertising support.
- WiFi + SoftAP coexistence is no longer called fully stable (Espressif rates some combinations unstable).
- The battery estimate is conditional arithmetic, not a predicted result.
- The ESP32-S31 is listed as a part with Classic BR/EDR; Classic statements are scoped to the chips Arduino-ESP32 3.3.12 targets.

**Bluetooth novel implementations**
- Corrected the Meshtastic GATT description (`fromnum` is read/notify, not writable).
- The NimBLE HID-host Report-Map bug now names the fix and its backports, and notes that no tagged ESP-IDF release contains it yet.
- Separated the historical ZMK/Zephyr USB limitation from current Zephyr support.
- ESP32-H4 LE Audio docs exist in ESP-IDF v6.1. LC3 on the H4 is still unconfirmed.
- The ESP32-S31 is no longer described as unverified.

**GUI**
- The 4 KB heap threshold is inclusive (≤ 4096 bytes prefers internal RAM), and both sides fall back.
- A full-screen sprite above 240×240 should go in PSRAM, but it isn't forced to; fitting internally depends on the largest free block.
- TFT_eSprite cannot adopt an externally allocated buffer, so the PSRAM remedy changed.
- The T-Display-S3 is listed as an 8-bit parallel display, not SPI.

**Verification**
- Both Bluetooth reference sketches compile against NimBLE-Arduino 2.5.0 on arduino-esp32 3.3.12.

## 2026-10-15: First accuracy review

- **WiFi:** documented that the core's one-shot reconnect retry stays armed through a clean boot and fires on the first later outage.
- **WiFi:** corrected the task-watchdog section. On core 3.x, `loopTask` is not watched unless `enableLoopWDT()` is called, and `esp_task_wdt_init()` takes a config struct.
- **Bluetooth:** Reference implementation B now reuses client objects instead of deleting and recreating them on every reconnect. Both reference sketches check `init()`, and the client disconnects cleanly when a service is missing.
- **Bluetooth:** the ESP32-H4 is now confirmed from Espressif's announcement.
- **GUI:** qualified the smooth-font memory claim for fonts with many glyphs.

## 2026-10-15: GUI guide and WiFi field report

- New GUI best-practices guide, built from 15 Volos Projects repositories, TFT_eSPI 2.5.43 / Arduino_GFX 1.6.8 source, and measurements on an ESP32-S3 display project.
- WiFi guide: added a field report on an always-on HTTPS poller (keep-alive, handshake timeout, heap cost, `setSleep`) and the cross-task timestamp pitfall.

## 2026-09-19: Initial guides

- WiFi best-practices guide, Part I: Ohio IoT's practices verified against arduino-esp32 3.3.12 source.
- WiFi guide, Part II: ecosystem validation, omitted patterns, band and antenna selection, and lessons from production firmware.
- Bluetooth best-practices guide and the Bluetooth novel-implementations survey.
- Each guide went through an independent review before release.
