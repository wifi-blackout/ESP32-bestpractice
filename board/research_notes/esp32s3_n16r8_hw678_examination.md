# An ESP32-S3 N16R8 development board (silk "HW678 v0.0.0"): examination (2026-11-28)

One board, attached to a Mac through the USB socket marked `COM`. From the owner: the module is marked ESP32-S3-N16R8, the silk says `HW678 v0.0.0`, there is a second socket marked `USB`, an addressable LED, separate red, green and blue LEDs, and a jumper marked USB-OTG. Tags: (m) measured, (f) read from the flash image, (o) owner's observation, (i) inference. The image is not in this repository.

## The board

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-S3 revision v0.2, dual core, 40 MHz crystal, 8 MB PSRAM in the package (eFuse: AP Memory, 3.3 V) | (m) |
| Flash | 16 MB, manufacturer `0x20`, device `0x4018`, quad | (m) |
| `COM` socket | WCH CH343 bridge (vendor `0x1A86`, product `0x55D3`) to UART0 | (m) |
| eFuses | `VDD_SPI_FORCE`, `VDD_SPI_XPD` and `VDD_SPI_TIEH` set, so the flash rail is fixed at 3.3 V (`TIEH` is the bit that chooses the voltage; clear, the forced rail would be 1.8 V) and GPIO45 no longer selects it; GPIO33 to 37 supplied from `VDD_SPI`; no secure boot, no flash encryption, key blocks empty | (m) |
| PSRAM | 8 MB found; 7.8 MB written and read back with two patterns, no bad words, 0.9 s | (m) |
| Pins | 26 header GPIOs: all follow their internal pulls, no bridges, all drive both ways (measured at the chip; the header solder joints were not probed). Straps at rest: GPIO0 high, GPIO45 low, GPIO46 low | (m) |
| Radios | Wi-Fi scan 20 networks, strongest −32 dBm; Bluetooth LE 44 devices | (m) |

## The firmware it arrived with (f)

An Arduino sketch built on arduino-esp32 2.0.x libraries (ESP-IDF v4.4.4, compiled 20 Apr 2023), 248 K, with no text of its own and the RMT driver linked in: an addressable-LED demonstration. It printed 8 bytes in 8 seconds on UART0 (m). It was built with the generic 4 MB settings: the image header says 4 MB and the partition table (two 1.25 MB app slots, 1.4 MB `spiffs`, a core-dump partition) ends at 4 MB, so 12 of the board's 16 MB were unreachable to it. NVS and the second slot were blank.

## Findings

### 1. A long flash read through the bridge fails; short reads with retries work

`esptool read-flash 0 ALL` stopped with "Serial data stream stopped: possible serial noise or corruption" at 921600 baud and with "No more data to read" at 460800, about 5 % in (m). Reading 64 chunks of 256 KB, each a separate `esptool` call with up to six attempts and a falling baud rate, completed with five failed attempts, and `verify-flash` matched the result (m). Writes were not affected; they are checked by hash. This repeats an earlier note in this repository about USB-UART bridges: back up in chunks, and always verify.

### 2. The factory image tells you nothing about the flash size

A 16 MB board carrying a 4 MB image is common on development boards. Read the flash size from the chip (`esptool flash-id`), set it in the board definition, and choose a 16 MB partition table; a sketch built with default settings uses a quarter of the flash.

### 3. The flash voltage is fixed by eFuse on this chip

With `VDD_SPI_FORCE` burned, the GPIO45 strap is ignored for the flash rail (m). The inventory guide's warning about loading GPIO45 at boot is about chips where it is not burned; `espefuse summary` tells which case a board is.

### 4. Two USB sockets, two different devices

`COM` is the bridge on UART0. `USB` is, by the layout this board copies, the chip's own USB pins (GPIO19 and 20), which can be USB Serial/JTAG or USB-OTG (i). The jumper marked USB-OTG is, on boards of this kind, the link that feeds 5 V out of the `USB` socket for host use (i); neither was examined. Which socket `Serial` uses is a build setting (`ARDUINO_USB_CDC_ON_BOOT`); the self-test fixes it to UART0 so the `COM` socket always works.

## Self-test

[`board/s3_devkit_test`](../s3_devkit_test/README.md): 6 passed, 0 failed (m).

## LEDs

- The addressable LED is on **GPIO48**, colour order green-red-blue as the core assumes: the owner saw red, green, blue, white in the GPIO48 phase and nothing in the GPIO38 phase (o). The four red and three white marker blinks appeared as sent (o), and edge counts on both pins showed each write reaching only its own pin (m).
- From the owner (o): red is on constantly (power); blue blinks during programming and green a little, and green flickers after a reset. That fits blue following data from the computer to the board and green data from the board to the computer (i). BOOT reruns the self-test.

## Not done

- The `USB` socket, the OTG jumper, and USB host or device operation.
- Which pins or bridge signals the three plain LEDs are wired to.
- The factory sketch was not disassembled.
