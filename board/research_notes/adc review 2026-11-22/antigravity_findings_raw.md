<!-- Raw Antigravity output (gemini-4-argon-high, 20 027 input tokens), unedited apart from this header. Line numbers refer to the reviewer's copies, before the Codex fixes were applied. -->

### [HIGH-1] 100 nF capacitors on ADC1 strapping pins break boot on non-S3 chips
- Location: `01_adc_practices.md`, Practices 4–5; `"100 nF from each analog pin to ground"`
- Why wrong / unsupported / risky: Practice 5 only lists S3 pin roles (where ADC1's sole strap, GPIO3, is off by default), while line 106 applies Practice 4 unchanged to all chips. On C3, C6, H2, C5, and C61, active boot straps and 32 kHz crystal pins sit on ADC1 (I believe C3 GPIO2; C6 GPIO4/5; H2 GPIO1–3; C3/C6/H2 GPIO0/1). A 100 nF capacitor or divider to ground holds high-default straps low during reset, preventing boot.
- Evidence: `01_adc_practices.md` lines 57, 63–70, 97–101, 106; I believe C3/C6/H2/C5/C61 datasheets (Strapping Pins).
- Fix: Warn against placing 100 nF capacitors or pull-down dividers on active strapping pins, and list ADC1 straps per chip.

### [HIGH-2] Reference C code fails to compile against ESP-IDF v5.5.1
- Location: `01_adc_practices.md`, Reference implementation; `"ESP_LOGW("adc", "no calibration: %s", esp_err_to_name(e));"`
- Why wrong / unsupported / risky: First, line 136 uses `ESP_LOGW` without `#include "esp_log.h"` (I believe none of the three included `esp_adc` headers includes it), failing under `-Werror=implicit-function-declaration`. Second, `esp_err_t e` is declared only inside the `#if` and `#elif` branches; if neither calibration macro is truthy, `e` on line 136 is undeclared. `<stdbool.h>` and `<stdint.h>` are also omitted.
- Evidence: `01_adc_practices.md` lines 117–119, 129–136; I believe ESP-IDF v5.5.1 `esp_log.h` and `esp_adc/*.h`.
- Fix: Include `"esp_log.h"`, `<stdbool.h>`, and `<stdint.h>`, and initialize `esp_err_t e = ESP_ERR_NOT_SUPPORTED;` before `#if`.

### [HIGH-3] `adc_setup(adc_channel_t ch)` aborts on the second channel configured
- Location: `01_adc_practices.md`, Reference implementation; `"ESP_ERROR_CHECK(adc_oneshot_new_unit(&unit, &s_adc));"`
- Why wrong / unsupported / risky: `adc_setup()` takes a channel `ch`, implying per-channel setup matching `adc_read_mv(adc_channel_t ch, ...)`, yet it unconditionally calls `adc_oneshot_new_unit(&unit, &s_adc)`. In ESP-IDF v5.5.1, I believe `adc_oneshot_new_unit()` allocates the hardware unit singleton once and returns `ESP_ERR_NOT_FOUND` if `ADC_UNIT_1` is already allocated—causing `ESP_ERROR_CHECK` to `abort()` the firmware when a second ADC1 channel is initialized. It also leaks `s_cali`.
- Evidence: `01_adc_practices.md` lines 124–137; I believe ESP-IDF v5.5.1 `components/esp_adc/adc_oneshot.c` (`adc_oneshot_new_unit`).
- Fix: Allocate `s_adc` and `s_cali` only once (`if (!s_adc)`), or split unit initialization from per-channel `adc_oneshot_config_channel()`.

### [HIGH-4] Arduino snippet averages failed reads and misstates failure value
- Location: `01_adc_practices.md`, Reference implementation; `"a 0 here on an ADC2 pin means the read lost to the radio"`
- Why wrong / unsupported / risky: Practice 1 (lines 20–22) notes that S3 ADC2 reads fail intermittently under Wi-Fi and warns to `"discard failed reads rather than averaging them in"`. Yet line 152 blindly sums 32 `analogReadMilliVolts(PIN)` calls. If several reads fail and return `0`, `sum / 32` is not `0`, but a corrupted low average. Moreover, a `0` return is indistinguishable from 0 mV.
- Evidence: `01_adc_practices.md` lines 20–22, 152–153, 168; I believe arduino-esp32 3.3.12 `esp32-hal-adc.c`.
- Fix: Reject `0` returns before averaging (or use `adc_oneshot_read()` to distinguish `ESP_ERR_TIMEOUT` from 0 mV) and correct line 153's comment.

### [HIGH-5] Sizing S3 ADC1 continuous patterns to `SOC_ADC_PATT_LEN_MAX` (24) overflows ADC1's 12-item table
- Location: `01_adc_practices.md`, Practice 6; `"size a pattern from the driver's SOC_ADC_PATT_LEN_MAX, not from the register count"`
- Why wrong / unsupported / risky: `02_adc_validation.md` line 34 quotes `soc_caps.h`: `SOC_ADC_PATT_LEN_MAX 24, "two pattern table, each contains 12 items"`. Because 24 spans both units and S3 DMA supports ADC1 only, ADC1 has at most 12 slots. Four registers hold 12 bytes because I believe each `APB_SARADC_SAR1_PATT_TABn_REG` pattern field is 24 bits (`[23:0]`), not 32 bits.
- Evidence: `01_adc_practices.md` line 76; `02_adc_validation.md` line 34; I believe ESP-IDF v5.5.1 S3 `soc_caps.h` and `apb_saradc_reg.h`.
- Fix: Cap single-unit continuous patterns at 12 items, and note that each pattern register uses a 24-bit field.

### [HIGH-6] Battery dividers violate `VDD + 0.3 V` when the 3.3 V rail is off
- Location: `01_adc_practices.md`, Practice 2; `"a 4.2 V cell through 1:1 is 2.1 V"`
- Why wrong / unsupported / risky: Practice 2 connects a 4.2 V cell through a 1:1 divider (2.1 V) without noting the pin's absolute maximum rating (`VDD + 0.3 V`). If the 3.3 V rail powers off (`VDD = 0 V`) while the battery remains attached, 2.1 V forward-biases the internal ESD diode, back-powering or damaging the chip.
- Evidence: `01_adc_practices.md` lines 26, 41; I believe ESP32-S3 datasheet v2.2 "Absolute Maximum Ratings".
- Fix: Warn that pin voltage must not exceed `VDD + 0.3 V` when `VDD` is off (switch the divider or limit injection current).

### [MEDIUM-7] Validation note wrongly rejects `ATTEN0` default; omitting `.atten` in IDF selects 0 dB
- Location: `02_adc_validation.md` line 28 & `01_adc_practices.md` line 39; `"The IDF oneshot driver has no default"`
- Why wrong / unsupported / risky: The draft claimed the peripheral defaults to `ATTEN0` (0 dB). Both the hardware attenuation registers (reset `0`) and ESP-IDF's `adc_atten_t` enum (I believe `ADC_ATTEN_DB_0 == 0`) map `0` to `ATTEN0`. In C, omitting `.atten` in `adc_oneshot_chan_cfg_t` zero-initializes it to `ADC_ATTEN_DB_0`, which `adc_oneshot_config_channel()` accepts without error—silently selecting 0 dB.
- Evidence: `01_adc_practices.md` lines 39, 127; `02_adc_validation.md` line 28; I believe ESP-IDF v5.5.1 `hal/adc_types.h` and `apb_saradc_reg.h`.
- Fix: Explain that omitting `.atten` in ESP-IDF zero-initializes to `ADC_ATTEN_DB_0` (0 dB), while Arduino defaults to `ADC_11db`.

### [MEDIUM-8] Practice 5 misframes ADC input power-up glitches as a digital-output hazard
- Location: `01_adc_practices.md`, Practice 5; `"a MOSFET gate or an enable line may not"`
- Why wrong / unsupported / risky: An ADC pin is an analog input, not an output driving a MOSFET gate. The actual hazards of the 60 µs power-up glitches are driver contention against low-impedance op-amp outputs (especially on high-glitching GPIO18–20) and discharging Practice 4's 100 nF capacitor at reset, skewing early-boot reads before `RC` settling.
- Evidence: `01_adc_practices.md` lines 55–57, 67, 70; `02_adc_validation.md` line 14 (S3 datasheet v2.2 Table 2-2).
- Fix: Advise adding series isolation resistance for active buffers and waiting several `R * C` time constants after reset before sampling.

### [MEDIUM-9] Reference C code fails permanently without eFuse data and omits ESP32 `default_vref`
- Location: `01_adc_practices.md`, Practice 3 vs Reference implementation; `"if (!n || !s_cali) return false;"`
- Why wrong / unsupported / risky: Practice 3 (line 49) advises falling back loudly when eFuse data is missing, yet when `s_cali` is `NULL`, `adc_read_mv()` runs 32 blocking reads only to return `false`. Moreover, on classic ESP32, I believe `adc_cali_line_fitting_config_t` has `.default_vref` (typically 1100 mV) as the fallback for unburned eFuses; leaving it `0` causes scheme creation to fail.
- Evidence: `01_adc_practices.md` lines 49, 132–145; I believe ESP-IDF v5.5.1 `adc_cali_scheme.h` and `esp32/adc_cali_line_fitting.c`.
- Fix: Check `if (!s_cali)` before the 32-read loop (or provide an uncalibrated fallback), and set `.default_vref = 1100` on classic ESP32.

### [MEDIUM-10] Classic ESP32 ADC2 Wi-Fi lockout is misattributed to "under IDF 4.4"
- Location: `01_adc_practices.md`, Practice 1; `"on the classic ESP32 under IDF 4.4 it failed"`
- Why wrong / unsupported / risky: Qualifying classic ESP32's total ADC2 lockout with `"under IDF 4.4"` implies IDF 5.5.1 fixed it. I believe `SOC_ADC_ARBITER_SUPPORTED` exists only on S2 and S3; classic ESP32 lacks a hardware arbiter, so under IDF 5.5.1 ADC2 reads still fail continuously while Wi-Fi is active.
- Evidence: `01_adc_practices.md` lines 20, 94; `02_adc_validation.md` lines 15, 31; I believe ESP-IDF v5.5.1 `esp32/include/soc/soc_caps.h` and `adc_oneshot.c`.
- Fix: Remove `"under IDF 4.4"` and note that classic ESP32 still blocks ADC2 whenever Wi-Fi is active in IDF 5.5.1.

### [MEDIUM-11] Validation note over-rejects radio-free scheduled ADC2 use; checklist bans ESP32-P4 ADC2
- Location: `02_adc_validation.md` line 32 & `01_adc_practices.md` line 158; `"Every analog input on ADC1 for this chip"`
- Why wrong / unsupported / risky: `02_adc_validation.md` line 32 rejects `"scheduled or continuous sampling in radio-free products"` because S3 withdrew ADC2 DMA. Yet scheduled (periodic oneshot) ADC2 sampling works reliably on radio-free S2/S3. Furthermore, checklist line 158 forbids ADC2 across all chips, contradicting line 102 where ESP32-P4 has 6 ADC2 pins (`GPIO49–54`) and no radio.
- Evidence: `01_adc_practices.md` lines 18, 102, 158; `02_adc_validation.md` line 32; I believe ESP-IDF v5.5.1 S3 and P4 `soc_caps.h`.
- Fix: Allow scheduled oneshot ADC2 use on radio-free S2/S3, and exempt radio-free ESP32-P4 in checklist line 158.

### [MEDIUM-12] Practice 7 omits `ulp_adc_init()`, ULP-FSM vs ULP-RISC-V configuration, and raw-count calibration
- Location: `01_adc_practices.md`, Practice 7; `"Configure the unit and channel from the main CPU with ulp_mode set"`
- Why wrong / unsupported / risky: On S3, `ulp_mode` must specify `ADC_ULP_MODE_FSM` or `ADC_ULP_MODE_RISCV`, and line 84's `ADC Rdst, Sar_sel, Mux` instruction is ULP-FSM-only. I believe ESP-IDF v5.5.1 provides `ulp_adc_init()` (`ulp_adc.h`) to register sleep callbacks that keep SARADC powered during deep sleep. Finally, ULP reads raw counts, so thresholds require pre-sleep conversion.
- Evidence: `01_adc_practices.md` lines 82–86; I believe ESP-IDF v5.5.1 `components/ulp/ulp_adc/include/ulp_adc.h` and `hal/adc_types.h`.
- Fix: Recommend `ulp_adc_init()`, specify that `ADC Rdst, Sar_sel, Mux` is ULP-FSM-only, and note that ULP wake thresholds operate on raw counts.

### [MEDIUM-13] Continuous-mode checklist rule (`611 Hz to 83 333 Hz`) fails on classic ESP32
- Location: `01_adc_practices.md`, Practice 6 & Checklist; `"Continuous mode only where needed, inside 611 Hz to 83 333 Hz, on ADC1."`
- Why wrong / unsupported / risky: Checklist line 164 applies `611 Hz to 83 333 Hz, on ADC1` universally, contradicting line 105 where classic ESP32 requires `20 kHz to 2 MHz` (rates below 20 kHz fail with `ESP_ERR_INVALID_ARG`). Also, I believe ESP32-S2 and ESP32-P4 support continuous DMA on ADC2, and ESP32/S2 support 2-byte Type 1 frames.
- Evidence: `01_adc_practices.md` lines 76, 105, 108, 164; I believe ESP-IDF v5.5.1 `<chip>/include/soc/soc_caps.h`.
- Fix: Specify `20 kHz–2 MHz` for classic ESP32 in line 164, and note 2-byte frames and S2/P4 ADC2 support.

### [MEDIUM-14] Tight 32-read burst samples inside one RC window and ignores MUX charge injection
- Location: `01_adc_practices.md`, Practice 4 & line 142; `"for (int i = 0; i < 32; i++)"`
- Why wrong / unsupported / risky: With Practice 4's 100 nF capacitor and a 100 kΩ divider (`τ = 5–10 ms`), line 142's unpaced 32-read loop finishes in ~1 ms—sampling one frozen capacitor voltage rather than averaging out mains hum or Wi-Fi TX rail droop, while consecutive channel switches inject residual S/H charge into the next pin.
- Evidence: `01_adc_practices.md` lines 55–57, 141–143.
- Fix: Space multi-sample bursts across the noise period or `RC` settling window, and discard one dummy read after switching channels on high-impedance sources.

### [MEDIUM-15] Line 171 overstates near-zero measurement capability at high attenuation
- Location: `01_adc_practices.md` line 171 & `02_adc_validation.md` line 33; `"Carrying the classic ESP32's 'nothing below 100 mV' rule"`
- Why wrong / unsupported / risky: While newer datasheets specify ranges from `0 mV`, total error at `ATTEN3` is `±15` to `±50 mV` (`±50 mV` on S3). Because single-supply SAR raw output clamps at `0`, any chip with negative offset error cannot resolve signals between `0 mV` and that offset magnitude (~5–50 mV).
- Evidence: `01_adc_practices.md` lines 32–35, 95–102, 171; `02_adc_validation.md` line 33; I believe ESP-IDF v5.5.1 `adc_cali_curve_fitting.c`.
- Fix: Clarify that single-supply clamping at `raw = 0` can still create a bottom deadband up to the setting's offset error.

### [LOW-16] ESP32-S2 returns 13-bit raw counts in `adc_oneshot`, contradicting "12-bit results in the driver"
- Location: `01_adc_practices.md`, Notes on the table (line 106) & line 127; `"12-bit results in the driver (13 in the S2's RTC controller)"`
- Why wrong / unsupported / risky: Line 106 implies the driver returns 12-bit counts (`0..4095`) everywhere and treats S2's 13 bits as a low-level detail. Because `adc_oneshot` runs on the RTC controller, I believe `ADC_BITWIDTH_DEFAULT` on ESP32-S2 (line 127) selects 13-bit width (`SOC_ADC_RTC_MAX_BITWIDTH = 13`), so `adc_oneshot_read()` returns `0..8191`.
- Evidence: `01_adc_practices.md` lines 47, 106, 127, 133; I believe ESP-IDF v5.5.1 `esp32s2/include/soc/soc_caps.h`.
- Fix: Clarify that on ESP32-S2, `adc_oneshot` with `ADC_BITWIDTH_DEFAULT` returns 13-bit raw counts (`0..8191`), while continuous mode uses 12 bits.

### [LOW-17] Hardware and source claims cite `(inventory note)` instead of defined `(h)`/`(e)`/`(s)`/`(i)` tags
- Location: `01_adc_practices.md`, How to read this note (lines 7–13) vs lines 20, 64, 105; `"returns 0 (inventory note)"`
- Why wrong / unsupported / risky: Lines 7–12 define four evidence tags (`(h)`, `(e)`, `(s)`, `(i)`), but lines 20, 64, and 105 tag factual claims only as `(inventory note)`—an external note whose own sources are invisible here—even when the primary source was already read and listed in Sources (e.g., `esp32-hal-adc.c` on line 183 and S3 datasheet v2.2 on line 180).
- Evidence: `01_adc_practices.md` lines 7–13, 20, 64, 105, 180–183.
- Fix: Tag each claim with its primary evidence tag (`(s)`, `(h)`, or `(e)`) alongside any cross-reference to the inventory note.

### [LOW-18] Practice 6 narrows ADC RNG degradation to "generating keys" during continuous mode
- Location: `01_adc_practices.md`, Practice 6; `"in a firmware that is generating keys at the same moment"`
- Why wrong / unsupported / risky: Line 76 notes that both continuous and oneshot reads degrade the RNG, yet line 78 restricts the warning to continuous mode while `"generating keys"`. I believe when Wi-Fi/BLE are off, SAR ADC noise is a primary entropy source for `esp_random()`, affecting all cryptographic nonces, TLS handshakes, and keys.
- Evidence: `01_adc_practices.md` lines 76–78; I believe ESP-IDF v5.5.1 Programming Guide (`adc_continuous.html`, `adc_oneshot.html`, `system/random.html`).
- Fix: Broaden line 78 to any cryptographic use of `esp_random()` when the radio is off during continuous or heavy oneshot ADC sampling.

---

## Important omissions

- Classic ESP32 `GPIO34–39` (`ADC1`) are input-only with no internal pull-up/pull-down resistors, and `GPIO37/38` are not broken out on standard WROOM/WROVER modules.
- ESP32-C6, H2, C5, and P4 include a dedicated hardware Analog Comparator (`ANA_CMPR`) peripheral for interrupt/wakeup threshold detection without ADC polling.
- Datasheet calibration errors hold only at `25 °C`; curve/line fitting does not compensate for temperature drift across `-40 °C` to `+85/+105 °C`.
- Deep-sleep ADC sampling on RISC-V LP-core chips (ESP32-C6, C5, P4) and S2/S3 ULP-RISC-V is omitted; Practice 7 only covers S3 ULP-FSM assembly.
- Continuous-mode threshold monitors (`adc_new_continuous_monitor`) compare against raw uncalibrated counts rather than calibrated millivolts.
- Continuous-mode DMA frame parsing (`adc_continuous_parse_data()` or `ADC_DIGI_OUTPUT_FORMAT_TYPE1` vs `TYPE2` macros) is omitted despite incompatible frame layouts across chips.
- Internal GPIO pull-up/pull-down resistors (~45 kΩ) left enabled by earlier GPIO/sleep configuration will load high-impedance external dividers unless explicitly disabled.
- Teardown calls (`adc_oneshot_del_unit()`, `adc_cali_delete_scheme_*()`) required before switching a unit between oneshot, continuous, or ULP modes are omitted.

## Checked and found correct

- ADC1/ADC2 GPIO mappings for ESP32 (`32–39` / `0,2,4,12–15,25–27`), S2 (`1–10` / `11–20`), S3 (`1–10` / `11–20`), C3 (`0–4` / `5`), C6 (`0–6`), H2 (`1–5`), C5 (`1–6`), and P4 (`16–23` / `49–54`) match `adc_channel.h`.
- S3 v2.2 datasheet Tables 5-5 and 5-6: ranges `0–850 / 1100 / 1600 / 2900 mV`, errors `±5 / ±6 / ±10 / ±50 mV`, DNL `±4 LSB`, INL `±8 LSB`, `100 kSPS` at `25 °C` with `100 nF` and Wi-Fi off.
- Calibration scheme per target in `adc_cali_schemes.h`: line fitting on ESP32, S2, and C2; curve fitting on S3, C3, C6, H2, C5, C61, and P4.
- S3 eFuse calibration fields (`ADC1/2_INIT_CODE_ATTEN0..3`, `ADC1/2_CAL_VOL_ATTEN0..3`, `OCODE`) reside in BLK2 with one field in BLK1 (`esp_efuse_table.csv`).
- Arbiter default priorities in `ADC_ARBITER_CONFIG_DEFAULT()` (`adc_types_private.h`): Wi-Fi `pwdet` highest (2), RTC controller middle (1), digital controller lowest (0), on ADC2 only.
- ESP-IDF v5.5.1 withdrawal of C3 ADC2 oneshot and C3/S3 ADC2 DMA behind `CONFIG_ADC_ONESHOT_FORCE_USE_ADC2_ON_C3` and `CONFIG_ADC_CONTINUOUS_FORCE_USE_ADC2_ON_C3_S3`.
- ULP-FSM instruction syntax `ADC Rdst, Sar_sel, Mux` with `pad = Mux - 1` (`Mux = 1` selects channel 0) and `8 KB` RTC slow memory on S3.
- S3 Table 2-2 power-up glitch categories (~60 µs low on GPIO1–17, low+high on GPIO18–19, pull-down+high on GPIO20) and GPIO19/20 default USB D-/D+ pull-up state.
- `ADC_ATTEN_DB_12` with `ADC_ATTEN_DB_11` kept as a deprecated alias in ESP-IDF 5.5, and `arduino-esp32` 3.3.12 defaulting pins to `ADC_11db`.
- No private information (usernames, e-mail addresses, local user paths, or private repository names) leaks in either document.

## Not assessed

- Exact datasheet calibration error and DNL/INL cells for S2 v1.9, C3 v2.5, C6 v1.6, H2 v1.3, C5 v1.5, C61 v1.1, and P4 v0.7 where PDFs are not inlined.
- Whether ESP32-C61 v1.1 and `esp32c61/include/soc/adc_channel.h` expose only `GPIO1, 3, 4, 5` on ADC1 (`GPIO2` omitted).
- Classic ESP32 and ESP32-C2 datasheet electrical tables, which the notes explicitly state were not read.
- Contents of external repository files `ESP32 board inventory.md` and `ESP32 battery and power practices.md`.
