# Reconciliation of the round-2 adversarial review (2026-11-06)

Second round over the same four guides, this time aimed at the text changed since 2026-11-03: the 37 round-1 fixes and the material added on 2026-11-04 and 2026-11-06 (debugging Practices 12 and 13; the power guide's TP4065, ADC, dropout and sleep-budget passages and its revised reference code; the inventory's `Serial`, ADC, I2C, partition, eFuse and strapping bullets; the camera guide's 0x105, SDMMC and grab-mode passages). Both reviewers received `brief.md`, a map of changed line numbers, and line-numbered copies of the five documents. Codex (`codex_findings_raw.md`, fresh thread, 3 min 41 s) returned 4 high, 10 medium and 4 low findings. Antigravity/Gemini (`antigravity_findings_raw.md`, 445 s) returned 4 high, 11 medium and 3 low; its first attempt overran the model's output limit and returned nothing, so the brief gained a hard output budget and the run was repeated.

Every finding was checked against the guide text and, where it concerns a library, chip or document, against the pinned source: arduino-esp32 2.0.14 `esp32-hal-adc.c` and `sdkconfig` (S3), 3.3.12 `esp32-hal-adc.c`, `SD_MMC.h`, `SD_MMC.cpp`, `HWCDC.cpp` and `esp32-hal-periman.h`, ESP-IDF 4.4.6 `sdkconfig.rename`, the Sleep Modes, Fatal Errors and JTAG tips pages, esp32-camera `281d951` (`esp_camera.h`, `cam_hal.c`, `camera_probe()`), the ESP32-C6 and ESP32-S3-WROOM-1 datasheets, and the `platform-espressif32` board definitions. Nothing was built or flashed.

Ranks are mine. "Both" means the two reviewers found it independently.

## Accepted and fixed

| # | Finding | Reviewer | Verdict | Change made |
|---|---|---|---|---|
| 1 | `usbHostReading()` does not make an unbounded `Serial.flush()` safe: `availableForWrite() > 0` is true whenever the ring is not full, `flush()` waits for empty, and a host can stop reading between the check and the call | Both (Codex HIGH-1, Gemini HIGH-1) | Correct; Gemini's reading of `HWCDC.cpp` matches round 1's | Power guide: `flush()` removed from the shutdown path, replaced by a 100 ms delay; Practice 4 and the mistakes row say why |
| 2 | The BOOT-release wait has no bound, so a stuck button keeps a flat cell awake | Both (Codex HIGH-3, Gemini HIGH-3) | Correct | `bootCheck()` waits at most 5 s, then re-arms the timer alone; step 9 says so |
| 3 | After an `ext0` wake the pad is still RTC IO; `digitalRead()` is not the right read | Both (Codex MEDIUM-1, Gemini HIGH-3) | Correct per the IDF 4.4.6 Sleep Modes page ("reconfigure it using `rtc_gpio_deinit`") | Code reads `rtc_gpio_get_level()`, `driver/rtc_io.h` included; step 9 names both options |
| 4 | Four 15 s samples are not "one minute", and the pre-boundary short interval can make it 31 s | Both (Codex MEDIUM-2, Gemini MEDIUM-6) | Correct | Debounce by elapsed `millis()`; step 1 and the checklist reworded |
| 5 | The sampler can write the same boundary twice (a 15 s delay can wake at +14 s) and reads the clock flag before the delay | Gemini MEDIUM-6 | Correct on both counts; the text promised deduplication the code did not do | `lastBoundary` added; `clock` re-read after the delay |
| 6 | "Charge with the load off" does not change the programmed current | Codex HIGH-4 | Correct | Practice 1 reworded: fit a suitable cell or change the resistor; load off is a thermal measure only |
| 7 | "Reports 0 V from the moment Wi-Fi comes up" is the classic-ESP32 case; the S3 fails intermittently | Both (Codex MEDIUM-6, Gemini MEDIUM-7) | Correct | Power guide and inventory reworded per chip |
| 8 | What the millivolt call returns on failure: 3.3.12 returns 0 after `adc_oneshot_get_calibrated_result` fails; 2.0.14 runs the zero count through calibration and returns the intercept; both log at error level, which `CORE_DEBUG_LEVEL=0` compiles out | Gemini MEDIUM-7 | Confirmed in both `esp32-hal-adc.c` files | Power guide Practice 2 sentence |
| 9 | "Good to about a percent" is one board's observation, not a specification | Codex MEDIUM-7 | Correct | Retagged (f) with the scope stated |
| 10 | `SD_MMC` is declared only under `SOC_SDMMC_HOST_SUPPORTED`, so the inventory sketch fails to compile on S2, C3, C6, C5 | Both (Codex MEDIUM-3, Gemini HIGH-2) | Confirmed in 3.3.12 `SD_MMC.h` | Probe wrapped in `#ifdef SOC_SDMMC_HOST_SUPPORTED` |
| 11 | "`setPins()` exists only under `SOC_SDMMC_USE_GPIO_MATRIX`" is false: it exists on the classic ESP32 and checks the fixed slot-1 pins | Both (Codex MEDIUM-3, Gemini MEDIUM-8) | Confirmed in 3.3.12 `SD_MMC.cpp` (`#elif CONFIG_IDF_TARGET_ESP32` branch) | Camera guide Practice 4 reworded; tag per that guide's legend (e) |
| 12 | A debugger attached before the fault gets the panic: `CONFIG_ESP32S3_DEBUG_OCDAWARE=y` in the 2.0.14 sdkconfig | Codex MEDIUM-8 | Confirmed in the sdkconfig and the IDF Fatal Errors page | Practice 13 reworded; mistakes row replaced |
| 13 | One GDB watchpoint works; FreeRTOS takes the last one, so only a second GDB watchpoint conflicts | Gemini MEDIUM-13 | Correct reading of the tips page | Practice 13 sentence |
| 14 | A pending image is neither confirmed nor reverted until a reset; the text implied an outage reverts it | Codex MEDIUM-10 | Correct | Practice 12 gives the self-test a deadline and names `esp_ota_mark_app_invalid_rollback_and_reboot()` |
| 15 | A pool-accepted share is not a test "the firmware can pass on its own" | Gemini HIGH-4 | Correct; the paragraph contradicted itself | Practice 12: local self-test first, the share as the optional stronger test with its cost stated |
| 16 | Rollback needs a bootable image in the other slot | Codex LOW-1 | Correct | Practice 12 sentence and a bench-the-cycle instruction |
| 17 | `CONFIG_APP_ROLLBACK_ENABLE` is the legacy alias of `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`; the state machine lives in the bootloader, which OTA never rewrites | Gemini MEDIUM-12 | Confirmed in 4.4.6 `sdkconfig.rename`; the bootloader point is correct reasoning | Practice 12 sentence; check `ESP_OTA_IMG_PENDING_VERIFY` once after the first OTA |
| 18 | The confirm call reads `otadata` from flash on every call; guard it | Gemini LOW-16 | Correct | Snippet guarded with a static flag |
| 19 | A missing RTC snapshot does not by itself prove power loss, given the new clear-after-read rule | Codex MEDIUM-9 | Correct, a contradiction within one sentence | Practice 1 sentence |
| 20 | The SHA yield snippet's comment promises a reload the code does not show | Gemini MEDIUM-5 | Correct as a reading hazard | The per-nonce comment now says what the step loads and why it is per nonce |
| 21 | Discarding one frame is not enough with two buffers | Codex MEDIUM-4 | Correct | Camera guide: discard `fb_count` frames or check the timestamp |
| 22 | `0x106` also covers a sensor that answered but was not recognised | Codex MEDIUM-5 | Confirmed in `camera_probe()` at `281d951` (the `CAMERA_NONE` test follows the detect loop) | Practice 6 sentence; the `Camera PID=` log line tells the cases apart |
| 23 | The single-buffer capture starts when the buffer is free, not on `esp_camera_fb_get()` | Gemini MEDIUM-10 (part) | Correct clarification | Practice 2 sentence |
| 24 | The I2C pre-check reads the lines before the weak pull-ups can raise them, discards the values it prints, and `pinMode()` on a pin the running `Wire` owns detaches it on 3.x | Gemini MEDIUM-11 | Correct | 50 µs settle, levels stored, comment on bus ownership |
| 25 | The line-high check does not establish adequate pull-ups | Codex LOW-2 | Correct | Called a held-low check in the text |
| 26 | GPIO19/20 do appear in the after-setup GPIO table as `USB_DM`/`USB_DP` once `Serial` has begun | Gemini MEDIUM-14 | Confirmed in 3.3.12 `HWCDC.cpp` (`perimanSetPinBus`) and `esp32-hal-periman.h` | Inventory Practice 2 corrected |
| 27 | S3 GPIO3 is ignored at reset unless `EFUSE_STRAP_JTAG_SEL` is burned | Gemini MEDIUM-9 (part) | Confirmed in the WROOM-1 datasheet Table 4-5 | Practice 3 wording |
| 28 | The 1.8 V hazard runs the other way too (GPIO45 low on an unburned 1.8 V design puts 3.3 V on the memory), and GPIO47/48 are in the 1.8 V domain on `N16R16VA` | Gemini MEDIUM-15 (part) | Correct direction; the datasheet footnote supports the GPIO47/48 point | Practice 3 wording |
| 29 | Octal-SPI pin ranges differ between guides (chip 33–37, WROOM-1 pads 35–37) | Gemini LOW-18 | Correct | Inventory says both |
| 30 | OpenOCD and the board definitions were cited without pins, and the guide's own platform is `platformio/platform-espressif32`, not pioarduino | Both (Codex LOW-3, Gemini LOW-17) | Correct | Pinned to `394930a` (openocd-esp32) and `f6ec392` (stock platform), pioarduino `f767496` kept as a cross-check |
| 31 | `pinMode(PANEL_EN, INPUT)` on a normal boot floats the supply enable until the display driver runs | Gemini HIGH-3 (part) | Correct as a caveat; on this board the driver takes the pin moments later | Step 9 says when that is acceptable and what to do otherwise |

## Rejected, with the reason

| Finding | Reviewer | Why rejected |
|---|---|---|
| On the ESP32-C6, GPIO15 is ROM printing and GPIO4 (`MTMS`) is the JTAG source | Gemini MEDIUM-9 (part) | Wrong. The C6 datasheet's strapping section, read twice today: GPIO8 and GPIO9 boot mode, GPIO8 ROM printing, GPIO15 JTAG signal source (with `EFUSE_DIS_PAD_JTAG`, `EFUSE_DIS_USB_JTAG`, `EFUSE_JTAG_SEL_ENABLE`), `MTMS`/`MTDI` (GPIO4/5) SDIO clock edges. The guide stands |
| `jpeg_buffer_size` does not exist in `camera_config_t` | Gemini MEDIUM-10 (part) | Wrong. `esp_camera.h` line 159 at `281d951` declares it ("Set to 0 to use the default size") and `cam_hal.c` lines 615–619 use it before falling back to `width * height / 5` |
| V-suffix modules are factory-burned with `VDD_SPI_FORCE=1`, `VDD_SPI_TIEH=0` | Gemini MEDIUM-15 (part) | Not verifiable today: the WROOM-1 datasheet only says the rail "is 1.8 V" for `N16R16VA`, and the S3 series datasheet's HTML edition did not render the section. The guide keeps "read `espefuse.py summary`" rather than assert the burn |
| `vTaskSuspend` can deadlock the shutdown | Codex HIGH-2 | Same as round 1: correct as a limitation, already stated in step 3 with the stricter cooperative form; the code records what ran |

## Confirmed correct by the reviewers

Both: the `verifyRollbackLater()` hook and `initArduino()` confirmation; `esp32s3_disable_wdts()`; the ADC1/ADC2 pin lists and attenuation ranges; the `HardwareSerial.h` binding; the TP4065 pinout and formula (477 mA at 2.2 kΩ); the classic ESP32 SDMMC slot-1 pins; the stock partition slot sizes; the 0x105/0x106 history across driver tags; no private names or paths. Gemini additionally: `esp_core_dump_image_get()` on an erased partition, `esp_task_wdt_reconfigure()`, the `Wire` 50 ms timeout, the MAC byte order and revision format, the Bluetooth-Classic and camera capability macros.

## Limits of this review

Text review. The power guide's reference code now carries five changes since it last ran on hardware (guard before clock; hold released after the check; bounded RTC-level wait for BOOT; elapsed-time debounce with boundary deduplication; no flush before sleep), and the debugging guide's rollback snippet has not been run at all. Both are marked (i) in the guides. The reviewers' agreement on the flush, the wait and the SDMMC guard was checked against the sources, not taken on trust.
