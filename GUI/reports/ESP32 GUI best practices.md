# Draw the Volos look into one sprite, redraw only on change, and keep the network off the render loop

The dashboards Volos Projects (GitHub `VolosR`) builds on ESP32 boards share one rendering recipe:
- **Draw everything into one screen-sized `TFT_eSprite`, then push that buffer in a single transfer.** 10 of the 11 hand-drawn repos sampled here do it.
- **Use a deliberate visual language.** A black background, a generated 13-step grey ramp, one dim "track" colour plus one saturated "value" colour per metric, anti-aliased arcs and rounded chips, and Agency FB smooth fonts in a size ladder ([serverMonitor](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L158-L242), [tDisplayS3WeatherStation](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L99-L104)).

That recipe is worth copying, and this guide does. Two habits that come with it are worth dropping:
- **Redrawing and re-pushing every `loop()`** (8 of 11 repos).
- **Reloading smooth fonts every frame** (6 of 6 smooth-font repos, sometimes inside `for` loops).

Measured on an ESP32-S3 driving a 480x320 QSPI panel, those two habits cost:
- About **665 µs per `loadFont()`**.
- About **107 ms of CPU per frame**, of which render was 63 ms and push 44 ms.

Caching the fonts and redrawing only when something visible changes cut core-1 load from roughly 100% to roughly 30%, with no visible difference. Add the third rule Volos's networked sketches skip: fetch data on its own FreeRTOS task, never inside the render loop. With all three you get a Volos-looking display that is always on and always responsive.

## How to read this guide: three tiers of evidence

Every non-obvious claim carries one of three tags.

**(v) Volos does** marks a pattern read in Volos Projects source code.
- Source: 15 `VolosR` repositories, each pinned to a commit SHA in the links. 11 draw by hand with TFT_eSPI / Arduino_GFX / M5GFX; 4 use LVGL.
- Counts such as "7/11" are out of the hand-drawn repos unless stated otherwise.
- These repos are mostly one-sketch YouTube demos. They show Volos's *style*, not production practice. Several driver files in them are vendor code from LilyGo or Waveshare, and are marked as such.

**(s) Source does** marks behaviour verified by reading library or core source at the exact versions below.
- **TFT_eSPI 2.5.43**, tag `V2.5.43` = [`6ae4c97`](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.h).
- **GFX Library for Arduino (Arduino_GFX) 1.6.8**, tag `v1.6.8` = [`2685a77`](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_GFX.h).
- **arduino-esp32 3.3.12**, commit [`94afccf`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp_arduino_version.h) (ESP-IDF 5.5), the same pin as the WiFi and Bluetooth guides.

**(m) Measured** marks a number or behaviour measured on real hardware in UI-mon.
- UI-mon is a router WAN monitor running on a Guition **JC3248W535**: ESP32-S3 N16R8, AXS15231B 320x480 QSPI panel, 8 MB octal PSRAM, built with pioarduino 55.03.312-1.
- The method and raw numbers are in `research_notes/ESP32 GUI best practices/uimon_field_notes.md`.

**(d) Vendor documentation** marks a board maker's README, FAQ or example, read on the date given. It is the maker's claim, not something verified against the core here. Used in Practice 15 and the rows it adds to the tables; the LilyGO repositories are pinned to commits in the Sources.

One caveat on versions: **the PlatformIO registry's TFT_eSPI 2.5.43 is not the git tag `V2.5.43`.**
- The registry package is commit `cbf06d7` (2023-12-22). The tag was placed four commits later (2024-03-04).
- The rendering code is identical. In `TFT_eSPI.cpp` past line 3155, the tag's line numbers are the registry copy's plus 2.
- This guide links to the tag.

## Practice 1: draw into one full-screen sprite, and check where it landed

**What.** Create one `TFT_eSprite` the size of the screen, draw the whole frame into it, and push its buffer to the panel in one call. Above about 240x240 at 16-bit (115 KB), put that buffer in PSRAM and confirm it actually landed there. A buffer that size can still fit in internal RAM, but only if the largest free internal block allows it and what is left covers WiFi, TLS and task stacks.

**Why (v).** This is the backbone of the Volos style. The full-screen sprite with a single push appears in 10 of 11 hand-drawn repos, and 9 of those 10 clear it with `fillSprite` and redraw everything each frame ([serverMonitor L179](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L179-L179), [desktopGauges L97](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L97-L97)). Drawing off-screen and pushing once means the viewer never sees intermediate draw steps (no clear-then-redraw flicker), and lets you overdraw freely (track arc first, value arc on top). It does not prevent *tearing*: without tearing-effect (TE) sync, a push that spans several panel refreshes (about 44 ms here, see Practice 2) can still show a half-old, half-new frame during big changes such as a page switch. Nothing in the sample uses real double buffering, DMA pushes or `pushImageDMA` (0/11).

**Why (s): the buffer's size and placement.**
- A 16-bit sprite needs `(w*h + 1) * 2` bytes; the extra pixel is a scratch pixel for off-screen window writes ([Sprite.cpp#L153-L219](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L153-L219)).
  - 466x466 (serverMonitor): 434 KB. 600x450 (T4AMOLEDui): 540 KB. 480x320 (UI-mon): 307 KB.
  - The ESP32-S3 has about 512 KB of internal SRAM in total, so all of these need PSRAM.
- **None of the Volos sketches requests PSRAM or checks the `createSprite` return value (0/10)** ([serverMonitor L158](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L158-L158)).
- **On core 3.x, TFT_eSPI's own PSRAM path is dead code.**
  - `callocSprite` only calls `ps_calloc` under `#if defined (ESP32) && defined (CONFIG_SPIRAM_SUPPORT)` ([Sprite.cpp#L164-L176](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L164-L176)).
  - IDF 5 renamed that option: the prebuilt S3 sdkconfig defines `CONFIG_SPIRAM`, not `CONFIG_SPIRAM_SUPPORT`.
  - So TFT_eSPI always uses plain `calloc()`, and `setAttribute(PSRAM_ENABLE, …)` does nothing ([TFT_eSPI.cpp#L4863-L4869](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4863-L4869)).
- **Large sprites still end up in PSRAM, by a different route.** The core enables `heap_caps_malloc_extmem_enable(CONFIG_SPIRAM_MALLOC_ALWAYSINTERNAL)` with a 4096-byte threshold ([esp32-hal-psram.c#L103-L105](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-psram.c#L103-L105)). Any `malloc`/`calloc` larger than 4096 bytes tries external RAM first; 4096 bytes or less tries internal RAM first. Either way it falls back to the other region if the preferred one has no room ([heap_caps.c#L107-L125](https://github.com/espressif/esp-idf/blob/v5.5/components/heap/heap_caps.c#L107-L125)).
  - **Consequence 1:** a 300 KB sprite lands in PSRAM by default.
  - **Consequence 2:** if PSRAM is full or missing, the allocation falls back to internal RAM. For a full-screen sprite that simply fails, because the S3 has no 300 KB contiguous internal block. A medium sprite (roughly 4–150 KB), though, can land in internal RAM without any error and quietly eat the heap that WiFi/TLS need.
  - **Consequence 3:** a sprite of 4096 bytes or less prefers internal RAM.
- **`psramFound()` is not a hardware check on the prebuilt S3 libraries.** With `CONFIG_SPIRAM_BOOT_INIT` set, the core's detection block is compiled out and `spiramDetected = true` is set unconditionally ([esp32-hal-psram.c#L50-L92](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal-psram.c#L50-L92)). Use `ESP.getPsramSize()` ([Esp.cpp#L176-L181](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/Esp.cpp#L176-L181)), or check the pointer you got back.
- **PlatformIO must be told the PSRAM is octal.** `esp32-s3-devkitc-1` declares `flash_mode: qio` and no memory type. pioarduino's build script falls back to `flash_mode + "_qspi"`, so an N16R8 (octal PSRAM) is built against the `qio_qspi` libraries unless you set `board_build.arduino.memory_type = qio_opi`. That variant's sdkconfig has `CONFIG_SPIRAM_MODE_OCT 1`. This was read in the local `framework-arduinoespressif32-libs/esp32s3/pioarduino-build.py` L624/L631, which is not in a public repo.

**How (s + m).**

```cpp
static TFT_eSPI tft;              // never init()ed when another library drives the panel
static TFT_eSprite spr(&tft);

bool ui_begin() {
  spr.setColorDepth(16);
  if (!spr.createSprite(480, 320)) return false;          // nullptr on failure: check it
  if (!esp_ptr_external_ram(spr.getPointer()))            // #include <esp_memory_utils.h>
    Serial.println("sprite is in internal RAM");          // matters for medium-sized sprites
  return true;
}
```

UI-mon logs `ESP.getFreePsram()/1024` at boot ("PSRAM 8189 KB free") (m). In the offline demo build it reads 7884 after setup: the 307,200-byte sprite (300 KiB) plus a few KiB. In the live build it reads 7836, because UI-mon also `ps_calloc`s a site scratch buffer and the network stack makes other allocations over 4 KB. Font metric tables are *not* in PSRAM: UI-mon's fonts have 98 glyphs, so each of the 7 allocations is at most a few hundred bytes, below the 4 KB threshold. The largest table is 4 bytes per glyph, so a font with more than 1,024 glyphs (CJK, for example) prefers PSRAM for it.

**Retained sprite, the exception (v).** T4AMOLEDui draws the static cards and labels once in `initDraw()` ([L88-L178](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L88-L178)). It then repaints only the dynamic regions, by re-filling their rounded rects ([L184-L191](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L184-L191)), but still pushes the whole sprite. This saves render time, not push time. It's worth using when the static chrome is expensive (many anti-aliased shapes) and the dynamic regions are small and don't overlap it.

## Practice 2: know your panel's write path, and push the sprite's raw buffer through it

**What.** Decide which library owns the panel. On small SPI LCDs, TFT_eSPI can drive the panel itself: `spr.pushSprite(0,0)`. On QSPI AMOLEDs and the AXS15231B, use TFT_eSPI only as an off-screen renderer and hand `spr.getPointer()` to the panel driver's **big-endian** bitmap call.

**Why (v).** 5 of 11 Volos repos use exactly this split:
- `gfx->draw16bitBeRGBBitmap(0,0,(uint16_t*)sprite.getPointer(),466,466)` in serverMonitor ([L242](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L242-L242)).
- Vendor `lcd_PushColors` in CircularDialAMOLED ([L152](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L152-L152)).
- `amoled.pushColors` in T4AMOLEDui ([L269](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L269-L269)).
- Vendor `lcd_PushColors` in TDisplayAmoled ([L151](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L151-L151)).
- `M5Dial.Display.pushImage` in M5Dial ([L210](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L210-L210)), an SPI round LCD driven by M5GFX.

**Why (s): byte order.**
- A 16-bit `TFT_eSprite` stores every pixel byte-swapped: `color = (color >> 8) | (color << 8)` ([Sprite.cpp#L1640-L1644](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L1640-L1644)). The raw buffer is therefore a big-endian RGB565 stream that can go straight to Arduino_GFX's `draw16bitBeRGBBitmap()` ([Arduino_TFT.cpp#L667-L721](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_TFT.cpp#L667-L721)).
- **Do not use `draw16bitRGBBitmap()` for a sprite buffer.** It byte-swaps again and the colours come out wrong.
- **The reverse applies when drawing icons into the sprite.** `spr.pushImage()` copies `uint16_t` arrays as-is unless you call `spr.setSwapBytes(true)` ([Sprite.cpp#L1031-L1068](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L1031-L1068)). Ordinary little-endian RGB565 icon arrays therefore need `setSwapBytes(true)` on the sprite; 6 of 10 Volos sprite repos set it ([TDisplayDashboard L109](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L109-L109)).
- Running TFT_eSPI without a panel is safe:
  - `-DUSER_SETUP_LOADED=1` replaces `User_Setup.h` entirely ([User_Setup_Select.h#L18-L160](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/User_Setup_Select.h#L18-L160)).
  - The constructor does no I/O; SPI is set up only inside `init()` ([TFT_eSPI.cpp#L611-L657](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L611-L657)).
  - The only side effect is a global `SPIClass` object whose constructor claims no bus ([TFT_eSPI_ESP32_S3.c#L12-L30](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Processors/TFT_eSPI_ESP32_S3.c#L12-L30)).
  - Define some `*_DRIVER` anyway. The `TFT_*` colour constants come from `TFT_eSPI.h` itself, but `TFT_eSPI.cpp` references the driver's command defines (`TFT_CASET`, `TFT_RAMWR`, …).
  - **Never call `spr.pushSprite()` in this setup.** It would drive a bus that was never initialised.

**Why (s): the AXS15231B (JC3248W535 and similar boards).**
- **Pass the 320x480 init table explicitly.**
  - The driver's constructor defaults to the 180x640 init table and 360x640 dimensions. A 320x480 board must pass `axs15231b_320480_type1_init_operations` and its size ([Arduino_AXS15231B.h#L296-L539](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/display/Arduino_AXS15231B.h#L296-L539)).
  - That table sends neither COLMOD nor MADCTL. MADCTL is sent right after it, because `Arduino_TFT::begin()` calls `setRotation(_rotation)` ([Arduino_TFT.cpp#L21-L45](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_TFT.cpp#L21-L45)).
  - `begin()` defaults the clock to **32 MHz**, commented "AXS15231B Maximum supported speed" ([Arduino_AXS15231B.cpp#L17-L24](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/display/Arduino_AXS15231B.cpp#L17-L24)).
- **Partial windows: the code supports them, but don't trust them on this panel.** `writeAddrWindow` sends CASET/RASET and caches them ([L26-L45](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/display/Arduino_AXS15231B.cpp#L26-L45)). The source says nothing about their reliability, and community reports of offsets and tearing on QSPI AXS15231B boards are why UI-mon pushes full frames only. Test before you rely on partial updates.
- **Rotation is done while streaming.** `setRotation` uses the MADCTL MX/MY/MV bits ([L53-L74](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/display/Arduino_AXS15231B.cpp#L53-L74)); whether MV works over QSPI is community lore. For a landscape layout on this portrait panel, `draw16bitBeRGBBitmapR1()` rotates while streaming ([Arduino_ESP32QSPI.cpp#L469-L514](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/databus/Arduino_ESP32QSPI.cpp#L469-L514)): each source column is gathered bottom-to-top into a DMA buffer and sent as one panel row. Its limits:
  - **The source height must be ≤ 1024 pixels** (`ESP32QSPI_MAX_PIXELS_AT_ONCE`); otherwise it logs an error and draws nothing.
  - **Don't clip.** The clipped fallback plots at `x + w - j - 1`, which looks wrong whenever `w != h` ([Arduino_GFX.cpp#L1622-L1638](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/Arduino_GFX.cpp#L1622-L1638)). This was not tested on hardware.
- **Transfers block.** The QSPI bus sends chunks of at most 1024 pixels, each with `spi_device_polling_start` then `polling_end`, so the CPU waits on every chunk ([Arduino_ESP32QSPI.cpp#L11-L114](https://github.com/moononournation/Arduino_GFX/blob/2685a776495be1f9eaf8c572cf876469bcc56585/src/databus/Arduino_ESP32QSPI.cpp#L11-L114)). A second DMA buffer is allocated but never used to overlap transfers.
- **PSRAM sources get copied on the plain path.** `writeBytes` (behind `draw16bitBeRGBBitmap`) hands the caller's pointer straight to IDF. When that pointer is in PSRAM, IDF copies each chunk through a temporary DMA-capable buffer. The `…R1` path doesn't do this, because it gathers every column into the bus's own internal DMA buffer anyway.

**Why (m): the cost.**
- Pushing the 480x320 frame with `draw16bitBeRGBBitmapR1` costs **about 44 ms** on the JC3248W535 (43.9–45.1 ms across every build measured), which caps the full-frame rate at about 22 fps.
- That works out to about 7 MB/s, against roughly 16 MB/s of raw link rate at 32 MHz × 4 lines. The polling chunks and the strided column gather from PSRAM probably explain the gap, but that is an inference, not a measurement.
- So treat the push as a fixed cost per frame, and spend effort on *not pushing* (Practice 3).

**How (s + m).**

```cpp
#include <Arduino_GFX_Library.h>
Arduino_DataBus *bus = new Arduino_ESP32QSPI(45 /*CS*/, 47 /*SCK*/, 21, 48, 40, 39 /*D0-D3*/);
Arduino_AXS15231B *panel = new Arduino_AXS15231B(bus, GFX_NOT_DEFINED, 0, false, 320, 480, 0, 0, 0, 0,
    axs15231b_320480_type1_init_operations, sizeof(axs15231b_320480_type1_init_operations));

void push_frame() {                                       // 480x320 landscape sprite -> 320x480 portrait panel
  panel->draw16bitBeRGBBitmapR1(0, 0, (uint16_t *)spr.getPointer(), 480, 320);
}
```

**Flip 180° by reversing the buffer (s + m).** `TFT_eSprite::setRotation()` returns immediately unless the sprite is 1-bit: `if (_bpp != 1) return;` ([Sprite.cpp#L1597-L1613](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.cpp#L1597-L1613)). If the board is mounted upside down and the sprite is redrawn from scratch every frame, `std::reverse(buf, buf + w*h)` before the push gives a 180° rotation. It costs one read-plus-write pass over the PSRAM buffer: not measured, but probably 10–15 ms, given that a write-only `fillSprite` takes 8.4 ms. The cheaper alternative is to reverse the gather order inside the push loop, which needs a custom variant of `…R1`; Arduino_GFX 1.6.8 doesn't ship one. UI-mon learned all this when its `FLIP_DISPLAY` setting first did nothing.

## Practice 3: redraw on change, not on every loop

**What.** Build a small key from everything that is visible: data values, status, selected page, the clock at its displayed resolution, and animation phases. Render and push only when the key changes. Keep reading input at a fixed rate whether or not you draw.

**Why (v).** 8 of 11 Volos repos call `draw()` on every `loop()` with no limiter ([Weather L302-L305](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L302-L305), [Dashboard L346](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L346-L346), [MeterClock L197-L198](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L197-L198)). Two redraw only on new data, and the eleventh (spectrum24) draws whenever its blocking audio read returns, about every 8 ms ([L413-L452](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L413-L452)):
- serverMonitor redraws once per 3 s HTTP poll: `const long interval = 3000; // 3 sec , how fast its updates` ([L31](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L31-L31)).
- CircularDialAMOLED redraws with `if(angle!=prev) draw()` ([L191-L194](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/EncoderAmoled.ino#L191-L194)).

At least 6 of 11 also advance animations by a fixed step per frame (`ani--`, `seg++`, "2 px per frame"), so their speed changes with load ([spectrum24 L217](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L217-L217), [T4 L297-L298](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L297-L298)). The LVGL meterClock is the counter-example. It runs three independent `millis()` schedulers and updates labels only when the second changes ([Clock.ino L212-L220](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L212-L220)).

**Why (m).**
- On the JC3248W535, render (52–63 ms) plus push (44 ms) is longer than a 100 ms frame, so the "always redraw" version pinned core 1 at about 100%: around 90 of 91 loop passes per 10 s rendered and pushed.
- With a frame key, the same screen drew **20–39 of about 95 passes**, and core 1 was busy about 30% of the time.
- Nothing visible changed. Touch was still polled every 100 ms.
- The live data only changes about once a second, so most of those frames were identical.

**How (m).** An FNV-1a hash of the visible state, at the resolution it is displayed:

```cpp
struct FrameKey {
  uint32_t h = 2166136261u;
  void add(const void *p, size_t n) { for (auto *b = (const uint8_t *)p; n--; b++) h = (h ^ *b) * 16777619u; }
  template <typename T> void add(const T &v) { add(&v, sizeof v); }
};

uint32_t frame_key(uint32_t now) {
  FrameKey k;                        // add() hashes raw bytes: pass scalars, never padded structs or pointers
  k.add(model.count);                // lengths before variable-length data
  k.add(model.index);
  k.add(model.status, model.count * sizeof(model.status[0]));
  k.add(model.message, strlen(model.message));
  k.add(wifi_bars(model.rssi));      // the drawn quantity (0-4 bars), not raw dBm
  k.add(view.lastOkMs);              // every new sample
  k.add(now / 1000);                 // clock and scrolling graph: 1 s resolution
  if (rotating) k.add((now - rotatedAt) / 500);       // progress bar: 2 steps/s
  if (blinking) k.add(now / 500);                     // blink phase
  return k.h;
}

void loop() {
  uint32_t now = millis();           // ONE timestamp per pass (Practice 8)
  snapshot_shared_state();           // under the mutex (Practice 7)
  handle_touch(now);                 // always, even when nothing redraws
  static uint32_t last;
  uint32_t key = frame_key(now);
  if (key != last) { render(model); push_frame(); last = key; }
  delay_until_next_tick(now, 100);
}
```

**Rules for the key.**
- **Hash the quantity at the resolution you display it.** Hashing raw `millis()` redraws every pass. UI-mon first hashed `rssi/10`, which is up to 5 dB out of step with bars that change at −55/−65/−75 dBm; hash the bar count instead. (In UI-mon the slip was harmless, because `now/1000` forces a redraw every second for the clock and the scrolling graph. A screen without a seconds display could drop that term.)
- **Include "time since" values only while they are shown**, such as the rotation progress bar or a blink.
- **Drive animation by elapsed time:** `phase = (now - t0) / period`, never by frame count. A sketch that redraws on change has no fixed frame rate to count on.

**Partial redraws as the next step (v).** spectrum24 shows the other direction:
- Three small `GFXcanvas16` region buffers (graph, header, VU), each pushed to its own rectangle ([L319-L321](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L319-L321), [L255-L259](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L255-L259)).
- Static chrome drawn once, straight to the panel, in `setup()` ([L329-L381](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L329-L381)).
- The header redrawn only when the gain changes ([L388-L410](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L388-L410)).

This cuts push time as well as render time. Use it only on panels whose partial windows you have verified (see Practice 2 for the AXS15231B).

## Practice 4: load each smooth font once, never per frame

**What.** Smooth (anti-aliased `.vlw`) fonts give the Volos look; compile them in as PROGMEM arrays. Parse each one **once**. Then either keep a font loaded per sprite, or cache the parsed tables and swap them in. Never `loadFont`/`unloadFont` inside `draw()`.

**Why (v).**
- **The fonts.** Smooth fonts are used in 6/11 repos, all compiled in as `.h` arrays; none loads from SPIFFS or LittleFS. **Agency FB** is the house face in 4/11 (identified by decoding the VLW headers). Sizes form a ladder: a huge numeric value (108 px on a 466 px screen), two or three mid sizes, and a label size of about 22 px ([serverMonitor L6-L9](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L6-L9), [T4 L6-L10](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L6-L10)).
- **The cost.** All 6 reload fonts every frame, from 3 to 11 times per frame, and 3 of them reload inside a `for` loop:

```cpp
// tDisplayS3WeatherStation L244-251: font18 loaded and unloaded 3 times per frame
  for (int i = 0; i < 3; i++) {
    ...
    sprite.loadFont(font18);
    sprite.drawString(String((int)wData[i])+PPlblU[i], 144 + (i * 60) + 27, 124);
    sprite.unloadFont();
```
[L244-L251](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L244-L251)

**Why (s).**
- **Each load allocates and parses.** `loadFont(array)` → `loadMetrics()` makes **seven `malloc`s** sized by glyph count (12 bytes of RAM per glyph) and parses 28 bytes per glyph, with a `yield()` after each ([Smooth_font.cpp#L153-L248](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.cpp#L153-L248)). `unloadFont()` frees all seven again ([L255-L306](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.cpp#L255-L306)).
- **Glyph lookup is a linear search** over every glyph, for every character drawn ([L341-L352](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.cpp#L341-L352)).
- **Font state belongs to each sprite.** `Smooth_font.h` is included inside `class TFT_eSPI` ([TFT_eSPI.h#L977-L982](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.h#L977-L982)), so each sprite has its own `gFont` and tables. A font loaded into `tft` is not available to the sprite.
- **Fonts read from a filesystem are slower again.** Each glyph drawn does a `seek()` and `malloc(gWidth)`.
- **The members are public.** All the font members (`gFont`, `gUnicode`, `gHeight`, `gWidth`, `gxAdvance`, `gdY`, `gdX`, `gBitmap`, `fontLoaded`, `fs_font`) are public ([Smooth_font.h#L4-L61](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Smooth_font.h#L4-L61)); only the parser and `fontPtr` are private.

**Why (m).**
- `loadFont()` of a PROGMEM Saira Condensed font (14–40 px) costs **about 665 µs** on the ESP32-S3.
- UI-mon's first layout switched fonts about 17 times per frame, about 11 ms, before drawing a single glyph.
- Caching the fonts cut the full render from 63 ms to **52.5 ms** (−17%) with identical output.
- Drawing text into a PSRAM sprite costs about **47 µs per character**.

**How, three options, best first.**
1. **Cache the parsed tables** (s + m). Load each font once at boot, copy out the public members, then null them so the next `loadFont` cannot free them. To switch, write them back. This depends on TFT_eSPI internals that happen to be public in 2.5.43, so pin the library version.
2. **One sprite per font** (s), when the text can be drawn into small sub-sprites that you composite with `pushToSprite`. Each sprite keeps its font loaded, which is the supported way to avoid reloading.
3. **Group by font, as a fallback** (v). Load each font once per frame, draw all of its strings, and never load inside a loop. Volos's sketches group draws by font, but still reload every frame, and three of them reload inside loops. This option needs no library internals, and combined with Practice 3 the per-frame cost rarely matters.

```cpp
struct CachedFont { TFT_eSPI::fontMetrics m; uint16_t *u; uint8_t *h, *w, *xa; int16_t *dy; int8_t *dx; uint32_t *bm; };
static CachedFont fonts[4];

void cache_font(int id, const uint8_t *vlw) {
  spr.loadFont(vlw);
  fonts[id] = {spr.gFont, spr.gUnicode, spr.gHeight, spr.gWidth, spr.gxAdvance, spr.gdY, spr.gdX, spr.gBitmap};
  spr.gUnicode = nullptr; spr.gHeight = spr.gWidth = spr.gxAdvance = nullptr;   // detach so the next
  spr.gdY = nullptr; spr.gdX = nullptr; spr.gBitmap = nullptr; spr.fontLoaded = false;  // load can't free it
}

void use_font(int id) {
  const CachedFont &f = fonts[id];
  spr.gFont = f.m; spr.gUnicode = f.u; spr.gHeight = f.h; spr.gWidth = f.w; spr.gxAdvance = f.xa;
  spr.gdY = f.dy; spr.gdX = f.dx; spr.gBitmap = f.bm;
  spr.fs_font = false; spr.fontLoaded = true;          // glyphs come from the PROGMEM array
}
```

Cache **every** font at boot, before the first `use_font()`: `loadFont()` unloads whatever is active, which would free a cached font's arrays. To load another font later, set `spr.fontLoaded = false` and null the pointers first. The arrays then live for the life of the program, at about 12 bytes per glyph per font, in internal RAM. Before destroying the sprite, null the members again, because the sprite's destructor calls `unloadFont()`.

**Font licensing.** Agency FB is a commercial Microsoft/Monotype font, and a converted `.vlw` array is still a copy of it. Don't redistribute it. Condensed OFL fonts come close: UI-mon uses **Saira Condensed**; Oswald and Barlow Condensed are other options. Convert TTFs with a small freetype script (UI-mon's `tools/make_vlw.py`) or TFT_eSPI's Processing sketch, and keep the font's licence (`OFL.txt`) next to the generated headers.

## Practice 5: build the Volos visual language from a generated grey ramp and a few accents

**What.** Use a black background. Generate a grey ramp once at boot and give its steps fixed roles. Pick one saturated value colour plus a dim track colour per metric, and use accents sparingly. Draw track-plus-value arcs, rounded chips and 2–3 px dividers, all anti-aliased against a known background colour.

**Why (v): the ramp.**
- **A generated grey ramp in 7/11 repos.** serverMonitor, desktopGauges and the Weather station generate 13 steps from 220 or 210 in steps of −20. T4AMOLEDui uses 24 steps of −10, from 240.

```cpp
// serverMonitor L166-171
int co = 220;
for (int i = 0; i < 13; i++) { grays[i] = tft.color565(co, co, co); co = co - 20; }
```
[L166-L171](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L166-L171), comment "generate 13 levels of gray" in [Weather L99](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L99-L99).

  `color565()` takes `uint8_t` arguments, so this loop's last step (`co = -20`) wraps round to 236, a light grey. Starting at 210 wraps both of the last two steps. Clamp at 0, as UI-mon does: `max(c, 0)`, with `grays[12] = color565(14,14,14)` as a near-black surface.

- **Role convention:**
  - Low indices are text: `grays[1]` is the hero number; `grays[4]`–`grays[8]` are secondary text.
  - High indices are surfaces: `grays[9]`/`grays[10]` are chip and card fills ([serverMonitor L192](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L192-L192), [Weather L245](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L245-L245)).
- **Pure black background in 7/11.** The Weather README calls it a "Black&White user interface" ([README L2](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/README.md#L2-L2)).

**Why (v): accents.** One dim track plus one saturated value colour per metric, for example serverMonitor's:
- Track `0x0188`.
- Values `0x130F` (RAM), `0x9091` (TEMP) and `0x0D11` (LOAD).
- One orange divider/chip `0xA061`.

The arcs are drawn track first, then value ([L184-L190](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L184-L190)). The Reference tables section lists exact values from 7 repos.

**Why (v): elements.**
- **Track-plus-value arcs:** 4/11.
- **`fillSmoothRoundRect` chips and cards:** 6/11. The "two-tone chip" is an outer `grays[9]` rect with the accent inside it ([serverMonitor L192-L204](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L192-L204)).
- **2–3 px `fillRect` dividers:** 4/11.
- **Precomputed sin/cos tables for ticks and needles:** 5/11, all with `double rad=0.01745;` ([Dashboard L38-L53](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L38-L53)).
- **`drawWedgeLine` tapered needles:** 4/11 ([M5Dial L208](https://github.com/VolosR/M5Dial/blob/9b3acad43671d53fb5bf383b2653e6f8e21fadb3/M5Dial/watchESPI/watchESPI.ino#L208-L208)).
- **Text datum 4 (middle-centre) for numerals:** 9/11.
- **Every anti-aliased call passes the background it sits on**, both for `setTextColor(fg, bg)` and for the shapes ([T4 L112-L115](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L112-L115)).

**Why (s): drawing gotchas.**
- **Angles start at 6 o'clock and run clockwise.** A Volos-style gauge that opens at the bottom runs from 30° (or 45°) to 330° (or 315°).
- **`drawArc(..., smooth=true)` anti-aliases the arc edges but not its ends;** `drawSmoothArc` adds anti-aliased (or rounded) end caps ([TFT_eSPI.cpp#L3972-L4025](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L3972-L4025)).
- **`drawArc` requires a background colour; it has no read-back default** ([L4066-L4230](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4066-L4230)).

**How (m), UI-mon's version.**
- Ramp: `grays[i] = color565(c,c,c)`, with c from 220 down in steps of 20, and `grays[12] = color565(14,14,14)` as a near-black surface.
- Download: teal `(0,196,170)`, with a dim `(0,54,50)` fill under its graph line.
- Upload: amber `(246,160,36)`.
- Down state: red `(226,52,52)`.
- Gauge track: navy `(14,28,44)`.
- Elements:
  - A status chip that is a `fillSmoothRoundRect` and blinks between red and dark red while DOWN.
  - Two arc gauges running 45°→315°.
  - A 3 px accent underline under the title.
  - A 3 px progress bar in the footer.

The ramp gives the screen depth with almost no colour; the accents carry the meaning. Use a different hue for each state, and keep the hues few.

## Practice 6: choose anti-aliased primitives by what they cost

**What.** Put the expensive anti-aliased primitives on short shapes and the cheap ones on large areas. Pass an explicit background colour to every anti-aliased call. Profile per section.

**Why (s).**
- **`drawArc`** uses integer maths. It draws interior pixels as `drawFastHLine` runs and blends only the edge pixels, with a fixed-point `sqrt_fraction`. Its only floating-point work is the four `sinf`/`cosf` calls for the end slopes ([TFT_eSPI.cpp#L4066-L4230](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4066-L4230)). Cheap.
- **`fillSmoothRoundRect`** is a `fillRect` body plus a corner scan ([L4402-L4450](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4402-L4450)). Cheap. With the default background `0x00FFFFFF` it reads back each corner edge pixel; that is cheap in a sprite but slow on a panel.
- **`drawWideLine`, `drawSpot` and `drawWedgeLine`** call `wedgeLineDistance()` (**a float `sqrtf` and a divide**) for every pixel in the bounding box. With the default background they also read back every edge pixel ([L4476-L4592](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/TFT_eSPI.cpp#L4476-L4592)). The source calls `drawSpot` "maths intensive, so for small filled circles". Expensive per pixel. Fine for needles and short segments; costly as a 300-segment polyline.

**Why (m).**
- In UI-mon's per-section profile, the 5-minute graph cost **26.4 ms of a 63 ms frame**. That section draws one 2 px `drawWideLine` per screen column per series, plus vertical fill lines.
- The other sections cost: background fill 8.4 ms (a 307 KB `fillSprite` in PSRAM), header 13.5 ms (text-heavy, before the font cache), status 7.8 ms, gauges 6.3 ms, footer 0.85 ms.
- The live single-site build rendered in 15–23 ms. But that was minutes after boot, with a nearly empty 5-minute history and a simpler header, so it isn't directly comparable with the 3-site demo profile. Treat it as "rendering cost scales with what is on screen", not as a measured split.

**How.**
- Draw long data lines with `drawFastVLine`/`drawLine` and keep `drawWideLine` for short accents, or step the polyline every 2–3 px instead of every pixel.
- Precompute trig tables for ticks and needles (5/11 Volos repos do).
- Fill areas with `fillRect`/`drawFastVLine`.
- Always pass the solid colour underneath as `bg_color`.
- Time each section once with `micros()` and keep the numbers in your notes. They are the only reliable guide to what to optimise.

## Practice 7: keep network and sensor I/O off the render loop

**What.** Run every blocking fetch (HTTP/HTTPS, MQTT, slow I2C sensors) on its own FreeRTOS task, pinned to core 0. Share results through one mutex-protected struct. In the render loop, take the lock, copy what the frame needs into a render-side snapshot, release it, and draw from the copy.

**Why (v).**
- **None of the hand-drawn Volos repos uses tasks, core pinning or mutexes** (0/11).
- **Both hand-drawn sketches that fetch over HTTP block the UI on the network** (2/2):
  - serverMonitor does two sequential `HTTPClient` GETs, string parsing and then `draw()`, all in `loop()` ([L257-L317](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L257-L317)). It reconnects WiFi with a blocking `delay(2000)` ([L249-L254](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L249-L254)).
  - The Weather station fetches HTTPS + JSON right before `draw()` ([L275-L278](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L275-L278)), so its scrolling ticker must freeze during the fetch. That freeze is an inference from the code, not observed.
- **Volos's LVGL work did need a mutex.** meterClock's whole README reads "Update 24.9.2026 13:34 .. fixed bug that couses crash, added lvgl mutex" ([README L1](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/README.md#L1-L1)). The fix wraps every LVGL call from `loop()` in `bsp_lvgl_lock(10)` and skips the frame if the lock is busy ([Clock.ino L151-L156](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L151-L156)). Knob18Meters guards its shared values with a `SemaphoreHandle_t` between the encoder task and the LVGL task ([L304-L344](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L304-L344)).

**Why (s): where things run.**
- **`setup()`/`loop()`:** the `loopTask` at priority 1 with an 8 KB stack ([main.cpp#L89-L114](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/main.cpp#L89-L114)), on `ARDUINO_RUNNING_CORE` = **core 1** ([esp32-hal.h#L82-L88](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal.h#L82-L88)).
- **WiFi driver and lwIP tcpip tasks:** pinned to **core 0** in the prebuilt S3 sdkconfig (`CONFIG_ESP_WIFI_TASK_PINNED_TO_CORE_0`, `CONFIG_LWIP_TCPIP_TASK_AFFINITY_CPU0`).
- **The `arduino_events` task, which runs `WiFi.onEvent()` callbacks:** core 1, next to `loop()` ([NetworkEvents.cpp#L78-L86](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/Network/src/NetworkEvents.cpp#L78-L86)).
- So a fetch task pinned to core 0 sits with the network stack, and leaves core 1 for rendering and event flags.

**Why (m).** UI-mon's split:
- **Fetch task:** a 16 KB-stack HTTPS poll task pinned to core 0. The stack is sized for TLS + ArduinoJson, and the task logs its high-water mark every 60 s.
- **Render loop:** on core 1, at about 10 fps.
- **Sharing:** one `AppState` with a FreeRTOS mutex. The renderer `memcpy`s the one site it shows into `s_view` while holding the lock, then draws without it.
- **Result:** HTTPS requests took about 30 ms on a kept-alive socket, with spikes up to 1.1 s. Those spikes never showed on screen, because they happen on the other core. Touch stayed responsive throughout.

**How.**

```cpp
struct Shared { SiteState sites[MAX_SITES]; uint8_t count; char message[64]; } g;   // writer: fetch task
static SemaphoreHandle_t mtx;            // xSemaphoreCreateMutex() in setup()

void fetch_task(void *) {                 // core 0
  for (;;) {
    if (!wifi_tools.is_connected) { vTaskDelay(pdMS_TO_TICKS(500)); continue; }   // std::atomic<bool>, set by the event handler (WiFi guide, Practice 8)
    Result r = fetch_over_https();        // blocking is fine here
    xSemaphoreTake(mtx, portMAX_DELAY); apply(r, g); xSemaphoreGive(mtx);
    vTaskDelay(pdMS_TO_TICKS(1000));
  }
}
// setup(): xTaskCreatePinnedToCore(fetch_task, "fetch", 16384, nullptr, 1, nullptr, 0);

void loop() {                             // core 1
  xSemaphoreTake(mtx, portMAX_DELAY);
  if (index >= g.count) index = 0;                 // the list can shrink between frames
  memcpy(&view, &g.sites[index], sizeof view);    // copy, then draw without the lock
  xSemaphoreGive(mtx);
  ...
}
```

**Rules.**
- **Never hold the lock while rendering or pushing.** That would block the fetch task for up to about 100 ms.
- **Never call display functions from the fetch task.**
- **Size the fetch task's stack generously and measure it** with `uxTaskGetStackHighWaterMark`. 16 KB was right for TLS + JSON.
- **For LVGL**, the same rule takes the form of the LVGL lock around every `lv_*` call made outside the LVGL task.

## Practice 8: store history in a timestamped ring buffer and compare time signed

**What.**
- Keep graph history in a fixed ring buffer of `{ms, value…}` samples.
- Draw the graph against a time axis, not against sample index.
- Take one `now` per loop pass.
- Compare elapsed times across tasks as signed values.

**Why (v).** Every history graph in the sample shifts the whole array on each new sample (ring buffers 0/15; [Weather L286-L287](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L286-L287)). That works for 24 hourly points. It is wasteful at 300 samples per series, and it makes the x-axis depend on how evenly samples arrive.

**Why (m).**
- **Arrival is uneven.** UI-mon polls about every 1–2 s, but the router's API only refreshes its rate counters every 2–16 s, at irregular intervals.
- **So the graph works in time, not sample count.** Each sample's x comes from its age (`x = right − age × width / window`), so the plot stays correct whatever the arrival pattern. Draw the line through those points. Don't resample the series onto the pixel grid: UI-mon did at first, and its spikes "throbbed" (Practice 12).
- **Two real bugs came from unsigned time maths:**
  1. **Stamp from another task.** The fetch task stamped `lastOkMs = millis()` after the render loop had sampled `now`. `now - lastOkMs > stale` then wrapped to about 4.29 billion and flashed "NO DATA" for a frame. Found in an AI code review.
  2. **Stamp from an input handler.** A tap handler set `rotatedAt = millis()`, later than the loop's `t0`. `t0 - rotatedAt >= ROTATE_MS` wrapped and fired at once, so a tap skipped two pages.

**How.**

```cpp
struct Sample { uint32_t ms; float rx, tx; };
Sample hist[360]; uint16_t head, count;     // 360 x 12 B = 4.3 KB; a static array lives in internal .bss, not PSRAM
void push(uint32_t ms, float rx, float tx) { hist[head] = {ms, rx, tx}; head = (head + 1) % 360; if (count < 360) count++; }

bool stale(uint32_t now, uint32_t stamp, uint32_t limit) {
  return (int32_t)(now - stamp) > (int32_t)limit;                // signed: stamp may be newer than now; ages < 2^31 ms only
}
```

**Rules.**
- **Pass the loop's `now` into every handler.** Never call `millis()` again in the middle of a frame.
- **Use signed differences only where a stamp can come from another task**, and comment why.
- **The signed form only holds for ages below 2^31 ms (about 24.85 days).** At that age the difference wraps negative and an old stamp reads as fresh: a host run of `stale()` returns false for an age of exactly 2^31 ms. If a stamp can go that long without an update (a fetch that fails for weeks), latch the stale state once it trips, or stamp with the 64-bit `esp_timer_get_time()` instead of `millis()`.
- **Don't treat a zero stamp as fresh.** Before the first sample, `stale(now, 0, limit)` is false for the first `limit` ms after boot. Keep a `hasData` flag (UI-mon does).
- **Use a readable y-axis scale.** Rounding the window's peak up to 1/2/5×10ⁿ, with a sensible floor, keeps the labels readable. On its own, though, it lets one spike flatten everything else, and the whole graph jumps when that spike scrolls off. Practice 12 eases the scale and compresses the axis.

## Practice 9: treat touch input as a state machine that tolerates bus errors

**What.**
- Poll the touch controller at the loop rate, even on frames that don't redraw.
- Turn the readings into a tap / long-press state machine.
- When an I2C read fails, keep the previous state; don't treat a failed read as a release.

**Why (m).**
- The JC3248W535's AXS15231B touch controller sits on I2C at 0x3B (SDA 4, SCL 8). It is read with an 11-byte command, and byte 1 of the reply is the number of touch points.
- The first version returned "not touched" whenever the bus read failed. A single glitch partway through an 800 ms hold then became a **tap** (skip a page) instead of a **long-press** (pin the page). A glitch after the long-press had already fired produced an extra tap on release.
- The fix has three return states (1 touched, 0 not touched, −1 read failed). On −1, `poll()` returns "no event" and keeps `s_down` unchanged.
- A code review also suggested treating out-of-range point counts (≥ 5) as "unreadable". That was rejected: if the chip kept reporting such a value after the finger lifted, `down` would never clear, and the next touch would fire an instant long-press. Only real bus errors count as unknown. Which out-of-range values this chip actually sends is untested either way.

**How.**

```cpp
int touched() {                                   // 1 touched, 0 not, -1 bus error
  ...; if (Wire.endTransmission() != 0) return -1;
  if (Wire.requestFrom(0x3B, 8) != 8) return -1;
  ...; return d[1] > 0 && d[1] < 5;
}
Event poll(uint32_t now) {
  int t = touched(); if (t < 0) return None;      // glitch: keep state
  if (t && !down) { down = true; longFired = false; downMs = now; }
  else if (t && down && !longFired && now - downMs >= 800) { longFired = true; return LongPress; }
  else if (!t && down) { down = false; if (!longFired) return Tap; }
  return None;
}
```

**Make input visible.**
- Reset the page-rotation timer on a tap, with the frame's `now` (Practice 8).
- Show a pinned state in a different colour; UI-mon turns its progress bar amber.

**Tap positions (s; the screen mapping is not yet checked on hardware).**
- The same 8-byte reply carries the first point. x is `((d[2] & 0x0F) << 8) | d[3]` and y is `((d[4] & 0x0F) << 8) | d[5]`, both in the panel's native portrait coordinates. The top two bits of `d[2]` are an event code. Espressif's driver decodes it the same way ([esp_lcd_axs15231b.c L476-L510](https://github.com/espressif/esp-iot-solution/blob/35b831cfa84d132d66cb88f7b6f131632ed4f726/components/display/lcd/esp_lcd_axs15231b/esp_lcd_axs15231b.c#L476-L510)).
- Map the position with the same rotation you push frames with. UI-mon pushes a 480x320 landscape sprite through `draw16bitBeRGBBitmapR1`, which writes landscape column x as panel row x, starting from the sprite's bottom row (Arduino_GFX `Arduino_ESP32QSPI::write16bitBeRGBBitmapR1`). So screen `(x, y) = (panel y, 319 − panel x)`, and a 180° flip mirrors both axes.
- That assumes the touch matrix's axes match the display's. Espressif's driver has separate mirror and swap settings because boards differ, so check it on each new board:
  - Log each tap's position.
  - Make the buttons that depend on it large, with a visible reaction.

**Confirm destructive actions on the screen (m).** In UI-mon, a 10 s hold resets the management password. The owner asked for a confirmation step, so the hold now only opens a confirm screen:
- Two large buttons at opposite ends of the screen, 1 on the left and 2 on the right. Tapping 1 lights it, then tapping 2 confirms. One resting finger or palm can't do both.
- Tapping 2 first, tapping anywhere else, or 30 s with no confirmation cancels with nothing changed. The screen shows the countdown.
- The hold's own release is not a tap (`longFired` in the state machine above), so the finger has to lift before taps count.
- The logic is a small host-tested class, `ResetConfirm` with `hold()` / `tap(x, y, now)` / `tick(now)`. It covers order, stray taps, the timeout and a `millis()` wrap. Its button rectangles are shared with the renderer, so what's drawn is what gets hit-tested.

## Practice 10: set brightness deliberately, below maximum by default

**What.** Set brightness in `setup()`, and usually below maximum. Offer a few user-selectable steps. Use the mechanism the panel actually has: PWM on the backlight pin for an LCD, or the DCS brightness command 0x51 for an AMOLED.

**Why (v).** 12 of 15 repos set brightness at boot, usually below maximum:
- 130/255 for the Weather station.
- 180/255 for serverMonitor's `setBrightness(180)`.
- 90/255 for BoatGauges.

The mechanisms:
- **LEDC PWM on LCD backlights:** 5 repos, for example the Weather station on GPIO38 at 10 kHz, 8-bit ([L82-L84](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L82-L84)).
- **AMOLEDs have no backlight**, so 7 repos send DCS command 0x51 ([CircularDial rm67162.cpp L338-L341](https://github.com/VolosR/CircularDialAMOLED/blob/0a43abd47a4d9f34fe1cc56369545eda3182eb45/EncoderAmoled/rm67162.cpp#L338-L341), vendor).

5 of 15 let the user cycle through a level table, for example `{40,80,120,150,240}` ([Dashboard L63](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L63-L63), [L287-L296](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L287-L296)). Three of those draw the current level as a small segmented indicator.

**Why (s).** Core 3.x replaced the 2.x `ledcSetup`/`ledcAttachPin` pair with `ledcAttach(pin, freq, resolution)` + `ledcWrite(pin, duty)`. The 2.x sketches in the sample don't compile on 3.x without porting (see the core's [2.x→3.0 migration guide](https://docs.espressif.com/projects/arduino-esp32/en/latest/migration_guides/2.x_to_3.0.html)).

**How (m).**
- **JC3248W535:** the backlight is on GPIO 1. Drive it with `ledcAttach(1, 5000, 8)` and `ledcWrite(1, level)`.
- **Always-on desk display:** pick a default that is comfortable in a dark room; full brightness rarely is.
- **AMOLED:** dim static layouts as well, because AMOLEDs can burn in. LCDs can too; see Practice 13.

## Practice 11: measure frames, and sanity-check the measurements against wall time

**What.**
- Log a one-line performance summary at a fixed interval: passes drawn out of passes run, average render time, average push time, free heap and minimum heap.
- Once per layout, profile each draw section with `micros()`.
- Check that the numbers add up to the interval.

**Why (v).** 3 of 11 repos draw an FPS counter on screen ([TDisplayAmoled L191-L192](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L191-L192); MeterClock averages over 100 frames, [L82-L91](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L82-L91)). An on-screen counter is itself a moving value, though, and it defeats redraw-on-change. Log to serial instead.

**Why (m).**
- UI-mon logs `[ui-mon] 30/92 loops drawn, render 15655 us, push 44630 us avg | heap 145 KB, min 140 KB, psram 7836 KB` every 10 s.
- **The cross-check caught a real bug.** After the font cache went in, the log read `30/85 loops drawn, render ~200 ms`, which looked like a big regression. But 30 drawn frames × (200 + 44) ms is 7.3 s, and the 55 idle passes each sleep at least 100 ms (5.5 s more). That is 12.8 s inside a 10 s interval, so the numbers couldn't be right.
  - **The cause:** a scripted edit left an unconditional `ui::render()` next to the new conditional one. Every pass rendered, but the log divided the total render time by drawn frames only.
  - **Two lessons:** frames × ms per frame must fit inside the interval, and divide each accumulator by the count of the passes it was summed over.
- The same log line showed the cost of networking: free internal heap was 256 KB in the offline demo build, 145 KB with WiFi plus one TLS session, and flat over hours.

**How.**
- Keep the perf line in production builds; it costs one `printf` per 10 s.
- Watch `ESP.getMinFreeHeap()` for slow leaks. Watch the stack high-water mark of every task you create.

## Practice 12: draw a scrolling graph through its samples, and ease and compress its scale

**What.**
- Put each sample at the x its age gives it. Draw the line and the fill through those points, interpolating between them. Never resample the series at fixed pixel columns.
- Let the y-scale rise to a new peak at once, and ease back down over several seconds.
- For data with rare large spikes, such as network traffic, compress the axis with a square root, and label it in real units.

**Why (m).**
- **Spikes "throbbed".** UI-mon's first graph mapped each pixel column to a time and sampled the series at that time.
  - Samples arrive about every 2 s, and the 300 s window scrolls about 0.97 px/s on a 290 px plot. So the column grid slid across the samples, and a spike's drawn height changed from frame to frame.
  - The outline was also joined only every third column, so thin needles of fill stuck out above it.
  - The owner described it as "a spike that is throbbing as things are re-drawn". Drawing through the samples fixed both problems.
  - A host test scrolls a spike for 30 s and asserts that its height never changes. It failed before the fix and passes after it.
- **The scale jumped.** Using the peak × 1.08, rounded up, one 230 Mbps spike set the scale to 250 while everyday traffic was 1–5 Mbps, which drew as a flat line on the baseline. The whole graph then jumped when the spike scrolled off.
  - Eased scale: it rises at once, so a spike is never clipped. It decays toward the target with a 10 s time constant, and snaps to the target once within 10 %.
  - Square-root axis: a quarter of the scale is half the height, so 2 Mbps under a 250 Mbps scale is still 8 px of a 100 px plot. The labels show real values: the scale at the top, scale/4 at half height, and 0.
- **On a full-frame panel, scale changes cost nothing extra.** The AXS15231B is pushed whole every time anything changes (Practice 2), and a scrolling graph changes every second, so every frame is a full redraw anyway. "Avoid big redraws" doesn't apply as a reason to pick an axis (a log axis, for example). Choose the scale for readability and stability.
- **Cost.** The live-layout render went from about 28 ms to about 33 ms. The push stays at 44 ms.
- **Put the scratch buffers in PSRAM.** Drawing through points needs per-frame copies of the times, both series and the points, about 6.5 KB for 360 samples.
  - As static arrays in internal RAM, they lowered UI-mon's minimum free heap from 49 KB to 33 KB with two TLS sessions open.
  - Allocated once with `heap_caps_malloc(…, MALLOC_CAP_SPIRAM)`, the figures were back to 102 KB free and a 49 KB minimum.
  - A static array is internal `.bss` (Practice 8), and internal heap is what TLS and WiFi draw on.

**How (m).** These are pure functions with no display code, so they can be tested on the host (Practice 14):

```cpp
float scale_step(float cur, float target, float dtS) {          // per frame
  if (cur <= 0 || target >= cur) return target;                 // first frame or a new peak: rise at once
  if (dtS <= 0) return cur;
  float next = target + (cur - target) * expf(-dtS / 10.0f);    // 10 s time constant down
  return next - target < 0.1f * target ? target : next;         // land on it instead of creeping
}
int height(float v, float scale, int h) {                       // square-root axis, 0..h px
  if (scale <= 0 || v <= 0) return 0;
  return (int)((v >= scale ? 1.0f : sqrtf(v / scale)) * h + 0.5f);
}
// x of a sample: signed age, because the fetch task can stamp a sample after this frame's `now`
int x_of(uint32_t now, uint32_t t, int x0, int x1, uint32_t windowMs) {
  int64_t age = (int32_t)(now - t); if (age < 0) age = 0;
  return x1 - (int)((age * (x1 - x0) + windowMs / 2) / windowMs);
}
```

Build the point list from the samples inside the window. Add one point at the left edge, interpolated at the window's start, and one at the right edge that holds the newest value. Then fill each column under the segment that spans it, and draw each segment with `drawWideLine`.

## Practice 13: protect an always-on LCD from image retention

**What.** A status display that shows the same layout around the clock needs two habits:
- **Turn the backlight off when nobody needs it,** for example after an idle timeout or at night. Wake it on a touch release, and don't let the waking touch act as a tap.
- **Exercise every pixel for a while each night:** fill the screen with random colours ("snow") for a fixed window, with the backlight off, and stop at once if someone touches it.

**Why (s).**
- **ESPHome's LVGL cookbook** says that wall-mounted LCDs showing the same picture nearly all the time can burn in after a few years, even with the backlight off ([Prevent burn-in of LCD](https://esphome.io/cookbook/lvgl/#prevent-burn-in-of-lcd), checked 2026-10-27).
  - Its recipe uses an `on_time` trigger on hours `2,3,4,5`. It turns a template switch "Antiburn" on at minute 5 and off at minute 35, so four 30-minute sessions a night. Turning it on pauses LVGL with `show_snow: true`, and turning it off resumes LVGL and redraws.
  - The switch doesn't touch the backlight. The page suggests combining it with the idle recipe below, so the screen is already dark and nobody notices.
  - It suggests pairing this with its "Turn off screen when idle" recipe. That one turns the backlight off and pauses LVGL after a user-set timeout (45 s by default, 10–180 s), and resumes on the touchscreen's `on_release`. The page stresses using `on_release` rather than a press.
- **What the snow does, from ESPHome's source (commit `4ea26ed`).**
  - While paused with snow on, every `loop()` pass writes 1 to 6 squares, each 8–32 px with random 32-bit pixel data. The count is `6 − (inactive minutes)`, but never less than 1 ([`write_random_` L703-L730](https://github.com/esphome/esphome/blob/4ea26ed65fefaf6ec9d1347285253801db096ee5/esphome/components/lvgl/lvgl_esphome.cpp#L703-L730), [`loop` L881-L886](https://github.com/esphome/esphome/blob/4ea26ed65fefaf6ec9d1347285253801db096ee5/esphome/components/lvgl/lvgl_esphome.cpp#L881-L886)).
  - A touch while paused is not passed to the UI ([L463](https://github.com/esphome/esphome/blob/4ea26ed65fefaf6ec9d1347285253801db096ee5/esphome/components/lvgl/lvgl_esphome.cpp#L463-L463)). Its release resumes the display ([`release()`](https://github.com/esphome/esphome/blob/4ea26ed65fefaf6ec9d1347285253801db096ee5/esphome/components/lvgl/lvgl_esphome.h#L429-L432), [`maybe_wakeup()` L254-L258](https://github.com/esphome/esphome/blob/4ea26ed65fefaf6ec9d1347285253801db096ee5/esphome/components/lvgl/lvgl_esphome.h#L254-L258)). So the waking touch never reaches a widget.
- **Volos (v).** The 15-repo survey recorded brightness set at boot and user brightness steps (Practice 10), but no idle timeout or burn-in step. It was not searched specifically for one.
- **Not measured here.** Whether a given IPS panel retains an image, and how much nightly snow helps, was not tested. This is ESPHome's practice, adopted as cheap insurance.

**How (for a full-frame sprite display; in UI-mon since 2026-10-30).**
- **Snow fills the whole sprite each pass, not a few squares.** The AXS15231B takes only full frames (Practice 2), so every push rewrites all 153,600 pixels anyway. Generate them with a fast PRNG such as xorshift32, not `esp_random()` per pixel. During the window, add `now` to the frame key so every pass draws.
- **Measured (m):** during a one-minute test run, every loop pass drew (100 of 100 per 10 s). The xorshift fill took about 17.5 ms and the push about 44 ms. Free heap was unchanged (102 KB, minimum 46–48 KB), and the owner's brightness came back afterwards. Ending a session by touch is host-tested but was not tried on the panel.
- **Use local time,** and skip the window while the clock is unset (`time()` below a sane epoch).
- **Turn the backlight off for the window** and restore the user's level afterwards. ESPHome's warning covers panels with the backlight off, so the snow does its job on a dark screen. A display without an idle timeout has to do this itself, because ESPHome's snow relies on its idle recipe for the dark.
- **Any touch ends the window** for the night. Swallow that touch: its release must not count as a tap, and it must not advance a confirm screen (Practice 9).
- **Let other screens win.** UI-mon pauses the session while an OTA progress screen, the setup screen or a confirm screen is up, and resumes it afterwards. An alarm could end it too; UI-mon doesn't, because the backlight is off anyway.
- **Keep the schedule logic pure and tested.** UI-mon's `AntiBurn` class takes minutes since local midnight (−1 while the clock is unset), the setting, and a "blocked" flag. It has 8 host tests, covering the window edges, a touch ending one session but not the next, a one-minute test run started from the settings page, and a `millis()` wrap.

## Practice 14: check layout and drawing maths without the device

**What.**
- Keep layout and drawing maths in pure functions with no display or Arduino headers. Unit-test them on the host.
- Measure text widths with the same TTF file and pixel size the firmware's `.vlw` was generated from.

**Why (m).**
- **Host tests catch what a photo doesn't.** UI-mon keeps its logic in a library that builds for a PlatformIO `[env:native]` test environment with Unity: graph points and scale, the confirm screen, parsing and validation. That's 80 tests, run in about 4 s. The throbbing graph only became a precise, repeatable failure once a test expressed it ("the spike's height never changes while it scrolls"). Before that, it was an impression from photos of the screen.
- **Text widths without a screenshot.** A sprite display can't be captured remotely unless you build that in. TFT_eSPI's `textWidth()` uses the `.vlw` advances, which come from the TTF at the chosen pixel size. So freetype on the host gives the same numbers before you flash.
  - UI-mon's widest confirm-screen line measured 314 px on a 480 px screen (Saira Condensed Medium, 14 px).

```python
import freetype                                   # pip install freetype-py
def width(ttf, px, s):
    f = freetype.Face(ttf); f.set_pixel_sizes(0, px)
    return sum((f.load_char(c), f.glyph.advance.x >> 6)[1] for c in s)
```

**More field tips (m).**
- **Make must-read text big by giving it the content area.** A one-time password and address in the header's small font were too small to read. Drawing them in the 40 px font, in place of the rows below the graph while they are needed, made them readable from a chair.
- **Shorten strings by whole UTF-8 characters.** When trimming a name to fit with `…`, step back over continuation bytes (`(b & 0xC0) == 0x80`), so a multi-byte character is never cut in half.
- **Draw progress from the update callback.** An OTA upload blocks `loop()`, so redraw from ArduinoOTA's `onProgress`. Throttle it to every 5 % and to 100 %, because each full-frame push costs 44 ms and slows the upload.
- **A WiFi QR code for setup.** A `WIFI:T:WPA;S:<ssid>;P:<pass>;;` QR code lets a phone join a setup network in one scan. Escape `\ ; , : "` in the fields. IDF's `esp_qrcode_generate()` hands the matrix to a callback and frees it afterwards, so copy it out, and regenerate only when the text changes.

## Practice 15: bring the board up with the vendor's own example before writing any UI

**What.** On a new board, before the first line of your own display code, flash the maker's known-good firmware or example and watch it drive the panel, the touch controller and the backlight. Keep that build around and go back to it whenever "nothing on the screen" appears later. Then copy the example's pin map, power-enable sequence and IDE or `platformio.ini` settings into your project, and only then start replacing its drawing with yours.

**Why (d).** The maker's own troubleshooting order says the same. LilyGO's T-Display-S3 FAQ answers "uploads but nothing is displayed" with: run the `Arduino_GFXDemo` example first, and if it shows nothing the problem is hardware; if it works and TFT_eSPI does not, the TFT_eSPI `User_Setup_Select.h` edit has been overwritten (a library update does that). Its last resort is the factory firmware in the repo's `firmware/` folder, and the AMOLED series README says the same ([T-Display-S3 README, FAQ 2, 3 and 6](https://github.com/Xinyuan-LilyGO/T-Display-S3/blob/1cc41eb1c76b2f3215130a3dd64e7138ce00b482/README.md), [LilyGo-AMOLED-Series README, FAQ 2](https://github.com/Xinyuan-LilyGO/LilyGo-AMOLED-Series/blob/e17360cecd7ed9085463b981581172e53dfa1740/README.MD), both read 2026-11-03). Without that step, every pin, bus, rotation or power mistake in your code looks like a dead panel.

The same READMEs carry board facts that are easy to lose and that no library error message will point at (d):
- **T-Display-S3: GPIO15 is the peripheral power enable.** Set it high before touching the LCD, or on battery and 5 V header power the screen stays dark. The battery ADC reads nothing while USB-C is plugged in.
- **USB CDC on boot and no USB host.** Both READMEs say a board built with `ARDUINO_USB_CDC_ON_BOOT` waits for USB access at start-up when it is powered from a battery or the 5 V pin, and tell you to build with `-UARDUINO_USB_CDC_ON_BOOT` for a deployed board, which moves `Serial` to GPIO43/44. This guide has not checked that claim against the core; treat it as a test to run, not a fact.
- **T4-S3: GPIO18 is the display TE pin**; do not reuse it.
- **Dependency pins.** The AMOLED README asks for lvgl 8.4.0 and SensorLib 0.2.4, with one example on lvgl 9; the T-Display-S3 README notes that TFT_eSPI's driver for that board's 8-bit parallel bus does not work on arduino-esp32 cores above 2.0.14 ([TFT_eSPI#3329](https://github.com/Bodmer/TFT_eSPI/issues/3329), opened 2024-05-16 and still open on 2026-11-03). That is why some field projects on this board are still on the 2.0.x core; UI-mon avoids the issue only because TFT_eSPI never owns its panel (Practice 2). The `LilyGo T-Display-S3` board definition fixes the partition table at 3 MB app, so pick `ESP32S3 Dev Module` when you need another layout.
- **AMOLED-Lite (1.47") has no hardware rotation.** Rotate in the sprite (Practice 2's gotcha) or design for portrait.

**A bring-up ladder worth copying (d).** LilyGO's newest example set, `lilygo_device_driver_example`, is ESP-IDF 5.5 only and currently covers five boards, all ESP32-P4 or ESP32-C5 (T-Display-P4, T-Display-P4-Air, T-Glasses-P4, T-Spe, T-CAN485-C5, from its driver's [Kconfig](https://github.com/Xinyuan-LilyGO/lilygo_device_driver/blob/be01e7d1c3f8b2669f4be88c806f08044cd3af76/Kconfig)), so it is not a library this Arduino guide can route you to. Its `screen_lvgl` example is still worth reading for its order of operations ([main.cpp](https://github.com/Xinyuan-LilyGO/lilygo_device_driver_example/blob/58e8af7e28f64e1009749a5a0f8277a9d28ceae8/main/examples/screen_lvgl/main.cpp), read 2026-11-03): where the panel controller has a built-in self test, it runs the controller's own red, green, blue, white, blank and colour-bar patterns and reads each one back before any frame is sent; then it draws software colour bars through LVGL; then, holding BOOT, it steps through mirror, pixel-shift, inversion, display-off and sleep settings one at a time with a printed result for each; only then does the demo UI start. Each rung isolates one layer: panel and power, bus and framebuffer path, orientation and controller settings, your UI. On an S3 board with TFT_eSPI or Arduino_GFX the same ladder is `fillScreen` in four colours, a full-frame bitmap push, a rotation and inversion check with a known asymmetric image, then your sprite. Keep it as a console command or a boot-time option, not a one-off sketch, so it is there when the display fails in a year.

**How.**
- **Where the vendor example lives, by manufacturer (d, read 2026-11-03; details and commit pins in [manufacturer_repos.md](../research_notes/ESP32%20GUI%20best%20practices/manufacturer_repos.md)).** Flash the first column before your own code; the second is the library the maker's current examples use.

| Boards | Run first | Maker's library (licence, framework) | Notes |
|---|---|---|---|
| LilyGO T-Display-S3, AMOLED series | The repo's examples, then `firmware/` factory image | Per-board Arduino repos (MIT); [LilyGo-Display-IDF](https://github.com/Xinyuan-LilyGO/LilyGo-Display-IDF/tree/b1a1cc54994bf1b417e3bb30c437bbe1036bff7f) for ESP-IDF | FAQs above; TFT_eSPI needs the board's `User_Setup_Select.h` entry |
| LilyGO T-Deck, T-Watch, T-LoRa-Pager, T-Vibe | LilyGoLib examples | [LilyGoLib](https://github.com/Xinyuan-LilyGO/LilyGoLib/tree/f691eae96763c041270cca92ac8b16494d3852da) (MIT, Arduino; CI builds base, LVGL and radio examples) | One library for display, touch, power chip and radios |
| LilyGO P4 and C5 boards | `lilygo_device_driver_example` `screen_lvgl` | `lilygo_device_driver` (GPL-3.0, ESP-IDF 5.5, C++) | No Arduino path; the bring-up ladder above |
| M5Stack Core/Core2/CoreS3, StickC, AtomS3, Dial, Cardputer, Tab5 | M5Unified `Basic/Displays` example | [M5Unified](https://github.com/m5stack/M5Unified/tree/44952cb8e4ac88bf04ad23b9dfd6f4b05c788348) + [M5GFX](https://github.com/m5stack/M5GFX/tree/7cb26b44ab31bb41a0a597196dd2c6d868869a21) (MIT, LovyanGFX inside; Arduino and ESP-IDF) | The older `M5Stack`/`M5Core2`/`M5Atom` libraries are marked deprecated in favour of these; on ESP-IDF, esp-bsp also has Core, Core2, CoreS3, Dial, AtomS3 and Tab5 |
| Waveshare ESP32-S3/C6 Touch LCD and AMOLED boards | The board repo's `*-combined.zip` ready-to-flash package, then its `FactoryOnly` image | One repo per board ([example](https://github.com/waveshareteam/ESP32-S3-Touch-AMOLED-2.06/tree/30f3b23b3d4bb38d32f7d0cddffb66759668a855), Apache-2.0): ESP-IDF examples on the board's managed component with LVGL 9, Arduino examples pinned to a core version (3.3.11 there) | [ESP32-display-support](https://github.com/waveshareteam/ESP32-display-support/tree/c784f6cc45b7fa446cef759ff862586e5665d786) indexes the boards; product wikis hold the configuration |
| Waveshare ESP32-P4 boards | `ESP32-P4-Platform` examples (ESP-IDF and Arduino, both in CI) | esp_lcd + LVGL; Arduino core 3.3.11 pinned | `ChipVariant` must match the silicon: `postv3` for v3.00+, `prev3` for v1.3-era boards; the two cannot be mixed ([Arduino guide](https://github.com/waveshareteam/ESP32-P4-Platform/blob/6f78fa810ec505048c1941e3d09cefc9f29129bd/examples/arduino/README.md)) |
| Espressif dev kits, ESP-BOX, and M5Stack boards on ESP-IDF | esp-bsp `examples/display` (`idf.py -D SDKCONFIG_DEFAULTS=sdkconfig.bsp.<board>`), or ESP Launchpad in a browser | [esp-bsp](https://github.com/espressif/esp-bsp/tree/67f41a169401d1f23e827188dd08fb351cb0febe) (Apache-2.0, ESP-IDF 5.2 to 6.1) with `esp_lvgl_port` | 30 BSPs with `BSP_CAPS_*` and `BSP_LCD_*` macros; a Generic BSP configures st7789/ili9341/gc9a01 and five touch controllers from `menuconfig` for custom hardware |
| Adafruit Feather TFT and Reverse TFT, QT Py, Metro, Qualia RGB-666 | The learn.adafruit.com guide's sketch for the board | [Adafruit_GFX](https://github.com/adafruit/Adafruit-GFX-Library/tree/95e0b5c16ee47153a08b93727fc4d7d83b91bd77) (BSD) + the controller's Adafruit driver (ST7789, ILI9341), or Arduino_GFX | Board definitions are in arduino-esp32 itself; GitHub holds the PCB files |
| Seeed XIAO + Round Display | `Seeed_Arduino_RoundDisplay` `HardTest` | [Seeed_Arduino_RoundDisplay](https://github.com/Seeed-Studio/Seeed_Arduino_RoundDisplay/tree/e811877f5b150981a481c39abd9c7ee0a029cd1c) (MIT): LVGL on TFT_eSPI or Arduino_GFX | Switch `User_Setup_Select.h` to `Setup66_Seeed_XIAO_RoundDisplay.h`; copy `lv_conf.h` into the libraries folder |
| DFRobot FireBeetle 2 + DFRobot display modules | `DFRobot_GDL` examples | [DFRobot_GDL](https://github.com/DFRobot/DFRobot_GDL/tree/bf7d0c40d630abf93bb9b8d21d49f4eda557072d) (MIT): Adafruit-GFX-style API, BMP/JPEG, touch, widgets | Covers DFRobot's own LCD, e-ink and mono modules |
| SparkFun Thing Plus | n/a | No display products; Qwiic sensor libraries only | Board repos are hardware files (CC BY-SA 4.0) with MIT examples; the S3 repo last pushed 2024-11 |
| Cheap Yellow Display (Sunton ESP32-2432S028R) and the wider Sunton family | A known-working project from the community hub's project list, then its `Examples/Basics` 1 to 8 (hello world, touch, SD, backlight, LDR, LED, radio, buttons) | [ESP32-Cheap-Yellow-Display](https://github.com/witnessmenow/ESP32-Cheap-Yellow-Display/tree/0564a140c76de76ef34a8b7115044e7c6c852695) (MIT community hub; TFT_eSPI with the repo's `User_Setup.h`); [esp32-smartdisplay](https://github.com/rzeldent/esp32-smartdisplay/tree/38e9ebabe3e4044159c4e95192d432607ed70588) (GPL-3.0; PlatformIO, LVGL 9 on `esp_lcd` with touch and rotation for 11 Sunton boards, board definitions as a git submodule) | Three boards share the `ESP32-2432S028` marking: the micro-USB original, a two-port board with inverted colours and a gamma fix, and a USB-C clone with an ST7789 instead of the ILI9341. Display, touch and SD each want a bus and the chip has two hardware SPI buses, so one runs in software. IO21 is the backlight and is broken out on P3. Auto-reset fails ("wrong boot mode 0x13") until the EN capacitor is raised from 0.1 µF to 1–10 µF. The USB-C port lacks CC resistors, so C-to-C cables do not power it |

- **Start the pin map from the core, not a forum post (s).** arduino-esp32 3.3.12 ships 118 vendor variants: Adafruit 25, DFRobot 10, LilyGO 11, M5Stack 26, Seeed XIAO 5, SparkFun 7, Waveshare 33 ([`variants/`](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/variants)). Each has a `pins_arduino.h` the maker contributed.
- **PlatformIO (d).** The official `platform-espressif32` v8.0.0 ([release](https://github.com/platformio/platform-espressif32/releases/tag/v8.0.0), 2026-10-19) supports Arduino core 3.3.12 on ESP-IDF 5.5.5. UI-mon and this guide's measurements were built with the pioarduino fork (55.03.312-1) because the official platform was behind at the time; it no longer is. The `memory_type = qio_opi` gotcha is about board definitions and still applies on both.
- Record the example's commit, core version and IDE settings table next to your project the day it first works; the README settings (OPI PSRAM, `UART0/Hardware CDC` upload mode, `CDC and JTAG` USB mode, 921600) are what the maker tested with.
- Put the bring-up ladder behind a console command or a held button, and make it print one line per rung with pass or fail.

## Reference implementation (UI-mon skeleton, trimmed)

A minimal, compilable-in-spirit outline of the pieces above, for an ESP32-S3 N16R8 + AXS15231B board under PlatformIO. The full project is UI-mon, a private field project; this skeleton keeps its structure.

`platformio.ini`:

```ini
[env:jc3248w535]
platform = https://github.com/pioarduino/platform-espressif32/releases/download/55.03.312-1/platform-espressif32.zip
framework = arduino
board = esp32-s3-devkitc-1
board_build.arduino.memory_type = qio_opi      ; octal PSRAM (N16R8); without this you link qio_qspi
board_build.flash_mode = qio
board_build.partitions = default_16MB.csv
board_upload.flash_size = 16MB
lib_deps =
    moononournation/GFX Library for Arduino@1.6.8
    bodmer/TFT_eSPI@2.5.43
build_flags =
    -DBOARD_HAS_PSRAM
    -DARDUINO_USB_CDC_ON_BOOT=1
    ; TFT_eSPI as an off-screen renderer only (tft.init() is never called)
    -DUSER_SETUP_LOADED=1 -DST7796_DRIVER=1 -DTFT_WIDTH=320 -DTFT_HEIGHT=480
    -DTFT_MISO=-1 -DTFT_MOSI=-1 -DTFT_SCLK=-1 -DTFT_CS=-1 -DTFT_DC=-1 -DTFT_RST=-1
    -DUSE_HSPI_PORT=1 -DSMOOTH_FONT=1 -DLOAD_GLCD=1
```

`main.cpp` (structure):

```cpp
#include <Arduino.h>
#include <Arduino_GFX_Library.h>
#include <TFT_eSPI.h>
#include "fonts/font_sm.h"    // PROGMEM .vlw arrays (OFL font, converted once)
#include "fonts/font_lg.h"

static Arduino_DataBus *bus;  static Arduino_AXS15231B *panel;     // Practice 2
static TFT_eSPI tft;          static TFT_eSprite spr(&tft);        // Practice 1
static SemaphoreHandle_t mtx; static Shared g; static View view;   // Practice 7
static uint16_t grays[13], ACCENT, TRACK;                          // Practice 5

static void fetch_task(void *);                                     // .cpp files get no auto prototypes
static void render(const View &v, uint32_t now);

void setup() {
  Serial.begin(115200);
  Serial.printf("PSRAM %u KB\n", ESP.getPsramSize() / 1024);       // not psramFound()
  mtx = xSemaphoreCreateMutex();
  bus = new Arduino_ESP32QSPI(45, 47, 21, 48, 40, 39);
  panel = new Arduino_AXS15231B(bus, GFX_NOT_DEFINED, 0, false, 320, 480, 0, 0, 0, 0,
      axs15231b_320480_type1_init_operations, sizeof(axs15231b_320480_type1_init_operations));
  panel->begin(); panel->fillScreen(RGB565_BLACK);
  ledcAttach(1, 5000, 8); ledcWrite(1, 180);                        // Practice 10
  if (!spr.createSprite(480, 320)) { Serial.println("sprite alloc failed"); for (;;) delay(1000); }
  for (int i = 0; i < 13; i++) grays[i] = tft.color565(max(220 - 20 * i, 0), max(220 - 20 * i, 0), max(220 - 20 * i, 0));
  grays[12] = tft.color565(14, 14, 14);                            // near-black surface
  ACCENT = tft.color565(0, 196, 170); TRACK = tft.color565(14, 28, 44);
  cache_font(F_SM, FONT_SM); cache_font(F_LG, FONT_LG);              // Practice 4
  xTaskCreatePinnedToCore(fetch_task, "fetch", 16384, nullptr, 1, nullptr, 0);   // Practice 7
}

void loop() {
  uint32_t now = millis();                                          // Practice 8
  handle_touch(now);                                                 // Practice 9: may change the page...
  xSemaphoreTake(mtx, portMAX_DELAY); copy_view(view, g); xSemaphoreGive(mtx);  // ...so snapshot after it
  static uint32_t lastKey;
  uint32_t key = frame_key(view, now);                               // Practice 3
  if (key != lastKey) {
    lastKey = key;
    render(view, now);                                               // Practices 4-6
    panel->draw16bitBeRGBBitmapR1(0, 0, (uint16_t *)spr.getPointer(), 480, 320);
  }
  perf_log(now);                                                     // Practice 11
  uint32_t el = millis() - now; if (el < 100) delay(100 - el);
}

void render(const View &v, uint32_t now) {
  spr.fillSprite(TFT_BLACK);
  use_font(F_SM);
  spr.setTextDatum(TL_DATUM); spr.setTextColor(grays[3], TFT_BLACK);
  spr.drawString("WAN", 14, 12);
  spr.fillRect(14, 42, 56, 3, ACCENT);                               // thin accent divider
  spr.drawArc(80, 220, 52, 44, 45, 315, TRACK, TFT_BLACK, true);     // gauge track (0 deg = 6 o'clock)
  float f = constrain(v.frac, 0.0f, 1.0f);                         // > 1 would wrap past 315 deg
  if (f > 0.004f) spr.drawArc(80, 220, 52, 44, 45, 45 + int(270 * f), ACCENT, TFT_BLACK, true);
  use_font(F_LG);
  spr.setTextDatum(MC_DATUM); spr.setTextColor(grays[0], TFT_BLACK);
  spr.drawString(v.valueText, 80, 220);
  // ... graph from the timestamped ring buffer (Practice 8), chips with fillSmoothRoundRect ...
}
```

## Reference tables

### Measured costs on ESP32-S3 (240 MHz), JC3248W535, sprite in PSRAM (m)

| Operation | Cost | Notes |
|---|---|---|
| Full-frame push, 480x320 via `draw16bitBeRGBBitmapR1` | ~44 ms | Stable across builds; caps the full-frame rate at ~22 fps |
| `loadFont()` from a PROGMEM .vlw (14–40 px) | ~665 µs | Per call; 7 mallocs + metric parse |
| Smooth-font text into the sprite | ~47 µs/char | |
| `fillSprite` of the whole 307 KB sprite | ~8.4 ms | PSRAM write bandwidth |
| Full render, 3-site demo layout, fonts reloaded | 63 ms | ~17 font switches per frame |
| Full render, same layout, fonts cached | 52.5 ms | −17% |
| Graph section (per-column `drawWideLine` + fill) | 26.4 ms | Largest section |
| Full render, live layout, graph drawn through samples (Practice 12) | ~33 ms | Was ~28 ms with per-column resampling |
| Free internal heap, WiFi + two TLS sessions (min over a run) | 102 KB (49 KB) | Graph scratch in internal RAM: min 33 KB |
| Anti-burn snow frame: xorshift32 fill of the whole sprite + push | ~17.5 ms + ~44 ms | Every pass draws during a session (Practice 13) |
| Passes drawn per 10 s, always-redraw → frame key | ~90/91 → 20–39/~95 | Core 1 ~100% → ~30% |
| Free internal heap: offline → WiFi + one TLS session | 256 KB → 145 KB | Flat over hours |
| HTTPS GET on a kept-alive socket (LAN) | ~30 ms | Runs on core 0; never visible on screen |

### Library and core gotchas (s)

| Gotcha | Effect | Fix |
|---|---|---|
| TFT_eSPI PSRAM branch tests `CONFIG_SPIRAM_SUPPORT` (gone in IDF 5) | `PSRAM_ENABLE` does nothing; placement depends on the 4 KB malloc threshold | Check `esp_ptr_external_ram(spr.getPointer())`; if it landed in internal RAM, `deleteSprite()` and fail loudly. TFT_eSprite has no public way to adopt a buffer you `heap_caps_malloc(…, MALLOC_CAP_SPIRAM)` yourself ([Sprite.h#L10-L150](https://github.com/Bodmer/TFT_eSPI/blob/6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81/Extensions/Sprite.h#L10-L150)) |
| `psramFound()` on prebuilt S3 libraries | Always true | Use `ESP.getPsramSize()` |
| No `memory_type` for an octal-PSRAM S3 in PlatformIO | Links the `qio_qspi` libraries | `board_build.arduino.memory_type = qio_opi` |
| `TFT_eSprite::setRotation` on a 16-bit sprite | Does nothing | `std::reverse` the buffer (180°) or rotate on output (`…R1`) |
| Sprite buffer is big-endian RGB565 | `draw16bitRGBBitmap` swaps colours | Use `draw16bitBeRGBBitmap` / `…R1` |
| `spr.pushImage()` of little-endian RGB565 icons | Icons byte-swapped, while shapes and text look right | `spr.setSwapBytes(true)` |
| Arduino_GFX ≥1.6.1, AXS15231B constructor defaults | 180x640 init table | Pass `axs15231b_320480_type1_init_operations` and 320x480 |
| `draw16bitBeRGBBitmapR1` with source height > 1024 | Draws nothing (log_e) | Keep height ≤ 1024; don't clip |
| `drawWideLine`/`drawSpot` default `bg_color` | Reads back every edge pixel | Pass the known background colour |
| `loadFont` per frame | ~665 µs each + 7 mallocs | Load once (Practice 4) |
| `spr.pushSprite()` when TFT_eSPI owns no panel | Drives an uninitialised bus | Push `getPointer()` through the panel driver |
| AXS15231B touch report | Bytes 2–5 hold x and y in **panel** (portrait) coordinates | Map with the same rotation as the frame push; verify axes per board (Practice 9) |
| PlatformIO's TFT_eSPI 2.5.43 ≠ git tag V2.5.43 | Line numbers differ by 2 after L3155 | Cite the tag; pin the version in `lib_deps` |
| T-Display-S3 GPIO15 left low (d) | LCD and peripherals unpowered on battery or 5 V header | `pinMode(15, OUTPUT); digitalWrite(15, HIGH);` first thing in `setup()` |
| TFT_eSPI library update (d) | `User_Setup_Select.h` reverts to the default setup; panel goes dark | Re-select the board's setup file, or keep the setup in `platformio.ini` build flags |
| `ARDUINO_USB_CDC_ON_BOOT` on a board with no USB host (d, unverified here) | Maker says start-up waits for USB access | Build deployed boards with `-UARDUINO_USB_CDC_ON_BOOT`; `Serial` moves to GPIO43/44 |
| Seeed Round Display with TFT_eSPI (d) | Blank panel | Switch `User_Setup_Select.h` to `Setup66_Seeed_XIAO_RoundDisplay.h`; copy `lv_conf.h` into the libraries folder |
| Waveshare ESP32-P4 `ChipVariant` (d) | Pre-v3 silicon (360 MHz) built as v3.00+ (400 MHz), or the reverse | Build `prev3` for v1.3-era boards, `postv3` for v3.00+; keep the outputs apart |
| Hand-written pin map for a vendor board (s) | One wrong pin looks like a dead panel | Start from the board's `pins_arduino.h` in arduino-esp32 `variants/` (118 vendor variants at 3.3.12) |
| Old M5Stack per-device libraries (d) | Examples that no longer match the maker's API | Use M5Unified + M5GFX; the `M5Stack` README says so |
| CYD with two USB ports (d) | Colours inverted, washed-out gamma | Use the repo's `CYD2USB/User_Setup.h` or `tft.invertDisplay(1)`, plus its two-step `GAMMASET` sequence |
| CYD clone marked 7789 (d) | ILI9341 init on an ST7789 panel | Build for the `2432S028Rv3` definition (esp32-smartdisplay) or an ST7789 TFT_eSPI setup |
| CYD display + touch + SD together (d) | Two hardware SPI buses for three devices | Put one on software SPI; the hub's troubleshooting page covers it |
| CYD auto-reset (d) | esptool "Wrong boot mode detected (0x13)" | Replace the EN-to-GND capacitor (0.1 µF) with 1–10 µF, or hold BOOT |

### Volos accent palettes (v)

| Repo | Constants (RGB565) |
|---|---|
| serverMonitor | red `0xD041`, blue `0x0105`, arc track `0x0188`, values `0x130F`/`0x9091`/`0x0D11`, orange `0xA061`, chip `0x6860` ([L78-L80](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L78-L80), [L180-L193](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L180-L193)) |
| TDisplayDashboard | back `0x0026`, gauge `0x055D`, data `0x0311`, purple `0xEA16`, needle `0xF811`, blue ramp `{0x0312,0x0290,0x01EC,0x016A}` ([L24-L28](https://github.com/VolosR/TDisplayDashboard/blob/2ad24c5bd202fa12b3ad89a3ce0a8115ab5a7291/niceGauge/niceGauge.ino#L24-L28)) |
| TDisplayAmoled | rings `{0x47DD,0xFB9F,0x86BF,0xFFD0}`, card `0x2A0A`, grid `0x8C71`, track `0x21C9` ([L17-L19](https://github.com/VolosR/TDisplayAmoled/blob/0891bbee84bad1693bd0784e1691374e7379dbbb/AmoledT-Display/Test/Test/Test.ino#L17-L19)) |
| T4AMOLEDui | blue `0x0250`, lightblue `0x3D3F`, yellow `0xD7B0`, green `0x87BB`, purple `0x684D`, darkblue `0x09ED` ([L19-L25](https://github.com/VolosR/T4AMOLEDui/blob/0782cc90e0e06766c32f782a0a8f13eecc5ae331/coolUI/coolUI.ino#L19-L25)) |
| TDisplayS3MeterClock | white `0xE73C`, gray `0x18C3`, red `0x9986`, green `0x2CAB`, gold `0xBDEF` ([L22-L26](https://github.com/VolosR/TDisplayS3MeterClock/blob/80476406382788290c5706bcf30f607ba68f12fe/MeterClock.ino#L22-L26)) |
| desktopGauges | blue `0x1BB7`, blue2 `0x469F`, darkOrange `0xC460` ([L44-L46](https://github.com/VolosR/desktopGauges/blob/d7265ffaac7ecb34dee13eb46ef0c27439d670ae/DeskGauges/deskGauge/deskGauge.ino#L44-L46)) |
| spectrum24 | dark `0x538E`, darker `0x3A6A`, line `0x6D97`, VU off/on/glow `0x29C7`/`0x2D6D`/`0x5EEF` ([L31-L34](https://github.com/VolosR/spectrum24/blob/44235b6f687af98f19a5e77aa1ebb17eb934feb2/scpectrum24/scpectrum24.ino#L31-L34)) |

### Guition JC3248W535 (ESP32-S3 N16R8) quick reference (m)

| Function | Pins / value |
|---|---|
| Display | AXS15231B 320x480, QSPI: CS 45, SCK 47, D0–D3 = 21/48/40/39; Arduino_GFX `Arduino_ESP32QSPI` + `Arduino_AXS15231B`, type1 init table |
| Backlight | GPIO 1, LEDC PWM (`ledcAttach(1, 5000, 8)`) |
| Touch | AXS15231B touch on I2C 0x3B, SDA 4, SCL 8, 400 kHz; 11-byte read command, `d[1]` = point count, x/y in `d[2..5]` (12 bits, portrait) |
| Memory | 16 MB QIO flash, 8 MB octal PSRAM → `memory_type = qio_opi`, `default_16MB.csv` |
| USB | Native USB CDC (`ARDUINO_USB_CDC_ON_BOOT=1`), enumerates as 303A:1001 |
| Known limits | No reliable partial windows or hardware rotation in community reports; push full frames, rotate while streaming |

## Choosing patterns by display type

Before the table: run the [board inventory](../../board/reports/ESP32%20board%20inventory.md) once. The chip report, the PSRAM allocation test, the I2C scan and the after-setup GPIO table answer most of the questions the rows below ask, and its sheet is where the vendor-example commit and the board's revision mark get written down.

| Display / board | Who drives the panel | Push | Notes |
|---|---|---|---|
| Small LCD (T-Display-S3 320x170 on an 8-bit parallel bus, Core2 320x240 on SPI) | TFT_eSPI itself | `spr.pushSprite(0,0)` | A full-screen sprite (109–154 KB) can fit in internal RAM if the largest free internal block allows it with WiFi/TLS headroom; `setRotation(1)` on the `tft` for landscape (v) |
| QSPI AMOLED (RM67162, SH8601, CO5300) | Vendor driver or Arduino_GFX | `draw16bitBeRGBBitmap` / `lcd_PushColors` | Brightness via DCS 0x51; LVGL ports need a 2-px rounder (v) |
| QSPI AXS15231B (JC3248W535) | Arduino_GFX | `draw16bitBeRGBBitmapR1` for landscape | Full frames only; ~44 ms per push; redraw on change matters most here (s + m) |
| Round 240x240 (M5Dial, GC9A01) | TFT_eSPI or M5GFX | `pushSprite` / `pushImage(getPointer())` | Trig tables for ticks; pre-rendered faces are an option (BoatGauges, 115 KB each) (v) |
| Widget-heavy UI, lists, keyboards | LVGL | Partial double buffers in DMA RAM | Lock around every `lv_*` call made outside the LVGL task; signal flush-ready from the transfer-done callback (v) |
| Any LilyGO board, first day | The maker's example or factory firmware, then the library above that fits the panel | As the example does it | Run the vendor example before your code and keep it for later triage; copy its pin map, power-enable pin and IDE settings (Practice 15) (d) |
| LilyGO T-Deck, T-Watch, T-LoRa-Pager, T-Vibe | LilyGoLib (Arduino, MIT) | LVGL through the library's port | One library for the board's display, touch, power chip and radios; its examples build in CI (d) |
| LilyGO ESP32-P4 and C5 boards (MIPI-DSI panels) | `lilygo_device_driver` + `esp_lcd` + LVGL 9 | ESP-IDF 5.5 only, C++, GPL-3.0 | No Arduino path from the maker; outside this guide's scope, but its `screen_lvgl` bring-up ladder is worth copying (Practice 15) (d) |
| M5Stack Core/Core2/CoreS3, StickC, AtomS3, Dial, Cardputer, Tab5 | M5Unified + M5GFX (MIT, LovyanGFX inside; Arduino and ESP-IDF) | M5GFX sprite push | One include for display, touch, buttons, power, IMU and RTC across the range; the per-device libraries are deprecated; esp-bsp covers six of them on ESP-IDF (Practice 15) (d) |
| Waveshare ESP32-S3/C6 Touch LCD and AMOLED boards | The board repo's examples: esp_lcd + LVGL 9 on ESP-IDF, Arduino_GFX or LVGL on a pinned Arduino core | As the example does it | One repo per board with ready-to-flash packages, factory firmware source, schematic and a managed component; Waveshare has 33 variants in arduino-esp32 3.3.12 (Practice 15) (d) |
| Espressif dev kits, ESP-BOX, M5Stack boards, or your own st7789/ili9341/gc9a01 panel, on ESP-IDF | esp-bsp with `esp_lvgl_port` (Apache-2.0, ESP-IDF 5.2 to 6.1) | LVGL through the port | One API across 30 BSPs; the Generic BSP sets panel and touch controller from `menuconfig`; the display example builds for 21 boards (Practice 15) (d) |
| Adafruit Feather TFT, QT Py, Metro, Qualia RGB-666 | Adafruit_GFX + the controller's Adafruit driver (BSD/MIT), or Arduino_GFX | `drawRGBBitmap` of a 16-bit buffer | Board definitions in arduino-esp32; the learn guide is the vendor example; Qualia drives parallel RGB panels, not SPI (Practice 15) (d) |
| Seeed XIAO + Round Display | Seeed_Arduino_RoundDisplay: LVGL on TFT_eSPI or Arduino_GFX (MIT) | LVGL flush | Run `HardTest` first; needs the TFT_eSPI `Setup66` entry and an `lv_conf.h` copy (Practice 15) (d) |
| DFRobot FireBeetle 2 + DFRobot display modules | DFRobot_GDL (MIT) | GDL's Adafruit-GFX-style API | DFRobot's own LCD, e-ink and mono modules; FireBeetle 2 S3/C6/C5/P4 variants are in arduino-esp32 (Practice 15) (d) |
| Cheap Yellow Display (ESP32-2432S028R: ILI9341 240x320 SPI, XPT2046 resistive touch, classic ESP32, no PSRAM) | TFT_eSPI with the community `User_Setup.h`, or esp32-smartdisplay for LVGL 9 under PlatformIO | `pushSprite` of part-screen sprites; a full 240x320 frame (150 KB) does not fit beside WiFi in 320 KB of internal RAM | Identify which of the three `2432S028` boards you have first; touch and SD compete with the panel for the two hardware SPI buses (Practice 15) (d) |
| Other Sunton boards (1.9" S3, 2.4", 3.2", 3.5", 4.3" to 7" RGB, round C3) | esp32-smartdisplay + platformio-espressif32-sunton board definitions | LVGL flush through `esp_lcd` | One library and one `platformio.ini` per board; the 4.3" to 7" boards are parallel RGB on an S3 with PSRAM, a different class from the SPI ones (Practice 15) (d) |

## Pre-flight checklist

- [ ] **(d) Vendor example ran first on this exact board** (panel, touch, backlight), its commit and IDE settings recorded, and the bring-up ladder kept behind a console command (Practice 15).
- [ ] **(s) PSRAM really works:** `memory_type = qio_opi` (or whatever your module needs); `ESP.getPsramSize()` > 0 logged at boot; the sprite pointer checked with `esp_ptr_external_ram()`.
- [ ] **(s) `createSprite` return value checked**, with a clear failure message instead of a null-pointer crash loop.
- [ ] **(s) The right push call for the buffer's byte order:** `draw16bitBeRGBBitmap`/`…R1` for a TFT_eSprite buffer; `pushSprite` only when TFT_eSPI owns the panel.
- [ ] **(m) Push cost measured once** for your panel and resolution, and the frame budget planned around it.
- [ ] **(m) Redraw on change:** a frame key over visible state at displayed resolution; input still polled every pass.
- [ ] **(v + m) No `loadFont`/`unloadFont` inside `draw()`:** load fonts once at boot, or at worst once per font per frame.
- [ ] **(v) Fonts as PROGMEM arrays, with a licence you may redistribute** (OFL alternatives to Agency FB).
- [ ] **(v) Grey ramp generated once**, with fixed roles (text vs surfaces), and a black background unless there's a reason not to.
- [ ] **(s) Every anti-aliased call given the real background colour.**
- [ ] **(m) Expensive primitives (`drawWideLine`, `drawSpot`, `drawWedgeLine`) kept to short shapes;** each draw section profiled once.
- [ ] **(v + m) No network or slow-sensor I/O in the render loop:** a fetch task on core 0, a mutex around shared state, a render-side snapshot, and no lock held while drawing.
- [ ] **(m) One timestamp per loop pass, passed into handlers;** signed comparisons for stamps written by another task.
- [ ] **(v + m) History kept in a ring buffer with timestamps;** graphs drawn against time.
- [ ] **(m) Graph lines drawn through the samples, not resampled per column;** the scale rises at once and eases down; a square-root axis for spiky data; per-frame scratch in PSRAM.
- [ ] **(m) Touch: bus errors keep the previous state;** tap and long-press come from a state machine.
- [ ] **(s) Tap positions mapped with the frame push's rotation** and checked on the board; destructive actions behind an on-screen confirm that a resting finger can't complete.
- [ ] **(s) Always-on LCD:** the backlight goes off when nobody needs it, and a nightly snow window runs that any touch ends (Practice 13).
- [ ] **(m) Layout maths unit-tested on the host;** text widths checked with freetype before flashing.
- [ ] **(v) Brightness set at boot, below maximum,** with user steps if there's an input.
- [ ] **(m) Perf line logged** (passes drawn / passes run, render, push, heap, min heap), and checked against wall time.
- [ ] **(s) Library versions pinned** in `lib_deps` (the font cache and the R1 push depend on internals).

## Common mistakes to avoid

**Reloading smooth fonts inside the frame (v).** It costs about 665 µs and seven mallocs per load on an S3 (m). Volos does it 3–11 times per frame in every smooth-font sketch sampled, and inside `for` loops in three of them ([Weather L244-L251](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L244-L251)).

**Redrawing and pushing every `loop()` (v).** On a QSPI panel the push alone is about 44 ms (m). Redrawing identical frames burns a core and adds latency to everything else in `loop()`.

**Fetching over HTTP(S) between frames (v).** serverMonitor's two GETs and Weather's HTTPS fetch freeze the UI for as long as the network takes ([serverMonitor L257-L317](https://github.com/VolosR/serverMonitor/blob/869786e46efe5d8f1203466b1c06d17742590054/175Amoled/175Amoled.ino#L257-L317)). Move the fetch to a task.

**Assuming `setAttribute(PSRAM_ENABLE, true)` or `psramFound()` means what it says on core 3.x (s).** The first does nothing, and the second is always true on the prebuilt S3 libraries. Check the pointer and the PSRAM size instead.

**Rotating a 16-bit sprite with `setRotation` (s).** It's ignored for anything but 1-bit sprites. Reverse the buffer, or rotate on output.

**Pushing a TFT_eSprite buffer with a little-endian bitmap call (s).** The colours come out byte-swapped. Use the `Be` variants.

**Partial-window updates on an untested QSPI panel (s).** The driver sends CASET/RASET, but whether the AXS15231B honours them reliably over QSPI is unverified. Measure, or push full frames.

**Unsigned elapsed-time comparisons across tasks, and a second `millis()` inside the frame (m).** Both produced real bugs in UI-mon: a "NO DATA" flash and a double page skip.

**Treating an I2C error as "finger lifted" (m).** It turns long-presses into taps.

**Resampling a scrolling graph at fixed pixel columns (m).** When the samples don't line up with the columns, every scroll step changes a spike's drawn height, and it "throbs". Draw through the samples.

**Letting one spike set the scale (m).** The rest of the graph goes flat, and everything jumps when the spike scrolls off. Ease the scale, and compress the axis.

**Per-frame scratch arrays in internal RAM (m).** About 6 KB of statics cost UI-mon 16 KB of minimum free heap next to two TLS sessions. Allocate them once in PSRAM.

**A static layout on an always-on LCD around the clock (s).** ESPHome warns that it can burn in after a few years. Turn the backlight off when idle, and run a nightly snow window.

**Animations stepped per frame (v).** Once you redraw on change, or the load varies, the speed varies with them. Use elapsed time.

**`String` concatenation in the draw path (v).** For example `"MIN:" + String(minT)` every frame ([Weather L222-L223](https://github.com/VolosR/tDisplayS3WeatherStation/blob/14903c119a64d876555f3585a92c7fffd6f59f8d/WeatherTDisplayS3/WeatherTDisplayS3.ino#L222-L223)), or `String(value).c_str()` on every LVGL pass ([Knob18Meters L357-L369](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/KnobRGBControl.ino#L357-L369)). Format into a fixed `char[]` with `snprintf`, and only when the value changes, as meterClock does ([Clock.ino L233-L246](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/Clock.ino#L233-L246)).

**Committing API keys and WiFi passwords (v).** Several sampled sketches carry real-looking keys or credentials in source ([rssiMonitor L7-L8](https://github.com/VolosR/rssiMonitor/blob/b31d87c50d947d3ef918edf7dfd393b8eb14a12b/AmoledPLUS/AmoledPLUS.ino#L7-L8)). Keep them in a gitignored header, as the WiFi guide's Practice 6 says.

**Signalling LVGL flush-ready before the transfer finishes (v).** meterClock's vendor port calls `lv_disp_flush_ready()` right after starting the bitmap transfer, with no transfer-done callback ([bsp_lvgl_port.cpp L42-L53](https://github.com/VolosR/meterClock/blob/6883cd970032ac1eabf9e9b81044e826e114021b/Clock/bsp_lvgl_port.cpp#L42-L53)). Knob18Meters signals from `on_color_trans_done` instead ([lcd_bsp.c L315-L319](https://github.com/VolosR/Knob18Meters/blob/c238ebe87949078f29a81c503b7b67cfc05b45fc/KnobRGBControl/lcd_bsp.c#L315-L319)).

## Conclusion

Volos's dashboards are a style guide more than an architecture guide. The look holds up, and it is cheap to reproduce:
- A black background and a 13-step generated grey ramp.
- One dim track and one bright value colour per metric.
- Anti-aliased arcs and chips that always know their background.
- A condensed smooth-font size ladder.
- One full-screen sprite pushed in one go.

The engineering underneath is demo-grade. It redraws every loop, reloads fonts every frame, fetches over HTTP between frames, and checks no allocations. On a small SPI LCD that hardly matters. On a 480x320 QSPI panel, where a full push alone costs about 44 ms, it decides whether the device feels instant or sluggish.

Three changes, all measured on hardware, fix it without changing a pixel:
1. **Redraw on change**, keyed on the visible state.
2. **Parse each font once.**
3. **Move every fetch onto a core-0 task** and snapshot shared state under a mutex.

Two smaller rules prevent the bugs that showed up next: one timestamp per frame with signed cross-task comparisons, and touch reads that tolerate bus errors.

What remains open:
- **AXS15231B partial windows.** Whether they work over QSPI would decide whether region updates (spectrum24's approach) can cut the push cost too. That needs a hardware test.
- **Higher clocks and overlapped transfers.** The 44 ms push might shrink with a higher QSPI clock than the driver's 32 MHz default, or with transfers that overlap the second, unused DMA buffer. Both are untested.
- **Touch mapping and burn-in.** The AXS15231B tap-to-screen mapping in Practice 9 is derived from source and still needs a check on each board. Nightly snow (Practice 13) is ESPHome's practice. Its cost is measured, but how much it helps a given IPS panel is not.
- **Volos's own reasoning.** This guide is built from Volos's code, not his videos. A transcript pass, like the one the WiFi guide did for Ohio IoT, could add his stated reasons for the style choices.

## Sources

**Volos Projects repositories (GitHub `VolosR`, pinned commits)**
- serverMonitor (`869786e`): https://github.com/VolosR/serverMonitor
- spectrum24 (`44235b6`): https://github.com/VolosR/spectrum24
- tDisplayS3WeatherStation (`14903c1`): https://github.com/VolosR/tDisplayS3WeatherStation
- TDisplayDashboard (`2ad24c5`): https://github.com/VolosR/TDisplayDashboard
- CircularDialAMOLED (`0a43abd`): https://github.com/VolosR/CircularDialAMOLED
- TDisplayAmoled (`0891bbe`): https://github.com/VolosR/TDisplayAmoled
- T4AMOLEDui (`0782cc9`): https://github.com/VolosR/T4AMOLEDui
- BoatGauges (`81fc1ab`): https://github.com/VolosR/BoatGauges
- M5Dial (`9b3acad`): https://github.com/VolosR/M5Dial
- desktopGauges (`d7265ff`): https://github.com/VolosR/desktopGauges
- TDisplayS3MeterClock (`8047640`): https://github.com/VolosR/TDisplayS3MeterClock
- Knob18Meters (`c238ebe`): https://github.com/VolosR/Knob18Meters
- meterClock (`6883cd9`): https://github.com/VolosR/meterClock
- rssiMonitor (`b31d87c`): https://github.com/VolosR/rssiMonitor
- WaveShareC6lvglexample (`4af7946`): https://github.com/VolosR/WaveShareC6lvglexample

**Libraries and core, verified in source**
- TFT_eSPI 2.5.43, tag `V2.5.43` (`6ae4c97c5a07bd64fce8993e9cfa95d9a81e7c81`): https://github.com/Bodmer/TFT_eSPI. The PlatformIO registry package is `cbf06d7`.
- GFX Library for Arduino 1.6.8, tag `v1.6.8` (`2685a776495be1f9eaf8c572cf876469bcc56585`): https://github.com/moononournation/Arduino_GFX
- arduino-esp32 3.3.12 (`94afccf35fb1e401facddbcf9e13bcf7c76a31d8`): https://github.com/espressif/arduino-esp32
- pioarduino platform 55.03.312-1: https://github.com/pioarduino/platform-espressif32. The `framework-arduinoespressif32-libs` sdkconfig and `pioarduino-build.py` were read locally.
- arduino-esp32 2.x → 3.0 migration guide (LEDC API): https://docs.espressif.com/projects/arduino-esp32/en/latest/migration_guides/2.x_to_3.0.html

**Other projects, verified in source**
- ESPHome LVGL cookbook, "Prevent burn-in of LCD" and "Turn off screen when idle" (checked 2026-10-27): https://esphome.io/cookbook/lvgl/#prevent-burn-in-of-lcd
- ESPHome `components/lvgl` at commit `4ea26ed65fefaf6ec9d1347285253801db096ee5` (the `release` branch on 2026-10-27): https://github.com/esphome/esphome/tree/4ea26ed65fefaf6ec9d1347285253801db096ee5/esphome/components/lvgl
- Espressif esp-iot-solution `esp_lcd_axs15231b` at commit `35b831cfa84d132d66cb88f7b6f131632ed4f726` (touch report layout): https://github.com/espressif/esp-iot-solution/tree/35b831cfa84d132d66cb88f7b6f131632ed4f726/components/display/lcd/esp_lcd_axs15231b

**Vendor repositories (pinned commits, read 2026-11-03; verification table in `research_notes/ESP32 GUI best practices/manufacturer_repos.md`)**
- T-Display-S3 (`1cc41eb`, MIT): https://github.com/Xinyuan-LilyGO/T-Display-S3/blob/1cc41eb1c76b2f3215130a3dd64e7138ce00b482/README.md
- LilyGo-AMOLED-Series (`e17360c`, MIT): https://github.com/Xinyuan-LilyGO/LilyGo-AMOLED-Series/blob/e17360cecd7ed9085463b981581172e53dfa1740/README.MD
- LilyGoLib (`f691eae`, MIT): https://github.com/Xinyuan-LilyGO/LilyGoLib/tree/f691eae96763c041270cca92ac8b16494d3852da
- LilyGo-Display-IDF (`b1a1cc5`, MIT): https://github.com/Xinyuan-LilyGO/LilyGo-Display-IDF/tree/b1a1cc54994bf1b417e3bb30c437bbe1036bff7f
- lilygo_device_driver (`be01e7d`, GPL-3.0): https://github.com/Xinyuan-LilyGO/lilygo_device_driver/blob/be01e7d1c3f8b2669f4be88c806f08044cd3af76/Kconfig
- lilygo_device_driver_example (`58e8af7`, GPL-3.0): https://github.com/Xinyuan-LilyGO/lilygo_device_driver_example/blob/58e8af7e28f64e1009749a5a0f8277a9d28ceae8/main/examples/screen_lvgl/main.cpp
- LILYGO-Spark (`c606de1`): https://github.com/Xinyuan-LilyGO/LILYGO-Spark/tree/c606de141cfcb523cece884c5f12ece297541c78
- TFT_eSPI issue 3329 (S3 parallel driver on cores above 2.0.14; open): https://github.com/Bodmer/TFT_eSPI/issues/3329
- M5Unified (`44952cb`, MIT): https://github.com/m5stack/M5Unified/tree/44952cb8e4ac88bf04ad23b9dfd6f4b05c788348; M5GFX (`7cb26b4`, MIT): https://github.com/m5stack/M5GFX/tree/7cb26b44ab31bb41a0a597196dd2c6d868869a21
- espressif/esp-bsp (`67f41a1`, Apache-2.0): https://github.com/espressif/esp-bsp/tree/67f41a169401d1f23e827188dd08fb351cb0febe
- Waveshare ESP32-S3-Touch-AMOLED-2.06 (`30f3b23`, Apache-2.0): https://github.com/waveshareteam/ESP32-S3-Touch-AMOLED-2.06/tree/30f3b23b3d4bb38d32f7d0cddffb66759668a855; ESP32-P4-Platform Arduino guide (`6f78fa8`): https://github.com/waveshareteam/ESP32-P4-Platform/blob/6f78fa810ec505048c1941e3d09cefc9f29129bd/examples/arduino/README.md; ESP32-display-support (`c784f6c`): https://github.com/waveshareteam/ESP32-display-support/tree/c784f6cc45b7fa446cef759ff862586e5665d786
- Adafruit-GFX-Library (`95e0b5c`, BSD): https://github.com/adafruit/Adafruit-GFX-Library/tree/95e0b5c16ee47153a08b93727fc4d7d83b91bd77
- Seeed_Arduino_RoundDisplay (`e811877`, MIT): https://github.com/Seeed-Studio/Seeed_Arduino_RoundDisplay/tree/e811877f5b150981a481c39abd9c7ee0a029cd1c
- DFRobot_GDL (`bf7d0c4`, MIT): https://github.com/DFRobot/DFRobot_GDL/tree/bf7d0c40d630abf93bb9b8d21d49f4eda557072d
- arduino-esp32 3.3.12 `variants/` (`94afccf`): https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/variants
- platformio/platform-espressif32 v8.0.0 (2026-10-19): https://github.com/platformio/platform-espressif32/releases/tag/v8.0.0
- witnessmenow/ESP32-Cheap-Yellow-Display (`0564a14`, MIT): https://github.com/witnessmenow/ESP32-Cheap-Yellow-Display/tree/0564a140c76de76ef34a8b7115044e7c6c852695 (`cyd.md`, `TROUBLESHOOTING.md`, `PINS.md`, `SETUP.md`, `Examples/Basics`)
- rzeldent/esp32-smartdisplay (`38e9eba`, GPL-3.0): https://github.com/rzeldent/esp32-smartdisplay/tree/38e9ebabe3e4044159c4e95192d432607ed70588; platformio-espressif32-sunton (`e49cbfe`, GPL-3.0): https://github.com/rzeldent/platformio-espressif32-sunton/blob/e49cbfed45800d22e3d38c3dfd7b4a1e5a3b3e47/README.md

**Field project**
- UI-mon (Guition JC3248W535, 2026-10-14/15, graph, touch and confirm work 2026-10-26/27): a private field project. Measurements and code references are in `research_notes/ESP32 GUI best practices/uimon_field_notes.md`.

**Research notes (this folder)**
- `research_notes/ESP32 GUI best practices/volos_repos.md`: the 15-repo survey, with 289 permalinks.
- `research_notes/ESP32 GUI best practices/library_source_reference.md`: the TFT_eSPI / Arduino_GFX / core verification, 11 items.
- `research_notes/ESP32 GUI best practices/uimon_field_notes.md`: UI-mon architecture, measured costs, and the bugs found.
- `research_notes/ESP32 GUI best practices/manufacturer_repos.md`: verification of a third-party manufacturer directory (34 repositories), the bring-up repositories for the Cheap Yellow Display family, and what each maker's repositories say about display bring-up.
