<!-- The brief both reviewers received, 2026-11-03. File names 01..05 are the scratchpad copies: 01 = debugging/reports/ESP32 crash capture and debugging practices.md, 02 = power/reports/ESP32 battery and power practices.md, 03 = board/reports/ESP32 board inventory.md, 04 = camera/reports/ESP32 camera best practices.md, 05 = camera/research_notes/camera_repos.md. -->

# Adversarial review brief: four ESP32 best-practice guides

You are an adversarial technical reviewer. Your job is to find what is WRONG, UNSUPPORTED, DANGEROUS or MISSING in the guides below, not to praise them. Assume a reader will follow this advice on real hardware and lose a weekend if it is wrong.

Everything you need is inlined in this message. Do not run commands or read files; review the text as given.

## The documents (in order of priority)

1. `01_debugging_crash_capture.md` — ESP32 crash capture and debugging practices (Arduino core 3.3.12 on ESP-IDF 5.5; core dumps, panic handler, RTC-memory crash records, Wi-Fi power-save errata, serial logging, time-series only after a trusted clock).
2. `02_power_battery.md` — ESP32 battery and power practices (brown-out, battery measurement, deep sleep, charging, power budgets).
3. `03_board_inventory.md` — ESP32 board inventory (boot-time chip report, runtime probes for SOC capabilities, security state, PSRAM, SD, I2C scan, OTA partition state).
4. `04_camera.md` — ESP32 camera best practices (esp32-camera driver, PSRAM bus width, sensors, pin budget, a router of seven projects, and a worked example for a no-name ESP32-S3 camera board).
5. `05_camera_repos_verification_note.md` — the verification record behind guide 4 (what was checked, where).

Repository conventions you must check against:
- Evidence tags: (e) Espressif documentation or source, (p) third-party project source, (d) vendor documentation dated, (h) datasheet, (f) field observation on the author's own hardware, (m) measured, (s)/(b) source, (i) inference. A claim's tag must match its real support. Flag any claim that is stated as fact but is really inference, or tagged stronger than the evidence allows.
- Every third-party claim should point to a pinned commit or dated document.
- Numbered practices follow What / Why / How. Code is meant to compile on arduino-esp32 3.3.12 (ESP-IDF 5.5.1) unless said otherwise.

## What to hunt for, in order of value

A. Factual errors: wrong API names, wrong signatures, wrong Kconfig names, wrong register/pin/electrical values, wrong chip capabilities (e.g. which chips have PSRAM, octal SPI, USB-OTG, temperature sensor, Wi-Fi 6), wrong ESP-IDF version behaviour, wrong licence names.
B. Code that will not compile, or compiles and does the wrong thing (headers missing, wrong types, enum names, blocking calls in ISR context, printf of uint64_t, RTC_NOINIT misuse, missing includes, etc.).
C. Advice that is unsafe or counterproductive on hardware (battery/charging/brown-out, flash encryption, OTA rollback, power-save settings, camera power).
D. Internal contradictions between or within guides, and between the camera guide and its verification note.
E. Unsupported or over-stated claims: numbers without a source, "always"/"never" that have known exceptions, inference presented as measurement.
F. Important omissions a competent ESP32 engineer would expect in each guide's scope (be specific; one line each; do not pad).
G. Anything that would leak private information (local paths, user names, e-mail addresses, private repository names).

## Output format (strict)

For each finding:

### [SEVERITY-n] Short title
- Document and location: file name + practice number or nearest heading, quote the exact phrase.
- Claim in the guide:
- Why it is wrong / unsupported / risky:
- Evidence or reasoning: cite the API, IDF doc section, datasheet, or physics. Say "I believe" where you are not certain.
- Suggested fix: one or two sentences.

Severities: HIGH (reader would be misled into a failure or damage), MEDIUM (wrong but recoverable), LOW (sloppy, mis-tagged, unclear). List HIGH first. Then a short section "Checked and found correct" naming the non-obvious claims you verified and found right, so the author knows what was covered. Then "Not assessed" for anything you could not judge from text alone. No summary praise. Be concrete and terse.
