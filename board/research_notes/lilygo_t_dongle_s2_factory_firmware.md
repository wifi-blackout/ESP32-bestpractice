# A LilyGO ESP32-S2 display dongle: factory firmware reading and what it teaches (2026-11-28)

One LilyGO ESP32-S2 board arrived unidentified, plugged into a Mac. Its chip was read through the ROM loader, its flash was backed up and the factory image examined. This note records what the board is, what its firmware does, and the items that are worth carrying into the guides. The image is the vendor's and is not in this repository; nothing below reproduces its code.

Tags: (m) measured on the board, (f) read from the factory image, (s) Espressif source (the `soc` headers for the ESP32-S2 shipped with arduino-esp32 3.3.12), (h) datasheet fact, (d) vendor or retailer page, (i) inference.

## Method and limits

- **Host view (m).** USB descriptors read with `ioreg`; the serial port opened with pyserial defaults and listened to.
- **ROM (m).** `esptool` 5.7.0 `flash-id` and `get-security-info`, `espefuse summary` (read only). Nothing was written to the chip or its eFuses.
- **Dump (m).** `esptool read-flash 0 ALL`, 4 MB, then `verify-flash` against the chip (digest matched).
- **Static reading (f).** Image header, partition table, printable strings, and the Xtensa code segment disassembled with the toolchain's `objdump`. Pin numbers were read from the constants loaded before calls to the Arduino pin, SPI, I2C and LEDC functions. There are no symbols, so each function was identified by its arguments and the strings around it.
- **Not done in this first pass** (the self-test further down came later and changes some of this). The display was not seen (the board was read remotely), no card was inserted, nothing was attached to the I2C connector, and no firmware of my own was flashed. The display's chip-select pin did not decode cleanly and is marked (i).

## What the board is

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-S2 revision v0.0, single core, 40 MHz crystal, no flash or PSRAM in the chip package; 8 MB PSRAM as a separate part | (m), (d) |
| Flash | 4 MB, manufacturer `0x68`, device `0x4016`, quad | (m) |
| USB | Native USB-OTG only. Running: vendor `0x303A`, product `0x0002`, product string `ESP32S2_DEV`, one CDC ACM interface pair (TinyUSB). In the ROM: same ids, product string `ESP32-S2` | (m) |
| Security | Secure boot off, flash encryption off, all key blocks empty, no eFuse read- or write-protected, JTAG and download mode enabled | (m) |
| eFuse settings | `VDD_SPI_FORCE` not set, so GPIO45 selects the flash voltage at reset; `UART_PRINT_CONTROL` enabled on UART0; GPIO33 to GPIO37 supplied from `VDD3P3_CPU`; ADC calibration version 1 present | (m) |
| Display | ST7789, 240 × 135, on its own SPI bus at 40 MHz: SCK GPIO36, MOSI GPIO35, DC GPIO37, RST GPIO38, CS GPIO34, backlight GPIO33 | (f), (m) |
| SD card | SPI mode on a second bus at 4 MHz: CS GPIO10, MOSI GPIO11, SCK GPIO12, MISO GPIO13 | (f) |
| I2C connector | SDA GPIO44, SCL GPIO43 | (f) |
| LED | GPIO39 | (f) |
| Model | LilyGO T-Dongle ESP32-S2 with ST7789V LCD, as named by the owner from the vendor's material. The vendor's pin list matches every pin read from the image: `TFT_BL` 33, `TFT_CS` 34, `TFT_MOSI` 35, `TFT_SCLK` 36, `TFT_DC` 37, `TFT_RST` 38, `TFT_MISO` 4; `TF_CS` 10, `TF_MOSI` 11, `TF_SCLK` 12, `TF_MISO` 13 | (d), (f) |

## The factory image

| Item | Value | Evidence |
|---|---|---|
| Build | Arduino sketch on Windows, arduino-esp32 2.0.0 pre-release libraries (`arduino-lib-builder`, ESP-IDF `v4.4-dev-960`, compiled 17 Apr 2021), TFT_eSPI | (f) |
| Flash settings | DIO, 40 MHz, 4 MB | (f) |
| Partitions | `nvs` 20 K, `otadata` 8 K, one 3 MB app, 960 K `spiffs`. No second app slot | (f) |
| Use | App 912 K of 3 MB; `spiffs` blank; NVS holds only the Wi-Fi driver's keys | (f) |

What it does, in order (f):

1. Starts `Serial` at 115200 (the TinyUSB CDC port), sets GPIO39 as an output.
2. Initialises the display, shows a 240 × 135 logo, and fades the backlight up with LEDC on GPIO33 (4 kHz, 8 bits).
3. Prints chip model, revision, PSRAM size and flash size on the display.
4. Scans I2C addresses 1 to 126 on GPIO44/43 and lists what answers.
5. Mounts the card over SPI, four attempts 100 ms apart, and prints its type and size.
6. Scans Wi-Fi, then connects to a network whose name and password are compiled in, and waits in a loop with no exit until it is connected.
7. Only after that: sets the clock from two NTP servers at UTC+8, turns Wi-Fi off, and enters the main loop, which shows date and time and blinks GPIO39 once a second.

Seen on this board (m): after a reset the USB port carried eleven bytes, `scan done`, and then nothing for 40 seconds. That fits step 6. Almost all of the firmware's output goes to the display, not to the serial port.

## Items for the guides

### 1. The I2C connector is on the UART0 pins

GPIO43 and GPIO44 are `U0TXD` and `U0RXD` on the ESP32-S2 (s). The factory firmware uses them as I2C SCL and SDA (f). Consequences:

- The ROM prints its boot messages on UART0 at every reset, because `UART_PRINT_CONTROL` is at its default (m). An I2C device on the connector sees that burst on its clock line before any sketch runs (i).
- A build with the console on UART0 (the ESP-IDF default, and `Serial0` in Arduino) drives GPIO43 with log text. On this board the console has to be the USB CDC port or off (i).
- Not tested here: whether a real I2C part misbehaves after the burst. A sketch that uses the connector should start with a bus-clear (nine clock pulses and a stop) before the first transaction (i).

### 2. A factory test that waits for the vendor's Wi-Fi forever

The connect loop has no timeout (f), so away from the factory the firmware never reaches its main loop: no clock, no LED blink (m, the silent port). A board that looks dead or stuck out of the box may only be waiting for a network that does not exist. The WiFi guide's rule that `setup()` must not block on the network applies to test firmware too.

### 3. Credentials in a shipped image

The network name and password are in the image as plain text, and the Wi-Fi driver has copied them into NVS as well (f). Anyone with a USB cable reads them in about 80 seconds, because flash encryption is off (m). This is the vendor's test network, so the exposure is theirs, but the mechanism is the general one: `WiFi.begin(ssid, pass)` stores both in NVS by default, and a flash dump recovers them. They are not reproduced here.

Before passing a board on, erase the whole flash, not just the app: `esptool erase-flash`. A new sketch does not clear NVS.

### 4. Flashing an S2 that has only native USB

The ESP32-S2 has no USB Serial/JTAG controller (s). The serial port exists only while the running firmware provides one, and the ROM loader is a different USB device. Measured with `esptool` 5.7.0 on macOS (m):

- The first `esptool` command against the running firmware always failed with "Could not configure port: Device not configured". It had worked: the firmware rebooted into the ROM and the port re-enumerated under the same name. The same command run again succeeded. Check the product string (`ESP32S2_DEV` running, `ESP32-S2` in the ROM) to know which side is listening.
- A hard reset from the ROM returned to the firmware, since the ROM had been entered by software and not by the strap pin. `espefuse summary` ends with such a reset, so the command after it fails once again.
- After `--after no-reset` the stub loader is still running. The next command needs `--before no-reset`, or it fails the same way.
- A sketch built without USB CDC, or one that crashes before USB starts, leaves no port at all. Then the only way in is the BOOT button (GPIO0 held low at reset). Find the button before flashing anything of your own.

Read speed over the ROM's USB port was 427 kbit/s: 79 seconds for 4 MB.

### 5. An old image says nothing about the current core

The factory image was built with a 2021 pre-release core. Its USB product string, its pin choices and its partition table are evidence about the board; its library versions are not a recommendation. The partition table has one app slot, so OTA needs a new table, and two app slots in 4 MB leave less than 2 MB each.

### 6. Read the pins out of the factory image before overwriting it

With no schematic and no model name, the image gave the pin map: the constants passed to `SPI.begin`, `Wire.begin`, `SD.begin`, `pinMode` and `ledcAttachPin` sit next to the calls, and the display's init sequence identifies the controller. This only works while the factory image is still on the board or in a backup.

## Follow-up the same day: owner's inspection and a self-test run

From the owner, reading the board (d): an AP Memory `6404L-3SQR` (8 MB quad-SPI PSRAM, 3.3 V) and a Boya `25Q32` (4 MB flash); a USB-A plug as the main port and a USB-A socket at 90 degrees to it; two small switches by the plug; a four-pin connector marked `VDD IO43 IO44 GND`; a card slot; a PCB antenna and an antenna connector selected by a 0 Ω link. The factory firmware showed a PSRAM size of 8189 K on the display.

[`board/s2_dongle_test`](../s2_dongle_test/README.md) was then flashed (arduino-esp32 3.3.x, ESP-IDF v5.5.5) and run with nothing attached (m):

- PSRAM 8 MB found; 7.3 MB written and read back with two patterns, no bad words, 1.6 s.
- I2C lines on GPIO43 and GPIO44 follow the internal pulls: free, and no external pull-ups on the board, so a device on the connector must bring its own. No devices, as expected.
- No card inserted. Wi-Fi scan found 19 to 20 networks, strongest −47 dBm.
- 19 unused GPIOs follow the internal pulls; none is held from outside.
- Seen by the owner (m): the four colour screens, the yellow frame on all four edges and the result lines, so the display pins (chip select on GPIO34 included), the 240 × 135 offsets and the backlight on GPIO33 are right; the LED on GPIO39 blinks; one of the two switches reruns the test, so it is BOOT on GPIO0, and the other is reset.
- **`temperatureRead()` reset the board.** The first build called it and restarted every seven seconds; trace prints put the stop inside that call, and the next boot reported reset reason 5 (interrupt watchdog). Without the call the firmware is stable. One board, one core version. Investigated the same day, cause not found; see below.
- A board that restarts every few seconds is hard to flash over native USB: the port exists for only part of each cycle, and `esptool` needed several attempts to catch it. The BOOT button avoids the race.

### The temperature-read reset, investigated

- **Mechanism (s).** `temperature_sensor_ll_get_raw_value()` for the ESP32-S2 sets `tsens_dump_out` and waits for `tsens_ready` in a loop with no timeout; the driver calls it inside a critical section. A sensor that never reports ready therefore ends in the interrupt watchdog, which is the reset reason seen.
- **Not reproduced (m).** A debug build (`s2_tempdbg` in the self-test project) made the same read by hand with a 200 ms timeout in fourteen contexts, one per boot. All returned a value, in 2 to 230 µs. The self-test build with the original call restored also ran. The factory image was then written back, the board power-cycled into it, and the debug build flashed over USB without a hardware reset: still no failure.
- **What is left (i).** When it failed, the factory firmware had been running for a long time and the board had seen only software and USB resets since power-on; it began to work after the first press of RST. The sensor's control registers are in the RTC domain, which those resets do not clear, so stale state is a candidate, but the attempt to recreate it did not fail and this stays a guess.
- **What to do about it (i).** Do not call the S2 temperature read where a reset is unacceptable without first checking `tsens_ready` with a timeout; the self-test now does. That narrows the risk and does not remove it: the driver's own read, made after the check, still waits without a limit. Only a bounded read of the register in place of the driver call, as the debug build does, cannot hang. A boot loop that starts in a rarely used peripheral call is worth one hardware reset before any other diagnosis.
- **Side observation (m).** After the factory image was rewritten and started by a software reset, macOS could not open its serial port at all (every open blocked), where the same firmware started from power-on had accepted opens. Replugging cleared it. Not investigated.

## The vendor's repository, read afterwards

[Xinyuan-LilyGO/T-Dongle-ESP32S2](https://github.com/Xinyuan-LilyGO/T-Dongle-ESP32S2/tree/86471ffc844bc619515af97d3a61d7e9daf7f327) at commit `86471ff` (last push 2023-04-01, MIT): a schematic dated 2022-10-19, the factory sketch and its pin header, a USB mass-storage example, a prebuilt test firmware, and a bundled TFT_eSPI. Tag (d) below means this repository.

**The disassembly held up.** `firmware/firmware.bin` is byte for byte the bootloader, partition table and application read from this board (m), so the board shipped with the published test firmware. `example/factory/factory.ino` and `pin_config.h` confirm every pin and every step read from the image, including the connect loop with no exit (`while (WiFi.status() != WL_CONNECTED)`), and the test network's name and password are in the public source.

**What the schematic adds (d).**

| Item | Schematic | Effect |
|---|---|---|
| Four-pin connector P2 | Labelled `GND`, `U0RXD`, `U0TXD`, `VDD3V3`. No pull-up resistors | It is drawn as the UART0 header; the factory sketch uses the same pins as I2C. The self-test's finding of no external pull-ups (m) agrees |
| USB | Plug and socket share `VBUS`, `D-` and `D+`. A two-pole DIP switch, SW1, sits between the chip's GPIO19/20 and those data lines | With SW1 off the chip is cut off from both connectors: no port, no flashing, while power still passes. The socket is the same bus as the plug, not a second port, and its 5 V comes straight from `VBUS` with no switch or current limit |
| Buttons | S1 from GPIO0 to ground; S2 across the capacitor on `CHIP_PU` | BOOT and reset, as found by the owner (m) |
| Backlight | GPIO33 drives an NPN transistor (S8050) in the LED cathode, with a 100 k pull-down | Active high; off while the pin floats during reset |
| LEDs | LED1 on the 3.3 V rail (power); LED2 from GPIO39 through 1 k to ground | GPIO39 is active high |
| Display connector | `SDA` GPIO35, `SCL` GPIO36, `RS` GPIO37, `RESET` GPIO38, `CS` GPIO34. No data-out line | Write-only panel. The net on GPIO37 is named `LCD_MISO` but goes to the data/command pin. `TFT_MISO` IO4 in the vendor's pin list is not on the schematic, and the repository's own library setup has `TFT_MISO -1` |
| Card slot | SPI wiring only, 22 Ω series resistors, 4.7 k pull-ups on three lines | SPI mode only, as the ESP32-S2 has no SDMMC host (s) |
| Memory | Flash on `SPICS0`, PSRAM on `SPICS1` (GPIO26), both on `VDD_SPI` | GPIO26 is not free on this board |
| Supply | `VBUS` through a Schottky diode to an AP2112K-3.3 | About 600 mA at most for the board and anything on P2 (h, regulator rating, from memory) |
| Antenna | Two 0 Ω positions select the PCB antenna or the connector | As the owner saw (m) |

**Repository traps (d).**

- `firmware/README.MD` says to select "esp32s3" in the flash tool for this ESP32-S2 board.
- `firmware.bin` is a merged image for offset 0. It begins with `0xFF` padding up to the bootloader at `0x1000`; writing it at `0x10000` as if it were an application gives a board that does not boot (i).
- The display works only with the TFT_eSPI copy in the repository. Issue #3: after the user uploaded the factory example from the IDE the screen stayed dark, and the vendor's answer was to copy the bundled library again and not let the IDE update it, because an update overwrites the setup file. The pins live in the library, not in the sketch; `pin_config.h` has them only as comments.
- The bundled setup file is named for a 240 × 280 panel in the library's selector comment but contains the 135 × 240 settings.
- Issue #1, open since 2022: there is no Arduino example for USB host on the socket. The vendor points to the ESP-IDF host examples. Since the socket shares the one data pair with the plug, host use needs the plug end unpowered by a host and 5 V supplied another way (i).
- The sketch uses the arduino-esp32 2.x LEDC calls (`ledcSetup`, `ledcAttachPin`); on 3.x they are `ledcAttach` (issue #5 asks for the update, unanswered).

**Corrections to the reading above.** The connector on GPIO43/44 is a UART header by the schematic, used as I2C by the sketch, so item 1 stands in both directions: UART0 output disturbs I2C use, and I2C use gives up the only UART console pins. The second USB connector, listed as open, is the same bus behind SW1. The pair of switches by the plug that the owner described may include SW1; the two push-buttons are S1 and S2.

## Open

- Why the temperature sensor did not report ready on the one occasion it reset the board.
- Which physical switch is the DIP switch SW1, and USB host use of the socket.
- The card slot with a card in it.
- The I2C connector under a real load, with the ROM's boot output on its clock line.
