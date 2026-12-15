# WT9932P4-TINY pinout, corrected against the supplied manual

Every pin of the Wireless-Tag WT9932P4-TINY, with what the maker's user manual says next to what Espressif's sources and one measured board say. Use it with [ESP32-P4 bring-up practices](ESP32-P4%20bring-up%20practices.md); the claim-by-claim record is in [`wt9932p4_tiny_manual_validation.md`](../research_notes/wt9932p4_tiny_manual_validation.md).

## How to read this note

| Tag | Meaning |
|---|---|
| (d) | The manual: WT9932P4 TINY User Guide V1.0, 2025-08-06 |
| (h) | Espressif ESP32-P4 Series Datasheet, pre-release v0.7 |
| (s) | ESP-IDF v5.5.5 source (`soc/esp32p4` headers) |
| (f) | The board's factory firmware, read from a flash dump and from its boot log ([analysis](../research_notes/wt9932p4_tiny_factory_firmware.md)) |
| (m) | Measured on one board (chip revision v3.2) on 2026-11-27 |
| (i) | Inference |

Status column: **wrong** means the manual contradicts Espressif's sources; **omitted** means the manual is silent about a function that matters when wiring; **ok** means the two agree; **open** means neither the sources nor the measurements settle it.

**Limit that applies to every row.** Which GPIO sits at which header position comes from the manual's tables (d). The self-test in `board/p4_hwtest` showed that none of the 52 reachable GPIOs is held low or bridged to another, and that 49 follow both internal pulls; GPIO7, GPIO8 and GPIO35 stay high against the pull-down, as their external pull-ups require (m). A grounded jumper touched to each header position in turn then confirmed the GPIO number at every signal position, J6 pins 1 to 26 and J7 pins 1 to 8, 10 to 13 and 15 to 23 (47 positions), all as the manual has them (m). The ground and supply pins cannot be checked this way. What this note corrects is the *function* of each GPIO, which is fixed by the chip, and the on-board wiring that the factory firmware and the measurements confirm.

## Corrections at a glance

| Item | Manual (d) | Correct | Evidence |
|---|---|---|---|
| BOOT button | "connected to IO25" | GPIO35 | Boot-mode strap is GPIO35 (h); 14 presses registered on GPIO35 (m); the factory firmware configures its button on GPIO35 (f) |
| J6 pin 9, IO5 | "JTAG MTCK" | MTDO | `io_mux_reg.h` (s) |
| J6 pin 10, IO4 | "JTAG MTDI" | MTMS | (s) |
| J6 pin 11, IO3 | "JTAG MTMS" | MTDI | (s) |
| J6 pin 12, IO2 | "JTAG MTCK" | MTCK (the only one of the four that is right) | (s) |
| J6 pins 25 and 26, IO41 and IO42 | "General-purpose I/O" | SD DATA2 and DATA3, on the `LDO_VO4` level like GPIO39 to GPIO48 | `sdmmc_pins.h` (s); `VDD_IO_5` domain (h); the factory firmware uses them as D2 and D3 (f) |
| J5 card socket, all six signals | "DATA2 in 4-wire SDIO" | DAT2, DAT3, CMD, CLK, DAT0, DAT1 (table below) | (s); matches the microSD contact order |
| J4 | "USB 2.0 Type-A interface" | Type-C, high-speed OTG | Photographs in the manual; the board itself |
| J6 pin 23, IO43 | "Output only if used as GPIO" | Works as an input | Read high with the internal pull-up and low with the pull-down (m); nothing in the datasheet restricts it (h) |
| CPU | "360MHz RISC-V" | 400 MHz on this board | Revision v3.2 (m); 360 MHz is the default for revisions below v3.0 only (s) |
| IDF link | v5.4.2 | Needs a release that builds for v3 silicon | v5.4.2 builds for revisions up to v1.99 only (s); the factory firmware was built with v6.0.1 (f) |

## On-board functions (not on a header)

| GPIO | Function on this board | Manual (d) | Status | Evidence |
|---|---|---|---|---|
| GPIO0 | Not connected to a connector or header; `XTAL_32K_N` on the chip | not listed (CSI pin 4 is "Unused pin") | open | (h); follows its internal pulls (m) |
| GPIO1 | CSI connector pin 5; `XTAL_32K_P` on the chip | "Camera battery reset" | open: probably camera reset or enable | (d), (i) |
| GPIO7 | I2C SDA on both FPC connectors, externally pulled up | I2C SDA | ok | Held high against the internal pull-down (m); factory firmware uses SDA 7 (f); the routing to the two connectors is the manual's (d) |
| GPIO8 | I2C SCL on both FPC connectors, externally pulled up | I2C SCL | ok | (m), (f); connector routing (d) |
| GPIO24 | USB Serial/JTAG D−, connector J3 ("FUSB") | J3, with IO25 | ok | (h); enumerates as `303A:1001` (m) |
| GPIO25 | USB Serial/JTAG D+, connector J3 | J3; also, wrongly, the BOOT button | wrong for BOOT | (h), (m) |
| GPIO35 | BOOT button, boot-mode strap, externally pulled up | not mentioned in the peripheral table | wrong (manual says IO25) | (h), (m), (f) |
| GPIO51 | WS2812 RGB LED data | WS2812 on IO51 | ok | Factory firmware drives its LED on GPIO51 (f); owner saw the LED respond to the self-test (m) |
| `USB_DP`/`USB_DM` | High-speed OTG, connector J4 ("HUSB") | J4 | ok, except "Type-A" | Enumerated at high speed (m) |

## J6 header

| Pin | GPIO | Manual (d) | Functions fixed by the chip (s, h) | Status |
|---|---|---|---|---|
| 1 | GPIO15 | General-purpose | Low-power GPIO, touch channel 14 | omitted |
| 2 | GPIO14 | General-purpose | Low-power GPIO, touch channel 13 | omitted |
| 3 | GPIO13 | General-purpose | Low-power GPIO, touch channel 12 | omitted |
| 4 | GPIO12 | General-purpose | Low-power GPIO, touch channel 11 | omitted |
| 5 | GPIO11 | General-purpose | Low-power GPIO, touch channel 10 | omitted |
| 6 | GPIO10 | General-purpose | Low-power GPIO, touch channel 9 | omitted |
| 7 | GPIO9 | General-purpose | Low-power GPIO, touch channel 8 | omitted |
| 8 | GPIO6 | General-purpose | Low-power GPIO, touch channel 5 | omitted |
| 9 | GPIO5 | "Also JTAG MTCK" | JTAG **MTDO**; low-power GPIO, touch channel 4 | wrong |
| 10 | GPIO4 | "Also JTAG MTDI" | JTAG **MTMS**; low-power GPIO, touch channel 3 | wrong |
| 11 | GPIO3 | "Also JTAG MTMS" | JTAG **MTDI**; low-power GPIO, touch channel 2 | wrong |
| 12 | GPIO2 | "Also JTAG MTCK" | JTAG MTCK; low-power GPIO, touch channel 1 | ok |
| 13 | GPIO54 | General-purpose | ADC2 channel 5; analog comparator 1 source | omitted |
| 14 | GPIO53 | General-purpose | ADC2 channel 4; analog comparator 1 external reference | omitted |
| 15 | GPIO52 | General-purpose | ADC2 channel 3; analog comparator 0 source | omitted |
| 16 | GPIO50 | General-purpose | ADC2 channel 1 | omitted |
| 17 | GPIO49 | General-purpose | ADC2 channel 0 | omitted |
| 18 | GPIO48 | SD DATA7, `LDO_VO4` level | SDMMC slot 0 D7; `VDD_IO_5` | ok |
| 19 | GPIO47 | SD DATA6, `LDO_VO4` level | SDMMC slot 0 D6; `VDD_IO_5` | ok |
| 20 | GPIO46 | SD DATA5, `LDO_VO4` level | SDMMC slot 0 D5; `VDD_IO_5` | ok |
| 21 | GPIO45 | SD DATA4, `LDO_VO4` level | SDMMC slot 0 D4; `VDD_IO_5` | ok |
| 22 | GPIO44 | SD CMD, `LDO_VO4` level | SDMMC slot 0 CMD; `VDD_IO_5`; also card socket pin 3 | ok |
| 23 | GPIO43 | SD CLK; "Output only if used as GPIO" | SDMMC slot 0 CLK; `VDD_IO_5`; also card socket pin 5. Reads as an input (m) | wrong (output-only) |
| 24 | GPIO40 | SD DATA1 (voltage column unreadable) | SDMMC slot 0 D1; `VDD_IO_5`; also card socket pin 8 | ok |
| 25 | GPIO41 | "General-purpose I/O 41" | SDMMC slot 0 **D2**; `VDD_IO_5`; also card socket pin 1 | wrong |
| 26 | GPIO42 | "General-purpose I/O 42" | SDMMC slot 0 **D3**; `VDD_IO_5`; also card socket pin 2 | wrong |
| 27 | GND | Ground | | ok |

## J7 header

| Pin | GPIO | Manual (d) | Functions fixed by the chip (s, h) | Status |
|---|---|---|---|---|
| 1 | GPIO16 | General-purpose | ADC1 channel 0 | omitted |
| 2 | GPIO17 | General-purpose | ADC1 channel 1 | omitted |
| 3 | GPIO18 | General-purpose | ADC1 channel 2 | omitted |
| 4 | GPIO19 | General-purpose | ADC1 channel 3 | omitted |
| 5 | GPIO20 | General-purpose | ADC1 channel 4 | omitted |
| 6 | GPIO21 | General-purpose | ADC1 channel 5 | omitted |
| 7 | GPIO22 | General-purpose | ADC1 channel 6 | omitted |
| 8 | GPIO23 | General-purpose | ADC1 channel 7 | omitted |
| 9 | GND | Ground | | ok |
| 10 | GPIO39 | SD DATA0, `LDO_VO4` level | SDMMC slot 0 D0; `VDD_IO_5`; also card socket pin 7 | ok |
| 11 | GPIO38 | UART0 RXD; strapping pin | UART0 RX; strap, floating at reset | ok |
| 12 | GPIO37 | UART0 TXD; strapping pin | UART0 TX; strap with no pull, then driven high as `UART0_TXD` from the release of reset | ok, consequence omitted |
| 13 | GPIO36 | General-purpose; strapping pin | Strap: must be high with GPIO35 low for download mode; low with GPIO35 low is invalid except with GPIO37 low and GPIO38 high, which selects SPI Download Boot | ok, consequence omitted |
| 14 | GND | Ground | | ok |
| 15 | GPIO34 | General-purpose; strapping pin | Strap: JTAG signal source once an eFuse enables the choice; floating | ok |
| 16 | GPIO33 | General-purpose | | ok |
| 17 | GPIO32 | General-purpose | | ok |
| 18 | GPIO26 | General-purpose | Full-speed USB OTG D− (`USB1P1_N1`). The factory firmware uses GPIO26 and GPIO27 as display control lines (f) | omitted |
| 19 | GPIO27 | General-purpose | Full-speed USB OTG D+ (`USB1P1_P1`) | omitted |
| 20 | GPIO28 | General-purpose | | ok |
| 21 | GPIO29 | (description unreadable) | | open |
| 22 | GPIO30 | General-purpose | | ok |
| 23 | GPIO31 | General-purpose | | ok |
| 24 | `LDO_VO4` | "SD Card Power" | On-chip LDO channel 4 output: 0.5 to 2.7 V or 3.3 V, 50 mA maximum, off until firmware enables it (h, s) | limits omitted |
| 25 | 3.3 V | 3.3 V output, "Do not input 3.3V" | | ok |
| 26 | GND | Ground | | ok |
| 27 | 5 V | 5 V; J3 takes priority over J4 | | not verified |

## J5 microSD socket (not fitted at the factory)

| Socket pin | GPIO | Manual (d) | Correct (s) |
|---|---|---|---|
| 1 | GPIO41 | "DATA2 in 4-wire SDIO" | DAT2 |
| 2 | GPIO42 | "DATA2 in 4-wire SDIO" | DAT3 (CD) |
| 3 | GPIO44 | "DATA2 in 4-wire SDIO" | CMD |
| 4 | `LDO_VO4` | SD card power supply | Card supply from on-chip LDO channel 4, 50 mA maximum (h) |
| 5 | GPIO43 | "DATA2 in 4-wire SDIO" | CLK |
| 6 | GND | Ground | Ground |
| 7 | GPIO39 | "DATA2 in 4-wire SDIO" | DAT0 |
| 8 | GPIO40 | "DATA2 in 4-wire SDIO" | DAT1 |

The GPIO numbers in the manual's table are right and follow the standard microSD contact order; only the description column is wrong. The factory firmware mounts the card on exactly these pins, 4-bit, with channel 4 as the supply (f).

## J1 MIPI DSI connector (15 pins, same-side FPC)

| Pin | Manual (d) | Comment |
|---|---|---|
| 1 | VDC, 3.3 V, "Power output", "Do not use as power input" | |
| 2 | VDC, 3.3 V, "Power input", "Do not use as power input" | Self-contradictory. Treat as a 3.3 V output and do not feed it (i) |
| 3 | GND | |
| 4 | IO7, I2C SDA | ok (m, f) |
| 5 | IO8, I2C SCL | ok (m, f) |
| 6 | GND | |
| 7, 8 | DSI data 0 positive, negative | Dedicated MIPI pins, not GPIOs (h) |
| 9 | GND | |
| 10, 11 | unreadable in the PDF | A differential pair by position (i) |
| 12 | GND | |
| 13, 14 | unreadable in the PDF | A differential pair by position (i) |
| 15 | GND | |

The manual's garbled text names "DSI_CLKN", "DSI_DATAP1" and "DSI_CLKP" for the lost rows but their order cannot be read. The connector has no backlight or reset pin; the factory firmware takes two display control lines from GPIO26 and GPIO27 on J7 (f).

## J2 MIPI CSI connector (15 pins, reversed FPC)

| Pin | Manual (d) | Comment |
|---|---|---|
| 1 | VDC, 3.3 V, "Power output", "Do not use as power input" | |
| 2 | IO7, I2C SDA | ok |
| 3 | IO8, I2C SCL | ok |
| 4 | "Unused pin" (label unreadable) | open |
| 5 | IO1, "Camera battery reset" | Probably camera reset or enable (i) |
| 6 | GND | |
| 7, 8 | CSI clock positive, negative | Dedicated MIPI pins (h) |
| 9 | GND | |
| 10, 11 | unreadable in the PDF | |
| 12 | GND | |
| 13, 14 | unreadable in the PDF | |
| 15 | GND | |

## Before wiring to a header

- **GPIO39 to GPIO48 and J7 pin 24 are dead until firmware enables LDO channel 4**, and they run at whatever voltage it is set to. With `esp_ldo_acquire_channel()` at 3300 mV all ten pins responded (m). That the rail is channel 4 is the manual's statement (d), its voltage was not measured, and the pins were not tested with the channel off.
- **GPIO34, GPIO36, GPIO37 and GPIO38 are straps with no pull at reset**, and GPIO37 becomes the UART0 TX output, driving high, as soon as reset is released. Keep a strong low off GPIO36 (Practice 4 of the bring-up guide).
- **GPIO2 to GPIO5 are JTAG by default**, and the manual's names for three of them are wrong; wire an external probe from the table above.
- **GPIO26 and GPIO27 are the full-speed USB pair** as well as header pins.
- **ADC2 pins (GPIO49 to GPIO54) and ADC1 pins (GPIO16 to GPIO23)** are in the [ADC guide](ESP32%20ADC%20practices.md).

## Sources

Read 2026-11-27.

- Wireless-Tag, WT9932P4 TINY User Guide V1.0, 2025-08-06, pages 7 to 14 (not redistributed here). The PDF is image-only and several table rows are overprinted; those rows are marked unreadable.
- ESP-IDF v5.5.5, `components/soc/esp32p4`: `register/hw_ver1/soc/io_mux_reg.h` (JTAG), `include/soc/sdmmc_pins.h`, `uart_pins.h`, `adc_channel.h`, `touch_sensor_channel.h`, `ana_cmpr_pins.h`, `soc_caps.h`.
- ESP32-P4 Series Datasheet, pre-release v0.7: pin tables (power domains, `USB1P1_*`, `XTAL_32K_*`), section 3 (straps), Tables 2-12 and 2-13 (LDO outputs).
- Measurements and the factory firmware reading: [`wt9932p4_tiny_manual_validation.md`](../research_notes/wt9932p4_tiny_manual_validation.md), [`wt9932p4_tiny_factory_firmware.md`](../research_notes/wt9932p4_tiny_factory_firmware.md).
