# ESP32-S3 development board self-test

A small Arduino firmware (PlatformIO, arduino-esp32 3.3.x) for a bare ESP32-S3 development board of the DevKitC-1 layout with 16 MB flash and 8 MB octal PSRAM (N16R8), run from the USB-UART bridge port with nothing wired to the headers. Original code.

| Step | What it does | Verdict |
|---|---|---|
| chip | Model, revision, flash, free heap, reset reason, die temperature | INFO |
| psram | Allocates the largest free PSRAM block and writes and reads two patterns over it | PASS/FAIL |
| pulls | 26 header GPIOs against their internal pull-up and pull-down; raw level of the straps GPIO0, 45, 46 | FAIL on inconsistent behaviour |
| bridges | All 26 pulled up, each driven low in turn; any pin that follows is bridged | PASS/FAIL |
| drive | Each pin drives itself low and high and reads it back; pins the pull test found held from outside are skipped | PASS/FAIL |
| wifi | One scan: count and signal strengths, no names | PASS/FAIL |
| ble | A 4 s passive scan | PASS/FAIL |
| led | Between runs, on the addressable LED: four red blinks, then red, green, blue, white on GPIO48 only; three white blinks, then the same colours on GPIO38 only. The blinks go to both pins, so they show whichever pin the LED is on; the colour sequence that lights names the pin | by eye |

Not touched: GPIO19 and 20 (USB), 26 to 32 (flash), 33 to 37 (octal PSRAM), 43 and 44 (the console). **Run it with nothing connected to the headers**: the drive and bridge steps make every listed pin an output for a moment.

Output is `S3TEST/1 <PASS|FAIL|INFO> <name> key=value ...` at 115200 baud on the bridge port, repeated every 10 seconds. BOOT or the character `r` reruns the tests.

```
pio run -e s3 -t upload
```

Back up what is on the board first. On the board this was written for, a single 16 MB `read-flash` through the bridge failed at both 921600 and 460800 baud; reading 256 KB at a time with retries worked, and `verify-flash` then matched.

Result on one board (silk `HW678 v0.0.0`, ESP32-S3 v0.2, CH343 bridge): 6 passed, 0 failed; PSRAM 8 MB with no bad words; all 26 pins free, no bridges. The owner saw BOOT rerun the test. The addressable LED lit in the GPIO48 phase with the colours in the right order. Of the three plain LEDs, red is on constantly (power), blue blinks during programming and green a little, and green flickers after a reset; that fits blue showing data from the computer and green data from the board, which is an inference. After this run the drive step was changed to skip pins the pull test finds held and Bluetooth teardown to keep its memory for reruns; that build has not been run on the board. The bridge step also now leaves out pins that are already low before the walk (found on another board, where one such pin made every pin look bridged to it).
