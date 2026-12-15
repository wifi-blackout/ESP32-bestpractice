<!-- Raw Antigravity/Gemini output (gemini-4-argon-high), two runs, unedited apart from this header and the two run titles. Line numbers refer to the reviewer's copies, before the fixes. -->

# Run 1: reports, research notes and the diff of edited files

### 1. Technical claims that are wrong

- `[HIGH] board/research_notes/lilygo_t_dongle_s2_factory_firmware.md:106,109` (and `CHANGELOG.md:25`) — checking `tsens_ready` with a timeout before calling the S2 temperature driver prevents `temperatureRead()` from hanging. Before the driver runs, the sensor is unclocked, powered down, and `tsens_dump_out` is low, so `tsens_ready` will not assert; even if pre-enabled manually, `temperatureRead()` still runs `temperature_sensor_ll_get_raw_value()`'s unbounded `while (!SENS.sar_tctrl.tsens_ready) {}` loop inside a critical section on the next read (ESP-IDF v5.5.x `temperature_sensor_ll.h` from memory, high confidence). Replace `temperatureRead()` with a direct timed register read instead of calling the driver after a pre-check.

- `[HIGH] board/research_notes/esp32s3_n16r8_hw678_examination.md:12,33` — "`VDD_SPI_FORCE` and `VDD_SPI_XPD` set, so the flash rail is fixed at 3.3 V and GPIO45 no longer selects it." On the ESP32-S3, `VDD_SPI_FORCE` and `VDD_SPI_XPD` only force the `VDD_SPI` regulator on from eFuse instead of GPIO45; the voltage itself is selected by `EFUSE_VDD_SPI_TIEH` (`1` = 3.3 V, `0` = 1.8 V), as `board/reports/ESP32 board inventory.md:91` (supplied) states (high confidence). A 1.8 V module also has `VDD_SPI_FORCE` and `VDD_SPI_XPD` set, so checking only those two bits misidentifies 1.8 V parts as 3.3 V. Add `VDD_SPI_TIEH` from `espefuse summary`.

- `[MEDIUM] board/reports/ESP32 board inventory.md:229` (diff) — checklist item "No connector or peripheral on the UART0 pins, or the console moved off UART0." Moving the application console off UART0 does not stop the first-stage ROM from driving `U0TXD` high at reset and printing its boot banner (as `lilygo_t_dongle_s2_factory_firmware.md:57` and `ESP32-P4 bring-up practices.md:55` show; high confidence, supplied files). A reader who puts an I2C bus or external driver on `U0TXD` and only moves the firmware console will still get ROM clock bursts or contention at every reset. Note that silencing the ROM requires `UART_PRINT_CONTROL`.

- `[MEDIUM] board/research_notes/lilygo_t3_v161_examination.md:12,24` — line 12 lists `DIO1 33` as a radio pin on this board while lines 13 and 24 identify it as the TCXO build where GPIO33 enables the TCXO. On the `T3_V1_6_SX1276_TCXO` build, GPIO33 is wired to the external TCXO enable instead of SX1276 `DIO1` (and the SX1276 has no internal TCXO; `RegTcxo` `0x4B` bit 4 enables an external TCXO input on `XTA`; SX1276 datasheet from memory, high confidence). LoRaWAN stacks requiring `DIO1` will hang if configured from line 12. Update line 12 to show `DIO1` is disconnected on TCXO builds.

- `[LOW] board/reports/ESP32-P4 bring-up practices.md:61` (and `board/research_notes/esp32_p4_trm_reading.md:84`) — "a reset through the USB Serial/JTAG port is a smaller reset, which is why that port uses a download-mode flag instead of the pins (t, i)." The on-chip USB Serial/JTAG controller uses an internal download-mode flag primarily because it is an internal peripheral on GPIO24/25 with no electrical connection to pull external GPIO35 low (unlike an off-chip USB-UART bridge wired to `CHIP_PU` and the boot strap). Even if a USB reset re-sampled the strap pins, GPIO35 would still read high without an internal flag (high confidence). Clarify this distinction.

### 2. Firmware faults

*(Firmware source files are reviewed in a separate run; the faults below are evident from the notes and changelog.)*

- `[HIGH] board/research_notes/wt9932p4_tiny_manual_validation.md:73` — `board/p4_hwtest` was changed to report `gpio=35 at=BOOT state=held_low` during the pull test as `INFO` instead of `FAIL`. Because GPIO35 is the primary boot-mode strap pin and BOOT button, downgrading a low reading to `INFO` causes the self-test to report `PASS` when the BOOT switch is stuck closed or GPIO35 is shorted to ground on the PCB. Instead of ignoring a low GPIO35 during the pull test, wait for GPIO35 to be released high (with a timeout) before starting a rerun, and keep `held_low` as `FAIL`.

- `[HIGH] CHANGELOG.md:9-11` (and `board/research_notes/esp32_devkit_at_firmware_examination.md:14`) — `board/esp32_devkit_test` is described as "a generic dev-board self-test" that drives 20 header GPIOs both ways (`0, 2, 4, 5, 12..19, 21..23, 25..27, 32, 33`). Driving GPIO16 and GPIO17 in a "generic" classic-ESP32 test is unsafe on `ESP32-WROVER` boards (where GPIO16/17 are PSRAM CS/CLK) and `ESP32-PICO-D4` dev boards (where GPIO16/17 are the in-package flash pins, per `lilygo_t3_v161_examination.md:49`). Driving GPIO0 actively high also risks shorting the output driver to ground if BOOT is pressed. Guard GPIO16/17 by package/PSRAM check and avoid driving GPIO0 high.

- `[MEDIUM] board/research_notes/lilygo_t3_v161_examination.md:53,57` — `board/t3_v161_test` passes the SX1276 radio test using ambient noise-floor RSSI (−103 to −105 dBm) and `CadDone`. An SX1276 in `RXCONTINUOUS` and `CAD` modes reports thermal noise around −103 to −105 dBm and completes `CAD` with `CadDone` even when the antenna path or RF matching network is completely open or broken—as line 57 admits ("the power amplifier and antenna path are untested"). A board with a broken RF path will still report 8/8 `PASS`. Note in the test output that only SPI, TCXO enable, and mode transitions are verified.

- `[MEDIUM] board/research_notes/esp32_devkit_at_firmware_examination.md:14` and `board/research_notes/esp32s3_n16r8_hw678_examination.md:14` — claiming "20 header GPIOs tested... all drive both ways (m)" and "26 header GPIOs: all follow their internal pulls, no bridges, all drive both ways (m)" with nothing attached to the headers. Unlike `board/p4_hwtest` (where a grounded jumper was touched to all 47 physical header pins), a software-only check on an unconnected board only tests the SoC/module pads and will report `PASS` if a header pin has an open solder joint. State that header continuity was not probed, or add a jumper probe.

### 3. Claims stronger than their evidence

- `[HIGH] board/reports/WT9932P4-TINY pinout.md:167` (and `USAGE.md:11-12`) — "GPIO39 to GPIO48 and J7 pin 24 are dead until firmware enables LDO channel 4, and they run at whatever voltage it is set to. `esp_ldo_acquire_channel()` at 3300 mV made all ten pins respond (m)." Tagging this `(m)` overstates what was measured: `wt9932p4_tiny_manual_validation.md:18,68` admits that `VDD_IO_5` being wired to `VDDO_4` "rests on the manual alone" and "The output voltage was not measured", and `wt9932p4_tiny_factory_firmware.md:90` notes that GPIO45–48 behaviour with channel 4 off "was not measured (i)". Test GPIO39–48 before enabling channel 4 and measure J7 pin 24 with a meter.

- `[MEDIUM] board/research_notes/diymall_esp32c5_mini_examination.md:34,49` (and `CHANGELOG.md:15`) — "All three radios work on the on-board antenna (m)." Line 49 admits that for the third radio (IEEE 802.15.4), "One frame was decoded in 16 s of listening, at −101 dBm. With no Zigbee or Thread network nearby, frame reception is not really shown. Nothing was transmitted." Energy detection only measures 2.4 GHz Wi-Fi noise through the shared 2.4 GHz front-end; it does not demonstrate 802.15.4 transmit or receive. Test against an 802.15.4 peer, or qualify line 34 and `CHANGELOG.md:15`.

- `[MEDIUM] board/reports/WT9932P4-TINY pinout.md:42-43,136-137,153-154` — marking GPIO7 and GPIO8 as "I2C SDA/SCL on both FPC connectors" and J1 pins 4–5 / J2 pins 2–3 as `ok` with `(m, f)`. Neither `(m)` nor `(f)` observed the FPC connectors: `wt9932p4_tiny_manual_validation.md:38,64` states that nothing was attached to J1 or J2, the schematic is unreadable, and whether GPIO7/8 are shared by both FPC connectors "Could not be verified". `(m)` only showed pull-ups on GPIO7/8 and `(f)` only showed the chip's I2C driver using GPIO7/8. Tag the FPC pin routing `(d)` or probe J1/J2 continuity.

- `[MEDIUM] board/research_notes/diymall_esp32c5_mini_examination.md:32` (and `CHANGELOG.md:15`) — "It was built with USB console output off, so it prints on the UART0 pads, and the USB port stays silent. This is from strings only; the image was not disassembled and the UART pads were not watched." Strings alone, without disassembling the binary or watching GPIO11 (`U0TXD`), cannot verify that `ARDUINO_USB_CDC_ON_BOOT` was off or that the firmware prints on UART0, yet both line 32 and `CHANGELOG.md:15` state it as fact without `(i)`. Watch GPIO11 at boot or tag the claim `(i)`.

- `[LOW] board/research_notes/lilygo_t3_v161_examination.md:42` — "a card driving GPIO2 at reset blocks download mode." An idle SD card at power-up keeps `DAT0`/MISO (GPIO2) tri-stated until addressed, so it would only drive GPIO2 across a warm reset that interrupted a read (or via pull-ups/card supply leakage). Since no SD card was ever inserted (`line 58`), stating unqualified that a card drives GPIO2 at reset goes beyond the evidence without an `(i)` tag. Tag as `(i)` or test reset behaviour with a card inserted.

### 4. Internal contradictions

- `[HIGH] board/reports/WT9932P4-TINY pinout.md:97,98,168` vs `board/reports/ESP32-P4 bring-up practices.md:55,61,111` (and `board/research_notes/esp32_p4_trm_reading.md:19-20,62-80`) — contradictory strap and reset-state rules for GPIO35–GPIO38. After the TRM reading, `ESP32-P4 bring-up practices.md` was updated to state that GPIO35=0 with GPIO36=0 selects SPI Download Boot when GPIO37=0 and GPIO38=1 (`line 61`), and that GPIO37 drives high as an output after reset (`lines 55, 111`). `WT9932P4-TINY pinout.md` was not updated: line 98 still claims "low with GPIO35 low is invalid", and lines 97 and 168 tell readers wiring to J7 that GPIO37 simply floats at reset. Update `WT9932P4-TINY pinout.md:97,98,168`.

- `[MEDIUM] CHANGELOG.md:6` and `board/research_notes/esp32s3_n16r8_hw678_examination.md:43` vs `board/research_notes/esp32s3_n16r8_hw678_examination.md:46-47` — whether the S3 HW678 board's LEDs and their pins were examined. `CHANGELOG.md:6` states "The native USB socket and the LEDs' pins were not examined", and `esp32s3_n16r8_hw678_examination.md` places lines 46–47 under `## Not done`. Yet lines 46–47 record that the addressable LED pin *was* tested and confirmed on GPIO48 (versus GPIO38) by visual colour/blink checks `(o)` and edge counts `(m)`, and the discrete LEDs were observed `(o)`. Move lines 46–47 out of `## Not done` and update `CHANGELOG.md:6`.

- `[MEDIUM] board/research_notes/lilygo_t_dongle_s2_factory_firmware.md:13` and `CHANGELOG.md:23` vs `board/research_notes/lilygo_t_dongle_s2_factory_firmware.md:24,94-108` and `CHANGELOG.md:25` — whether firmware was flashed and the display was exercised. `lilygo_t_dongle_s2_factory_firmware.md:13` ("Not done. The display was not seen..., and no firmware of my own was flashed. The display's chip-select pin did not decode cleanly and is marked (i)") and `CHANGELOG.md:23` ("Nothing was flashed to the board; the display, card slot and connector were not exercised") contradict lines 24 and 94–108 and `CHANGELOG.md:25`, where self-test and debug builds were flashed and the display (including CS on GPIO34) was verified `(m)`. Scope line 13 and `CHANGELOG.md:23` to the initial pass.

- `[MEDIUM] board/research_notes/wt9932p4_tiny_manual_validation.md:38` vs `board/research_notes/wt9932p4_tiny_manual_validation.md:72` and `board/reports/WT9932P4-TINY pinout.md:47` — whether the WS2812 RGB LED on GPIO51 was verified. `wt9932p4_tiny_manual_validation.md:38` lists "The WS2812 on IO51" under `## Could not be verified`, contradicting line 72 of the same file ("The owner watched the LED settle on green after passing runs") and `WT9932P4-TINY pinout.md:47` ("WS2812 on IO51 | ok | Factory firmware drives its LED on GPIO51 (f); owner saw the LED respond to the self-test (m)"). Move the WS2812 on IO51 to `## Held` in `wt9932p4_tiny_manual_validation.md`.

- `[LOW] board/reports/WT9932P4-TINY pinout.md:18` vs `board/research_notes/wt9932p4_tiny_manual_validation.md:69` — `WT9932P4-TINY pinout.md:18` claims "all 52 reachable GPIOs respond to their pulls", whereas `wt9932p4_tiny_manual_validation.md:69` states that in that 52-pin test "GPIO7, GPIO8 and GPIO35 could not be pulled low by the internal pull-down" due to external pull-ups. Reword `WT9932P4-TINY pinout.md:18` to say 49 GPIOs followed both internal pulls while GPIO7, GPIO8, and GPIO35 were held high by external pull-ups.

- `[LOW] board/reports/ESP32-P4 bring-up practices.md:63` vs `board/reports/WT9932P4-TINY pinout.md:24` — `ESP32-P4 bring-up practices.md:63` still presents the BOOT button on GPIO35 as an inference from its absence on the headers ("and GPIO35 is not on a header (d), so it is the BOOT button (i)"), whereas `WT9932P4-TINY pinout.md:24` and `wt9932p4_tiny_manual_validation.md:72` confirmed it directly with 14 logged button presses `(m)` and the factory firmware button configuration `(f)`. Update `ESP32-P4 bring-up practices.md:63` to tag it `(m, f)`.

### 5. Privacy leaks

None found in the supplied files.

### 6. Candidates for the topic guides

1. **Wi-Fi guide:** Boards sold with both an on-board antenna and an external U.FL/SMA connector (such as the DIYMall ESP32-C5 mini and LilyGO T-Dongle-S2) often select between them via a physical 0 Ω solder link rather than an RF-switch GPIO, so plugging in an external antenna has no effect until the link is moved (`diymall_esp32c5_mini_examination.md`).
2. **Wi-Fi guide:** Back-to-back 5 GHz Wi-Fi scans at a stationary indoor location can vary by up to 5 dB in per-sub-band mean RSSI with nothing changed, establishing a minimum noise floor that any antenna A/B comparison must exceed (`diymall_esp32c5_mini_examination.md`).
3. **GUI/displays guide:** When a reset interrupts an I2C transfer to a display that has no reset pin (such as the SSD1306 on the LilyGO T3 V1.6.1), the peripheral can hold SDA low across the reboot, requiring firmware to clock SCL until SDA releases before starting I2C (`lilygo_t3_v161_examination.md`).
4. **Power / ADC guide:** On battery-capable boards where the ADC voltage divider is wired to the charger output (such as the LilyGO T3 V1.6.1), an open battery connector reads the charger's ~4.31 V float voltage, so readings above ~4.25 V should be reported as "no battery" rather than 100% (`lilygo_t3_v161_examination.md`).
5. **Crash debugging guide:** Opening an ESP32 hardware USB Serial/JTAG port from a host tool with `dtr=False, rts=False` (such as pyserial on macOS) clears DTR before RTS and passes through the `RTS=1, DTR=0` hardware reset state, restarting the board on every serial open unless both control lines remain asserted (`esp32_p4_trm_reading.md`).

# Run 2: the six firmware projects

### 1. Technical claims that are wrong

1. **[HIGH] `board/c5_bandscan/platformio.ini:14-15` — Sets `-DARDUINO_USB_MODE=1` with `-DARDUINO_USB_CDC_ON_BOOT=1` for the ESP32-C5 USB Serial/JTAG port.**
   From memory (high confidence), the ESP32-C5 has only the fixed-function USB Serial/JTAG controller (`HWCDC`) and no USB-OTG peripheral. In `arduino-esp32` 3.3.x, `ARDUINO_USB_MODE=0` selects Hardware CDC / USB Serial/JTAG, whereas `ARDUINO_USB_MODE=1` selects USB-OTG (TinyUSB). It only works if the C5 core ignores `ARDUINO_USB_MODE=1`.
   *What would settle it:* Check `boards.txt` for `esp32-c5-devkitc1-n4` in `arduino-esp32` 3.3.12 and set `-DARDUINO_USB_MODE=0` (or omit it if the board definition already sets it).

2. **[MEDIUM] `board/s2_dongle_test/platformio.ini:9` — Comment claims `-DARDUINO_USB_CDC_ON_BOOT=1` makes `Serial` "the TinyUSB CDC port" on `esp32-s2-saola-1` without setting `ARDUINO_USB_MODE=1`.**
   From memory (high confidence), in `arduino-esp32` 3.3.x for ESP32-S2 boards, `ARDUINO_USB_MODE` defaults to `0` (the internal ROM-compatible `USBCDC` driver), whereas TinyUSB requires `-DARDUINO_USB_MODE=1`.
   *What would settle it:* Inspect the preprocessed `Serial` type in `.pio/build/s2` (`USBCDC` vs `USBOTG`/`TinyUSB`) and either update the comment to say native USB CDC or add `-DARDUINO_USB_MODE=1`.

3. **[MEDIUM] `board/t3_v161_test/src/main.cpp:126` — Writes `0xA5` to SX1276 register `0x39` while in FSK/OOK sleep mode (`0x01 = 0x00`) to test hardware reset.**
   From memory of the SX1276 datasheet (high confidence), register `0x39` is `RegSyncWord` (default `0x12`) only when `LongRangeMode = 1` (LoRa mode). When `0x01` is written with `0x00` (FSK/OOK sleep), `0x39` maps to `RegNodeAdrs` (default `0x00`) in the FSK register bank. While `syncAfter != 0xA5` still passes after reset, the test accesses the wrong mode bank.
   *What would settle it:* Write `0x80` (LoRa sleep) to `0x01` before accessing `0x39`, and check `syncAfter == 0x12` after reset.

4. **[LOW] `board/s2_dongle_test/src/main.cpp:84` — Prints `esp_chip_info_t.revision` raw (`"rev=" + ci.revision`) instead of `major.minor`.**
   In ESP-IDF 5.x, `ci.revision` is encoded as `major * 100 + minor`. On a v0.0 ESP32-S2 this prints `0`, hiding the bug, but on a v1.0 chip it prints `rev=100` instead of `v1.0` (unlike `t3_v161_test` and `s3_devkit_test`, which format `ci.revision / 100` and `ci.revision % 100`).
   *What would settle it:* Format `ci.revision / 100` and `ci.revision % 100` consistently with the other five self-test projects.

---

### 2. Firmware faults

5. **[HIGH] `board/esp32_devkit_test/src/main.cpp:16,84-95` — `GPIO0` (`PIN_BOOT`) is included in `PINS[]` and actively driven `HIGH` as a push-pull output during `testDrive()`.**
   On classic ESP32 devkits, `GPIO0` is wired directly to the `BOOT` button to GND without a current-limiting resistor. If the user holds `BOOT` (or presses it to trigger a rerun while `testDrive()` runs) when `digitalWrite(0, HIGH)` executes on a push-pull output, it shorts the pad's high-side driver directly to ground. Notice `s3_devkit_test` and `p4_hwtest` exclude `PIN_BOOT` from output drive tests.
   *What would settle it:* Remove `0` from `PINS[]` or skip `PIN_BOOT` in `testBridges()` and `testDrive()`.

6. **[HIGH] `board/p4_hwtest/src/main.c:76,98-100,256-286` — Pins marked `X_INFO` (`GPIO26`, `GPIO27` USB PHY pads; `GPIO0`; `GPIO1` `CSI-5`) are comment-documented as "reported only" but are actively driven low as push-pull outputs in `test_gpio_bridges()`.**
   `X_INFO` only suppresses failures in `test_gpio_pulls()`. In `test_gpio_bridges()`, every pin in `PINS[]` that is not already held low (`!s_held_low[i]`) is configured as `GPIO_MODE_INPUT_OUTPUT` and driven to `0`, and checked for being pulled low by other pins. Driving full-speed USB D+/D− pads and MIPI CSI nets can cause false bridge failures or stress attached circuitry.
   *What would settle it:* Skip any entry with `PINS[i].expect == X_INFO` inside `test_gpio_bridges()`.

7. **[HIGH] `board/t3_v161_test/src/main.cpp:159-170` — `lora_rx` computes `best = min(mean)` and `worst = max(mean)` across five channels, but checks only `best < -80 && best > -150`.**
   Because `best` is the most negative mean RSSI seen on *any* of the five frequencies, the test reports `PASS` even if four of the five channels are completely saturated or broken (e.g., `worst = -10 dBm`). Conversely, if a channel saturates above `0 dBm`, `best` stays at its initializer `0` unless another channel pulls it down.
   *What would settle it:* Initialise `best = 200` and require *all* channels to lie within `(-150, -80)` dBm: `best > -150 && worst < -80`.

8. **[HIGH] `board/s2_dongle_test/src/main.cpp:52-78` — `testTemp()` directly mutates `SENS.sar_tctrl.tsens_dump_out` while the ESP-IDF temperature sensor driver is enabled, then calls `temperature_sensor_get_celsius()`.**
   Poking `SENS.sar_tctrl` outside the driver's spinlock violates the driver invariant, and a single successful manual poll of `tsens_ready` does not guarantee that the subsequent `temperature_sensor_get_celsius()` call (which clears and re-asserts `tsens_dump_out` inside an un-timed critical section) will not hang on its own conversion.
   *What would settle it:* Either read `SENS.sar_tctrl.tsens_out` directly during the timed manual poll and compute Celsius yourself, or do not call `temperature_sensor_get_celsius()`.

9. **[HIGH] `board/p4_hwtest/src/main.c:322-353` — Partial failure in `led_init()` leaves `s_led_ch` non-NULL with `s_led_enc` NULL or channel disabled.**
   In `led_init()`, if `rmt_new_tx_channel(&c, &s_led_ch)` succeeds (line 332) but `rmt_new_bytes_encoder()` or `rmt_enable()` fails (lines 339–341), `s_led_ch` remains non-NULL. On any subsequent call (`test_led()` on rerun, or `led_set()` in `app_main`), `if (s_led_ch) return ESP_OK;` short-circuits initialization and passes an unenabled channel or NULL encoder to `rmt_transmit()`.
   *What would settle it:* On error in `led_init()`, delete any allocated encoder/channel and reset `s_led_ch = NULL`.

10. **[MEDIUM] `board/s2_dongle_test/src/temp_debug.cpp:164-226` — Warm restarts via `ESP.restart()` between test phases preserve RTC clock/analog state across supposedly independent contexts.**
    `ESP.restart()` triggers a digital core reset that does not reset all `RTC_CNTL` and `SENS` registers to power-on defaults. If an earlier phase enables `RTC_CNTL_DIG_CLK8M_EN` or forces `tsens_power_up_force`, later phases like `P_ARDUINO_FRESH` do not run against a fresh power-on hardware state. Additionally, `probe()` at line 224 is unreachable in the `P_ARDUINO_*` cases because `nextBoot()` restarts inside the `switch`.
    *What would settle it:* Explicitly restore `RTC_CNTL_CLK_CONF_REG` and `SENS.sar_tctrl*` to boot defaults before calling `nextBoot()`.

11. **[MEDIUM] `board/t3_v161_test/src/main.cpp:63-81` — On rerun (`'r'`), `testI2C()` reconfigures `T3_OLED_SDA`/`T3_OLED_SCL` via `pinMode()` and calls `Wire.begin()` again without `Wire.end()`.**
    Unlike `s2_dongle_test` (which calls `Wire.end()`), `t3_v161_test` keeps `Wire` active for the OLED. Calling `pinMode()` on `SDA`/`SCL` during a rerun detaches the pins from the ESP32 I2C peripheral matrix while the driver is active, and calling `Wire.begin()` on an already-initialized bus in `arduino-esp32` 3.3.x can fail or leak driver state.
    *What would settle it:* Call `Wire.end()` at the start of `testI2C()` if `runNo > 1`.

12. **[MEDIUM] `board/t3_v161_test/src/main.cpp:72-75` — Manual I2C bus-clear sequence generates a spurious START condition before the STOP condition.**
    After the recovery loop exits at line 72, `T3_OLED_SCL` is `HIGH` and `T3_OLED_SDA` is `HIGH`. Line 73 then sets `T3_OLED_SDA` to `OUTPUT_OPEN_DRAIN` and drives it `LOW` while `SCL` is still `HIGH`—which is a valid I2C **START** condition—before immediately raising `SDA` for a STOP.
    *What would settle it:* Drive `T3_OLED_SCL` `LOW` first, then drive `T3_OLED_SDA` `LOW`, then raise `T3_OLED_SCL` `HIGH`, and finally raise `T3_OLED_SDA` `HIGH`.

13. **[MEDIUM] `board/s2_dongle_test/src/main.cpp:240`, `board/p4_hwtest/src/main.c:459`, `board/s3_devkit_test/src/main.cpp:194`, `board/esp32_devkit_test/src/main.cpp:146`, `board/c5_bandscan/src/radios.cpp:167`, `board/c5_bandscan/src/wifi_scan.cpp:147` — Unbounded wait loop for `PIN_BOOT` release.**
    Every firmware blocks inside `while (digitalRead(PIN_BOOT) == LOW) delay(...)` before rerunning tests. If the BOOT button sticks or the pin is shorted low after boot, the firmware hangs indefinitely and stops emitting the periodic 5 s / 10 s report that late monitors rely on.
    *What would settle it:* Add a timeout (e.g., 3 seconds) to the button-release wait loop.

---

### 3. Claims stronger than their evidence

14. **[MEDIUM] `board/research_notes/lilygo_t3_v161_examination.md:3,38,60` — Claims at line 38 that "the firmware this board arrived with" showed "a full-scale voltage with 0 %", while lines 3 and 60 state the arrival firmware was not read back, kept, or examined.**
    If the board's screen was observed before erasing flash, it should be tagged `(o)` or `(m)` and reconciled with line 60 ("The firmware the board arrived with was not examined"). Otherwise, the claim has no evidence.
    *What would settle it:* Tag the pre-erase display observation as `(o)` and clarify in lines 3 and 60 that the display was observed before the flash was erased.

15. **[MEDIUM] `board/research_notes/esp32s3_n16r8_hw678_examination.md:25` — Generalizes a single board/host serial dropout into a broad rule about USB-UART bridges ("This repeats an earlier note in this repository about USB-UART bridges: back up in chunks").**
    A timeout 5% into a 16 MB read on one macOS host and one CH343 board without swapping cables, ports, or USB hubs does not prove the CH343 bridge itself cannot sustain continuous reads.
    *What would settle it:* Qualify the finding as observed on this host/cable/CH343 combination rather than an inherent fault of USB-UART bridges.

---

### 4. Internal contradictions

16. **[MEDIUM] `board/p4_hwtest/README.md:5` vs `board/p4_hwtest/src/main.c:83-99` — README claims the probe confirmed "47 signal positions ... (J6 pins 1 to 26, J7 pins 1 to 8 and 10 to 23)", which sums to 48 pins, because `PINS[]` in `main.c` also skips `J7-14`.**
    In `main.c:96`, `PINS[]` jumps from `J7-13` (GPIO36) to `J7-15` (GPIO34), skipping both `J7-9` and `J7-14` (`26 + 8 + 4 + 9 = 47`).
    *What would settle it:* Change `board/p4_hwtest/README.md:5` to read "J7 pins 1 to 8, 10 to 13 and 15 to 23".

17. **[MEDIUM] `board/t3_v161_test/README.md:9-23,41` vs `board/t3_v161_test/src/main.cpp:184-193,205-210` — README claims "All eight verdict steps passed", but the table defines ten steps capable of returning `PASS`/`FAIL`.**
    In `main.cpp`, `lora_dio1` and `sd` downgrade their verdicts from `PASS`/`FAIL` to `INFO` when the board has a TCXO and no SD card inserted, leaving eight active `PASS`/`FAIL` steps on that specific run.
    *What would settle it:* State in `README.md:41` that 8 of the 10 verdict steps ran (`lora_dio1` and `sd` reported `INFO`).

18. **[LOW] `board/t3_v161_test/README.md:43` and `board/research_notes/lilygo_t3_v161_examination.md:38` vs `board/t3_v161_test/src/main.cpp:219` — Prose recommends treating battery readings above `4.25 V` as "no battery", but `main.cpp` uses `bat > 4300` (`4.30 V`).**
    With a measured unloaded charger voltage of `4.31 V`, `bat > 4300` has only 10 mV of margin and contradicts the 4.25 V threshold stated in the note and README.
    *What would settle it:* Change `bat > 4300` to `bat > 4250` in `board/t3_v161_test/src/main.cpp:219`.

---

### 5. Privacy leaks

19. **[LOW] `board/p4_hwtest/src/main.c:138` and `board/p4_hwtest/README.md` — No static privacy leaks exist in any supplied file, but `p4_hwtest` prints the chip's unique factory eFuse base MAC address without a redaction warning.**
    `board/c5_bandscan/README.md:10` warns users to keep `C5SCAN/1` output (which prints nearby BSSIDs and SSIDs) out of published logs, whereas `board/p4_hwtest/README.md` does not warn that `P4HW/1 INFO mac base=...` prints the board's unique hardware MAC address.
    *What would settle it:* Add a note to `board/p4_hwtest/README.md` advising users to redact the `mac` line before sharing test output.

---

### 6. Candidates for the topic guides

1. **GUI/displays guide (`lilygo_t3_v161_examination.md`):** When an ESP32 resets mid-transaction while updating an I2C display that has no dedicated reset pin, the display can hold `SDA` low indefinitely until firmware manually bit-bangs up to nine `SCL` clock pulses followed by a `STOP` condition before calling `Wire.begin()`.
2. **Power / ADC guide (`lilygo_t3_v161_examination.md`):** On boards where the battery ADC divider is connected directly to the Li-ion charger IC output, an unloaded charger reads ~4.31 V, so firmware should classify voltages above ~4.25 V as "no battery connected" rather than "100% charged".
3. **Wi-Fi guide (`diymall_esp32c5_mini_examination.md`):** Some boards fitted with both a PCB/chip antenna and a U.FL connector route the RF path through a physical 0 Ω solder link rather than an RF switch IC, meaning an attached external antenna is completely disconnected until the resistor is moved.
4. **Crash debugging guide (`board/s2_dongle_test/README.md`):** On ESP32-S2, `temperature_sensor_ll_get_raw_value()` spins on `SENS.sar_tctrl.tsens_ready` inside a critical section with no timeout, so a stalled temperature sensor clock or peripheral state triggers a 300 ms interrupt-watchdog (`IWDT`) reset inside `temperatureRead()`.
5. **Wi-Fi / security guide (`esp32_devkit_at_firmware_examination.md`):** Stock Espressif ESP-AT factory images ship with well-known sample RSA private keys in the `at_customize` partition and default to country code `CN` (channels 1–13 at 19.5 dBm), so any product retaining ESP-AT must replace the keys and set `AT+CWCOUNTRY`.
