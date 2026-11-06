<!-- Raw output of the Codex review (codex:codex-rescue subagent, default model), 2026-11-03, as returned; scratchpad paths replaced. Input: the brief plus the four guides and the camera verification note, read from disk. Judged in reconciliation.md; this file is the record, not the conclusions. -->

### [HIGH-1] USB flush can prevent low-battery sleep indefinitely
- Document and location: `02_power_battery.md`, reference implementation, `shutdown()`: "Serial.flush(); esp_deep_sleep_start();"
- Claim in the guide: Setting a short transmit timeout makes serial safe after unplugging USB, including during shutdown.
- Why it is wrong / unsupported / risky: On the explicitly targeted Arduino 2.0.14 HWCDC backend, flush waits without a deadline while transmit bytes remain queued. With USB unplugged, shutdown can hang immediately before deep sleep and continue draining the battery.
- Evidence or reasoning: [Arduino 2.0.14 HWCDC.cpp, HWCDC::flush()](https://github.com/espressif/arduino-esp32/blob/2.0.14/cores/esp32/HWCDC.cpp) loops on queued data with `delay(5)`; `tx_timeout_ms` bounds acquisition of the lock, not that loop.
- Suggested fix: Remove the flush from battery shutdown or implement a bounded drain that abandons unsent output. Test sleep with USB physically disconnected and pending log output.

### [HIGH-2] Battery protection is disabled until NTP succeeds
- Document and location: `02_power_battery.md`, reference implementation, `sampler()`: "while (!clockIsSet()) vTaskDelay(5000 / portTICK_PERIOD_MS);"
- Claim in the guide: The sampler also implements the low-voltage shutdown guard.
- Why it is wrong / unsupported / risky: Every voltage check is after an unbounded clock wait. A battery-powered cold boot without working Wi-Fi/NTP can run the load until brownout or cell protection trips, defeating the central safety policy.
- Evidence or reasoning: Direct control-flow inspection: `readMilliVolts()`, `lowCount`, and `shutdown()` are unreachable while `clockIsSet()` is false. NTP availability has no bounded relationship to battery reserve.
- Suggested fix: Start voltage protection before application loads and independently of wall-clock synchronization; gate only dated logging on NTP. Require cell-level undervoltage protection because firmware sleep continues to consume power.

### [HIGH-3] Suspending arbitrary tasks can deadlock shutdown
- Document and location: `02_power_battery.md`, Practice 5 steps 3–5 and reference implementation: "vTaskSuspend(t)" and "wait 300 ms for any display transfer in flight to finish."
- Claim in the guide: Suspending the display/network tasks, then waiting, makes saving state and drawing the shutdown screen safe.
- Why it is wrong / unsupported / risky: A suspended task can retain a display, filesystem, serial, heap, or application mutex forever. The shutdown task then blocks when it tries to save or draw; waiting 300 ms cannot make the suspended owner release a lock. The hashing load is not explicitly quiesced either.
- Evidence or reasoning: FreeRTOS `vTaskSuspend()` stops scheduling the task; it does not unwind code, release owned mutexes, or acknowledge peripheral completion. This follows directly from the stated sequence.
- Suggested fix: Request cooperative shutdown and wait for bounded acknowledgments after tasks release their resources and stop transfers. Stop high-current workers and define a bounded fallback to sleep if acknowledgments fail.

### [HIGH-4] A heat sink is not a fix for an unverified camera supply
- Document and location: `04_camera.md`, Practice 3: "the voltage supply is too high for their internal 1.5V regulator" and "if you fit an OV5640, fit a heat sink"; repeated in the checklist.
- Claim in the guide: An OV5640 swap becomes acceptable with a heat sink and an octal-PSRAM S3.
- Why it is wrong / unsupported / risky: Connector similarity and a project README do not establish electrical compatibility. Cooling does not correct an excessive supply voltage, wrong regulator arrangement, or incompatible I/O levels. The guide turns a third-party overheating report into general hardware advice.
- Evidence or reasoning: Regulator loss is approximately `(Vin − Vout) × I`, but absolute-maximum voltage and sequencing constraints remain regardless of heat-sink temperature. No module-specific schematic or electrical limits are supplied.
- Suggested fix: Verify the exact sensor module's regulator, pinout, rails, I/O levels and sequencing against its documentation before connecting it. Recommend cooling only after electrical compatibility and thermal dissipation are established.

### [MEDIUM-5] Charge-current advice is unverified and its C-rate arithmetic is wrong
- Document and location: `02_power_battery.md`, Practice 1: "roughly 0.5 A, so a cell under about 1000 mAh is charged above 1C"; Sources: "the 'roughly 0.5 A' figure is from the TP4054/TP4056 family and should be checked against the datasheet."
- Claim in the guide: A TP4065 with 2.2 kΩ provides approximately 0.5 A, implying a 1000 mAh minimum for 1C.
- Why it is wrong / unsupported / risky: The source explicitly admits that the actual charger's formula was not checked, despite the hardware-fact tag. Even accepting 0.5 A, that is 0.5C for 1000 mAh and 1C for 500 mAh; cells between 500 and 1000 mAh are not above 1C on that assumption.
- Evidence or reasoning: C-rate equals charge current in amperes divided by capacity in ampere-hours. A formula from a similarly named IC is not evidence for this IC's programmed current or the cell's permitted charge rate.
- Suggested fix: Cite the exact TP4065 revision and measure charge current on this board. Correct the arithmetic and use the actual cell's specified charge-current limit rather than assuming 1C is acceptable.

### [MEDIUM-6] Voltage slope does not measure current
- Document and location: `02_power_battery.md`, Practice 6: "the slope in millivolts per hour against the cell's datasheet curve is the real current."
- Claim in the guide: A logged discharge-voltage slope provides an actual current measurement.
- Why it is wrong / unsupported / risky: Terminal voltage also depends on state of charge, load sag, relaxation, temperature, aging and chemistry. A datasheet discharge curve is conditional on its test current and temperature; a voltage slope does not uniquely determine current.
- Evidence or reasoning: Terminal voltage is approximately `OCV(SOC, T) − I × R` with additional dynamic polarization terms. The inverse problem is underdetermined from voltage alone.
- Suggested fix: Measure battery-side current with a shunt/current monitor and integrate charge or energy. Label curve-based estimates as approximate and state their assumptions.

### [MEDIUM-7] Resume hysteresis and reserve claims are not established by the reported experiment
- Document and location: `02_power_battery.md`, Practice 5: "roughly half the charge", "cannot restart the application into an immediate second shutdown", and "4.213 V after ten minutes resting on the charger, which is exactly that bounce."
- Claim in the guide: The selected 3.80/3.95 V thresholds establish approximately half-charge reserve and prevent rebound cycling.
- Why it is wrong / unsupported / risky: Loaded voltage does not establish a fixed state of charge. The quoted voltage rise includes charging and was measured near full charge, not at cutoff after removing only the load. It does not bound rebound at 3.80 V or prove the 150 mV hysteresis sufficient.
- Evidence or reasoning: Charging changes cell charge as well as polarization; internal resistance and load determine voltage recovery. The stated bench test resumed at 4.166 V and did not exercise low-battery repeated sleep or the actual cutoff.
- Suggested fix: Mark the reserve and rebound statements as hypotheses. Test a battery-only discharge through cutoff, repeated low-voltage wakes, and resume under the full intended load while measuring sleep current.

### [MEDIUM-8] SPIFFS ring creation and crash consistency are missing
- Document and location: `02_power_battery.md`, Practice 3: "Erased flash reads 0xFF, so a slot whose epoch is 0xFFFFFFFF is empty" and "one flash page per sample"; `01_debugging_crash_capture.md`, Practice 11: "the same cost as the original sample."
- Claim in the guide: A seek and 8-byte write produces a durable ring with erased-slot semantics and predictable flash cost.
- Why it is wrong / unsupported / risky: An application file does not expose erased raw flash automatically: the file must first exist, have its full length, and contain explicitly initialized slots. SPIFFS writes involve metadata, caching, copy-on-write and garbage collection; an interrupted record can have a plausible epoch and invalid payload, and cost is not fixed at one page.
- Evidence or reasoning: [Espressif SPIFFS notes](https://docs.espressif.com/projects/esp-idf/en/v5.5.6/esp32s3/api-reference/storage/spiffs.html) document variable write latency and possible corruption during power loss. No initialization, full-write checking, durability boundary, record checksum or recovery protocol is specified here.
- Suggested fix: Specify file creation/preallocation and slot initialization, check seek/write/flush results, and add sequence/version/checksum validation with a recoverable commit scheme. Remove the fixed page-cost claim and measure write amplification if it matters.

### [MEDIUM-9] The no-dump IWDT result escapes its measured scope
- Document and location: `01_debugging_crash_capture.md`, Practice 5: "The reset reason and the serial console are the only record of that class of crash"; checklist: "Expect no dump from the interrupt watchdog."
- Claim in the guide: Interrupt-watchdog crashes inherently leave no usable core dump.
- Why it is wrong / unsupported / risky: The table is explicitly a result on one IDF 4.4.6 build. Its subsequent universal wording can cause readers to accept a broken capture path as normal on other builds, including IDF 5.5.
- Evidence or reasoning: [IDF 5.5.1 Watchdogs, Interrupt Watchdog](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-reference/system/wdts.html) describes entry into the configured panic handler and a second-stage hard reset if handling fails; it does not exclude IWDT from core dumping.
- Suggested fix: Keep the result explicitly scoped to wb10 and its configuration. Require each build to test and investigate its own IWDT dump behavior rather than predicting absence as a pass criterion.

### [MEDIUM-10] The flash-read recipe ignores the actual partition table
- Document and location: `01_debugging_crash_capture.md`, Practice 6: "read-flash 0x3F0000 0x10000 dump.bin".
- Claim in the guide: This command reads the core dump.
- Why it is wrong / unsupported / risky: That address and length are specific to the stated huge-app layout, not to ESP32-S3 or core dumps generally. Following the recipe with another partition layout reads unrelated data, even though the guide already obtains the correct address and length at boot.
- Evidence or reasoning: [Arduino 2.0.14 huge_app.csv](https://github.com/espressif/arduino-esp32/blob/2.0.14/tools/partitions/huge_app.csv) places its dump at that address. `esp_core_dump_image_get()` returns the actual address and image size; partition-table APIs supply capacity.
- Suggested fix: Substitute the deployed partition's address and size, and show how to obtain them. Label the literal command as an example for that exact layout.

### [MEDIUM-11] A plausible dump size is not a valid dump
- Document and location: `01_debugging_crash_capture.md`, Practice 5 and reference implementation: "esp_core_dump_image_get() returns ESP_OK and a size when a dump is present" and "else Serial.println(\"coredump: none\");".
- Claim in the guide: The boot message reliably distinguishes a captured dump from no dump.
- Why it is wrong / unsupported / risky: An interrupted write can leave a plausible size but invalid payload. Conversely, missing partitions and read errors are all printed as "none", hiding broken capture configuration.
- Evidence or reasoning: [IDF 5.5.1 core_dump_flash.c](https://github.com/espressif/esp-idf/blob/v5.5.1/components/espcoredump/src/core_dump_flash.c), `esp_core_dump_image_get()`, checks partition discovery and size bounds; integrity checking is a separate `esp_core_dump_image_check()` operation.
- Suggested fix: Report the actual error name and distinguish absent, corrupt, unreadable and valid dumps. Validate integrity before calling a dump usable.

### [MEDIUM-12] Retained RTC records need validation and cannot prove power loss
- Document and location: `01_debugging_crash_capture.md`, Practice 1: "a missing snapshot itself tells you the board lost power" and "refreshed about once a second".
- Claim in the guide: RTC retention alone makes the previous-run snapshot trustworthy and its absence diagnostic.
- Why it is wrong / unsupported / risky: `RTC_NOINIT_ATTR` prevents startup initialization; it does not authenticate retained bytes, detect a changed structure after OTA, or make a multi-field heartbeat atomic. Reset during refresh can leave a mixed record, while a missing/invalid record can reflect initialization, corruption or reset-domain behavior rather than power loss.
- Evidence or reasoning: A heartbeat spans multiple stores, potentially including 64-bit fields on a 32-bit CPU. No magic/version/length/checksum or committed-record protocol is specified for this snapshot.
- Suggested fix: Use versioned, checksummed records with a sequence/commit mechanism, preferably two alternating copies. Treat invalid retention as "previous snapshot unavailable" and combine it with reset reasons rather than inferring power loss uniquely.

### [MEDIUM-13] Healthy heap and Wi-Fi status do not exclude their subsystems
- Document and location: `01_debugging_crash_capture.md`, Practice 1: "That ruled out leaks, Wi-Fi and the pool before any other tool was involved."
- Claim in the guide: Seven last-seen snapshots exclude memory, Wi-Fi and the remote service as causes.
- Why it is wrong / unsupported / risky: Aggregate free heap does not exclude fragmentation, a task-stack failure, corruption or a short-lived allocation. Connected Wi-Fi and normal recent hash rate do not exclude a Wi-Fi ISR/driver problem or network-triggered application bug, particularly for an interrupt watchdog.
- Evidence or reasoning: The snapshot is sampled about a second apart and records coarse state, not the faulting execution path. A connection status does not establish correct operation of all driver critical sections.
- Suggested fix: Say these observations made sustained heap exhaustion and a prolonged disconnect less likely. Leave subsystem causality open until backtraces or controlled reproduction establish it.

### [MEDIUM-14] psramFound is initialization state, not merely a board-setting assertion
- Document and location: `03_board_inventory.md`, Practice 1: "psramFound() is not a hardware check"; `04_camera.md`, Practice 1: "The wrong choice does not fail loudly".
- Claim in the guide: Prebuilt S3 libraries make `psramFound()` untrustworthy as evidence of detected RAM, and a wrong RAM bus mode silently passes.
- Why it is wrong / unsupported / risky: The statement omits the boot-initialization configuration that changes which layer performs detection. It incorrectly generalizes a possible configuration-specific symptom into normal Arduino behavior. An application allocation test is useful but cannot recover startup that already aborted.
- Evidence or reasoning: [Arduino 3.3.12 esp32-hal-psram.c](https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/esp32-hal-psram.c) returns `spiramDetected`, setting it after initialization/testing when these run in Arduino; with `CONFIG_SPIRAM_BOOT_INIT`, initialization belongs to IDF startup. Failure handling depends on configuration.
- Suggested fix: Explain both initialization paths and cite the exact prebuilt configuration for any exception. Keep size/allocation checks as additional validation, and acknowledge boot-time detection errors or aborts for a mismatched mode.

### [MEDIUM-15] One buffer with WHEN_EMPTY can return an old snapshot
- Document and location: `04_camera.md`, Practice 2: "For a snapshot publisher that must not serve a stale frame: one buffer and WHEN_EMPTY".
- Claim in the guide: These settings guarantee a fresh capture on request.
- Why it is wrong / unsupported / risky: The driver can capture into its available buffer before the application asks, queue the completed frame, then wait because no buffer is free. The next request receives that queued frame, potentially much older than the request.
- Evidence or reasoning: [Pinned esp32-camera cam_hal.c](https://github.com/espressif/esp32-camera/blob/281d951f75b6559adec3cdb8cf076366da103880/driver/cam_hal.c), `cam_task()` queues frames and `cam_take()` receives from the queue; application demand is not the acquisition trigger.
- Suggested fix: Define freshness using the frame's monotonic timestamp and discard/return frames older than the request until a sufficiently recent capture arrives, with a timeout. Do not claim grab mode alone guarantees freshness.

### [MEDIUM-16] The quad-PSRAM memory ceiling is not demonstrated
- Document and location: `04_camera.md`, Practices 1–2: "only 4MB addressable" and "two UXGA JPEG buffers plus the AVI or stream buffers do not leave room"; `05_camera_repos_verification_note.md`, first table row repeats the 4 MB comment.
- Claim in the guide: Quad PSRAM inherently leaves too little memory for two UXGA JPEG buffers, justifying a general one-buffer rule above XGA.
- Why it is wrong / unsupported / risky: Bus width determines transfer behavior, not an inherent 4 MB S3 address limit. The quoted project comment does not establish a chip limitation, and no buffer sizes, allocation configuration, remaining heap or largest block are supplied for the asserted arithmetic.
- Evidence or reasoning: ESP32-S3 has a substantially larger external-memory virtual address space than classic ESP32's directly mapped window; [Espressif External RAM documentation](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/external-ram.html) describes up to 32 MB shared virtual space and mapping bounded by available space. A particular project's 4 MB observation requires its own configuration evidence.
- Suggested fix: Retain the 4 MB statement only as an attributed, unverified project comment until explained. Supply actual allocated JPEG/AVI/network sizes and heap measurements, and scope any frame-size restriction to the measured board/application.

### [MEDIUM-17] PDM restriction is project/resource-specific, not a chip capability
- Document and location: `04_camera.md`, Practice 4: "a PDM microphone only on the S3".
- Claim in the guide: Classic ESP32 cannot receive a PDM microphone.
- Why it is wrong / unsupported / risky: Classic ESP32 supports PDM receive and PDM-to-PCM conversion on I2S0. A camera application may already occupy that peripheral, which is a resource conflict rather than missing PDM support.
- Evidence or reasoning: [IDF 5.5.1 I2S, Overview of All Modes](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32/api-reference/peripherals/i2s.html) lists ESP32 PDM-to-PCM on I2S0 and LCD/camera on I2S0.
- Suggested fix: Say the project's simultaneous camera/audio configuration supports PDM on S3, and explain the classic ESP32 I2S0 conflict. Keep hardware capability separate from application support.

### [MEDIUM-18] The MQTT publisher is incorrectly included in the MIT shipping advice
- Document and location: `04_camera.md`, Practice 5 How: "the RTSP library, the IDF publishers and the MicroPython module are MIT"; its table says "the mqtt one has no licence file"; `05_camera_repos_verification_note.md` says "all MIT except mqtt".
- Claim in the guide: The IDF publisher family can uniformly be treated as MIT-licensed.
- Why it is wrong / unsupported / risky: This directly contradicts the guide's own exception and verification record. A sibling project's MIT license does not establish the MQTT repository's license; absence of a root license file also does not alone establish the status of every source file.
- Evidence or reasoning: Internal comparison of the quoted table, shipping recommendation and verification-note row; no external legal interpretation is needed to identify the unsupported grouping.
- Suggested fix: Explicitly exclude MQTT from the MIT assertion and label its license unverified pending a check of file headers and applicable grants. Do not recommend shipping it on the sibling-license assumption.

### [MEDIUM-19] The SD inventory probe does not cover the camera board's SDMMC slot
- Document and location: `03_board_inventory.md`, Practice 2 and reference implementation: "The card slot. SD.begin(cs, spi)" and "if (SD.begin(sd_cs))"; `04_camera.md`, Practice 6 calls these probes "the framework-neutral version of the same check."
- Claim in the guide: Filling in the board's pins makes this a generic card-slot inventory probe.
- Why it is wrong / unsupported / risky: The implementation uses default SPI and takes only chip select; it never configures the board's SPI clock/data pins or accepts the stated `spi` object. An SDMMC-wired slot, such as the worked camera board's CLK/CMD/D0 wiring, requires a different driver and configuration. A failed probe does not mean no card.
- Evidence or reasoning: Arduino `SD` is the SPI SD wrapper; `SD_MMC` configures the native SDMMC host. The camera guide supplies SDMMC CLK/CMD/D0 rather than an SPI CS/MISO/MOSI map.
- Suggested fix: Provide separate SPI and SDMMC probes with explicit bus pins and supported bus widths. Report "not configured/unsupported probe" separately from initialization failure or card absence.

### [MEDIUM-20] Flash encryption is conflated with OTA image authentication
- Document and location: `03_board_inventory.md`, Practice 2: "already locked" and "whether a plain OTA image will boot."
- Claim in the guide: Flash-encryption and secure-boot booleans alone classify OTA image acceptability and readout access.
- Why it is wrong / unsupported / risky: Flash encryption protects stored bytes; normal OTA can receive plaintext and encrypt while writing. Secure boot concerns signatures. Download-mode restrictions, key trust and anti-rollback settings are additional state, so neither boolean is a complete "locked" classification.
- Evidence or reasoning: [IDF 5.5.1 Flash Encryption](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/security/flash-encryption.html) distinguishes encrypted storage, OTA updates and download restrictions; authentication is a separate secure-boot concern.
- Suggested fix: Report the two booleans without calling them a complete lock state. Explain plaintext OTA versus signed images and identify additional download-policy/anti-rollback checks when those decisions are in scope.

### [MEDIUM-21] Exported dumps and inventory reports can expose sensitive data
- Document and location: `01_debugging_crash_capture.md`, Practice 6: "Read the partition with esptool, decode"; `03_board_inventory.md`, Practice 1: "paste the two blocks into the project's notes" and reference implementation: "mac %012llx".
- Claim in the guide: These are routine artifacts to retain and share, with only the partition-map exposure mentioned.
- Why it is wrong / unsupported / risky: Core dumps can include task-stack credentials, tokens and application data; inventory output deliberately contains a stable device identifier. ELF files may embed source paths and strings. Public issue attachments or committed notes can therefore leak more than hardware layout.
- Evidence or reasoning: Core dumping copies memory used by tasks; the guide's own ELF discussion demonstrates embedded source paths. The inventory explicitly prints the eFuse MAC.
- Suggested fix: Add one explicit artifact-handling rule: restrict raw dump/ELF/log access, inspect before sharing, and redact stable identifiers or secrets from public reports. No literal personal local path, email address or named private repository was found in these five texts.

### [MEDIUM-22] Back-stamping mixes uptime units unless converted
- Document and location: `01_debugging_crash_capture.md`, Practice 11: "monotonic uptime from esp_timer_get_time()" and "fix_epoch - (fix_uptime - entry_uptime)".
- Claim in the guide: The stated subtraction produces an epoch timestamp.
- Why it is wrong / unsupported / risky: `esp_timer_get_time()` returns microseconds, while the guide's `time(NULL)` epochs and sample boundaries are seconds. Implementing the formula literally produces wildly incorrect dates.
- Evidence or reasoning: Dimensional analysis: seconds minus microseconds is invalid. IDF `esp_timer_get_time()` is an `int64_t` microsecond counter since timer initialization.
- Suggested fix: Specify units for every field and divide the uptime difference by 1,000,000 for second-resolution epochs, or use a consistent microsecond representation throughout. Handle rounding explicitly.

### [MEDIUM-23] The ADC2/Wi-Fi prohibition is not portable to the S3 baseline
- Document and location: `02_power_battery.md`, Practice 2: "ADC2 is unusable while Wi-Fi is on, ADC1 is fine (e)."
- Claim in the guide: Wi-Fi categorically prevents ADC2 measurements on the board discussed.
- Why it is wrong / unsupported / risky: This carries the classic ESP32 restriction over to S3 without qualifying the target and driver version. ADC1 remains a sensible choice, but S3 ADC2 has arbitration, and the IDF 5.5.1 oneshot API documents coordinated access rather than a blanket prohibition.
- Evidence or reasoning: [IDF 5.5.1 S3 ADC Oneshot, Hardware Limitations](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-reference/peripherals/adc_oneshot.html) says the driver protects sharing with Wi-Fi; reads can fail with a timeout and invalid data. This does not establish identical behavior for the guide's older Arduino ADC wrapper.
- Suggested fix: Scope the warning to the chip and ADC API actually tested. For S3/IDF 5.5, describe ADC2 contention and error handling, while retaining ADC1 as the preferred simple battery-measurement choice.

### [LOW-24] The guides do not share the version baseline claimed by the inventory
- Document and location: `03_board_inventory.md`, introduction: "arduino-esp32 3.3.12 (ESP-IDF 5.5), the pin the other guides use"; `01_debugging_crash_capture.md`, Practice 7: "esp_task_wdt_init(10, true)".
- Claim in the guide: The collection uses one common core/IDF pin.
- Why it is wrong / unsupported / risky: Guides 01 and 02 explicitly target Arduino 2.0.14/IDF 4.4.6. Their labeling makes the old watchdog call legitimate within that scope, but the inventory's common-baseline statement is false and encourages copying it into IDF 5.5, where it does not compile.
- Evidence or reasoning: [IDF 5.5.1 TWDT API](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-reference/system/wdts.html) uses `esp_task_wdt_init(const esp_task_wdt_config_t*)`; reconfiguration uses `esp_task_wdt_reconfigure()` and timeout configuration is in milliseconds.
- Suggested fix: Publish an explicit per-guide version matrix. If 3.3.12 compatibility is intended, add a checked 5.5 variant rather than silently treating the 2.0.14 excerpts as current.

### [LOW-25] The Classic BT column says yes for chips without Classic BT
- Document and location: `03_board_inventory.md`, Practice 2 capability matrix: "BT Classic" contains "yes*" for S3, C3, C6 and C5.
- Claim in the guide: The table's primary cells classify these targets as supporting Classic BT.
- Why it is wrong / unsupported / risky: The footnote correctly retracts those cells, but a capability router should not require readers to negate the table. `SOC_BT_SUPPORTED` is a controller-presence macro rather than a Classic capability flag.
- Evidence or reasoning: The guide's own footnote distinguishes these meanings; the S3/C-series radios listed here support BLE rather than Classic.
- Suggested fix: Put "no" in those Classic BT cells and retain the macro caveat below the table. Keep any controller-presence column separately labeled.

### [LOW-26] Verification and evidence labels overstate what was established
- Document and location: `05_camera_repos_verification_note.md`, opening: "Every claim was checked"; `04_camera.md`, Practice 6: "every one reports that most 'camera init' failures are a wrong board selection"; `02_power_battery.md`, tag table: "(h) Hardware fact from the LilyGo schematic ... or ... library".
- Claim in the guide: All project support/failure-frequency claims and hardware facts carry direct verification of the stated kind.
- Why it is wrong / unsupported / risky: The note establishes selected profiles and README statements, not a failure-frequency report from all seven projects. It explicitly finds no RE:1.0 profile in esp32cam-rtsp. The battery guide also redefines the repository's datasheet tag to include schematic/library evidence and applies it to a charger-current inference its Sources disclaims.
- Evidence or reasoning: Direct comparison of the note's rows, guide 04's universal wording, guide 02's source admission, and the brief's evidence-tag definitions. No build or hardware execution is claimed for the camera work.
- Suggested fix: Replace universal verification language with the specific files and claims checked; scope failure-frequency advice to the project actually making it. Use source/vendor tags for schematics and library code, datasheet tags only for identified datasheets, and inference tags for extrapolations.

## Checked and found correct

- `03_board_inventory.md`: `ENABLE_CHIP_DEBUG_REPORT` is a real Arduino 3.3.12 macro overriding `shouldPrintChipDebugReport()`; [Arduino.h](https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/Arduino.h) defines it.
- `03_board_inventory.md`: the selected `SOC_*_SUPPORTED` checks using `#ifdef` are valid for the listed capability macros in the inspected 5.5.1 headers; S3 and P4 have RGB/I80 LCD support, and C5 has IEEE 802.15.4 support. [S3 headers](https://github.com/espressif/esp-idf/blob/v5.5.1/components/soc/esp32s3/include/soc/soc_caps.h), [P4 headers](https://github.com/espressif/esp-idf/blob/v5.5.1/components/soc/esp32p4/include/soc/soc_caps.h), [C5 headers](https://github.com/espressif/esp-idf/blob/v5.5.1/components/soc/esp32c5/include/soc/soc_caps.h).
- `01_debugging_crash_capture.md`: IDF reset reasons can preserve a panic/watchdog hint despite an underlying software reset. [S3 reset_reason.c](https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_system/port/soc/esp32s3/reset_reason.c) implements that mapping.
- `01_debugging_crash_capture.md` and `02_power_battery.md`: RTC-backed system time can survive non-power-on resets under the default timer configuration; this is conditional on that configuration. [IDF 5.5.1 System Time](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-reference/system/system_time.html).
- `01_debugging_crash_capture.md`: a blank coredump size word produces `ESP_ERR_INVALID_SIZE`; normal `free()` is valid for capability-allocated PSRAM in the inventory example. [Core-dump source](https://github.com/espressif/esp-idf/blob/v5.5.1/components/espcoredump/src/core_dump_flash.c), [External RAM allocator documentation](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/external-ram.html).
- `02_power_battery.md`: the Arduino 2.0.14 HWCDC source does implement the automatic initial 100 ms timeout behavior and an explicit timeout override. This does not bound flush. [HWCDC.cpp](https://github.com/espressif/arduino-esp32/blob/2.0.14/cores/esp32/HWCDC.cpp).
- `04_camera.md` and `05_camera_repos_verification_note.md`: the unusual S3 PSRAM statement is correctly sourced: 120 MHz quad is labeled stable, while 120 MHz octal is experimental with temperature-related risks. [IDF 5.5.1 Kconfig.spiram](https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_psram/esp32s3/Kconfig.spiram).
- `04_camera.md`: CameraWebServer uses the stated 20 MHz XCLK, JPEG qualities, PSRAM-dependent buffer settings, DRAM/SVGA fallback, and subsequent QVGA sensor setting in the JPEG path. [Arduino 3.3.12 example](https://github.com/espressif/arduino-esp32/blob/3.3.12/libraries/ESP32/examples/Camera/CameraWebServer/CameraWebServer.ino).
- `04_camera.md`: the base camera pin count is fourteen: eight data, XCLK/PCLK/VSYNC/HREF, and two SCCB signals; optional reset/power controls add pins. The listed SDMMC signal counts of three and six are consistent with 1-bit and 4-bit buses.

## Not assessed

- Compilation, linking, builds, flashing, cloning and hardware tests were not performed; trimmed application helpers and private-fork implementations are unavailable for full review.
- Field reset counts, heap/hash-rate measurements, crypto-lock timing, Wi-Fi latency, ADC accuracy, sleep current and charge behavior cannot be independently established from the text.
- Exact LilyGo revision wiring, TP4065 programmed current, cell specifications, RE:1.0 clone electrical compatibility and the three-project pin-map agreement were not independently established against the physical boards and original schematics/datasheets.
- All third-party repositories, issues, release assets, star/push snapshots and license files were not exhaustively re-audited at their pins; the supplied verification note is evidence of what its author reports checking, not independent reproduction here.
- Linked repository guides outside these five files, private source code and actual host-port behavior were not assessed. The external-RAM page available during this review resolved to newer documentation; it supports the S3 architectural distinction, not independent verification of every 5.5.1 mapping configuration.
