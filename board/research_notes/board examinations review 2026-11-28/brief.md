# Adversarial review brief: board examinations and self-test firmware

You are reviewing additions to a public, MIT-licensed repository of ESP32 best-practice guides. The additions are about to be pushed. This is a text-only review: do not build, flash or run anything, and do not fetch the repository. Everything you need is supplied. File names are copies; relative links to files that are not supplied are not broken links, so do not report them.

## What was added

Six boards were examined on a bench and each got a research note and a self-test firmware project:

- Wireless-Tag WT9932P4-TINY (ESP32-P4): `board/reports/ESP32-P4 bring-up practices.md`, `board/reports/WT9932P4-TINY pinout.md`, three research notes (`wt9932p4_*`, `esp32_p4_trm_reading.md`), firmware `board/p4_hwtest/` (ESP-IDF 5.5.5).
- LilyGO T-Dongle ESP32-S2: `lilygo_t_dongle_s2_factory_firmware.md`, firmware `board/s2_dongle_test/` (Arduino core 3.3.12 on IDF 5.5.5).
- LilyGO T3 V1.6.1 (ESP32-PICO-D4 + SX1276, 915 MHz): `lilygo_t3_v161_examination.md`, firmware `board/t3_v161_test/`.
- DIYMall ESP32-C5 mini: `diymall_esp32c5_mini_examination.md`, firmware `board/c5_bandscan/`.
- A classic ESP32 dev board (ESP32-D0WD-V3, "ESP-32U" module) that arrived with ESP-AT firmware: `esp32_devkit_at_firmware_examination.md`, firmware `board/esp32_devkit_test/`.
- An ESP32-S3 N16R8 dev board marked HW678: `esp32s3_n16r8_hw678_examination.md`, firmware `board/s3_devkit_test/`.

Small edits to existing files (`CHANGELOG.md`, `README.md`, `USAGE.md`, `THIRD_PARTY_NOTICES.md`, `.gitignore`, `board/reports/ESP32 board inventory.md`) are supplied as a unified diff.

Evidence tags used in the notes: (m) measured on the bench, (f) read from factory firmware, (s) source code, (h) datasheet, (d) vendor documentation, (e) Espressif documentation, (i) inference, (o) owner's observation.

## What to look for, in priority order

1. **Technical claims that are wrong.** Pin functions, strap pins, register names and bits, chip capabilities, API behaviour of ESP-IDF 5.5.x / arduino-esp32 3.3.x, esptool behaviour, SX1276 register use, flash and PSRAM identification. Say what the correct fact is and how confident you are. If you are relying on memory and not on a supplied file, say so.
2. **Firmware faults.** Logic errors, pin-safety problems (driving a pin that could be connected to something, touching flash/PSRAM pins, strap pins, USB pins), tests that can report PASS when the thing is broken or FAIL when it is fine, unbounded waits, undefined behaviour, anything that could damage a board or transmit RF without an antenna.
3. **Claims stronger than their evidence.** A measured tag on something that was only inferred, a general rule drawn from one board, a cause stated where only a correlation was seen.
4. **Internal contradictions** between a note, its firmware, the README of that firmware, the pinout report and the changelog.
5. **Privacy leaks.** Anything that looks like a MAC address, serial number, user name, home path, network name, credential or a private repository name.
6. **Candidates for the topic guides.** The repository also has guides on Wi-Fi, Bluetooth, GUI/displays, power, ADC, cameras and crash debugging (not supplied). Name up to five findings in these notes that are general enough to deserve an entry in one of those guides, with one sentence each.

Do not report style, wording, formatting or tone.

## Output format and budget (hard limits)

- At most 25 findings, at most 90 words each, total at most 2500 words.
- Each finding: `[SEVERITY] file:line-or-section — claim. Why it is wrong or risky. What would settle it.` SEVERITY is HIGH (wrong fact or firmware fault a reader would act on), MEDIUM (overstated or contradictory), LOW (minor).
- Then the list for point 6.
- If you find nothing in a category, say so in one line. Do not pad.
