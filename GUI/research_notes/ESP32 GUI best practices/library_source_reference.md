# Library source reference: TFT_eSPI, Arduino_GFX, arduino-esp32

Behaviour checked by reading the library source, for the ESP32 GUI best-practices guide.
Researched 2026-10-15 against the exact versions the UI-mon project uses (its `platformio.ini`).

## Versions, pinned commits, and how local line numbers compare

| Library | Local copy | Upstream pin used for permalinks |
|---|---|---|
| TFT_eSPI 2.5.43 | `UI-mon/.pio/libdeps/jc3248w535/TFT_eSPI` | tag **`V2.5.43`** (upper-case V) = `6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81` |
| GFX Library for Arduino 1.6.8 | `UI-mon/.pio/libdeps/jc3248w535/GFX Library for Arduino` | tag `v1.6.8` = `2685a776495be1f9eaf8c572cf876469bcc56585` |
| arduino-esp32 core 3.3.12 | `~/.platformio/packages/framework-arduinoespressif32` | commit `94afccf35fb1e401facddbcf9e13bcf7c76a31d8` |

Permalink prefixes:
- TFT_eSPI: `https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/`
- Arduino_GFX: `https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/`
- Core: `https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/`

How the local copies compare with upstream (files fetched raw and compared byte for byte with `cmp`):
- **Arduino_GFX:** all 10 files checked are identical to tag v1.6.8 (Arduino_GFX, Arduino_TFT, AXS15231B, ESP32QSPI, Canvas, .h and .cpp of each).
- **Core:** all 9 files checked are identical to commit 94afccf (esp32-hal-psram.c/.h, main.cpp, esp32-hal.h, esp32-hal-misc.c, Esp.cpp, SPI.cpp, NetworkEvents.cpp, Kconfig.projbuild).
- **TFT_eSPI (unexpected):** the PlatformIO registry's 2.5.43 is **not** the git tag. The local copy is byte-identical to commit `cbf06d7` ("Fix #3036", 2023-12-22). The `V2.5.43` tag was placed later, on 2024-03-04 (`6ae4c97`), and adds 4 commits.
  - Unchanged: `Sprite.h`, `Smooth_font.cpp/.h`, `User_Setup_Select.h` and `Processors/TFT_eSPI_ESP32_S3.c/.h` are identical.
  - `Extensions/Sprite.cpp` differs by one line (line 779, `pushImage(..., _bpp)` locally), so line numbers do not shift.
  - `TFT_eSPI.cpp` is identical up to line 3155. After that, the tag's `fontHeight(uint8_t)` adds a `font > 8` guard, so **upstream line = local line + 2** (for example, `drawArc` is at local 4064 and upstream 4066).
  - **All TFT_eSPI line numbers below are upstream (tag) line numbers.**
- Some files are not in any of the three repos: `sdkconfig.h` and `pioarduino-build.py` ship in the separate `framework-arduinoespressif32-libs` package (built from esp32-arduino-lib-builder). For those, only local paths are given, under `~/.platformio/packages/framework-arduinoespressif32-libs/esp32s3/`.

---

## TFT_eSPI

### 1. `TFT_eSprite::createSprite`: PSRAM use, buffer size, behaviour on failure

**Verdict: the code matches the description, but there is a major surprise. On core 3.x the PSRAM branch is compiled out, because `CONFIG_SPIRAM_SUPPORT` no longer exists.**

`createSprite` calls `callocSprite`. It returns `nullptr` when `w`/`h` < 1 or when the allocation fails. If a sprite has already been created, it returns the existing buffer. A 16-bit buffer is `(frames*w*h + frames) * 2` bytes; the extra pixel per frame is an off-screen pixel for out-of-bounds window writes. At most 2 frames are allowed.

```cpp
// Extensions/Sprite.cpp L164-L176 (callocSprite, 16 bpp)
#if defined (ESP32) && defined (CONFIG_SPIRAM_SUPPORT)
    if ( psramFound() && _psram_enable && !_tft->DMA_Enabled)
    {
      ptr8 = ( uint8_t*) ps_calloc(frames * w * h + frames, sizeof(uint16_t));
    }
    else
#endif
    {
      ptr8 = ( uint8_t*) calloc(frames * w * h + frames, sizeof(uint16_t));
```
- callocSprite: https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L153-L219
- createSprite, including `if (_img8) {...return _img8_1;} return nullptr;`: https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L51-L108
- The sprite constructor sets `_psram_enable = true` (L39). The `TFT_eSPI` constructor and `setAttribute(PSRAM_ENABLE, …)` are guarded by the same macro: TFT_eSPI.cpp [L477-L481](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L477-L481) and [L4863-L4869](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4863-L4869).

**What actually happens on arduino-esp32 3.3.12 / ESP-IDF 5.5.**
- `CONFIG_SPIRAM_SUPPORT` is not defined anywhere: not in `esp32s3/qio_opi/include/sdkconfig.h` (which defines `CONFIG_SPIRAM 1`) and not in TFT_eSPI. So every `ps_calloc` branch in TFT_eSPI is dead code, and sprites always use plain `calloc()`. The same applies to the smooth-font metric arrays (item 3).
- Sprites still end up in PSRAM, by another route. The sdkconfig sets `CONFIG_SPIRAM_USE_MALLOC 1` and `CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL 4096`. The core then calls `heap_caps_malloc_extmem_enable(4096)` ([esp32-hal-psram.c L103-L105](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-psram.c#L103-L105)). After that, any `malloc`/`calloc` of 4096 bytes or more is tried in external RAM first, then falls back to internal RAM.
  - Consequence 1: a large sprite lands in PSRAM, but **TFT_eSPI's `!DMA_Enabled` check is skipped**.
  - Consequence 2: if PSRAM is full, `calloc` silently falls back to internal RAM instead of failing.
  - Consequence 3: a sprite smaller than 4 KB goes to internal RAM.
- Guide advice: to force placement, allocate the buffer yourself with `heap_caps_malloc(..., MALLOC_CAP_SPIRAM)`, or check `esp_ptr_external_ram(spr.getPointer())` after creation. Do not rely on `setAttribute(PSRAM_ENABLE, …)`, which does nothing on core 3.x.

### 2. `TFT_eSprite::setRotation` and `getPointer`

**Verdict: confirmed. `setRotation` only has an effect on 1-bpp sprites.**

```cpp
// Extensions/Sprite.cpp L1600-L1613
// Does nothing for 4, 8 and 16 bpp sprites.
void TFT_eSprite::setRotation(uint8_t r)
{
  if (_bpp != 1) return;
  rotation = r;
  ...
```
- https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L1597-L1613
- `getPointer()` returns `nullptr` when the sprite has not been created, and otherwise `_img8_1` (the start of frame 1) as a `void*`. https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L115-L122
- `createSprite` also resets `rotation = 0` (L104). To rotate a 16-bpp sprite, use `pushRotated()`, or rotate during output (item 8, `draw16bitBeRGBBitmapR1`).

### 3. Smooth fonts: `loadFont`, `unloadFont`, and per-instance font state

**Verdict: confirmed, with corrections.** Loading allocates **seven arrays per font** (one per metric, each `gCount` entries), not one allocation per glyph. All font state is in instance (non-static) public members.

- `loadFont(const uint8_t array[])` stores the pointer in the private `fontPtr` and calls `loadFont("", false)`: [Smooth_font.cpp L13-L18](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.cpp#L13-L18).
- `loadFont(String, bool flash)`:
  - Calls `unloadFont()` first if a font is already loaded.
  - Reads the 24-byte vlw header into `gFont`, then calls `loadMetrics()`. [L36-L145](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.cpp#L36-L145)
  - With a filename it opens `"/"+name+".vlw"` on SPIFFS, or on the FS passed to `loadFont(String, fs::FS&)`. `FONT_FS_AVAILABLE` is defined for the ESP32-S3 in `Processors/TFT_eSPI_ESP32_S3.h` L155.
- `loadMetrics()` makes 7 `malloc`s, each sized by `gFont.gCount`. That is 12 bytes of RAM per glyph: 2 (unicode) + 1 (height) + 1 (width) + 1 (xAdvance) + 2 (dY) + 1 (dX) + 4 (bitmap offset). It then parses 28 bytes per glyph and calls `yield()` after each glyph.
  ```cpp
  // Smooth_font.cpp L172-L178 (the ps_malloc branch above it is dead on core 3.x, see item 1)
  gUnicode  = (uint16_t*)malloc( gFont.gCount * 2);
  gHeight   =  (uint8_t*)malloc( gFont.gCount );
  gWidth    =  (uint8_t*)malloc( gFont.gCount );
  gxAdvance =  (uint8_t*)malloc( gFont.gCount );
  gdY       =  (int16_t*)malloc( gFont.gCount * 2);
  gdX       =   (int8_t*)malloc( gFont.gCount );
  gBitmap   = (uint32_t*)malloc( gFont.gCount * 4);
  ```
  https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.cpp#L153-L248
- `unloadFont()` frees all seven arrays, sets `gFont.gArray = nullptr`, closes the font file, and clears `fontLoaded`. https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.cpp#L255-L306
- The glyph bitmaps themselves are not copied. For an array font they are read in place from flash via `gFont.gArray + gBitmap[n]`. For a file font, `drawGlyph` calls `fontFile.seek()` and then `malloc(gWidth)` for **every glyph drawn**: Smooth_font.cpp L410-L416, and Sprite.cpp L2481-L2486, where the source comments "This is slow for a significant position shift!".
- Cost implications:
  - Switching fonts with `loadFont`/`unloadFont` costs 7 frees, 7 mallocs and a parse of 28 B × gCount, on every switch.
  - Glyph lookup is a **linear search**: `getUnicodeIndex` loops over all `gCount` entries for every character ([L341-L352](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.cpp#L341-L352)).
  - Prefer array (flash) fonts over filesystem fonts.
- Per-instance state:
  - `Smooth_font.h` is `#include`d inside the body of `class TFT_eSPI` ([TFT_eSPI.h L977-L982](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.h#L977-L982)).
  - `class TFT_eSprite : public TFT_eSPI` (Sprite.h L8).
  - So **every sprite has its own `gFont`, `gUnicode`…`gBitmap`, and `fontLoaded`**.
  - A sprite's destructor calls `unloadFont()` if a font is loaded (Sprite.cpp L139-L146).
  - Loading a font into the `tft` object does **not** make it available to sprites. Each sprite must call `loadFont`.
- Which members are public (Smooth_font.h [L4-L53](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.h#L4-L61)):
  - Public: `gFont` (a `fontMetrics` struct), `gUnicode`, `gHeight`, `gWidth`, `gxAdvance`, `gdY`, `gdX`, `gBitmap`, `fontLoaded`, `fontFile`, `fontFS`, `spiffs`, `fs_font`.
  - Private: only `loadMetrics()`, `readInt32()` and `fontPtr`.
  - Rendering (`drawGlyph`) reads only the public members plus `gFont.gArray`; `fontPtr` is used only while parsing.
- **Caching several fonts by swapping these public members is technically possible.** You would save and restore the 8 pointer/struct members plus `fontLoaded` (and `fs_font = false` for array fonts) between `loadFont` calls.
  - This is not a supported API.
  - You must stop `unloadFont()` from freeing the arrays you have cached. That means setting the pointers to NULL before the next `loadFont`, and doing the same before the sprite's destructor runs.
  - A simpler supported option: give each font its own sprite, since each sprite keeps its own font loaded.

### 4. Anti-aliased primitives: `drawArc`, `drawSmoothArc`, `fillSmoothRoundRect`, `drawWideLine`, `drawSpot`

**Verdict: confirmed. All exist in 2.5.43 and are anti-aliased.**

Signatures ([TFT_eSPI.h L542-L580](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.h#L542-L580)):
```cpp
void drawSmoothArc(int32_t x, int32_t y, int32_t r, int32_t ir, uint32_t startAngle, uint32_t endAngle, uint32_t fg_color, uint32_t bg_color, bool roundEnds = false);
void drawArc(int32_t x, int32_t y, int32_t r, int32_t ir, uint32_t startAngle, uint32_t endAngle, uint32_t fg_color, uint32_t bg_color, bool smoothArc = true);
void fillSmoothRoundRect(int32_t x, int32_t y, int32_t w, int32_t h, int32_t radius, uint32_t color, uint32_t bg_color = 0x00FFFFFF);
void drawSpot(float ax, float ay, float r, uint32_t fg_color, uint32_t bg_color = 0x00FFFFFF);
void drawWideLine(float ax, float ay, float bx, float by, float wd, uint32_t fg_color, uint32_t bg_color = 0x00FFFFFF);
void drawWedgeLine(float ax, float ay, float bx, float by, float aw, float bw, uint32_t fg_color, uint32_t bg_color = 0x00FFFFFF);
```

Angles: 0° is at 6 o'clock and arcs are drawn clockwise. `drawArc` does **not** anti-alias the arc ends; `drawSmoothArc` does.

Cost notes from the implementation:
- **`drawArc`** ([L4066-L4230](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4066-L4230)):
  - Scans one quadrant of the bounding square with integer math. Each edge pixel uses a fixed-point `sqrt_fraction()` (no float sqrt) and a U16.16 slope test.
  - Interior pixels are drawn as `drawFastHLine` runs.
  - Edge pixels are `drawPixel(fastBlend(alpha, fg, bg))`, skipped when alpha < 16.
  - `bg_color` is **required** (there is no read-back default).
  - Only the four `sinf`/`cosf` calls (for the end slopes) use float.
- **`drawSmoothArc`** ([L3972-L4025](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L3972-L4025)) is `drawArc` plus two `drawWedgeLine` end caps, or two `drawSpot` calls when `roundEnds` is set. So most of its cost is the float wedge code below.
- **`fillSmoothRoundRect`** ([L4402-L4450](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4402-L4450)):
  - Draws a `fillRect` body plus a corner scan using `sqrt_fraction`.
  - Edge pixels use `drawPixel(x,y,color,alpha,bg_color)`.
  - With the default `bg_color = 0x00FFFFFF` that call reads back the pixel; cheap on a sprite, slow on a panel.
- **`drawSpot` and `drawWideLine`** both call `drawWedgeLine` ([L4457-L4470](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4457-L4470)).
  - `drawWedgeLine` ([L4476-L4580](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4476-L4580)) is the expensive one: it calls `wedgeLineDistance()` (**a float `sqrtf` plus a divide**) for every pixel scanned in the bounding box.
  - With the default `bg_color` it calls `readPixel()` for every edge pixel.
  - The source labels `drawSpot` "maths intensive, so for small filled circles".
  ```cpp
  // TFT_eSPI.cpp L4587-L4592
  inline float TFT_eSPI::wedgeLineDistance(float xpax, float ypay, float bax, float bay, float dr)
  {
    float h = fmaxf(fminf((xpax * bax + ypay * bay) / (bax * bax + bay * bay), 1.0f), 0.0f);
    float dx = xpax - bax * h, dy = ypay - bay * h;
    return sqrtf(dx * dx + dy * dy) + h * dr;
  }
  ```
- Guide advice: pass an explicit `bg_color` whenever the background is a known solid colour. Read-back only makes sense in a sprite drawn over non-uniform content.

### 5. Byte order: `setSwapBytes`, how sprites store colour, `pushImage`/`pushSprite`

**Verdict: confirmed. A 16-bpp sprite stores each pixel byte-swapped, so the raw buffer is a big-endian RGB565 byte stream.**

```cpp
// Extensions/Sprite.cpp L1640-L1644 (TFT_eSprite::drawPixel, 16 bpp)
  if (_bpp == 16)
  {
    color = (color >> 8) | (color << 8);
    _img[x+y*_iwidth] = (uint16_t) color;
  }
```
- https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L1640-L1644. `fillSprite`/`fillRect` follow the same convention; `fillSprite` uses `memset` when both bytes are equal (L1516-L1528).
- `TFT_eSprite::pushImage(..., uint16_t* data)`:
  - With `_swapBytes == false` (the sprite default, Sprite.cpp L23) it `memcpy`s the source as-is, so the source must already be in big-endian byte order.
  - With `setSwapBytes(true)` it swaps while copying, which is what you want for ordinary little-endian `uint16_t` RGB565 arrays. [L1031-L1068](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L1031-L1068)
- `pushSprite(x,y)` temporarily sets `_tft->setSwapBytes(false)` and pushes `_img` unchanged, because the buffer is already in panel byte order. [L659-L675](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L659-L675)
- `setSwapBytes` only sets a flag: [TFT_eSPI.cpp L2180-L2183](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L2180-L2183).
- **Interop:** `(uint16_t*)spr.getPointer()` can go straight to Arduino_GFX `draw16bitBeRGBBitmap()` or `draw16bitBeRGBBitmapR1()` (item 8), which take big-endian data. Do **not** use `draw16bitRGBBitmap()`: it byte-swaps again (QSPI `writePixels` uses `MSB_32_16_16_SET`), and the colours come out wrong.

### 6. Using TFT_eSPI purely for sprites (`USER_SETUP_LOADED`, never calling `tft.init()`)

**Verdict: confirmed. Nothing touches SPI hardware until `init()`/`begin()` is called.**

- `#ifndef USER_SETUP_LOADED` wraps the whole user-setup include block ([User_Setup_Select.h L18-L160](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/User_Setup_Select.h#L18-L160)), so `-DUSER_SETUP_LOADED=1` plus your own `-D` flags replace `User_Setup.h`.
- The driver `#elif` chain still runs after that block (L201-L282). With no `*_DRIVER` defined it falls through to `#define TFT_DRIVER 0x0000`.
  - UI-mon defines `ST7796_DRIVER`, `TFT_WIDTH`/`TFT_HEIGHT`, all pins `-1`, `SMOOTH_FONT` and `LOAD_GLCD`/`LOAD_FONT2`. The `TFT_eSPI()` default constructor arguments come from `TFT_WIDTH`/`TFT_HEIGHT`.
  - Defining a driver is a practical requirement, not a source-enforced one: the driver `_Defines.h` supplies the colour constants and dimension defaults.
- The constructor ([TFT_eSPI.cpp L439-L527](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L439-L527)) only initialises fields and does no I/O.
- `initBus()` and `spi.begin(TFT_SCLK, TFT_MISO, TFT_MOSI, -1)` run only inside `init()` ([L611-L657](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L611-L657)).
- One side effect even without `init()`: the S3 processor file creates a **global** `SPIClass spi = SPIClass(HSPI)` when `USE_HSPI_PORT` is set, or a reference to `SPI` otherwise ([Processors/TFT_eSPI_ESP32_S3.c L12-L30](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Processors/TFT_eSPI_ESP32_S3.c#L12-L30)).
  - The `SPIClass` constructor only stores fields and creates a mutex ([SPI.cpp L38-L50](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/SPI/src/SPI.cpp#L38-L50)), so no bus is claimed.
  - UI-mon's `USE_HSPI_PORT` keeps that object off the default `SPI`/FSPI instance. Arduino_GFX's QSPI bus uses IDF `SPI2_HOST` directly.
- Sprites work without the parent being initialised: `TFT_eSprite(&tft)` keeps only a pointer.
  - `_tft->DMA_Enabled` is false unless `initDMA()` was called.
  - Never call `spr.pushSprite()` in this setup, because it would drive TFT_eSPI's (nonexistent) bus. Push `getPointer()` through Arduino_GFX instead.

---

## Arduino_GFX (GFX Library for Arduino 1.6.8)

### 7. `Arduino_AXS15231B` driver and the `Arduino_ESP32QSPI` bus

**Verdict: confirmed, with details.**

**Init operations: `axs15231b_320480_type1_init_operations`** ([display/Arduino_AXS15231B.h L296-L539](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/display/Arduino_AXS15231B.h#L296-L539)):
- A long list of vendor register blobs: 0xA0, A2, D0, A3, C1, C3–C7, C9, CF, D5–D9, DD, DF, E0–E5, A4, BB.
- Followed by `0x11` (SLPOUT), a 200 ms delay, `0x29` (DISPON), a 100 ms delay, and a 4-byte `0x2C` write.
- It does **not** send COLMOD (0x3A) or MADCTL (0x36); it relies on the panel defaults and on `setRotation`.
- There is also a `type2` table (L541) and a 180×640 default table (L41). The constructor default is the 180640 table with 360×640 dimensions, so a JC3248W535 must pass `type1` and 320×480 explicitly.

**`begin()`:** defaults the SPI clock to **32 MHz**, commented "AXS15231B Maximum supported speed" ([Arduino_AXS15231B.cpp L17-L24](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/display/Arduino_AXS15231B.cpp#L17-L24)). This overrides the bus default `ESP32QSPI_FREQUENCY` of 40 MHz whenever no speed is passed.

**Partial windows:**
```cpp
// Arduino_AXS15231B.cpp L26-L45
void Arduino_AXS15231B::writeAddrWindow(int16_t x, int16_t y, uint16_t w, uint16_t h)
{
  if ((x != _currentX) || (w != _currentW)) { ... _bus->writeC8D16D16(AXS15231B_CASET, x, x + w - 1); }
  if ((y != _currentY) || (h != _currentH)) { ... _bus->writeC8D16D16(AXS15231B_RASET, y, y + h - 1); }
  _bus->writeCommand(AXS15231B_RAMWR); // write to RAM
}
```
- https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/display/Arduino_AXS15231B.cpp#L26-L45
- So the API supports partial windows: CASET/RASET are sent, and cached so they are skipped when unchanged.
- The source contains **no** statement about whether partial windows are reliable on this panel. The source only shows they are sent; it neither confirms nor rules out the community reports of RASET-related tearing or offsets on AXS15231B in QSPI mode. Test on hardware.
- Two related details:
  - The window cache (`_currentX/Y/W/H`) means CASET/RASET are skipped when unchanged.
  - Every QSPI pixel transfer starts with cmd `0x32` and addr `0x003C00`, i.e. a RAMWR-continue (0x3C) address field. This is in `writePixels` and `writeBytes`, [Arduino_ESP32QSPI.cpp L333-L338](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/databus/Arduino_ESP32QSPI.cpp#L333-L338).

**Rotation:**
- `setRotation` supports 0–3 through MADCTL MX/MY/MV bits, after calling `Arduino_TFT::setRotation` for the offsets ([L53-L74](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/display/Arduino_AXS15231B.cpp#L53-L74)).
- `Arduino_TFT::setRotation` also handles offsets for rotations 4–7, but the AXS15231B switch maps anything other than 1–3 to the default case 0.
- The source does not say whether MV (row/column exchange) works over QSPI on this panel. That rotation 1/3 "does not work" is common community lore that this code neither confirms nor contradicts. That is the likely reason `draw16bitBeRGBBitmapR1` exists (item 8).

**QSPI databus** ([databus/Arduino_ESP32QSPI.h L8-L22](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/databus/Arduino_ESP32QSPI.h#L8-L22); [Arduino_ESP32QSPI.cpp L11-L114](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/databus/Arduino_ESP32QSPI.cpp#L11-L114)):
- Compile-time defaults: `ESP32QSPI_MAX_PIXELS_AT_ONCE 1024`, `ESP32QSPI_FREQUENCY 40000000`, `SPI2_HOST`, `SPI_DMA_CH_AUTO`. All are overridable with `-D`.
- `spi_bus_initialize(..., SPI_DMA_CH_AUTO)` with `max_transfer_sz = 1024*16 + 8`. The device is half-duplex with `queue_size = 1`.
- CS is driven manually by GPIO (`spics_io_num = -1`).
- The bus is acquired permanently unless `is_shared_interface` is set.
- Two 2 KB DMA bounce buffers are allocated with `heap_caps_aligned_alloc(16, 1024*2, MALLOC_CAP_DMA)` (L102-L111). The second buffer (`_2nd_buffer`) is allocated but **not used** by `writePixels`, `writeBytes` or `write16bitBeRGBBitmapR1`.

**Chunking and blocking:**
- Every write path loops over chunks of ≤1024 pixels (≤2048 bytes for `writeBytes`). Each chunk calls `spi_device_polling_start` and then immediately `spi_device_polling_end` (`POLL_START(); POLL_END();`, for example L361-L362 and L460-L461).
- So transfers are **blocking polling DMA**: the CPU waits on every chunk and does not overlap preparing the next one. The only exception is `write16bitBeRGBBitmapR1`, which waits for the previous chunk before refilling the same buffer.
- `writePixels` (little-endian input) byte-swaps into `_buffer32` (L322-L367).
- `writeBytes`, used by `draw16bitBeRGBBitmap`, passes **the caller's pointer directly** as `tx_buffer` (L435-L467).
  - If that buffer is in PSRAM, it is not DMA-capable, and the IDF driver allocates a DMA-capable temporary buffer and copies each chunk. The `ESP_ERR_NO_MEM if allocating DMA-capable temporary buffer failed` note in `esp_driver_spi/include/driver/spi_master.h` (local IDF 5.5 header) confirms this.
  - IDF 5.5 also offers `SPI_TRANS_DMA_USE_PSRAM` (spi_master.h L121); Arduino_GFX 1.6.8 does not use it.

### 8. `draw16bitBeRGBBitmap` and `draw16bitBeRGBBitmapR1`

**Verdict: confirmed.** Both are virtual on `Arduino_GFX` and overridden in `Arduino_TFT`. The rotation is done by the bus while it streams.

- **Declarations:** [Arduino_GFX.h L394, L399](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_GFX.h#L394-L399). R1 is `#if !defined(LITTLE_FOOT_PRINT)` only.
- **`Arduino_TFT::draw16bitBeRGBBitmap`** ([Arduino_TFT.cpp L667-L721](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_TFT.cpp#L667-L721)):
  - Clips, calls `writeAddrWindow(x,y,out_width,h)`, then `_bus->writeBytes(bitmap, w*h*2)` once.
  - When clipped horizontally, it calls `writeBytes` once per row instead.
  - No byte swap, so the input must already be big-endian, which is exactly TFT_eSprite's format.
- **`Arduino_TFT::draw16bitBeRGBBitmapR1`** ([L723-L752](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_TFT.cpp#L723-L752)):
  - Takes a `w×h` source and draws it rotated 90° into an `h×w` window: `writeAddrWindow(x, y, h, w)`, then `_bus->write16bitBeRGBBitmapR1(bitmap, w, h)`.
  - If any clipping is needed, it falls back to the slow per-pixel `Arduino_GFX::draw16bitBeRGBBitmapR1`.
- **QSPI streaming rotation** ([Arduino_ESP32QSPI.cpp L469-L514](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/databus/Arduino_ESP32QSPI.cpp#L469-L514)): for each source column `i`, it gathers that column bottom-to-top into the DMA buffer and sends it as one `h`-pixel panel row.
  ```cpp
  uint16_t *origin_offset = bitmap + ((h - 1) * w);
  for (int16_t i = 0; i < w; i++) {
    ... if (!first_send) POLL_END(); ...
    p = origin_offset + i;
    for (int16_t j = 0; j < h; j++) { _buffer16[j] = *p; p -= w; }
    _spi_tran_ext.base.tx_buffer = _buffer16;
    _spi_tran_ext.base.length = l;           // h << 4 bits
    POLL_START();
  }
  ```
  - Constraint: `h <= ESP32QSPI_MAX_PIXELS_AT_ONCE` (1024). Otherwise it calls `log_e` and **draws nothing**.
  - The gather is a strided read across the whole source buffer: a cache-unfriendly pattern when the source is in PSRAM.
  - The generic `Arduino_DataBus::write16bitBeRGBBitmapR1` ([Arduino_DataBus.cpp L137-L151](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_DataBus.cpp#L137-L151)) does the same walk byte by byte.
- **Possible bug in the clipped fallback** ([Arduino_GFX.cpp L1622-L1638](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_GFX.cpp#L1622-L1638)): it plots at `writePixel(x + w - j - 1, y + i, p)`. For a rotated image the screen width is `h`, so this looks wrong whenever `w != h`. Not tested on hardware; avoid clipping when using R1.
- `Arduino_GFX::draw16bitBeRGBBitmap` (generic, L1593-L1609) swaps bytes with `MSB_16_SET` and calls `writePixel` for every pixel. Only `Arduino_TFT` and `Arduino_Canvas` have fast paths.

### 9. `Arduino_Canvas` as a full-frame buffer

**Verdict: confirmed.**

- **Constructor:** `Arduino_Canvas(int16_t w, int16_t h, Arduino_G *output, int16_t output_x = 0, int16_t output_y = 0, uint8_t rotation = 0)` ([canvas/Arduino_Canvas.h L9-L43](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/canvas/Arduino_Canvas.h#L9-L43)).
- **`begin()`** ([Arduino_Canvas.cpp L24-L50](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/canvas/Arduino_Canvas.cpp#L24-L50)):
  - Calls `_output->begin(speed)` unless `GFX_SKIP_OUTPUT_BEGIN` is passed.
  - Allocates `w*h*2` bytes with `aligned_alloc(16, s)` on ESP32. There is no explicit PSRAM caps; at 307 KB the buffer lands in PSRAM only through the malloc threshold (item 1).
  - Returns false on allocation failure.
- **Storage format:** the framebuffer holds native little-endian RGB565 in panel orientation. Canvas rotation is applied in software in `writePixelPreclipped` (L52-L80), so the output panel stays at rotation 0.
- **`flush()`** ([L604-L610](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/canvas/Arduino_Canvas.cpp#L604-L610)) is `_output->draw16bitRGBBitmap(_output_x, _output_y, _framebuffer, WIDTH, HEIGHT)`. That means one full-window write through `writePixels`, byte-swapped into the 2 KB DMA bounce buffer, blocking until the transfer completes. It always pushes the full frame; there is no dirty-rect tracking.
- `getFramebuffer()` is at L689. Canvas also overrides `draw16bitBeRGBBitmap` (L540), so a TFT_eSprite buffer can be blitted into a Canvas.

---

## arduino-esp32 core 3.3.12

### 10. PSRAM API and board configuration for an ESP32-S3 N16R8 (octal PSRAM)

**Verdict: confirmed. One caveat: `psramFound()` does not probe the hardware.**

```cpp
// cores/esp32/esp32-hal-psram.c L110-L126
bool ARDUINO_ISR_ATTR psramFound() {
  return spiramDetected;
}
void ARDUINO_ISR_ATTR *ps_malloc(size_t size) {
  if (!spiramDetected) {
    return NULL;
  }
  return heap_caps_malloc(size, MALLOC_CAP_SPIRAM | MALLOC_CAP_8BIT);
}
```
- https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-psram.c#L110-L133. `ps_calloc` and `ps_realloc` work the same way.
- **`psramInit` caveat** ([L50-L92](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-psram.c#L50-L92)):
  - It runs from an `ESP_SYSTEM_INIT_FN` ([esp32-hal-misc.c L304-L309](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-misc.c#L304-L309)).
  - The prebuilt S3 libs set `CONFIG_SPIRAM_BOOT_INIT 1` and `CONFIG_SPIRAM_IGNORE_NOTFOUND 1` (qio_opi `sdkconfig.h` L888/L890). With those settings the whole detection block is compiled out and `spiramDetected = true` is set unconditionally.
  - So `psramFound()` can return true even when no PSRAM was found.
  - Use `ESP.getPsramSize()` instead; it is `heap_caps_get_total_size(MALLOC_CAP_SPIRAM)`, [Esp.cpp L176-L181](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/Esp.cpp#L176-L181). Or check a returned pointer for NULL.
- **Automatic malloc to PSRAM:** `heap_caps_malloc_extmem_enable(CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL)` makes plain `malloc` of 4096 bytes or more prefer PSRAM ([esp32-hal-psram.c L103-L105](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-psram.c#L103-L105); the threshold is in the qio_opi `sdkconfig.h` L891-L892). The IDF header describes it as "satisfy smaller allocation requests with internal memory and larger requests with external memory" (`heap/include/esp_heap_caps.h` L368-L375).
- **`BOARD_HAS_PSRAM`:**
  - In the core it is only consulted when `ESP32_ARDUINO_LIB_BUILDER` is defined ([esp32-hal-psram.h L24-L32](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-psram.h#L24-L32)), and in `WString.h` and an OpenThread wrapper.
  - Under PlatformIO it does **not** turn PSRAM on. What turns PSRAM on is which precompiled sdkconfig variant gets linked.
  - It is still worth defining, because libraries check it.
- **PlatformIO configuration (pioarduino 55.03.312):**
  - `framework-arduinoespressif32-libs/esp32s3/pioarduino-build.py` L624 and L631 choose the include and lib directory with `board_config.get("build.arduino.memory_type", (board_config.get("build.flash_mode", "dio") + "_qspi"))`.
  - The variants shipped are `qio_qspi`, `qio_opi`, `dio_qspi`, `dio_opi` and `opi_opi`.
  - `esp32-s3-devkitc-1.json` sets `flash_mode: qio` and no memory_type, so **without an override an N16R8 builds against `qio_qspi`** (quad PSRAM config), which is wrong for its octal PSRAM.
  - The fix is `board_build.arduino.memory_type = qio_opi` (what UI-mon uses). That variant's sdkconfig has `CONFIG_SPIRAM_MODE_OCT 1` and `CONFIG_SPIRAM_SPEED 80` (L880-L886).
  - The platform's own `builder/main.py` (`_get_board_memory_type`, L168-L192) looks up `build.memory_type`, then `build.arduino.memory_type`, then `flash_mode_psram_type`.
  - Typical companion settings: `board_build.flash_mode = qio`, `board_upload.flash_size = 16MB`, and a 16 MB partition CSV.
- Docs (not source): the PlatformIO espressif32 platform docs describe `board_build.arduino.memory_type` (https://docs.platformio.org/en/latest/platforms/espressif32.html). This was not fetched in this session; verify the anchor before citing it.

### 11. `xTaskCreatePinnedToCore`, the core `loop()` runs on, and the WiFi core

**Verdict: confirmed.**

```cpp
// cores/esp32/main.cpp L111-L113 (app_main)
  loopTaskWDTEnabled = false;
  initArduino();
  xTaskCreateUniversal(loopTask, "loopTask", getArduinoLoopTaskStackSize(), NULL, 1, &loopTaskHandle, ARDUINO_RUNNING_CORE);
```
- https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/main.cpp#L89-L114
- `setup()` and then `loop()` run inside `loopTask` at **priority 1** with an 8192-byte stack by default (`ARDUINO_LOOP_STACK_SIZE`, L15-L20, overridable with `SET_LOOP_TASK_STACK_SIZE`/`getArduinoLoopTaskStackSize`).
- `xTaskCreateUniversal` calls `xTaskCreatePinnedToCore` when `0 <= core < 2`, and the unpinned `xTaskCreate` otherwise (for example core -1, "no affinity"). [esp32-hal-misc.c L189-L203](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-misc.c#L189-L203)
- Which core:
  - `ARDUINO_RUNNING_CORE` defaults to `CONFIG_ARDUINO_RUNNING_CORE` ([esp32-hal.h L82-L88](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal.h#L82-L88)).
  - Kconfig defaults it to CORE1 on dual-core parts ([Kconfig.projbuild L31-L53](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/Kconfig.projbuild#L31-L53)).
  - The prebuilt sdkconfig has `CONFIG_ARDUINO_RUNNING_CORE 1` (L483).
  - The `esp32-s3-devkitc-1` board JSON also passes `-DARDUINO_RUNNING_CORE=1 -DARDUINO_EVENT_RUNNING_CORE=1`.
  - **So `loop()` runs on core 1.**
- WiFi and networking:
  - The prebuilt sdkconfig sets `CONFIG_ESP_WIFI_TASK_PINNED_TO_CORE_0 1` (L968) and `CONFIG_LWIP_TCPIP_TASK_AFFINITY_CPU0 1` (L1139). So **the WiFi driver task and the lwIP tcpip task run on core 0**.
  - The Arduino `arduino_events` task, which runs the `WiFi.onEvent()` callbacks, is created on `ARDUINO_EVENT_RUNNING_CORE` = **core 1** at priority `ESP_TASKD_EVENT_PRIO - 1` ([libraries/Network/src/NetworkEvents.cpp L78-L86](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/Network/src/NetworkEvents.cpp#L78-L86); Kconfig L61-L83).
  - Event callbacks therefore share core 1 with `loop()`.
- sdkconfig values are from the local `framework-arduinoespressif32-libs/esp32s3/qio_opi/include/sdkconfig.h`. That file is not in the arduino-esp32 repo, so there is no permalink.

---

## Things that may surprise readers
1. **The PlatformIO TFT_eSPI 2.5.43 is not the git tag `V2.5.43`.** The registry package is commit `cbf06d7`; the tag is 4 commits later. Upstream `TFT_eSPI.cpp` line numbers run 2 higher than local after line 3155.
2. **TFT_eSPI's PSRAM code is dead on core 3.x.** It tests `CONFIG_SPIRAM_SUPPORT`, which IDF 5 removed. Sprites and font metrics reach PSRAM only through the 4096-byte malloc threshold, and the `DMA_Enabled` and `PSRAM_ENABLE` controls do nothing.
3. **`psramFound()` is not a hardware probe** with the prebuilt S3 config (`SPIRAM_BOOT_INIT` + `IGNORE_NOTFOUND`).
4. **Arduino_GFX QSPI transfers block.** It uses polling DMA one ≤2 KB chunk at a time, with no CPU/DMA overlap, even though a second DMA buffer is allocated. `writeBytes` hands PSRAM pointers to IDF, which then bounce-copies through a temporary buffer.
5. **`draw16bitBeRGBBitmapR1` limits:** it silently draws nothing when the source height is over 1024, and its clipped fallback appears to use `w` where `h` is meant.
6. **`AXS15231B::begin()` defaults to 32 MHz**, not the bus's 40 MHz.
7. **`TFT_eSprite::drawGlyph` auto-creates a sprite** sized to the glyph if none exists (Sprite.cpp L2454-L2464). With `fg == bg` it reads back each pixel for true alpha blending (L2419, L2554).
