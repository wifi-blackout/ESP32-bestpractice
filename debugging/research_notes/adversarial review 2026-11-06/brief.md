<!-- Brief given to both reviewers on 2026-11-06. The line-numbered guide copies and the changed-line map that followed it are omitted; the guides are the ones in this repository as of that date, before the fixes this round produced. -->

# Adversarial review brief, round 2: changed passages in four ESP32 best-practice guides

You are an adversarial technical reviewer. Your job is to find what is WRONG, UNSUPPORTED, DANGEROUS or MISSING, not to praise. Assume a reader will follow this advice on real hardware and lose a weekend if it is wrong.

Everything you need is inlined in this message. Do not run commands or read files; review the text as given. The file names are scratch copies, so relative links between guides will not resolve here; do not report that.

## What changed, and what you are reviewing

These four guides were reviewed on 2026-11-03. Since then the author applied 37 fixes from that round and added new material. The unified diffs below show every changed line against the version the previous reviewers saw. Review the CHANGED passages first and hardest; then read the full guides for contradictions the changes may have introduced with unchanged text.

The new material, by guide:

1. `01_debugging_crash_capture.md` (arduino-esp32 2.0.14 on ESP-IDF 4.4.6, ESP32-S3, prebuilt `esp32s3/qio_opi` sdkconfig; NOT 3.3.12): new Practice 12 (OTA rollback: `verifyRollbackLater()`, `esp_ota_mark_app_valid_cancel_rollback()`, one reset while pending reverts), new Practice 13 (built-in USB JTAG over the USB Serial/JTAG controller, `debug_tool = esp-builtin`, watchpoint budget, panic handler reboots so no post-mortem), plus the round-1 fixes (ieq helper, esp_err_to_name on coredump calls, back-stamp units, IDF-5 `esp_task_wdt_reconfigure`, ARDUINO_USB_MODE caveat, RTC snapshot magic word).
2. `02_power_battery.md` (same core and board): Practice 1 now quotes the TP4065 datasheet (R_PROG = 1050 / I_BAT above 0.2 A, 2.2 kΩ ≈ 480 mA, five-pin SOT-23, no thermistor input, die-only thermal regulation) and adds regulator dropout; Practice 2 restates ADC2/Wi-Fi with what the Arduino core returns (0, logged on 2.0.14, silent on 3.3.12), eFuse calibration, attenuation ranges; Practice 5 reference code changed (guard runs every 15 s before the clock is set; `bootCheck()` checks the cell before releasing the GPIO hold; waits for BOOT release before re-arming ext0; `Serial.flush()` only when a host is reading); Practice 6 adds the sleeping-board budget (21 µA divider). The two logic changes in the reference code have NOT been run on hardware; say if they are wrong.
3. `03_board_inventory.md` (arduino-esp32 3.3.12 on ESP-IDF 5.5.1): Practice 2 gains bullets on which peripheral `Serial` is (from `ARDUINO_USB_MODE` / `ARDUINO_USB_CDC_ON_BOOT`), ADC1/ADC2 pin lists for ESP32 and S3 with the Wi-Fi rule and calibration, an I2C line-high check before scanning (also in the sketch), partition slot ceilings from the stock 3.3.12 tables, eFuse permanence; Practice 3 gains strapping pins and `VDD_SPI` (GPIO45, `EFUSE_VDD_SPI_FORCE`/`TIEH`, V-suffix modules) for the S3 and strapping lists for the classic ESP32, C3 and C6; the capability table's Bluetooth-Classic and camera columns were corrected; the sketch's MAC print, revision format, SD probe (SPI pins set first, separate SDMMC path) changed.
4. `04_camera.md` (esp32-camera at commit 281d951, arduino-esp32 3.3.12): Practice 2 rewritten for `CAMERA_GRAB_WHEN_EMPTY` (no fresh-frame guarantee), `jpeg_quality` range; Practice 4 adds the classic ESP32's fixed SDMMC slot-1 pins vs the S3's GPIO matrix; Practice 6 adds what error 0x105 means (ESP_ERR_NOT_FOUND from the probe in driver tags v2.0.0–v2.0.15; 0x106 at the pinned commit) and rail sag as the usual hardware cause; Practice 7 adds the octal-SPI pins 33–37 warning.
5. `05_camera_repos_verification_note.md`: one wording change.

Repository conventions you must check against:
- Evidence tags: (b)/(s) verified by reading pinned core or SDK source, (e) Espressif documentation, (p) third-party project source, (d) dated vendor documentation, (h) datasheet or schematic, (f) field observation on the author's hardware, (m) measured, (i) inference. A claim's tag must match its real support. Flag inference presented as fact and tags stronger than the evidence.
- Every third-party claim should point to a pinned commit or dated document.
- Practices follow What / Why / How.

## What to hunt for, in order of value

A. Factual errors in the new material: wrong API names or semantics (OTA rollback state machine, `verifyRollbackLater`, `adc_oneshot_read` error handling in 3.3.12 vs 2.0.14, `adc_cali` schemes, `SD_MMC.setPins` guard macro, `HardwareSerial.h` Serial binding, `Wire` timeout), wrong pin numbers (ADC channels, strapping pins per chip, USB pins, SDMMC slot 1, S3 octal lines), wrong Kconfig names or values, wrong partition sizes, wrong TP4065 numbers, wrong esp32-camera error codes per version, wrong watchpoint/breakpoint counts, wrong claims about OpenOCD or PlatformIO.
B. Code that will not compile or does the wrong thing: the power guide's `sampler()`, `shutdown()` and `bootCheck()`; the inventory sketch (I2C check, SD probes, MAC print); the debugging guide's rollback snippet and `ieq()`.
C. Advice that is unsafe on hardware: GPIO45/VDD_SPI guidance, rollback self-test choice, the shutdown sequence, charging advice, ADC input range.
D. Contradictions introduced between changed and unchanged text, within a guide or across the four (e.g. the power guide's ADC wording vs the inventory's; the camera guide's Practice 2 vs the CameraWebServer description; Practice 12 vs the OTA discussion in Practice 9 and the "timed-out OTA" mistake row).
E. Over-stated or mis-tagged claims in the new material.
F. Important omissions specific to the NEW practices only (one line each; do not re-list general omissions).
G. Private information: local paths, user names, e-mail addresses, private repository names.

Verify against your knowledge of the actual source and documentation, not against what sounds plausible. In round 1 both reviewers confidently asserted something about `esp32-hal-psram.c` that the pinned source contradicts; say "I believe" when you have not seen the line.

## Output format (strict)

For each finding:

### [SEVERITY-n] Short title
- Document and location: file name + practice number or nearest heading; quote the exact phrase.
- Claim in the guide:
- Why it is wrong / unsupported / risky:
- Evidence or reasoning: cite the API, IDF doc section, datasheet, source file, or physics. Say "I believe" where not certain.
- Suggested fix: one or two sentences.

Severities: HIGH (reader misled into a failure or damage), MEDIUM (wrong but recoverable), LOW (sloppy, mis-tagged, unclear). List HIGH first. Then "Checked and found correct" naming the non-obvious NEW claims you verified. Then "Not assessed". No summary praise. Be concrete and terse.
