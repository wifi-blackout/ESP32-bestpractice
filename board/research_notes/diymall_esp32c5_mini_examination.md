# DIYMall ESP32-C5_MINI_V1.0: examination and radio checks (2026-11-27)

One DIYMall (NiceMCU) `ESP32-C5_MINI_V1.0` with an on-board antenna and an external antenna plugged into its connector, attached to a Mac by USB. Tags: (m) measured, (f) read from the factory image, (d) the seller's schematic and pinout images, (s) Espressif source (ESP-IDF headers shipped with arduino-esp32 3.3.12), (i) inference. The seller's images and the factory image are not in this repository.

## The board

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-C5 revision v1.2, 48 MHz crystal (frequency taken from eFuse), 4 MB flash in the chip package (manufacturer `0x46`, device `0x4016`) | (m) |
| USB | The chip's USB Serial/JTAG controller (vendor `0x303A`, product `0x1001`) on GPIO13 (D−) and GPIO14 (D+) | (m), (d) |
| eFuses | Nothing burned beyond factory calibration and identity; no field read- or write-protected; all six key blocks empty; secure boot and flash encryption off; JTAG, USB and download mode at their defaults | (m) |
| BOOT button | GPIO28, 10 k pull-up | (d), (m) |
| LEDs | User LED on GPIO23, lit when low; power LED on the 5 V rail | (d), (m) for the user LED |
| Supply | 5 V through a diode to an ME6211 3.3 V regulator | (d) |
| Headers | IO0 to IO4, RST, 3V3, GND, 5V; IO5 to IO10, RXD, TXD, IO15 | (d) |
| UART0 | TX GPIO11, RX GPIO12 | (s) |

## Findings

### 1. The external antenna is not connected

The schematic shows a diplexer that combines the 2.4 GHz and 5 GHz paths, then a 0 Ω link to the on-board chip antenna, fitted, and a second link position to the U.FL connector marked not fitted (d). The seller's caption says the same, and the owner confirmed the link is in the on-board position. There is no RF switch and no GPIO for antenna selection. An antenna plugged into the connector as delivered does nothing; using it means moving a 0 Ω part.

This is the same trap as the antenna-selection notes in the WiFi guide, with a difference: there the selection is a GPIO a sketch forgets to set, here it is a solder link that no firmware can change.

### 2. The seller's pinout labels the UART TX pad "IO14"

GPIO14 is USB D+ on this board. UART0 TX is GPIO11 and RX is GPIO12 (s, `uart_pins.h`). Wiring a serial adapter from the printed label puts it on the USB line.

### 3. The factory firmware is a Wi-Fi test sketch, not AT firmware

The seller's page mentions AT commands. The image on the board (f) is an Arduino IDE build (arduino-esp32 3.3.7, generic "ESP32C5 Dev Module" settings, 4 MB), about 1.0 MB in the first app slot with NVS, the second slot and the file system blank. Its own strings are a "ready to test" banner and station, signal-strength and security-type labels: a scan-and-report check for the production line. Its build settings have USB console output off, so it should print on the UART0 pads and leave the USB port silent (i). This is from strings only; the image was not disassembled and the UART pads were not watched.

### 4. Wi-Fi and Bluetooth LE work on the on-board antenna; the 802.15.4 receiver runs (m)

Scans with [`board/c5_bandscan`](../c5_bandscan/README.md), indoors, one location:

| Range | Access points | Strongest | Mean |
|---|---|---|---|
| 2.4 GHz | 36 to 38 | −46 dBm | −64 to −65 dBm |
| 5 GHz U-NII-1 (ch 36 to 48) | 12 | −52 to −55 dBm | −59 to −63 dBm |
| 5 GHz U-NII-2A (ch 52 to 64) | none | | |
| 5 GHz U-NII-2C (ch 100 to 144) | 6 | −63 to −67 dBm | −63 to −68 dBm |
| 5 GHz U-NII-3 (ch 149 to 177) | 9 | −42 to −43 dBm | −59 to −61 dBm |

The two figures in a cell are two runs with nothing changed. The per-range means moved by up to 5 dB between them on 5 GHz, so an antenna comparison has to show clearly more than that, over several runs. Two runs do not measure the spread, and the mean also moves when a different set of access points is heard. No network on channels 52 to 64 was in range, so that range is untested, not failed.

- **Bluetooth LE.** 45 devices in three 5 s scans, strongest average −56 dBm, 15 at −70 dBm or better.
- **IEEE 802.15.4.** Energy detection completed on all 16 channels with no timeouts; quiet channels about −95 to −103 dBm, peaks to −55 dBm on the channels that overlap Wi-Fi channels 1, 6 and 11. One frame was decoded in 16 s of listening, at −101 dBm. With no Zigbee or Thread network nearby, frame reception is not really shown. No 802.15.4 frame was transmitted. (The Wi-Fi and Bluetooth LE scans are active ones, which send probe and scan requests.)

### 5. Arduino support for the C5 radios (s), (m)

arduino-esp32 3.3.12 has `WiFi.setBandMode()` with 2.4 GHz-only, 5 GHz-only and automatic modes, which is what makes a per-band scan possible; its Bluetooth library on the C5 is NimBLE-based; and the prebuilt libraries have IEEE 802.15.4 enabled, so `esp_ieee802154_*` can be called from a sketch. The Bluetooth build needed the larger single-slot partition table.

## Not done

- Any connection, throughput or supply test (they need network credentials).
- The external antenna, which needs the 0 Ω link moved.
- A pin self-test of the headers.
- The factory firmware's behaviour on the UART pads.
