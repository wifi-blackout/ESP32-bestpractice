<!-- Brief given to both reviewers on 2026-11-22; the line-numbered copies of the guide and the validation note that followed it are omitted. -->

# Adversarial review brief: ESP32 ADC practices note

You are an adversarial technical reviewer. Find what is WRONG, UNSUPPORTED, DANGEROUS or MISSING. A reader will design a board and write firmware from this note.

Two documents follow, line-numbered: `01_adc_practices.md` (the guide to be published) and `02_adc_validation.md` (the record of how an unsourced draft was checked). Everything is inlined; do not run commands. File names are scratch copies, so relative links will not resolve; do not report that.

Pinned versions the note claims: ESP-IDF v5.5.1, arduino-esp32 3.3.12, datasheets ESP32-S3 v2.2, S2 v1.9, C3 v2.5, C6 v1.6, H2 v1.3, C5 v1.5, C61 v1.1, P4 v0.7. Tags: (h) datasheet, (e) IDF documentation, (s) pinned source read, (i) inference.

Hunt, in order of value:
A. Factual errors: pin lists per chip (ADC1/ADC2 GPIOs for ESP32, S2, S3, C3, C6, H2, C5, C61, P4), effective ranges and total errors per attenuation, DNL/INL, sampling rates, which chips have ADC2 and what state it is in, calibration scheme per chip, arbiter priorities, eFuse blocks, pattern-table sizes, driver frequency limits, ULP `ADC` instruction operands, default attenuation in IDF and Arduino, power-up glitch table, USB/strap/crystal pin roles.
B. The reference code: does the C compile against ESP-IDF 5.5 (`e` used when neither scheme macro is defined? types, field names, enum names, includes for ESP_LOGW), and does the Arduino snippet do what its comments say?
C. Advice that is unsafe or misleading on hardware (capacitor and source impedance, attenuation choice, ADC2 use, glitch tolerance).
D. Contradictions between the guide and the validation note, or within the guide.
E. Claims tagged stronger than their support, or verdicts in the validation note that are themselves wrong (a draft claim marked "did not hold" that is in fact correct, or the reverse).
F. Important omissions for an ADC guide covering these chips (one line each, at most 8).
G. Private information (paths, user names, e-mail, private repository names).

Say "I believe" where you have not seen the source line. In earlier rounds reviewers asserted source facts that the pinned source contradicted.

## Output budget (hard limit)

Under 3,500 words. At most 20 findings, ranked, each under 110 words. Then "Checked and found correct" (at most 10 one-line bullets) and "Not assessed" (at most 4). A cut-off response is worthless; stop early rather than overrun.

## Output format

### [SEVERITY-n] Short title
- Location: file + practice or heading; quote one phrase.
- Why wrong / unsupported / risky:
- Evidence: API, doc section, datasheet table, source file.
- Fix: one or two sentences.

Severities: HIGH (reader misled into failure or damage), MEDIUM (wrong but recoverable), LOW (sloppy, mis-tagged).
