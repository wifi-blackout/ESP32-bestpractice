# Volos Projects (VolosR) — ESP32 GUI/rendering patterns, evidence notes

Source: GitHub user **VolosR** (YouTube "Volos Projects"). 257 public repos were listed with `gh repo list VolosR` on 2026-10-15. I shallow-cloned 15 of them (`git clone --depth 1`) and read them without building or running anything. Every claim below links to a pinned commit. Where a count says "N/M", **M = 11** for the hand-drawn repos (TFT_eSPI / Arduino_GFX / M5GFX) and **M = 4** for the LVGL repos, unless the line says otherwise.

Caveats:
- Most repos are one-sketch YouTube demos. They show Volos's *style*, not production practice.
- Several BSP/driver files (`rm67162.cpp`, `lcd_bsp.c`, `bsp_lvgl_port.cpp`, `LilyGo_AMOLED.cpp`, `LVGL_Driver.cpp`) are vendor code (LilyGo/Waveshare) copied into the repos. They are marked "(vendor)" where cited.
- Repo descriptions on GitHub are empty for all 15 sampled repos. Only 3 have a README.

## Sampled repos

| # | Repo | SHA (HEAD, depth-1; first 12 chars) | Board / panel (from code) | Library | Stars | Last push |
|---|---|---|---|---|---|---|
| 1 | serverMonitor | 869786e46efe | 1.75" 466x466 CO5300 QSPI AMOLED (dir `175Amoled`), ESP32-S3 | TFT_eSPI sprite + Arduino_GFX output | 3 | 2026-06-17 |
| 2 | spectrum24 | 44235b6f687a | 368x448 SH8601 QSPI AMOLED + ES8311 codec | Arduino_GFX (GFXcanvas16) | 6 | 2026-03-06 |
| 3 | tDisplayS3WeatherStation | 14903c119a64 | LilyGo T-Display-S3, 320x170 | TFT_eSPI | 179 | 2024-08-20 |
| 4 | TDisplayDashboard | 2ad24c5bd202 | T-Display-S3 (BL on GPIO38), 320x170 | TFT_eSPI | 152 | 2023-03-08 |
| 5 | CircularDialAMOLED | 0a43abd47a4d | T-Display-S3 AMOLED 1.91" RM67162, 240x536 | TFT_eSPI sprite + vendor `lcd_PushColors` | 108 | 2024-09-26 |
| 6 | TDisplayAmoled | 0891bbee84ba | T-Display-S3 AMOLED RM67162, 536x240 | TFT_eSPI sprite + vendor `lcd_PushColors` | 82 | 2024-02-04 |
| 7 | T4AMOLEDui | 0782cc90e0e0 | LilyGo T4-S3 AMOLED, 600x450 | TFT_eSPI sprite + LilyGo_AMOLED | 66 | 2024-03-14 |
| 8 | BoatGauges | 81fc1abeba8d | 240x240 round gauge faces (panel not specified) | TFT_eSPI | 60 | 2023-09-17 |
| 9 | M5Dial | 9b3acad43671 | M5Stack Dial, round 240x240 | TFT_eSPI sprite + M5Dial/M5GFX output | 71 | 2023-11-04 |
| 10 | desktopGauges | d7265ffaac7e | M5Stack Core2, 320x240 | M5Core2 (TFT_eSPI-derived `TFT_eSprite`) | 7 | 2024-01-06 |
| 11 | TDisplayS3MeterClock | 80476406382 | T-Display-S3, 320x170 | TFT_eSPI | 31 | 2022-12-09 |
| 12 | Knob18Meters | c238ebe87949 | 360x360 SH8601 QSPI (knob, ESP32-S3) | LVGL 8 (SquareLine) + esp_lcd | 25 | 2025-07-29 |
| 13 | meterClock | 6883cd970032 | 480x480 SH8601 QSPI, AXP2101 PMIC, PCF85063 RTC | LVGL 8 (SquareLine) + esp_lcd | 11 | 2026-09-24 |
| 14 | rssiMonitor | b31d87c50d94 | LilyGo T-Display-S3 AMOLED (1.91" Plus per comment) | LVGL via LilyGo `LV_Helper` | 9 | 2025-01-11 |
| 15 | WaveShareC6lvglexample | 4af7946c85ce | Waveshare ESP32-**C6** 172x320 ST7789 | LVGL 8 (SquareLine) | 28 | 2024-12-31 |

Full SHAs are in the permalinks. Selection: the two required repos (serverMonitor, spectrum24), then the most-starred dashboards/gauges, then recent AMOLED/round/LVGL repos. Round displays: M5Dial, BoatGauges, Knob18Meters (360x360), serverMonitor (466x466) and meterClock (480x480) are square-resolution. M5Dial is the one whose panel is round by construction. AMOLED: serverMonitor, spectrum24, CircularDialAMOLED, TDisplayAmoled, T4AMOLEDui, rssiMonitor (and the SH8601 panels in 12/13). LVGL: 12-15.

---

## 1. One full-screen sprite, rebuilt and pushed every frame — **10/11** hand-drawn repos

10 of 11 hand-drawn repos render into a single screen-sized `TFT_eSprite`. TDisplayDashboard is near-full at 320x150 of 320x170. Each pushes the sprite in one transfer. The exception is spectrum24, which uses three small region canvases (see §2).

| Repo | createSprite | Push call |
|---|---|---|
| serverMonitor | 466x466 [L158](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L158-L158) | `gfx->draw16bitBeRGBBitmap` [L242](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L242-L242) |
| tDisplayS3WeatherStation | 320x170 + 164x15 [L77-L78](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L77-L78) | `pushSprite(0,0)` [L261](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L261-L261) |
| TDisplayDashboard | 320x150 [L108](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L108-L108) | `pushSprite(0,10)` [L261](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L261-L261) |
| CircularDialAMOLED | 240x536 [L57](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L57-L57) | `lcd_PushColors(0,0,240,536, getPointer())` [L152](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L152-L152) |
| TDisplayAmoled | 536x241 [L68](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L68-L68) | `lcd_PushColors(0,0,536,240, …)` [L151](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L151-L151) |
| T4AMOLEDui | 600x450 [L61](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L61-L61) | `amoled.pushColors(0,0,600,450, …)` [L269](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L269-L269) |
| BoatGauges | 240x240 [L47](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L47-L47) | `pushSprite(0,0)` [L131](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L131-L131) |
| M5Dial (watchESPI) | 240x240 [L69](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L69-L69) | `M5Dial.Display.pushImage(…, sprite.getPointer())` [L210](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L210-L210) |
| desktopGauges | 320x240 [L74](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L74-L74) | `pushSprite(0,0)` [L223](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L223-L223) |
| TDisplayS3MeterClock | 320x170 [L66](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L66-L66) | `pushSprite(0,0)` [L193](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L193-L193) |

- **Colour depth.** None of the 10 calls `setColorDepth`. All use TFT_eSPI's default 16-bit sprite. Memory: 466x466x2 = 434,312 B for serverMonitor, 600x450x2 = 540,000 B for T4AMOLEDui. Those only fit in PSRAM. No sketch requests PSRAM explicitly, and none checks the `createSprite` return value (grep for `PSRAM|ps_malloc|setColorDepth` across all `.ino` files: 0 hits). The vendor LilyGo library *does* `ps_malloc` its own rotation framebuffer when `psramFound()`: [LilyGo_AMOLED.cpp L569-L575](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/LilyGo_AMOLED.cpp#L569-L575) (vendor).
- **AMOLED pattern: "TFT_eSPI as an off-screen renderer only".** On QSPI AMOLEDs, TFT_eSPI is never attached to a panel. Its sprite is a canvas, and the raw buffer goes to a different driver:
  - `draw16bitBeRGBBitmap` (Arduino_GFX, big-endian, matching TFT_eSPI's swapped sprite buffer) in serverMonitor.
  - Vendor `lcd_PushColors` (RM67162 QSPI, chunked `SEND_BUF_SIZE 0x4000` polling transactions) in CircularDialAMOLED and TDisplayAmoled: [rm67162.cpp L223-L268](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/rm67162.cpp#L223-L268), [pins_config.h L33](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/pins_config.h#L33-L33) (vendor).
  - `amoled.pushColors` in T4AMOLEDui.
  - `M5Dial.Display.pushImage` in M5Dial.

  That makes 5/11 repos. serverMonitor shows it in the fewest lines:

```cpp
// serverMonitor 175Amoled.ino L11-13, L158-162, L242
TFT_eSPI tft = TFT_eSPI();
TFT_eSprite sprite = TFT_eSprite(&tft);
...
  sprite.createSprite(466,466);
  gfx->begin();
  gfx->setBrightness(180);
...
  gfx->draw16bitBeRGBBitmap(0,0,(uint16_t*)sprite.getPointer(),466,466);
```
[L11-L13](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L11-L13), [L158-L162](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L158-L162), [L242](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L242-L242)

- **`setSwapBytes(true)` on the sprite: 6/10.** Found in TDisplayDashboard [L109](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L109-L109), CircularDialAMOLED [L58](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L58-L58), TDisplayAmoled [L69](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L69-L69), T4AMOLEDui [L62](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L62-L62), BoatGauges [L44-L45](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L44-L45) and M5Dial [L71-L72](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L71-L72). M5Dial calls it twice.
- **Clear-everything-then-redraw every frame: 9/10.** Eight do it with `fillSprite` at the top of `draw()`:
  - serverMonitor [L179](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L179-L179)
  - Weather [L156](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L156-L156)
  - Dashboard [L156](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L156-L156)
  - CircularDial [L92](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L92-L92)
  - TDisplayAmoled [L78](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L78-L78)
  - M5Dial [L150](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L150-L150)
  - desktopGauges [L97](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L97-L97) / [L136](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L136-L136)
  - MeterClock [L92](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L92-L92)

  The ninth, BoatGauges, uses a 240x240 bitmap `pushImage` as the "clear" ([L94-L105](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L94-L105)).
- **The one exception, retained-sprite with static chrome drawn once: T4AMOLEDui (1/10).** `initDraw()` paints the cards and labels once ([L88-L178](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L88-L178)). `draw()` then repaints only the dynamic regions by re-filling their rounded rects before drawing over them ([L184-L191](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L184-L191), [L194](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L194-L194), [L219](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L219-L219), [L251](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L251-L251)). The whole sprite is still pushed every frame.

## 2. Small sprites / partial updates / double buffering

- **Region canvases instead of a full-screen buffer: 1/11 (spectrum24).** It uses three `GFXcanvas16`: the 24-band graph (`GRAPH_W` x 230), a 140x18 header and a 120x18 VU strip ([L319-L321](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L319-L321)). Each is blitted to a fixed rectangle with `draw16bitRGBBitmap` ([L255-L259](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L255-L259), [L301-L305](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L301-L305), [L451](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L451-L451)). The static chrome (title, axis rules, frequency ticks/labels) is drawn **once, directly to the panel, in `setup()`** ([L329-L381](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L329-L381)). The header canvas is redrawn only when gain changes ([L388-L410](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L388-L410)).

```cpp
// spectrum24 L319-321
  canvas = new GFXcanvas16(GRAPH_W, GRAPH_H);
  canvas2 = new GFXcanvas16(140, 18);
  canvas3 = new GFXcanvas16(120, 18);
```

- **Sub-sprite composited into the main sprite: 1/11 (weather station).** `errSprite` (164x15) holds the scrolling message ticker. It is redrawn at offset `ani` and composited with `pushToSprite` ([L152-L154](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L152-L154), [L254](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L254-L254), scroll step [L268-L270](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L268-L270)). The `pushToSprite` call sits inside the 3-iteration chip loop, so it runs 3 times per frame.
- **True double buffering (two sprites, ping-pong, or DMA push): 0/11.** No sketch calls `pushImageDMA`/`initDMA`. The vendor AMOLED push is `spi_device_polling_transmit`, which blocks ([rm67162.cpp L264-L265](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/rm67162.cpp#L264-L265), vendor).
- **LVGL partial double buffers: 3/4.** All are partial buffers (not full-screen), with two buffers:
  - Knob18Meters: 2 x (360 x 36) `MALLOC_CAP_DMA` ([lcd_bsp.c L252-L256](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/lcd_bsp.c#L252-L256), `BUF_HEIGHT = V_RES/10` [lcd_config.h L18](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/lcd_config.h#L18-L18)).
  - meterClock: 2 x (480 x 50) DMA ([bsp_lvgl_port.cpp L176-L180](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/bsp_lvgl_port.cpp#L176-L180)).
  - WaveShareC6: 2 x static (W*H/20) ([LVGL_Driver.h L11](https://github.com/VolosR/WaveShareC6lvglexample/blob/4af7946c85ce78f79f23490f16716cedac69227e/NewYearExample/LVGL_Driver.h#L11-L11), [LVGL_Driver.cpp L10-L11](https://github.com/VolosR/WaveShareC6lvglexample/blob/4af7946c85ce78f79f23490f16716cedac69227e/NewYearExample/LVGL_Driver.cpp#L10-L11)).

  rssiMonitor uses LilyGo's external `LV_Helper` (not in repo). Two of the three ports also install a 2-pixel-aligned `rounder_cb`, which these QSPI AMOLED controllers need ([lcd_bsp.c L331-L344](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/lcd_bsp.c#L331-L344), [bsp_lvgl_port.cpp L55-L66](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/bsp_lvgl_port.cpp#L55-L66)) (vendor).

## 3. Redraw cadence

| Trigger | Count | Evidence |
|---|---|---|
| Redraw on **every `loop()`**, no frame limiter | **8/11** | Weather [L302-L305](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L302-L305); Dashboard [L346](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L346-L346); TDisplayAmoled [L228](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L228-L228); T4 [L300](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L300-L300); BoatGauges [L77-L131](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L77-L131); M5Dial [L109-L213](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L109-L213); desktopGauges mode 0 [L313](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L313-L313); MeterClock [L197-L198](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L197-L198) |
| Redraw **only when data changed** | 2/11 | serverMonitor: once per HTTP poll, `interval = 3000` ms [L31](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L31-L31), [L257-L317](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L257-L317); CircularDialAMOLED: `if(angle!=prev) draw()` [L191-L194](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L191-L194) |
| Redraw paced by data source | 1/11 | spectrum24: each blocking `i2s_read` of N=128 samples @16 kHz (≈8 ms) → FFT → draw [L413-L452](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L413-L452), [L71-L72](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L71-L72) |
| On-screen FPS meter | 3/11 | TDisplayAmoled [L191-L192](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L191-L192); T4 [L274](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L274-L274), [L301-L302](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L301-L302); MeterClock (averaged over 100 frames) [L82-L91](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L82-L91) |
| LVGL: dedicated task, sleep = `lv_timer_handler()` return clamped to [5, 500] ms | 1/4 | meterClock [bsp_lvgl_port.cpp L85-L98](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/bsp_lvgl_port.cpp#L85-L98), [user_config.h L39-L43](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/user_config.h#L39-L43) (vendor) |
| LVGL: dedicated task, fixed `vTaskDelay(1)` | 1/4 | Knob18Meters [L348-L380](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L348-L380) |
| LVGL: `lv_timer_handler`/`lv_task_handler` in `loop()` + `delay()` | 2/4 | WaveShareC6 `delay(5)` [L41-L42](https://github.com/VolosR/WaveShareC6lvglexample/blob/4af7946c85ce78f79f23490f16716cedac69227e/NewYearExample/NewYearExample.ino#L41-L42); rssiMonitor `delay(600)` [L83-L84](https://github.com/VolosR/rssiMonitor/blob/b31d87c50d947d3ef918edf7dfd393b8eb14a12b/AmoledPLUS/AmoledPLUS.ino#L83-L84) |

- **Animation speed tied to frame rate: at least 6/11.** No `millis()` delta is used. Examples:
  - Weather ticker `ani--` per frame [L268](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L268-L268)
  - T4 seconds-arc `seg++` per frame [L297-L298](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L297-L298)
  - spectrum peak fall "2 px per frame" [L217](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L217-L217)
  - M5Dial rotating dot `rAngle-3` per frame [L114](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L114-L114)
  - TDisplayAmoled `aniFrame++` [L200](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L200-L200)
  - MeterClock: the NTP read itself runs every 30 frames [L199-L203](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L199-L203)

  The contrast case is meterClock (LVGL). It uses three independent `millis()` schedulers: 6 ms line animation, 60 ms tick animation, 100 ms RTC read. Labels are updated only when the second changes: [L172-L247](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L172-L247).

```cpp
// meterClock Clock.ino L212-220 — poll RTC at 10 Hz, repaint labels only on change
   if (millis() - lastUpdateRTC >= 100)
    {
     lastUpdateRTC = millis();
    pcf85063a_get_time_date(&pcf85063, &datatime);
    pcf85063a_datetime_to_str(LvglDataBuff, datatime);
    }

    if(datatime.sec!=secBuf)
    {
```
[L212-L220](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L212-L220)

## 4. Fonts

- **Smooth (anti-aliased VLW) fonts compiled in as PROGMEM `.h` arrays + `loadFont`/`unloadFont`: 6/11** (serverMonitor, Weather, TDisplayAmoled, T4AMOLEDui, M5Dial, TDisplayS3MeterClock). No sketch loads fonts from SPIFFS/LittleFS.
- **Agency FB is the house font: 4/11 repos** (serverMonitor, Weather, T4AMOLEDui, M5Dial). I identified the faces by decoding the VLW header and the trailing font-name strings in each array (all version 11 VLW, 233 glyphs):

| Repo | file → face, px size |
|---|---|
| serverMonitor | `bigFont` Agency FB 108, `valueFont` 48, `midleFont` 30, `smallFont` 22 ([L6-L9](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L6-L9)) |
| Weather | `bigFont` Agency FB 64, `tinyFont` 42, `midleFont` 30, `smallFont` 22, `font18` **Agency FB Bold** 18 ([L6-L11](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L6-L11)) |
| T4AMOLEDui | `hugeFatFont` Agency FB Bold 42, `fatFont` Bold 32, `bigFont` 30, `middleFont` 26, `smallFont` 22 ([L6-L10](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L6-L10)) |
| M5Dial | `bigFont` Agency FB 50, `secFont` 36, `middleFont` 26, `smallFont` Bold 20, `Noto` = Noto Sans Bold 15 ([L9-L13](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L9-L13)) |
| TDisplayAmoled / MeterClock | TFT_eSPI example fonts: NotoSansBold15, NotoSansMonoSCB20, Latin_Hiragana_24 (VLW name: Microsoft YaHei); TDisplayAmoled also includes NotoSansBold36 (unused) ([TA L4-L8](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L4-L8), [MC L2-L4](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L2-L4)) |

  Sizes form a ladder. A huge numeric value (108 px on 466 px, 64 px on 170 px) sits with ~2-3 mid sizes and a ~20-22 px label size.
- **Font load placement: per frame, grouped by font, 6/6 smooth-font repos.** Each `draw()` does `loadFont(X)` → all strings in X → `unloadFont()` → next font. Loads per frame:
  - serverMonitor 4 [L196-L236](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L196-L236)
  - M5Dial 5 [L154-L211](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L154-L211)
  - MeterClock 3 [L144-L172](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L144-L172)
  - T4 8 [L184-L260](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L184-L260)
  - Weather 10 [L162-L251](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L162-L251)
  - TDisplayAmoled 11 [L87-L138](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L87-L138)

  **3/6 load and unload inside a `for` loop.** None keeps a font loaded across frames.

```cpp
// tDisplayS3WeatherStation L244-251 — font18 loaded/unloaded 3x per frame
  for (int i = 0; i < 3; i++) {
    sprite.fillSmoothRoundRect(144 + (i * 60), 100, 54, 32, 3, grays[9], bck);
    sprite.setTextColor(grays[3], grays[9]);
    sprite.drawString(PPlbl[i], 144 + (i * 60) + 27, 107);
    sprite.setTextColor(grays[2], grays[9]);
    sprite.loadFont(font18);
    sprite.drawString(String((int)wData[i])+PPlblU[i], 144 + (i * 60) + 27, 124);
    sprite.unloadFont();
```
[L244-L251](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L244-L251). The same shape appears in TDisplayAmoled [L129-L139](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L129-L139) and T4 [L184-L191](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L184-L191).

- **Adafruit-GFX `GFXfont` headers (from oleddisplay.squix.ch) via `setFreeFont`/`setFont`: 4/11.**
  - BoatGauges: Orbitron_Medium_28 [L53](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L53-L53).
  - desktopGauges: DSEG14_Modern_Bold_56/26 seven-segment, DejaVu_LGC_Sans_Mono_15, Dialog_plain_30 [L103-L109](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L103-L109), [L140-L143](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L140-L143).
  - spectrum24: Monospaced_plain_12, Open_Sans_Condensed_Bold_18 [L322](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L322-L322), [L332](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L332-L332).
  - CircularDialAMOLED: **60 sizes** of DialogInput (16…75 px) in `myfonts[60]` ([font.h L11976](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/font.h#L11976-L11976)). It picks the size per tick label by distance from the dial centre, a fake-perspective "fisheye" effect ([L101-L117](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L101-L117)), plus DSEG14_Classic_Regular_28 for the readout [L138](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L138-L138).
- **Built-in numbered GLCD fonts for small labels** (`drawString(s,x,y,2)` etc.): serverMonitor [L240](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L240-L240), Dashboard [L228-L229](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L228-L229), TDisplayAmoled font 7 [L82](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L82-L82), desktopGauges [L150](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L150-L150).
- **Text datum 4 (middle-centre) for centred numerals: 9/11** (e.g. serverMonitor [L195](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L195-L195), Dashboard [L110](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L110-L110), M5Dial [L73](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L73-L73)).
- **Text background colour consistently passed** (`setTextColor(fg, bg)`) so smooth-font AA edges blend into the card colour, e.g. labels on a grey chip use `bg = grays[9]` ([Weather L245-L248](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L245-L248)).

## 5. Colour palette

- **A procedurally generated grey ramp via `color565(c,c,c)` in a loop: 7/11.**

| Repo | Ramp | Link |
|---|---|---|
| serverMonitor | 13 steps, 220 → −20 each | [L166-L171](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L166-L171) |
| Weather | 13 steps, 210 → −20 | [L100-L104](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L100-L104) |
| desktopGauges | 13 steps, 220 → −20 | [L76-L81](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L76-L81) |
| M5Dial | 12 steps, 210 → −20 | [L99-L102](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L99-L102) |
| T4AMOLEDui | 24 steps, 240 → −10 | [L65-L68](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L65-L68) |
| CircularDialAMOLED | 101 steps, 50 → +2 (used to fade ticks by position) | [L81-L82](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L81-L82) |
| TDisplayS3MeterClock | 50 steps, 0 → +5; then a symmetric 11-step "lines" ramp | [L59-L63](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L59-L63) |

```cpp
// serverMonitor L166-171
     int co=220;
     for(int i=0;i<13;i++)
     {
     grays[i]=tft.color565(co, co, co);
     co=co-20;
     }
```

  Usage convention: low indices are text, high indices are surfaces. `grays[1]` is the hero number, `grays[4]`-`grays[8]` are secondary text, `grays[9]`/`grays[10]` are chip/card fills (serverMonitor [L192](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L192-L192), [L220-L226](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L220-L226); Weather [L224](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L224-L224), [L245](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L245-L245)).
- **Pure black background: 7/11** (serverMonitor, Weather, CircularDial, TDisplayAmoled, M5Dial, desktopGauges, spectrum24 `BG = RGB565_BLACK` [L50](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L50-L50)). Weather README: "I hope you like this Black&White user interface" ([README L2](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/README.md#L2-L2)). The exceptions:
  - T4: black panel inside a `0x0250` blue frame with `grays[20..22]` cards [L103-L105](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L103-L105).
  - Dashboard: navy `0x0026` [L24](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L24-L24).
  - MeterClock: light `0xE73C` background [L22](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L22-L22).
  - BoatGauges: bitmap face.
- **Accent constants (exact RGB565 values):**

| Repo | Constants | Link |
|---|---|---|
| serverMonitor | `red 0xD041`, `blue 0x0105`; arc track `0x0188`; arc values `0x130F` (RAM), `0x9091` (TEMP), `0x0D11` (LOAD); orange divider/chip `0xA061`; label colours `0x0B71`, `0x8BE1`; ESP chip `0x6860` | [L78-L80](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L78-L80), [L180-L193](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L180-L193), [L206-L208](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L206-L208) |
| TDisplayDashboard | `backColor 0x0026`, `gaugeColor 0x055D`, `dataColor 0x0311`, `purple 0xEA16`, `needleColor 0xF811`; `blockColor {0x0312,0x0290,0x01EC,0x016A}` (a 4-step blue ramp) | [L24-L28](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L24-L28), [L74-L76](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L74-L76) |
| TDisplayAmoled | rings `{0x47DD, 0xFB9F, 0x86BF, 0xFFD0}`, card `gray 0x2A0A`, grid `lines 0x8C71`, ring track `0x21C9` | [L17-L19](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L17-L19), [L131](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L131-L131) |
| T4AMOLEDui | `TFT_MAGENTA` main, `blue 0x0250`, `lightblue 0x3D3F`, `yell 0xD7B0`, `green 0x87BB`, `purple 0x684D`, `darkblue 0x09ED`; selected vs unselected bar = bright vs dark variant of the same hue | [L19-L25](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L19-L25), [L212-L215](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L212-L215) |
| TDisplayS3MeterClock | `c1 0xE73C` white, `c2 0x18C3` gray, `c3 0x9986` red, `c4 0x2CAB` green, `c5 0xBDEF` gold | [L22-L26](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L22-L26) |
| M5Dial | `0x8410`, `0x5ACB`, `0x15B3`, `0x00A3`; accent `0xA380`; label `0x35D7` | [L15-L19](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L15-L19), [L166](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L166-L166), [L186](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L186-L186) |
| spectrum24 | `dark 0x538E`, `darker 0x3A6A`, `lineCol 0x6D97`, `peekLine 0x2B6F`; VU off/on/glow `0x29C7`/`0x2D6D`/`0x5EEF`; 24-entry hue sweep `barColors` | [L31-L34](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L31-L34), [L82-L87](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L82-L87), [L283-L298](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L283-L298) |
| desktopGauges | `blue 0x1BB7`, `blue2 0x469F`, `darkOrange 0xC460` | [L44-L46](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L44-L46) |

  Pattern: one dim "track" colour plus one saturated "value" colour per metric, on near-black. Accents are used sparingly: one orange divider and one coloured chip in serverMonitor.

## 6. Visual elements

- **Arcs with track + value (anti-aliased): 4/11 hand-drawn + LVGL arcs/meters in Knob18Meters.**
  - serverMonitor `drawArc(...,fg,bg)`: full 30°-330° track in `0x0188`, then value arc `30 → 30+pct*3` over it ([L184-L190](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L184-L190)).
  - TDisplayAmoled `drawSmoothArc` track + `map(v,0,100,46,315)` value ring inside a rounded card ([L130-L132](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L130-L132)).
  - TDisplayDashboard: concentric `drawSmoothArc` bezels and red-zone arc ([L185-L194](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L185-L194)).
  - T4: 12 segmented arcs (30° with 6° gaps), lit up to brightness level ([L221-L225](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L221-L225)).
  - Knob18Meters: `lv_meter` with blue 0-20 / red 80-100 arc zones and needle ([L74-L103](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L74-L103)).

```cpp
// serverMonitor L184-190 — three ring gauges: track first, value on top
  sprite.drawArc(233-95,400,34,24,30,330,0x0188,blue);
  sprite.drawArc(233+95,400,34,24,30,330,0x0188,blue);
  sprite.drawArc(233,410,34,24,30,330,0x0188,blue);

  sprite.drawArc(233,410,34,24,30,30+ram*3,0x130F,blue);
  sprite.drawArc(233+95,400,34,24,30,30+temp*3,0x9091,blue);
  sprite.drawArc(233-95,400,34,24,30,30+load*3,0x0D11,blue);
```

- **Precomputed trig lookup tables (`float x[360]…` filled in `setup()`) for ticks, labels and needles: 5/11.** TDisplayDashboard (16 tables) [L38-L53](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L38-L53), [L125-L148](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L125-L148); CircularDialAMOLED [L30-L39](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L30-L39), [L64-L79](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L64-L79); BoatGauges [L58-L68](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L58-L68); M5Dial [L78-L97](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L78-L97); T4 (19 points) [L72-L83](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L72-L83). All use the constant `double rad=0.01745;`.
- **`drawWedgeLine` (AA tapered lines) for ticks/needles: 4/11.** Dashboard needle `drawWedgeLine(...,2,2,needleColor)` [L222-L223](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L222-L223) and ticks [L197-L217](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L197-L217); CircularDial ticks [L114-L125](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L114-L125); T4 bar chart (wedge lines as rounded bars) [L210-L216](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L210-L216); M5Dial tapered hand `drawWedgeLine(…,1,5,…)` [L208](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L208-L208).
- **`fillSmoothRoundRect` chips/cards: 6/11.** Examples: serverMonitor "ESP32" two-tone chip [L192-L193](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L192-L193); Weather 3 stat chips + graph card [L224](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L224-L224), [L245](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L245-L245); T4 card grid with r=8-14 corners [L104-L125](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L104-L125); MeterClock [L94-L103](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L94-L103); TDisplayAmoled [L130](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L130-L130); Dashboard [L180-L182](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L180-L182). **Two-tone chip:** outer rounded rect in `grays[9]`, inner one in the accent (`0x6860`), text bg set per half ([serverMonitor L192-L204](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L192-L204)).
- **Thin filled-rect dividers (2-3 px `fillRect`) rather than `drawLine`: 4/11.** serverMonitor [L180-L182](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L180-L182); Weather [L219](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L219-L219); T4 underline in series colour [L190](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L190-L190); desktopGauges [L138](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L138-L138).
- **Bar graphs and history.**
  - Weather: 24-slot hourly temperature history, auto-scaled to min/max, drawn as stacked 4x3 px blocks ([L230-L232](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L230-L232), [L285-L297](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L285-L297)).
  - TDisplayAmoled: 18-point line graph drawn twice with 1 px y-offset for thickness ([L119-L122](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L119-L122)).
  - spectrum24: 24 log-spaced bands with asymmetric attack/release smoothing (0.85 attack, 0.12 release) and peak-hold ([L176-L186](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L176-L186), [L211-L224](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L211-L224)), plus a 12-segment VU with a brighter "glow" on the last lit segment ([L281-L299](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L281-L299)).
  - **Ring buffers: 0/15.** All histories shift the whole array each sample (Weather [L286-L287](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L286-L287), TDisplayAmoled [L209-L213](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L209-L213)).
- **Gradients: 1/11.** `fillRectHGradient` pairs fake cylindrical "drum" digits on the MeterClock ([L111-L112](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L111-L112), [L183-L184](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L183-L184)).
- **Pre-rendered RGB565 bitmaps: 3/11.** BoatGauges stores 6 full 240x240 gauge faces (115,200 B each, "ImageConverter 565") and draws only the needle and number over them ([gauge1.h L1-L5](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/gauge1.h#L1-L5), [L94-L128](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L94-L128)). TDisplayAmoled has animation frames [L143](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L143-L143). desktopGauges has a 64x64 icon [L221](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L221-L221).
- **Anti-aliasing:** AA primitives (`drawSmoothArc`, `drawArc`, `fillSmoothRoundRect`, `fillSmoothCircle`, `drawWedgeLine`) appear in 8/11. Every AA call passes an explicit background colour equal to the surface it sits on, e.g. `fillSmoothCircle(380,66,9,grays[16],grays[20])` ([T4 L112-L115](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L112-L115)).

## 7. Data acquisition vs drawing

- **Hand-drawn repos: everything happens in one Arduino `loop()`. 0/11 use FreeRTOS tasks, core pinning or mutexes.**
- **Networked sketches block the UI loop on HTTP: 2/2** (serverMonitor, Weather).
  - serverMonitor performs **two sequential `HTTPClient` GETs**, string parsing and then `draw()` inside the same `loop()` ([L257-L317](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L257-L317)). It reconnects WiFi with a blocking `delay(2000)` ([L249-L254](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L249-L254)).
  - Weather calls `getData()` (HTTPS + ArduinoJson) every 180 s from `updateData()` right before `draw()` ([L275-L278](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L275-L278), [L107-L147](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L107-L147)). Because it runs on the same thread, the scrolling ticker must freeze during the fetch (inference, not observed on hardware).
- **Blocking WiFi connect in `setup()`: 4/15.** MeterClock infinite `while` [L69-L73](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L69-L73); rssiMonitor [L28-L32](https://github.com/VolosR/rssiMonitor/blob/b31d87c50d947d3ef918edf7dfd393b8eb14a12b/AmoledPLUS/AmoledPLUS.ino#L28-L32); serverMonitor (20 tries) [L127-L149](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L127-L149); Weather via WiFiManager portal [L87-L94](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L87-L94).
- **LVGL repos with a separate UI task: 2/4.**
  - Knob18Meters runs an encoder task (event-group from knob ISR callbacks) and an LVGL task. A `SemaphoreHandle_t mutex` guards the shared `value[]` ([L257](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L257-L257), [L280-L281](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L280-L281), [L304-L344](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L304-L344)).
  - meterClock wraps **every** LVGL call from `loop()` in `bsp_lvgl_lock(10)`/`bsp_lvgl_unlock()` ([L151-L156](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L151-L156), [L178-L180](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L178-L180), [L198-L207](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L198-L207), [L239-L246](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L239-L246)). Its README says this fixed a crash (see quotes).

```cpp
// meterClock Clock.ino L151-156 — try-lock with timeout; skip the frame if busy
if (bsp_lvgl_lock(10)) {
    current = lv_scr_act();
    bsp_lvgl_unlock();
} else {
    return;
}
```

- **Sensor I/O inside the render loop:** desktopGauges reads the SHT30 over I2C and the AXP battery state on every loop iteration before `draw()` ([L303-L313](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L303-L313)).

## 8. Brightness / backlight and rotation

- **Brightness set explicitly at boot: 12/15.** The exceptions are TDisplayAmoled (only on button press, [L160](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L160-L160)), M5Dial watchESPI and TDisplayS3MeterClock (none). The mechanism depends on the panel:
  - **LEDC PWM on the backlight pin: 5.** Weather GPIO38, 10 kHz, 8-bit, duty 130 ([L82-L84](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L82-L84)). Dashboard [L114-L116](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L114-L116). BoatGauges GPIO5 duty 90 [L36-L38](https://github.com/VolosR/BoatGauges/blob/81fc1abeba8dcf01c6fc339a82df6134c485c6a3/BoatGauges.ino#L36-L38). WaveShareC6 10-bit 1 kHz, `Set_Backlight(12)` (%) [L17](https://github.com/VolosR/WaveShareC6lvglexample/blob/4af7946c85ce78f79f23490f16716cedac69227e/NewYearExample/NewYearExample.ino#L17-L17), [Display_ST7789.cpp L229-L237](https://github.com/VolosR/WaveShareC6lvglexample/blob/4af7946c85ce78f79f23490f16716cedac69227e/NewYearExample/Display_ST7789.cpp#L229-L237).
  - The fifth, Knob18Meters, uses 50 kHz LEDC duty 40 on its BL pin ([L267](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L267-L267), [lcd_bl_pwm_bsp.c L9-L29](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/lcd_bl_pwm_bsp.c#L9-L29)).
  - **AMOLED: DCS command 0x51 (no backlight): 7.** CircularDial `lcd_brightness` → `lcd_send_cmd(0x51,…)` ([rm67162.cpp L338-L341](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/rm67162.cpp#L338-L341)); TDisplayAmoled; T4 (`0x5100` [LilyGo_AMOLED.cpp L631-L635](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/LilyGo_AMOLED.cpp#L631-L635)); serverMonitor `setBrightness(180)`; spectrum24 `setBrightness(200)` [L316](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L316-L316); meterClock `Lcd_SetBacklight` → 0x51 ([bsp_lvgl_port.cpp L209-L218](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/bsp_lvgl_port.cpp#L209-L218)); rssiMonitor `setBrightness(160)` [L36](https://github.com/VolosR/rssiMonitor/blob/b31d87c50d947d3ef918edf7dfd393b8eb14a12b/AmoledPLUS/AmoledPLUS.ino#L36-L36).
  - **M5 Core2: AXP LCD rail voltage, 7 levels 2580-3200 mV: 1** ([L56](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L56-L56), [L72](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L72-L72)).
  - **Boot brightness is usually below max.** 130/255, 180/255, 90/255, 40/255, 12 %, 50 %, T4 `brightness[4]` = 110/250.
- **User-adjustable stepped brightness (button/touch cycles a level table): 5/15.** Dashboard `{40,80,120,150,240}` [L63](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L63-L63), [L287-L296](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L287-L296); TDisplayAmoled `{100,120,140,180,200,230,254}` [L52](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L52-L52), [L155-L161](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L155-L161); T4 12 levels 30…250 [L33](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L33-L33), [L286-L287](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L286-L287); desktopGauges [L270-L273](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L270-L273); meterClock +20 % steps wrapping to 20 [L160-L169](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L160-L169). 3 of these draw the current level as a small segmented indicator on screen: Dashboard [L161-L162](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L161-L162), TDisplayAmoled [L145-L146](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L145-L146), T4 arcs [L221-L225](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L221-L225).
- **Rotation.**
  - T-Display-S3 sketches use `tft.setRotation(1)` (landscape 320x170): Weather [L74](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L74-L74), Dashboard [L106](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L106-L106), MeterClock [L55](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L55-L55).
  - TDisplayAmoled uses the vendor `lcd_setRotation(1)` [L71](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L71-L71).
  - CircularDial keeps native portrait 240x536 (the dial is drawn off the left edge, centre `sx=-170`) [L45-L47](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L45-L47).
  - The LilyGo_AMOLED library rotates in software by transposing the sprite into a PSRAM framebuffer on push ([LilyGo_AMOLED.cpp L713-L735](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/LilyGo_AMOLED.cpp#L713-L735), vendor).
  - None handles runtime rotation changes.

## Notable quotes from READMEs / descriptions

- All 15 sampled repos have an **empty GitHub description**. Only 3 have a README.
- meterClock README, in full: "Update 24.9.2026  13:34 .. fixed bug that couses crash, added lvgl mutex" ([README.md L1](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/README.md#L1-L1)). This is the only explicit statement about concurrency in the sample. The code change matches §7 (all `loop()` LVGL calls wrapped in `bsp_lvgl_lock`).
- tDisplayS3WeatherStation: "This time I am using affordable (13.99 USD) board, LilyGo T-Display S3. … I hope you like this Black&White user interface." ([README.md L2](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/README.md#L2-L2))
- T4AMOLEDui: "new ESP32 board with an AMOLED display … this is their top product in the AMOLED line. Here the UI I made for this board" ([README.md L2](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/README.md#L2-L2))
- Code comments with intent:
  - serverMonitor `const long interval = 3000; // 3 sec , how fast its updates` ([L31](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L31-L31))
  - spectrum24 `gfx->setTextColor(0x865A);   // vidi se 100%` (Croatian: "visible 100%") ([L330](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L330-L330))
  - spectrum24 `peak -= 2; // slow fall (2 px per frame)` ([L217](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L217-L217))
  - Weather `// generate 13 levels of gray` ([L99](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L99-L99))
  - T4 `//define level of grays or greys` ([L64](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L64-L64))

## Anti-patterns observed

1. **Blocking network I/O in the render loop (2/2 networked hand-drawn repos).** Covered in §7: serverMonitor's two serial HTTP GETs before `draw()` ([L257-L317](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L257-L317)), and Weather's HTTPS+JSON fetch between frames ([L275-L278](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L275-L278)).
2. **Smooth fonts re-loaded every frame (6/6), sometimes inside loops (3/6).** See §4: Weather [L244-L251](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L244-L251), TDisplayAmoled [L129-L139](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L129-L139), T4 [L184-L191](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L184-L191). TFT_eSPI's `loadFont` re-parses the glyph metrics and allocates tables on each call. That is library behaviour, not demonstrated in these repos.
3. **Unthrottled full redraw + full push every `loop()` (8/11)** with no dirty check (§3). Also, the animation step is tied to the frame count (at least 6/11), so speed changes with load.
4. **`String` churn in the hot path.** Examples:
   - Per-frame concatenations: Weather `"MIN:" + String(minT)` [L222-L223](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L222-L223), `String((int)wData[i])+PPlblU[i]` [L250](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L250-L250).
   - TDisplayAmoled `"FPS: "+String(fps)` [L88](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L88-L88) and zero-padding via 4 String builds per loop [L185-L188](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L185-L188).
   - M5Dial `h+":"+m` [L182](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L182-L182).
   - Knob18Meters `String(value[i]).c_str()` ×4 on every ~1 ms LVGL-task pass, whether or not the value changed [L357-L369](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L357-L369).
   - rssiMonitor re-sets 6 labels (with `IPAddress::toString()`) every pass [L69-L80](https://github.com/VolosR/rssiMonitor/blob/b31d87c50d947d3ef918edf7dfd393b8eb14a12b/AmoledPLUS/AmoledPLUS.ino#L69-L80).
   - Counter-example: meterClock uses `snprintf` into a fixed `char[40]` and updates only on change [L233-L246](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L233-L246). It still uses `String::substring` for the per-digit labels.
5. **`delay()` inside an LVGL loop.** rssiMonitor `lv_task_handler(); delay(600);` [L83-L84](https://github.com/VolosR/rssiMonitor/blob/b31d87c50d947d3ef918edf7dfd393b8eb14a12b/AmoledPLUS/AmoledPLUS.ino#L83-L84) caps the UI at ~1.6 Hz and stalls input handling.
6. **LVGL flush completion signalled before the async transfer finishes (vendor port, 1/4).** meterClock's `my_disp_flush` calls `lv_disp_flush_ready()` right after `esp_lcd_panel_draw_bitmap()` ([bsp_lvgl_port.cpp L42-L53](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/bsp_lvgl_port.cpp#L42-L53)), with `io_config.on_color_trans_done = NULL` ([L147](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/bsp_lvgl_port.cpp#L147-L147)). Compare Knob18Meters, which signals from the `on_color_trans_done` callback ([lcd_bsp.c L224](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/lcd_bsp.c#L224-L224), [L315-L319](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/lcd_bsp.c#L315-L319)).
7. **Partial LVGL calls left outside the lock after the mutex fix.** meterClock Screen2 still calls `lv_label_set_text` without `bsp_lvgl_lock` ([L270-L271](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L270-L271)).
8. **`full_refresh = 1` with a 1/20-screen draw buffer** (WaveShareC6, vendor driver): [LVGL_Driver.cpp L55](https://github.com/VolosR/WaveShareC6lvglexample/blob/4af7946c85ce78f79f23490f16716cedac69227e/NewYearExample/LVGL_Driver.cpp#L55-L55) vs [LVGL_Driver.h L11](https://github.com/VolosR/WaveShareC6lvglexample/blob/4af7946c85ce78f79f23490f16716cedac69227e/NewYearExample/LVGL_Driver.h#L11-L11). LVGL's `full_refresh` mode expects a screen-sized buffer, so this combination should be checked.
9. **Secrets committed in source.**
   - Weather OpenWeatherMap API key [L22](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L22-L22).
   - rssiMonitor SSID/password [L7-L8](https://github.com/VolosR/rssiMonitor/blob/b31d87c50d947d3ef918edf7dfd393b8eb14a12b/AmoledPLUS/AmoledPLUS.ino#L7-L8).
   - Vendor `pins_config.h` WiFi creds [CircularDial pins_config.h L16-L17](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/pins_config.h#L16-L17).
   - serverMonitor and MeterClock use `"xxxxxx"` placeholders.
10. **No checks on big allocations.** `createSprite` results are never checked (0/10), even for 434-540 KB sprites (§1). serverMonitor creates its sprite *before* `gfx->begin()` [L158-L160](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L158-L160).
11. **Small correctness slips.**
    - M5Dial watch never updates `h`/`m` from the RTC (initialised `"23"`, `"24"` [L47-L48](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L47-L48); only seconds are refreshed [L117](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L117-L117)).
    - TDisplayAmoled creates a 536x**241** sprite but pushes 536x**240** [L68](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L68-L68) / [L151](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L151-L151).
    - spectrum24 `#include "pin_config.h"` refers to a file not in the repo [L4](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L4-L4).
12. **Per-frame sensor/I2C reads coupled to drawing.** desktopGauges reads the SHT30 every loop [L306-L308](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L306-L308).

## Count summary

| Pattern | Count |
|---|---|
| Single full-screen (or near) sprite pushed per frame | 10/11 hand-drawn |
| TFT_eSPI sprite used only as off-screen canvas, pushed via another driver (AMOLED/M5GFX) | 5/11 |
| Region canvases only (no full-screen buffer) | 1/11 (spectrum24) |
| Clear + full redraw every frame | 9/10 sprite repos |
| Static chrome drawn once, dynamic regions repainted | 2/11 (T4AMOLEDui in sprite; spectrum24 direct-to-panel) |
| Redraw every loop, unthrottled | 8/11 |
| Redraw on data change | 2/11 (+1 data-paced) |
| Smooth VLW fonts via loadFont/unloadFont | 6/11 |
| …of which reload every frame | 6/6; inside a loop 3/6 |
| Agency FB | 4/11 |
| GFXfont / setFreeFont | 4/11 |
| Generated grey ramp via color565 loop | 7/11 |
| Pure black background | 7/11 |
| AA arcs (track + value) | 4/11 (+ LVGL meter 1/4) |
| Trig LUT precomputed in setup | 5/11 |
| drawWedgeLine needles/ticks | 4/11 |
| fillSmoothRoundRect chips/cards | 6/11 |
| History stored as shifted array (no ring buffer) | 2/2 history repos; ring buffer 0/15 |
| FreeRTOS tasks / mutex for UI | 0/11 hand-drawn; 2/4 LVGL |
| Blocking HTTP in UI loop | 2/2 networked hand-drawn |
| Brightness set explicitly at boot | 12/15 |
| User-steppable brightness | 5/15 |
| On-screen FPS counter | 3/11 |
