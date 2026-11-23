# ESP32 ADC practices

What the on-chip ADC of each ESP32 family member can be trusted for, and how to read it so the number means something. The ESP32-S3 is the worked case; a table carries the same facts for the classic ESP32, S2, C3, C6, H2, C5, C61 and P4, because the pin lists, the usable range and the status of ADC2 differ on every one of them. The [board inventory](ESP32%20board%20inventory.md) note has the short form of the ADC1-versus-ADC2 rule; the [battery and power guide](../../power/reports/ESP32%20battery%20and%20power%20practices.md) Practice 2 has a worked calibration against a meter.

## How to read this note

| Tag | Meaning |
|---|---|
| (h) | Espressif datasheet, version named in Sources, read 2026-11-22 |
| (e) | ESP-IDF v5.5.1 Programming Guide page for the named chip |
| (s) | Pinned source read: ESP-IDF v5.5.1 (`soc_caps.h`, `adc_channel.h`, `adc_cali_schemes.h`, `esp_adc`, `hal`, eFuse tables) or arduino-esp32 3.3.12 |
| (i) | Inference or recommendation from this note; general analog practice not taken from an Espressif document is tagged this way |

Nothing here was measured for this note. The one set of measurements in the repository is the power guide's (one S3 board, one attenuation). Attenuation names: ESP-IDF 5 calls the highest setting `ADC_ATTEN_DB_12` and keeps `ADC_ATTEN_DB_11` as a deprecated alias that behaves the same (e); the datasheets call the four settings ATTEN0 to ATTEN3.

## Practice 1: put every analog input on ADC1

**What.** On chips with two converters, treat ADC2 as unavailable to a firmware that uses the radio, and on the C3 as unavailable altogether.

**Why.** On the S3, ADC1 is GPIO1 to GPIO10 and ADC2 is GPIO11 to GPIO20 (s). "ADC2 is also used by Wi-Fi", and the oneshot driver arbitrates rather than waits: `adc_oneshot_read()` "may fail when the ADC is in use by other drivers/peripherals, and return `ESP_ERR_TIMEOUT`. Under this condition, the ADC raw result is invalid" (e). The arbiter exists only for ADC2, and its default gives the Wi-Fi power detector the highest priority, the RTC controller the next and the digital controller the lowest (s, `ADC_ARBITER_CONFIG_DEFAULT`). So an ADC2 read on the S3 fails some of the time with the radio up, returns promptly when it does, and must be checked; the classic ESP32 has no arbiter (s, no `SOC_ADC_ARBITER_SUPPORTED`): the Wi-Fi driver holds the ADC2 lock while it is started, so every read there returns the timeout, on IDF 5 as on IDF 4.4 (s, `adc_share_hw_ctrl.c`; e). Continuous (DMA) mode is stricter still: on the S3 and C3 "ADC2 DMA functionality is no longer supported to retrieve ADC conversion results due to hardware limitations, as unstable results have been observed", and on the C3 "ADC2 oneshot mode is no longer supported" either; both sit behind compatibility Kconfig options and both cite the chip errata (e). Arduino hides the failure: 3.3.12 `analogRead()` discards the driver's return code and returns 0 (s).

**How.** Route sensors, dividers and controls to ADC1 at schematic time. If an ADC2 pin is all that is left on an S3, check every return code, discard failed reads rather than averaging them in, and expect gaps; do not use it for anything a control loop or a low-battery guard depends on. The C6, H2, C5 and C61 have a single converter and no such conflict (s). Where there is no radio, the rule relaxes: oneshot reads on ADC2 are ordinary on the P4, which has none, and on an S2 or S3 product that never starts Wi-Fi or Bluetooth (i).

## Practice 2: choose the attenuation for the voltage, and stay inside the datasheet's range

**What.** Pick the lowest attenuation whose effective range covers the signal. The range and the error both depend on the chip.

**Why.** The S3 datasheet gives, after calibration, these effective measurement ranges and total errors (h):

| Setting | IDF name | Effective range | Total error |
|---|---|---|---|
| ATTEN0 | `ADC_ATTEN_DB_0` | 0 to 850 mV | ±5 mV |
| ATTEN1 | `ADC_ATTEN_DB_2_5` | 0 to 1100 mV | ±6 mV |
| ATTEN2 | `ADC_ATTEN_DB_6` | 0 to 1600 mV | ±10 mV |
| ATTEN3 | `ADC_ATTEN_DB_12` | 0 to 2900 mV | ±50 mV |

The top setting is ten times less accurate than the bottom one, and it stops at 2.9 V: a signal that swings to the 3.3 V rail is outside the specified range for its last 400 mV. The same table says the figures were "taken with an external 100 nF capacitor connected to the ADC, using DC signals as input, and at an ambient temperature of 25 °C with disabled Wi-Fi", with DNL within ±4 LSB, INL within ±8 LSB and a sampling rate up to 100 kSPS (h). Every one of those conditions is a caveat on a real board.

There is no single default attenuation, and the two frameworks fail in opposite directions. The IDF oneshot driver takes `atten` from the caller's `adc_oneshot_chan_cfg_t`; leave the field out of a designated initialiser and it is zero, which is `ADC_ATTEN_DB_0`, accepted without complaint, so a signal above about a volt reads full scale (s). arduino-esp32 3.3.12 starts every pin at `ADC_11db` (s). There the trap is the reverse: code that reads a small signal at Arduino's default gets the ±50 mV setting when ±5 mV was available.

**How.** Scale the signal with a divider so its maximum sits inside the range of the setting you want, with margin: a 4.2 V cell through 1:1 is 2.1 V, inside ATTEN3 on the S3; a 0 to 1 V sensor belongs on ATTEN1, not ATTEN3. In Arduino 3.3.12 use the global `analogSetAttenuation(ADC_2_5db)` (or `ADC_0db`, `ADC_6db`) before the first read. The per-pin `analogSetPinAttenuation()` only reconfigures a pin that has already been read once, logging "Pin is not configured as analog channel" otherwise, and `analogReadMilliVolts()` builds its calibration from the global setting, so a pin set differently from the global value is converted at one attenuation and calibrated at another (s). Pins that need different attenuations belong on the IDF API, one calibration handle per attenuation. And the range is an accuracy statement, not a protection rating: negative transients, fault voltages and a sensor or cell that stays powered while the chip is off need their own check against the absolute maximum ratings and, usually, a series resistor (i). Do not design for the top of the scale on the S3, S2 or C3; the table in the last section shows which chips reach 3.3 V.

## Practice 3: read millivolts through the calibration scheme, never by scaling the raw count

**What.** Use the IDF calibration driver, or Arduino's `analogReadMilliVolts()`, which calls it. Add a board-level correction only for what the chip cannot know.

**Why.** The raw count depends on a reference and an attenuator that vary by chip; `raw * 3300 / 4095` is wrong by more than the datasheet's whole error budget (i). The S3, C3, C6, H2, C5, C61 and P4 implement the curve-fitting scheme, and the classic ESP32, S2 and C2 implement line fitting (s, `adc_cali_schemes.h`). On the S3 the scheme "only differs by attenuation, there is no difference among different channels", it reads eFuse bits that "Espressif guarantees ... are burned during module manufacturing", and `adc_cali_create_scheme_curve_fitting()` returns `ESP_ERR_NOT_SUPPORTED` when those bits "are not correct on your board" (e). The S3's calibration fields are the per-attenuation `ADC1_INIT_CODE_ATTENn`, `ADC1_CAL_VOL_ATTENn` and their ADC2 twins plus `OCODE`, in eFuse block 2 with one field in block 1 (s, `esp_efuse_table.csv`). The datasheet adds: "For higher accuracy, you may implement your own calibration methods" (h).

**How.** Create the scheme once per unit and attenuation, check the return value, and fall back loudly, not silently, if it fails (a bare chip or a clone module may lack the eFuse data). The calibration corrects the chip; a divider's resistor tolerance and loading are yours, and one gain factor measured against a meter absorbs them (power guide, Practice 2). Decide on a two-point board calibration from the whole error budget (chip error at your attenuation, divider tolerance, loading, offsets) against what the application needs; it corrects gain and offset and nothing else, so it does not remove nonlinearity, noise or temperature drift (i).

## Practice 4: give the pin what the datasheet's numbers assumed

**What.** A capacitor at the pin, a source the sampling stage can load, and averaging.

**Why.** The datasheet's figures were taken "with an external 100 nF capacitor connected to the ADC", and its own footnote on DNL says "you can sample multiple times and apply a filter, or calculate the average value" (h). Those are the two measures Espressif itself attaches to the numbers. Beyond them, general SAR-converter practice applies (i): a high-impedance source cannot recharge the sampling capacitor in the acquisition window, so a 100 k / 100 k divider needs that capacitor across its lower leg, which then holds the charge the converter takes; the Espressif documents read for this note give no source-impedance limit, so a figure such as "10 kΩ maximum" is a rule of thumb, not a specification. The datasheet figures are also "with disabled Wi-Fi": a transmit burst draws up to 340 mA on the S3 (h, 802.11b at 21 dBm), which moves the supply and ground the measurement is referenced to (i).

**How.** 100 nF from each analog pin to ground, close to the module, strapping pins excepted (Practice 5). Average 16 to 64 reads, spread over the period of the noise you want gone: a back-to-back burst finishes in about a millisecond and, behind that capacitor, samples one held voltage 32 times (i). After reset the power-up glitch has discharged the capacitor, so wait several time constants before the first read (i). The datasheet accuracy is a 25 °C figure; nothing read here gives its drift over temperature; for slow quantities follow with a first-order filter. Where a reading must be clean, take it away from a transmission you control, or reject outliers before averaging (i). The capacitor makes the pin slow: a 100 k / 100 k divider is a 50 kΩ source, 100 nF gives a 5 ms time constant, and a full-scale step needs about 45 ms to settle to half a count, so allow that after power-up and do not put a fast or multiplexed signal through it. It does not correct leakage error in a megohm divider, and an op-amp driving it directly needs a series resistor to stay stable (i).

## Practice 5: check what else the pin does before it is an analog input

**What.** ADC pins are shared with straps, the 32 kHz crystal, USB, the flash-capable SPI group and touch.

**Why (h, S3 datasheet).**
- GPIO3 (ADC1 channel 2) is a strapping pin for the JTAG source; it only acts as one when `EFUSE_STRAP_JTAG_SEL` is burned (h; inventory note, Practice 3).
- GPIO15 and GPIO16 (ADC2 channels 4 and 5) are `XTAL_32K_P` and `XTAL_32K_N`.
- GPIO19 and GPIO20 (ADC2 channels 8 and 9) are USB D- and D+. "By default, the USB function is enabled for USB pins", with the pull-up under the USB controller's control; using them as analog inputs gives up the built-in USB Serial/JTAG port.
- Every ADC-capable pin glitches at power-up, each glitch a typical (not maximum) 60 µs: GPIO1 to GPIO14, `XTAL_32K_P`, `XTAL_32K_N` and GPIO17 are driven low; GPIO18 low and high; GPIO19 low and high; GPIO20 sees a pull-down and a high level. GPIO19 and GPIO20 "both have two high-level glitches during chip power-up, each lasting for about 60 µs. The total duration for the glitches and the delay are 3.2 ms and 2 ms respectively".
- GPIO1 to GPIO14 are also the touch pads, and GPIO9 to GPIO14 carry the `FSPI` signals.

On the other chips the ADC1 pins include live straps, which the S3's do not: the C3's GPIO2 is a boot-mode strap and the C6's GPIO4 and GPIO5 set the SDIO clock edges (h; inventory note, Practice 3). A 100 nF capacitor or a divider to ground on such a pin changes what the chip samples at reset (i); check the strapping table of the chip in hand before using Practice 4 on it. An internal pull-up or pull-down left enabled by earlier GPIO or sleep configuration loads a high-impedance divider, so disable both on analog pins (i).

**How.** Mark these on the inventory sheet before assigning analog inputs. These are driven output levels, so think in both directions: whatever the pin drives must tolerate the pulse (a sense divider does, a MOSFET gate or an enable line may not), and a low-impedance source connected to the pin is briefly fought by it, which a series resistor limits. The figures are typical values for power-up; where a glitch matters, isolate in hardware and do not design to 60 µs (i).

## Practice 6: continuous mode has its own limits

**What.** The DMA-driven digital controller is for streams; know its frequency window and which unit it can use.

**Why.** On the S3 the digital controller supports ADC1 only (s, `SOC_ADC_DIG_SUPPORTED_UNIT`), results are 12-bit in 4-byte frames, and the driver accepts sampling frequencies from 611 Hz to 83 333 Hz (s), below the datasheet's 100 kSPS. A pattern table lists the channels and their attenuations to cycle through: on the S3 the driver's `SOC_ADC_PATT_LEN_MAX` is 24, "two pattern table, each contains 12 items", which matches four 24-bit register fields of one-byte items per unit; since DMA is ADC1 only, a pattern holds at most 12 entries (s). Two IIR filters and two threshold monitors exist in hardware (s). A unit works in one mode at a time, and "Random Number Generator (RNG) uses ADC as an input source. When ADC continuous mode driver works, the random number generated from RNG will be less random" (e); the oneshot page says the same of `adc_oneshot_read()`. With power management on, the driver takes an APB-frequency lock between `adc_continuous_start()` and `adc_continuous_stop()`, so the two must pair (e).

**How.** Use oneshot for telemetry; reach for continuous mode only above a few hundred samples per second. The threshold monitors compare raw counts, not calibrated millivolts (i). Avoid heavy ADC use while the firmware draws random numbers for keys, nonces or a TLS handshake with the radio off, when the ADC is the entropy source the note above refers to (i).

## Practice 7: ADC while the main CPU sleeps

**What.** On the S3 the ULP coprocessors can take readings in deep sleep.

**Why.** The ULP-FSM instruction is `ADC Rdst, Sar_sel, Mux`: `Sar_sel` 0 selects SARADC1 and 1 selects SARADC2, and `Mux` selects pad `Mux - 1`, so `ADC R1, 0, 1` reads ADC1 channel 0 (e, ULP instruction set). The oneshot driver's unit configuration has a `ulp_mode` field for handing the unit to the coprocessor (e). RTC slow memory, where a ULP program and its results live, is 8 KB on the S3 (h).

**How.** `ulp_mode` is `ADC_ULP_MODE_FSM` or `ADC_ULP_MODE_RISCV` (s); the `ADC` instruction above is the FSM form, and the IDF's `ulp_adc_init()` helper (`ulp_adc.h`) does the main-CPU setup for either coprocessor (s). The ULP sees raw counts, so convert a millivolt threshold to a count before sleeping. The C5, C61, H2 and P4 also have an analog comparator peripheral (s, `SOC_ANA_CMPR_SUPPORTED`; not the C6 at v5.5.1), which can replace polling for a simple threshold. This note did not exercise it; treat the off-by-one in `Mux` as the first thing to check.

## The other chips

From the datasheets (h) and `soc_caps.h`, `adc_channel.h` and `adc_cali_schemes.h` at ESP-IDF v5.5.1 (s). Ranges and errors are the datasheets' "ADC Calibration Results" for the lowest and highest attenuation.

| Chip | ADC1 pins | ADC2 | Calibration | ATTEN0 range, error | ATTEN3 range, error | DNL / INL (LSB) | Max rate |
|---|---|---|---|---|---|---|---|
| ESP32 | GPIO32–39 | GPIO0, 2, 4, 12–15, 25–27; shared with Wi-Fi | line fitting | see note | see note | not read | not read |
| ESP32-S2 | GPIO1–10 | GPIO11–20; arbiter | line fitting | 0–700 mV, ±10 mV | 0–2300 mV, ±17 mV | ±7 / ±12 | 100 kSPS |
| ESP32-S3 | GPIO1–10 | GPIO11–20; arbiter; no DMA | curve fitting | 0–850 mV, ±5 mV | 0–2900 mV, ±50 mV | ±4 / ±8 | 100 kSPS |
| ESP32-C3 | GPIO0–4 | GPIO5; oneshot and DMA both withdrawn | curve fitting | 0–750 mV, ±10 mV | 0–2500 mV, ±35 mV | ±7 / ±12 | 100 kSPS |
| ESP32-C6 | GPIO0–6 | none | curve fitting | 0–1000 mV, ±12 mV | 0–3300 mV, ±40 mV | −8…+12 / ±10 | 100 kSPS |
| ESP32-H2 | GPIO1–5 | none | curve fitting | 0–1000 mV, ±7 mV | 0–3300 mV, ±23 mV | −8…+12 / ±10 | 100 kSPS |
| ESP32-C5 | GPIO1–6 | none | curve fitting | 0–1000 mV, ±10 mV | 0–3300 mV, ±15 mV | ±5 / ±5 | 2000 kSPS |
| ESP32-C61 | GPIO1, 3, 4, 5 | none | curve fitting | 0–1000 mV, ±10 mV | 0–3300 mV, ±15 mV | ±5 / ±5 | 2000 kSPS |
| ESP32-P4 | GPIO16–23 | GPIO49–54; no radio on the chip | curve fitting | 0–1000 mV, ±12 mV | 0–3300 mV, ±15 mV | −1…+3 / −5…+3 | 100 kSPS |

Notes on the table:
- **ESP32.** Its datasheet was not re-read for this note. The IDF 4.4 ADC page gives measurable ranges of 100 to 950 mV at 0 dB and 150 to 2450 mV at 11 dB (e, IDF v4.4.6 ESP32 ADC page), so on the classic chip, unlike all the others, the bottom 100 to 150 mV is outside the specified range. Its continuous mode runs through I2S0 on ADC1 only and accepts 20 kHz to 2 MHz (s, e).
- **What carries over from the S3.** Every chip in the table has four attenuation settings, 12-bit results (the S2's oneshot reads are 13-bit, 0 to 8191, with `ADC_BITWIDTH_DEFAULT`; its continuous mode is 12-bit), the same oneshot and calibration API, the "100 nF, DC input, 25 °C" style of datasheet conditions, and the averaging footnote on DNL (s, h). Practices 2, 3 and 4 apply unchanged.
- **What does not.** The newer RISC-V parts and the P4 specify the full 0 to 3300 mV at ATTEN3, so the S3's "stop at 2.9 V" rule is an S3, S2 and C3 rule. Error at the top setting ranges from ±15 mV (C5, C61, P4) to ±50 mV (S3): the S3 is the least accurate of the family there, and the most accurate at ATTEN0.
- **Driver rate versus datasheet rate.** The continuous driver's window is 611 Hz to 83 333 Hz on every chip but the classic ESP32 (s), including the C5 and C61 whose datasheets say 2000 kSPS.
- **ESP32-C2.** One unit, five channels on GPIO0 to GPIO4, line fitting (s); its datasheet was not read.
- **ESP32-S2 figures depend on production date.** The datasheet applies them to chips with date code 212023 or later on the shielding case, or assembled from D/C 2321 on the label, and says to ask Espressif for the range and accuracy of earlier batches (h).
- **P4 datasheet is v0.7**, a preliminary edition; re-check its figures when it reaches 1.0.

## Reference implementation (trimmed)

ESP-IDF 5.5, one channel on ADC1, shown for the S3 with a 0 to 1 V signal (ATTEN1 reaches 1100 mV there; on the S2 it ends at 950 mV and on the C3 at 1050 mV, so pick the attenuation from that chip's table). A second channel reuses the unit handle and, if its attenuation differs, needs its own calibration handle:

```c
#include "esp_adc/adc_oneshot.h"
#include "esp_adc/adc_cali.h"
#include "esp_adc/adc_cali_scheme.h"
#include "esp_log.h"

static adc_oneshot_unit_handle_t s_adc;
static adc_cali_handle_t s_cali;                          // NULL when the eFuse data is missing

void adc_setup(adc_channel_t ch) {
    adc_oneshot_unit_init_cfg_t unit = { .unit_id = ADC_UNIT_1 };          // never ADC_UNIT_2 next to a radio
    ESP_ERROR_CHECK(adc_oneshot_new_unit(&unit, &s_adc));
    adc_oneshot_chan_cfg_t chan = { .atten = ADC_ATTEN_DB_2_5, .bitwidth = ADC_BITWIDTH_DEFAULT };   // no default: set it
    ESP_ERROR_CHECK(adc_oneshot_config_channel(s_adc, ch, &chan));
    esp_err_t e = ESP_ERR_NOT_SUPPORTED;
#if ADC_CALI_SCHEME_CURVE_FITTING_SUPPORTED
    adc_cali_curve_fitting_config_t cal = { .unit_id = ADC_UNIT_1, .chan = ch, .atten = ADC_ATTEN_DB_2_5, .bitwidth = ADC_BITWIDTH_DEFAULT };
    e = adc_cali_create_scheme_curve_fitting(&cal, &s_cali);
#elif ADC_CALI_SCHEME_LINE_FITTING_SUPPORTED
    adc_cali_line_fitting_config_t cal = { .unit_id = ADC_UNIT_1, .atten = ADC_ATTEN_DB_2_5, .bitwidth = ADC_BITWIDTH_DEFAULT };
    e = adc_cali_create_scheme_line_fitting(&cal, &s_cali);   // classic ESP32 without eFuse data also needs .default_vref
#endif
    if (e != ESP_OK) { s_cali = NULL; ESP_LOGW("adc", "no calibration: %s", esp_err_to_name(e)); }
}

// Mean of the calibrated readings; failed reads are left out. False when none succeeded or there is no calibration.
bool adc_read_mv(adc_channel_t ch, int *mv) {
    if (!s_cali) return false;
    int64_t sum = 0; int n = 0;
    for (int i = 0; i < 32; i++) {
        int raw, one;                                    // convert each sample: the curve is not linear,
        if (adc_oneshot_read(s_adc, ch, &raw) == ESP_OK && adc_cali_raw_to_voltage(s_cali, raw, &one) == ESP_OK) { sum += one; n++; }
    }
    if (!n) return false;
    *mv = (int)(sum / n);
    return true;
}
```

Arduino, arduino-esp32 3.3.12:

```cpp
analogSetAttenuation(ADC_2_5db);                 // global, before the first read; the default is ADC_11db.
                                                 // analogSetPinAttenuation() is ignored on a pin not yet read,
                                                 // and the millivolt calibration follows the global setting
uint32_t sum = 0; for (int i = 0; i < 32; i++) sum += analogReadMilliVolts(PIN);   // eFuse-calibrated; PIN on ADC1
uint32_t mv = sum / 32;
```

`analogReadMilliVolts()` returns 0 for a failed read, a failed calibration and a true 0 V alike, so this loop cannot discard failures; that is acceptable on ADC1 and is the reason to use the IDF API where a read can fail.

## Pre-flight checklist

- [ ] Every analog input on ADC1 for this chip when a radio is in use; none on the C3's GPIO5. (ADC2 is fine on the P4 and in radio-free S2 and S3 products, oneshot only on the S3.)
- [ ] Attenuation set explicitly, the lowest that covers the signal; signal maximum inside the datasheet's effective range for this chip.
- [ ] Millivolts from the calibration scheme (`adc_cali_*` or `analogReadMilliVolts()`); the scheme's creation checked; no `raw * 3300 / 4095`.
- [ ] 100 nF at each analog pin; divider impedance considered; 16 or more reads averaged.
- [ ] Return codes checked on any ADC2 read, and failed reads discarded.
- [ ] Pin's other roles checked: strap, 32 kHz crystal, USB, power-up glitch.
- [ ] Continuous mode only where needed, on ADC1, inside the driver's window for the chip (611 Hz to 83 333 Hz; 20 kHz to 2 MHz on the classic ESP32); that rate is shared across the pattern's channels.

## Common mistakes to avoid

- Reading a battery or a sensor on ADC2 with the radio up, and averaging the failed reads in.
- Leaving Arduino's default 11 dB attenuation on a signal that never exceeds a volt.
- Designing for 3.3 V full scale on an S3, S2 or C3. Their specified ranges end at 2.9, 2.3 and 2.5 V.
- Carrying the classic ESP32's "not specified below 100 mV" rule to the newer chips, or the newer chips' "0 to 3.3 V" to the S3.
- Computing volts from the raw count.
- Leaving `.atten` out of the IDF channel configuration: zero is 0 dB, and anything above about a volt reads full scale.
- A capacitor or divider on an ADC1 pin that is a strap on that chip (C3 GPIO2, C6 GPIO4 and GPIO5).
- Quoting the datasheet's accuracy for a pin with no capacitor, a megohm source and the radio transmitting.
- Planning a 100 kSPS stream through a driver that stops at 83 333 Hz, or forgetting that a pattern of four channels gives each a quarter of the rate.

## Sources

Read 2026-11-22.

- Espressif datasheets: ESP32-S3 Series v2.2 (Table 2-2 power-up glitches; section 5.5, Tables 5-5 and 5-6; Table 5-7 TX current; USB pin note; RTC slow memory), ESP32-S2 v1.9, ESP32-C3 v2.5, ESP32-C6 v1.6, ESP32-H2 v1.3, ESP32-C5 v1.5, ESP32-C61 v1.1, ESP32-P4 v0.7 (their ADC Characteristics and ADC Calibration Results tables): https://www.espressif.com/en/support/documents/technical-documents
- ESP-IDF v5.5.1 Programming Guide, per chip: [ADC oneshot](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-reference/peripherals/adc_oneshot.html), [ADC continuous](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-reference/peripherals/adc_continuous.html), [ADC calibration](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-reference/peripherals/adc_calibration.html), [ULP instruction set](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-reference/system/ulp_instruction_set.html); the ESP32-C3 [oneshot](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32c3/api-reference/peripherals/adc_oneshot.html) and continuous pages for the ADC2 withdrawal.
- ESP-IDF v5.5.1 source: `components/soc/<chip>/include/soc/soc_caps.h` and `adc_channel.h` for ten targets, `components/esp_adc/<chip>/include/adc_cali_schemes.h`, `components/esp_adc/adc_oneshot.c`, `components/esp_adc/include/esp_adc/adc_oneshot.h`, `components/hal/include/hal/adc_types_private.h` (arbiter default), `components/efuse/esp32s3/esp_efuse_table.csv`, `components/soc/esp32s3/register/soc/apb_saradc_reg.h`: https://github.com/espressif/esp-idf/tree/v5.5.1
- arduino-esp32 3.3.12 `cores/esp32/esp32-hal-adc.c` (default `ADC_11db`, `analogReadMilliVolts`): https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/esp32-hal-adc.c
- `board/research_notes/adc_validation.md`: the claim-by-claim check of the draft this note replaces.
