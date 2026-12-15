# Reconciliation of the board examination review (2026-11-28)

Codex and Antigravity/Gemini each read the six board examinations, the ESP32-P4 guide and pinout, and the six self-test projects against `brief.md`. Codex returned 19 findings in one run; Gemini returned 19 on the notes and 19 on the firmware in two runs. Each was checked against the files and, where it cites behaviour of the core, against arduino-esp32 3.3.12 source. After the fixes all six projects were built; **none of the changed firmware has been run on a board.**

## Accepted and fixed

| Finding | Reviewer | Check | Change |
|---|---|---|---|
| SD test closes the directory, then uses it to pick PASS or FAIL | Codex 1 | Confirmed: `File::close()` clears the object and `operator bool` is then false (`FS.cpp`). A good card would have reported FAIL. No card was ever tried, so it never showed | `s2_dongle_test`, `t3_v161_test`: the answer is kept before the close |
| `BLEDevice::deinit(true)` blocks a rerun | Codex 3 | Confirmed: the core's own comment says releasing memory "prevents reinitialization" (`BLEDevice.cpp`) | `t3_v161_test`, `esp32_devkit_test`, `s3_devkit_test`: `deinit(false)` |
| Address pointer taken from a temporary | Codex 4 | Confirmed: `getAddress()` returns by value | `c5_bandscan/src/radios.cpp`: the address object is kept |
| `lora_rx` judged only the quietest channel, and `modeOk` was never tested | Codex 8, Gemini F7 | Correct | Every channel must read between −150 and −80 dBm; the mode readback is the flag that is tested; README says the step shows the receiver runs, not the antenna path |
| Drive tests drive pins the pull test had found held; GPIO0 driven high while BOOT may be pressed | Codex 6, Gemini F5 | Correct | `esp32_devkit_test`, `s3_devkit_test`: held pins and BOOT are skipped and listed |
| P4 report-only pins (GPIO0, 1, 26, 27) were driven in the bridge test | Gemini F6 | Correct; the comment said "reported only" | `p4_hwtest`: report-only pins, and free pins unexpectedly held high, are left out of the bridge test |
| P4 `led_init()` leaves a half-made channel after a failure | Gemini F9 | Correct | Encoder and channel deleted on failure |
| S2 I2C test gave up on a low SDA before its bus clear, and sent no stop | Codex 7 | Correct | Bus clear runs whenever SCL is free, ends with a stop, and SDA is read again |
| T3 bus clear sent a start before its stop | Gemini F12 | Correct: SDA fell while SCL was high | SCL is taken low first |
| T3 rerun reuses `Wire` without ending it | Gemini F11 | Plausible; not reproduced | `Wire.end()` at the start of the step |
| T3 battery threshold 4.30 V in code, 4.25 V in the text | Gemini F18 | Correct | Code uses 4250 mV |
| S2 chip revision printed raw | Gemini F4 | Correct | Printed as major.minor |
| Temperature guard described as removing the reset risk | Codex 2, Gemini N1, F8 | Partly: the guard runs after the driver is installed and enabled, so the flag can assert (Gemini's "will not assert" is wrong), but the driver's own read afterwards is still unbounded | Comment, README and note now say the check narrows the risk; only a bounded register read cannot hang |
| S3 flash voltage claimed from `FORCE` and `XPD` alone | Codex 11, Gemini N2 | The 3.3 V is right (the eFuse summary shows `VDD_SPI_TIEH` set); the note omitted the bit that decides it | `TIEH` named |
| Pinout still called GPIO35 = 0, GPIO36 = 0 invalid and GPIO37 floating | Codex 18, Gemini N15 | Correct; the guide had been updated, the pinout not | Pinout rows and the wiring list updated |
| Pinout: "all 52 respond to their pulls"; I2C routing to the FPC connectors tagged (m), (f); LDO channel 4 claim tagged (m) | Gemini N10, N12, N18 | Correct | Reworded; routing tagged (d); what was and was not measured stated |
| "47 positions" given with a range that counts 48 | Gemini F16 | Correct: J7 pin 14 is ground | Range corrected in the README, pinout and validation note |
| WS2812 listed as unverified in one place and confirmed in another | Gemini N17 | Correct | Removed from "could not be verified" |
| BOOT button on GPIO35 still tagged as inference in the guide | Gemini N19 | Correct | Tagged (m, f) |
| S3 note files LED results under "Not done"; changelog says the LEDs were not examined; README states the LED directions as fact | Codex 19, Gemini N14 | Correct | Own section; changelog and README corrected |
| T-Dongle note and changelog say nothing was flashed | Gemini N16 | True of the first pass only | Scoped to the first pass |
| T3 radio row lists DIO1 on GPIO33 for a board where it is the TCXO enable | Gemini N4 | Correct | Row qualified |
| "Above 4.25 V means no battery" from one reading; a claim about the arrival firmware with no record behind it | Codex 12, Gemini F14 | Correct | Stated as one reading on one board; the arrival-firmware clause removed |
| "A card driving GPIO2 blocks download mode" untagged | Gemini N13 | Correct, no card was tried | Tagged (i) |
| C5: factory firmware behaviour from strings stated as fact; "all three radios work"; "nothing was transmitted" with active scans; 5 dB from two runs as a threshold | Codex 13, 14, 16, Gemini N11, N9 | Correct | Tagged (i); heading and changelog qualified; active scans named; the 5 dB figure described as two runs |
| ESP-AT keys called the stock sample keys in the changelog | Codex 17 | The note tags it (i); the changelog did not | Changelog qualified |
| Header pins "tested" without probing the headers | Gemini F-notes 4 | Correct for the two boards with no jumper probe | Both notes say the measurement is at the chip |
| Checklist line implies moving the console frees the UART0 pins | Gemini N3 | Correct | ROM output mentioned |
| Generic classic-ESP32 test drives GPIO16/17 | Gemini N7 | Correct for PICO (flash) and WROVER (PSRAM) | Skipped on PICO chips; README warns about WROVER, which the test cannot detect |
| T3 README "all eight verdict steps"; P4 README has no note about the base MAC line | Gemini F17, F19 | Correct | Reworded; note added |
| GPIO33 driven against DIO1 on a crystal build with a dead crystal | Codex 5 | Correct, for about 20 ms | Documented in code and README; not redesigned |

## Rejected

| Finding | Reviewer | Why |
|---|---|---|
| `ARDUINO_USB_MODE=1` selects TinyUSB, so the C5 and S2 settings are wrong | Gemini F1, F2 | Reversed. In 3.3.12 `HardwareSerial.h` a non-zero `ARDUINO_USB_MODE` is hardware CDC; zero is TinyUSB |
| C5 scans print PASS after a failed scan | Codex 15 | "PASS n=1" is the number of the scan pass, not a verdict |
| P4: a low BOOT line during a run should stay FAIL | Gemini N6 | A stuck BOOT line would have put the chip in download mode; this firmware cannot be running with it |
| SX1276 register 0x39 is the wrong bank for the reset test | Gemini F3 | The test only needs a register that takes a write and returns to its default; a comment now names the register. Switching banks without a running oscillator is untested |
| Debug build's contexts are not independent across warm restarts | Gemini F10 | That is the point of the experiment, and the note says which resets clear what |
| Chunked-read advice generalised from one board | Gemini F15 | It rests on earlier failures with other bridges, recorded in the inventory guide |
| USB Serial/JTAG reset explanation | Gemini N5 | Wording preference; the passage is tagged (t, i) |

## Left as they are, on purpose

- Zero networks or zero Bluetooth devices is a FAIL (Codex 9). The tests are meant for a bench with radios nearby; a dead antenna path looks the same as silence.
- PSRAM passes on the largest block it can allocate, with the tested size printed (Codex 10).
- The wait for BOOT to be released has no timeout (Gemini F13).

## Reviewer accuracy

Of 57 findings, about 40 led to a change; many of those were the same point from two reviewers. Two were confidently wrong about source that was not supplied (`ARDUINO_USB_MODE`, the temperature flag before the driver runs). The three faults that would have changed a result on a bench (SD verdict, Bluetooth rerun, the pointer into a temporary) came from Codex and were confirmed by reading the core.
