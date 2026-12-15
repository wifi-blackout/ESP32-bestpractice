# Waveshare ESP32-H2-Zero-M: examination and radio survey (2026-11-29)

One Waveshare ESP32-H2-Zero-M attached to a Mac by USB-C, nothing on its header. Tags: (m) measured, (f) read from the factory image, (d) Waveshare's [wiki page](https://www.waveshare.com/wiki/ESP32-H2-Zero), (s) arduino-esp32 3.3.12 source, (o) owner's observation, (i) inference.

## The board

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-H2FH4S revision v1.2, single core, 96 MHz, 32 MHz crystal | (m) |
| Flash | 4 MB in the chip package, manufacturer `0xC8`, device `0x4016` | (m) |
| Radios | Bluetooth 5 LE and IEEE 802.15.4. **No Wi-Fi** | (m) |
| USB | The chip's own USB Serial/JTAG (vendor `0x303A`, product `0x1001`); no bridge chip | (m) |
| Security | Secure boot off, flash encryption off, all key blocks empty, no write-protected eFuses, JTAG and download mode enabled | (m) |
| Antenna | 2.4 GHz ceramic chip antenna | (d) |
| "-M" | The same board with the header soldered on | (d) |
| LED and button | Addressable LED on GPIO8, BOOT button on GPIO9. The wiki gives the numbers only in a picture; the survey firmware lit the LED blue through GPIO8 and reran on a press read from GPIO9, and the owner saw both | (o) |

## Method

- `esptool` 5.7.0 over the USB Serial/JTAG port: chip and flash identity, security info, eFuse summary. No button was needed; the port resets the chip into the ROM by itself.
- The whole 4 MB flash was read (19 s, in one piece) and `verify-flash` matched. The image is the vendor's and is kept out of the repository.
- The image was read for its partition table, application descriptor and strings; it was not disassembled.
- The radio survey from the ESP32-C5 examination ([`board/c5_bandscan`](../c5_bandscan/README.md), environment `h2_radios`) was flashed and run twice, the second time after a reset.

## Findings

### 1. No Wi-Fi: check the chip before choosing a test

The ESP32-H2 has Bluetooth LE and 802.15.4 only (Zigbee, Thread, Matter over Thread). A Wi-Fi scan or soak test cannot be run on it; the survey below is the equivalent for the radios it has.

### 2. The factory firmware is a production test, silent on USB

The image (f) is an ESP-IDF v5.5 build of Espressif's `blink` example, compiled 2025-08-19, extended by the maker: its strings include a "Bluetooth Test" that scans and prints the names and addresses it finds, then an "RGB And GPIO Test". One 1 MB `factory` partition, no OTA slots. Six seconds of listening on the USB port after plugging in returned nothing (m), so the test either prints once at start-up or uses the UART pins; which was not established.

Its NVS holds Bluetooth host state: local identity keys and several entries keyed by what look like device addresses (f). A factory image can therefore carry radio identities from the test station as well as credentials. They are not reproduced here.

### 3. Download needs no button, despite the wiki

The wiki describes holding BOOT and pressing RESET, and also offers CH343 serial drivers (d). This board has no bridge: it is the chip's USB Serial/JTAG, which macOS drives without a driver, and `esptool` and PlatformIO entered the ROM and reset back out unaided (m). The button sequence is for firmware that has taken the USB pins or crashed early.

### 4. Opening the port can reset the board

As on the ESP32-P4, opening the port with DTR and RTS cleared before the open resets the chip (reset reason `USB_UART_HPSYS`), while the pyserial defaults do not (m). The survey's second run was started this way on purpose.

## Radio survey (m)

Same firmware and settings as the C5 survey: three 5 s active Bluetooth LE scans averaged per address; on each 802.15.4 channel eight energy detections of 16 ms and one second of promiscuous receive. On-board antenna, indoors, one position. The two figures in a cell are the two runs.

| Measure | Run 1 | Run 2 |
|---|---|---|
| Bluetooth LE devices heard | 34 | 33 |
| Strongest device, average | −45 dBm | −45 dBm |
| Mean of the per-device averages | −68 dBm | −67 dBm |
| Devices at −70 dBm or better | 17 | 17 |
| 802.15.4 channels measured, energy-detect timeouts | 16, 0 | 16, 0 |
| Quietest channels, mean energy | −90 dBm | −90 dBm |
| Highest energy peak | −52 dBm (ch 17) | −53 dBm (ch 17) |
| 802.15.4 frames decoded | 1 (ch 25, −52 dBm) | 0 |

- **Bluetooth LE works.** The counts and levels repeat within 1 dB and one device between runs.
- **The 802.15.4 receiver runs** on all 16 channels. The peaks sit on the channels that overlap busy Wi-Fi channels and move between runs, as Wi-Fi traffic does. One frame was decoded in 32 s of listening; with no Zigbee or Thread network known to be nearby that is too little to call frame reception shown.
- **Energy readings stop at −90 dBm** on this chip (five channels read exactly −90 mean and max). The C5 on the same firmware reported quiet channels down to about −103 dBm. So the H2's energy-detect figure has a floor near −90 dBm (i), and "quiet" on the two chips is not the same number. Do not compare energy-detect values across chip types without checking each one's floor.
- **Not a comparison with the C5 board.** The C5 figures (45 devices, strongest −56 dBm) were taken on another day; nothing here says which antenna is better.
- No 802.15.4 frame was transmitted. The Bluetooth LE scan is an active one and sends scan requests.

## Not done

- No pin test: the header pins, straps and pull-ups were not exercised.
- 802.15.4 transmit, joining a Zigbee or Thread network, Bluetooth connections, range.
- The factory image was not disassembled; the schematic was not read.
