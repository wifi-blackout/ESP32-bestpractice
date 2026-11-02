# UI-mon field notes (source project for the GUI guide and the WiFi additions)

Project: UI-mon, a private, always-on router WAN monitor.
- Board: Guition JC3248W535 (XH-S3E): ESP32-S3 N16R8, 16 MB QIO flash, 8 MB octal PSRAM.
- Panel: AXS15231B, 320x480 over QSPI. Capacitive touch on I2C 0x3B.
- Toolchain: pioarduino platform 55.03.312-1, so arduino-esp32 core 3.3.12 (IDF 5.5).
- Libraries: GFX Library for Arduino 1.6.8, TFT_eSPI 2.5.43, ArduinoJson 7.4.3.
- Measured on the device 2026-10-14 (demo build) and 2026-10-15 (live build against a LAN router).
- Serial capture runs at 115200 baud. A `[ui-mon] … loops drawn, render … us, push … us | heap …` line is printed every 10 s (`PERF_LOG_MS`).

## Architecture
- **Core 1, Arduino `loop()`:** about 10 fps (`FRAME_MS` 100).
  - Snapshots shared state under a FreeRTOS mutex.
  - Handles touch, works out a frame key, and renders and pushes only when the key changes.
- **Core 0, `xTaskCreatePinnedToCore(poll_task, …, 16 KB stack, core 0)`:** polls the router's API over HTTPS keep-alive at least 1–2 s apart, round-robin over sites.
- **Rendering:** TFT_eSPI is used **only** as an in-memory sprite and smooth-font renderer; `tft.init()` is never called.
  - Build flags: `USER_SETUP_LOADED`, a dummy `ST7796_DRIVER`, all pins -1, `SMOOTH_FONT`.
  - The 480x320 16-bit sprite (307,200 bytes) lives in PSRAM: `setAttribute(PSRAM_ENABLE, true)`.
- **Panel:** driven by Arduino_GFX.
  - `Arduino_ESP32QSPI(45, 47, 21, 48, 40, 39)` + `Arduino_AXS15231B(bus, GFX_NOT_DEFINED, 0, false, 320, 480, 0,0,0,0, axs15231b_320480_type1_init_operations, sizeof(...))`.
  - Arduino_GFX ≥1.6.1 needs that init table passed explicitly (GFX issue #803; reported by the community, confirmed working here).
- **Push:** `panel->draw16bitBeRGBBitmapR1(0, 0, frame, 480, 320)`. It writes the landscape sprite into the portrait panel, rotating while it streams.
  - The panel has no usable partial-window update or hardware rotation (community reports for the JC3248W535), so every frame is pushed full-screen.
- **Flip 180°:** `TFT_eSprite::setRotation()` does nothing for 16-bit sprites (it only applies to 1-bit). So a 180° flip is done with `std::reverse(frame, frame + W*H)` before the push.
- **Backlight:** GPIO 1, `ledcAttach(1, 5000, 8)` + `ledcWrite` (core 3.x LEDC API).

## Measured costs (ESP32-S3 at 240 MHz, sprite in PSRAM)
| Item | Cost | Notes |
|---|---|---|
| Full-frame push 480x320 via `draw16bitBeRGBBitmapR1` | **~44 ms** | Constant across builds (43.9–45.1 ms). Caps the full-frame rate at about 22 fps. |
| `loadFont()` of a PROGMEM .vlw (Saira Condensed 14–40 px) | **~665 µs per call** | Re-parses the glyph table every time. |
| Font switches per frame (draw order not grouped) | ~17 | 17 × 665 µs ≈ 11 ms per frame. |
| Text into PSRAM sprite | **~47 µs per character** | Smooth (anti-aliased) font. |
| Full render, demo layout, reloading fonts | 63 ms | Before the font cache. |
| Full render, demo layout, cached fonts | **52.5 ms** | After the font cache (−17%). |
| Full render, live layout (low traffic, 1 site) | 15–23 ms | Graph mostly empty (fewer fill lines and wide lines). |
| Section profile (demo, before cache) | fill 8.4, header 13.5, status 7.8, graph 26.4, gauges 6.3, footer 0.85 ms | The graph (`drawWideLine` per column + vertical fill lines) dominates. |
| Loop iterations drawn, before the frame key | ~90 of ~91 per 10 s | Core 1 ≈ 100% busy (render + push ≈ 107 ms > 100 ms frame). |
| Loop iterations drawn, after the frame key | **~20–39 of ~92–100 per 10 s** | Core 1 ≈ 30% busy; touch still polled at 10 Hz. |
| Free heap, demo build | 256 KB, flat | No WiFi/TLS. |
| Free heap, live build (WiFi + one kept-alive TLS session) | 145 KB (min 140 KB), flat | TLS + WiFi ≈ 110 KB of internal heap. |
| HTTPS GET on a kept-alive TLS socket (LAN router) | **~30 ms typical**, 80 ms for the first request | Occasional spikes of 0.1–1.1 s. |

## Patterns used (with local file refs)

### Frame key: redraw only on change
`src/main.cpp:19-48`. An FNV-1a hash over everything visible:
- site count and index, pinned flag, per-site statuses, message text, WiFi ok, `rssi/10`
- the last-OK poll timestamp and the fail count
- `now/1000` (clock and graph scroll)
- `(now - rotatedAt)/500` (progress bar), only while rotating
- `now/500` while a site is DOWN (blink)
- `now/250` on the splash screen

When the key is unchanged, nothing is rendered or pushed. Touch input is still read every 100 ms.

### Font cache: swap TFT_eSPI's public font members
`src/ui.cpp:27-75`.
- At boot, call `loadFont(array)` for each font, copy out `gFont` (`fontMetrics`) and the `gUnicode`, `gHeight`, `gWidth`, `gxAdvance`, `gdY`, `gdX`, `gBitmap` pointers, then null them on the sprite and set `fontLoaded = false`, so the next `loadFont` doesn't free them.
- To switch fonts, write the members back and set `fs_font = false; fontLoaded = true;`.
- `unloadFont()` is never called. The arrays live for the life of the program, roughly 4 small heap allocations per font.
- This depends on TFT_eSPI internals that happen to be public in 2.5.43.

### Shared state
`src/state.{h,cpp}`.
- One `AppState` holds the sites, each with a 360-sample ring of `{ms, rx, tx}`. All access goes through `state_lock()`/`state_unlock()`.
- The renderer `memcpy`s the one site it shows into a render-side copy (`s_view`), then draws from that copy without the lock.

### Graph against a time axis
`src/ui.cpp:255-345` (2026-10-15 version).
- Samples carry `millis()` stamps. Each screen column maps to a time `tq`, and the series is sampled at that time, so uneven poll spacing doesn't distort the x-axis.
- The y-axis maximum is `nice_max(peak*1.08)`.
- **Superseded 2026-10-26:** both choices caused visible faults. See "Round 2" below.

### Volos-style palette
`src/ui.cpp:78-91`.
- Grey ramp: `color565(c,c,c)` for c = 220 down to 0 in steps of 20, with `grays[12] = color565(14,14,14)`.
- Accents: teal `(0,196,170)`, dim teal `(0,54,50)`, amber `(246,160,36)`, red `(226,52,52)`, navy track `(14,28,44)`.

### Elements
- Status chip: `fillSmoothRoundRect`.
- Gauges: `drawArc(…, 45, 315, track)` then a value arc on top, with smooth=true.
- Graph lines: `drawWideLine` 2 px; end dots `fillSmoothCircle`.
- Thin 3 px accent underline under the title.
- Footer: page dots and a 3 px progress bar.

### Fonts
- Saira Condensed (OFL), standing in for Agency FB, which Volos uses but is licensed and can't be redistributed.
- Converted to `.vlw` PROGMEM headers by `tools/make_vlw.py` (freetype-py).

## Bugs found and fixed (pitfalls for the guide)
1. **`TFT_eSprite::setRotation` is a no-op for 16-bit sprites.**
   - Effect: `FLIP_DISPLAY` did nothing.
   - Fix: reverse the buffer.
2. **Leftover duplicate `ui::render()` after a scripted edit.**
   - Effect: the log read `30/85 loops drawn, render ~200 ms`. The leftover unconditional render ran on every pass, but the average divided all render time by the 30 drawn frames only. It looked like a regression in the font cache.
   - Lesson: sanity-check the perf log against wall time: 30 × 244 ms plus 55 idle passes × at least 100 ms comes to 12.8 s, which can't fit in a 10 s interval. And divide each accumulator by its own pass count.
3. **Rotation timer stamped with `millis()` inside the input handler**, while the loop compared against its earlier `t0`.
   - Effect: `t0 - s_rotatedAt` wrapped (unsigned), and a tap rotated twice. Found in code review.
   - Fix: one timestamp per frame.
4. **Cross-core stamps:** the poll task can stamp `lastOkMs` after the render loop sampled `now`.
   - Effect: `now - lastOkMs > stale` in unsigned maths wrapped and flashed NO DATA. Found in code review.
   - Fix: compare as `(int32_t)(now - stamp) > (int32_t)limit`.
5. **Touch I2C read failure treated as "finger up".**
   - Effect: a single bus glitch mid-hold turned a long-press into a tap.
   - Fix: `touched()` returns -1 on a bus error and `poll()` keeps the previous state.
6. **Long-running task stacks:** the poll task needed a 16 KB stack (TLS + ArduinoJson). Its high-water mark is logged every 60 s.

## WiFi-relevant findings (for the WiFi guide)
- **Ohio IoT wifi_tools pattern used verbatim:** `setHostname` before `mode`, `setAutoReconnect(false)`, `persistent(false)`, `setSleep(false)`, `onEvent` before `begin`, 10 s retry timer.
- **`_first_disconnect` challenged by two independent automated code reviews** (2026-10-15). Both claimed it permanently disables retries.
  - One also claimed the core's one-shot retry is gated on `getAutoReconnect()`.
  - Core 3.3.12 `STA.cpp` disproves both. The `else if (first_connect) { first_connect = false; DoReconnect = true; }` branch comes **before**, and is independent of, the `getAutoReconnect()` branch.
  - If that one-shot retry fails, a second DISCONNECTED re-arms `_should_reconnect`.
- **Keep-alive HTTPS client on the WiFi flag.** The poll task checks `wifi_tools.is_connected` and idles 500 ms while it is false.
  - `HTTPClient::setReuse(true)` + `begin(NetworkClientSecure&, host, port, uri, true)`.
  - ~30 ms per request on the LAN once the session is open.
- **`NetworkClientSecure` handshake timeout:** defaults to 120 s and is separate from `HTTPClient::setConnectTimeout()`.
  - Set `setHandshakeTimeout(8)` (seconds), or a router that is booting stalls the poll task for 2 minutes per attempt.
- **Always read the body (`getString()`) before `end()`, even on non-200.** Core 3.3.12 already clears bytes that are buffered (`HTTPClient::disconnect()`/`connect()`). The rule covers bytes still in flight, which would otherwise be read as the start of the next response.
- **`setInsecure()`** against a LAN device's self-signed certificate removes server authentication; see the WiFi guide's field report for the tradeoff.
- **TLS + WiFi heap cost:** about 110 KB of internal heap (256 KB → 145 KB free); flat over the observed period.
- **`setSleep(false)`:** chosen for an always-on, mains-powered display that polls every 1–2 s, so modem sleep doesn't add latency to each poll.
- **RSSI −74 to −77 dBm** still gave a reliable 2 s poll cadence.

## Round 2 (2026-10-25 to 2026-10-27): cloud remotes, owner feedback on the graph, touch confirm

By then the device showed the local router plus two remote sites from a cloud API, ran a management web page and accepted OTA updates. That meant two TLS sessions (local router and cloud), a web server and the render loop. Logic was moved into a host-tested library (`lib/uimon_core`, PlatformIO `[env:native]` + Unity, 80 tests by 2026-10-27).

### Measured (live build, 2 TLS sessions)
| Item | Value | Notes |
|---|---|---|
| Render, live layout, per-column graph | ~28 ms | |
| Render, live layout, graph drawn through samples | ~33 ms | Push unchanged at ~44 ms |
| Free internal heap (min over the run) | 102 KB (49 KB) | Graph scratch in PSRAM |
| Same, graph scratch as internal statics | min 33 KB | ~6 KB of arrays: 360 × (u32 + 2 floats) + 362 points × 6 B |
| Host test suite | 80 tests, ~4 s | |

### Graph: spikes "throbbed" (owner report, photos)
- **Cause 1:** each column was sampled at its own time. Samples arrived about every 2 s, while the 300 s window scrolls about 0.97 px/s across 290 px. So the column grid slid across the samples, and a spike's drawn height changed every frame.
- **Cause 2:** the outline joined only every third column, so thin needles of fill showed above it.
- **Fix:** `graph_points()` puts one vertex per sample at `x = x1 − round(age × w / window)`, with the age signed and clamped at 0. It adds a point interpolated at the left edge and a hold point at "now". The fill is per column, interpolated along each segment, and the outline is `drawWideLine` per segment.
- **Test:** `test_spike_keeps_its_height_while_scrolling` scrolls 30 s in 1 s steps. It asserts the height is constant and x moves left 0–2 px per step. It was red before the fix and green after.

### Graph: one spike set the scale
- A 230 Mbps spike set the scale to 250 while normal traffic was 1–5 Mbps. The graph was a flat line, then jumped when the spike scrolled off.
- The owner chose "smooth + compressed":
  - `graph_scale_step()` rises at once, decays with a 10 s time constant, and snaps when within 10 %.
  - `graph_height()` is a square-root axis.
  - Labels: the scale at the top, scale/4 at mid-height, and 0.
- The owner asked whether redraws could be avoided by using a log axis. They can't, because the panel needs full frames and the graph scrolls, so the whole frame is redrawn every second anyway. Axis choice is about readability only.

### Large text for the one-time password
- The password and address were first drawn in the header's small font, and the owner couldn't read them.
- Now, while a one-time password is active, the rows below the graph are replaced by the address (26 px font, amber) and the password (40 px).

### Touch confirm for the password reset (2026-10-27)
- The owner asked that the 10 s hold require "a pair of confirmation buttons", and chose "tap both, in order".
- The hold now opens a full-screen confirm with button 1 at x 24–184 and button 2 at x 296–456, both at y 160–256.
  - Tapping 1 turns it teal ("OK"), and 2 turns amber. Then tapping 2 confirms.
  - Tapping 2 first, tapping elsewhere, or waiting 30 s cancels. The hold's release is not a tap.
- Logic: `ResetConfirm`, 8 host tests (order, stray taps, timeout, a tap after the timeout without a `tick()`, `millis()` wrap).
- Tap positions are new: before this, `touched()` only reported a count.
  - Decoding is from Espressif's `esp_lcd_axs15231b` driver: x `((d[2]&0x0F)<<8)|d[3]`, y `((d[4]&0x0F)<<8)|d[5]`.
  - The mapping to the landscape screen is derived from `write16bitBeRGBBitmapR1`: `(x, y) = (panel y, 319 − panel x)`, both axes mirrored when flipped.
  - **Not yet checked on the device.** The firmware logs every confirm-screen tap with its position, so a mirrored axis would show at once.
- Text widths on the confirm screen were measured with freetype-py on the same TTFs and pixel sizes as the `.vlw` fonts, because the device can't be screenshotted. The widest line was 314 px of 480.

### Time zone
- The POSIX TZ string `CST6CDT,M3.2.0,M11.1.0` is US Central with DST, from the second Sunday of March to the first Sunday of November. It's set with `setenv("TZ", …); tzset();`, and the clock and "last refresh" times follow it.

### Anti-burn (2026-10-27; on the panel 2026-10-30)
- The schedule is ESPHome's: hh:05–hh:35 for hh = 2..5 local time. There's a settings toggle (on by default) and a "run for 1 minute" button.
- During a session, every pass sets the backlight to 0 and fills the whole sprite from xorshift32. The frame key includes `now`, so every pass pushes.
- A touch ends the current session and is swallowed. The session pauses during OTA, setup and confirm screens, and doesn't run while the clock is unset.
- Measured 2026-10-30 (one-minute test from the settings page): `100/100 loops drawn, render 17510 us, push 44282 us avg | heap 102 KB, min 48 KB`. Before and after it, the same build drew 15/100 passes. The owner confirmed the brightness came back. Ending a session by touch was not tried on the panel.
