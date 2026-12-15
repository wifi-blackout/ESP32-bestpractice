# Validation of the WT9932P4 TINY user manual (2026-11-27)

The Wireless-Tag "WT9932P4 TINY User Guide" V1.0 (2025-08-06, 20 pages) was read page by page and its checkable claims compared with Espressif's ESP32-P4 datasheet (pre-release v0.7), ESP-IDF source (v5.5.5) and the esptool documentation, before anything went into `board/reports/ESP32-P4 bring-up practices.md`. One board was attached to a Mac by USB and observed from the host side. Tags as in the guide: (h) datasheet, (s) source, (e) Espressif documentation, (d) the manual, (m) measured, (i) inference.

The PDF has no text layer and several pages have overprinted or missing text (the table of contents, the DSI and CSI pin tables, parts of the header tables). The schematic pages are too coarse to read. Rows lost that way are listed at the end.

## Held

| Manual claim | Evidence |
|---|---|
| Module WT0132P4-A1; the photograph shows the marking N16R32 | 16 or 32 MB PSRAM in the package (h, Table 1-1). Read from the board: 16 MB flash, 32 MB PSRAM (m) |
| J3 is USB Serial/JTAG, full speed, on IO24 and IO25 | GPIO24/25 are the USB Serial/JTAG pair (h, section 2.3.4 and the USB pin table) |
| J4 is high-speed USB on dedicated pins | `USB_DM`/`USB_DP` are dedicated pins on `VDD_USBPHY` (h) |
| Strap table: SPI boot GPIO35 = 1; joint download GPIO35 = 0 and GPIO36 = 1 | (h) Table 3-3 |
| IO37 is UART0 TXD, IO38 is UART0 RXD, both straps | (s) `uart_pins.h`; (h) section 3.1 |
| IO34 and IO36 are straps | (h) Table 3-1 |
| Header table: IO43 SD CLK, IO44 SD CMD, IO39 DATA0, IO40 DATA1, IO45 to IO48 DATA4 to DATA7 | (s) `sdmmc_pins.h`, slot 0 |
| IO39 to IO48 are at the `LDO_VO4` level, and the SD supply can be set to 1.8 V | Those ten pins are the `VDD_IO_5` domain (h); `VO4` is adjustable 0.5 to 2.7 V or 3.3 V (h); `SOC_SDMMC_UHS_I_SUPPORTED` (s). That `VDD_IO_5` is wired to `VDDO_4` on this board rests on the manual alone |
| Build with `idf.py set-target esp32p4` | Target name is correct (s) |

## Did not hold

| Manual claim | What the sources say |
|---|---|
| BOOT button "connected to IO25" (section 2.2) | Boot mode is selected by GPIO35 (h); GPIO25 is USB Serial/JTAG D+ (h). The manual's own strap table uses GPIO35, and GPIO35 is absent from both headers, which is consistent with the button (i) |
| J6 pin 9 IO5 "JTAG MTCK", pin 10 IO4 "MTDI", pin 11 IO3 "MTMS", pin 12 IO2 "MTCK" | GPIO2 MTCK, GPIO3 MTDI, GPIO4 MTMS, GPIO5 MTDO (s, `io_mux_reg.h`) |
| J5 pin table: IO41, IO42, IO44, IO43, IO39, IO40 all "DATA2 in 4-wire SDIO" | 43 CLK, 44 CMD, 39 D0, 40 D1, 41 D2, 42 D3 (s) |
| J4 is a "USB 2.0 Type-A interface" | Both sockets in the photographs are Type-C, and the same page calls it a "Type-C Port" |
| Block diagram: "360MHz RISC-V" | 400 MHz maximum (h); 360 MHz is the IDF default for revisions below v3.0 only (s) |
| DSI connector pin 2 "Power input", note "Do not use as power input" | Self-contradictory; not resolved |
| CSI connector pin 5 IO1 "Camera battery reset" | Probably a camera reset or enable line (i); not verified |

## Could not be verified

- Which regulator feeds `VDD_MIPI_DPHY` on this board. Espressif's example uses on-chip channel 3 at 2.5 V (s); the manual is silent and the schematic unreadable.
- Whether the card socket's supply pin really is `LDO_VO4`, as the J5 table says. If so the datasheet's 50 mA limit for `VDDO_4` (h, Table 2-12) applies to the card.
- "IO43: output only if used as GPIO". Nothing in the datasheet's pin table marks GPIO43 as output-only. The self-test read GPIO43 high with the internal pull-up and low with the pull-down, so it works as an input (m).
- The I2C pair on IO7 and IO8 being shared by both FPC connectors (the pull-ups were measured, the routing to the connectors was not), and J3 taking priority over J4 for 5 V.
- The 500 mA host supply on J4, and the 5 V at 1 A supply recommendation.
- The link the manual gives for the IDF documentation points at v5.4.2. That release builds for pre-v3 silicon only (s), which says nothing certain about the chip on a board bought later.

## Measured from the USB host (m)

Board as delivered, cable on the port that turned out to be J4, nothing connected to the headers.

- Enumerates at high speed as vendor `0x303A`, product `0x4001`, manufacturer "Wireless-Tag", product "Wireless_Tag Factory DUT", serial "123456", one configuration, a CDC ACM interface pair (class 2 subclass 2, and class 10). This is application firmware using the high-speed OTG controller, not the ROM and not USB Serial/JTAG.
- The serial port prints one line per second without being asked: `WTFT/1 0 INFO board=WT9932P4-TINY pins=39 gpio_window=CLOSED uptime_ms=… retest=1`. Nothing was sent to the firmware's own protocol.
- `esptool` 5.4.0 `chip-id` on that port failed with "Invalid head of packet (0x57)"; `0x57` is the "W" of the status line. The uptime counter continued afterwards, so the DTR/RTS reset sequence had no effect on this firmware.
- Not obtained on this port: chip revision, flash and PSRAM identity, eFuse and security state, a flash backup. They need the ROM.

## Measured through J3 and the ROM (m)

Cable moved to J3 (silk "FUSB"), no buttons pressed.

- Enumerates at full speed as vendor `0x303A`, product `0x1001`, "USB JTAG_serial debug unit"; the serial number is the base MAC.
- `esptool` 5.4.0 reset the chip into the ROM by itself and reported ESP32-P4 revision v3.2, "Dual Core + LP Core, 400MHz", 40 MHz crystal, USB mode USB-Serial/JTAG.
- Flash: manufacturer `0x46`, device `0x4018`, 16 MB detected.
- `get-security-info`: secure boot disabled, flash encryption disabled, `SPI_BOOT_CRYPT_CNT` 0, all key blocks empty.
- The whole 16 MB was read back and `verify-flash` matched it against the chip. The image is the vendor's and is kept out of the repository.
- Factory image layout: bootloader at `0x2000` with minimum chip revision v3.1 and maximum v3.99, flash mode DIO at 80 MHz; partition table `nvs` 24 K at `0x9000`, `phy_init` at `0xf000`, one `factory` app of 6 MB at `0x10000`. So the factory firmware was built for v3 silicon, not with the IDF v5.4.2 the manual links to.

## Self-test run (m)

`board/p4_hwtest`, env `p4_rev3` (ESP-IDF 5.5.5), flashed over J3 after the backup, headers empty, nothing on the FPC connectors. Result: 7 passed, 0 failed.

- Flash 16 MB, JEDEC id `0x464018`. PSRAM 32 MB; 31 MB written and read back with no bad words in 1.2 s.
- Die temperature 18.2 °C. CPU 400 MHz.
- `esp_ldo_acquire_channel` for channel 4 at 3300 mV returned OK. The output voltage was not measured.
- Pull classification of 52 pins: nothing unexpected. GPIO7, GPIO8 and GPIO35 could not be pulled low by the internal pull-down, which fits external pull-ups on the I2C pair and the BOOT line. GPIO0, GPIO1, GPIO26 and GPIO27 followed the internal pulls.
- Walking-zero bridge test: no pin followed another.
- I2C scan on GPIO7/8: no devices, as expected with nothing attached.
- BOOT button: 14 presses were each logged as a falling edge on GPIO35 and started a rerun, so the button is on GPIO35 and not on IO25 as the manual says. The owner watched the LED settle on green after passing runs, which with the factory firmware's pin table confirms the WS2812 on IO51.
- 15 runs in one session: 14 passed, 1 failed with `gpio=35 at=BOOT state=held_low` and nothing else. That was the button pressed again while the pull test was reading GPIO35, a fault of the test and not of the board. The firmware now reports a low BOOT line during a run as INFO and keeps the FAIL lines of the last failed run across reruns. The changed build passed once after flashing; the ignored-press path itself has not been exercised.
- Host-side trap (m, macOS, pyserial): opening the USB Serial/JTAG port with `dtr=False; rts=False` set beforehand **resets the chip** (uptime restarted, `reset_reason=11`, the USB peripheral reset); opening with the pyserial defaults, both asserted, does not (uptime continued across three opens). pyserial clears DTR before RTS, and DTR low with RTS high is the reset request. An earlier version of this note had it the wrong way round, and a probe run was lost to it. The reference manual's Table 56.3-2 gives the rule: RTS set with DTR clear resets the chip ([TRM reading](esp32_p4_trm_reading.md)).
- Header positions (m): with the self-test's probe mode, a grounded jumper was touched to each signal position in order. J6 pins 1 to 26 and J7 pins 1 to 8, 10 to 13 and 15 to 23 reported the GPIO numbers of the manual's tables, 47 of 47; the last thirteen read back from the board as `39,38,37,36,34,33,32,26,27,28,29,30,31`.

## Rows lost to the PDF's rendering

DSI connector pins 10, 11, 13 and 14; CSI connector pins 10, 11, 13 and 14; the voltage column for J6 pins 24 to 26 and J7 pins 18 to 23; the description of J7 pin 21 (IO29); most of the contents page; both schematic pages.

## Header pin count

J6 carries 26 GPIOs and J7 carries 21, 47 in all. The eight that are not on a header are GPIO0, GPIO1 (camera connector), GPIO7 and GPIO8 (I2C on both FPC connectors), GPIO24 and GPIO25 (J3), GPIO35 and GPIO51 (LED) (d). The factory firmware reports `pins=39`; the eight header pins it leaves out are GPIO26, GPIO27 and GPIO39 to GPIO44, read from its pin table ([firmware reading](wt9932p4_tiny_factory_firmware.md)). The full corrected table is [WT9932P4-TINY pinout](../reports/WT9932P4-TINY%20pinout.md).
