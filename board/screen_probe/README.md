# screen_probe: find a small display on unknown pins

Firmware that looks for a display without being told where it is, names its controller family as far as the probe can tell, and helps a person measure the visible size.

| Step | What it does |
|---|---|
| pulls | Reads every candidate pin against its internal pull-up and pull-down |
| i2c | Bit-banged scan of addresses `0x08` to `0x77` on every ordered pin pair (156 pairs on an ESP32-C3, about 6 s). A pair that cannot idle high, or that acknowledges all three reserved test addresses, is skipped |
| oled | For a device at `0x3C`/`0x3D`: writes a pattern to display RAM and reads it back. SH1106-type parts return it. Anything that does not is reported as "SSD1306 type": a guess from a failed read, to be confirmed by the picture |
| spi | Sends "read display ID" (`0x04`, then `0xD3` if that gives nothing) bit-banged on every pin set, chip select tied low first. An answer must be the same against both pulls and, where there is a chip-select pin, must change when it is released. `0xDA` to `0xDC` are read once a set is accepted. This step runs only when no OLED was found on I2C |
| tft | Finds the reset pin by pulsing spare pins and watching the sleep bit |
| by eye | Draws frames for the common glass sizes; keys move and size the frame |

The visible size and the window's place in the controller's memory cannot be read from any of these controllers. The last step needs a person, and a frame that looks complete is not proof: a smaller frame also looks complete on a larger glass. Confirm the chosen frame with the fill test (`z`), which lights what should be outside it.

## Use

```
pio run -e c3 -t upload        # ESP32-C3, every usable pin is a candidate
pio run -e m5stickc -t upload  # the vendor's pins; only the five LCD pins are rearranged if they do not answer
pio device monitor
```

Run it with nothing else wired to the candidate pins: the scans drive each of them briefly. On a board with other parts on its pins, give the pins as the `m5stickc` environment does: the I2C pair is fixed, and the display search is kept to the pins listed in `PROBE_SPI_PINS`. With `PROBE_SEARCH=0` and no `PROBE_SPI_PINS`, only the sets in `PROBE_SPI_SETS` are tried, and the reset pin is looked for only among `PROBE_SPI_SPARE`: that search pulls each pin it tries low for 20 ms.

Result lines start `SCRPROBE/1 <PASS|FAIL|INFO> <name>`, followed by `key=value` fields and sometimes a remark. The help text has no prefix. Keys, sent over the serial port:

| Key | Effect |
|---|---|
| `n` `p`, `A`.. | next, previous, or a frame by its letter. `D`, `H` and `L` are taken by other keys below: reach those frames with `n` and `p` |
| `k` `c` | keep this frame; cycle again |
| `x` `X` `y` `Y` | move the frame left, right, up, down by one pixel |
| `w` `W` `h` `H` | narrower, wider, shorter, taller |
| `d` `D`, `v` | OLED: shift the rows by one (display offset); tour the shifts, each shown with its number |
| `u` `e` | OLED: height tour and width tour. The kept frame drawn 5 pixels too large at each end of that axis (A), then one less per end per step; F is the kept frame. The height tour scans all 64 rows while it runs, so rows past the kept frame can light, and places the frame where its rows lie in that scan. An end of the frame that is already on the first or last row of memory stays there and only the other end moves |
| `z` | OLED: fill test. Numbered steps light the kept frame's rows, every other row, its columns, every other column. Expected on a glass that is exactly the kept frame: lit, dark, lit, dark. Every row is scanned and the picture is shown not inverted |
| `i` `f` `m` | invert; flip (OLED); toggle the OLED's row wiring |
| `g` `o` | TFT: swap red and blue; rotate |
| `l<pin>` `L<pin>` | drive a pin high or low (backlight search) |
| `T` | builds that define `PROBE_SPI_SETS` and `PROBE_TFT_RST`: draw on the first given set although nothing answered. Not listed in the firmware's help |
| `s` `r` `?` | print the recipe; run discovery again; help |

Opening the USB port resets some boards (the ESP32-C3's own USB does), which restarts discovery and drops a tour started by hand. To have a tour start by itself after every reset, build with the keys to press, for example `PLATFORMIO_BUILD_FLAGS='-DPROBE_AUTOKEYS=\"Gu\"' pio run -e c3 -t upload`.

`s` prints one `recipe` line with the bus, pins, controller family, visible size, window offset and the options in force. That line is the result.

## Limits

- The height tour and the fill test need display offset 0 and refuse to start otherwise.
- With chip select tied low there is no chip-select edge between reads, which ST7735 and ST7789 parts require before the next command; such a panel may not be found.
- A TFT frame clears 240 × 320 pixels (320 × 240 when rotated); larger panels keep old pixels beyond that.
- The search reads the ID back on the display's one data line (SDA). A separate MISO pin is never read, so a module that answers only on MISO (the usual ILI9341 and ILI9488 boards) is invisible to it, as is a panel with a one-way SDA. Give the pins and use `T`.
- Whatever answers at `0x3C` or `0x3D` is written to as an OLED controller. An I/O expander at those addresses (a PCF8574A can sit there) would have its outputs changed. Check the board's parts first.
- `l<pin>` and `L<pin>` refuse the display's own pins.
- Parallel and QSPI panels are not searched.
- SSD1306, SSD1315 and SSD1309 are not told apart, and an OLED is called "SSD1306 type" whenever the RAM read-back fails.
- Drawing uses SSD1306 and SH1106 commands. An SH1107 is recognised but needs its own start-line and addressing commands, which are not sent.
- Display ID `85 85 52` is reported as ST7789V/ST7789V2: the two give the same ID.
- The SPI identity read has never succeeded on real hardware, and the code in this folder has never run against a TFT at all: the one panel tried (an ST7789V2 that works with its vendor's firmware) did not answer an earlier version, and the read timing and the `0xD3` handling were corrected afterwards without a panel to repeat the test on.
