<!-- Raw Codex output (fresh thread), unedited apart from this header. Line numbers refer to the reviewer's copies, before the fixes. -->

### [HIGH-1] Arduino attenuation recipe does not work as written
- Location: 01_adc_practices.md, Practice 2 L41 and reference L151–152; "before the first read".
- Why wrong / unsupported / risky: In 3.3.12, the per-pin setter only configures an already initialized analog pin. On a fresh pin this call is ignored. Moreover, millivolt calibration uses global `__analogAttenuation`, so initializing first and then changing only the pin can mismatch conversion and calibration.
- Evidence: [Pinned Arduino source](https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/esp32-hal-adc.c), `__analogChannelConfig()` and `__analogReadMilliVolts()`.
- Fix: For this single-attenuation example, use `analogSetAttenuation(ADC_2_5db)` before reading. Use IDF handles for independently calibrated attenuations.

### [HIGH-2] Arduino averaging silently incorporates failures
- Location: 01_adc_practices.md, reference L152–153; "a 0 here ... means the read lost to the radio".
- Why wrong / unsupported / risky: Zero also represents initialization/calibration errors or a legitimate zero input. Mixed failures and successes produce a plausible, biased nonzero average. The snippet contradicts Practice 1 and the checklist's instruction to discard failed conversions.
- Evidence: [Pinned Arduino source](https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/esp32-hal-adc.c), `__analogReadMilliVolts()`; arithmetic of L152–153.
- Fix: Restrict this example to ADC1 and explain the ambiguous return value. Use the error-returning IDF API when validity matters.

### [HIGH-3] Effective measurement range is not an electrical protection specification
- Location: 01_adc_practices.md, Practice 2 L41 and checklist L159; "signal maximum inside ... effective range".
- Why wrong / unsupported / risky: Missing: check negative transients, fault voltages, and sensor/battery voltage while the MCU supply is off; attenuation does not establish input protection or powered-off tolerance.
- Evidence: The guide supplies accuracy ranges, not these electrical limits. [S3 datasheet](https://documentation.espressif.com/esp32-s3_datasheet_en.pdf), §5, distinguishes operating conditions from stress ratings. I believe externally powered inputs can also back-power an unpowered device; I have not inspected a target-specific injection-current specification.
- Fix: Add a separate electrical-limit and power-sequencing check, with appropriate input protection.

### [HIGH-4] Sixty microseconds is not a safe reset design bound
- Location: 01_adc_practices.md, Practice 5 L67–70; "must tolerate a 60 µs level at reset".
- Why wrong / unsupported / risky: The table specifies typical power-up durations, not guaranteed maxima or all reset behavior. USB pins have two high pulses and a much longer overall sequence: 3.2 ms on GPIO19 and 2 ms on GPIO20. A low-impedance sensor can also contend with an output glitch; considering only what the pin drives misses this.
- Evidence: [S3 datasheet](https://documentation.espressif.com/esp32-s3_datasheet_en.pdf), Table 2-2, especially footnotes 1–2.
- Fix: Preserve the power-up/typical qualifiers and full sequence; use hardware isolation or safe defaults where glitches matter.

### [MEDIUM-5] The standalone C example lacks its logging header
- Location: 01_adc_practices.md, reference L117–119 and L136; "ESP_LOGW".
- Why wrong / unsupported / risky: The listed includes do not establish the logging macro. The example needs `esp_log.h`. Separately, if neither calibration scheme macro is enabled, preprocessing removes both declarations of `e` but leaves its use; this is a conditional portability defect, not proof that a listed supported target selects neither scheme.
- Evidence: The supplied snippet and [IDF calibration header](https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_adc/include/esp_adc/adc_cali_scheme.h).
- Fix: Include `esp_log.h`; initialize `e` to `ESP_ERR_NOT_SUPPORTED` before the conditional and assign within each branch.

### [MEDIUM-6] The supposedly portable 1 V example exceeds the S2 range
- Location: 01_adc_practices.md, reference L114–130; "any chip with ADC1 ... 0 to 1 V signal".
- Why wrong / unsupported / risky: Fixed ATTEN1 is insufficient on the S2: its calibrated effective range ends at 950 mV. The last 50 mV of the advertised signal lies outside the quoted accuracy range. Practice 2's generic 1 V recommendation has the same problem when carried over unchanged.
- Evidence: [S2 datasheet v1.9](https://documentation.espressif.com/esp32-s2_datasheet_en.pdf), Table 5-6: ATTEN1 0–950 mV; ATTEN2 0–1200 mV.
- Fix: Label the example S3-specific or select attenuation and matching calibration by target and maximum voltage.

### [MEDIUM-7] S2 accuracy is conditional on production date
- Location: 01_adc_practices.md, other-chips table L95; "0–2300 mV, ±17 mV"; 02_adc_validation.md, scope extension L51–55.
- Why wrong / unsupported / risky: Both documents omit the datasheet's production-date restriction, so the table appears applicable to all S2 stock. Earlier batches require batch-specific range and accuracy information.
- Evidence: [S2 datasheet v1.9](https://documentation.espressif.com/esp32-s2_datasheet_en.pdf), note below Table 5-6: shielding-case Date Code 212023 or later, or assembly label D/C 1 and D/C 2 2321 or later.
- Fix: Carry that eligibility note into the table and validation record; identify older boards before relying on these figures.

### [MEDIUM-8] Channel-shaped setup API cannot initialize a second channel
- Location: 01_adc_practices.md, reference L124–130; "adc_setup(adc_channel_t ch)".
- Why wrong / unsupported / risky: Calling this function for another input allocates ADC1 again. The second allocation fails and `ESP_ERROR_CHECK` aborts. Only one channel is configured, although the read function accepts an arbitrary channel. One global calibration handle also cannot represent arbitrary channel/attenuation combinations.
- Evidence: Supplied control flow; [IDF oneshot header](https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_adc/include/esp_adc/adc_oneshot.h), allocation returns `ESP_ERR_NOT_FOUND` when already in use.
- Fix: Declare a single-channel example explicitly, or allocate the unit once and configure channels separately with matching calibration contexts.

### [MEDIUM-9] Calibrating the mean is not averaging calibrated millivolts
- Location: 01_adc_practices.md, reference L139–144; "Averaged millivolts".
- Why wrong / unsupported / risky: The C path calculates calibration(mean(raw)); the Arduino path calculates mean(calibration(raw)). Curve fitting is nonlinear, so these differ when readings span a nonlinear region. A varying input can therefore produce a different result from the advertised mean voltage; integer division also discards fractional raw counts first.
- Evidence: [Pinned curve-fitting implementation](https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_adc/adc_cali_curve_fitting.c), polynomial correction; supplied L144 versus L152.
- Fix: Convert each successful sample and average successful millivolt results, or explicitly describe the raw-domain estimator and its steady-input assumption.

### [MEDIUM-10] Calibration effort is tied to the wrong error criterion
- Location: 01_adc_practices.md, Practice 3 L49; "two-point board calibration is worth it only when the datasheet error ... is larger".
- Why wrong / unsupported / risky: Divider gain error, leakage/loading, and board offsets can violate the required system accuracy even when ADC error is acceptable. Conversely, a two-point fit cannot generally eliminate ADC nonlinearity, noise, or temperature drift. The criterion contradicts the preceding distinction between chip and board errors.
- Evidence: Practice 3's own error allocation; two-point calibration corrects gain and offset, not arbitrary residual error (engineering inference).
- Fix: Base board calibration on the full system error budget and measured residuals; state which errors the chosen correction addresses.

### [MEDIUM-11] A capacitor is presented as a universal impedance cure
- Location: 01_adc_practices.md, Practice 4 L55–57; "100 nF from each analog pin to ground".
- Why wrong / unsupported / risky: A reservoir helps transient acquisition but cannot guarantee settling at arbitrary repetition rates or correct leakage error. It can also destabilize a directly connected amplifier. For 100 kΩ/100 kΩ, the Thevenin resistance is 50 kΩ: 100 nF gives τ=5 ms and approximately 45 ms to settle a full-scale step within half a 12-bit count.
- Evidence: RC settling calculation, assuming an ideal first-order network (inference).
- Fix: Specify bandwidth, startup delay and acquisition-rate assumptions; verify amplifier capacitive-load stability and source loading.

### [MEDIUM-12] The universal continuous-mode checklist contradicts the ESP32 exception
- Location: 01_adc_practices.md, checklist L164; "inside 611 Hz to 83 333 Hz".
- Why wrong / unsupported / risky: L105 and L108 explicitly give the classic ESP32 a 20 kHz–2 MHz window. Following the final checklist can therefore select a rejected configuration. Missing: distinguish aggregate conversion rate from each channel's rate when a pattern cycles across multiple channels.
- Evidence: Internal contradiction between L105/L108 and L164; pattern cycling described in Practice 6.
- Fix: Make the checklist target-specific and state the per-channel rate for the actual pattern, including repeated entries.

### [LOW-13] The pattern-table verdict rejects more than its evidence establishes
- Location: 02_adc_validation.md, Did not hold L34; "16-entry pattern table"; 01_adc_practices.md, Practice 6 L76.
- Why wrong / unsupported / risky: The validation record itself reports sixteen register-backed items per unit and says the counts were not reconciled. That does not disprove a sixteen-entry hardware table. It does disprove selectable per-entry resolution and identifies a different driver limit. Combining those conclusions makes an unresolved hardware claim look refuted.
- Evidence: Supplied validation L34; [S3 capability source](https://github.com/espressif/esp-idf/blob/v5.5.1/components/soc/esp32s3/include/soc/soc_caps.h) defines 24 and fixed 12-bit digital width.
- Fix: Split the claims and mark hardware capacity unresolved pending TRM/HAL reconciliation.

### [LOW-14] Specified accuracy ranges are converted into absolute detection claims
- Location: 01_adc_practices.md, other-chips note L105 and mistakes L171; "cannot read near ground".
- Why wrong / unsupported / risky: A published lower measurement-range limit establishes where performance is specified; it does not by itself prove that all lower voltages are undetectable. The validation record similarly treats a range beginning at zero as sufficient proof of near-zero resolving performance. Neither inference establishes offset, noise, or minimum distinguishable signal.
- Evidence: The documents' own distinction between effective/calibrated and merely measurable ranges at 02_adc_validation.md L37.
- Fix: Say "outside the specified measurement range" and avoid deadband/resolution claims without transfer-characteristic evidence or measurements.

## Checked and found correct

- S3 ATTEN0–3 calibrated ranges and ±5/±6/±10/±50 mV errors match [datasheet v2.2 Table 5-6](https://documentation.espressif.com/esp32-s3_datasheet_en.pdf).
- S3 ±4 LSB DNL, ±8 LSB INL, 100 kSPS and stated test conditions match [§5.5](https://documentation.espressif.com/esp32-s3_datasheet_en.pdf).
- S3 glitch pin enumeration is correct; the timing interpretation needs HIGH-4's correction ([Table 2-2](https://documentation.espressif.com/esp32-s3_datasheet_en.pdf)).
- S2 table endpoint ranges, errors, DNL/INL and rate match [§5.5](https://documentation.espressif.com/esp32-s2_datasheet_en.pdf), subject to MEDIUM-7.
- Arduino 3.3.12 global attenuation starts at `ADC_11db` ([pinned source](https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/esp32-hal-adc.c)).
- The C snippet's calibration structure names and designated fields exist in the [pinned scheme header](https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_adc/include/esp_adc/adc_cali_scheme.h).
- S3 source specifies ADC1-only digital support, fixed 12-bit results, four-byte result records and 611–83,333 Hz ([capability header](https://github.com/espressif/esp-idf/blob/v5.5.1/components/soc/esp32s3/include/soc/soc_caps.h)).
- No personal paths, usernames, email addresses or identifiable private repository names appear in the two document bodies.

## Not assessed

- Exhaustive independent verification of every target's pins, calibration capabilities, intermediate attenuation specifications, eFuse layout, arbiter priorities and rate limits.
- ULP instruction operands and sleep handoff, RNG entropy behavior, and complete reconciliation of hardware pattern capacity with driver/HAL behavior.
- Compilation, hardware measurements, production-lot behavior, and board-specific availability or loading of listed GPIOs.
- Contents of linked inventory/power notes and other repository files; their claims were not independently validated.
