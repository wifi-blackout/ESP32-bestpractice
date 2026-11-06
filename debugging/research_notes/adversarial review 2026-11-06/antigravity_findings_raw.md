<!-- Raw output of Antigravity (agy, gemini-4-argon-high, 445 s, 50 525 input tokens). A first run of the same input without an output budget exceeded the model's output limit and returned nothing; the brief gained a hard budget section for this run. Unedited apart from this header. Line numbers refer to the reviewer's line-numbered copies. -->

### [HIGH-1] `usbHostReading()` guard in `shutdown()` still hangs forever when `tx_ring_buf` is partially full
- Document and location: `02_power_battery.md`, Reference implementation (line 117): `"if (usbHostReading()) Serial.flush();                    // HWCDC::flush() spins until the ring drains; with no host it never would (b)"`
- Claim in the guide: Guarding `Serial.flush()` with `usbHostReading()` (`(bool)Serial && Serial.availableForWrite() > 0`) prevents `HWCDC::flush()` from spinning forever when unplugged.
- Why it is wrong / unsupported / risky: `availableForWrite()` is `> 0` whenever the 256-byte TX ring buffer is *not 100% full* (1–255 bytes queued), whereas `HWCDC::flush()` spins until the ring is *100% empty*. If USB was unplugged with fewer than 256 bytes queued, `usbHostReading()` returns `true` and `Serial.flush()` spins forever on the dying battery before reaching `esp_deep_sleep_start()`.
- Evidence or reasoning: In arduino-esp32 2.0.14 `cores/esp32/HWCDC.cpp`, `availableForWrite()` returns `xRingbufferGetCurFreeSize(tx_ring_buf)`, while `flush()` loops on `while (uxRingbufferGetMaxSize(tx_ring_buf) - xRingbufferGetCurFreeSize(tx_ring_buf))`.
- Suggested fix: Remove `Serial.flush()` from `shutdown()` altogether (or replace it with a bounded `vTaskDelay(pdMS_TO_TICKS(10))`), since `shutdown()` does not even print to `Serial`.

### [HIGH-2] Inventory reference sketch fails to compile on ESP32-S2, C3, C6, and C5 due to unguarded `SD_MMC`
- Document and location: `03_board_inventory.md`, Reference implementation (line 197): `"SD_MMC.setPins(sd_clk, sd_cmd, sd_d0);"`
- Claim in the guide: The reference `inventory()` sketch compiles across the ESP32 family covered in Practice 2 (which guards `SOC_SDMMC_HOST_SUPPORTED` at line 147).
- Why it is wrong / unsupported / risky: `SD_MMC` is only declared when `SOC_SDMMC_HOST_SUPPORTED` is defined (ESP32, ESP32-S3, ESP32-P4). Compiling this sketch for ESP32-S2, ESP32-C3, ESP32-C6, or ESP32-C5 fails with `'SD_MMC' was not declared in this scope`.
- Evidence or reasoning: In arduino-esp32 3.3.12 `libraries/SD_MMC/src/SD_MMC.h`, `class SDMMCFS` and `extern fs::SDMMCFS SD_MMC;` are wrapped in `#ifdef SOC_SDMMC_HOST_SUPPORTED`.
- Suggested fix: Wrap `#include <SD_MMC.h>` and the `if (sd_clk >= 0)` block (lines 195–199) in `#ifdef SOC_SDMMC_HOST_SUPPORTED`.

### [HIGH-3] `bootCheck()` floats `PANEL_EN` on every normal boot, reads `GPIO0` without `rtc_gpio_deinit`, and busy-waits unboundedly
- Document and location: `02_power_battery.md`, Reference implementation (line 129): `"gpio_deep_sleep_hold_dis(); gpio_hold_dis((gpio_num_t)PANEL_EN); pinMode(PANEL_EN, INPUT);"`
- Claim in the guide: `bootCheck()` prevents floating the panel supply enable during wake checks, then releases the hold and sets `pinMode(PANEL_EN, INPUT)` on normal boot, while waiting for `GPIO0` release via `while (digitalRead(0) == LOW) delay(10);`.
- Why it is wrong / unsupported / risky: First, setting `pinMode(PANEL_EN, INPUT)` on every normal boot explicitly floats the AMOLED supply-enable pin until the display driver initializes (contradicting line 65). Second, after an `ext0` wake, `GPIO0` is routed to the RTC IO MUX, and `while (digitalRead(0) == LOW)` has no timeout, draining the depleted battery at full CPU current if `GPIO0` is held low.
- Evidence or reasoning: ESP-IDF 4.4 Sleep Modes documentation (`esp_sleep_enable_ext0_wakeup`) requires calling `rtc_gpio_deinit(gpio_num)` before using an `ext0` wake pin as a digital GPIO; `__digitalRead()` in `esp32-hal-gpio.c` only reads `GPIO.in`.
- Suggested fix: Only release the hold when `rtcLowBattSleep == 0xB0B0B0B0` and keep `PANEL_EN` driven `OUTPUT LOW`. Call `rtc_gpio_deinit(GPIO_NUM_0); pinMode(0, INPUT_PULLUP);` before `digitalRead(0)` and cap the wait loop with a timeout that falls back to timer-only sleep.

### [HIGH-4] Practice 12's pool-share OTA self-test contradicts its "on its own" rule and triggers rollbacks during outages or battery sleep
- Document and location: `01_debugging_crash_capture.md`, Practice 12 (line 149): `"here, the first share accepted by the pool after a boot, which exercises Wi-Fi, TLS, the hasher and the display together. Pick a test the firmware can pass on its own"`
- Claim in the guide: Confirming an OTA image upon the first pool-accepted share is a self-test "the firmware can pass on its own", and reverting on failure is safe.
- Why it is wrong / unsupported / risky: Pool share acceptance requires Wi-Fi, WAN, DNS, a live remote Stratum server, and probabilistic hash discovery—none of which the firmware controls on its own. Combined with the one-reset rule (line 149), a power/internet outage (where `02_power_battery.md` puts the board into deep sleep on battery) or a slow pool before the first accepted share causes the bootloader to abort a healthy image on the next wake or reset.
- Evidence or reasoning: ESP-IDF `bootloader_utility.c` transitions any `ESP_OTA_IMG_PENDING_VERIFY` slot to `ESP_OTA_IMG_ABORTED` on the next reset (including deep-sleep wake).
- Suggested fix: Confirm the OTA image after local subsystems (tasks, display, one known-answer hardware SHA test) initialize, or explicitly warn against coupling `esp_ota_mark_app_valid_cancel_rollback()` to external network services on devices that sleep or lose WAN.

### [MEDIUM-5] Practice 9 SHA lock-yield snippet reloads `SHA_MODE_REG` but leaves `SHA_H_MEM`/`SHA_M_MEM` corrupted
- Document and location: `01_debugging_crash_capture.md`, Reference implementation (line 243): `"REG_WRITE(SHA_MODE_REG, SHA2_256);                    // re-arm after release: the release gates the engine's clock (b),"`
- Claim in the guide: The snippet demonstrates yielding the hardware SHA lock mid-loop by calling `esp_sha_release_hardware()`, delaying 200 µs, calling `esp_sha_acquire_hardware()`, and writing `SHA_MODE_REG`.
- Why it is wrong / unsupported / risky: While the comment on line 244 notes that any midstate in `H`/`M` registers must be reloaded, the code itself only writes `SHA_MODE_REG` before `/* hash one nonce */`. Any reader whose loop preloads midstate or header words outside the per-nonce body will hash corrupted state after the first yield.
- Evidence or reasoning: In ESP-IDF 4.4.6 `components/mbedtls/port/sha/dma/sha.c`, `esp_sha_release_hardware()` calls `periph_module_disable(PERIPH_SHA_MODULE)` (resetting the peripheral), and the core-0 waiter overwrites the SHA registers during the 200 µs window.
- Suggested fix: Put the `SHA_H_MEM`/`SHA_M_MEM` reload inside the `if` block in the code (not just the comment) or move it explicitly into the per-nonce step.

### [MEDIUM-6] `sampler()` can shorten the 60-second low-battery debounce, double-write a boundary, and miss the first post-NTP boundary
- Document and location: `02_power_battery.md`, Reference implementation (line 92): `"uint32_t toBoundary = clock ? PERIOD_S - now % PERIOD_S : CHECK_S;"`
- Claim in the guide: `sampler()` enforces a 1-minute low-battery debounce (four 15 s samples) and writes one entry per 5-minute boundary once NTP syncs.
- Why it is wrong / unsupported / risky:
  1. When `toBoundary < CHECK_S` (e.g., 1 s before a 5-minute mark), `vTaskDelay` sleeps 1 s instead of 15 s, yet line 96 still increments `lowCount`, shrinking the 4-sample debounce window to ~46 s.
  2. If a boundary sample runs at `now % 300 == 0` and the next 15 s sleep wakes when integer `time(NULL)` is `+14` s (`14 < CHECK_S`), line 98 writes the *same* boundary epoch a second time (omitting the deduplication mentioned in line 39).
  3. `bool clock = clockIsSet();` is read *before* `vTaskDelay`, so if NTP syncs during the sleep, line 97 uses the stale `false` value.
- Evidence or reasoning: Integer truncation of `time(NULL)` vs FreeRTOS tick timing (`vTaskDelay`).
- Suggested fix: Re-evaluate `clock = clockIsSet()` after `vTaskDelay`, track `lastBoundary` so each `now - now % PERIOD_S` is written at most once, and only increment `lowCount` on full `CHECK_S` intervals.

### [MEDIUM-7] Contradiction and inaccuracy on S3 ADC2 Wi-Fi arbitration and `analogReadMilliVolts()` failure return value
- Document and location: `02_power_battery.md`, Practice 2 (line 29): `"A cell monitor on an ADC2 pin therefore reports 0 V from the moment Wi-Fi comes up and a naive low-battery guard shuts the board down; ADC1 is fine."`
- Claim in the guide: Both `02_power_battery.md` (line 29) and `03_board_inventory.md` (line 60) state that on the S3 an ADC2 read "may fail" with Wi-Fi active, then conclude that an ADC2 battery monitor Using `analogReadMilliVolts()` "reports 0 V from the moment Wi-Fi comes up".
- Why it is wrong / unsupported / risky:
  1. On classic ESP32, Wi-Fi holds ADC2 continuously while started; on ESP32-S3 (the board in `02_power_battery.md`), the hardware arbiter allows most ADC2 reads to succeed, producing sporadic failed samples that bias an average downward rather than continuous 0 V from Wi-Fi start.
  2. Both guides instruct using `analogReadMilliVolts()`. When `adc2_get_raw()` / `adc_oneshot_read()` fails, `__analogReadMilliVolts()` passes raw `0` into calibration (`esp_adc_cal_raw_to_voltage` / `adc_cali_raw_to_voltage`), which on classic ESP32 line-fitting returns the ~128–150 mV intercept (~256–300 mV after a 1:1 divider), not 0 V. Also, 2.0.14's `log_e()` is silent at the default `CORE_DEBUG_LEVEL=0`.
- Evidence or reasoning: `cores/esp32/esp32-hal-adc.c` in arduino-esp32 2.0.14 and 3.3.12 (`__analogReadMilliVolts` passes `__analogRead`'s `0` into calibration) and ESP-IDF S3 ADC documentation (`APB_SARADC` arbiter).
- Suggested fix: Distinguish classic ESP32 (continuous failure while Wi-Fi runs) from S3 (intermittent arbitration collisions), and note that `analogReadMilliVolts()` feeds raw `0` through the calibration intercept (~150 mV on classic ESP32, still below any cutoff) and only logs on 2.0.14 when `CORE_DEBUG_LEVEL >= 1`.

### [MEDIUM-8] False claim in `04_camera.md` that `SD_MMC.setPins()` exists only under `SOC_SDMMC_USE_GPIO_MATRIX`
- Document and location: `04_camera.md`, Practice 4 (line 56): `"The S3 routes SDMMC through the GPIO matrix, which is why SD_MMC.setPins() exists only under SOC_SDMMC_USE_GPIO_MATRIX (s, arduino-esp32 3.3.12 SD_MMC.cpp)"`
- Claim in the guide: Tagged `(s)`, `04_camera.md` claims `SD_MMC.setPins()` exists only under `SOC_SDMMC_USE_GPIO_MATRIX` in arduino-esp32 3.3.12 `SD_MMC.cpp` (which would also contradict `03_board_inventory.md` line 197 calling `SD_MMC.setPins()` without that macro).
- Why it is wrong / unsupported / risky: In arduino-esp32 3.3.12, `SDMMCFS::setPins()` exists on *all* `SOC_SDMMC_HOST_SUPPORTED` targets (including classic ESP32). Inside `SDMMCFS::setPins()` in `SD_MMC.cpp`, `#ifdef SOC_SDMMC_USE_GPIO_MATRIX` controls whether arbitrary pins are accepted; the `#else` branch on classic ESP32 checks that the pins match the fixed slot-1 IO_MUX pins (14, 15, 2, 4, 12, 13) and returns `false` if not.
- Evidence or reasoning: `libraries/SD_MMC/src/SD_MMC.h` and `SD_MMC.cpp` in arduino-esp32 3.3.12 (`94afccf`).
- Suggested fix: Change "exists only under `SOC_SDMMC_USE_GPIO_MATRIX`" to "accepts arbitrary pins only under `SOC_SDMMC_USE_GPIO_MATRIX` (on classic ESP32 it rejects any pins other than the fixed slot-1 set)".

### [MEDIUM-9] Wrong strapping pin roles on ESP32-C6 and missing eFuse prerequisite for JTAG strapping on S3 and C6
- Document and location: `03_board_inventory.md`, Practice 3 (line 89): `"ESP32-C6, GPIO8, GPIO9 and GPIO15 (boot mode, ROM log, JTAG source) plus GPIO4 and GPIO5 for SDIO timing, USB on GPIO12 and 13."`
- Claim in the guide: On ESP32-C6, GPIO8, GPIO9, and GPIO15 are `(boot mode, ROM log, JTAG source)` and GPIO4/GPIO5 are for SDIO timing; on ESP32-S3, GPIO3 is an active JTAG-source strapping pin with no internal pull that alters boot if held at reset.
- Why it is wrong / unsupported / risky:
  1. On ESP32-C6, **GPIO15** is ROM log printing control, not JTAG source; **GPIO4 (`MTMS`)** is the JTAG signal source strapping pin (as well as SDIO timing).
  2. On both **ESP32-S3 (GPIO3)** and **ESP32-C6 (GPIO4)**, the JTAG strapping pin is **ignored at reset by factory default** unless `EFUSE_STRAP_JTAG_SEL` (S3) or `EFUSE_JTAG_SEL_ENABLE` (C6) has been burned.
- Evidence or reasoning: ESP32-C6 Datasheet (Section "Strapping Pins") and ESP32-S3-WROOM-1 Datasheet v1.8 (Section "Strapping Pins", Table "JTAG Signal Source Control").
- Suggested fix: Attribute JTAG source on ESP32-C6 to GPIO4 (`MTMS`) and ROM log to GPIO15, and state that S3 GPIO3 and C6 GPIO4 are ignored at reset unless their JTAG-select eFuses are burned.

### [MEDIUM-10] Non-existent `jpeg_buffer_size` config field and contradictory single-buffer capture description in `04_camera.md`
- Document and location: `04_camera.md`, Practice 2 (line 40): `"Below about 10 at XGA and above the sensor's output can outgrow the driver's default JPEG buffer estimate and frames are dropped (i); jpeg_buffer_size sets it explicitly (e)."`
- Claim in the guide:
  1. Tagged `(e)`, `jpeg_buffer_size` explicitly sets the JPEG buffer size in `esp32-camera`.
  2. Line 33 says with one buffer the driver waits for VSYNC, starts DMA, stops after the frame, and hands it over, whereas lines 40 and 122 say one buffer with `CAMERA_GRAB_WHEN_EMPTY` is still stale unless you take-return-take or "compare the frame's timestamp with the request time".
- Why it is wrong / unsupported / risky:
  1. I believe `espressif/esp32-camera` at commit `281d951` (`include/esp_camera.h`) has no `jpeg_buffer_size` field in `camera_config_t`; `cam_hal.c` computes JPEG buffer size solely from the frame dimensions (`width * height / 5`).
  2. Line 33 contradicts lines 40/122 unless line 33 clarifies that `cam_task` runs that single-buffer capture immediately after `esp_camera_init()` / `esp_camera_fb_return()`, leaving the frame queued before `esp_camera_fb_get()` is called. Consequently, a queued frame's timestamp is *always* older than the request time, so comparing timestamps still requires a second grab.
- Evidence or reasoning: `espressif/esp32-camera` `include/esp_camera.h` and `driver/cam_hal.c` at `281d951`.
- Suggested fix: Remove the `jpeg_buffer_size` claim, clarify in line 33 that single-buffer capture happens as soon as the buffer is free rather than on `esp_camera_fb_get()`, and state that timestamp comparison only tells you whether a second grab is needed.

### [MEDIUM-11] I2C line-high pre-check reads `digitalRead()` with zero pull-up settling time and breaks active `Wire` buses
- Document and location: `03_board_inventory.md`, Reference implementation (line 183): `"if (!digitalRead(sda) || !digitalRead(scl)) Serial.printf("i2c sda %d scl %d: line held low (sda %d scl %d), scan skipped\n", sda, scl, digitalRead(sda), digitalRead(scl));"`
- Claim in the guide: Calling `pinMode(sda, INPUT_PULLUP); pinMode(scl, INPUT_PULLUP);` and immediately reading `!digitalRead(sda) || !digitalRead(scl)` detects a held-low bus before scanning.
- Why it is wrong / unsupported / risky:
  1. At 240 MHz, `digitalRead(sda)` executes sub-microseconds after enabling the ~45 kΩ internal pull-up. With ~100–400 pF of bus capacitance ($\tau \approx 5\text{–}18\text{ }\mu\text{s}$), the first `digitalRead` can sample `0` before the line rises and skip the scan (while the second `digitalRead` inside `Serial.printf` microseconds later prints `sda 1 scl 1`).
  2. If `inventory()` is invoked from a console command after `setup()` (as recommended in lines 39, 109, 225) when `Wire` is already active, `pinMode(..., INPUT_PULLUP)` detaches the pins from the I2C peripheral via `periman`.
- Evidence or reasoning: RC rise time ($45\text{ k}\Omega \times 200\text{ pF} \approx 9\text{ }\mu\text{s}$) and `esp32-hal-gpio.c` (`__pinMode` calls `perimanSetPinBus(..., ESP32_BUS_TYPE_INIT)`).
- Suggested fix: Insert `delayMicroseconds(50);` after `pinMode(..., INPUT_PULLUP)`, store the two `digitalRead` results in local variables, and only run `pinMode`/`Wire.begin` if the bus is not already initialized.

### [MEDIUM-12] `CONFIG_APP_ROLLBACK_ENABLE` is a legacy alias, and OTA rollback requires the flashed `bootloader.bin` to have it enabled
- Document and location: `01_debugging_crash_capture.md`, Practice 12 (line 147): `"The prebuilt sdkconfig for the S3 already sets CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE and CONFIG_APP_ROLLBACK_ENABLE (b), so the machinery exists"`
- Claim in the guide: The prebuilt sdkconfig enables two settings (`CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE` and `CONFIG_APP_ROLLBACK_ENABLE`), which provides OTA rollback machinery for any OTA update.
- Why it is wrong / unsupported / risky: First, `CONFIG_APP_ROLLBACK_ENABLE` is merely the deprecated IDF v3 compatibility alias for `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE` generated by `sdkconfig.rename`. Second, the rollback state machine lives in the 2nd-stage bootloader (`bootloader.bin` at `0x0`), which OTA updates never overwrite: if a board was initially flashed with a bootloader built without `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`, app-side `verifyRollbackLater()` does nothing because the bootloader never sets `ESP_OTA_IMG_PENDING_VERIFY`.
- Evidence or reasoning: ESP-IDF 4.4 `components/bootloader/sdkconfig.rename` and `components/bootloader_support/src/bootloader_utility.c`.
- Suggested fix: Note that `CONFIG_APP_ROLLBACK_ENABLE` is the legacy alias for `CONFIG_BOOTLOADER_APP_ROLLBACK_ENABLE`, and tell the reader to verify once after an OTA that `esp_ota_get_state_partition()` reports `ESP_OTA_IMG_PENDING_VERIFY` (proving the flashed bootloader has rollback compiled in).

### [MEDIUM-13] Practice 13 overstates the watchpoint conflict: the first GDB hardware watchpoint still works
- Document and location: `01_debugging_crash_capture.md`, Practice 13 (line 155): `"And the S3 has two hardware watchpoints, one of which the 2.0.14 sdkconfig already spends on CONFIG_FREERTOS_WATCHPOINT_END_OF_STACK (b); the IDF tips page says a GDB watchpoint then "will not provide expected results" (e)."`
- Claim in the guide: Because `CONFIG_FREERTOS_WATCHPOINT_END_OF_STACK` uses one of the two hardware watchpoints on the S3, "a GDB watchpoint then 'will not provide expected results'".
- Why it is wrong / unsupported / risky: FreeRTOS stack-end watching only reserves the *second* watchpoint (watchpoint index 1). Setting a *single* hardware watchpoint in GDB uses watchpoint 0 and works normally; only setting a *second* simultaneous watchpoint in GDB conflicts with FreeRTOS.
- Evidence or reasoning: ESP-IDF 4.4.6 JTAG Debugging "Tips and Quirks" documentation and FreeRTOS `port.c` (`esp_CpuWatchpointSet(SOC_CPU_WATCHPOINTS_NUM - 1, ...)`).
- Suggested fix: Change "a GDB watchpoint then 'will not provide expected results'" to "a *second* GDB watchpoint then 'will not provide expected results' (one watchpoint still works)".

### [MEDIUM-14] Claim that GPIO19 and GPIO20 are omitted from the 3.3.12 peripheral manager GPIO table is inaccurate
- Document and location: `03_board_inventory.md`, Practice 2 (line 59): `"On the S3 both USB paths use GPIO19 (D-) and GPIO20 (D+) (h), which the GPIO table does not list as claimed"`
- Claim in the guide: On arduino-esp32 3.3.12, the `printAfterSetupInfo()` GPIO table from the peripheral manager does not list GPIO19 (D-) and GPIO20 (D+) as claimed when USB is active.
- Why it is wrong / unsupported / risky: I believe in arduino-esp32 3.3.12 (`94afccf`), `esp32-hal-periman.h` defines `ESP32_BUS_TYPE_USB_DM` and `ESP32_BUS_TYPE_USB_DP`, both `HWCDC.cpp` and `esp32-hal-tinyusb.c` register GPIO19 and GPIO20 with `perimanSetPinBus()`, and `chip-debug-report.cpp` prints them in the GPIO table once initialized.
- Evidence or reasoning: `cores/esp32/esp32-hal-periman.h`, `cores/esp32/HWCDC.cpp`, and `cores/esp32/chip-debug-report.cpp` in arduino-esp32 3.3.12.
- Suggested fix: Remove the claim that the GPIO table omits GPIO19/GPIO20 on 3.3.12, or clarify that they appear as `USB_DM`/`USB_DP` only after `Serial.begin()` / `USB.begin()` runs.

### [MEDIUM-15] Incomplete `VDD_SPI` / 1.8 V module guidance in `03_board_inventory.md` omits over-voltage hazard on 1.8 V parts and 1.8 V logic limit on GPIO47/48
- Document and location: `03_board_inventory.md`, Practice 3 (line 89): `"and on a V-suffix module (1.8 V PSRAM; N16R16VA in the WROOM-1 family, where GPIO47 and GPIO48 also run at 1.8 V) the question is whether that eFuse is burned: read espefuse.py summary before treating GPIO45 as free (i)."`
- Claim in the guide: On V-suffix modules (`N16R16VA`), you must check `espefuse.py summary` to see if `EFUSE_VDD_SPI_FORCE` is burned, and the checklist (line 221) advises ensuring "nothing loads GPIO45 at boot".
- Why it is wrong / unsupported / risky:
  1. Espressif factory-burns `VDD_SPI_FORCE=1` and `VDD_SPI_TIEH=0` (1.8 V) on V-suffix modules; if a custom 1.8 V flash/PSRAM board did *not* have that eFuse burned, keeping GPIO45 low at boot selects **3.3 V on `VDD_SPI`**, permanently over-volting 1.8 V memory rather than starving it.
  2. Mentioning in passing that "GPIO47 and GPIO48 also run at 1.8 V" without warning not to connect 3.3 V signals to them risks pad damage on `N16R16VA`.
- Evidence or reasoning: ESP32-S3-WROOM-1 / WROOM-1U Datasheet v1.8 (Section "Strapping Pins" and `N16R16VA` `VDD_SPI` domain notes for GPIO47/GPIO48).
- Suggested fix: State that V-suffix modules come with `VDD_SPI_FORCE` factory-burned to 1.8 V (making GPIO45 free), that an unburned 1.8 V design with GPIO45 low applies destructive 3.3 V to 1.8 V memory, and that GPIO47/48 on `N16R16VA` must never be driven at 3.3 V.

### [LOW-16] Un-guarded `esp_ota_mark_app_valid_cancel_rollback()` in the share-accepted handler reads flash on every share
- Document and location: `01_debugging_crash_capture.md`, Reference implementation (line 208): `"// where the first share is accepted after boot:\n//   esp_ota_mark_app_valid_cancel_rollback();                // no-op when nothing is pending"`
- Claim in the guide: Calling `esp_ota_mark_app_valid_cancel_rollback()` where a share is accepted is a "no-op when nothing is pending".
- Why it is wrong / unsupported / risky: Shares are accepted continuously during mining, not once per boot. While it skips writing flash when already valid, each call still queries the partition table and reads the `otadata` sector from SPI flash unless guarded by a boolean flag.
- Evidence or reasoning: `esp_ota_mark_app_valid_cancel_rollback()` in ESP-IDF `components/app_update/esp_ota_ops.c` calls `esp_ota_get_state_partition()` on every invocation.
- Suggested fix: Wrap the call in `static bool confirmed = false; if (!confirmed) { confirmed = true; esp_ota_mark_app_valid_cancel_rollback(); }`.

### [LOW-17] Practice 13 cites unpinned `pioarduino` and `openocd-esp32` repos in a guide pinned to stock PlatformIO 2.0.14
- Document and location: `01_debugging_crash_capture.md`, Practice 13 (line 157): `"which the generic esp32-s3-devkitc-1 board definition defaults to and the LilyGo definitions do not (p, pioarduino boards/*.json)"`
- Claim in the guide: Line 157 and Sources line 292 cite `pioarduino/platform-espressif32` and `espressif/openocd-esp32` without commit SHAs.
- Why it is wrong / unsupported / risky: This guide is pinned to arduino-esp32 2.0.14 (`framework-arduinoespressif32 3.20014.231204` from `platformio/platform-espressif32`, not the `pioarduino` 3.x fork), and repository convention requires every `(p)` third-party claim to cite a pinned commit.
- Evidence or reasoning: `01_debugging_crash_capture.md` lines 9, 16, 157, and 292.
- Suggested fix: Cite `platformio/platform-espressif32` and `espressif/openocd-esp32` at pinned commit SHAs or release tags matching PlatformIO 6 / arduino-esp32 2.0.14.

### [LOW-18] Inconsistent octal-SPI pin ranges between `03_board_inventory.md` (`GPIO35 to GPIO37`) and `04_camera.md` (`33 to 37`)
- Document and location: `03_board_inventory.md`, Practice 3 (line 89): `"Octal-PSRAM modules (R8, R16V) also take GPIO35 to GPIO37 (h); the camera guide's Practice 7 has the chip-level list."`
- Claim in the guide: `03_board_inventory.md` says octal-PSRAM modules (`R8`, `R16V`) take `GPIO35 to GPIO37`, while `04_camera.md` line 101 says on an `R8` module pins `33 to 37` belong to the PSRAM.
- Why it is wrong / unsupported / risky: The S3's octal-SPI signals (`SPIIO4`–`SPIIO7`, `SPIDQS`) are always GPIO33–GPIO37 on the die; on `ESP32-S3-WROOM-1`, GPIO33 and GPIO34 are simply not routed to module pads at all (even on quad modules), whereas on bare-chip or non-WROOM boards (like the `ESPS3 RE:1.0`) all five are exposed on Quad builds and unavailable on Octal builds.
- Evidence or reasoning: ESP32-S3 Datasheet and ESP32-S3-WROOM-1 Datasheet v1.8 pin tables.
- Suggested fix: Clarify in `03_board_inventory.md` line 89 that octal SPI uses GPIO33–37 on the chip, of which WROOM-1 only brings out GPIO35–37 to module pads (GPIO33–34 are never exposed on WROOM-1).

## Checked and found correct
- `01_debugging_crash_capture.md` Practice 12: `verifyRollbackLater()` weak hook in `cores/esp32/esp32-hal-misc.c` (declared `extern "C"` in `esp32-hal.h`) overriding pre-`setup()` confirmation in `initArduino()`.
- `01_debugging_crash_capture.md` Practice 13: `esp32s3_disable_wdts()` in `openocd-esp32` (`src/target/espressif/esp32s3.c`) disabling timer-group and RTC watchdogs on halt.
- `01_debugging_crash_capture.md` Practice 5 & 7: `esp_core_dump_image_get()` returning `ESP_ERR_INVALID_SIZE` on an erased partition (`0xFFFFFFFF` header) and `esp_task_wdt_reconfigure()` replacing re-init in ESP-IDF 5.x.
- `02_power_battery.md` Practice 1: TP4065 SOT23-5 pinout (CHRG, GND, BAT, VCC, PROG; no NTC pin) and $R_{\text{PROG}} = 1050 / I_{\text{BAT}}$ ($2.2\text{ k}\Omega \approx 477\text{ mA}$).
- `03_board_inventory.md` Practice 2: `HardwareSerial.h` binding `Serial` to `Serial0`, `HWCDCSerial`, or `USBSerial` from `ARDUINO_USB_CDC_ON_BOOT` and `ARDUINO_USB_MODE`.
- `03_board_inventory.md` Practice 2: ADC1/ADC2 GPIO mappings for classic ESP32 (ADC1: 32–39; ADC2: 0, 2, 4, 12–15, 25–27) and ESP32-S3 (ADC1: 1–10; ADC2: 11–20), and 11 dB measurable ranges (150–2450 mV on ESP32, 0–3100 mV on S3).
- `03_board_inventory.md` Practice 2: `Wire` default 50 ms timeout (`Wire.cpp`), `esp_efuse_mac_get_default()` vs little-endian `ESP.getEfuseMac()`, and `ci.revision / 100` (`major * 100 + minor`) format in ESP-IDF 5.
- `03_board_inventory.md` Practice 2: Stock partition slot ceilings in arduino-esp32 3.3.12 (`default.csv` 1.25 MiB, `min_spiffs.csv` 1.875 MiB, `default_8MB.csv` 3.1875 MiB, `default_16MB.csv` 6.25 MiB, `huge_app.csv` 3 MiB).
- `03_board_inventory.md` Practice 2: `SOC_BT_CLASSIC_SUPPORTED` (ESP32 only) vs `SOC_BT_SUPPORTED`, and `SOC_I2S_SUPPORTS_LCD_CAMERA` (ESP32, S2) vs `SOC_LCDCAM_CAM_SUPPORTED` (S3, P4).
- `04_camera.md` Practice 4: Classic ESP32 SDMMC slot-1 fixed IO_MUX pins (CLK 14, CMD 15, D0 2, D1 4, D2 12, D3 13) and `MTDI` strapping conflict on GPIO12.
- `04_camera.md` Practice 6: `camera_probe()` in `espressif/esp32-camera` returning `ESP_ERR_NOT_FOUND` (`0x105`) in tags v2.0.0–v2.0.15 and `ESP_ERR_NOT_SUPPORTED` (`0x106`) at `281d951`.

## Not assessed
- Exact schematic net names in `T-Display-S3-AMOLED-Touch.pdf` V1.0 (2023-11-20) beyond the standard LilyGo T-Display-S3 AMOLED design.
- Field-measured numbers tagged `(f)` (hash rates, core-dump byte sizes, ping latencies, bench voltmeter readings).
- Cross-document links to guides not included in this brief (GUI guide, WiFi errata, Bluetooth guide, appliance case study).
