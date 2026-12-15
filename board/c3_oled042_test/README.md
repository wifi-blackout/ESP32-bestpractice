# c3_oled042_test: perimeter box on the 0.42 inch OLED

For the small ESP32-C3 boards with a 72 × 40 OLED on I2C (`0x3C`, SDA GPIO5, SCL GPIO6); see [the examination note](../research_notes/esp32c3_oled_examination.md).

Uses U8g2's `U8G2_SSD1306_72X40_ER_F_HW_I2C` constructor and repeats three steps:

1. The constructor's name scrolls across the glass once.
2. A one-pixel box on the outermost rows and columns for six seconds, with a solid block in the top-left corner, a short tick in the bottom-right and the resolution as text.
3. The same picture inverted for two seconds, where a cut-off edge would show as a lit line.

```
pio run -t upload
pio device monitor
```

One line is printed each cycle: `C3OLED/1 <PASS|FAIL> display ...`. PASS means a device acknowledged address `0x3C`; whether the box touches all four edges of the glass is for a person to judge.
