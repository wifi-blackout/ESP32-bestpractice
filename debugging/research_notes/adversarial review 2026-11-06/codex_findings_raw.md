<!-- Raw output of Codex (openai-codex plugin, fresh thread, 3 min 41 s), unedited apart from this header. Line numbers refer to the reviewer's line-numbered copies. -->

### [HIGH-1] The USB flush guard can still prevent low-battery shutdown
- Document and location: `02_power_battery.md`, Practice 4, line 47; reference implementation, lines 85 and 117: “Call it only when the flag says a host is reading”.
- Claim in the guide: `(bool)Serial && Serial.availableForWrite() > 0` makes an unbounded `Serial.flush()` safe.
- Why it is wrong / unsupported / risky: Available buffer space does not prove that a host is draining it. The predicate can pass with queued data and some space remaining after disconnection. A host can also stop reading between the check and flush. Either case can strand the low-battery shutdown before deep sleep.
- Evidence or reasoning: This follows from the guide’s own description of the persistent connected flag and unbounded flush. Buffer capacity is not a progress guarantee.
- Suggested fix: Omit `Serial.flush()` from this safety path, or use a drain operation with a deadline that cannot prevent sleep.

### [HIGH-2] Suspending arbitrary tasks can deadlock the shutdown
- Document and location: `02_power_battery.md`, Practice 5, line 59; reference implementation, lines 105–109: “`vTaskSuspend(t)`” followed by “`saveState()`” and “`drawLowBatteryScreen(mv)`”.
- Claim in the guide: Suspending the display and network tasks, then waiting 300 ms, provides a workable shutdown sequence.
- Why it is wrong / unsupported / risky: A suspended task can own a display, filesystem, allocation or application mutex needed by the remaining shutdown code. Waiting does not release that mutex. The guard can hang while the battery continues discharging.
- Evidence or reasoning: `vTaskSuspend()` preserves the suspended task’s execution state and owned resources. Line 59 acknowledges this problem, but the executable example retains it.
- Suggested fix: Use cooperative stop requests and acknowledgements at safe points, with a bounded wait and a fallback that still reaches sleep.

### [HIGH-3] Waiting indefinitely for BOOT release defeats the battery guard
- Document and location: `02_power_battery.md`, Practice 5, lines 65 and 125: “`while (digitalRead(0) == LOW) delay(10);`”.
- Claim in the guide: Wait for button release before returning a low-battery wake to sleep.
- Why it is wrong / unsupported / risky: A held button, stuck switch or grounded GPIO0 keeps the processor awake indefinitely precisely when the cell is below the resume threshold.
- Evidence or reasoning: The loop has no timeout. Preventing an immediate ext0 wake is necessary, but staying awake is not the only solution.
- Suggested fix: Bound the release wait; if GPIO0 remains low, enter timer-only deep sleep and reconsider the button on a later wake.

### [HIGH-4] Turning the load off does not make an excessive charging current safe
- Document and location: `02_power_battery.md`, Practice 1, line 21: “fit a cell the programmed current suits, or charge with the load off”.
- Claim in the guide: Charging with the application load off is an alternative to using a cell suited to the programmed current.
- Why it is wrong / unsupported / risky: Turning off the application does not reduce the charger’s programmed battery current. A small cell can still receive approximately 480 mA, exceeding its permitted charge rate; battery temperature also remains unmonitored.
- Evidence or reasoning: The guide’s stated TP4065 programming relationship sets the charging current independently of whether the ESP32 is doing useful work. Removing nearby heat helps temperature, not cell current compatibility.
- Suggested fix: Require a cell rated for the programmed current, or change that current. Describe charging with the load off only as an additional thermal precaution.

### [MEDIUM-1] The wake-button read needs RTC GPIO reconfiguration
- Document and location: `02_power_battery.md`, Practice 5 reference implementation, lines 123–125: “`cause == ESP_SLEEP_WAKEUP_EXT0`” followed by “`digitalRead(0)`”.
- Claim in the guide: GPIO0 can immediately be read as an ordinary digital GPIO after ext0 wake.
- Why it is wrong / unsupported / risky: The ext0 wake pad remains configured as RTC IO. The release loop does not explicitly restore its digital GPIO configuration, so it cannot reliably serve as the proposed release test.
- Evidence or reasoning: ESP-IDF’s Sleep Modes documentation, “External wakeup (ext0),” requires `rtc_gpio_deinit()` before using the wake pad as digital GPIO after wake. I believe Arduino’s `digitalRead()` does not perform that reconfiguration.
- Suggested fix: Call `rtc_gpio_deinit(GPIO_NUM_0)` and configure the input appropriately before testing release, while retaining the separate panel hold.

### [MEDIUM-2] The sampler does not enforce the claimed one-minute debounce
- Document and location: `02_power_battery.md`, Practice 5, line 57: “act on the fourth, one minute below”; reference implementation, lines 92–96.
- Claim in the guide: Four low readings represent a minute of sustained low voltage.
- Why it is wrong / unsupported / risky: The next log boundary can shorten the delay below 15 seconds, and that extra reading increments the same counter. For example, readings at boundary−1, boundary, boundary+15 and boundary+30 trigger after only 31 seconds between first and fourth readings.
- Evidence or reasoning: `min(toBoundary, CHECK_S)` controls every guard iteration. Even four regularly spaced readings span only 45 seconds between first and fourth.
- Suggested fix: Measure sustained-low duration with a monotonic clock, independently of the wall-clock logging cadence.

### [MEDIUM-3] The inventory sketch’s SDMMC probe is not portable across its listed targets
- Document and location: `03_board_inventory.md`, reference implementation, lines 117 and 195–198: “`SD_MMC.setPins(sd_clk, sd_cmd, sd_d0);`”.
- Claim in the guide: The inventory sketch supports the chips in its capability table, with unused probes disabled by negative pin arguments.
- Why it is wrong / unsupported / risky: Runtime arguments cannot suppress compilation of unsupported APIs. The classic ESP32 does not provide the GPIO-matrix `setPins()` API described in the camera guide; targets without an SDMMC host need the entire SDMMC probe excluded.
- Evidence or reasoning: `04_camera.md`, Practice 4, explicitly says `setPins()` exists only under `SOC_SDMMC_USE_GPIO_MATRIX`. I believe the pinned `SD_MMC.h` declarations follow these target guards.
- Suggested fix: Guard the SDMMC include and probe with `SOC_SDMMC_HOST_SUPPORTED`, and guard `setPins()` with `SOC_SDMMC_USE_GPIO_MATRIX`. Use the fixed slot pins on classic ESP32.

### [MEDIUM-4] Discarding one frame does not guarantee a fresh snapshot
- Document and location: `04_camera.md`, Practice 2, line 40: “Take a frame, return it and take the next one”; checklist, line 111.
- Claim in the guide: Taking and returning one frame makes the next frame fresh relative to the request.
- Why it is wrong / unsupported / risky: With multiple buffers, another previously captured frame can remain queued. A capture already in progress can also have begun before the request. The advice does not specify a single-buffer configuration or a freshness criterion.
- Evidence or reasoning: The same paragraph acknowledges that the first `fb_count` frames under `WHEN_EMPTY` might be old. One discard cannot generally eliminate that backlog.
- Suggested fix: Repeatedly obtain and return frames until the capture timestamp satisfies the required freshness threshold, with a timeout and matching clock units.

### [MEDIUM-5] Error 0x106 does not uniquely mean that no sensor answered
- Document and location: `04_camera.md`, Practice 6, line 84: “Either way the sensor never answered on its control bus”; common mistakes, line 128.
- Claim in the guide: Both 0x105 and the newer 0x106 establish absence of an SCCB response.
- Why it is wrong / unsupported / risky: `ESP_ERR_NOT_SUPPORTED` can also describe a responding device that the enabled sensor detectors do not recognize or support. The numeric code alone cannot establish electrical silence.
- Evidence or reasoning: I believe `driver/esp_camera.c::camera_probe()` also uses `ESP_ERR_NOT_SUPPORTED` when sensor identification fails. The exact return sites at `281d951` were not re-read for this review.
- Suggested fix: Describe 0x106 as failure to identify a supported sensor and use the preceding probe log to distinguish no response from unsupported identification.

### [MEDIUM-6] The ADC2 advice converts an intermittent failure into a universal result
- Document and location: `02_power_battery.md`, Practice 2, line 29: “reports 0 V from the moment Wi-Fi comes up”; `03_board_inventory.md`, Practice 2, line 60, and common mistakes, line 236.
- Claim in the guide: ADC2 reads return zero continuously whenever Wi-Fi is running, including on S3 and IDF 5.
- Why it is wrong / unsupported / risky: These passages themselves distinguish the classic IDF-4.4 restriction from S3 reads that “may fail” and IDF-5 arbitration. A failure’s representation does not establish that every read fails.
- Evidence or reasoning: The quoted ADC documentation describes target-dependent contention. I believe the stated Arduino zero-initialization behavior explains failed raw reads, not every ADC2 read while Wi-Fi is active.
- Suggested fix: Say that contention can produce zero readings, silently on the stated raw-read path. Retain ADC1 as the recommendation without claiming universal continuous failure.

### [MEDIUM-7] Calibration does not establish one-percent absolute accuracy
- Document and location: `02_power_battery.md`, Practice 2, line 29: “The eFuse-calibrated `analogReadMilliVolts()` is good to about a percent”.
- Claim in the guide: Factory calibration generally establishes approximately one-percent accuracy.
- Why it is wrong / unsupported / risky: Accuracy depends on target, attenuation, input voltage, calibration availability and analog circuitry. A single multiplier corrects gain at the calibration point; it does not remove offset or nonlinearity. Classic ESP32 calibration can also use a default reference when suitable eFuse data is absent.
- Evidence or reasoning: ESP-IDF ADC Calibration distinguishes line-fitting calibration sources and chip-specific schemes. The supplied one-board measurements support that board’s observed result, not a general accuracy specification.
- Suggested fix: Present one percent as the observed result over the measured conditions, and require calibration availability and measurements across the intended battery range.

### [MEDIUM-8] JTAG-aware panic handling is omitted from the reboot explanation
- Document and location: `01_debugging_crash_capture.md`, Practice 13, line 155: “a live post-mortem needs the GDB-stub panic handler, which means rebuilding the IDF libraries”.
- Claim in the guide: The print-and-reboot setting prevents debugger inspection of a panic unless the libraries are rebuilt for GDB stub.
- Why it is wrong / unsupported / risky: ESP-IDF can detect an attached JTAG debugger and stop into it despite the ordinary print-and-reboot policy. GDB stub is a separate debugging route, not a prerequisite for catching a panic through JTAG.
- Evidence or reasoning: ESP-IDF Fatal Errors documents `CONFIG_ESP_DEBUG_OCDAWARE` and debugger-attached panic behavior. I believe the relevant prebuilt configuration enables it; that sdkconfig line was not independently inspected here.
- Suggested fix: Check and state the pinned `CONFIG_ESP_DEBUG_OCDAWARE` value. Distinguish an already attached debugger catching the fault from attaching after an unattended reboot.

### [MEDIUM-9] An absent RTC snapshot does not prove power loss
- Document and location: `01_debugging_crash_capture.md`, Practice 1, line 22: “a missing snapshot itself tells you the board lost power”.
- Claim in the guide: Missing snapshot implies power loss.
- Why it is wrong / unsupported / risky: The new clearing rule explicitly creates another case: a second reset after consumption but before the next heartbeat. A first boot of this instrumentation likewise has no prior snapshot.
- Evidence or reasoning: This is a direct contradiction within line 22. Retention capability does not prove that valid data was written before reset.
- Suggested fix: Say that absence means no valid retained snapshot is available, and interpret it alongside the reset reason.

### [MEDIUM-10] A pending OTA image has no bounded failure path in the example
- Document and location: `01_debugging_crash_capture.md`, Practice 12, lines 145–149: “if it depends on a service that happens to be down, a good build is reverted too”.
- Claim in the guide: Waiting for a pool-accepted share automatically reverts a build when the service is unavailable.
- Why it is wrong / unsupported / risky: Pending verification is not a self-test timer. Without a reset or explicit invalidation, the image simply remains pending; an application that hangs without triggering a watchdog can remain there indefinitely.
- Evidence or reasoning: The described OTA state machine aborts an unconfirmed image on a subsequent boot. The shown code supplies neither a self-test deadline nor an explicit failure action.
- Suggested fix: Define a bounded local self-test and explicit failure/reset policy; use external-service acceptance only with a deliberate outage policy.

### [LOW-1] Rollback requires a usable fallback image
- Document and location: `01_debugging_crash_capture.md`, Practice 12, line 147: “boots the previous slot”.
- Claim in the guide: An unconfirmed reset always restores the previous application.
- Why it is wrong / unsupported / risky: Recovery requires a bootable eligible fallback image and appropriate partition/bootloader configuration; the hook alone does not establish those prerequisites.
- Evidence or reasoning: ESP-IDF OTA rollback selection depends on available valid applications, not merely the existence of another slot.
- Suggested fix: Add one prerequisite line requiring a known-good fallback and a bench test of the complete rollback cycle.

### [LOW-2] A line-high check cannot establish that I2C pull-ups are adequate
- Document and location: `03_board_inventory.md`, Practice 2, line 61: “First set both pins `INPUT_PULLUP` and read them”.
- Claim in the guide: This check detects the missing-pull-up condition associated with failed scans.
- Why it is wrong / unsupported / risky: Enabling internal pull-ups can make an otherwise floating bus read high. That establishes neither external pull-up presence nor sufficiently fast rise time at the selected bus speed.
- Evidence or reasoning: Static input level and dynamic RC rise time are different electrical properties.
- Suggested fix: Describe this as a held-low check only; separately require suitable pull-ups and rise time.

### [LOW-3] New third-party debugger claims lack version pins
- Document and location: `01_debugging_crash_capture.md`, Practice 13, lines 155–157; Sources, line 292: “openocd-esp32” and “pioarduino platform-espressif32”.
- Claim in the guide: These projects establish watchdog handling and PlatformIO board defaults for the documented setup.
- Why it is wrong / unsupported / risky: Neither source has a commit or release pin. The document otherwise describes a particular older PlatformIO framework setup, so an unspecified pioarduino board definition does not establish that environment’s behavior.
- Evidence or reasoning: The supplied repository convention requires pinned commits or dated documents for third-party claims.
- Suggested fix: Pin both projects and identify the platform/OpenOCD package actually used with this framework.

### [LOW-4] Camera source claims use the documentation evidence tag
- Document and location: `04_camera.md`, Practice 6, line 84: “the pinned commit returns `0x106` … (e)”; Practice 4, line 56: “(s, arduino-esp32 3.3.12 `SD_MMC.cpp`)”.
- Claim in the guide: The local evidence legend permits Espressif source under `(e)`, while another passage uses `(s)`.
- Why it is wrong / unsupported / risky: The repository convention reserves `(e)` for Espressif documentation and `(b)/(s)` for inspected pinned source. The camera legend redefines `(e)` to include source and does not define `(s)`.
- Evidence or reasoning: The supplied convention and camera legend conflict directly.
- Suggested fix: Define and consistently use `(s)` for inspected source, reserving `(e)` for documentation.

## Checked and found correct

Checked against the supplied text, API knowledge and arithmetic; pinned source lines were not independently re-opened:

- `strcasecmp()` with `<strings.h>` is an appropriate implementation of `ieq()`.
- The back-stamp formula correctly converts microsecond uptime differences to epoch seconds.
- IDF 5 uses `esp_task_wdt_reconfigure()` to reconfigure an initialized task watchdog.
- Deferring OTA confirmation and confirming through `esp_ota_mark_app_valid_cancel_rollback()` matches the rollback model. I believe the stated `verifyRollbackLater()` hook matches core 2.0.14.
- Keeping the low-voltage guard outside the clock-validity gate fixes the pre-NTP protection gap.
- Checking battery voltage before releasing the panel hold preserves the intended low-power check sequence, provided the omitted re-sleep branch is implemented.
- Ext0 is level-triggered; sleeping with its active level still asserted can cause immediate wake.
- A 200 kΩ divider draws 21 µA at 4.2 V and 19 µA at 3.8 V.
- The stated TP4065 formula yields approximately 477 mA at 2.2 kΩ, with resistance in ohms and current in amperes.
- The classic ESP32 and S3 ADC pin lists are correct.
- The S3 USB D−/D+ pins are GPIO19/GPIO20; classic ESP32 SDMMC slot-1 pins are 14/15/2/4/12/13.
- The distinction between Bluetooth-controller support and Bluetooth Classic support is correct.
- S3 GPIO33–37 carry the additional octal-memory signals; copying that board’s microphone/LED wiring onto an octal-memory design is unsafe.
- The listed stock app-slot sizes are consistent with the familiar partition layouts; “MB” should preferably be “MiB.”
- `WHEN_EMPTY` does not itself guarantee request-time freshness; JPEG quality values run from 0 to 63, with lower values generally producing larger files.
- No personal username, email address, concrete private repository name or identifying local workspace path appears in the five document bodies.

## Not assessed

- No hardware execution, compilation, charging-temperature test, cutoff/bounce measurement or sleep-current measurement was performed.
- The truncated reference implementations’ omitted helpers and re-sleep branch were not assessed.
- Exact pinned sdkconfig values, watchpoint reservations, OpenOCD behavior, TP4065 datasheet contents and camera error-code history across every named tag were not independently source-verified.
- The PSRAM initialization claims were not rejected or independently verified.
- GitHub stars, dated repository states, project performance figures, board-profile counts and the verification note’s historical checking claims were not independently verified.
- Linked guides outside the five supplied documents were not assessed.
- No files were modified.
