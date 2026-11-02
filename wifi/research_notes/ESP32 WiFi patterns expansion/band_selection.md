# ESP32 WiFi Band Support & 2.4 GHz vs 5 GHz Band Selection (2026)

## Which ESP32 SoCs are 2.4 GHz-only vs dual-band; band, WiFi standard, Wi-Fi 6 support

### Takeaway
Every ESP32 with WiFi except the ESP32-C5 is **2.4 GHz-only**. The C5 is Espressif's first and (as of 2026) only dual-band (2.4 + 5 GHz) part. Wi-Fi 6 (802.11ax) is limited to the C6, C61, and C5; all older parts top out at 802.11b/g/n (Wi-Fi 4). The ESP32-H2 has no WiFi at all (802.15.4 + BLE only).

### Cited Findings
- **Classic ESP32**: 2.4 GHz only, 802.11b/g/n (Wi-Fi 4); BT Classic (BR/EDR) + BLE 5.0; no 802.15.4 — [espboards ESP32 comparison](https://www.espboards.dev/blog/esp32-soc-options/)
- **ESP32-S2**: 2.4 GHz only, 802.11b/g/n; no Bluetooth; no 802.15.4 — [espboards comparison](https://www.espboards.dev/blog/esp32-soc-options/)
- **ESP32-S3**: 2.4 GHz only, 802.11b/g/n; BLE 5 only; no 802.15.4 — [espboards comparison](https://www.espboards.dev/blog/esp32-soc-options/)
- **ESP32-C3**: 2.4 GHz only, 802.11b/g/n; BLE 5; no 802.15.4 — [espboards comparison](https://www.espboards.dev/blog/esp32-soc-options/)
- **ESP32-C2 (aka ESP8684)**: 2.4 GHz only, 802.11b/g/n; BLE 5; no 802.15.4 — [espboards comparison](https://www.espboards.dev/blog/esp32-soc-options/)
- **ESP32-C6**: 2.4 GHz only, **Wi-Fi 6 (802.11ax)**; BLE 5; **802.15.4 (Thread/Zigbee)** — [espboards comparison](https://www.espboards.dev/blog/esp32-soc-options/); C6 supports 2.4 GHz Wi-Fi 6 with an 802.15.4 radio for Thread and Zigbee — [WebSearch summary of Espressif C6/C61 pages](https://www.espressif.com/en/products/socs/esp32-c61)
- **ESP32-C61**: 2.4 GHz only, **Wi-Fi 6 (802.11ax)**; BLE 5; **no 802.15.4** (cost-optimized C6 variant). Supports 20 MHz bandwidth in 802.11ax mode and 20/40 MHz in 802.11b/g/n mode — [Espressif ESP32-C61 product page (via WebSearch)](https://www.espressif.com/en/products/socs/esp32-c61); no-802.15.4 per [espboards comparison](https://www.espboards.dev/blog/esp32-soc-options/)
- **ESP32-C5**: **Dual-band 2.4 + 5 GHz, Wi-Fi 6 (802.11ax)**; BLE 5; **802.15.4 (Thread/Zigbee)**. Espressif's first dual-band Wi-Fi 6 MCU — [Espressif ESP32-C5 product page](https://www.espressif.com/en/products/socs/esp32-c5); [Espressif announcement](https://www.espressif.com/en/news/ESP32-C5); backward compatible with 802.11a/b/g/n/ac per [arduino-esp32 PR #11045 discussion (via WebSearch)](https://github.com/espressif/arduino-esp32/pull/11045)
- **ESP32-H2**: **No WiFi**. BLE 5 + 802.15.4 (Thread/Zigbee) only — [espboards comparison](https://www.espboards.dev/blog/esp32-soc-options/); confirmed no WiFi in variant search — [WebSearch of Espressif/ineltek](https://www.ineltek.com/en/espressif-esp32-c5-der-erste-esp32-mit-unterstuetzung-fuer-wi-fi-6-dual-band-und-ble/)
- (Adjacent: **ESP32-P4** has no WiFi, no Bluetooth, no 802.15.4 — it is a high-performance MCU that needs a companion radio chip — [espboards comparison](https://www.espboards.dev/blog/esp32-soc-options/))

### Inferences
- The C61 being 2.4 GHz-only + Wi-Fi 6 but dropping 802.15.4 positions it as the cheapest Wi-Fi 6 ESP32; the C6 is the Wi-Fi 6 + Thread/Zigbee part; the C5 is the only one to reach for when 5 GHz is genuinely required.
- "Wi-Fi 6 on 2.4 GHz" (C6/C61) is real 802.11ax (OFDMA, TWT power savings, BSS coloring) but does **not** add 5 GHz — a common point of confusion since Wi-Fi 6 is often marketed as a 5 GHz feature.

### Gaps
- Exact max TX power / receive sensitivity per band per variant not collected (datasheet-level detail); flag as verifiable in individual Espressif datasheets if the guide needs it.

## Band selection on the dual-band ESP32-C5 (ESP-IDF and arduino-esp32)

### Takeaway
On the C5 you pick a band with `esp_wifi_set_band_mode(wifi_band_mode_t)` in ESP-IDF, exposed in **arduino-esp32 core 3.3.0+** as `WiFi.setBandMode()` / `getBandMode()` / `getBand()`. The chip **cannot** operate on both bands at once; `WIFI_BAND_MODE_AUTO` only auto-selects, it is not simultaneous dual-band. C5 dual-band shipped in **ESP-IDF v5.5** (production support in v5.5.2), not v5.4.

### Cited Findings
- **ESP-IDF band-mode API**: `esp_wifi_set_band_mode()` takes `wifi_band_mode_t` with values `WIFI_BAND_MODE_2G_ONLY`, `WIFI_BAND_MODE_5G_ONLY`, `WIFI_BAND_MODE_AUTO`. AUTO "automatically selects either the 2.4 GHz or 5 GHz band based on the connected AP or SoftAP configuration." — [ESP-IDF C5 WiFi driver overview](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c5/api-guides/wifi-driver/overview.html)
- **AUTO is not simultaneous**: docs explicitly state "WIFI_BAND_MODE_AUTO does not mean simultaneous dual-band support; it only allows automatic band selection." The C5 cannot operate on both bands simultaneously. — [ESP-IDF C5 WiFi driver overview](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c5/api-guides/wifi-driver/overview.html)
- **Per-band protocol/bandwidth APIs** (new, recommended for C5): `esp_wifi_set_protocols()` (struct `wifi_protocols_t`) sets supported protocols (b/g/n/a/ac/ax) per band, and `esp_wifi_set_bandwidths()` (struct `wifi_bandwidths_t`) sets 20/40 MHz per band. The legacy `esp_wifi_set_protocol()` / `esp_wifi_set_bandwidth()` work for single-band only. — [ESP-IDF C5 WiFi driver overview](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c5/api-guides/wifi-driver/overview.html)
- **SoftAP / STA coexistence**: in STA+AP mode the channel of the external AP the station connects to takes priority over the ESP AP channel; SoftAP channel auto-adjusts to match. — [ESP-IDF C5 WiFi driver overview](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c5/api-guides/wifi-driver/overview.html)
- **DFS / 5 GHz channel limits**: C5 supports passive radar detection on DFS channels; **in SoftAP mode the C5 is not allowed to operate on DFS channels**; STA mode can connect to DFS-channel APs if detected during scanning. — [ESP-IDF C5 WiFi driver overview](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c5/api-guides/wifi-driver/overview.html)
- **arduino-esp32 support**: PR [#11045 "feat(wifi): Add support for 2.4GHz and 5GHz band switching"](https://github.com/espressif/arduino-esp32/pull/11045) added `setBandMode()`, `getBandMode()`, `getBand()` to `WiFiGenericClass` (WiFiGeneric.cpp/.h); default band mode is set to AUTO on 5 GHz-capable chips; merged **March 10, 2025** into `release/v3.3.x`. — [arduino-esp32 PR #11045 (via WebFetch)](https://github.com/espressif/arduino-esp32/pull/11045)
- **Arduino usage example**: `WiFi.STA.begin(); WiFi.setBandMode(WIFI_BAND_MODE_5G_ONLY);` forces 5 GHz; `setBandMode()` requires **arduino-esp32 core 3.3.0 or greater**. — [Seeed XIAO ESP32-C5 WiFi usage wiki (via WebSearch)](https://wiki.seeedstudio.com/xiao_esp32c5_wifi_usage/)
- **Arduino WiFiScan example** was updated to perform separate scans for the 2.4 GHz and 5 GHz bands when the chip supports it. — [arduino-esp32 PR #11045 (via WebFetch)](https://github.com/espressif/arduino-esp32/pull/11045)
- **Release lineage**: arduino-esp32 **3.3.0 is based on ESP-IDF v5.5.0** — [arduino-esp32 3.3.0 release](https://github.com/espressif/arduino-esp32/releases/tag/3.3.0); C5 production support was **moved from planned v5.4 to v5.5**, with initial mass-production support in **ESP-IDF v5.5.2** — [WebSearch of Espressif chip-support-status / esp-idf issue #14021](https://developer.espressif.com/pages/chip-support-status/esp32c5/)
- **C5 mass production**: ESP32-C5 entered mass production ~April/May 2025 (DevKitC-1 board at ~$15). — [CNX-Software](https://www.cnx-software.com/2025/04/30/esp32-c5-mass-production-esp32-c5-devkitc-1-board/); [Espressif blog](https://developer.espressif.com/blog/2025/05/news-esp32c5-mp/)
- **ESPHome** added band_mode config for C5 dual-band via PR [#14148](https://github.com/esphome/esphome/pull/14148); band mode stored in WiFiComponent and applied via `esp_wifi_set_band_mode()` on `WIFI_EVENT_STA_START`. — [esphome PR #14148 (via WebSearch)](https://github.com/esphome/esphome/pull/14148)

### Inferences
- Arduino-core support does **not** meaningfully lag ESP-IDF here: the `setBandMode` wrapper landed in 3.3.0 (built on IDF 5.5.0), essentially in step with IDF's C5 dual-band API. The one caveat is that full C5 *production* support solidified in IDF 5.5.2, so very early 3.3.0 builds may have rough edges on C5.
- Because AUTO picks the band from the AP/SoftAP config and the radio is single-band at any instant, an app that must guarantee 5 GHz (e.g. to escape 2.4 GHz congestion) should set `WIFI_BAND_MODE_5G_ONLY` explicitly rather than rely on AUTO.
- SoftAP can't use DFS channels, so a C5 acting as an AP is limited to non-DFS 5 GHz channels (typically UNII-1/U-NII-3 depending on region) — relevant for AP-mode/provisioning designs.

### Gaps
- The docs page did not state an explicit power-on **default** `wifi_band_mode_t` for bare ESP-IDF (arduino-esp32 sets AUTO for 5 GHz chips, but IDF default value was "not explicitly specified" in the fetched overview). Flag as unverified.
- `esp_wifi_set_band()` / a distinct `wifi_band_t` (WIFI_BAND_2G / WIFI_BAND_5G) as a separate setter: the band *mode* API (`esp_wifi_set_band_mode`) is confirmed; a separate `esp_wifi_set_band()` was in the original question but was not surfaced as a distinct public API in sources — treat `wifi_band_t`/`getBand()` as the *read-back of the currently active band* rather than a setter. Unverified as a distinct setter.

## Practical tradeoffs: 2.4 vs 5 GHz, provisioning gotcha, PHY/protocol and long-range mode

### Takeaway
2.4 GHz wins on range and wall penetration but is congested and capped at lower throughput; 5 GHz gives more/cleaner spectrum and higher throughput but shorter range. The overwhelming majority of ESP32 IoT stays on 2.4 GHz because nearly all ESP32 parts are 2.4-only, and the classic real-world failure is a phone on a 5 GHz / band-steered single-SSID network being unable to hand a 2.4 GHz-only ESP32 the right network. Fix: broadcast a dedicated 2.4 GHz SSID (and/or disable band steering during provisioning).

### Cited Findings
- **The single-SSID / band-steering gotcha**: ESP32 is 2.4 GHz-only, so when a router broadcasts 2.4 and 5 GHz under the same SSID ("band steering" / "Smart Connect"), provisioning/connection can fail; the accepted fix is to split into separate SSIDs (e.g. `net-2g` / `net-5g`) so the ESP32 reliably lands on 2.4 GHz while phones/laptops stay on 5 GHz. — [WLED issue #4187 (via WebSearch)](https://github.com/wled/WLED/issues/4187); [esp-idf issue #5935 dual-band same-SSID connect problem](https://github.com/espressif/esp-idf/issues/5935); [espboards "Can ESP32 Connect to 5GHz Wi-Fi?"](https://www.espboards.dev/blog/connect-esp32-to-5ghz-wifi/)
- **Provisioning advice**: a separate 2.4 GHz SSID lets the phone stay on its preferred band while the ESP32 connects reliably to the dedicated 2.4 GHz network. — [WebSearch summary of WLED/ESP32 forum threads](https://github.com/wled/WLED/issues/4187)
- **Long-Range (LR) mode**: `esp_wifi_set_protocol(ifx, WIFI_PROTOCOL_LR)` enables Espressif's proprietary LR mode — up to ~1 km line-of-sight, better sensitivity/anti-interference than 802.11b. It is **Espressif-proprietary**: an LR-only AP's beacons are incompatible with standard 802.11 clients; an LR-enabled station in a mixed (non-LR-only) mode stays compatible with normal 802.11. — [ESP-IDF WiFi driver docs (via WebSearch)](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-guides/wifi.html); [ESP32 forum LR threads](https://esp32.com/viewtopic.php?t=4124)
- **Setting the PHY protocol bitmask**: `esp_wifi_set_protocol(interface, bitmask)` selects among `WIFI_PROTOCOL_11B | WIFI_PROTOCOL_11G | WIFI_PROTOCOL_11N | WIFI_PROTOCOL_LR` (and 11AX on Wi-Fi 6 parts). In arduino-esp32 the LR wrapper is typically applied after `WiFi.mode(WIFI_AP_STA)`. — [ESP-IDF WiFi driver docs (via WebSearch)](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-guides/wifi.html); [ESP32 forum: apply LR after mode set](https://esp32.com/viewtopic.php?t=33291)
- **Channel width**: 802.11b/g/n on 2.4 GHz uses 20 MHz (HT20) or 40 MHz (HT40) channels; C61 example confirms 20/40 MHz for b/g/n and 20 MHz for 802.11ax. — [Espressif ESP32-C61 page (via WebSearch)](https://www.espressif.com/en/products/socs/esp32-c61)

### Inferences
- The dominance of 2.4 GHz in ESP32 IoT is structural, not just physics: until the C5 (2025), no ESP32 could do 5 GHz at all, so the entire installed base and nearly all shipping parts are 2.4-only. Range/penetration advantages of 2.4 GHz also suit low-bandwidth sensor/actuator IoT, where 5 GHz throughput is unneeded.
- Best-practice guidance for a guide: (1) document that only the C5 does 5 GHz; (2) warn about band steering during provisioning and recommend a temporary/separate 2.4 GHz SSID; (3) mention LR mode as a niche point-to-point ESP32-to-ESP32 option, not a way to reach a normal router.

### Gaps
- Precise HT40 caveats (e.g. that ESP32 STA may negotiate HT20 with many APs, or coexistence-driven downgrades) not deeply sourced here; flag as verifiable in the ESP-IDF wifi driver "HT20/HT40" section if needed.

## Country / regulatory domain and channel/band legality

### Takeaway
`esp_wifi_set_country()` with a `wifi_country_t` struct sets the regulatory domain and therefore which channels are legal. It governs the 2.4 GHz start channel (`schan`) and channel count (`nchan`) — e.g. US channels 1–11 vs 1–13 elsewhere — and, on the dual-band C5, which 5 GHz/DFS channels are permitted. Modern IDF (v5.0+) defaults to world-safe "01" (channels 1–11, AUTO policy).

### Cited Findings
- **`wifi_country_t` fields**: `cc` (country code), `schan` (start channel of allowed 2.4 GHz channels), `nchan` (number of allowed 2.4 GHz channels), `max_tx_power`, `policy`. — [ESP-IDF esp_wifi API reference (via WebSearch)](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/network/esp_wifi.html); [sourcevu wifi_country_t](https://sourcevu.sysprogs.com/espressif/esp-idf/symbols/wifi_country_t)
- **Default country**: In ESP-IDF v5.0+, default is `"01"` (world-safe mode), channels 1–11, `WIFI_COUNTRY_POLICY_AUTO`; earlier versions defaulted to CHINA (channels 1–13). — [WebSearch of ESP-IDF docs / esp-idf issue #5013](https://docs.espressif.com/projects/esp-idf/en/latest/esp32/api-reference/network/esp_wifi.html)
- **Policy semantics**: `WIFI_COUNTRY_POLICY_MANUAL` always uses the configured country info; `WIFI_COUNTRY_POLICY_AUTO` adopts the country info advertised by the AP the station connects to. To actively scan channels 12–13 you must set `WIFI_COUNTRY_POLICY_MANUAL`. — [ESP-IDF docs / forum (via WebSearch)](https://esp32.com/viewtopic.php?t=9811)

### Inferences
- On the C5, country config is more consequential than on 2.4-only parts because 5 GHz channel legality (UNII bands, DFS availability) varies far more by region; combined with the SoftAP "no DFS" rule, the legal 5 GHz SoftAP channel set is region-dependent and narrow.
- For a best-practices guide: set the country explicitly (MANUAL) for production devices in a known region to avoid failing to see channel 12/13 (outside US) or illegally transmitting; rely on AUTO only when the device will roam across regulatory domains.

### Gaps
- The `wifi_country_t` fields for 2.4 GHz (schan/nchan) are documented; how the same struct enumerates permitted **5 GHz** channels on the C5 was not captured in a primary source here — flag as verifiable in the C5-specific esp_wifi API reference.
