# ESP32-P4 bring-up practices

What to settle before the first build for an ESP32-P4 board, and what differs from the S3 and C-series habits the other guides assume. The worked board is the Wireless-Tag WT9932P4-TINY (WT0132P4-A1 module, 16 MB flash, 32 MB PSRAM, two USB-C ports, MIPI DSI and CSI connectors, no radio). Its user manual was checked claim by claim in [`wt9932p4_tiny_manual_validation.md`](../research_notes/wt9932p4_tiny_manual_validation.md); several of its tables are wrong, which is Practice 6.

## How to read this note

| Tag | Meaning |
|---|---|
| (h) | Espressif ESP32-P4 Series Datasheet, pre-release v0.7, read 2026-11-27 |
| (e) | Espressif documentation: ESP-IDF v5.5.1 Programming Guide for the P4, or the esptool P4 pages |
| (s) | Pinned source read: ESP-IDF v5.5.5, with one Kconfig file compared across nine releases; arduino-esp32 3.3.12 |
| (t) | Espressif ESP32-P4 Technical Reference Manual, Version 1.0; what was read is listed in the [TRM reading](../research_notes/esp32_p4_trm_reading.md) |
| (d) | The board maker's manual: WT9932P4 TINY User Guide V1.0, 2025-08-06 |
| (m) | Measured on one WT9932P4-TINY on 2026-11-27, from the USB host side only |
| (i) | Inference or recommendation from this note |

Limits. One board was measured: through J3 the ROM reported revision v3.2, 16 MB flash, and secure boot and flash encryption disabled; the factory image was backed up and the self-test in `board/p4_hwtest` passed 7 of 7 (m, validation note); a jumper probe confirmed the GPIO at every header position. The MIPI lanes, the high-speed USB port as a peripheral of our own firmware, the SD socket (not fitted) and the LDO output voltages were not tested. The manual's schematic pages are images too coarse to read, so every statement about what a board net connects to rests on the manual's tables (d). The datasheet is a pre-release.

## Practice 1: read the chip revision before choosing a toolchain

**What.** Find out whether the chip is revision v1.x or v3.x, then pick the ESP-IDF release, the one Kconfig option and the Arduino menu entry that match it. A binary built for one family is refused by the other.

**Why.** "Support of ESP32-P4 rev. <3.0 and >=3.0 is mutually exclusive"; the two "have huge hardware difference" (s, `Kconfig.hw_support`). The bootloader compares the chip's revision with the minimum and maximum the image was built for and logs `chip revision check failed. Required >= v%d.%d, found v%d.%d.` or the `<=` form (s, `bootloader_common_loader.c`). The same part number is sold in several revisions (h, section 1.3), so the marking on the module does not settle it. What each release builds by default (s):

| ESP-IDF release | `CONFIG_ESP32P4_SELECTS_REV_LESS_V3` | Default build accepts |
|---|---|---|
| v5.3.4, v5.4.2, v5.4.3, v5.5.1 | does not exist | v0.1 to v1.99 only |
| v5.4.4, v5.5.2 | exists, default `y` | v0.1 to v1.99; clear the option for v3.x |
| v5.5.3, v5.5.4, v5.5.5 | exists, default `n` | v3.1 to v3.99; set the option for v0.x and v1.x |

The default CPU frequency follows the same switch: 360 MHz with the option set, 400 MHz without it, and 400 MHz on older silicon only through an option marked experimental (s, `Kconfig.cpu`). PSRAM at 250 MHz is offered only for v3 (s, `Kconfig.spiram`).

**How.** `esptool chip-id` prints the revision once the chip is in its ROM download mode. In the IDF, set or clear `CONFIG_ESP32P4_SELECTS_REV_LESS_V3` explicitly in `sdkconfig.defaults` instead of inheriting whatever the installed release defaults to. In arduino-esp32 3.3.12 the board menu "Chip Variant" has "Before v3.00" (`esp32p4_es` libraries, 360 MHz), which is the default, and "v3.00 or newer" (`esp32p4`, 400 MHz) (s, `boards.txt` and the two prebuilt `sdkconfig` files). The [GUI guide](../../GUI/reports/ESP32%20GUI%20best%20practices.md) records the same switch from a board maker's side.

## Practice 2: know which USB port is which

**What.** The P4 has three USB functions on three pin pairs. Flash and debug on the USB Serial/JTAG port; treat the high-speed port as the product's port.

**Why.** USB Serial/JTAG is on GPIO24 and GPIO25, the full-speed OTG controller on GPIO26 and GPIO27, and the high-speed OTG controller on dedicated `USB_DM`/`USB_DP` pins with their own PHY supply (h). An eFuse, `EFUSE_USB_PHY_SEL`, exchanges the two full-speed PHYs (h, t). On the worked board, J3 is the USB Serial/JTAG port and J4 is the high-speed port, which can act as a host and supply 500 mA (d).

The ROM can download over USB Serial/JTAG, over UART0, and over the high-speed OTG port, though on that port only at full speed; the full-speed OTG port "does not support device firmware upgrade" (h, Table 3-3). That is the ROM. Once an application owns the high-speed port, the port is whatever the application makes it.

Measured on the worked board through J4, as delivered: a high-speed composite device with vendor id `0x303A`, product id `0x4001`, product string "Wireless_Tag Factory DUT" and one CDC serial port, printing a factory-test status line every second. `esptool` 5.4.0 on that port could not connect ("Invalid head of packet"), and the firmware kept running, so the DTR/RTS sequence did not reset it (m). A vendor's application CDC port is not a flashing port unless the firmware implements a reset into the ROM (i); the chip provides one, the `LP_SYSTEM_FORCE_DOWNLOAD_BOOT` register followed by a CPU reset (t).

The USB Serial/JTAG port acts on the host's RTS and DTR lines in hardware: RTS set with DTR clear resets the chip, DTR set with RTS clear arms download mode, and both set does nothing (t, Table 56.3-2). That is how esptool works without buttons, and it means a host program can reset the board just by opening the port. Measured: pyserial on macOS told to open with both lines false restarted the board on every open; opened with its defaults, both asserted, it did not (m).

**How.** For flashing, logs and JTAG, use the USB Serial/JTAG port: esptool can reset the chip through it without a button (e). To use the high-speed port for flashing, hold BOOT, tap RESET, then release BOOT; the device that appears then is the ROM's, with a different port name (e, i). When a script must read a running board through the USB Serial/JTAG port without disturbing it, check that an open does not restart it (print the uptime, open twice), and never leave RTS set with DTR clear. Firmware that needs the lines for itself can set `USB_SERIAL_JTAG_USB_UART_CHIP_RST_DIS` (t). The port is powered down in deep sleep, and a write with no host listening never completes, so code that writes the registers directly needs a timeout (t, section 56.4).

## Practice 3: decide where the console goes

**What.** Choose the console deliberately. With the default settings a P4 board that has no USB-UART bridge prints to the USB Serial/JTAG port but cannot be typed at.

**Why.** UART0 is GPIO37 (TX) and GPIO38 (RX) (s, `uart_pins.h`). The IDF's default primary console is UART0, with USB Serial/JTAG as a secondary, output-only console; the Kconfig help says that for input or blocking output "please change the primary config to `ESP_CONSOLE_USB_SERIAL_JTAG`" (s). The worked board has no bridge chip: UART0 reaches only header pins (d). The ROM prints to both UART0 and USB Serial/JTAG by default (h, section 3.3). arduino-esp32 3.3.12 builds its P4 libraries with the same default, and its P4 board menu defaults to "USB-OTG (TinyUSB)" with "USB CDC On Boot" disabled (s).

**How.** IDF: `CONFIG_ESP_CONSOLE_USB_SERIAL_JTAG=y` when a REPL or panic output with input is wanted on the USB cable. Arduino: set USB Mode to "Hardware CDC and JTAG" and enable CDC On Boot if `Serial` should be the USB Serial/JTAG port; the [debugging guide](../../debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md) covers what `Serial` binds to. Leave GPIO37 and GPIO38 free if an external adapter may ever be needed. Whatever console the application chooses, GPIO37 is `UART0_TXD` by IO MUX default and is an output driving high from the release of reset until firmware reconfigures it, and the ROM prints on it (t, Table 11.14-1); do not connect it to something that drives the line or that must not see a high level at power-up.

## Practice 4: keep GPIO34 to GPIO38 quiet at reset

**What.** Five pins are straps. Do not let anything on a header drive them during reset.

**Why.** GPIO35 to GPIO38 select the boot mode, GPIO36 also gates ROM printing to UART0, and GPIO34 selects the JTAG signal source once an eFuse enables that choice. Only GPIO35 has a pull (weak pull-up); GPIO34, GPIO36, GPIO37 and GPIO38 float, and the datasheet says GPIO34 "must be controlled by the external circuit that cannot be in a high impedance state" where it matters. Straps are latched at reset and must hold for 3 ms after `CHIP_PU` rises (h, section 3). Download mode is GPIO35 low with GPIO36 high; "the strapping combination of GPIO36 = 0 and GPIO35 = 0 is invalid and will trigger unexpected behavior" (e, esptool boot-mode page). The reference manual is more exact: with both low, GPIO37 low and GPIO38 high selects a third mode, SPI Download Boot, and the remaining patterns are invalid; GPIO37 and GPIO38 matter only then (t, Table 13.2-2). The pins are sampled at Chip Reset and the values held until power-down, and the latched value can be read back from `GPIO_STRAPPING` (t, section 13.1); a reset through the USB Serial/JTAG port is a smaller reset, which is why that port uses a download-mode flag instead of the pins (t, i).

On the worked board GPIO34, GPIO36, GPIO37 and GPIO38 are all on header J7, and GPIO35 is not on a header (d); it is the BOOT button, shown by 14 logged presses and by the factory firmware's button setup (m, f). A peripheral that holds GPIO36 low makes a press of BOOT select an invalid combination or SPI Download Boot, which the usual tools do not use (i).

**How.** Put nothing with a strong low level on GPIO36. Use GPIO34 to GPIO38 last, and for signals that are high-impedance or high until firmware runs. The boot ROM's second line, `rst:0x… boot:0x…`, reports the latched strap value (e); read it when a board will not enter or leave download mode.

## Practice 5: the on-chip LDO channels are part of the pin map

**What.** Four regulator outputs on the chip power the flash, the PSRAM and up to two external rails. Before using a pin or connector, find which channel feeds it and switch that channel on in firmware.

**Why.** Channel 1 (`VDDO_FLASH`) and channel 2 (`VDDO_PSRAM`) are reserved by default for flash and PSRAM (s, `Kconfig.ldo`). Channels 3 and 4 (`VDDO_3`, `VDDO_4`) are adjustable, 0.5 to 2.7 V or the 3.3 V rail, and each "output 50 mA current at the maximum" (h, Tables 2-12 and 2-13). The 3.3 V setting is a bypass mode that passes the `VDD_LDO` input through, not a regulated output; only channel 1 can be switched by the power-management state machine, so channels 2 to 4 stay off until software enables them; and the reference manual prescribes current limiting while a channel's output capacitor charges, which matters to code that writes the PMU registers instead of using the driver (t, section 16.4.2.9). The driver warns of a 50 to 100 mV deviation and that an adjustable channel has a single owner (e). `esp_ldo_acquire_channel()` "can't automatically search a LDO channel for you, you must specify a LDO channel ID manually, based on your schematic" (e).

Two uses come up on every display or storage board:

- **MIPI PHY.** `VDD_MIPI_DPHY` supplies the DSI and CSI pins (h). Espressif's DSI example powers it from channel 3 at 2500 mV, with the comment that it "can source from the internal LDO regulator or from external LDO chip" (s). The reference manual's own example is "VO3 powering MIPI D-PHY (2.5 V, LDO mode)" (t). Which one a given board uses is a schematic question; the worked board's manual does not say, but its factory firmware is configured for channel 3 at 2500 mV ([firmware reading](../research_notes/wt9932p4_tiny_factory_firmware.md)).
- **SD card.** SDMMC slot 0 is fixed to GPIO39 to GPIO48 (CLK 43, CMD 44, D0 to D3 on 39 to 42, D4 to D7 on 45 to 48), and those ten pins are the whole `VDD_IO_5` domain (s, h). `SOC_SDMMC_IO_POWER_EXTERNAL` is set: the host needs a power-control handle, and Espressif's example creates one with `sd_pwr_ctrl_new_on_chip_ldo()` (s). On the worked board the manual gives the level of GPIO39 to GPIO48 as "0 V / LDO_VO4" and wires the card's supply pin to `LDO_VO4` as well (d).

**How.** For every pin in the `VDD_IO_5` group, acquire the channel that feeds it at the level the attached part needs before driving the pin; do not assume 3.3 V (i). If a card is powered from channel 4 as the worked board's manual shows, the datasheet's 50 mA ceiling is below what many cards draw while writing, so test sustained writes before trusting it, or power the card from the 3.3 V rail and keep channel 4 for the pin domain (i). Keep the flash and PSRAM reservations on unless the schematic shows those parts powered some other way.

## Practice 6: check a third-party manual's pin tables against Espressif's

**What.** Before wiring from a board manual, compare its pin functions with `soc` headers or the datasheet.

**Why.** The worked board's manual (d) contradicts Espressif's sources in four places:

| Manual says | Espressif says |
|---|---|
| BOOT button "connected to IO25" | Boot mode is GPIO35 (h); GPIO25 is USB Serial/JTAG D+ (h). The manual's own strap table uses GPIO35 |
| Header: IO5 "JTAG MTCK", IO4 "MTDI", IO3 "MTMS", IO2 "MTCK" | GPIO2 MTCK, GPIO3 MTDI, GPIO4 MTMS, GPIO5 MTDO (s, `io_mux_reg.h`) |
| SD connector: all six signal pins "DATA2 in 4-wire SDIO" | 43 CLK, 44 CMD, 39 D0, 40 D1, 41 D2, 42 D3 (s, `sdmmc_pins.h`); the manual's header table agrees with this |
| "USB 2.0 Type-A" for J4 | The board has two Type-C sockets (d, photographs) |

The manual also labels the block diagram "360MHz", which is true only of pre-v3 silicon (Practice 1). The reference manual's IO MUX table agrees with the `soc` headers on every one of these (t, Table 11.14-1). Every pin, with the manual's entry beside the corrected one, is in [WT9932P4-TINY pinout](WT9932P4-TINY%20pinout.md).

**How.** Treat a mismatch as a reason to trace the net, not to pick a side. The two FPC connectors on the worked board take different cables: same-side contacts for DSI, reversed for CSI, and pin 1 of each is a 3.3 V output that must not be fed (d).

## Other differences worth knowing

- **Bootloader offset.** The second-stage bootloader is at `0x2000` on the P4 (and the C5), `0x1000` on the ESP32 and S2, `0x0` elsewhere (s). A hand-written `esptool write-flash` line copied from an S3 project puts it in the wrong place; the ROM then reports `Invalid header` (e).
- **No radio.** Wi-Fi and Bluetooth need a companion chip; the worked board has none. See the [WiFi guide](../../wifi/reports/ESP32%20WiFi%20best%20practices.md).
- **Pins.** 55 GPIOs, GPIO0 to GPIO54; the low-power domain is GPIO0 to GPIO15 (s). GPIO2 to GPIO5 are JTAG and GPIO24 and GPIO25 are USB Serial/JTAG by default (h). ADC pins are in the [ADC guide](ESP32%20ADC%20practices.md).
- **PSRAM.** In the package, 16 or 32 MB, 16-line mode at 200 MHz by default, and DMA-capable, including for SDMMC transfers (h, s). It is still off until `CONFIG_SPIRAM` or the Arduino PSRAM menu enables it (s).
- **Supply.** The worked board's manual asks for 5 V at 1 A and warns that a weak port may stop it starting (d). Not measured here.

## Pre-flight checklist

- [ ] Chip revision read with `esptool chip-id`, and the IDF release, `CONFIG_ESP32P4_SELECTS_REV_LESS_V3` and Arduino "Chip Variant" chosen to match.
- [ ] Factory flash backed up before the first write (`esptool read-flash 0 ALL`).
- [ ] Cable on the USB Serial/JTAG port for development.
- [ ] Console choice made: UART0 with a secondary USB output, or USB Serial/JTAG as primary.
- [ ] Nothing drives GPIO34 to GPIO38 at reset; GPIO36 is never held low; nothing fights GPIO37, which drives high after reset.
- [ ] Host scripts that open the USB Serial/JTAG port checked not to reset the board.
- [ ] Every LDO channel the board uses is identified from the schematic and acquired in firmware at the right voltage.
- [ ] Manual pin tables checked against `soc` headers for every pin used.
- [ ] Bootloader offset `0x2000` in any manual flashing command.

## Sources

Read 2026-11-27.

- ESP32-P4 Series Datasheet, pre-release v0.7: sections 1.2 and 1.3 (variants, chip revision), Table 2-1 (pin power domains), 2.3.4 (restricted pins), Tables 2-12 and 2-13 (power pins, regulators), section 3 (strapping, boot mode, ROM printing, JTAG source), USB sections. https://www.espressif.com/sites/default/files/documentation/esp32-p4_datasheet_en.pdf
- ESP32-P4 Technical Reference Manual, Version 1.0 (PDF dated 2026-11-16): Chapter 13, Chapter 56, section 16.4.2.9, Table 11.14-1, section 12.1. What it adds to each practice is in [`esp32_p4_trm_reading.md`](../research_notes/esp32_p4_trm_reading.md).
- ESP-IDF source at v5.5.5: `components/soc/esp32p4/include/soc/soc_caps.h`, `sdmmc_pins.h`, `uart_pins.h`, `components/soc/esp32p4/register/hw_ver1/soc/io_mux_reg.h`, `components/soc/esp32p4/usb_dwc_periph.c`, `components/esp_hw_support/port/esp32p4/Kconfig.ldo`, `components/esp_system/port/soc/esp32p4/Kconfig.cpu`, `components/esp_psram/esp32p4/Kconfig.spiram`, `components/esp_system/Kconfig`, `components/bootloader/Kconfig.projbuild`, `components/bootloader_support/src/bootloader_common_loader.c`, `components/hal/esp32p4/include/hal/ldo_ll.h`, `examples/peripherals/lcd/mipi_dsi`, `examples/storage/sd_card/sdmmc`.
- `components/esp_hw_support/port/esp32p4/Kconfig.hw_support` at v5.3.4, v5.4.2, v5.4.3, v5.4.4, v5.5.1, v5.5.2, v5.5.3, v5.5.4 and v5.5.5: https://github.com/espressif/esp-idf/blob/v5.5.5/components/esp_hw_support/port/esp32p4/Kconfig.hw_support
- ESP-IDF v5.5.1 Programming Guide: [LDO regulator](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32p4/api-reference/peripherals/ldo_regulator.html).
- esptool documentation, [ESP32-P4 boot mode selection](https://docs.espressif.com/projects/esptool/en/latest/esp32p4/advanced-topics/boot-mode-selection.html).
- arduino-esp32 3.3.12: `boards.txt` (`esp32p4.*`) and the prebuilt `esp32p4` and `esp32p4_es` `sdkconfig` files.
- Wireless-Tag, WT9932P4 TINY User Guide V1.0, 2025-08-06 (20 pages; not redistributed here).
- [`wt9932p4_tiny_manual_validation.md`](../research_notes/wt9932p4_tiny_manual_validation.md): the claim-by-claim check and the host-side measurements.
- [`wt9932p4_tiny_factory_firmware.md`](../research_notes/wt9932p4_tiny_factory_firmware.md): what the board's factory firmware does and where it departs from this guide.
