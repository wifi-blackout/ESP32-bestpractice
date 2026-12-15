# LilyGO T3 (LoRa32) V1.6.1, 915 MHz: examination and self-test (2026-11-28)

One board marked `T3_V1.6.1 20210104` with a 915 MHz LoRa radio, attached to a Mac by USB. At the owner's instruction the firmware it arrived with was **not** read back or kept; the flash was erased and the vendor's factory image written, then a self-test. Tags: (m) measured, (d) vendor repository [Xinyuan-LilyGO/LilyGo-LoRa-Series](https://github.com/Xinyuan-LilyGO/LilyGo-LoRa-Series/tree/5f537f1783933eae79723478c80b69d8c1530b99) at `5f537f1`, (h) datasheet from memory, (i) inference.

## The board

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-PICO-D4 revision v1.1, dual core, 40 MHz crystal, 4 MB flash in the package (manufacturer `0xC8`, device `0x4016`), no PSRAM | (m) |
| USB | CH9102 bridge, vendor `0x1A86`, product `0x55D4` | (m) |
| eFuses | Flash encryption and secure boot not enabled, coding scheme none, `ADC_VREF` 1100 mV, ROM BASIC console disabled, SPI pad overrides set as the PICO-D4 needs | (m) |
| Radio | SX1276 (version register `0x12`): SCK 5, MISO 19, MOSI 27, CS 18, RST 23, DIO0 26, DIO1 33 (crystal build only; on this board GPIO33 is the TCXO enable and DIO1 is not connected), DIO2 32 | (d), (m) for SPI, RST and DIO0 |
| Radio reference | **TCXO, enabled by GPIO33** | (m) |
| Display | SSD1306 128 × 64 at `0x3C` on SDA 21, SCL 22, with pull-ups on the board | (d), (m) |
| SD card | SPI: CS 13, MOSI 15, MISO 2, SCK 14 | (d) |
| Battery | 100 k / 100 k divider to GPIO35; no protection circuit on the board, so use a protected cell | (d) |
| LED | GPIO25, active high | (d) |
| Buttons | Reset only | (d) |

## Findings

### 1. The same board marking covers a crystal build and a TCXO build

The vendor's pin header has a separate `T3_V1_6_SX1276_TCXO` entry, commented "Production has stopped", in which "Radio DIO1 is connected to Radio's internal temperature-compensated crystal oscillator enable" (d). On this board the SX1276 answered on SPI and took register writes, but its mode stayed at sleep whatever was written; with GPIO33 driven high and the TCXO input selected in `RegTcxo`, it went to standby and received (m). Nothing printed on the PCB distinguishes the two builds.

Consequences:

- Firmware built for the crystal board configures GPIO33 as an input for DIO1. The radio then never leaves sleep while SPI and the version check still pass, which looks like a dead receiver, not a wrong build (m for the symptom).
- The vendor's `lora-v1.6.1-915mhz` factory images are for the crystal board (i, from their names and the header's separate TCXO entry). The receiver image was flashed here and booted, but whether its radio ran was not determined.
- A radio self-test should check that the chip can leave sleep before it reports anything about reception.

### 2. An I2C device left mid-byte by a reset holds SDA low

On three early runs of the self-test, each after a reset that interrupted firmware writing to the OLED, SDA read low with SCL high and the display did not answer; on later runs, reset while idle, both lines were high (m). The OLED has no reset line (d), so only clock pulses free it. The self-test now clocks the bus until SDA rises before scanning. The GUI and inventory guides' "check both lines high before scanning" covers the detection; this is the recovery.

### 3. "4.3 V" on the battery pin means no battery

With no battery connected the divider read 4.31 V, the charger's unloaded output (m). Firmware that maps voltage to percentage shows "100 %". On this board, treat a reading above about 4.25 V as most likely "no battery"; this rests on one reading, and no battery was connected to find where real readings stop (i).

### 4. Straps on the SD and radio buses

SD data-out is on GPIO2 and SD data-in on GPIO15; radio clock is on GPIO5. All three are boot straps on the ESP32 (h). The vendor's note is "remove the SD card when uploading the sketch, otherwise it will not be downloaded" (d): a card that drives or loads GPIO2 at reset would block download mode (i; no card was tried).

### 5. Small things

- The classic ESP32 ROM does not implement `esptool get-security-info` ("Command not implemented"); read the security state from `espefuse summary` (m).
- The vendor's Arduino settings table says PSRAM "Enable" for a board its own table lists as having none (d).
- Bluetooth and Wi-Fi together did not fit the default 1.3 MB app slot with arduino-esp32 3.3.x (1.76 MB); the self-test uses the 3 MB single-slot table (m).
- GPIO16 and GPIO17 are the in-package flash's pins on a PICO-D4 (h); older LoRa32 examples that use GPIO16 as the OLED reset must not be copied to this board.

## Self-test result (m)

[`board/t3_v161_test`](../t3_v161_test/README.md), nothing attached but USB and the antenna as delivered: 8 passed, 0 failed. Receive floor −103 to −105 dBm mean on 903 to 927 MHz; channel-activity detection completed with CadDone on GPIO26; Wi-Fi 17 networks, strongest −34 dBm; Bluetooth LE 41 devices.

## Not done

- No transmission, so the power amplifier and antenna path are untested. No packet was received, so demodulation is untested.
- DIO2, the SD slot with a card, charging and battery operation.
- The OLED test pictures and the LED were not seen by the author.
- The firmware the board arrived with was not examined, by instruction.
