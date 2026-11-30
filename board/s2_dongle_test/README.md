# ESP32-S2 display dongle self-test

A small Arduino firmware (PlatformIO, arduino-esp32 3.3.x) for the LilyGO T-Dongle ESP32-S2: ST7789V 240 × 135 display, SD card slot, four-pin I2C connector marked `VDD IO43 IO44 GND`, 4 MB flash, 8 MB PSRAM, native USB only. The pin map was read from the board's factory image and agrees with the vendor's pin list ([note](../research_notes/lilygo_t_dongle_s2_factory_firmware.md)). Original code; it reproduces nothing of the vendor's.

## What it checks

| Step | What it does | Verdict |
|---|---|---|
| display | Red, green, blue and white screens with the colour's name, then a one-pixel yellow frame and a backlight ramp | by eye |
| chip | Model, revision, CPU frequency, flash size, reset reason | INFO |
| temp | Die temperature. Checks the sensor's ready flag with a 200 ms timeout before calling the driver | PASS; FAIL with register values if the sensor does not answer. The driver's own read afterwards still has no timeout, so the check narrows the risk and does not remove it |
| psram | Allocates the largest free PSRAM block and writes and reads two patterns over all of it | PASS/FAIL |
| i2c | Reads both lines with the internal pull-up and pull-down, sends a bus clear, scans addresses 1 to 126 on SDA GPIO44, SCL GPIO43 | INFO; FAIL if a line is held low |
| sd | Mounts a card over SPI (CS 10, MOSI 11, SCK 12, MISO 13), reports type, size and the number of root entries. Read only | PASS, or INFO with no card |
| wifi | One scan; reports the count and signal strengths, no network names | PASS/FAIL |
| pins | Pull classification of the GPIOs nothing on the board is known to use | INFO |

The LED on GPIO39 toggles every half second once the tests have run. BOOT (GPIO0) reruns everything.

## Output

Lines of the form `S2TEST/1 <PASS|FAIL|INFO> <name> key=value ...` on the USB CDC port at any baud rate, repeated every 10 seconds so a monitor opened late still gets them. A short form of each line is on the display.

## Build and flash

```
pio run -e s2
esptool --port <port> write-flash 0x1000 .pio/build/s2/bootloader.bin 0x8000 .pio/build/s2/partitions.bin \
    0xe000 <framework>/tools/partitions/boot_app0.bin 0x10000 .pio/build/s2/firmware.bin
```

If no USB device appears at all, check the board's two-pole DIP switch: it disconnects the chip's USB data lines from both connectors ([vendor schematic](https://github.com/Xinyuan-LilyGO/T-Dongle-ESP32S2/blob/86471ffc844bc619515af97d3a61d7e9daf7f327/schematic.pdf)).

Back up the factory image first (`esptool read-flash 0 ALL factory.bin`, then `verify-flash`). The first `esptool` command against running firmware fails while the chip re-enumerates as its ROM loader; run it again. If no port appears at all, hold BOOT while plugging the board in.

## Limits

- Run on one board. Measured there: PSRAM 8 MB with no bad words, Wi-Fi scan, I2C lines free with no external pull-ups and no devices, no card inserted, 19 free pins following the internal pulls.
- Confirmed by eye on that board: the colour screens, the frame on all four edges, the result lines, the blinking LED, and BOOT rerunning the tests.
- Not exercised on hardware: the SD path with a card, the I2C scan with a device.
- The display steps have no automatic verdict.
- `temperatureRead()` is not called directly; see below.

## The temperature read that reset the board

The first build of this test called Arduino's `temperatureRead()`. The board restarted every seven seconds; trace prints put the stop inside that call and the next boot reported reset reason 5 (interrupt watchdog).

How a temperature read can do that: on the ESP32-S2 the driver's low-level read sets a "dump" bit and then waits for the sensor's ready flag in a loop with no timeout, inside a critical section (`temperature_sensor_ll_get_raw_value()` in the `hal` headers shipped with arduino-esp32 3.3.12). If the flag never comes, the interrupt watchdog (300 ms) resets the chip.

Why the flag did not come that time is **not known**. `src/temp_debug.cpp` (environment `s2_tempdbg`) does the same read by hand with a timeout in fourteen start-up contexts, one per boot, with a log in RTC memory that survives resets: nothing before it, after LEDC, after the display, after a delay, with Wi-Fi on, after every step the self-test ran before its call, and Arduino's own call. Every context returned a reading within 2 to 230 µs, including after the factory image was restored, powered up and the debug build flashed over it with no hardware reset in between. The original build with the call restored also ran cleanly. The failure has been seen in one session only; the conditions that differed and could not be recreated are a factory firmware that had been running for a long time and a board that had not had a hardware reset since power-on.

So the self-test checks the ready flag itself, with a timeout, and only then calls the driver. If the fault returns, the result is a FAIL line with the sensor's two control registers, not a boot loop.
