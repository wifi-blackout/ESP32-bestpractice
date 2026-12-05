# ESP32-C5 radio checks

Two small Arduino firmwares (PlatformIO, arduino-esp32 3.3.12) for an ESP32-C5 board, written for the DIYMall / NiceMCU `ESP32-C5_MINI_V1.0` (4 MB flash, console on the chip's USB Serial/JTAG port, BOOT on GPIO28, LED on GPIO23 lit when low). Original code. Nothing here connects to a network, so no credentials are needed.

| Environment | Source | What it does |
|---|---|---|
| `c5` (default) | `src/wifi_scan.cpp` | Five passes of a 2.4 GHz-only scan and a 5 GHz-only scan, 200 ms per channel, averaged per access point and summarised per range: 2.4 GHz, U-NII-1 (36 to 48), U-NII-2A (52 to 64), U-NII-2C (100 to 144), U-NII-3 (149 to 177) |
| `c5_radios` | `src/radios.cpp` | Bluetooth LE: three 5 s active scans, averaged per address. IEEE 802.15.4: on each of channels 11 to 26, eight energy detections and one second of promiscuous receive. Wi-Fi stays off; nothing is transmitted on 802.15.4. The Bluetooth LE scan is active, so it sends scan requests, as the Wi-Fi scan sends probe requests |

| `h2_radios` | `src/radios.cpp` | The same Bluetooth LE and 802.15.4 survey built for an ESP32-H2 (Waveshare ESP32-H2-Zero: BOOT on GPIO9, addressable LED on GPIO8, both confirmed on one board; lines start with `H2RADIO/1`). The H2 has no Wi-Fi, so it has no scan environment. Board pins and the line prefix are build flags (`RADIO_PIN_BOOT`, `RADIO_PIN_LED`, `RADIO_LED_RGB`, `RADIO_TAG`), so another chip with both radios needs only a new environment |
| `c6_radios` | `src/radios.cpp` | The same survey for an ESP32-C6 (Waveshare ESP32-C6-LCD-1.47: BOOT on GPIO9, addressable LED on GPIO8; lines start with `C6RADIO/1`), with a 2.4 GHz Wi-Fi scan in front: three scans, 200 ms per channel, averaged per access point, counts and signal strengths only. The Wi-Fi scan is the `RADIO_WIFI` build flag, meant for chips whose Wi-Fi is 2.4 GHz only |

Output lines start with `C5SCAN/1`, `C5RADIO/1`, `H2RADIO/1` or `C6RADIO/1`. The finished report is repeated every 10 seconds, and BOOT runs it again. The Wi-Fi scan report lists network names and addresses as seen on the air: keep its output out of anything you publish.

```
pio run -e c5 -t upload
pio run -e c5_radios -t upload
```

## Using the Wi-Fi scan to compare antennas

Run it, change the antenna, run it again in the same place and compare the per-range lines. On one board two runs with nothing changed differed by up to 5 dB in the per-range mean on 5 GHz, so a difference has to be clearly larger than that, or averaged over several runs, to count.

Results from one board are in the [examination note](../research_notes/diymall_esp32c5_mini_examination.md); the ESP32-H2 run is in the [Waveshare ESP32-H2-Zero note](../research_notes/waveshare_esp32_h2_zero_examination.md). The ESP32-C6 run is in the [Waveshare ESP32-C6-LCD-1.47 note](../research_notes/waveshare_esp32c6_lcd147_examination.md). Energy-detect readings are not comparable between chips: the H2's stop at about −90 dBm, the C5's went to about −103 dBm and the C6's to about −104 dBm.
