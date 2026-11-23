# Reconciliation of the ADC note review (2026-11-22)

Codex and Antigravity/Gemini each read `board/reports/ESP32 ADC practices.md` and `board/research_notes/adc_validation.md` against `brief.md`. Codex returned 14 findings, Gemini 18 plus 8 omissions. Each was checked against the guide and, where it cites one, the pinned source or datasheet. Nothing was built or run.

## Accepted and fixed

| Finding | Reviewer | Check | Change |
|---|---|---|---|
| Arduino `analogSetPinAttenuation()` before the first read is ignored, and millivolt calibration follows the global attenuation | Codex HIGH-1 | Confirmed in 3.3.12 `esp32-hal-adc.c` (`__analogChannelConfig`, single-channel branch; `__analogReadMilliVolts`) | Guide uses global `analogSetAttenuation()`; mixed attenuations sent to the IDF API |
| Arduino loop averages failed reads; a 0 is ambiguous | Both | Correct | Snippet restricted to ADC1, ambiguity stated |
| C example: missing `esp_log.h`; `e` undeclared when neither scheme macro is set; second channel aborts on `adc_oneshot_new_unit` | Both | Correct | Header added, `e` initialised, example declared single-channel |
| Calibrating the mean of raw counts is not the mean of millivolts | Codex MEDIUM-9 | Correct for a nonlinear curve | Each sample converted, then averaged |
| Effective range is not a protection rating; a powered source on an unpowered chip | Both (Codex HIGH-3, Gemini HIGH-6) | Correct | Practice 2 sentence, tagged (i) |
| Glitch figures are typical; GPIO19/20 sequences last 3.2 ms and 2 ms; contention with low-impedance sources | Both | Confirmed in S3 datasheet Table 2-2 footnote 2 | Practice 5 rewritten |
| "0 to 1 V" example exceeds the S2's ATTEN1 range (950 mV) | Codex MEDIUM-6 | Confirmed in S2 datasheet | Example labelled S3-specific |
| S2 figures apply from date code 212023 / D/C 2321 | Codex MEDIUM-7 | Confirmed in S2 datasheet note | Table note and validation record |
| Two-point calibration criterion; capacitor settling arithmetic and limits | Codex MEDIUM-10, -11 | Correct (50 kΩ × 100 nF = 5 ms) | Practices 3 and 4 |
| Checklist's continuous-mode window ignored the classic ESP32; rate is shared across a pattern | Both | Correct | Checklist and mistakes |
| Verdicts in the validation note claimed more than the evidence (pattern table; near-zero resolution) | Codex LOW-13, -14 | Correct | Both verdicts reworded |
| S3 pattern limit is 12 entries for ADC1, not 24 | Gemini HIGH-5 | Confirmed: `SOC_ADC_PATT_LEN_MAX 24` is "two pattern table, each contains 12 items"; register fields are `[23:0]` | Practice 6 and validation record |
| Omitting `.atten` in the IDF selects 0 dB, so the draft's saturation trap is real for IDF code | Gemini MEDIUM-7 | Confirmed: `ADC_ATTEN_DB_0 = 0` in `hal/adc_types.h` | Practice 2, mistakes row, validation verdict changed to "half right" |
| Classic ESP32 ADC2 still fails for as long as Wi-Fi is started under IDF 5 | Gemini MEDIUM-10 | Confirmed: no arbiter macro; `adc2_wifi_acquire` in `adc_share_hw_ctrl.c` | Practice 1 |
| ADC2 is fine without a radio (P4; radio-free S2/S3 oneshot) | Gemini MEDIUM-11 | Correct | Practice 1, checklist, validation verdict narrowed |
| Live straps sit on ADC1 pins of other chips | Gemini HIGH-1 | Confirmed for C3 GPIO2 and C6 GPIO4/5 from the datasheets read for the inventory note; H2, C5 and C61 not checked and not named | Practice 5 paragraph, mistakes row |
| ULP: `ulp_mode` values, `ulp_adc_init()`, FSM-only instruction, raw-count thresholds | Gemini MEDIUM-12 | Confirmed in `hal/adc_types.h` and `ulp_adc.h` | Practice 7 |
| Back-to-back burst behind the capacitor samples one held voltage | Gemini MEDIUM-14 | Correct as reasoning | Practice 4, (i) |
| S2 oneshot results are 13-bit | Gemini LOW-16 | Confirmed: `SOC_ADC_RTC_MAX_BITWIDTH 13` | Table note |
| "(inventory note)" used in place of an evidence tag | Gemini LOW-17 | Correct | Primary tags added |
| RNG note too narrow; monitors compare raw counts; internal pulls; 25 °C only; `default_vref` | Gemini LOW-18, MEDIUM-9, omissions | Accepted as (i) or (s) | One sentence each |

## Not adopted

| Finding | Reviewer | Why |
|---|---|---|
| The C6 has an analog comparator | Gemini omission | `SOC_ANA_CMPR_SUPPORTED` is absent from the C6 header at v5.5.1; it is present on the C5, C61, H2 and P4, and the guide says so |
| H2 GPIO1–3, C3/C6/H2 GPIO0/1 as straps or crystal pins | Gemini HIGH-1 (part) | Stated as belief; those datasheets' strapping tables were not read, so not named |
| A bottom deadband "up to the offset error" on the newer chips | Gemini MEDIUM-15 | Plausible, unmeasured; the guide says the datasheets specify from 0 mV and that offset near zero was not measured |
| Frame-format parsing, teardown order, LP-core sampling on the C6/C5/P4 | Gemini omissions | Scope; left for a later pass |
| `<stdbool.h>` / `<stdint.h>` missing | Gemini HIGH-2 (part) | The ESP-IDF headers included already provide them |

## Limits

Text review. The reference code was not compiled. The H2, C5, C61 and P4 strapping tables, the classic ESP32 and C2 datasheets and the S3 technical reference manual were not read. The other chips' table rows come from datasheet tables extracted as text; the reviewers confirmed the S3 and S2 rows and did not assess the rest.
