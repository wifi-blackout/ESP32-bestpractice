# M5Stack StickC-Plus (ESP32-PICO-D4): examination (2026-12-05)

One M5Stack stick attached to a Mac by USB-C, nothing on its header or Grove port. Tags: (m) measured, (d) M5Stack's documentation for the [StickC](https://docs.m5stack.com/en/core/m5stickc) and the [StickC-Plus](https://docs.m5stack.com/en/core/m5stickc_plus), read 2026-12-05, (o) owner's observation, (i) inferred.

## The board

| Item | Value | Evidence |
|---|---|---|
| Identity | StickC-Plus, version 1.1 by the owner's reading of the unit. The chip, the three I2C parts and their pins fit the vendor's page | (o), (m), (d) |
| Chip | ESP32-PICO-D4 revision v1.0, two cores, 240 MHz, 40 MHz crystal | (m) |
| Flash | 4 MB in the chip package, manufacturer `0xC8`, device `0x4016`. The vendor lists 4 MB and no PSRAM | (m), (d) |
| USB | A bridge that reports the FTDI identity `0403:6001` and the product name "M5stack". The vendor names no bridge chip and offers FTDI drivers | (m), (d) |
| Security | Secure boot off, flash encryption off, key blocks empty, nothing write-protected. `CONSOLE_DEBUG_DISABLE` is set | (m) |
| Power chip | AXP192 at I2C `0x34` | (m), (d) |
| Clock | BM8563 at `0x51` | (m), (d) |
| Motion sensor | MPU6886 at `0x68`: its identity register `0x75` returned `0x19`. Not the SH200Q of StickC units made before August 2019 | (m), (d) |
| Display | Works under the vendor's factory test firmware; 1.14 inch, 135 × 240, ST7789v2 by the vendor's page. It did not answer the probe's identity read (finding 3) | (o), (d), (m) |

## What the vendor documents

All (d). The two pages give the same pin map except where marked.

| Function | Pins |
|---|---|
| LCD | MOSI GPIO15, CLK GPIO13, DC GPIO23, RST GPIO18, CS GPIO5. No backlight pin: the backlight is an AXP192 output |
| Internal I2C (AXP192, MPU6886, BM8563) | SDA GPIO21, SCL GPIO22; the StickC page also lists GPIO35 as an interrupt line |
| Buttons | A GPIO37, B GPIO39 |
| Red LED, IR transmitter | GPIO10, GPIO9 |
| Microphone (SPM1423) | CLK GPIO0, DATA GPIO34 |
| Grove port | GND, 5 V, GPIO32, GPIO33 |
| Header | StickC: GPIO0, 26, 36. Plus: GPIO0, 25, 26, 36. The Plus page lists them as "G0, G25/G26, G36" and says elsewhere that it is GPIO25 and GPIO36 that share one pin |
| Buzzer | Plus only: passive buzzer on GPIO2 |

| | StickC (K016-C) | StickC-Plus (K016-P) |
|---|---|---|
| Display | 0.96 inch, 80 × 160, ST7735S | 1.14 inch, 135 × 240, ST7789v2 |
| Battery | 95 mAh (80 mAh before March 2020) | 120 mAh |
| Buzzer | none | GPIO2 |
| Power off | hold the power button | double-click the power button |
| Size | 48.2 × 25.5 × 13.7 mm | 48.0 × 24.0 × 13.5 mm |

- AXP192 outputs, read from the two header rows of the vendor's table, which line up by column: LDOio0 microphone, LDO1 clock, LDO2 display backlight, LDO3 display logic, DC-DC1 the ESP32 and motion sensor, IPSOUT the Grove port's 5 V.
- Supply on USB or the 5 V pin: 4.8 to 5.5 V. The battery charges through the AXP192 whenever that supply is present.
- Serial rates the bridge supports: 1200 to 115200, then 250000, 500000, 750000 and 1500000. The vendor warns that other rates may fail a download.
- Plus only: GPIO36 and GPIO25 share one header pin. Use one and leave the other a floating input with both pulls off.

## Method

- `esptool` 5.7.0 at 115200: chip and flash identity, eFuse summary, partition table. The 4 MB flash was read and the copy kept out of the repository.
- [`board/screen_probe`](../screen_probe/README.md), environment `m5stickc`: pin pulls, an I2C scan on GPIO21/22, register reads from the AXP192 and the motion sensor (reads only: nothing was written to the power chip), then a display identity read on the vendor's LCD pins and, when that got no answer, on every other arrangement of those five pins.

## Findings

### 1. The measurements match the vendor's map

| Check | Result |
|---|---|
| I2C on GPIO21/22 | Three devices: `0x34`, `0x51`, `0x68` |
| AXP192 registers | LDO2 (backlight) enabled and set to 3.2 V, LDO3 (display logic) enabled and set to 3.0 V, DC-DC1 enabled, USB supply present. These are register values; the rails were not measured |
| Held high against the internal pull-down | GPIO0, 9, 18 (LCD reset), 21, 22 |
| Held low against the internal pull-up | GPIO2, 27 |
| Input-only pins, one plain reading (they have no internal pulls) | GPIO37 and 39 (buttons, not pressed) read high; GPIO36 read low |
| Follow the internal pulls | GPIO5, 13, 15, 23 (the LCD's inputs), 10, 25, 26, 32, 33 |

Readings (m); the functions in brackets are the vendor's (d).

### 2. StickC or StickC-Plus: GPIO2 gave it away

GPIO2 is held low against the internal pull-up (m). The vendor puts a buzzer on GPIO2 of the Plus and nothing on GPIO2 of the StickC (d), so this points to the Plus (i). The installed application does not settle it: its image names both models (m). The owner then confirmed a StickC-Plus 1.1 (o).

### 3. The display does not answer an identity read

The "read display ID" command (`0x04`) was sent bit-banged on the vendor's pins, after a reset pulse on GPIO18, a 150 ms wait and with both display supplies enabled: it read all ones against a pull-up, and `0xD3` gave no accepted answer either (m). After the pin search described next, the probe printed `0x04` against both pulls: all ones with the pull-up, all zeros with the pull-down, a floating line (m). "Read status" (`0x09`), tried then with the pull-up only, also read all ones (m). No arrangement of the five LCD pins gave an accepted answer to `0x04` or `0xD3` (181 trials: the vendor's set, 60 three-pin and 120 four-pin arrangements, the vendor's set being one of the 120) (m). The search used GPIO18, the display's reset, in every role, so the reads printed after it (the pull comparison and `0x09`) came from a panel that had just been reset again without the wait a reset needs; only the first trial, on the vendor's pins, followed a clean reset and a 150 ms wait. The display is not at fault: it showed the vendor's factory test afterwards (o). So either this panel does not answer identity reads as wired here, or the probe's read is wrong; the read has not yet succeeded on any panel, and which of the two it is was not pursued. A review found one defect in the read as run here: the data line was turned round after the command's last falling clock edge, where the ST7789V2 datasheet wants it released by that edge. That makes a short clash at the start of the answer and is unlikely to blank all 24 bits (i). It has since been corrected in the source, together with the `0xD3` read (it clocked one bit too many before the answer) and a reset before the printed raw reads. None of this was re-run on this board. The probe can draw on the vendor's pins without an answer (key `T`); whether that picture appears is for the owner to say.

### 4. The bridge is slow by default but takes four fast rates

Uploads at 115200 took 17 s for 330 KB (m). One write at 1500000 took 10 s for 1.18 MB (m). The vendor's list (above) allows up to 1500000; 230400 and 460800, which other boards in this repository use, are not on it (d).

### 5. Arrived with an application, no stored network settings

The installed application was built with arduino-esp32 on ESP-IDF v4.4.7. Its NVS holds only radio calibration and Bluetooth configuration entries (m). Values were not read out.

## Not done

- Why the identity read got no answer, and whether the probe's blind drawing appeared: not pursued.
- Battery, microphone, IR, LED, buttons under press, clock time, motion data: not exercised.
- Nothing was written to the AXP192. A wrong write there can switch off the chip's own supply.
- The as-received application was not written back. At the owner's request the board now carries M5Stack's own `M5StickCPlus-FactoryTest` v1.0 (2022-04-19, from the vendor's M5Burner catalogue): one 1,176,256-byte image written at `0x0` and verified. It replaces the bootloader, partition table and application, and blanks the NVS area. The as-received image is kept outside the repository.
