# Waveshare ESP32-C6-LCD-1.47 self-test

A small Arduino firmware (PlatformIO, arduino-esp32 3.3.12) for the Waveshare ESP32-C6-LCD-1.47: ESP32-C6FH4 with 4 MB flash, a 172 × 320 ST7789 display and a microSD slot on one SPI bus, an addressable LED, console on the chip's USB Serial/JTAG port. Original code. The pin map is the vendor's documentation. It connects to no network, so no credentials are needed.

| Step | What it does | Verdict |
|---|---|---|
| chip | Model, revision, flash, free heap, reset reason, die temperature | INFO |
| pulls | The ten GPIOs with no part on them (0, 1, 2, 3, 16, 17, 18, 19, 20, 23) against their internal pull-up and pull-down | FAIL on inconsistent behaviour |
| board_pins | The pins the board uses (4 to 9, 14, 15, 21, 22), read against the internal pulls once at start, before any driver touches them | INFO |
| bridges | The ten pulled up, each driven low in turn; any pin that follows is bridged | PASS/FAIL |
| drive | Each of the ten drives itself low and high and reads it back; pins found held from outside are skipped | PASS/FAIL |
| sd | Mounts a card if one is fitted and counts the entries in its root directory. Read only | PASS/FAIL, INFO with no card |
| wifi | One scan: count and signal strengths, no names | PASS/FAIL |
| ble | A 4 s passive scan | PASS/FAIL |
| display | Red, green, blue, white, each named on screen; then a one-pixel yellow frame (all four edges visible means the offsets are right) and a backlight ramp from dark to full; then the results | by eye |
| led | Between runs the LED on GPIO8 shows red, green, blue, white, off, 0.7 s each | by eye |

Not touched: GPIO12 and 13 (USB). **Run it with nothing connected to the header**: the drive and bridge steps make each of the ten pins an output for a moment.

Output is `C6LCD/1 <PASS|FAIL|INFO> <name> key=value ...` on the USB port, repeated every 10 seconds. BOOT or the character `r` reruns the tests. Opening the port resets the chip, so the first report after opening is a fresh run.

```
pio run -t upload
```

Back up what is on the board first; a board that has been used may hold Wi-Fi credentials.

Result on one board (ESP32-C6FH4 v0.1): 5 passed, 0 failed, twice; no card fitted. The owner saw the display colours and frame, the backlight ramp, the LED colours in order, and BOOT rerunning the test. See the [note](../research_notes/waveshare_esp32c6_lcd147_examination.md).
