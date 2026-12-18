# LilyGO T18 V3.0 (18650 board): examination and self-test (2026-12-04)

One LilyGO board with an 18650 holder, a power switch, BOOT and reset buttons, silk read by the owner as "T1B_3.0" with the date 20190410, taken here to be the T18 V3.0 (sold as T-Energy). A cell was fitted. Attached to a Mac by USB. Tags: (m) measured, (f) read from the firmware found on the board, (d) vendor repository [LilyGO/LILYGO-T-Energy](https://github.com/LilyGO/LILYGO-T-Energy), (o) owner's observation, (i) inference.

The vendor repository's README is a title and a photograph; the pin facts are in a PDF that was not read. Everything in the table is measured unless tagged otherwise.

## The board

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-D0WD-V3 revision v3.1, dual core, 240 MHz, 40 MHz crystal | (m) |
| Flash | 4 MB, manufacturer `0x5E`, device `0x4016`; flash voltage 3.3 V chosen by the GPIO12 strap, not fixed by eFuse | (m) |
| PSRAM | **4 MB found and usable**; 4.1 MB written and read back with two patterns, no bad words, 1.1 s. A classic ESP32 maps at most 4 MB, so a larger part cannot be told apart this way | (m) |
| USB | CH9102 bridge (vendor `0x1A86`, product `0x55D4`) to UART0 | (m) |
| eFuses | No flash encryption, no secure boot, JTAG enabled, coding scheme none, `ADC_VREF` 1142 mV | (m) |
| Battery sense | GPIO35: 2086 mV with the cell fitted and USB connected, steady; a divide-by-two there makes that 4.17 V. It follows the cell being removed and refitted (finding 6). The other input-only pins float: about 142 to 290 mV untouched, and up to full scale when the board was being handled | (m); the divider ratio is (i) |
| GPIO21, GPIO22 | Held high against the internal pull-down: pull-ups on the usual I2C pins | (m) |
| GPIO16, GPIO17 | In use by the PSRAM; not available | (i) from the PSRAM being found |
| Other header pins | 15 follow their internal pulls and drive both ways; no bridges. GPIO0 held high by the BOOT pull-up. Measured at the chip; the header joints were not probed | (m) |
| User LED | None found on GPIO2 (the pin is free). Which pin, if any, has one was not established | (m) |
| Radios | Wi-Fi: 19 and 20 networks, strongest −50 and −53 dBm. Bluetooth LE: 27 and 29 devices, strongest −56 and −58 dBm | (m) |

## Findings

### 1. The date on the PCB is not the date of the chip

The silk says April 2019; the chip is ESP32 revision v3.1, which did not exist then. The board was assembled later on an old PCB design. Read the revision from the chip (`esptool chip-id`), not from the board.

### 2. The board arrived running a project, with its Wi-Fi credentials

It was not a factory image. On power-up it printed that it was connecting to Wi-Fi, connected, and started Bluetooth (m). The image (f) is a PlatformIO build of Arduino on ESP-IDF v4.4.6 using the GPIOViewer and NimBLE libraries, built for a WROVER board definition. Its NVS holds a station SSID and password, and Bluetooth bonding data; its core-dump partition holds about 22 KB, so that firmware crashed at least once. None of the values are reproduced here. The flash was read in sixteen chunks and verified before anything was written, and the backup is kept out of the repository.

Two things follow. A board from the parts drawer joins the network it was last used on the moment it gets power. And flashing a new application does not remove what the old one stored: the self-test left the NVS partition untouched, so the old credentials are still on the board until `esptool erase-flash` or an NVS erase.

### 3. A build that does not look for PSRAM cannot see a WROVER

The classic ESP32 chip is the same in WROOM and WROVER modules, and nothing in the ROM's answers says which module it is. The generic self-test, built without PSRAM support, would have reported `psram=0` here and driven GPIO16 and GPIO17, which are the PSRAM's chip select and clock. The test now has a second build (`devkit_psram`) that looks for PSRAM and leaves those two pins alone when it finds it. On an unknown classic-ESP32 board, run the PSRAM build first.

### 4. Reads fail at 460800 baud here too

Every 256 KB chunk failed twice at 460800 baud and succeeded at 230400, as on the CH340 board examined on 2026-11-29; this bridge is a CH9102 (m). Uploads were run at 230400.

### 5. On USB the power switch changes nothing that can be seen

The owner saw the board boot and the cell charge on USB with the switch in either position (o). With a twice-a-second watch of GPIO35 running (the self-test's `v` command), the owner flipped the switch both ways with the cell fitted and again with the cell removed, USB connected throughout. GPIO35 did not move at either pair of flips (m). So on USB the switch neither powers the ESP32 down nor disconnects the sense divider from the battery node. What it does on battery alone could not be watched, because the serial port needs USB; a switch in the battery's path to the regulator fits everything seen (i). For a design it means the switch is not a way to hold the ESP32 off while charging.

### 6. What "no battery" looks like on GPIO35

| State (USB connected) | GPIO35 | Spread | Red LED (o) |
|---|---|---|---|
| Cell fitted | 2086 mV | 2082 to 2094 mV over 100 readings | off |
| Cell removed | 2051 to 2248 mV, never settling | about 200 mV | on, until the cell went back |
| Cell refitted | 2087 mV | 2085 to 2092 mV | off |

With no cell the charger's output hunts: doubled, the readings run from 4.10 to 4.50 V (m; the doubling is (i)). The mean of that is close to a full cell, so an average alone reports "battery full" for an empty holder, as on the LilyGO T3 in this repository. The spread separates the two states here: under 15 mV with a cell, about 200 mV without. A battery gauge on this board should look at the spread of a burst of readings before trusting their mean. The steady 2086 mV with the red LED off fits a cell at the end of charge, 4.17 V through a divide-by-two (i).

### 7. Refitting the cell can drop the USB serial port

In the first recording the serial port dropped some time after the cell was refitted and did not come back in that recording. The removal and refit were repeated twice with a recorder that reopens the port, USB connected and the switch untouched (o):

| Cycle | Cell out for | At the refit |
|---|---|---|
| 1 | about 39 s | The serial port left the host and was back within about half a second (m) |
| 2 | about 9 s | Nothing: readings went from hunting to a steady 2087 mV, the port stayed (m) |

A third recording covered several more cycles (o: "a number of cycles"). The trace shows at least four clear refits, one of them after the cell had been out for 55 s or more and three after 2 to 5 s, and perhaps three shorter ones that a reading every half second cannot resolve. The port did not drop at any of them, and the firmware's uptime counter ran unbroken for the whole recording, so the ESP32 did not reset either (m). That makes one port drop in at least six refits, and it rules out "a long time without the cell" as the trigger.

Removing the cell never dropped the port in any recording (m). The port leaving the host means the USB bridge lost its supply or the host saw the bus fall, so fitting the cell disturbed more than the battery node (i). It is occasional, and the cause was not found: contact bounce in the holder and the charger's response to a cell appearing are both candidates (i).

Whether the ESP32 itself lost power at the one refit that dropped the port is not known. After the port came back the ROM printed `rst:0x1 (POWERON_RESET)` and the self-test ran again, 6 passed (m), but that proves nothing: opening this port resets the board through EN even with DTR and RTS cleared (the recording's own start shows the same banner, uptime 369 ms), and a classic ESP32 reports an EN reset as power-on. Telling the two apart needs a counter kept in RTC memory or a recorder that does not reopen the port.

For a design: a host tool talking to this board over USB should expect the port to disappear when a cell is fitted, and reopen it. Until the reset question is settled, treat a battery change on a running board as a possible restart.

### 8. It runs from the cell, Wi-Fi scanning included (2026-12-16)

[`board/t18_battery_test`](../t18_battery_test/README.md) logs to flash and puts its readings in its Bluetooth LE name, so the board can be followed without USB. USB was unplugged while it ran; it carried on without a reset and wrote a record every 10 s for the 11 minutes until it was switched off (m; the switching off is (o)).

| Phase | Mean battery voltage, start to end | Lowest sample |
|---|---|---|
| USB connected, Bluetooth only | 4.21 to 4.21 V | 4.19 V |
| Cell, Bluetooth and back-to-back Wi-Fi scans, 2.5 min | 4.19 to 4.18 V | 4.11 V |
| Cell, Bluetooth only, 5 min | 4.20 to 4.19 V | 4.11 V |
| Cell, Bluetooth and Wi-Fi scans, 3 min | 4.18 to 4.17 V | 4.11 V |

Voltages are GPIO35 doubled (i). The cell was close to full, so this says nothing about a nearly empty one, where the same current peaks pull the supply lower.

**Not settled: whether the board starts from the cell alone.** After the switch-off the log holds no start until USB was plugged in two minutes later (m). The owner did not report switching it back on in between, so this is not evidence of a fault; a cold start on the cell was simply not seen. Check it before relying on this board to come back by itself after its supply has been interrupted.

## Self-test

[`board/esp32_devkit_test`](../esp32_devkit_test/README.md), environment `devkit_psram`: 6 passed, 0 failed, twice (the second run started with `r`) (m).

## Not done

- The schematic PDF in the vendor repository was not read: the charger and protection parts, the divider on GPIO35 and the switch wiring are unconfirmed.
- The divider ratio on GPIO35 was not checked against a meter.
- A cold start from the cell alone (finding 8).
- Current draw, charge current, deep-sleep current, run time on a charge, running from a nearly empty cell.
- BOOT rerun and any LED were not seen by the author.
- The firmware found on the board was not disassembled, and its core dump was not decoded.
