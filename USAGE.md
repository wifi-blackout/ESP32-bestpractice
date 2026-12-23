# Using the ESP32 best-practice guides

This repository holds source-verified best-practice guides for ESP32 firmware written mostly with the Arduino framework, plus one ESP-IDF appliance case study. Each is a single Markdown report. Its claims are checked against pinned library and core source, and tagged by evidence type.

## The guides

| Guide | Read it when you are… | Start with |
|---|---|---|
| [Board inventory](board/reports/ESP32%20board%20inventory.md) | holding an unfamiliar board and deciding what the other guides apply to: what the chip and core report at boot, what to probe at runtime, how to tell look-alike boards apart, and the starting sheet to keep | [Practice 1: the core's boot report](board/reports/ESP32%20board%20inventory.md#practice-1-turn-on-the-cores-own-boot-report-first), [Pre-flight checklist](board/reports/ESP32%20board%20inventory.md#pre-flight-checklist) |
| [ESP32 ADC practices](board/reports/ESP32%20ADC%20practices.md) | wiring or reading an analog input (battery divider, sensor, potentiometer) on any ESP32 family chip, or wondering why a reading is zero, saturated or off by tens of millivolts | [Reference implementation](board/reports/ESP32%20ADC%20practices.md#reference-implementation-trimmed), [Pre-flight checklist](board/reports/ESP32%20ADC%20practices.md#pre-flight-checklist) |
| [ESP32-P4 bring-up practices](board/reports/ESP32-P4%20bring-up%20practices.md) | starting on an ESP32-P4 board, a build that the bootloader rejects with a chip revision error, a P4 that will not flash or shows no console, or pins in the GPIO39 to GPIO48 group that read low | [Practice 1: chip revision](board/reports/ESP32-P4%20bring-up%20practices.md#practice-1-read-the-chip-revision-before-choosing-a-toolchain), [Pre-flight checklist](board/reports/ESP32-P4%20bring-up%20practices.md#pre-flight-checklist) |
| [WT9932P4-TINY pinout](board/reports/WT9932P4-TINY%20pinout.md) | wiring to a WT9932P4-TINY header or connector, a JTAG probe or SD card that does not work when wired from the vendor manual, GPIO39 to GPIO48 that read dead, or a red LED on a new board |
| [ESP32-P4 hardware self-test](board/p4_hwtest/README.md) | holding a new ESP32-P4 board and wanting to know that its pins, PSRAM and regulator work before wiring anything, or checking a vendor's header table by touching a jumper to each pin | Build and flash, then the report format |
| [ESP32 WiFi best practices](wifi/reports/ESP32%20WiFi%20best%20practices.md) | connecting a station, handling reconnects, provisioning, NTP, TLS, enterprise WiFi, choosing band/antenna | [Reference implementation](wifi/reports/ESP32%20WiFi%20best%20practices.md#reference-implementation-final-checklist-wifi_tools-consolidated), [Pre-flight checklist](wifi/reports/ESP32%20WiFi%20best%20practices.md#pre-flight-checklist) |
| [ESP32 WiFi errata](wifi/reports/ESP32%20WiFi%20errata.md) | debugging drops or failed joins that depend on the network: router and access-point settings (security mode, band steering, mesh, DTIM, multicast, channel changes) and the device-side symptoms that point to each | [Symptom → access-point setting](wifi/reports/ESP32%20WiFi%20errata.md#symptom--access-point-setting), [diagnostic sketch](wifi/reports/ESP32%20WiFi%20errata.md#reference-implementation-diagnostic-sketch) |
| [ESP8266 WiFi configuration options](wifi/reports/ESP8266%20WiFi%20configuration%20options.md) | fitting WiFi to an ESP8266 without USB serial: what `persistent`, `begin()`, `mode()`, sleep and `WiFiMulti` actually do on core 3.1.2, stored-credential fallback, and a recovery updater | [Reference implementation: three-stage connect](wifi/reports/ESP8266%20WiFi%20configuration%20options.md#reference-implementation-three-stage-connect-with-a-recovery-updater), [Pre-flight checklist](wifi/reports/ESP8266%20WiFi%20configuration%20options.md#pre-flight-checklist-for-an-esp8266-without-usb) |
| [pairble provisioning review](wifi/reports/pairble%20provisioning%20review.md) | evaluating or adopting pairble, provisioning over BLE without an app, or reusing its stored-network recovery pattern | [Worth copying](wifi/reports/pairble%20provisioning%20review.md#worth-copying-whatever-you-provision-with), [Bug list](wifi/reports/pairble%20provisioning%20review.md#bug-list-for-submission) |
| [ESP32 Bluetooth best practices](bluetooth/reports/ESP32%20Bluetooth%20best%20practices.md) | choosing a chip and host stack (NimBLE vs Bluedroid), building a GATT server or client, pairing/bonding, power, WiFi+BLE coexistence, Classic audio/serial | [Practice 1: know your silicon](bluetooth/reports/ESP32%20Bluetooth%20best%20practices.md#practice-1-know-your-silicon-before-you-choose-a-radio-feature), [Reference implementation A (server)](bluetooth/reports/ESP32%20Bluetooth%20best%20practices.md#reference-implementation-a-nimble-gatt-server) and [B (client)](bluetooth/reports/ESP32%20Bluetooth%20best%20practices.md#reference-implementation-b-nimble-gatt-client) |
| [ESP32 Bluetooth novel implementations](bluetooth/reports/ESP32%20Bluetooth%20novel%20implementations.md) | looking for prior art beyond tutorials: audio, HID hosts and bridges, Find My interop, mesh, LE Audio on new silicon | [Reusable techniques worth stealing](bluetooth/reports/ESP32%20Bluetooth%20novel%20implementations.md#reusable-techniques-worth-stealing) |
| [ESP32 GUI best practices](GUI/reports/ESP32%20GUI%20best%20practices.md) | drawing dashboards on TFT/AMOLED panels with TFT_eSPI or Arduino_GFX: sprites, PSRAM, smooth fonts, redraw-on-change, keeping network I/O off the render loop, scrolling graphs, on-screen confirms, LCD burn-in, bringing a LilyGO board up with the maker's example first | [Reference implementation](GUI/reports/ESP32%20GUI%20best%20practices.md#reference-implementation-ui-mon-skeleton-trimmed), [Pre-flight checklist](GUI/reports/ESP32%20GUI%20best%20practices.md#pre-flight-checklist) |
| [ESP8266 small display memory and performance](GUI/reports/ESP8266%20small%20display%20memory%20and%20performance.md) | fitting a 240x240 SPI panel, a web server and TLS to a cloud API into an ESP8266's 80 KB of RAM: redraw on change without a framebuffer, the TLS heap budget and guard, `BearSSL::CertStore`, the IRAM second heap, literals in flash, reading memory over HTTP | [Practice 3: budget TLS](GUI/reports/ESP8266%20small%20display%20memory%20and%20performance.md#practice-3-budget-tls-before-anything-else-and-check-the-budget-the-way-bearssl-allocates), [Pre-flight checklist](GUI/reports/ESP8266%20small%20display%20memory%20and%20performance.md#pre-flight-checklist) |
| [Screen discovery firmware](board/screen_probe/README.md) | holding a board with a small display and no documentation: which pins it is on, which controller it has, and its visible size and offsets | Use, then Limits |
| [Browser flasher and console](tools/web-flasher/README.md) | flashing or backing up an Espressif chip, reading its serial console, editing NVS or decoding a crash from a browser, with no toolchain installed | What it does, then What has been tested, and what has not |
| [ESP8266 SPI sensor bring-up (AS3935)](sensors/reports/ESP8266%20SPI%20sensor%20bring-up%20(AS3935).md) | bringing up an SPI sensor on an ESP8266, or doubting a sensor log that looks plausible | Practice 1 (SPI settings) and Practice 2 (prove the link), then Practice 10 (the log's shape) |
| [Networked appliance case study](appliance/reports/ESP32%20networked%20appliance%20best%20practices.md) | turning a USB peripheral into a network appliance: staleness and health, USB host recovery and VBUS switching, descriptor-driven HID parsing, serving NUT, PSRAM placement for TLS, signed OTA with earned rollback, privacy defaults, and board-level lessons | [Practice 1: make staleness visible](appliance/reports/ESP32%20networked%20appliance%20best%20practices.md#practice-1-make-staleness-visible-and-never-let-no-data-look-like-a-healthy-zero), [Pre-flight checklist](appliance/reports/ESP32%20networked%20appliance%20best%20practices.md#pre-flight-checklist) |
| [Camera modules and boards](camera/reports/ESP32%20camera%20best%20practices.md) | putting a camera board to work: recorder, RTSP stream, snapshot publisher or Home Assistant camera; choosing sensor and frame size for the PSRAM you have; getting a no-name board recognised | [Practice 5: choose the project by job](camera/reports/ESP32%20camera%20best%20practices.md#practice-5-choose-the-project-by-what-leaves-the-board-then-check-it-names-your-board), [Pre-flight checklist](camera/reports/ESP32%20camera%20best%20practices.md#pre-flight-checklist) |
| [Crash capture and debugging practices](debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md) | chasing an unattended board that reboots on its own: reset reasons with a previous-run snapshot, a serial logger that stays attached, panic console routing, archiving the ELF that matches the flashed image, core dumps and the crash class that leaves none, deliberate crash tests, watchdog defaults, cross-core hardware-lock starvation, a service-side health check | [Practice 5: which crashes leave a core dump](debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md#practice-5-enable-core-dumps-and-know-which-crashes-leave-one), [Pre-flight checklist](debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md#pre-flight-checklist) |
| [Battery and power practices](power/reports/ESP32%20battery%20and%20power%20practices.md) | putting a cell on a board that was designed for mains: reading the schematic for charger, sense and power path, calibrated ADC reads, a reboot-proof cell log, USB-serial behaviour after unplugging, a low-battery cutoff that sleeps instead of browning out | [Practice 5: cut off high and sleep](power/reports/ESP32%20battery%20and%20power%20practices.md#practice-5-cut-off-high-and-sleep-never-brown-out), [Pre-flight checklist](power/reports/ESP32%20battery%20and%20power%20practices.md#pre-flight-checklist) |

The ESP8266 small-display note uses the GUI guide's tags ((s) source, (m) measured, (h) hardware) and its numbered-practice form, without a reference implementation or a choosing-patterns section; it is pinned to ESP8266 Arduino core 3.1.2 and TFT_eSPI 2.5.43, and its measurements come from one private ESP8266 field project, not from UI-mon. The ESP8266 WiFi configuration note uses core-verified (b), reverse-engineered (r), project-source (p), hardware/vendor (h) and field (f) tags; it is pinned to core 3.1.2 and its one field event is a first flash without a serial fallback.

The networked appliance case study is different in kind: it is one ESP-IDF project (`aronreid/ups-to-esp32`) analysed at a pinned commit, not a survey or a reference implementation. It uses (p) project-source, (h) hardware-note, (e) external-documentation and (i) inference tags. Nothing in it was built or run for this repository; its measurements are the project author's.

The camera note is a sub-topic built from Espressif's `esp32-camera` driver README and seven field projects at pinned commits, tagged (e) Espressif, (p) project, (d) vendor page, (h) datasheet and (i) inference; nothing in it was built or run here, and its frame-rate figures are the projects' own.

The board inventory note is pinned to arduino-esp32 3.3.12 and ESP-IDF v5.5.1 headers (s), with (d) for vendor documentation, (h) for datasheet facts not re-fetched (the I2C address table) and (i) for inference. Read it first on a new board; its sheet feeds the other guides' routers.

The crash capture and debugging guide is pinned to an older core than the rest: arduino-esp32 2.0.14 on ESP-IDF 4.4.6, because that is what the NerdMiner_v2 fork it comes from builds with. Its (b) tag means verified against that core's prebuilt `esp32s3/qio_opi` sdkconfig, (e) is Espressif documentation or tool behaviour, (f) is measured on that fork, and (i) is inference. The panic handler, core-dump format and task-watchdog API changed in ESP-IDF 5.x, so re-check its line references and API names on a 3.x core.

The battery and power guide uses the same core and the same (b)/(e)/(f)/(i) tags, plus (h) for facts taken from the LilyGo schematic and library. Its thresholds (3.80 V cutoff, 3.95 V resume) and currents are one board and one cell; the practices transfer, the numbers do not.

The WiFi errata is about the network side: what to change on the router, and how to tell from the device which setting to look at. Its vendor statements were checked on 2026-10-20, and router interfaces change often.

The Bluetooth novel-implementations report is a descriptive survey, dated 2026-09-19, not a set of rules. Use it alongside the Bluetooth best-practices guide.

## How each guide is laid out

The WiFi, Bluetooth best-practices and GUI guides share one layout:

1. **How to read this guide.** Defines the evidence tags and the exact versions checked.
2. **Numbered practices.** Each gives **What** to do, **Why** (with sources) and **How** (code).
3. **Reference implementation.** A consolidated sketch that applies the practices.
4. **Reference and decision tables**, plus **Choosing patterns by deployment scenario** (or display type).
5. **Pre-flight checklist** and **Common mistakes to avoid.** Review these before shipping.
6. **Sources.**

The networked appliance case study uses the numbered-practice form but has no reference implementation: it analyses one external project and links to its source. For a quick pass, read the opening summary, then the checklist. Follow a checklist item back to its practice when you need the reasoning.

## Evidence tags

Every non-obvious claim carries a tag. The letters are defined per guide, in its "How to read" section, and that section is the authority: the same letter means different things in different guides ((f) is a field measurement in one, a board's factory firmware in another; (t) is a bench test in one, a reference manual in another). The table lists the kinds of evidence in use, with the letters they most often carry.

| Tag | Kind of evidence |
|---|---|
| (b) / (s) | Core, SDK or library source, read at a pinned version |
| (e) | Espressif documentation or tool behaviour, or a library's own documentation |
| (h) | A datasheet, schematic or vendor hardware page (in the WiFi errata: what Espressif states; in the appliance study: the project's own hardware notes). Some guides quote it from memory and say so |
| (d) | Vendor or maker documentation, dated |
| (p) | A named project's source, configuration or notes, at a pinned commit where the project is public |
| (r) | Reverse-engineered from a shipped binary |
| (f) / (m) | Measured or observed on real hardware: the field project or the board that guide names |
| (o) | Seen by the board's owner (board examination notes) |
| (t) | Bench-tested for the guide, one setting changed across several boards (WiFi errata) |
| (v) | Validated in the field by others: production repositories, community reports (in the GUI guide: read in Volos Projects source) |
| (a) / (c) | Recommended by the Ohio IoT channel / not covered by it (WiFi guide only) |
| (i) | Inference or recommendation from this repository |

Claims marked **inference** or **unverified** are exactly that. Treat them as leads, not facts.

## Versions the guides are pinned to

- **arduino-esp32 3.3.12**, commit `94afccf` (ESP-IDF 5.5). The WiFi, WiFi errata, Bluetooth and GUI guides, the board inventory note, the ADC note and the ESP32-P4 bring-up note use it.
- **NimBLE-Arduino 2.x**; the API and config names are checked against **2.5.0**.
- **TFT_eSPI 2.5.43** (tag `V2.5.43`, commit `6ae4c97`) and **Arduino_GFX 1.6.8**.
- **ESP8266 Arduino core 3.1.2** (PlatformIO `framework-arduinoespressif8266 3.30102.0`, `espressif8266 4.2.1`), for the three ESP8266 notes.
- **`aronreid/ups-to-esp32`** at commit `5f875f7d2f668cd6eab8013ebcae739b40b007dd` (2026-10-31), built with ESP-IDF 5.5.5, for the networked appliance case study only.
- **arduino-esp32 2.0.14** (PlatformIO `framework-arduinoespressif32 3.20014.231204`, ESP-IDF 4.4.6) for the crash capture and debugging guide and the battery and power guide, with host tools esptool 5.6.0 and `esp-coredump` 1.15.0.

Source links include commit SHAs and line ranges. On a different core or library version, re-check any (b)/(s)/(e) claim before relying on it. Hardware-support statements carry the date they were checked.

## Supporting material

- `*/research_notes/` holds the raw research each guide was built from: video findings, repo READMEs, source excerpts and field notes. These are source records, not guidance. Where a note conflicts with its report, the report is the corrected version.
- Quoted third-party material and its licenses are listed in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

## Limits

The guides are source and documentation research. Field measurements come from one project per guide (UI-mon on an ESP32-S3 for the WiFi and GUI guides; a NerdMiner_v2 fork on an ESP32-S3 for the debugging and battery guides; single ESP8266 projects for the ESP8266 notes, two in the WiFi note) and do not carry over as constants to other boards. Radio coexistence, battery life and long-outage recovery have not been tested on hardware. The guides say so where it matters.
