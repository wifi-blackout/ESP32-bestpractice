<!-- Raw output of the Antigravity (Gemini, model gemini-4-argon-high) review, 2026-11-03, as returned; scratchpad paths replaced. Input: the brief plus the four guides and the camera verification note, inlined over stdin (35 270 input tokens, nothing truncated). Judged in reconciliation.md; this file is the record, not the conclusions. -->

### [HIGH-1] Asynchronous `vTaskSuspend()` in `shutdown()` risks deadlocking before deep sleep
- **Document and location:** `02_power_battery.md`, Practice 5 ("How", step 3) and Reference implementation (`shutdown()`), `"if ((t = xTaskGetHandle("Monitor"))) vTaskSuspend(t); if ((t = xTaskGetHandle("Stratum"))) vTaskSuspend(t); vTaskDelay(300 / portTICK_PERIOD_MS); saveState(); drawLowBatteryScreen(mv); ... WiFi.disconnect(true); ... Serial.flush(); esp_deep_sleep_start();"`.
- **Claim in the guide:** Suspending the display (`"Monitor"`) and network (`"Stratum"`) tasks asynchronously by handle and delaying 300 ms safely quiesces the system before calling `saveState()`, `drawLowBatteryScreen()`, `WiFi.disconnect()`, and `Serial.flush()`.
- **Why it is wrong / unsupported / risky:** `vTaskSuspend()` freezes a task immediately at whatever instruction it is executing without releasing any mutexes it holds. If `"Monitor"` or `"Stratum"` is inside `malloc()`/`free()`, a SPI/QSPI display transaction, NVS/SPIFFS I/O, `lwIP`/Wi-Fi API calls, or `Serial.printf()` when suspended, waiting 300 ms does nothing because a suspended task cannot execute to complete its transfer or release its mutex. `sampler` will then deadlock inside `saveState()`, `drawLowBatteryScreen()`, `WiFi.disconnect()`, or `Serial.flush()`, never reaching `esp_deep_sleep_start()` and draining the cell through brownout while both cores keep hashing.
- **Evidence or reasoning:** FreeRTOS `vTaskSuspend()` semantics and ESP-IDF lock architecture (heap, SPI, VFS/SPIFFS, NVS, lwIP, and `HWCDC` all use FreeRTOS mutexes; per `01_debugging_crash_capture.md` Practice 8, `sampler` is not subscribed to the 900 s Task Watchdog, so no watchdog will reset a hung `shutdown()`).
- **Suggested fix:** Signal `"Monitor"` and `"Stratum"` via an atomic flag or task notification to exit their loops at a safe point and wait on an event group/semaphore with a bounded timeout before touching shared peripherals, or call `esp_deep_sleep_start()` directly if the timeout expires.

### [HIGH-2] `bootCheck()` releases `PANEL_EN` hold and sets it to `INPUT` before checking if the battery is still low
- **Document and location:** `02_power_battery.md`, Practice 5 ("How", step 9) and Reference implementation (`bootCheck()`), `"gpio_deep_sleep_hold_dis(); gpio_hold_dis((gpio_num_t)PANEL_EN); pinMode(PANEL_EN, INPUT); ... if (readMilliVolts() >= BATT_RESUME_MV) { rtcLowBattSleep = 0; return; } /* panel off + hold, re-arm wakes, esp_deep_sleep_start() as above */"`.
- **Claim in the guide:** At every boot, `bootCheck()` should immediately release the deep-sleep hold on `PANEL_EN` and set it to `INPUT`, then read the cell voltage, and if still below `BATT_RESUME_MV`, re-run `"panel off + hold, re-arm wakes, esp_deep_sleep_start() as above"`.
- **Why it is wrong / unsupported / risky:** Releasing `gpio_hold_dis(PANEL_EN)` and setting `pinMode(PANEL_EN, INPUT)` *before* checking `fromSleep` and `readMilliVolts()` floats or pulls up the AMOLED power-enable line on every 10-minute wake check—turning the panel supply on right as `readMilliVolts()` samples the battery. Furthermore, the comment `/* panel off + hold ... as above */` cannot call `panelOff()` (`DCS 0x28` then `0x10`) in `bootCheck()` because the display SPI/QSPI peripheral has not been initialized yet in `bootCheck()`.
- **Evidence or reasoning:** ESP-IDF GPIO API (`driver/gpio.h`): a held pad retains its output level across deep sleep and wakeup reset until `gpio_hold_dis()` is called.
- **Suggested fix:** Keep the GPIO hold enabled across `bootCheck()` while checking `fromSleep` and `readMilliVolts()`; only call `gpio_deep_sleep_hold_dis()` and `gpio_hold_dis((gpio_num_t)PANEL_EN)` after confirming the board is waking into a normal boot (`!fromSleep || readMilliVolts() >= BATT_RESUME_MV`).

### [HIGH-3] `ext0` wakeup on active-low `GPIO_NUM_0` causes an immediate wake-sleep loop while the BOOT button is pressed
- **Document and location:** `02_power_battery.md`, Practice 5 ("How", steps 5, 8, 9) and Reference implementation (`shutdown()` / `bootCheck()`), `"esp_sleep_enable_ext0_wakeup(GPIO_NUM_0, 0);"` and `"if the wake cause is the timer or the button and the RTC flag is set, read the cell. Below the resume threshold, go straight back to sleep"`.
- **Claim in the guide:** Arming `ext0` wake on `GPIO_NUM_0` low lets the BOOT button wake the board, and if `readMilliVolts() < BATT_RESUME_MV`, `bootCheck()` immediately re-arms `ext0` (level 0) and calls `esp_deep_sleep_start()`.
- **Why it is wrong / unsupported / risky:** `ext0` wakeup is **level-triggered**, not edge-triggered. A human button press holds `GPIO_NUM_0` low for 100–300 ms, while `bootCheck()` executes in a few milliseconds. When the cell is below 3.95 V, calling `esp_deep_sleep_start()` with `ext0` armed for level `0` while `GPIO_NUM_0` is still held low causes the RTC controller to wake the chip immediately in a continuous reset loop until the button is released (and shows nothing to the user despite the notice stating `"BOOT wakes"`).
- **Evidence or reasoning:** ESP-IDF Sleep Modes documentation (`esp_sleep_enable_ext0_wakeup`): the RTC controller triggers wakeup immediately if the pin is already at the trigger level when entering deep sleep.
- **Suggested fix:** When `cause == ESP_SLEEP_WAKEUP_EXT0` and the cell is still below `BATT_RESUME_MV`, wait until `digitalRead(0) == HIGH` (with a debounce and timeout) before re-arming `ext0` and calling `esp_deep_sleep_start()`, and update the on-screen notice to state `"BOOT wakes when charged > 3.95 V"`.

### [HIGH-4] `esp_task_wdt_init(10, true)` does not compile on `arduino-esp32 3.3.12` (ESP-IDF 5.5), contradicting `03_board_inventory.md` and the brief
- **Document and location:** `01_debugging_crash_capture.md`, Practice 7 ("How" and Reference implementation), `"esp_task_wdt_init(10, true);"` vs `03_board_inventory.md`, introduction, `"It is written for arduino-esp32 3.3.12 (ESP-IDF 5.5), the pin the other guides use"`.
- **Claim in the guide:** `03_board_inventory.md` states that `arduino-esp32 3.3.12` (ESP-IDF 5.5) is `"the pin the other guides use"`, while `01_debugging_crash_capture.md` and `02_power_battery.md` are actually pinned to `arduino-esp32 2.0.14` (ESP-IDF 4.4.6) and call `esp_task_wdt_init(10, true)`.
- **Why it is wrong / unsupported / risky:** On `arduino-esp32 3.3.12` (ESP-IDF 5.5.1), `esp_task_wdt_init(10, true)` fails to compile because ESP-IDF 5.x replaced the two-argument signature with `esp_err_t esp_task_wdt_init(const esp_task_wdt_config_t *config)`. Worse, in ESP-IDF 5.x calling `esp_task_wdt_init()` when the TWDT is already initialized returns `ESP_ERR_INVALID_STATE` rather than reconfiguring the timeout; `esp_task_wdt_reconfigure()` is required instead.
- **Evidence or reasoning:** ESP-IDF v5.5.1 `components/esp_system/include/esp_task_wdt.h` (`esp_task_wdt_init` and `esp_task_wdt_reconfigure`).
- **Suggested fix:** Correct the statement in `03_board_inventory.md` about which core version guides 01 and 02 use, and add an `#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)` block in `01_debugging_crash_capture.md` using `esp_task_wdt_config_t cfg = { .timeout_ms = 10000, .idle_core_mask = 0, .trigger_panic = true }; esp_task_wdt_reconfigure(&cfg);`.

### [HIGH-5] Releasing and re-acquiring the hardware SHA lock mid-loop corrupts SHA state unless full register context is reloaded
- **Document and location:** `01_debugging_crash_capture.md`, Practice 9 (Reference implementation), `"esp_sha_release_hardware(); esp_rom_delay_us(200); esp_sha_acquire_hardware(); REG_WRITE(SHA_MODE_REG, SHA2_256); // re-arm after release"`.
- **Claim in the guide:** Releasing the SHA hardware lock every 512 nonces, busy-waiting 200 µs with `esp_rom_delay_us(200)`, re-acquiring the lock, and writing only `REG_WRITE(SHA_MODE_REG, SHA2_256)` allows the mining loop to resume hashing.
- **Why it is wrong / unsupported / risky:** Calling `esp_sha_release_hardware()` gates the SHA peripheral clock (`periph_module_disable(PERIPH_SHA_MODULE)`) when the lock count hits zero, and the other core's TLS/OTA SHA-DMA operations overwrite `SHA_H_n_REG` (digest/midstate) and `SHA_M_n_REG` (message block registers). Any mining loop that keeps pre-loaded block-header words or midstate in the hardware registers across nonces will silently compute corrupted hashes if only `SHA_MODE_REG` is restored. In addition, `esp_rom_delay_us(200)` is a CPU busy-spin that starves any lower-priority waiter if the tasks ever share a core.
- **Evidence or reasoning:** ESP-IDF `components/mbedtls/port/sha/dma/sha.c` (`esp_sha_acquire_hardware` / `esp_sha_release_hardware`) and ESP32-S3 Technical Reference Manual (SHA Accelerator chapter).
- **Suggested fix:** State explicitly in the code comment that all `SHA_H_n_REG` / `SHA_M_n_REG` registers must be reloaded after re-acquiring the lock (or on every nonce), add the required `#include` headers (`<atomic>`, `soc/sha_reg.h`, `sha/sha_dma.h`), and replace `esp_rom_delay_us(200)` with `vTaskDelay(1)` or a proper handoff semaphore.

### [HIGH-6] Native-USB panic output on ESP32-S3 is completely silent if `ARDUINO_USB_MODE=0` (USB-OTG / TinyUSB)
- **Document and location:** `01_debugging_crash_capture.md`, Practice 3 ("Why"), `"On the prebuilt arduino-esp32 2.0.14 S3 config the console is UART0 with USB Serial/JTAG as a secondary output (CONFIG_ESP_CONSOLE_UART_DEFAULT, CONFIG_ESP_CONSOLE_SECONDARY_USB_SERIAL_JTAG) (b)... Confirmed on the T-Display S3 with ARDUINO_USB_CDC_ON_BOOT: three deliberate crashes and one real one all printed in full over USB"`.
- **Claim in the guide:** `CONFIG_ESP_CONSOLE_SECONDARY_USB_SERIAL_JTAG` plus `ARDUINO_USB_CDC_ON_BOOT` ensures panic text and backtraces are printed over the ESP32-S3's native USB connector.
- **Why it is wrong / unsupported / risky:** The ESP32-S3 routes one of two internal peripherals to the USB D+/D- pins (GPIO19/20): the hardware **USB Serial/JTAG** controller (`ARDUINO_USB_MODE=1`, `HWCDC`) or the **USB-OTG** controller (`ARDUINO_USB_MODE=0`, TinyUSB `USBCDC`). If a board definition or user sets `ARDUINO_USB_CDC_ON_BOOT=1` with `ARDUINO_USB_MODE=0` (TinyUSB), initialization switches the USB PHY away from USB Serial/JTAG to USB-OTG; ROM secondary console output (`CONFIG_ESP_CONSOLE_SECONDARY_USB_SERIAL_JTAG`) then goes nowhere, and TinyUSB cannot transmit during a panic because interrupts and FreeRTOS tasks are halted.
- **Evidence or reasoning:** ESP32-S3 Technical Reference Manual (USB Serial/JTAG vs USB OTG PHY mux) and `arduino-esp32` `cores/esp32/USB.cpp` / `HWCDC.cpp`.
- **Suggested fix:** Specify that native-USB panic output via `CONFIG_ESP_CONSOLE_SECONDARY_USB_SERIAL_JTAG` requires **`ARDUINO_USB_MODE=1`** (Hardware USB Serial/JTAG), and will fail silently if `ARDUINO_USB_MODE=0` (USB-OTG / TinyUSB) is used.

### [HIGH-7] False claim that SPIFFS rewrites 8-byte records in-place and exposes erased flash (`0xFFFFFFFF`) without pre-filling
- **Document and location:** `01_debugging_crash_capture.md`, Practice 11 ("How"), `"When the first fix arrives, every provisional entry of this boot becomes fix_epoch - (fix_uptime - entry_uptime) and is rewritten in place... On SPIFFS the rewrite is a seek and an 8-byte write per entry, the same cost as the original sample. (i)"`, and `02_power_battery.md`, Practice 3 ("Why" and "How"), `"Erased flash reads 0xFF, so a slot whose epoch is 0xFFFFFFFF is empty... Open the file with mode "r+", seek to the slot and write 8 bytes; one flash page per sample."`
- **Claim in the guide:** In SPIFFS, seeking and writing 8 bytes to an existing offset rewrites those bytes in place at the same cost as a new sample, and empty slots in a SPIFFS file read `0xFFFFFFFF` because erased flash reads `0xFF`.
- **Why it is wrong / unsupported / risky:** SPIFFS is a log-structured filesystem (`spiffs_object_modify`), not a raw flash partition:
  1. SPIFFS does not support sparse files (`fseek` past EOF cannot read erased flash; the 135 KB file must be explicitly created and filled with `0xFF` bytes first, and once the 60-day ring wraps around once, no slot contains `0xFFFFFFFF` anymore).
  2. Every 8-byte `"r+"` write to an existing file offset allocates a new 256-byte data page, copies the existing 256-byte page from flash, writes the new data page, invalidates the old data page, and writes a new 256-byte object index page (512 bytes of flash writes per 8-byte update). Rewriting $N$ provisional entries individually via `seek` + 8-byte write writes $512 \times N$ bytes and rapidly triggers garbage-collection erases.
- **Evidence or reasoning:** ESP-IDF `components/spiffs/spiffs/src/spiffs_nucleus.c` (`spiffs_object_modify`).
- **Suggested fix:** Use a raw custom flash partition with `esp_partition_read()` / `esp_partition_write()` / `esp_partition_erase_range()` for fixed-slot 8-byte rings that rely on `0xFF` erased state and in-place NOR flash writes, or batch SPIFFS updates in RAM before writing.

### [HIGH-8] Reference implementations in `01_debugging_crash_capture.md` and `03_board_inventory.md` fail to compile or fail to probe non-default SD pins
- **Document and location:**
  1. `01_debugging_crash_capture.md`, Reference implementation, `"if (argc >= 2 && ieq(argv[1], "erase"))"`.
  2. `03_board_inventory.md`, Practice 2 ("Why and how") vs Reference implementation (`inventory()`), `"if (sd_cs >= 0) { if (SD.begin(sd_cs)) ... }"`.
- **Claim in the guide:** The reference implementations are drop-in Arduino code for crash testing and board inventory probing.
- **Why it is wrong / unsupported / risky:**
  1. `01_debugging_crash_capture.md` calls `ieq(...)` five times without defining it (it is not in the C/C++ standard library or Arduino core).
  2. `03_board_inventory.md` Practice 2 says to call `SD.begin(cs, spi)` on the board's SD pins, but `inventory(int sda, int scl, int sd_cs)` only accepts `sd_cs` and calls `SD.begin(sd_cs)` without initializing `SPI.begin(sck, miso, mosi, sd_cs)`. On any ESP32-S3 or board where the SD card is not wired to the variant's default `SCK`/`MISO`/`MOSI` pins, `SD.begin(sd_cs)` probes the wrong pins and falsely prints `"sd none"`.
- **Evidence or reasoning:** Standard C `<strings.h>` (`strcasecmp`); `arduino-esp32` `libraries/SD/src/SD.cpp` (`SD.begin(uint8_t ssPin, SPIClass &spi)`).
- **Suggested fix:** Define `static bool ieq(const char* a, const char* b) { return strcasecmp(a, b) == 0; }` in `01_debugging_crash_capture.md`, and pass `sd_sck, sd_miso, sd_mosi, sd_cs` to `inventory()` so it calls `SPI.begin(sd_sck, sd_miso, sd_mosi, sd_cs)` before `SD.begin(sd_cs, SPI)`.

---

### [MEDIUM-1] Charge C-rate arithmetic error in `02_power_battery.md` (off by 2×) and mis-tagged `(h)`
- **Document and location:** `02_power_battery.md`, Practice 1 ("Why") and Sources, `"(h) On this board: the charger is a TP4065 linear single-cell charger with a 2.2 kΩ program resistor, which is roughly 0.5 A, so a cell under about 1000 mAh is charged above 1C"` and `"TP4065 charge-current formula: not read for this document; the "roughly 0.5 A" figure is from the TP4054/TP4056 family and should be checked against the datasheet."`
- **Claim in the guide:** A 0.5 A charge current charges any cell under ~1000 mAh at above 1C, and the 0.5 A figure is tagged `(h)` (hardware fact from schematic/library).
- **Why it is wrong / unsupported / risky:** At $0.5\text{ A}$ ($500\text{ mA}$), $1\text{C}$ corresponds to a **$500\text{ mAh}$** cell, not a $1000\text{ mAh}$ cell. For a $1000\text{ mAh}$ cell, $0.5\text{ A}$ is **$0.5\text{C}$** (the standard charge rate for most consumer LiPo cells). Furthermore, tagging the 0.5 A value `(h)` violates the repository's evidence-tag rules when the Sources section explicitly states the TP4065 datasheet was not read.
- **Evidence or reasoning:** Definition of C-rate ($I_{\text{charge}} = \text{C-rate} \times \text{Capacity}$); TopPower TP4065 datasheet ($I_{\text{BAT}} = 1100\text{ V} / R_{\text{PROG}} = 1100 / 2200\text{ }\Omega = 0.50\text{ A}$).
- **Suggested fix:** Change "a cell under about 1000 mAh is charged above 1C" to "a cell under 500 mAh is charged above 1C (and under 1000 mAh above 0.5C)", and verify/cite the TP4065 datasheet or re-tag the current as `(i)`.

### [MEDIUM-2] Unchallenged false claim in `04_camera.md` that 8 MB QSPI PSRAM on ESP32-S3 has "only 4MB addressable"
- **Document and location:** `04_camera.md`, Practice 1 ("Why"), `"The same README tells readers to "avoid no-name boards marked ESPS3 RE:1.0"; its pin file explains why: that board "uses slow 8MB QSPI PSRAM, only 4MB addressable" (p)."` (Also in `05_camera_repos_verification_note.md`, Table row 1.)
- **Claim in the guide:** The `ESPS3 RE:1.0` ESP32-S3 board's 8 MB QSPI PSRAM has "only 4MB addressable", presented as the technical reason to avoid the board.
- **Why it is wrong / unsupported / risky:** The 4 MB linear PSRAM addressability limit applies only to the **classic ESP32** (`0x3F800000–0x3FBFFFFF` MMU window), **not the ESP32-S3**. The ESP32-S3 has a 32 MB external memory MMU range (`0x3C000000–0x3DFFFFFF` shared between flash and PSRAM), and ESP-IDF maps all 8 MB linearly for both 8 MB QSPI PSRAM and 8 MB OPI PSRAM. Repeating `s60sc`'s mistaken comment without correction misleads readers about ESP32-S3 hardware capabilities.
- **Evidence or reasoning:** ESP32-S3 Technical Reference Manual (MMU and Cache chapter: 32 MB external DROM/DRAM space) and ESP-IDF `components/esp_psram/esp32s3/`.
- **Suggested fix:** Add a parenthetical correction noting that the 4 MB addressability limit in MJPEG2SD's comment is a holdover from classic ESP32; on ESP32-S3 all 8 MB of an 8 MB QSPI PSRAM are addressable, and the actual penalty is 4-bit QSPI bandwidth vs 8-bit OPI.

### [MEDIUM-3] `SOC_*_SUPPORTED` table in `03_board_inventory.md` omits ESP32/ESP32-S2 camera support and misses `SOC_BT_CLASSIC_SUPPORTED`
- **Document and location:** `03_board_inventory.md`, Practice 2 ("Why and how"), `SOC_*_SUPPORTED` capability table (`BT Classic` and `Camera (LCDCAM)` columns) and footnote `\* SOC_BT_SUPPORTED is set on the S3, C3, C6 and C5 headers...`.
- **Claim in the guide:**
  1. The `Camera (LCDCAM)` column leaves `ESP32` and `ESP32-S2` blank, marking only `ESP32-S3` and `ESP32-P4`.
  2. The `BT Classic` column marks `yes*` for `ESP32-S3`, `ESP32-C3`, `ESP32-C6`, and `ESP32-C5`, claiming `soc_caps.h` only provides `SOC_BT_SUPPORTED` and requires a runtime check (`CHIP_FEATURE_BT`) to distinguish Classic BT.
- **Why it is wrong / unsupported / risky:**
  1. Both `ESP32` (`SOC_I2S_SUPPORTS_LCD_CAMERA`) and `ESP32-S2` (`SOC_LCDCAM_CAM_SUPPORTED` / I2S0 parallel camera) have hardware parallel camera support and are explicitly listed as supported in `04_camera.md` and `05_camera_repos_verification_note.md` (`driver supports ESP32, S2 and S3`); conversely, `ESP32-P4`'s primary camera interface is MIPI-CSI (`SOC_MIPI_CSI_SUPPORTED`) and ISP/DVP, not `esp32-camera`.
  2. ESP-IDF v5.5.1 *does* define `#define SOC_BT_CLASSIC_SUPPORTED 1` in `components/soc/esp32/include/soc/soc_caps.h` (and omits it on S3, C3, C6, and C5). `SOC_BT_SUPPORTED` means "any Bluetooth controller", not Classic BT.
- **Evidence or reasoning:** ESP-IDF v5.5.1 `components/soc/esp32/include/soc/soc_caps.h` (`SOC_BT_CLASSIC_SUPPORTED`, `SOC_I2S_SUPPORTS_LCD_CAMERA`), `components/soc/esp32s2/include/soc/soc_caps.h`, and `05_camera_repos_verification_note.md`.
- **Suggested fix:** Use `SOC_BT_CLASSIC_SUPPORTED` for the `BT Classic` column (leaving S3, C3, C6, and C5 blank), and mark `ESP32` and `ESP32-S2` as supporting DVP camera capture in the Camera column.

### [MEDIUM-4] Unreconciled contradiction in `04_camera.md` on max JPEG resolution without PSRAM (CIF vs SVGA)
- **Document and location:** `04_camera.md`, Practice 1 ("Why"), `"The driver needs PSRAM for anything above CIF in JPEG"`, vs Practice 2 ("Why"), `"without PSRAM it drops to SVGA with the buffer in DRAM"`. (Also present in `05_camera_repos_verification_note.md`.)
- **Claim in the guide:** Practice 1 states PSRAM is required above CIF (400×296), while Practice 2 states `CameraWebServer` uses SVGA (800×600) in DRAM without PSRAM.
- **Why it is wrong / unsupported / risky:** SVGA (480,000 pixels) is 4× larger than CIF (118,400 pixels). Stating both as fact 20 lines apart leaves the reader with conflicting rules for non-PSRAM boards.
- **Evidence or reasoning:** `espressif/esp32-camera` README ("above CIF") vs `CameraWebServer.ino` (`config.frame_size = FRAMESIZE_SVGA; config.fb_location = CAMERA_FB_IN_DRAM;`).
- **Suggested fix:** Explain that while the `esp32-camera` README conservatively states PSRAM is required above CIF, `CameraWebServer` allocates a single SVGA JPEG buffer in DRAM (`jpeg_quality = 12`), which works only if initialized before Wi-Fi fragments internal DMA-capable RAM.

### [MEDIUM-5] Internal contradiction in `04_camera.md` Practice 7: "any of the first five projects in Practice 5 will run it"
- **Document and location:** `04_camera.md`, Practice 7 ("What to expect"), `"for a board already on the desk, the pin map above and any of the first five projects in Practice 5 will run it"`, vs Practice 5 table row 3 (`esp32cam-rtsp`), `"22 board JSONs (...); no RE:1.0 profile"`.
- **Claim in the guide:** Any of the first five projects in Practice 5 will run the `ESPS3 RE:1.0` board.
- **Why it is wrong / unsupported / risky:** Project #3 in Practice 5 (`esp32cam-rtsp`) has no profile for the `ESPS3 RE:1.0` board (requiring a custom PlatformIO board JSON file), whereas projects #6 (`ESPHome`) and #7 (`ESP3D`, which includes `CAMERA_MODEL_UICPAL_ESP32S3`) do support it directly. Also, Practice 6 says the board exists under two macro names (`NEW_ESPS3_RE1_0` and `UICPAL_ESP32S3`), overlooking `CAMERA_MODEL_UICPAL_ESP32` cited in Practice 5 row 2.
- **Evidence or reasoning:** `04_camera.md` Practice 5 table and `05_camera_repos_verification_note.md` rows 4 and 8.
- **Suggested fix:** Change "any of the first five projects in Practice 5" to "projects 1, 2, 4, 5, 6 and 7 in Practice 5 support this board directly (and project 3, `esp32cam-rtsp`, works once you add a custom board JSON as described in Practice 5)."

### [MEDIUM-6] `ESPS3 RE:1.0` mic/LED pins (GPIOs 33–37) collide with the ESP32-S3 Octal PSRAM/Flash bus
- **Document and location:** `04_camera.md`, Practice 5 ("How") and Practice 7 ("Pin map"), `"modelled on its esp32cam_s3_wroom_n16r8.json"` and `"I2S mic SD / WS / SCK: 35 / 37 / 36 | LED: 33 (WS2812) or 34 (green)"`.
- **Claim in the guide:** Practice 7 lists GPIOs 33–37 for the LEDs and I2S microphone and Practice 5 advises modelling a board JSON on `esp32cam_s3_wroom_n16r8.json` without noting that GPIOs 33–37 are the ESP32-S3 Octal SPI (`SPIIO4..7`, `SPIDQS`) pins.
- **Why it is wrong / unsupported / risky:** On ESP32-S3, **GPIOs 33, 34, 35, 36, and 37** are dedicated to the internal Octal SPI bus (`SPIIO4–SPIIO7`, `SPIDQS`) whenever Octal PSRAM (`R8`) or Octal Flash is used. They are only usable for the microphone and LEDs on the `ESPS3 RE:1.0` board because its flash and PSRAM are 4-bit Quad SPI. If a user accidentally builds the `RE:1.0` board with `OPI PSRAM`, or copies those mic/LED pins to an `N8R8`/`N16R8` Octal PSRAM board, GPIOs 33–37 conflict directly with the PSRAM bus.
- **Evidence or reasoning:** ESP32-S3 Datasheet (Section "Pin Layout": GPIO33–37 are `SPIIO4–SPIIO7` and `SPIDQS`, unavailable on Octal PSRAM/Flash modules).
- **Suggested fix:** Add a warning in Practice 7 that GPIOs 33–37 are only available on Quad-SPI boards like `RE:1.0` and must never be assigned to peripherals on Octal PSRAM (`R8`) modules.

### [MEDIUM-7] `RTC_NOINIT_ATTR` snapshot in `01_debugging_crash_capture.md` contains random SRAM noise on power-on, not a "missing snapshot"
- **Document and location:** `01_debugging_crash_capture.md`, Practice 1 ("What" and "Why"), `"Keep the snapshot in RTC_NOINIT_ATTR memory... Why. RTC slow memory survives software, watchdog and panic resets but not power loss, so a missing snapshot itself tells you the board lost power (b)."`
- **Claim in the guide:** Storing the run snapshot in `RTC_NOINIT_ATTR` means a missing snapshot at boot tells you the board lost power.
- **Why it is wrong / unsupported / risky:** Variables in `.rtc_noinit` (`RTC_NOINIT_ATTR`) are not zero-initialized on power-on; after power loss they contain random SRAM power-up noise (or corrupted remnants after a brief brownout). Unless the snapshot struct is guarded by a magic number, a CRC32, a check that `esp_reset_reason() != ESP_RST_POWERON`, and immediate invalidation of the magic number once consumed at boot, the firmware will either record random garbage on power-on or re-record a stale snapshot if a second reset occurs before the 1-second task refreshes it.
- **Evidence or reasoning:** ESP-IDF Memory Types documentation (`RTC_NOINIT_ATTR`).
- **Suggested fix:** Specify that the `RTC_NOINIT_ATTR` snapshot struct must carry a magic word and CRC32, be ignored when `esp_reset_reason() == ESP_RST_POWERON`, and have its magic cleared immediately after being copied to the NVS ring at boot.

### [MEDIUM-8] `ESP.getEfuseMac()` format prints reversed MAC bytes, `ci.revision` prints `major*100 + minor`, and `temperatureRead()` is called on classic ESP32
- **Document and location:** `03_board_inventory.md`, Reference implementation (`inventory()`), `"Serial.printf("chip %s rev %u cores %u ... mac %012llx temp %.1f C\n", ESP.getChipModel(), ci.revision, ..., ESP.getEfuseMac(), temperatureRead());"`.
- **Claim in the guide:** `inventory()` prints the chip revision, default MAC address, and die temperature across ESP32 targets.
- **Why it is wrong / unsupported / risky:**
  1. `ESP.getEfuseMac()` stores the 6-byte big-endian MAC in a little-endian `uint64_t` (`cores/esp32/Esp.cpp`), placing byte 0 (the OUI) in bits 0–7 and byte 5 in bits 40–47. Printing with `%012llx` prints the 6 bytes in reverse order (`NIC` first, `OUI` last), which will not match `esptool`, `WiFi.macAddress()`, or router tables.
  2. In ESP-IDF v5.x (`esp_chip_info.h`), `ci.revision` is `major * 100 + minor` (e.g., v1.0 is `100`, v0.2 is `2`), so `rev %u` prints `100` instead of `1.0`.
  3. Calling `temperatureRead()` unconditionally fails or returns the uncalibrated `53.3 C` stub on classic ESP32 (which lacks `SOC_TEMP_SENSOR_SUPPORTED`, as shown in Practice 2's own table).
- **Evidence or reasoning:** `arduino-esp32` `cores/esp32/Esp.cpp` (`EspClass::getEfuseMac`), ESP-IDF v5.5.1 `esp_chip_info.h`, and `esp32/include/soc/soc_caps.h`.
- **Suggested fix:** Print `(__builtin_bswap64(ESP.getEfuseMac()) >> 16)` for `%012llx`, format `ci.revision / 100, ci.revision % 100` as `%u.%u`, and guard `temperatureRead()` with `#if SOC_TEMP_SENSOR_SUPPORTED`.

### [MEDIUM-9] Outdated claim that `psramFound()` is not a hardware check on `arduino-esp32 3.3.12`
- **Document and location:** `03_board_inventory.md`, Practice 1 ("Why"), `"and on the prebuilt S3 libraries psramFound() is not a hardware check, so read the SPIRAM total rather than trusting the section's presence"`, and `04_camera.md`, Practice 1 ("How").
- **Claim in the guide:** Tagged `(s)` for `arduino-esp32 3.3.12` (`94afccf`), the guide states `psramFound()` is not a hardware check on the prebuilt S3 libraries.
- **Why it is wrong / unsupported / risky:** In early `arduino-esp32 2.0.x`, `psramInit()` set `spiramDetected = true` whenever `CONFIG_SPIRAM_BOOT_INIT` was defined, even if PSRAM initialization failed. In `arduino-esp32 3.3.12` (`cores/esp32/esp32-hal-psram.c`), `psramInit()` checks `esp_psram_is_initialized()` (which only returns true if `esp_psram_init()` successfully probed the PSRAM chip at boot), and `ESP.getPsramSize()` itself checks `if (psramFound())` before returning `heap_caps_get_total_size(MALLOC_CAP_SPIRAM)`.
- **Evidence or reasoning:** `arduino-esp32` `cores/esp32/esp32-hal-psram.c` and `cores/esp32/Esp.cpp` at `3.3.12`.
- **Suggested fix:** Clarify that while early `arduino-esp32 2.0.x` returned `true` from `psramFound()` based on build flags alone, `3.3.12` checks `esp_psram_is_initialized()`; retain the `heap_caps_malloc(..., MALLOC_CAP_SPIRAM)` write/read test to verify bus stability and actual capacity.

### [MEDIUM-10] Voltage bounce evidence in `02_power_battery.md` was measured *on the charger* at 4.213 V, not open-circuit after cutoff
- **Document and location:** `02_power_battery.md`, Practice 5 ("Why"), `"The resume threshold is 3.95 V, so the resting-voltage bounce after the load disappears cannot restart the application into an immediate second shutdown; (f) the cell went from 4.166 V under load to 4.213 V after ten minutes resting on the charger, which is exactly that bounce."`
- **Claim in the guide:** A voltage rise from 4.166 V to 4.213 V after ten minutes "resting on the charger" is evidence of the open-circuit voltage bounce that happens when load is removed at the 3.80 V cutoff.
- **Why it is wrong / unsupported / risky:** A cell connected to a charger rising to 4.213 V is being actively charged to the charger's float voltage, not relaxing open-circuit on battery in deep sleep. An uncharged 4.20 V LiPo cannot relax above 4.20 V on its own; open-circuit load-removal bounce ($\Delta V = I_{\text{load}} \cdot R_{\text{internal}}$) must be measured unplugged when transitioning from active load into deep sleep at the 3.80 V cutoff.
- **Evidence or reasoning:** Li-ion electrochemistry (4.20 V max open-circuit voltage) and Ohm's law.
- **Suggested fix:** Replace the on-charger 4.166 V → 4.213 V observation with an unplugged measurement of the cell voltage immediately before and 10 minutes after entering deep sleep at the 3.80 V cutoff.

### [MEDIUM-11] `sampler()` loop timing in `02_power_battery.md` shortens the low-battery debounce and can double-write a boundary
- **Document and location:** `02_power_battery.md`, Reference implementation (`sampler()`), `"uint32_t toBoundary = PERIOD_S - now % PERIOD_S; vTaskDelay(((toBoundary < CHECK_S ? toBoundary : CHECK_S) * 1000) / portTICK_PERIOD_MS); ... if (mv < BATT_CUTOFF_MV) { if (++lowCount >= 4) shutdown(mv); } ... if (now % PERIOD_S < CHECK_S) writeEntry({ (uint32_t)(now - now % PERIOD_S), mv, flags(), 0 });"`.
- **Claim in the guide:** The loop checks battery voltage every 15 seconds (shutting down after 4 consecutive low reads = 60 seconds) and logs once per 300-second boundary.
- **Why it is wrong / unsupported / risky:**
  1. Whenever `toBoundary < CHECK_S` (e.g. `toBoundary == 1`), `vTaskDelay` sleeps for as little as 1 second instead of 15 seconds, taking consecutive `lowCount` samples 1 second apart and shortening the 60-second debounce.
  2. When a sample runs at `now % 300 == 0` (`toBoundary = 300`), it writes the entry for boundary $T$ and then sleeps `CHECK_S` (15,000 ms). If `vTaskDelay` wakes up when `time(NULL)` is still $T + 14$ (due to sub-second alignment when entering `vTaskDelay`), `now % 300` is `14 < 15`, so `writeEntry` is called a **second time** for the same boundary $T$.
- **Evidence or reasoning:** Integer modulo arithmetic on `time(NULL)` and FreeRTOS tick quantization.
- **Suggested fix:** Track `uint32_t lastLoggedBoundary = 0` in `sampler()` to guard `writeEntry()`, and use a fixed 15-second wake cadence (logging whenever `now / PERIOD_S != lastLoggedBoundary / PERIOD_S`) so the low-battery debounce interval stays constant.

### [MEDIUM-12] Non-reproducible ELF builds in `01_debugging_crash_capture.md` Practice 4 are caused by `__DATE__` and `__TIME__` in the author's own code
- **Document and location:** `01_debugging_crash_capture.md`, Practice 4 ("Why") and Reference implementation, `"From the original path, 300 KB still differed across 26 000 ranges"` and `"Serial.printf("firmware %s built %s %s elf sha %.16s\n", CURRENT_VERSION, __DATE__, __TIME__, sha);"`.
- **Claim in the guide:** Rebuilding the exact same sources from the original path differed across 300 KB and produced a different ELF SHA-256.
- **Why it is wrong / unsupported / risky:** The author's own code embeds `__DATE__` and `__TIME__` (and ESP-IDF embeds the compile timestamp in `esp_app_desc_t` unless `CONFIG_APP_COMPILE_TIME_DATE` is disabled or `SOURCE_DATE_EPOCH` is set), which guarantees that every build at a different second changes `.rodata` and produces a different ELF SHA-256.
- **Evidence or reasoning:** C standard `__DATE__`/`__TIME__` macros and ESP-IDF `CONFIG_APP_COMPILE_TIME_DATE`.
- **Suggested fix:** Note in Practice 4 that `__DATE__`, `__TIME__`, and `CONFIG_APP_COMPILE_TIME_DATE` intentionally change the binary on every build unless removed or pinned via `SOURCE_DATE_EPOCH`.

### [MEDIUM-13] `jpeg_quality` guidance in `04_camera.md` Practice 2 omits the scale direction and low-value buffer overflow failure
- **Document and location:** `04_camera.md`, Practice 2 ("How"), `"Treat jpeg_quality as the first knob to turn when the SD card or the network cannot keep up: lower numbers are larger files."`
- **Claim in the guide:** Turn `jpeg_quality` when the SD card or network cannot keep up, noting only that "lower numbers are larger files".
- **Why it is wrong / unsupported / risky:** It does not state the valid range (`0–63`, practical `10–63`, where *increasing* the number reduces file size) and omits a major `esp32-camera` trap: setting `jpeg_quality` below ~10 at high resolutions (XGA–UXGA) causes the sensor's JPEG output to exceed the driver's heuristic frame-buffer size (`width * height / 5`), causing `cam_hal: FB-SIZE` buffer overflows and dropped frames.
- **Evidence or reasoning:** `espressif/esp32-camera` `driver/cam_hal.c` buffer allocation and OV2640 quantization table scaling.
- **Suggested fix:** Clarify: "Increase `jpeg_quality` (range 10–63; higher numbers mean stronger compression and smaller files) when SD or Wi-Fi lags, and avoid values below 10 at XGA or above to prevent overflowing the driver's JPEG frame buffer."

---

### [LOW-1] Broken relative links, missing cross-referenced guides, and citations to private repository file paths (Category G)
- **Document and location:**
  - `01_debugging_crash_capture.md`, Practice 10 (`../../wifi/reports/ESP32%20WiFi%20errata.md`) and Sources (`src/resetlog.cpp`, `src/SerialConfig.cpp`, `src/ota.cpp`, `src/battlog.cpp`, `post_build_merge.py`, `tools/serial_log.py` in a private repository).
  - `02_power_battery.md`, Intro, Practice 1, Practice 3 (`../../debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md`, `../../board/reports/ESP32%20board%20inventory.md`) and Sources (`src/battlog.cpp`, `src/SerialConfig.cpp` in a private repository).
  - `03_board_inventory.md`, Practices 1–4 (unlinked references to `"GUI guide, Practice 15"`, `"Bluetooth guide's Practice 1"`, `"appliance case study"`).
- **Claim in the guide:** Markdown links point to `../../debugging/reports/...` and `../../board/reports/...`, and Sources cite file paths inside a private repository.
- **Why it is wrong / unsupported / risky:** The relative links do not match the actual filenames (`01_debugging_crash_capture.md`, `02_power_battery.md`, `03_board_inventory.md`), several cross-referenced guides are absent or unlinked, and citing internal file paths from a private fork leaks internal repo layout while giving readers unverifiable references.
- **Evidence or reasoning:** Inspection of document filenames and links across files 01–05.
- **Suggested fix:** Update relative links to match the repository's actual file names and remove internal file paths from private repositories in the Sources sections.

### [LOW-2] Evidence tag violations: `(h)` redefined as unverified memory, inconsistent `(b)` vs `(s)`, and unpinned third-party sources
- **Document and location:**
  - `03_board_inventory.md` ("How to read this note"): `"| (h) | Datasheet fact, from memory of the part's documentation and not re-fetched for this note |"`.
  - `04_camera.md` ("How to read this note"): `"| (h) | Hardware fact from a datasheet or module ordering table, not re-fetched for this note |"`.
  - `01_debugging_crash_capture.md` (Sources: unpinned `https://github.com/BitMaker-hub/NerdMiner_v2` and `https://github.com/espressif/esp-coredump`), `03_board_inventory.md` (Practice 3: Waveshare P4 `ChipVariant` and LilyGO T-Display-S3 GPIO15 claims have no pinned source).
- **Claim in the guide:** Facts recalled from memory without re-reading the datasheet are tagged `(h)`, source tags switch between `(b)` and `(s)`, and several third-party claims have no pinned commit or dated doc.
- **Why it is wrong / unsupported / risky:** Violates the repository's evidence-tag rules (`(h)` means verified against a datasheet, not recalled from memory) and the rule that every third-party claim must point to a pinned commit or dated document.
- **Evidence or reasoning:** Repository conventions specified in the review brief.
- **Suggested fix:** Standardize on `(s)` or `(b)`, check datasheets before tagging `(h)` (or tag memory-based claims `(i)`), and pin the `NerdMiner_v2`, `esp-coredump`, Waveshare, and LilyGO T-Display-S3 references to specific commits/dates.

### [LOW-3] Numbered practices in `03_board_inventory.md` and `04_camera.md` deviate from `What / Why / How` format
- **Document and location:** `03_board_inventory.md`, Practice 2 (`**Why and how (s unless marked).**`) and Practice 4 (missing `**How.**`); `04_camera.md`, Practice 7 (`**What.**`, `**Pin map (...).**`, `**Build (p, d).**`, `**What to expect (i...).**`).
- **Claim in the guide:** Repository convention requires numbered practices to follow `What / Why / How`.
- **Why it is wrong / unsupported / risky:** Inconsistent structure across guides 03 and 04.
- **Evidence or reasoning:** Inspection of practice headings in `03_board_inventory.md` and `04_camera.md`.
- **Suggested fix:** Split Practice 2 of `03_board_inventory.md` into `**Why.**` and `**How.**`, add `**How.**` to Practice 4, and organize Practice 7 of `04_camera.md` under `**What.**`, `**Why.**`, and `**How.**`.

### [LOW-4] `ENABLE_CHIP_DEBUG_REPORT` GPIO table in `03_board_inventory.md` only shows pins claimed by the running sketch
- **Document and location:** `03_board_inventory.md`, Practice 1 ("Why") and Reference implementation, `"and a GPIO table from the peripheral manager listing every pin that a driver has claimed, with its bus type, unit and channel. That last table is the fastest honest answer to 'which pins does this firmware already use'."`
- **Claim in the guide:** Running the standalone `inventory()` sketch with `ENABLE_CHIP_DEBUG_REPORT` prints an after-setup GPIO table showing which pins the board/firmware uses.
- **Why it is wrong / unsupported / risky:** Arduino's Peripheral Manager (`esp32-hal-periman.c`) only knows about pins that drivers in the *currently executing sketch* initialized during `setup()`. In the standalone `inventory(-1, -1, -1)` sketch, only `Serial.begin(115200)` runs in `setup()`, so the after-setup GPIO table only shows UART0/USB pins—not the board's display, touch, audio, or sensor pins.
- **Evidence or reasoning:** `arduino-esp32` `cores/esp32/esp32-hal-periman.c` and `cores/esp32/chip-debug-report.cpp` (`printAfterSetupInfo`).
- **Suggested fix:** Clarify that `ENABLE_CHIP_DEBUG_REPORT`'s after-setup GPIO table only lists pins claimed by software drivers initialized in `setup()`, so it must be enabled inside the working vendor example or full application firmware rather than a standalone blank sketch.

### [LOW-5] Misleading explanation of why the `ESPS3 RE:1.0` board runs out of pins (`04_camera.md` Practice 4)
- **Document and location:** `04_camera.md`, Practice 4 ("What" and "How"), `"Draw the pin map before buying: camera 14 pins, SD 3 (1-bit) or 6 (4-bit), I2S microphone 3, LED 1. On the RE:1.0 board that leaves almost nothing (Practice 7)."`
- **Claim in the guide:** Using 21–24 pins for the camera, SD card, I2S mic, and LED leaves almost no GPIOs on an ESP32-S3.
- **Why it is wrong / unsupported / risky:** An ESP32-S3 with Quad flash/PSRAM has **39 usable GPIOs** (leaving ~15 unused GPIOs on the silicon even with camera, 1-bit SD, I2S mic, LEDs, and UART0 active). The `ESPS3 RE:1.0` board has almost no free pins because its physical 16-pin DIP header footprint does not bring most of the S3's remaining GPIOs out to headers.
- **Evidence or reasoning:** ESP32-S3 Datasheet (45 GPIOs minus 6 QSPI flash/PSRAM pins = 39 GPIOs) vs `ESPS3 RE:1.0` physical header layout.
- **Suggested fix:** Clarify that on 16-pin ESP32-CAM-footprint S3 boards like `RE:1.0`, the physical header pin count—not the ESP32-S3's GPIO count—is what limits expansion.

---

## Important omissions (Category F — one line each)

### `01_debugging_crash_capture.md`
- **Why IWDT aborts flash core dumps:** ESP-IDF's panic handler re-arms the watchdog during `esp_core_dump_to_flash`, so erasing a 64 KB flash partition times out at 300 ms unless `CONFIG_ESP_INT_WDT_TIMEOUT_MS` is increased or core dump to UART is used.
- **Stack and heap integrity checks:** Enabling `CONFIG_FREERTOS_CHECK_STACKOVERFLOW_CANARY`, `CONFIG_FREERTOS_WATCHPOINT_END_OF_STACK`, and `heap_caps_check_integrity_all()` to catch stack/heap corruption at the point of overwrite rather than after a secondary crash.
- **Built-in USB JTAG & GDBStub:** Using the ESP32-S3's built-in USB Serial/JTAG hardware debug unit with OpenOCD or `CONFIG_ESP_SYSTEM_PANIC_GDBSTUB` for live interactive post-mortem debugging without an external JTAG probe.
- **Reproducible build flags:** Passing `-ffile-prefix-map=${PROJECT_DIR}=.` and `SOURCE_DATE_EPOCH` so directory path lengths do not shift `.rodata` addresses across builds.
- **OTA rollback interaction:** Calling `esp_ota_mark_app_valid_cancel_rollback()` only after the application's self-test passes so repeated crash-loops after a bad OTA automatically revert to the previous slot.

### `02_power_battery.md`
- **Bypass capacitor on high-impedance ADC divider:** Adding a 100 nF capacitor across the lower 100 kΩ resistor so the ESP32-S3 SAR ADC sampling capacitor sees a low-impedance charge reservoir during `analogReadMilliVolts()`.
- **Deep-sleep GPIO and peripheral leakage:** Isolating/resetting unused GPIOs (`gpio_reset_pin()` / `rtc_gpio_isolate()`) and powering down flash/PSRAM/peripherals before `esp_deep_sleep_start()`.
- **Hardware brownout detector configuration:** Setting `CONFIG_ESP_BROWNOUT_DET_LVL` and handling `ESP_RST_BROWNOUT` at boot before starting Wi-Fi or display inrush loads.
- **LiPo thermal safety while charging:** Warning that the TP4065 has no NTC thermistor pin, so charging at 0.5 A inside an enclosure while both cores and the AMOLED run risks charging the LiPo above its 45 °C safety limit.

### `03_board_inventory.md`
- **Strapping pins and 1.8 V vs 3.3 V `VDD_SPI` (GPIO45):** Checking ESP32-S3 strapping pins (GPIO0, 3, 45, 46), especially GPIO45/eFuse `VDD_SPI` voltage on 1.8 V Octal PSRAM (`R8V`) modules where driving GPIO45 high at boot mismatches the flash/PSRAM rail.
- **Flash chip JEDEC ID and bus mode:** Reading the physical flash JEDEC capacity/manufacturer ID via `esp_flash_read_id()` and distinguishing Quad (`QIO`/`DIO`) vs Octal (`OPI`) flash modules.
- **Runtime USB peripheral check:** Reporting whether `Serial` is mapped to `UART0`, `HWCDC` (USB Serial/JTAG), or `USBCDC` (TinyUSB OTG), and marking GPIO19/20 as reserved by native USB.
- **I2C pull-up check before scanning:** Checking that `SDA` and `SCL` read `HIGH` (`INPUT_PULLUP`) before looping across 112 I2C addresses on unverified pins, which otherwise stalls on bus timeouts if a line is held low.

### `04_camera.md` and `05_camera_repos_verification_note.md`
- **Power rail sag and bulk decoupling:** Checking 3.3 V/5 V regulator capacity and bulk capacitance, which is the most common hardware cause of `Camera init error 0x105` and brownout resets when Wi-Fi TX coincides with camera XCLK/DMA startup.
- **Camera soft-reset recovery without `PWDN`/`RESET`:** Issuing an SCCB software reset register write (or toggling XCLK) at boot on boards like `ESPS3 RE:1.0` where `PWDN` and `RESET` are not wired, since `esp_restart()` leaves the sensor running mid-frame.
- **ESP32 fixed IOMUX vs ESP32-S3 GPIO-matrix SDMMC:** Explaining that classic ESP32 fixes SDMMC to GPIOs 2, 4, 12, 13, 14, 15 (colliding with the flash lamp and JTAG), whereas ESP32-S3 routes SDMMC through the GPIO Matrix to arbitrary pins like 42/39/41.
- **DMA cache coherency and EDMA limits with `CONFIG_CAMERA_PSRAM_DMA`:** Warning that enabling direct PSRAM EDMA on ESP32-S3 shares external memory bandwidth with CPU cache fetches and requires cache-aligned buffers.

---

## Checked and found correct

- **`01_debugging_crash_capture.md` Practice 1 (ROM reset code 12 with IDF WDT/panic reason):** Verified against ESP-IDF `panic.c` and ESP32-S3 ROM (`rom/rtc.h`). The panic handler stores the panic cause hint in `RTC_CNTL_STORE6_REG` and triggers a software reset, so ROM reports `12` (`RTC_SW_CPU_RESET`) on both cores while `esp_reset_reason()` reads the stored hint and returns `ESP_RST_INT_WDT`, `ESP_RST_TASK_WDT`, or `ESP_RST_PANIC`.
- **`01_debugging_crash_capture.md` Practice 4 (`hashlib.sha256(elf_bytes)` matching `app_elf_sha256`):** Verified against `esptool` (`ELFFile.sha256()`). `esptool.py elf2image --elf-sha256-offset 0xb0` hashes the entire `.elf` file on disk and patches the digest into `esp_app_desc_t.app_elf_sha256` in `firmware.bin`, matching `esp_ota_get_app_elf_sha256()` and the panic handler's `ELF file SHA256:` output.
- **`01_debugging_crash_capture.md` Practice 5 (`esp_core_dump_image_get` and `esp_core_dump_image_erase`):** Verified signatures and return codes (`ESP_OK` when valid, `ESP_ERR_INVALID_SIZE` when erased).
- **`01_debugging_crash_capture.md` Practice 7 (`portDISABLE_INTERRUPTS()` vs Level 4 IWDT):** Verified against Xtensa ISA and ESP-IDF `portmacro.h`. `portDISABLE_INTERRUPTS()` sets `PS.INTLEVEL` to `XCHAL_EXCM_LEVEL` (3 on ESP32-S3), leaving the Level 4 Interrupt Watchdog (`xt_highint4`) unmasked.
- **`01_debugging_crash_capture.md` Practice 9 (Cross-core FreeRTOS mutex starvation on `esp_crypto_sha_aes_lock_acquire`):** Verified against FreeRTOS `queue.c` (`xQueueGenericSend`) and ESP-IDF `esp_crypto_lock.c`. `xSemaphoreGive()` increments `uxMessagesWaiting` and sends an asynchronous cross-core yield IPI rather than transferring mutex ownership directly to the blocked waiter on the other core; a tight loop on the releasing core re-enters `xSemaphoreTake()` and re-acquires the lock before the other core finishes servicing the IPI.
- **`01_debugging_crash_capture.md` Practice 11 (System clock persistence across soft/WDT/panic resets):** Verified that ESP-IDF on ESP32-S3 stores system time against the RTC timer (`CONFIG_ESP_TIME_FUNCS_USE_RTC_TIMER`), which survives non-power-on resets.
- **`02_power_battery.md` Practice 1 & 2 (`GPIO4` = `ADC1_CH3` and ADC2/Wi-Fi conflict):** Verified against ESP32-S3 datasheet pinout (`GPIO4` is `ADC1_CH3`) and ESP-IDF ADC documentation (ADC2 arbiter conflicts with Wi-Fi).
- **`02_power_battery.md` Practice 4 (`HWCDC` 100 ms timeout and sticky `connected` flag on unplug):** Verified against `arduino-esp32 2.0.14` `cores/esp32/HWCDC.cpp`. `tx_timeout_ms` starts at 0, is set to 100 ms upon the first host read interrupt, and `connected` is only cleared on a USB bus reset, causing unplugged prints to block for up to 100 ms per full 256-byte ring buffer while `(bool)Serial` stays true.
- **`03_board_inventory.md` Practice 1 (`ENABLE_CHIP_DEBUG_REPORT`):** Verified against `arduino-esp32 3.3.12` (`cores/esp32/Arduino.h` and `cores/esp32/main.cpp`). The macro defines `bool shouldPrintChipDebugReport(void) { return true; }` to override the weak default and run `printBeforeSetupInfo()` / `printAfterSetupInfo()`.
- **`03_board_inventory.md` Practice 2 (I2C address table):** Verified all 15 address mappings (`0x15` CST816, `0x18` ES8311/PCA9557, `0x20–0x27` XL9535/PCF8574, `0x34` AXP192/AXP2101/TCA8418, `0x38` FT6336/FT5x06, `0x3C/0x3D` SSD1306, `0x40` ES7210/INA219, `0x44` SHT4x, `0x51` PCF8563/PCF85063, `0x55` BQ27220, `0x5A` DRV2605, `0x5D/0x14` GT911, `0x68/0x69` MPU6050/BMI270, `0x6A/0x6B` QMI8658, `0x76/0x77` BME280/BMP280) against component datasheets.
- **`04_camera.md` Practice 1 & 2 (`esp32-camera` grab modes, DMA buffer rules, and S3 PSRAM clock Kconfig):** Verified `CAMERA_GRAB_WHEN_EMPTY` vs `CAMERA_GRAB_LATEST`, continuous DMA requiring JPEG when `fb_count >= 2`, `CONFIG_CAMERA_PSRAM_DMA` / `esp_camera_set_psram_mode()`, and ESP-IDF v5.5.1 `Kconfig.spiram` (40/80/120 MHz, 120 MHz experimental for Octal).

---

## Not assessed

- Live verification of exact GitHub star counts, push timestamps, commit hashes, and issue thread text on GitHub/esp3d.io (network and file access were prohibited by the review instructions).
- Empirical bench measurements reported from the author's hardware (`wb6–wb15` hash rates, OTA verification stopwatch times, ping latency distributions, and bench multimeter readings).
- Physical schematic verification of `T-Display-S3-AMOLED-Touch.pdf` V1.0 vs V2.0 beyond component datasheets and internal consistency of the text.
- Contents of other guides referenced by name or relative link (`WiFi errata`, `GUI guide`, `Bluetooth guide`, `appliance case study`) that were not inlined in the prompt.
