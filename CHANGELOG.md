# Changelog

Notable changes to the guides, newest first. Each correction was checked against primary sources (pinned library or core source, vendor documentation) before it went in.

## 2026-12-18: Browser flasher table checks tightened; LilyGO T18 battery run test

Browser flasher, from the adversary review made before the previous changes were merged (no high-severity finding; two medium and five low, all fixed here). A file that starts inside the partition table sector (0x8000 to 0x8fff) and is not a table is now blocked, as one that runs into the sector already was; before it only drew a warning. A table only counts, as the thing that excuses such a write or as a table elsewhere in the plan, when it is a usable one (it parses without a warning, MD5 included when present, and its entries are 4 KB aligned and not empty), not on its first two bytes. A table file or merged image that puts a damaged table at 0x8000, or a table file longer than one sector, is blocked with the reason given. Restoring a full backup whose table sector is blank, or whose table lies more than 0x20000 into the file, is blocked too and needs the typed override. The NVS write-back refuses a partition entry with no type, subtype or flags. The erase buttons give a plain message when the board is unplugged while their confirmation is open. The backup record and the ended-session check moved into `src/lib/gates.js` with tests. 150 node tests. The screen probe's width tour is kept inside display memory like the height tour, and neither can shrink a frame to nothing; built, not run on hardware.

New `board/t18_battery_test/`: firmware that logs to flash and reports in its Bluetooth LE name, to show a LilyGO T18 V3.0 running from its cell with USB unplugged. The T18 examination note gained finding 8 (11 minutes on the cell with Wi-Fi scanning, no reset) and records that a cold start from the cell alone was not seen. After review the test erases its log only on the word `ERASE`, not a single character, and its README says what it does and does not do to NVS and where the low-battery cut-off does not act.

Removed the five folders that held reviewers' raw output and working records (`board/research_notes/board examinations review 2026-11-28/`, `board/research_notes/adc review 2026-11-22/`, `debugging/research_notes/adversarial review 2026-11-03/` and `2026-11-06/`, `wifi/research_notes/pairble review/`). What each review changed is in its entry below and in the guides.

## 2026-12-14: ESP8266 SPI sensor case study (AS3935); usage and README corrections

New `sensors/reports/ESP8266 SPI sensor bring-up (AS3935).md`: a field case in which a lightning logger ran for months in SPI mode 0 against a mode 1 part, with correct reads and writes that could not set bit 0, and what the log had been showing all along. Ten practices. The core claims were checked against ESP8266 core 3.1.2 source and the hardware claims against the AS3935 datasheet (v1-04, with the 2026 ScioSense reissue compared), with page numbers; four of the draft's hardware statements were narrowed to what the datasheet says (calibration order is a recommendation, the display-bit step is given only for power-down and names the wrong bit, the 500 kHz warning is about the SPI clock, a register read is said to release the IRQ pin and nothing more). The note records three weaknesses in the project's own link probe and leaves the mechanism of the bit loss open. One device, one site, four fixes shipped together.

The ESP8266 WiFi note gained a section, a checklist line and a common mistake on starting SNTP, OTA and mDNS at the first connection instead of once in `setup()`, from the same project. `USAGE.md`: the evidence-tag table no longer claims which guides use which letter (it had drifted) and lists the kinds of evidence instead; the version list names the guides that use arduino-esp32 3.3.12. `README.md`: the opening names the 2.0.14 pin of the debugging and battery guides. The web flasher's README records the state of esptool-js upstream and the licence bundle gained the miniz notice for the ESP8266 stub and the zlib notice for pako. A second adversarial pass over the 2026-12-06 fixes found no high-severity fault and 13 lesser ones, all acted on: a backup made earlier in a session no longer counts once anything has been written or erased; the partition-table check now works on erased sectors, exempts a table file only at 0x8000 and warns instead of blocking when the plan carries a table for another address; a remembered MAC is dropped when another port is chosen; the console send box no longer feeds browser form history; the screen probe refuses to drive the reset pin named in the build. A Codex and Antigravity review of that state (no high-severity finding; 16 findings between them, 14 upheld) then led to: a merged image exempt from the table check only when it carries a table at 0x8000, and a table found inside the image at a later boundary turning the block into a warning; a misplaced table file no longer excusing itself; the NVS write-back comparing the partition entry's type, subtype and flags; version 1 detection covering a page being freed; a refused region erase no longer discarding a backup; an unconfirmed repeat backup no longer undoing an earlier one; the repository's own MIT notice embedded in the built page; and the screen probe's height tour keeping the frame's COM0 edge on the last row of memory, where before five of its ten steps drew one border outside memory.

## 2026-12-05: Screen discovery firmware; M5StickC-Plus and ESP32-C3 OLED board examinations

New `board/screen_probe/`: firmware that finds a small display on unknown pins (pin pulls, I2C scan over every pin pair, SSD1306-or-SH1106 test by RAM read-back, SPI display-ID reads over pin sets) and then draws lettered frames so a person can settle the visible size and offsets. New `board/research_notes/esp32c3_oled_examination.md`: an unbranded ESP32-C3 board whose OLED the probe found on GPIO5/6 at `0x3C`; a 72 × 40 panel at column 28, driven with SSD1306 commands, with the settings and how a first by-eye test gave the wrong size. New `board/c3_oled042_test/`: a perimeter box drawn with U8g2's `72X40_ER` constructor, which the owner saw touch all four edges. The board inventory guide gained a Practice 2 item on displays with no documentation: the glass is a window in the controller's memory, a frame that looks complete does not prove the size, and the check is to light what should be outside it. New `board/research_notes/m5stickc_examination.md`: an M5Stack StickC-Plus, the vendor's documented pin map and limits beside what was measured. The probe's SPI identity read got no answer from that board's working display and remains unproven; it was corrected afterwards and that code has not run against a panel. After the 2026-12-06 review the probe no longer pulses unnamed pins low when looking for a TFT reset line, refuses to drive the display's own pins from the `l` key, and keeps a stepped frame at eight rows or more; the guide's by-hand fill advice now gives the row arithmetic for the reversed scan.

## 2026-12-04: Browser flasher and serial console

New `tools/web-flasher/`: a serial console and flasher for Espressif chips in one HTML file that runs from disk with no server, built on esptool-js 0.7.1. The console keeps the session through serial errors and reconnects, shows partial lines, plots values and decodes crash backtraces from an ELF. The flasher checks the plan (wrong chip, wrong bootloader offset, overlaps, bounds, secure boot and flash encryption) and compares the chip's MD5 with what was sent after every write, because the published esptool-js 0.7.1 does not do so unless asked. Also a partition view, an NVS editor, a read-only LittleFS, SPIFFS and FAT browser, and Improv Wi-Fi setup. There were 144 node tests at that point, most of them for the parsers, the console was driven in Chrome with a simulated port, and the bootloader session (backup, verified write, erase, restore, reset) ran from Node against an ESP32 behind a CH343 bridge and an ESP32-S2 on native USB, and later against five more boards (its README lists them); the tabs have not been clicked through against a device, and the Android WebUSB path is untested. Two outside reviews were reconciled against the code before release, and a further round tightened file and flash-read bounds, made Enter confirm in dialogs, reported invalid filters, sanitised CSV exports, fixed the ESP32 security display and closed accessibility gaps. A third round (2026-12-05) fixed eight defects: NVS write-back offered after an unreadable page, partition-table warnings that did not stay on screen, a region erase that could wrap to address 0 when the flash size was unknown, a stale bootloader SHA-256 after "set header flash size", a backup that was not known to be saved before the write, plan checks against a partition table about to be replaced, a session that could not be closed after a serial write error, and WebUSB adapters that could not be opened. The library side of those fixes has node tests (the page handlers that call it did not then); the erase bounds, the header change and the session close after a serial fault also ran against the same two boards, with the flash identical before and after. The save dialog, the table warnings on screen, the NVS flow and the WebUSB adapters have not run against a device. A fourth, adversarial review (2026-12-06) found no high-severity fault and 18 lesser ones across this tool and the screen probe, all acted on. In the flasher: a ticked "back up first" was skipped with only a log line when the chip could not be read or its flash size was unknown (the confirmation now says no backup will be made and needs a typed word, and the plan warns that the end of flash is unchecked); file rows stayed editable during a write; an image running into the partition table and a table file at a non-default address were not reported; an NVS rewrite was offered for version 1 partitions and for a key stored under two types, and did not notice a table replaced since the editor opened; a reconnect adopted any device with the same USB IDs without saying so; console send history was kept in browser storage. The write and NVS decisions moved into `src/lib/gates.js` and, with the port manager, now have node tests; the page handlers and the row locking still have none. The licence texts of the bundled esptool-js, its flasher stubs (traced to the esp-flasher-stub v1.2.2 release, Apache-2.0 or MIT), the miniz code inside the ESP8266 stub, pako and atob-lite are now in `tools/web-flasher/LICENSES/` and embedded in the built file. See its README for the full table.

## 2026-12-04: Waveshare ESP32-C6-LCD-1.47 examination, radio survey and self-test

New `board/research_notes/waveshare_esp32c6_lcd147_examination.md`: an ESP32-C6FH4 board with a 172 × 320 display, found running an earlier project with stored network profiles (backed up, not published). `board/c5_bandscan` gained a `c6_radios` environment and an optional 2.4 GHz Wi-Fi scan (`RADIO_WIFI`) in front of the Bluetooth LE and 802.15.4 survey; two runs on the board read all three radios. New `board/c6_lcd147_test`: display pattern, addressable LED, card slot, and pull, bridge and drive tests on the ten GPIOs with no part on them; 5 passed, 0 failed, twice, with no card fitted. The note records which of the vendor's pin assignments the pull readings agree with, and that four of the chip's five strapping pins carry board functions. The owner confirmed the display, backlight, LED colours and BOOT by eye.

## 2026-12-04: LilyGO T18 V3.0 examination; PSRAM-aware build of the classic-ESP32 self-test

New `board/research_notes/lilygo_t18_v3_examination.md`: an 18650 board whose PCB is dated 2019 but whose chip is ESP32 revision v3.1, found running an earlier project that joined Wi-Fi at power-up, with credentials in NVS and a core dump stored (backed up, not published; the self-test does not erase NVS). `board/esp32_devkit_test` gained a `devkit_psram` environment that looks for PSRAM, tests it and leaves GPIO16 and GPIO17 alone when it is found, since nothing the ROM reports distinguishes a WROVER from a WROOM; it also prints the voltage on the four input-only pins. Result on this board: 6 of 6, 4 MB PSRAM clean, battery divider on GPIO35, pull-ups on GPIO21 and GPIO22. Its CH9102 failed reads at 460800 baud like the CH340 before it. A voltage watch (`v`) was added to follow GPIO35 while the owner moved the switch and the cell: the switch changes nothing on USB, and an empty holder reads as a hunting 4.1 to 4.5 V whose mean looks like a full cell, so the spread of a burst is what tells the two apart. The schematic was not read. Refitting the cell with USB connected dropped the serial port once in at least six refits; whether the ESP32 also lost power is not settled.

## 2026-11-29: An ESP32 DevKitC-style board delivered with blank flash

New `board/research_notes/esp32_devkitc_blank_flash_examination.md`: a CH340 board from a drone kit (ESP32-D0WDQ6 revision v1.1, 4 MB) that arrived boot-looping on `flash read err, 1000` because its flash was erased, not faulty. Reads through its bridge failed at 460800 baud every time and worked at 230400. `board/esp32_devkit_test` ran on it and two faults in the test showed: an LED on GPIO2 reads as held low against the internal pull-up and was failed, and a pin already low made the bridge step report every pin bridged to it. Both fixed (the bridge fix also in `board/s3_devkit_test`, built only). Result 5 of 5, with three reruns including Bluetooth, the first hardware run of the teardown fix from the review.

## 2026-11-29: Waveshare ESP32-H2-Zero examination and radio survey

New `board/research_notes/waveshare_esp32_h2_zero_examination.md`: an ESP32-H2FH4S board (4 MB, native USB Serial/JTAG, no Wi-Fi) read through the ROM, its flash backed up and verified, and the factory image read: an ESP-IDF production test with Bluetooth host state left in NVS. The Bluetooth LE and IEEE 802.15.4 survey from the C5 work now builds for the H2 (`h2_radios` in `board/c5_bandscan`, board pins and line prefix as build flags) and ran twice: 33 and 34 Bluetooth LE devices with levels repeating within 1 dB, all 16 802.15.4 channels measured. The H2's energy-detect readings stop at about −90 dBm where the C5's reached −103 dBm, so the two are not comparable. The owner confirmed the LED on GPIO8 and BOOT on GPIO9. The header pins and 802.15.4 transmit were not tested.

## 2026-11-28: Two-reviewer check of the board examinations and self-tests

Codex and Antigravity/Gemini reviewed the six board examinations, the ESP32-P4 guide and pinout and the six self-test projects. Firmware faults fixed: the SD step in two self-tests reported FAIL for a readable card (the directory was closed before its state was used); Bluetooth teardown released memory and so blocked reruns in three; a pointer into a temporary in the C5 scan; the T3 receive check judged only its quietest channel; drive tests no longer drive BOOT or pins found held from outside; the P4 bridge test no longer drives its report-only pins. Notes corrected where a claim was stronger than its evidence or two files disagreed (P4 strap rows in the pinout, the S3 flash-voltage fuse, the C5 radio and factory-firmware claims, the T3 battery threshold). All projects build; the changed firmware has not been run on the boards.

## 2026-11-28: ESP32-S3 N16R8 dev board examination and self-test

New `board/research_notes/esp32s3_n16r8_hw678_examination.md` and `board/s3_devkit_test/`: an ESP32-S3 development board (silk `HW678 v0.0.0`, CH343 bridge) with 16 MB flash and 8 MB PSRAM. A single 16 MB read through the bridge failed at two baud rates and a chunked read with retries verified; the factory image is a 4 MB build on a 16 MB board; the flash voltage is fixed by eFuse so GPIO45 is not a live strap here. Self-test (PSRAM, 26 pins, Wi-Fi, Bluetooth LE) passed. The addressable LED is on GPIO48 (seen by the owner). The native USB socket and the wiring of the three plain LEDs were not examined.

## 2026-11-28: Classic ESP32 dev board with ESP-AT, and a generic dev-board self-test

New `board/research_notes/esp32_devkit_at_firmware_examination.md` and `board/esp32_devkit_test/`: a CP2102 development board (ESP32-D0WD-V3) that arrived running Espressif's AT firmware. AT commands do not answer on the USB port because the AT port is UART1 on GPIO16/17; the image carries RSA private keys, most likely the stock sample ones (not compared); country and channel range are compiled into its parameter block. The self-test (pull classification, bridge and drive checks on 20 pins, Wi-Fi and Bluetooth LE scans) passed. The AT port itself was not exercised.

## 2026-11-28: DIYMall ESP32-C5 mini examination and radio checks

New `board/research_notes/diymall_esp32c5_mini_examination.md` and `board/c5_bandscan/` (work of 2026-11-27, published now): an ESP32-C5 board read through the ROM and from the seller's schematic, with a per-range dual-band Wi-Fi scan and a Bluetooth LE and IEEE 802.15.4 survey. The external antenna connector is not in circuit unless a 0 Ω link is moved; the seller's pinout labels the UART TX pad with a USB pin's number; the factory firmware is, from its strings, a Wi-Fi test sketch that prints on the UART pads, not AT firmware. Wi-Fi on both bands and Bluetooth LE worked on the on-board antenna and the 802.15.4 receiver ran; two identical scans differed by up to 5 dB in the 5 GHz means.

## 2026-11-28: LilyGO T3 V1.6.1 examination and self-test

New `board/research_notes/lilygo_t3_v161_examination.md` and `board/t3_v161_test/`: a LilyGO T3 (LoRa32) V1.6.1 with a 915 MHz SX1276, identified through the ROM and tested with a firmware that never transmits. The board turned out to be the TCXO build, whose radio stays in sleep until GPIO33 is driven high while SPI still answers; the marking does not distinguish it from the crystal build. Also recorded: an OLED left mid-byte by a reset holding SDA low (the test now clocks the bus free), 4.3 V on the battery pin meaning no battery, and the boot straps on the SD and radio buses. Not tested: transmit, packet reception, SD with a card, battery operation.

## 2026-11-28: LilyGO ESP32-S2 dongle factory firmware reading

New `board/research_notes/lilygo_t_dongle_s2_factory_firmware.md`: a LilyGO T-Dongle ESP32-S2 (unidentified when it arrived; the owner later confirmed the model, and the vendor's pin list matches the pins read from the image) read through the ROM loader (chip, flash, eFuses, security state), its 4 MB flash backed up and verified, and the factory image disassembled for its pin map (ST7789 on GPIO33 to GPIO38, SD card over SPI on GPIO10 to GPIO13, I2C connector on GPIO43/44, LED on GPIO39). Six items for the guides: the I2C connector sits on the UART0 pins, the factory test waits for the vendor's Wi-Fi with no timeout, the image and NVS hold that network's password in plain text, the `esptool` sequence that works on a chip with only native USB, an old factory core is not a recommendation, and the factory image is the pin map when there is no schematic. In that first pass nothing was flashed to the board, and the display, card slot and connector were not exercised.

New `board/s2_dongle_test/`: a self-test for that board (display pattern, PSRAM write and read, I2C line check and scan, SD probe, Wi-Fi scan, pull classification), run on it once: PSRAM 8 MB clean, I2C lines free with no external pull-ups. `temperatureRead()` reset the board through the interrupt watchdog in the first session. The S2 driver's wait for the sensor's ready flag has no timeout (source); a debug build (`s2_tempdbg`) could not make the fault return in fourteen contexts, so the cause is open, and the self-test now checks the flag with a timeout before calling the driver. The owner confirmed the display, LED and BOOT rerun by eye; a card and an I2C device have not been tried.

The vendor's repository (Xinyuan-LilyGO/T-Dongle-ESP32S2 at `86471ff`) was read afterwards: its test firmware is byte-identical to the image on the board, its source confirms the disassembly, and its schematic adds a DIP switch that cuts the USB data lines, a socket that shares the plug's bus and 5 V, a write-only display, and a four-pin header drawn as UART0 where the sketch uses I2C. Repository traps are listed in the note.

Board inventory guide: Practice 3 gains the backup-and-read step and the UART0-pin check, with two checklist lines and two common mistakes.

## 2026-11-27: P4 reference manual reading, header probe complete, self-test published

New `board/research_notes/esp32_p4_trm_reading.md`: the ESP32-P4 Technical Reference Manual (Version 1.0) read against each practice of the P4 guide. Changes to the guide from it: the boot-mode table is finer than stated (GPIO35 and GPIO36 both low is SPI Download Boot when GPIO37 is low and GPIO38 high, and invalid otherwise); straps are sampled at Chip Reset and the latch is readable in `GPIO_STRAPPING`; GPIO37 is `UART0_TXD` by default and drives high after reset whatever console the application picks; the 3.3 V LDO setting is a bypass of the input rail and channels 2 to 4 are switched only by software; an application can reboot into the ROM downloader through `LP_SYSTEM_FORCE_DOWNLOAD_BOOT`; and the USB Serial/JTAG port resets the chip when the host sets RTS with DTR clear. Two inconsistencies inside the manual are recorded. Nothing in the manual contradicts the guide's revision, LDO-channel or pin-function statements; it gives no regulator current limit.

Correction: the validation note said that opening the USB Serial/JTAG port with DTR and RTS asserted could reset the chip and that setting both false was safe. Measured, it is the other way round with pyserial on macOS: opening with both false restarts the board (pyserial clears DTR first, leaving RTS set with DTR clear), opening with the defaults does not. A header-probe run was lost to this before it was found.

Header positions: the self-test's jumper probe has now confirmed the GPIO at all 47 signal positions of J6 and J7 against the manual's tables; the pinout note's limit paragraph says so.

New `board/p4_hwtest/`: the self-test firmware used for these measurements (ESP-IDF through PlatformIO, one environment for chips before v3.0 and one for v3.x; only the v3 environment has run on hardware). README and USAGE list it.

## 2026-11-27: WT9932P4-TINY pinout and factory firmware reading

New `board/reports/WT9932P4-TINY pinout.md`: both headers, the card socket, the two FPC connectors and the on-board functions, each with the user manual's entry beside the function Espressif's `soc` headers and datasheet give, and a status (ok, wrong, omitted, open). Eleven corrections, among them the BOOT button (GPIO35, confirmed by 14 logged presses), three of the four JTAG names, IO41 and IO42 as SD D2 and D3, and GPIO43 working as an input. Which GPIO sits at which header position still rests on the manual; no position was probed.

New `board/research_notes/wt9932p4_tiny_factory_firmware.md`: what the board's factory firmware does (peripheral probe with an LED verdict, a USB test-fixture protocol, 39 fixture pins), read from a flash dump and from its boot log, and a practice-by-practice comparison with the P4 guide. Contrary to the guides: console on UART0 pins that are also header and fixture pins, four floating straps wired to the fixture, the SD card powered from the 50 mA LDO channel, that channel released while pins it supplies stay in the fixture list, a fixed USB serial number, no core dump, and a `-dirty` build. A bare board shows red, which means "no peripherals", not a fault. The vendor image is not in the repository and the fixture protocol was read, not exercised.

## 2026-11-27: ESP32-P4 bring-up practices

New `board/reports/ESP32-P4 bring-up practices.md`, from a review of the Wireless-Tag WT9932P4 TINY user manual against the ESP32-P4 datasheet (pre-release v0.7), ESP-IDF source (v5.5.5, with the revision Kconfig compared across nine releases), the esptool P4 pages and arduino-esp32 3.3.12. Six practices: chip revision v1.x versus v3.x and what each IDF release builds by default, the three USB functions, the console on a board with no USB-UART bridge, the strapping pins GPIO34 to GPIO38, the on-chip LDO channels, and checking a third-party manual's pin tables. The manual's BOOT pin, JTAG pin names and SD connector table are wrong (`board/research_notes/wt9932p4_tiny_manual_validation.md`). One board was measured: as delivered it runs factory test firmware on the high-speed port and esptool cannot reach the ROM through it; through J3 the ROM reported revision v3.2, 16 MB flash and no secure boot or flash encryption. New `board/p4_hwtest/`, an ESP-IDF self-test (flash, PSRAM read-back, die temperature, LDO channel 4, GPIO pulls and bridges, I2C scan, LED) that passed 7 of 7 on that board after the factory image was backed up. Not done: the note has not had the two-reviewer check the other guides had, and the MIPI lanes, the SD socket and the LDO output voltages were not tested.

## 2026-11-22: ESP32 ADC practices

New `board/reports/ESP32 ADC practices.md`. An unsourced draft on the ESP32-S3 ADC was checked claim by claim against the S3 datasheet v2.2, ESP-IDF v5.5.1 documentation and source, and arduino-esp32 3.3.12 (`board/research_notes/adc_validation.md`): the pin split, effective ranges, errors and measurement conditions held; ten claims did not (ULP operand order, an indefinite wait on ADC2, a bottom deadband that belongs to the classic ESP32, ADC2 in DMA mode, a universal 0 dB default); seven could not be verified and were left out. The guide has seven practices (ADC1 over ADC2, attenuation by voltage, calibrated millivolts, the 100 nF capacitor and averaging the datasheet assumes, pin conflicts and power-up glitches, continuous mode, ULP), reference code for the IDF and Arduino, and a table for nine chips from their datasheets and `soc_caps.h`: the C6, H2, C5, C61 and P4 specify 0 to 3300 mV at the top setting where the S2, S3 and C3 stop at 2300, 2900 and 2500 mV; the C3's ADC2 is withdrawn; the S3 is the least accurate at the top setting (±50 mV). Reviewed by Codex and Antigravity/Gemini: 32 findings, corrections applied, among them that Arduino's per-pin attenuation call is ignored before the first read and that an omitted `.atten` in the IDF is 0 dB. README, USAGE and manifest updated.

## 2026-11-06: Second adversarial review round, aimed at everything changed since 2026-11-03

Codex and Antigravity/Gemini each read the four guides again with a map of the changed lines. 36 findings, 31 accepted and fixed, 4 rejected on inspection of the pinned sources (Gemini's C6 strapping roles and its claim that `jpeg_buffer_size` does not exist were both wrong; the factory-burned `VDD_SPI` eFuse on 1.8 V modules could not be verified; the `vTaskSuspend` caveat stands as written). What changed on hardware-relevant code: the power guide's shutdown no longer calls `Serial.flush()` at all, the BOOT-release wait is bounded and reads the pad as RTC IO, the low-battery debounce is a minute by elapsed time, the sampler writes each boundary once and re-reads the clock after its delay; the inventory sketch's SDMMC probe is guarded by `SOC_SDMMC_HOST_SUPPORTED` and its I2C pre-check lets the pull-ups settle. Corrections of this week's text: `CONFIG_ESP32S3_DEBUG_OCDAWARE=y` means an attached debugger does get the panic (Practice 13); only a second GDB watchpoint conflicts; the OTA self-test must be local, with a deadline, a bootable fallback and a bootloader built with rollback (Practice 12); the millivolt call's failure value on each core; ADC2 failure is intermittent on the S3; GPIO19/20 do show in the GPIO table as `USB_DM`/`USB_DP`; S3 GPIO3 is only a strap once `EFUSE_STRAP_JTAG_SEL` is burned; the 1.8 V over-voltage direction and GPIO47/48; `0x106` also means "answered but unrecognised"; `setPins()` exists on the classic ESP32 and checks the fixed pins.

## 2026-11-06: ADC gotcha and other software-relevant items from a hardware blueprint

From an external hardware-design blueprint, the items that bear on firmware, each checked against sources: board inventory Practice 2 gains the ADC bullet (ADC1 and ADC2 pin lists for the ESP32 and S3; ADC2 shared with Wi-Fi, `ESP_ERR_TIMEOUT` under IDF 4.4 on the classic ESP32; arduino-esp32 3.3.12 `analogRead()` drops the error and returns 0 with no log line, 2.0.14 logs it; eFuse calibration through `analogReadMilliVolts()`, 1000 to 1200 mV reference spread; attenuation ranges), partition-slot ceilings from the 3.3.12 stock tables, eFuse permanence, and strapping pins for the classic ESP32, C3 and C6 from their datasheets; power guide Practice 2 restated with the same ADC facts, Practice 1 adds the regulator's dropout as a cause of brownout resets, Practice 6 adds the sleeping-board budget (the 100 k divider alone bleeds 21 µA). Checklists, mistakes and sources updated. The blueprint's PCB, antenna, certification, thermal and Type-C hardware sections were judged out of scope for a firmware repository.

## 2026-11-06: Five more reviewer omissions added

Second batch from the Gemini omission list, after the author's decision: debugging guide Practice 13, the S3's built-in USB JTAG (no probe; `debug_tool = esp-builtin`; the prebuilt libraries reboot on panic so it is for live debugging, not post-mortem; one of the two watchpoints is already taken by the end-of-stack check; OpenOCD disables the watchdogs on halt); board inventory Practice 3, S3 strapping pins and the `VDD_SPI` voltage set by GPIO45 or eFuse, with the 1.8 V module caveat, and Practice 2, which peripheral `Serial` is bound to (from the two USB macros) and an I2C line check before the scan, carried into the sketch; camera guide Practice 4, the classic ESP32's SDMMC pins fixed by the IO MUX against the S3's GPIO matrix. Sources pinned; reconciliation note updated.

## 2026-11-04: Three reviewer omissions added

From the Gemini omission list of the 2026-11-03 review, after the author's decision: debugging guide Practice 12, let a bad OTA image revert itself (the 2.0.14 sdkconfig enables rollback, but `initArduino()` confirms the image before `setup()` unless `verifyRollbackLater()` returns true; confirm with `esp_ota_mark_app_valid_cancel_rollback()` after a self-test; one reset while pending reverts); power guide Practice 1, the TP4065 datasheet read at last (five-pin SOT-23, no thermistor input, R_PROG = 1050 / I_BAT so 2.2 kΩ is about 480 mA, thermal regulation of the die only), with a checklist item and a mistake row on charging inside a warm enclosure; camera guide Practice 6, what `Camera init error 0x105` means (`ESP_ERR_NOT_FOUND` from the probe in driver tags v2.0.0 to v2.0.15; the pinned commit returns `0x106`) and the 3.3 V rail as the usual hardware cause after a wrong board selection, with a checklist item and a mistake row. Reconciliation note updated; the remaining omissions stay listed there.

## 2026-11-03: Adversarial review of the debugging, power, board-inventory and camera guides

Two external reviewers (Codex; Antigravity/Gemini) read the four newest guides against a hunt list of facts, code, hardware safety, contradictions, over-claims, omissions and privacy. 37 findings accepted and fixed, 9 rejected on inspection of the pinned sources. The changes that matter on hardware: the battery guide's shutdown no longer calls `Serial.flush()` without a host (it never returns on 2.0.14 `HWCDC`), its low-voltage guard no longer waits for NTP, and `bootCheck()` reads the cell before releasing the panel-enable hold. Corrections elsewhere: charge-rate arithmetic (0.5 A is 1C at 500 mAh), SPIFFS page-pair cost, a missing `ieq()` helper, the back-stamp units, `ESP.getEfuseMac()` byte order and the revision format, the inventory's Classic-BT and camera columns (`SOC_BT_CLASSIC_SUPPORTED`, `SOC_I2S_SUPPORTS_LCD_CAMERA`), an SPI-plus-SDMMC card probe, `CAMERA_GRAB_WHEN_EMPTY` not guaranteeing a fresh frame, the "4MB addressable" comment scoped to the maintainer, and a warning that the RE:1.0 microphone and LED pins are the S3's octal-SPI lines.

## 2026-11-03: Battery and power guide; Practice 11 for the debugging guide

- New `power/reports/ESP32 battery and power practices.md`, field notes from adding a LiPo to the NerdMiner_v2 fork's board. Six practices: read the schematic for what the charger (TP4065, ~0.5 A, LED-only status), the 100k/100k sense divider on GPIO4 and the USB/battery power path really provide; ADC1 reads calibrated against a meter at the same instant (0.5 percent low raw, ±1 mV spread, float drift of 30 mV in ten minutes); a 60-day cell log on 5-minute boundaries after NTP in a SPIFFS ring that survives reboots and OTA; the arduino-esp32 2.0.14 `HWCDC` transmit timeout that becomes 100 ms after the first host and never resets on unplug, with the 5 ms fix and a buffer-draining test for "host present"; a 3.80 V cutoff under load with a one-minute debounce, a save-notify-panel-off-deep-sleep sequence with the panel-enable pin held, timer and BOOT-button wakes, a 3.95 V resume threshold and a boot-time check that does not pollute the reset log (bench-tested: asleep 6 s after the command, woke 9 min 52 s later, resumed cleanly); and a load budget that says what the battery is for. Reference implementation, checklist, mistakes.
- Debugging guide: Practice 11, never write a time-series record with an untrusted clock (wait for NTP, or back-stamp provisional entries from a monotonic counter), plus a checklist line and a common mistake. Sources now say the fork is in a private repository.
- README and USAGE rows, tag note and version line for the new guide; THIRD_PARTY_NOTICES extended to cover it.

## 2026-11-03: Camera sub-topic

- New `camera/reports/ESP32 camera best practices.md`: PSRAM bus width (quad vs octal) as the frame-rate limit on the S3, the `esp32-camera` driver's rules on frame buffers, grab mode and JPEG, sensor choice (OV2640 default; OV3660/OV5640 heat and FHD recording ceiling), pin budgets for SD, microphone and LED, a router across seven projects by job (MJPEG2SD, ESP32-RTSPServer, esp32cam-rtsp, nopnop2002's IDF publishers, micropython-camera-API, ESPHome, ESP3D) with licences and board-profile coverage, board identification from the boot log, and a worked example of a no-name `ESPS3 RE:1.0` board with its pin map cross-checked across three projects and a vendor page. Every claim in the pasted project list was verified; `camera/research_notes/camera_repos.md` records the checks.

## 2026-11-03: Board inventory note and the Cheap Yellow Display family

- New `board/reports/ESP32 board inventory.md`, the step before the routers. arduino-esp32 3.3.12 already ships a chip debug report (`cores/esp32/chip-debug-report.cpp`) that prints chip model, package, revision, feature bits, internal and PSRAM memory, flash geometry and mode, every partition, software versions, board macros and, after `setup()`, the peripheral manager's table of claimed GPIOs; it runs at debug level 4 or when the sketch defines `ENABLE_CHIP_DEBUG_REPORT`. The note explains how to turn it on, what it leaves out (reset reason, flash-encryption and secure-boot state, `SOC_*_SUPPORTED` capability macros tabulated for seven targets from ESP-IDF v5.5.1, I2C scan with a usual-suspects address table, SD probe, a real PSRAM allocation test, running image and OTA state), how to identify a board rather than its module, and a one-screen starting sheet with a trimmed sketch. Linked from README, USAGE and the GUI guide's router.
- GUI guide: Cheap Yellow Display rows in the Practice 15 table and the router, four CYD gotchas (two-USB inverted colours and gamma, the ST7789 clone, two SPI buses for three devices, the EN-capacitor auto-reset fix), and a Sunton-family row; sources pinned. `manufacturer_repos.md` gained a CYD section reading the community hub and the esp32-smartdisplay library and board definitions.
- `TODO/` added to `.gitignore` as a working folder.

## 2026-11-03: GUI guide, manufacturer rows for the router and Practice 15

- Checked the 34 repositories in a third-party "ESP32 board manufacturers" directory (M5Stack, Seeed, Adafruit, Waveshare, SparkFun, DFRobot, LILYGO, Espressif, PlatformIO) through the GitHub API, and read each maker's display repositories for bring-up guidance. Results and commit pins in `GUI/research_notes/ESP32 GUI best practices/manufacturer_repos.md`. Two corrections to the directory: the M5Stack-Avatar URL does not exist (the project is `meganetaaan/m5stack-avatar`), and SparkFun's ESP32-S3 board repository has not been pushed since 2024-11. One omission: `espressif/esp-bsp` is the vendor-neutral display bring-up path on ESP-IDF.
- Practice 15 gained a by-manufacturer table (what to flash first, the maker's current library and licence, the trap to know), the count of vendor board variants in arduino-esp32 3.3.12 (118), and a note that the official PlatformIO platform v8.0.0 (2026-10-19) now supports Arduino core 3.3.12, so pioarduino is no longer the only route. Seven router rows and four gotcha rows added (M5Unified/M5GFX with the old libraries deprecated, Waveshare per-board repos and the P4 `ChipVariant` split, esp-bsp and its Generic BSP, Adafruit_GFX, Seeed Round Display setup traps, DFRobot_GDL, hand-written pin maps).

## 2026-11-03: GUI guide, vendor bring-up practice from the LilyGO repositories

- Read LilyGO's `lilygo_device_driver_example` and `lilygo_device_driver` (ESP-IDF 5.5, C++, GPL-3.0; five ESP32-P4/C5 boards), plus the T-Display-S3, LilyGo-AMOLED-Series, LilyGoLib, LilyGo-Display-IDF and LILYGO-Spark repositories, all pinned to commits. The driver example is not a library this Arduino guide can route to, but its `screen_lvgl` example's order of operations (controller self-test patterns, software colour bars, BOOT-stepped mirror/shift/inversion/sleep checks, then the UI) is a bring-up ladder worth copying.
- New Practice 15: run the maker's example or factory firmware before writing UI code, keep it for triage, copy its pin map, power-enable pin and IDE settings; with the board facts from the maker's FAQs (T-Display-S3 GPIO15 power enable, `User_Setup_Select.h` overwritten by TFT_eSPI updates, the CDC-on-boot-without-USB claim marked unverified, T4-S3 TE pin, dependency pins, TFT_eSPI#3329 still open for the S3 parallel bus on cores above 2.0.14).
- New (d) vendor-documentation tag in the GUI guide; three rows in the display-type router (any LilyGO board on day one, LilyGoLib boards, P4/C5 boards), three gotcha rows, a checklist item, and a pinned vendor-repository block in the Sources. README and USAGE updated.

## 2026-11-03: Crash capture and debugging guide

- Added `debugging/reports/ESP32 crash capture and debugging practices.md`: field notes from a NerdMiner_v2 fork on a LilyGo T-Display S3 AMOLED (arduino-esp32 2.0.14, ESP-IDF 4.4.6) that rebooted seven times in three days without a usable record. Ten practices: a reset-reason ring paired with a previous-run snapshot in RTC memory; a timestamped, reconnecting serial logger pinned to the right port; where panic output goes; archiving the ELF of every flashed build by version and SHA prefix; which crash classes leave a core dump (interrupt-watchdog resets did not, because the watchdog fires again during the partition erase); decoding with matching tools; deliberate crash tests for all three classes; the inherited watchdog configuration; cross-core starvation on the shared SHA/AES lock after re-pinning tasks; and a service-side health signal. With a trimmed reference implementation, checklist and common mistakes.
- Linked from the README and USAGE; NerdMiner_v2 (MIT) recorded in `THIRD_PARTY_NOTICES.md`. The fork the guide cites is a private repository, and the guide says so; its reference implementation is the reachable form of that code.

## 2026-11-03: Appliance case study re-reviewed against the pinned source

- Re-read `aronreid/ups-to-esp32` at the pinned commit (fetched by hash) and checked the case study's project claims against it: every cited sdkconfig value, document anchor, header file and number (poll and recovery timings, crash-guard thresholds, login hashing and lockouts, update intervals and rollback evidence, display burn-in timings, regulator, capacitor and header details, memory figures) matches. All 35 external links resolve except the NUT documentation index, now pointed at `networkupstools.org/documentation.html`.
- Three caveats added: the pinned commit is a squashed publish commit on no branch or tag (nearest tags named); the host tests and tools the project's documentation cites are not in the published tree; the USB-C retrospective is a forum post, now tagged as such rather than (e).
- New research note, `appliance/research_notes/ups-to-esp32 project analysis.md`: what is novel in the project's design and implementation, drawn from its source, changelog and vendoring notes.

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
- New sub-topic report, `wifi/reports/pairble provisioning review.md`: the flow, what is worth copying, Arduino specifics and limits, then a read-only security review of the firmware and client, own reading plus two independent model-based reviews reconciled against the source. 33 numbered findings (none high; the medium ones: an unauthenticated BLE connection counts as a phone and knocks a provisioned device offline, 8-character proofs of possession fall to an offline search through the security 1 verifier, the SoftAP API trusts addresses but not Host/Origin and assumes the home LAN is not 192.168.4.0/24, the PoP reaches the setup host on the Android "Open in Chrome" hand-off), rejected external findings with reasons, a list of what was checked and found sound, and suggested issue titles.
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
