# Validation of the ESP32-S3 ADC draft (2026-11-22)

A long draft on the ESP32-S3 ADC ("architecture and implementation best practices") was checked claim by claim against Espressif's datasheets, the ESP-IDF v5.5.1 Programming Guide and source, and arduino-esp32 3.3.12, before any of it went into `board/reports/ESP32 ADC practices.md`. The draft had no sources. This file records what held, what did not, and what could not be checked. Tags as in the guide: (h) datasheet, (e) IDF documentation, (s) source.

## Held

| Draft claim | Evidence |
|---|---|
| Two SAR ADCs, 12-bit, ten channels each; ADC1 on GPIO1–10, ADC2 on GPIO11–20 | (s) `soc_caps.h` S3: `SOC_ADC_PERIPH_NUM 2`, `SOC_ADC_CHANNEL_NUM 10`, 12-bit widths; S3 pin lists per the IDF ADC page |
| Datasheet conditions: 100 nF external capacitor, DC input, 25 °C, Wi-Fi disabled | (h) S3 datasheet v2.2 §5.5, verbatim |
| DNL ±4 LSB, INL ±8 LSB, sampling rate up to 100 kSPS | (h) Table 5-5 |
| Effective ranges 0–850 / 1100 / 1600 / 2900 mV with total error ±5 / ±6 / ±10 / ±50 mV | (h) Table 5-6 |
| Pin alternates: GPIO3 strap (JTAG source), GPIO15/16 32 kHz crystal, GPIO19/20 USB D-/D+ | (h) pin tables and strapping section |
| Power-up glitch table: low-level, about 60 µs, on GPIO1–14, GPIO15/16 (as `XTAL_32K_P/N`), GPIO17; low and high on GPIO18 and GPIO19; pull-down and high on GPIO20 | (h) Table 2-2 |
| ADC2 is shared with Wi-Fi through an arbiter; ADC1 is not | (e) oneshot page; (s) `SOC_ADC_ARBITER_SUPPORTED`, "Only ADC2 support arbiter" |
| ADC2 reads can fail with `ESP_ERR_TIMEOUT` | (e) oneshot page; (s) `adc_oneshot.c` |
| Curve-fitting calibration from factory eFuse data, via `adc_cali_curve_fitting_config_t` | (e) calibration page; (s) `adc_cali_schemes.h`, `esp_efuse_table.csv` (block 2, one field in block 1) |
| Digital controller with DMA, IIR filters and threshold monitors | (s) `SOC_ADC_DMA_SUPPORTED`, two filters, two monitors; GDMA trigger id 8 |
| ULP can read the ADC during sleep; `Sar_sel` 0 = ADC1, 1 = ADC2 | (e) ULP instruction set |
| 8 KB RTC slow memory | (h) memory map |
| 340 mA peak transmit current (802.11b), 21 dBm | (h) Tables 5-7 and 6-2 |
| Averaging improves DNL | (h) footnote to Table 5-5 |

## Did not hold

| Draft claim | What the sources say |
|---|---|
| "Out of the box, the ADC peripheral defaults to ATTEN0 (0 dB)", so 3.3 V reads 4095 | Half right. arduino-esp32 3.3.12 defaults to `ADC_11db`, so the trap as described does not occur there (s). In the IDF the caller sets `adc_oneshot_chan_cfg_t.atten`; an omitted field is zero, which is `ADC_ATTEN_DB_0`, so the saturation does happen to IDF code that forgets it (s). The draft presented it as a universal out-of-the-box default |
| ULP instruction "`ADC Rdst, Sar_Mux, Sel`" | Operand order is `ADC Rdst, Sar_sel, Mux`, and `Mux` selects pad `Mux - 1` (e) |
| ADC2 reads "wait indefinitely for the hardware arbiter" | `adc_oneshot_read()` returns `ESP_ERR_TIMEOUT` when it cannot take the unit or the result is invalid (e, s) |
| Wi-Fi and Bluetooth lock ADC2 out while active; all ADC2 reads then fail | On the S3 the arbiter lets reads through between the radio's uses; the IDF 4.4 text was "may fail". The always-fails behaviour belonged to the classic ESP32 under IDF 4.4 |
| ADC2 is usable for continuous sampling in radio-free products | Continuous (DMA) mode on ADC2 is withdrawn on the S3 "due to hardware limitations, as unstable results have been observed" (e); the digital controller supports unit 0 only (s). Scheduled oneshot reads on ADC2 with the radio off are not contradicted by anything read |
| Lower deadband: the S3 cannot resolve the bottom 50–100 mV | The S3 datasheet's effective ranges start at 0 mV (h), so no such floor is specified; that says nothing about offset or noise near zero, which was not measured. The 100–150 mV lower limit is the classic ESP32's (IDF 4.4 ADC page) |
| Each pattern-table entry has its own resolution | Bit width is fixed at 12 in the digital controller (s). The "16 entries" part does not match the driver either: `SOC_ADC_PATT_LEN_MAX` is 24, "two pattern table, each contains 12 items", consistent with four 24-bit register fields of one-byte items per unit (s). The register comments say "item 0 ~ 3" per register, so the TRM would settle the hardware count; it was not read |
| Power-up glitches on "GPIO1 through GPIO14, GPIO17 and GPIO18" | Also GPIO15 and GPIO16 (as `XTAL_32K_P/N`), GPIO19 and GPIO20 (h). The draft's own table had them; its text did not |
| "GDMA Channel 8" | 8 is the ADC's GDMA trigger (peripheral select) id, not a channel number (s) |
| Usable "up to ~3.1 V" / "3.1 V–3.3 V" at ATTEN3 | The datasheet's effective range ends at 2900 mV (h). 3100 mV appears only as the IDF 4.4 page's measurable range, which is not an accuracy claim |

## Could not be verified from the sources read; left out or tagged (i)

- Source impedance must not exceed 10 kΩ. No such limit in the datasheet or the IDF pages read.
- The radio uses ADC2 for AGC, PA linearity and carrier-leakage calibration. The source names only a Wi-Fi "power detect" (`pwdet`) arbiter client.
- Reading ADC2 during RF activity degrades the radio (packet errors).
- RTC "analog threshold comparators" that wake the chip directly.
- "Best linearity between 15 % and 85 % of full scale."
- The native reference is "approximately 1.1 V" on the S3 and the attenuator is resistive. (1100 mV is the documented design value for the classic ESP32.)
- Samples are streamed to PSRAM by DMA.

## Scope extension: the other chips

Same sources for nine more targets: `soc_caps.h`, `adc_channel.h`, `adc_cali_schemes.h` at v5.5.1 and each chip's datasheet (S2 v1.9, C3 v2.5, C6 v1.6, H2 v1.3, C5 v1.5, C61 v1.1, P4 v0.7). Results are the table in the guide. The findings that change advice:

- ADC2 exists on the ESP32, S2, S3, C3 and P4 only. On the C3 it is one pin (GPIO5) and both oneshot and DMA use are withdrawn in IDF 5.5.1 behind `CONFIG_ADC_ONESHOT_FORCE_USE_ADC2_ON_C3` and `CONFIG_ADC_CONTINUOUS_FORCE_USE_ADC2_ON_C3_S3`.
- The C6, H2, C5, C61 and P4 specify 0–3300 mV at ATTEN3; the S2, S3 and C3 stop at 2300, 2900 and 2500 mV.
- Top-setting error: S3 ±50 mV, C6 ±40, C3 ±35, H2 ±23, S2 ±17, C5/C61/P4 ±15.
- Line fitting on the ESP32, S2 and C2; curve fitting on all the others.
- The C5 and C61 datasheets give 2000 kSPS; the IDF continuous driver's limit is 83 333 Hz on every chip except the classic ESP32 (20 kHz to 2 MHz).
- The S2 figures apply from date code 212023 (shielding case) or D/C 2321 (label); earlier batches differ (h).
- Not read: the ESP32 and ESP32-C2 datasheets.
