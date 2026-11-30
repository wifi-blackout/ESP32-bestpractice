# Classic ESP32 development board self-test

A small Arduino firmware (PlatformIO, arduino-esp32 3.3.x) for a bare classic-ESP32 development board: a WROOM-32 class module, a USB-UART bridge, a BOOT button on GPIO0 and nothing wired to the headers. Original code.

| Step | What it does | Verdict |
|---|---|---|
| chip | Model, revision, flash, PSRAM, free heap, reset reason | INFO |
| pulls | 20 header GPIOs against their internal pull-up and pull-down; raw level of the input-only GPIO34, 35, 36, 39 | FAIL if a pin is held low or behaves inconsistently. GPIO2 held low is reported and not failed: an LED there reads that way |
| bridges | All 20 pulled up, each driven low in turn; any other pin that follows is bridged to it. Pins already low before the walk are left out | PASS/FAIL |
| drive | Each pin drives itself low and high and reads it back; GPIO0 (BOOT) and pins the pull test found held from outside are skipped | PASS/FAIL |
| wifi | One scan: count and signal strengths, no names | PASS/FAIL |
| ble | A 4 s passive scan | PASS/FAIL |

Not touched: GPIO1 and GPIO3 (the console), GPIO6 to GPIO11 (the module's flash), and GPIO16 and 17 on PICO chips, where they are the flash. **Not for WROVER modules as it stands**: there GPIO16 and 17 are the PSRAM, and the test cannot tell; remove them from `PINS` first. **Run it with nothing connected to the headers**: the drive and bridge steps make every listed pin an output for a moment.

Output is `DKTEST/1 <PASS|FAIL|INFO> <name> key=value ...` at 115200 baud, repeated every 10 seconds. BOOT or the character `r` reruns the tests; GPIO2, the usual LED pin, toggles every half second between runs; many boards, especially those with only a power LED, have nothing on it.

```
pio run -e devkit -t upload
```

Back up what is on the board first (`esptool read-flash 0 ALL factory.bin`, then `verify-flash`).

Result on one board (ESP32-D0WD-V3 v3.1, 4 MB, CP2102): 5 passed, 0 failed; 19 of 20 pins free, GPIO0 held high by its pull-up, no bridges. That board has no user LED (its one red LED is a power light), so the GPIO2 toggle shows nothing there; the BOOT rerun was not confirmed. After this run the drive step was changed to skip GPIO0 and held pins, and Bluetooth teardown to keep its memory for reruns; that build has not been run on that board.

Result on a second board (ESP32-D0WDQ6 v1.1, 4 MB, CH340, silk "ESP32 Devkit_C", delivered with blank flash) with the current build: 5 passed, 0 failed, three reruns with `r` including Bluetooth; GPIO2 held low by its LED; the owner saw the LED blink and BOOT rerun the test. Uploads needed 230400 baud. See the [note](../research_notes/esp32_devkitc_blank_flash_examination.md).
