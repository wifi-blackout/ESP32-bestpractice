# ESP32-C3 board with a small OLED: examination and screen discovery (2026-12-05)

One unbranded ESP32-C3 board with a small OLED on it, attached to a Mac by USB-C, nothing on its pins. No vendor page was used: the board's maker is not known. Tags: (m) measured, (e) Espressif's ESP32-C3 datasheet, (o) owner's observation, (i) inferred.

## The board

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-C3 (QFN32) revision v0.4, one core, 160 MHz | (m) |
| Flash | 4 MB in the chip package, manufacturer `0x46`, device `0x4016` | (m) |
| USB | The chip's own USB Serial/JTAG; no bridge chip | (m) |
| Security | Secure boot off, flash encryption off, key blocks empty | (m) |
| Display | OLED on I2C that works with SSD1306 commands: address `0x3C`, SDA GPIO5, SCL GPIO6, 72 × 40 visible (a 0.42 inch part by its size) | (m), (o), (i) |
| Pins held high with nothing attached | GPIO5 and 6 (the I2C pull-ups, by inference), GPIO8 and 9 (two of the chip's three strapping pins; the third, GPIO2, follows its pulls here) | (m), (i), (e) |
| Pins that follow their internal pulls | GPIO0, 1, 2, 3, 4, 7, 10, 20, 21 | (m) |

## Method

- `esptool` 5.7.0 over the USB port: chip and flash identity, security info, eFuse summary, partition table. The 4 MB flash was read and the copy kept out of the repository: its NVS holds Wi-Fi settings, which were not read out.
- [`board/screen_probe`](../screen_probe/README.md), environment `c3`, with no pins given. The owner watched the screen for the last step.
- [`board/c3_oled042_test`](../c3_oled042_test/README.md): a perimeter box drawn with U8g2, watched by the owner.
- The owner's application was written back after each probe run, verified, and seen to start. The board was last left running the perimeter test; the as-received image is kept outside the repository.

## Findings

### 1. The display was found without knowing its pins

The probe scanned all 156 ordered pairs of the 13 usable pins in 6.3 s and found one device, `0x3C`, on SDA GPIO5 and SCL GPIO6 (m). The pull test alone already pointed there: GPIO5 and 6 were the only non-strapping pins held high (m).

### 2. The controller behaves as an SSD1306; its exact type is not identified

A test pattern written to display RAM did not come back on an I2C read (m). The probe stopped at that first failure then; it now tries a second pattern as well. SH1106 and SH1107 document RAM reads over I2C, so a read that fails points away from them (i). It does not prove an SSD1306: the probe files every failed read-back under "SSD1306 type", whatever the cause. What supports the name is that the panel lit and drew correctly with SSD1306 commands, the `0x8D` charge pump among them (m, o). In the first round the probe also sent `0xAD 0x8B`, the SH1106's converter command, so a lit panel did not single out `0x8D` then. In the second round it sent `0xAD 0x30` instead, which on an SSD1315 selects the internal current reference and is no charge-pump command, and the panel lit again (o). The probe does not separate SSD1306, SSD1315 and SSD1309. They share the drawing commands used here but not every setup command: the SSD1309 has no `0x8D` charge pump.

### 3. The glass is 72 × 40, at column 28 of the controller's memory

The controller cannot report which part of its 128 × 64 memory sits under the glass, so this was settled by eye, in two rounds. The first round got it wrong.

- **First round, wrong.** The probe drew lettered frames for common sizes and the owner picked the 64 × 32 one as complete, with a doubt about rows cut off at the top (o). A height tour seemed to confirm 32 rows, but it scanned only 32 rows and so could not have shown more; a review caught this. The probe's 72 × 40 frames carried wrong row settings then and could not have fitted.
- **Second round: fills that can fail.** With all 64 rows scanned, lighting only memory rows 0 to 31 gave a bar at the top of the glass; with 32 rows scanned, lighting every column outside 32 to 95 gave a bar at each side (o). So the glass has rows and columns beyond 64 × 32.
- **Against 72 × 40 at column 28:** with all 64 rows scanned, the frame's 40 rows lit the glass from edge to edge and every other row left it dark; with 40 rows scanned, the frame's 72 columns lit it fully and every other column left it dark (o). Nothing lies outside 72 × 40, and those rows and columns reach the edges.
- The one-pixel border of the 72 × 40 frame shows on all four sides (o), so the glass is not smaller than the frame either. The owner's wording was that it "does seem to all show"; on a panel this small a missing single row at an edge would be hard to see.

### 4. How to drive it

| Setting | Value |
|---|---|
| Bus | I2C, address `0x3C`, SDA GPIO5, SCL GPIO6; 400 kHz worked |
| Multiplex ratio (`0xA8`) | `0x27`, for 40 rows |
| COM pins (`0xDA`) | `0x12` |
| Display offset (`0xD3`), start line | 0, `0x40` |
| Charge pump (`0x8D`) | `0x14` |
| Current reference (`0xAD`) | `0x30`, internal |
| Orientation used | segment remap `0xA1`, COM scan `0xC8` |
| Drawing window | columns 28 to 99, rows 0 to 39 (pages 0 to 4) |

These are the values the probe sent for the second round (m), seen by the owner (o). They are also what U8g2's `U8G2_SSD1306_72X40_ER` constructor sends: multiplex `0x27`, offset 0, `0xAD 0x30`, column offset 28 ([driver source](https://github.com/olikraus/u8g2/blob/2.36.5/csrc/u8x8_d_ssd1306_72x40.c), version 2.36.5). That constructor was then run on the board in [`board/c3_oled042_test`](../c3_oled042_test/README.md) (U8g2 2.36.5): a one-pixel box on rows 0 and 39 and columns 0 and 71 showed all four lines at the edge of the glass, in the normal and the inverted picture (o). With a driver that scans 40 rows but assumes the window starts at column 0, add 28 to every x. With a 128 × 64 driver, which scans 64 rows in this orientation, add 28 to x and 24 to y (see below).

`0xAD 0x30` selects the internal current reference on an SSD1315; U8g2 sends it for these 0.42 inch modules. The first round sent `0xAD 0x8B` instead and the panel still lit, so the command is not needed for a picture here (o); its effect on brightness was not compared.

With all 64 rows scanned and this orientation, the glass shows memory rows 24 to 63, not 0 to 39 (o, from the fills). A driver set up for a 128 × 64 panel therefore puts its picture in the wrong place on this board, not merely off-centre.

## Not done

- Contrast, brightness and burn-in behaviour; the board's LED and button; the radios.
- A comparison of brightness with and without `0xAD 0x30`.
