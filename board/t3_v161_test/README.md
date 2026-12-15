# LilyGO T3 (LoRa32) V1.6.1 self-test

A small Arduino firmware (PlatformIO, arduino-esp32 3.3.x) for the LilyGO T3 V1.6.1: ESP32-PICO-D4, SX1276 LoRa radio, SSD1306 OLED, SD card slot, battery divider, CH9102 USB bridge. Pin map from the vendor's [hardware page](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/blob/5f537f1783933eae79723478c80b69d8c1530b99/docs/en/t3_v161_sx1276/t3_v161_sx1276_hw.md). Original code.

**The radio never transmits.** Every radio check is a register access, a receive-side measurement or a channel-activity detection, so the test is safe with no antenna fitted.

## What it checks

| Step | What it does | Verdict |
|---|---|---|
| i2c | Reads SDA (21) and SCL (22) against the internal pulls; if SDA is low with SCL high, clocks the bus free; scans; starts the OLED at 0x3C and shows all-on, a checkerboard and a frame | PASS if 0x3C answers and the OLED starts; the pictures are judged by eye |
| chip | Model, revision, flash, PSRAM, free heap, reset reason | INFO |
| lora_spi | Reads the SX1276 version register (expects 0x12) | PASS/FAIL |
| lora_reset | Writes a register, pulses GPIO23, checks the register is back at its default | PASS/FAIL |
| lora_osc | Asks for standby. If the chip stays in sleep, drives GPIO33 high, selects the TCXO input and asks again | PASS, naming `crystal` or `tcxo_enabled_by_gpio33`; FAIL if neither works. On a crystal build whose crystal is dead, GPIO33 is driven against the radio's DIO1 output for about 20 ms |
| lora_rx | Receive mode on 903, 909, 915, 921 and 927 MHz; mean and peak RSSI of 40 readings each | PASS if the mean on every channel is between −150 and −80 dBm. Shows that the receiver runs, not that the antenna path or demodulator work |
| lora_dio0 | Runs a channel-activity detection and waits for CadDone on GPIO26 | PASS/FAIL |
| lora_dio1 | Crystal boards: a receive with a short timeout, waits for RxTimeout on GPIO33. TCXO boards: skipped, the pin is the oscillator enable | PASS/FAIL or INFO |
| sd | Mounts a card over SPI (CS 13, MOSI 15, MISO 2, SCK 14), read only | PASS, or INFO with no card |
| battery | 32 calibrated readings of GPIO35, doubled for the 100 k / 100 k divider | INFO |
| wifi | One scan: count and signal strengths, no names | PASS/FAIL |
| ble | A 4 s passive scan: count and strongest signal | PASS/FAIL |
| pins | GPIO0, 4 and 12 against the internal pulls; raw levels of the input-only GPIO34, 36 and 39 | INFO |

The LED on GPIO25 toggles every half second after the tests. The board has no user button: send `r` on the serial port or press RST to rerun.

## Output

`T3TEST/1 <PASS|FAIL|INFO> <name> key=value ...` at 115200 baud, repeated every 10 seconds; a short form on the OLED.

## Build and flash

```
pio run -e t3 -t upload
```

Remove the SD card before uploading: its data-out line is on GPIO2, a boot strap (vendor's note).

## Result on one board (marked `T3_V1.6.1 20210104`, 915 MHz)

- All eight steps that gave a verdict passed (`lora_dio1` and `sd` reported INFO: TCXO build, no card): OLED at 0x3C with external pull-ups, SX1276 version 0x12, reset line, oscillator, receive floor −103 to −105 dBm on five channels, DIO0, Wi-Fi (17 networks), Bluetooth LE (41 devices).
- **It is the TCXO build.** The radio stayed in sleep until GPIO33 was driven high. The board marking does not say so.
- Battery pin read 4.31 V with no battery connected (the charger's output), so on this board a reading above about 4.25 V most likely means "no battery", not "full" (one reading, no battery tried).
- SDA was low at start-up on three of the first runs, each after a reset that had interrupted a display update. The bus-clear step is there for that.

## Limits

- Not exercised: transmit, DIO2, the SD path with a card, the battery path with a battery, DIO1 on a crystal board.
- The OLED pictures and the LED were not seen by the author.
- Receive is shown by a plausible noise floor and a completed channel-activity detection, not by a decoded packet.
