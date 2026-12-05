# Waveshare ESP32-C6-LCD-1.47: examination, radio survey and self-test (2026-12-04)

One Waveshare ESP32-C6-LCD-1.47 attached to a Mac by USB-C, nothing on its header, no card in its slot. Tags: (m) measured, (d) Waveshare's [documentation](https://docs.waveshare.com/ESP32-C6-LCD-1.47), (e) Espressif's ESP32-C6 datasheet and the esptool [boot mode page](https://docs.espressif.com/projects/esptool/en/latest/esp32c6/advanced-topics/boot-mode-selection.html), (o) owner's observation, (i) inference.

## The board

| Item | Value | Evidence |
|---|---|---|
| Identity | The owner named the maker and confirmed the model from the board; the chip fits it (the touch version of this board carries an ESP32-C6FH8 with 8 MB) | (o), (m), (d) |
| Chip | ESP32-C6FH4 (QFN32) revision v0.1, one core plus the low-power core, 160 MHz, 40 MHz crystal | (m) |
| Flash | 4 MB in the chip package, manufacturer `0x20`, device `0x4016` | (m) |
| Radios | Wi-Fi 6 on 2.4 GHz only, Bluetooth 5 LE, IEEE 802.15.4 | (m) |
| USB | The chip's own USB Serial/JTAG (vendor `0x303A`, product `0x1001`); no bridge chip | (m) |
| Security | Secure boot off, flash encryption off, all key blocks empty, nothing write-protected, JTAG and download mode enabled | (m) |
| Display | ST7789, 172 × 320: MOSI GPIO6, SCLK GPIO7, CS GPIO14, DC GPIO15, RST GPIO21, backlight GPIO22 | (d), (o) |
| microSD | On the display's SPI bus: MISO GPIO5, CS GPIO4 | (d); not tested, no card fitted |
| LED and button | Addressable LED on GPIO8, BOOT on GPIO9 | (d), (o) |
| Pins with no part on them | GPIO0, 1, 2, 3, 16, 17, 18, 19, 20, 23: all ten follow their internal pulls, none bridged, all drive both ways | (m) |

## Method

- `esptool` 5.7.0 over the USB Serial/JTAG port: chip and flash identity, security info, eFuse summary, partition table. No button was needed.
- The board arrived running an application of the owner's. The 4 MB flash was read twice and the two reads were identical; the copy is kept out of the repository because it holds Wi-Fi credentials. The image was not examined beyond its partition table and application header.
- Radio survey: [`board/c5_bandscan`](../c5_bandscan/README.md), environment `c6_radios`, run twice, the second time after a reset.
- Self-test: [`board/c6_lcd147_test`](../c6_lcd147_test/README.md), run twice, then watched by the owner. The owner's application was written back afterwards and verified.

## Findings

### 1. It arrived with a project and its network profiles on it

Listening on the port before anything else showed the owner's own application starting, with stored Wi-Fi profiles listed by name in its banner (m). As with the LilyGO T18 in this repository: listen first, and treat the first serial capture and any backup of a used board as holding credentials. Neither is reproduced here.

### 2. Radio survey: all three radios receive

| Radio | Run 1 | Run 2 |
|---|---|---|
| Wi-Fi 2.4 GHz, three scans, averaged per access point | 34 access points, strongest −56 dBm, mean −70 dBm, 20 at −70 dBm or better | 29, strongest −61 dBm, mean −69 dBm, 20 at −70 dBm or better |
| Bluetooth LE, three 5 s active scans, averaged per address | 41 devices, strongest −50 dBm, mean −80 dBm, 11 at −70 dBm or better | 37, strongest −51 dBm, mean −80 dBm, 11 at −70 dBm or better |
| IEEE 802.15.4, channels 11 to 26 | 16 channels read, no timeouts, quietest mean −104 dBm, highest peak −51 dBm on channel 17, no frames | 16 read, no timeouts, quietest mean −102 dBm, highest peak −57 dBm on channel 26, 2 frames on channel 25 (best −62 dBm) |

All (m). The energy-detect floor here is about −104 dBm, close to the ESP32-C5's −103 dBm and well below the ESP32-H2's −90 dBm, so the caution in the H2 note stands: energy readings compare between runs of one chip, not between chips. The counts depend on the room and the minute; they show each receiver working, not a figure of merit for the antenna.

### 3. What could be checked of the vendor's pin map without a probe

Before any driver started, the self-test read each board pin against its internal pull-up and pull-down (m):

| Pins | Reading | Fits |
|---|---|---|
| GPIO4, 5, 6, 7 | held high | pull-ups on the card slot's lines, which the display shares (i) |
| GPIO9 | held high | the BOOT pull-up |
| GPIO22 | held low | a pull-down keeping the backlight off until firmware drives it (i) |
| GPIO8, 14, 15, 21 | follow the internal pulls | inputs of the LED and the display, which do not load the line |

That agrees with (d) and does not prove it: the test cannot tell which pin is CS and which is DC. What a person sees on the display and the LED settles the rest (see "By eye").

### 4. Four of the five strapping pins carry board functions

The C6 samples GPIO4, 5, 8, 9 and 15 at reset (e). On this board they are the card's chip select, the card's data out, the LED, BOOT and the display's data/command line (d). Two consequences for a design that adds to the header or changes the card wiring:

- GPIO8 has no pull resistor that the test could see (m), and GPIO8 must be high for the ROM to enter download mode when GPIO9 is low; both low is an invalid combination, and with GPIO9 high GPIO8 is ignored (e). Download over USB Serial/JTAG does not depend on it, and worked every time here (m), but a button-only download with GPIO8 floating is not guaranteed (i).
- GPIO4 and GPIO5 (MTMS and MTDI) select the SDIO sampling and driving clock edge, and GPIO15 the JTAG signal source (e, read from a search summary of the datasheet, not from the tables themselves). GPIO4 and 5 are held high here and GPIO15 is not held (m). The first matters only to firmware that uses the C6 as an SDIO slave.

### 5. Opening the port resets the chip

Every capture began with `rst:0x15 (USB_UART_HPSYS)` (m), as on the ESP32-H2. A host tool that opens the port to read a long-running test restarts it.

## By eye

The owner watched one run and reported all four as expected (o): the display showed red, green, blue and white, then the yellow frame with all four edges, then the result lines; the backlight ramped from dark to full; the LED on GPIO8 cycled red, green, blue, white, off in that order; and BOOT reran the test. That confirms the vendor's display pins, a backlight that is lit when GPIO22 is high, the LED on GPIO8 with the colour order the core's `rgbLedWrite()` assumes, and BOOT on GPIO9.

## Self-test result

5 passed, 0 failed, twice (m): ten free pins, no bridges, all ten drive; Wi-Fi 18 and 19 access points (strongest −60 and −61 dBm); Bluetooth 36 and 32 devices; die temperature 30 °C; no card fitted, so the card step reported only that.

## Not done

- No card was fitted: the card slot is untested.
- Header joints were not probed; the pin results are at the chip.
- No transmit test, no current measurement, no antenna comparison.
- The vendor's schematic was not read.
