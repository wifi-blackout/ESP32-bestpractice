# ESP32 WiFi errata: Espressif-side capabilities and failure modes

Research notes, Espressif side. All sources were checked on 2026-10-20.

## Source key

Local primary sources are read-only. They come from arduino-esp32 3.3.12 with prebuilt libs built from **ESP-IDF v5.5.5 (b774170ff46)**, per `~/.platformio/packages/framework-arduinoespressif32-libs/esp32/versions.txt`.

- `esp_wifi.h:N` means `~/.platformio/packages/framework-arduinoespressif32-libs/esp32/include/esp_wifi/include/esp_wifi.h`. It is byte-identical (md5) for esp32, esp32c5 and esp32c6.
- `types.h:N` means `.../esp32/include/esp_wifi/include/esp_wifi_types_generic.h`. It is also identical across chips.
- `he.h:N` means `.../esp32c6/include/esp_wifi/include/esp_wifi_he.h`.
- `priv.h:N` means `.../esp32/include/esp_wifi/include/esp_private/wifi.h`.
- `<chip>/sdkconfig:N` means `~/.platformio/packages/framework-arduinoespressif32-libs/<chip>/sdkconfig`. This is the prebuilt Arduino config.
- `STA.cpp:N` and `WiFiGeneric.cpp:N` are in `~/.platformio/packages/framework-arduinoespressif32/libraries/WiFi/src/`.
- **[WIFI-DRV]**: https://docs.espressif.com/projects/esp-idf/en/release-v5.5/esp32/api-guides/wifi.html. Per-chip variants replace `esp32` in the URL with `esp32c6`, `esp32c5` and so on.
- **[WIFI-SEC]**: https://docs.espressif.com/projects/esp-idf/en/release-v5.5/esp32/api-guides/wifi-security.html
- **[LP]**: https://docs.espressif.com/projects/esp-idf/en/release-v5.5/esp32/api-guides/low-power-mode/low-power-mode-wifi.html
- **[FAQ]**: https://docs.espressif.com/projects/esp-faq/en/latest/software-framework/wifi.html
- **[KCONFIG]**: https://raw.githubusercontent.com/espressif/esp-idf/b774170ff46/components/esp_wifi/Kconfig. This is the same commit as the prebuilt libs.
- **[AR2026-003]**: https://documentation.espressif.com/AR2026-003_OTA_Bug_Advisory_for_WPA3-SAE_H2E_Configuration_Issues_in_ESP-IDF_EN.html, dated 2026-04-29.
- **Datasheets**: `https://documentation.espressif.com/<chip>_datasheet_en.pdf`. Versions read were ESP32 v5.3, ESP32-S2 v1.9, ESP32-S3 v2.2, ESP32-C3 v2.4, ESP32-C5 v1.5, ESP32-C6 v1.5 and ESP32-C61 v1.1. ESP32-C2 is covered by the ESP8684 datasheet v2.3, `esp8684_datasheet_en.pdf`.
- GitHub issues are cited as `IDF#N` for espressif/esp-idf and `AR#N` for espressif/arduino-esp32. Each is given as opened→closed date, or open.

Note: the prebuilt Arduino package contains Wi-Fi libs for esp32, esp32s2, esp32s3, esp32c3, esp32c5 and esp32c6 only. There are no esp32c2 or esp32c61 dirs. esp32p4 uses esp-hosted. (Local listing of `framework-arduinoespressif32-libs/`.)

---

## 1. Per-chip radio capabilities

All Wi-Fi chips are 1T1R (single stream).

| Chip | Bands | Modes | Max width | Wi-Fi 6 features | AMPDU/AMSDU (datasheet) |
|---|---|---|---|---|---|
| ESP32 | 2.4 | b/g/n | HT40 (default HT40) | none | TX/RX A-MPDU, **RX-only** A-MSDU |
| ESP32-S2 | 2.4 | b/g/n | HT40 | none | TX/RX A-MPDU, RX A-MSDU |
| ESP32-S3 | 2.4 | b/g/n | HT40 | none | TX/RX A-MPDU, TX/RX A-MSDU |
| ESP32-C2 | 2.4 | b/g/n | **HT20 only**, 72.2 Mbps | none | TX/RX A-MPDU, TX/RX A-MSDU |
| ESP32-C3 | 2.4 | b/g/n | HT40 | none | TX/RX A-MPDU, TX/RX A-MSDU |
| ESP32-C6 | 2.4 | b/g/n/ax | HT40 in 11n; **11ax is HE20 only** ("20 MHz-only non-AP mode") | iTWT (bTWT listed in IDF 5.5 docs), UL/DL OFDMA, DL MU-MIMO, BSS color, DCM, beamformee | TX/RX A-MPDU, TX/RX A-MSDU |
| ESP32-C5 | 2.4 + 5 (one band at a time) | a/b/g/n/ac/ax | HT40 in 11n/11an; **11ac and 11ax are 20 MHz only** | iTWT + bTWT, UL/DL OFDMA, DL MU-MIMO, BSS color, DCM | TX/RX A-MPDU, TX/RX A-MSDU |
| ESP32-C61 | 2.4 | b/g/n/ax | 20/40 in 11n; 11ax "20 MHz-only non-AP" | TWT requester, UL/DL OFDMA, DL MU-MIMO, BSS coloring, beamformee | TX/RX A-MPDU, TX/RX A-MSDU |

- ESP32, S2, S3 and C3 support 20 and 40 MHz, "HT40: 802.11n with 40 MHz bandwidth", and "The 40 MHz bandwidth mode is only supported in 802.11n mode". The default STA/AP bandwidth is HT40, but the real width is negotiated: "It is HT40 only if both the station and the connected AP support HT40, otherwise it is HT20". HT20/40 coexist is "not supported". (Source: [WIFI-DRV] "Wi-Fi Bandwidth Mode" / "Wi-Fi HT20/40" on the esp32, esp32s2, esp32s3 and esp32c3 variants.)
- ESP32-C2 "supports only 20 MHz bandwidth mode", per [WIFI-DRV]/esp32c2 "Wi-Fi HT20/40". The ESP8684 datasheet v2.3 lists "1T1R mode with data rate up to 72.2 Mbps". C2 has no Long Range (LR) mode: "only ESP32-series chips (excluding the ESP32-C2) support LR" ([WIFI-DRV] "LR Compatibility").
- On HE-capable chips, `esp_wifi_set_bandwidth`'s "When the interface supports 11AX/11AC, it only supports setting WIFI_BW_HT20" (esp_wifi.h:741-742). The default 2.4 GHz protocol on SOC_WIFI_HE_SUPPORT chips is b/g/n/ax (esp_wifi.h:695-697).
- **C6 behind a 40 MHz AP:** "Wi-Fi 6 mode of ESP32-C6 only supports 20 MHz bandwidth. If the router is set to HT40 bandwidth … ESP32-C6 will switch to the 802.11bgn protocol instead of 802.11ax." ([FAQ] "coexistence relationship between ESP32-C6's Wi-Fi 6 mode and HT40")
- The C6 support-status list includes "802.11ax: 20MHz-only non-AP mode", "UL/DL OFDMA (26/52/106/242 tone)", "DL MU-MIMO…", "HE ER, DCM", "BSS Color", "Individual TWT – Supported" and "Broadcast TWT – Not supported (WIFI-5215)". This list may predate bTWT support, because the IDF 5.5 C6 feature list says "Individual TWT and Broadcast TWT". Treat C6 bTWT as doc-claimed, field status unverified. (IDF#10423, opened 2022-12-21, closed 2024-01-17; [WIFI-DRV]/esp32c6 feature list.)
- The C5 support-status list includes "802.11ac: 20MHz-only non-AP mode", "802.11ax: 20MHz-only non-AP mode", "HT40", "DFS", "Broadcast TWT", "Individual TWT", "UL/DL OFDMA" and "DL MU-MIMO". (IDF#14021, opened 2024-06-19, closed 2025-04-25.)
- C5 dual-band: the C5 "can operate on only one band at a time". The default `WIFI_BAND_MODE_AUTO` scans both bands. `rssi_5g_adjustment` (default 10 dB) biases toward 5 GHz. ([FAQ] C5 band entries; [WIFI-DRV]/esp32c5 "Wi-Fi Band Mode Configuration"; types.h:375.) Arduino forces `esp_wifi_set_band_mode(WIFI_BAND_MODE_AUTO)` after start on 5G-capable SoCs (WiFiGeneric.cpp:357-360).
- C5 SoftAP in 11ax supports only "HE rates and BSS Color … OFDMA and MU-MIMO are not supported" ([FAQ] C5 AP entry). This is SoftAP only and not relevant to STA errata.
- "ESP32-C6 or ESP32-C5 does not support LDPC". ESP32 classic LDPC is "already implemented in the driver" ([FAQ] "Does ESP32 support LDPC?").
- **AMPDU window (prebuilt Arduino):** `CONFIG_ESP_WIFI_TX_BA_WIN=6` on every chip. `CONFIG_ESP_WIFI_RX_BA_WIN` is 6 on esp32, c3, c5 and c6, and 16 on s2. On s3 it is 16 in the `*_qspi` variants but 6 in the `*_opi` variants. (esp32/sdkconfig:1783-1785; esp32s2/sdkconfig:1516-1518; esp32c6/sdkconfig:2075-2077; `esp32s3/{dio,qio}_qspi/include/sdkconfig.h` vs `esp32s3/{dio,qio,opi}_opi/...`)
  - Kconfig range is 2-32, or 2-64 on HE SoCs. "A bigger value means higher throughput and better compatibility". With SPIRAM-allocated Wi-Fi, "the default and minimum value should be 16 to achieve better throughput and compatibility". ([KCONFIG] ESP_WIFI_TX_BA_WIN / ESP_WIFI_RX_BA_WIN, lines 182-212)
- **AMSDU TX** is off: `# CONFIG_ESP_WIFI_AMSDU_TX_ENABLED is not set` (esp32s3/sdkconfig:2294). The docs say "AMSDU TX is disabled by default … depends on CONFIG_SPIRAM" ([WIFI-DRV] "Wi-Fi AMSDU"). Fragmentation: "supports Wi-Fi receiving fragment, but does not support Wi-Fi transmitting fragment" ([WIFI-DRV] "Wi-Fi Fragment").
- The AC_VO queue "does not support AMPDU". The other ACs do. ([WIFI-DRV] "Wi-Fi QoS" table)
- The maximum A-MPDU/A-MSDU length in bytes is not documented anywhere found (unverified).

## 2. Security

### Support and prebuilt config

- **Feature list (all Wi-Fi chips):** "WPA/WPA2/WPA3/WPA2-Enterprise/WPA3-Enterprise/WAPI/WPS and DPP". C2 lacks WAPI. ([WIFI-DRV] per-chip feature lists)
- **Prebuilt Arduino libs, all six chips:** `CONFIG_ESP_WIFI_ENABLE_WPA3_SAE=y`, `ENABLE_SAE_PK=y`, `ENABLE_SAE_H2E=y`, `ENABLE_WPA3_OWE_STA=y`, `GMAC_SUPPORT=y` and `ENTERPRISE_SUPPORT=y`. (esp32/sdkconfig:1794-1798, 1805, 1829; esp32c6/sdkconfig:2084-2088, 2099, 2126)
- **GCMP** (`CONFIG_ESP_WIFI_GCMP_SUPPORT=y`) is set only on s3, c3, c5 and c6, the chips with SOC_WIFI_GCMP_SUPPORT. It is absent on esp32 and s2, whose soc_caps have no GCMP. `SUITE_B_192` is not set. (esp32s3/sdkconfig:2317, 2325; `esp32/include/soc/esp32/include/soc/soc_caps.h` has no `SOC_WIFI_GCMP_SUPPORT`)
- **GCMP-256 in a mixed cipher set:** ESP32-S3 on old Arduino (IDF 4.4) failed to connect when the AP advertised GCMP-256 alongside CCMP in WPA2/WPA3 mixed mode. The workaround was to disable GCMP-256 on the AP. It was fixed by enabling GCMP in the lib-builder (esp32-arduino-lib-builder PR #359). Classic ESP32/S2 cannot do GCMP in hardware. Their behavior against a mixed GCMP+CCMP AP was not found (unverified). (AR#12445, opened 2026-03-13, closed 2026-03-18)

### Auth-mode threshold

- The IDF default threshold is OPEN, but with a password of 8+ characters "it will be defaulted to WPA2 and device won't connect to deprecated WEP/WPA networks". (types.h:372-373)
- A mixed threshold resolves to the stronger mode: "WPA2_WPA3 becomes WPA3" (types.h:374). Strength order: "OPEN < WEP < WPA_PSK < OWE < WPA2_PSK = WPA_WPA2_PSK < WAPI_PSK < WPA3_PSK = WPA2_WPA3_PSK = DPP" (types.h:83).
- So a threshold of `WIFI_AUTH_WPA2_WPA3_PSK` refuses WPA2-only APs, with reason 211. This is confirmed as intended by Espressif in IDF#17966 (opened 2025-12-02, closed 2026-03-25) and in [FAQ] "Why can't a router with WPA2 encryption be connected when … threshold is set to WPA2_WPA3_PSK".
- **Arduino:** `begin(ssid, pass)` sets `threshold.authmode = _minSecurity` only when a passphrase is given. The default `_minSecurity` is `WIFI_AUTH_WPA2_PSK`. A WPA(TKIP)-only AP therefore needs `WiFi.setMinSecurity(WIFI_AUTH_WPA_PSK)`. (STA.cpp:239, 405-407; WiFiSTA.h:91)
- On WPA/TKIP the docs say "WEP and TKIP are deprecated in IEEE 802.11-2016 and should not be used … set … threshold.authmode to WIFI_AUTH_WPA2_PSK" ([WIFI-DRV] Station Basic Configuration). Cipher mapping: "WIFI_AUTH_WPA_PSK is TKIP. WIFI_AUTH_WPA_WPA2_PSK is TKIP+CCMP" ([FAQ] iPhone/TKIP entry).
- Behavior with a WPA2 AP whose *group* cipher is TKIP (WPA/WPA2 mixed) was not found in Espressif docs (unverified).

### PMF

- `pmf_cfg.capable` is "Deprecated … Device will always connect in PMF mode if other device also advertises PMF capability" (types.h:498). `required` means it "Will not associate to non-PMF capable devices" (types.h:499).
- "default mode is PMF Optional … capable flag in pmf_cfg is deprecated and set to true internally" ([WIFI-SEC] PMF).
- PMF can be turned off only with `esp_wifi_disable_pmf_config()`, and not when threshold is WPA3_PSK, WPA2_WPA3_PSK or OWE (esp_wifi.h:1633-1645).
- **Arduino `begin()`:** `memset(&conf,0)`, then `pmf_cfg.capable = true` and `required` = false. So it is PMF-optional, and an AP with "PMF required" (802.11w mandatory) is OK. (STA.cpp:397-402)
- A PMF mismatch in either direction reports **210 NO_AP_FOUND_W_COMPATIBLE_SECURITY**: "The Access Point requires PMF, but the station is not configured for PMF capable/required" and the reverse ([WIFI-DRV] reason-code table, row 210).
- An AP that does not answer SA Query gives **209 SA_QUERY_TIMEOUT** ([WIFI-DRV] row 209).

### SAE / H2E

- Hunt-and-peck vs H2E is set by `sae_pwe_h2e`: `WPA3_SAE_PWE_UNSPECIFIED=0`, `HUNT_AND_PECK`, `HASH_TO_ELEMENT`, `BOTH` (types.h:505-510).
- The header comment says "Default value :2 (WPA3_SAE_PWE_BOTH)" (types.h:576), but in the public enum the value 2 is HASH_TO_ELEMENT. The comment uses the internal supplicant numbering, where `SAE_PWE_BOTH = 2` (esp-idf `src/common/defs.h` L396-400 @v5.5.1).
- **[AR2026-003]:** "The default NVS value of `sae_pwe_h2e` is 0, which maps internally to Hunt-and-Peck mode." The STA therefore ignores **H2E-only APs**.
  - Affected: v5.5~v5.5.2, v5.4~v5.4.3, v5.3~v5.3.4, v5.2~v5.2.6, v5.1~v5.1.6, v5.0.2~v5.0.9, v4.4.5~v4.4.8.
  - Fixed: v5.5.3+, v5.4.4+, v5.3.5+, v5.2.7+, v5.1.7+, v6.0+.
  - Workaround: explicitly set `sae_pwe_h2e = WPA3_SAE_PWE_BOTH`.
  - The same advisory covers `sae_h2e_identifier` defaulting to 0xFF×32, which causes SAE failures. Affected v5.5~v5.5.1; fixed v5.5.2+.
- **Arduino impact:** `begin()` zeroes the config, so `sae_pwe_h2e = 0`. On arduino-esp32 builds that bundle IDF ≤ v5.5.2, a WPA3 AP that requires H2E (WPA3-only with H2E-only, or WPA3 SAE-EXT-KEY) will not be joined. Local 3.3.12 ships IDF v5.5.5, which is fixed. Which arduino-esp32 releases bundle which IDF was not verified beyond the local copy. (STA.cpp:397; versions.txt)
- Station H2E logic: if the AP's RSNXE lacks H2E while the station requires H2E/SAE-EXT-KEY/PK-only, "SAE: Cannot use H2E with the selected AP" and the commit fails (esp-idf `components/wpa_supplicant/esp_supplicant/src/esp_wpa3.c` L71-87 @v5.5.1).
- Doc row 210 also lists "SAE-H2E is configured … however, the AP only supports WPA3-PSK or WPA3-WPA2-PSK", "SAE HnP is configured … however, the AP supports H2E only", "H2E is disabled … the AP is WPA3-EXT-PSK", "invalid RSNXE in its beacons" ([WIFI-DRV] row 210).

### Transition mode and transition_disable

- "if an AP is configured to be in WPA3 Transition Mode … the station chooses WPA3 for the connection" ([WIFI-SEC] "Setting up WPA3 Personal"). Espressif also states: "Just use the password field, and the ESP station will connect using the highest security available including WPA3 -> WPA2" (IDF#17966).
- `transition_disable` is an STA bitfield (types.h:574) and is off unless the application sets it. Arduino leaves it at 0 (STA.cpp:397). When enabled, an AP indication moves the STA to "only" mode ([WIFI-SEC] "Transition Disable").

### OWE and Enterprise

- OWE is STA-only. It needs `owe_enabled` (types.h:573) and, for OWE transition, `threshold.authmode = WIFI_AUTH_OPEN` ([WIFI-SEC] OWE).
- Arduino never sets `owe_enabled`. An OWE-only AP therefore gives 210 per the doc row ("OWE is not enabled in the station configuration, but the discovered AP is using OWE only mode"). (STA.cpp:396-412; [WIFI-DRV] row 210)
- Enterprise is STA-only: WPA2- and WPA3-Enterprise. 192-bit needs `CONFIG_ESP_WIFI_SUITE_B_192`, which is not set in the prebuilt libs. EAP-FAST needs `MBEDTLS_TLS_CLIENT` disabled, but it is enabled in the prebuilt libs. ([WIFI-SEC] Enterprise; esp32s3/sdkconfig:2325; esp32/sdkconfig `CONFIG_ESP_WIFI_MBEDTLS_TLS_CLIENT=y`)

### Wrong password vs AP behavior

- 15 4WAY_HANDSHAKE_TIMEOUT: "Setting wrong password when STA connecting to an encrypted AP". 204 HANDSHAKE_TIMEOUT: "Four-way handshake fails", also listed under low RSSI ([WIFI-DRV] "reason code related to wrong password / low RSSI").
- The FAQ adds that 15 occurs "when the router tells the device the password is wrong". 204 occurs "when the device itself performs a timeout mechanism" ([FAQ] "determine the reason of failure by error codes").
- Arduino treats 15 and 204 as reconnectable and loops on them (STA.cpp:66-93). The resulting long retry loops on UniFi APs with a wrong password are reported in AR#7968 (opened 2023-03-16, closed 2025-01-16 without fix, stale).

### Other security-related bugs

- **MIC failure / GTK under power save:** the station slept through the AP's group-key message 1/2, then got MIC failures and disconnected. Espressif's explanation: "router sends a beacon to tell the station by traffic indication map that there is no packet to it … AP sends a key (group message 1 of 2) and tries 15 times. At this time, the station is sleep."
  - Workarounds: "Turning off power save mode", or raising or disabling the AP group-key interval ("You can set it to 0, means never update").
  - Fix commit 0336584f (master, 2022-01) was backported to 4.3/4.4 but not 4.1/4.2. (IDF#8236, opened 2022-01-13, closed 2023-04-24)
  - Related: IDF#7182 (opened 2021-06-22, closed 2022-05-23), a disconnect every ~30 min that matched the AP's group-key interval on a Cisco AP. IDF#7286 (opened 2021-07-19, closed 2025-02-26), intermittent MIC_FAILURE with an Apple AirPort, fixed by commit 6cf2fc39.

## 3. Roaming (802.11k/v/r, MBO)

- **STA config bits:** `rm_enabled`, `btm_enabled`, `mbo_enabled` and `ft_enabled` (types.h:569-572). With `btm_enabled` or `mbo_enabled`, a configured BSSID or channel "will be cleared from the config at the first disconnection or connection so that the device can roam" (types.h:570-571).
- **What the docs say is implemented:** 11v BSS transition management frames. 11k beacon report, link measurement report and neighbor request. 11r FT "for WPA2-PSK networks", and "ESP32 station only support FT over the air". ([WIFI-DRV] "Wireless Network Management", "Radio Resource Measurement", "Fast BSS Transition")
- **Prebuilt Arduino libs:** `CONFIG_ESP_WIFI_11KV_SUPPORT`, `MBO_SUPPORT` and `11R_SUPPORT` are set **only on esp32c3** (esp32c3/sdkconfig:1883, 1887, 1890). They are "not set" on esp32, s2, s3, c5 and c6 (esp32/sdkconfig:1813-1817; esp32c6/sdkconfig:2107-2111).
- On non-C3 Arduino builds, `esp_wnm_is_btm_supported_connection()` returns false, `esp_wnm_send_bss_transition_mgmt_query()` returns -1, and the RRM functions are stubs. (esp-idf `esp_supplicant/src/esp_common.c` L811-830 @b774170ff46; `nm` shows these symbols in `esp32/lib/libwpa_supplicant.a` from `esp_common.c.obj`)
- **Arduino `begin()` never sets rm/btm/mbo/ft**, so they are 0 even on C3. Arduino roaming is therefore reconnect-only. (grep of `libraries/WiFi/src` and `Network/src` finds none of these fields; STA.cpp:396-412)
- **AP sends BTM with disassociation:** reason **12 BSS_TRANSITION_DISASSOC**, "AP wants us to move to another AP, sent as a part of BTM procedure". If the station itself moves after BTM, reason **207 ROAMING** "is just for info". ([WIFI-DRV] rows 12, 207)
- Whether an AP sends BTM requests to a STA that did not advertise BTM capability is AP behavior. The ESP-side handling of an unsolicited BTM with `btm_enabled=0` is undocumented (unverified).
- **Roaming app:** `CONFIG_ESP_WIFI_ENABLE_ROAMING_APP` is "Advanced support for Wi-Fi Roaming (Experimental)" and depends on `IDF_EXPERIMENTAL_FEATURES`, with a "Risk Warning … unpredictable scanning, connection and roaming attempts" ([KCONFIG] L699-711). It is not present in the prebuilt sdkconfig (grep). Examples: `wifi/roaming/roaming_app` and `wifi/roaming/roaming_11kvr` ([WIFI-DRV] examples list). Espressif says it is available "Starting from v5.3" (IDF#11936).
- **Field issues:**
  - IDF#11936 (opened 2023-07-23, closed 2024-06-25): APs (Netgear Orbi, Google Wifi) answer BTM queries with only the current AP, or not at all. Espressif: "there is nothing ESP devices can do in this case and recommend checking the setup of the network".
  - IDF#13925 (opened 2024-06-06, closed 2024-06-25): TP-Link Omada 11k/v roaming did not transition. A patch was offered, and the driver takes ~3 s from run to init during re-association.
- **MBO:** enabling `mbo_enabled` "automatically enables btm and rm" (types.h:571). MBO is C3-only in prebuilt (esp32c3/sdkconfig:1887).

## 4. Power save, DTIM and beacon timeout

- **Defaults:** `esp_wifi_set_ps` defaults to `WIFI_PS_MIN_MODEM` (esp_wifi.h:674). Arduino default `_sleepEnabled` is `WIFI_PS_MIN_MODEM` on all chips except ESP32-S2, which uses `WIFI_PS_NONE`. It is applied at STA_START. (WiFiGeneric.cpp:385-389; STA.cpp:120-124)
- **MIN_MODEM** "station wakes up every DTIM to receive beacon. Broadcast data will not be lost because it is transmitted after DTIM". The wake interval is "(DTIM * 102.4) ms" ([WIFI-DRV] "Station Sleep"; [FAQ] "What kinds of power-saving modes"). An AP DTIM of 1 gives about 100 ms wake-ups, DTIM 3 about 300 ms. Downlink latency "may be the same as the DTIM cycle" ([WIFI-DRV]). A high DTIM therefore means more downlink latency and fewer wake-ups (inference from the cited formula).
- **MAX_MODEM** wakes every `listen_interval` beacons. "Broadcast data may be lost because station may be in sleep state at DTIM time" ([WIFI-DRV]). `listen_interval` "Defaults to 3 if set to 0" (types.h:565), and Arduino leaves it 0 (STA.cpp:397).
- **Sleep timers** (all chips, prebuilt): MIN_ACTIVE_TIME 50 ms, MAX_ACTIVE_TIME 10 s ("a null data packet will be sent to maintain the connection with the AP"), and WAIT_BROADCAST_DATA_TIME 15 ms. The last means "When the station knows through the beacon that AP will send broadcast packet, it will wait … before entering the sleep process. If a broadcast packet is received with more data bits, the time will refreshed." (esp32/sdkconfig:1802-1803; [KCONFIG] L358-395)
  - Inference, not an Espressif statement: an AP that delays buffered group traffic more than about 15 ms after the DTIM beacon, without More-Data chaining, risks the STA sleeping through it.
- **BSS max idle:** `CONFIG_ESP_WIFI_BSS_MAX_IDLE_SUPPORT=y` on c3, c5 and c6 only. It is not set on esp32, s2 or s3. With it enabled, the max-active time is "sent as bss max idle period in association request". (esp32c6/sdkconfig:2091; esp32/sdkconfig:1801; [KCONFIG] L368-386)
- **Beacon timeout:** "If the station does not receive a beacon frame … during the inactive time, disconnect … Default 6s" (esp_wifi.h:1381-1384). The minimum STA value is 3 s (esp_wifi.h:1394; STA.cpp:617-632, `WiFi.STA.setInactiveTime()`).
  - "After the beacon times out, the station sends 5 probe requests to the AP. If still no probe response or beacon is received … raises WIFI_EVENT_STA_DISCONNECTED" with reason 200.
  - "the timer used for beacon timeout will be reset during the scanning process" ([WIFI-DRV] "Wi-Fi Beacon Timeout").
  - FAQ causes: insufficient mgmt buffers, "The AP did not send a beacon", "Rssi too low", hardware ([FAQ] "What does bcn_timeout, ap_probe_send_start mean").
- **Beacon-lost optimization** (`CONFIG_ESP_WIFI_SLP_BEACON_LOST_OPT`) is not set in any prebuilt lib (esp32/sdkconfig:1807). Beacon-offset sampling (`ESP_WIFI_SLP_SAMPLE_BEACON_FEATURE`, which produces `WIFI_EVENT_STA_BEACON_OFFSET_UNSTABLE`) depends on it, so it is also off ([KCONFIG] L447-530).
- **Inaccurate AP beacon timing** raises modem-sleep current: "The time when the router sends out beacon is not accurate … the station has less time in sleeping mode" ([FAQ] "average current measured in modem sleep mode is a bit high"). "If Traffic Indication is equal to 1, it means Group Frames Buffered … ESP32 will turn on RF" ([FAQ] "60 mA" entry).
- **Group-frame loss after DTIM (C6), open:**
  - IDF#16096 (opened 2025-06-11, open): ESP32-C6 in MIN_MODEM loses up to 75% of broadcast ARP versus PS_NONE (QCA9560 AP).
  - A 2026-10-05 comment on the same issue (arduino-esp32 3.3.11 / IDF 5.5, MikroTik wAP ax, DTIM 1, `WIFI_PS_NONE`): "after a DTIM beacon the AP sends buffered group frames back to back at 1 Mb/s … The C6 often misses a frame that follows one with More Data = 1", which breaks broadcast DHCP OFFER/ACK.
  - No Espressif fix as of 2026-10-20.
- **GTK rekey vs sleep:** see the IDF#8236 entry in section 2.
- **Wi-Fi 6 TWT (C6/C5):** iTWT APIs are at he.h:39-120, bTWT at he.h:166-208.
  - IDF#18623 (opened 2026-05-15, open): "iTWT downlink broken" with an AVM FritzBox 7682. A test blob was provided on 2026-06-22, not yet in a release (unverified).
  - IDF#13344 (opened 2024-03-10, open): iTWT teardown causes intermittent connection timeouts.

## 5. Country, channels, DFS, CSA

- **Default country:** `"01"` world-safe, schan=1, nchan=11, policy AUTO (esp_wifi.h:837). `ieee80211d_enabled` is TRUE by default (esp_wifi.h:1577). With AUTO, the connected AP's country IE is used while connected (esp_wifi.h:839-844). Arduino never calls `esp_wifi_set_country*` (grep of WiFi/src), so these defaults apply.
- **Scan behavior with AUTO:** "active scan from 1 to 11 and … passive scan from 12 to 14 … if an AP with hidden SSID and station is set to a passive scan channel, the passive scan will not find it" ([WIFI-DRV] country-policy table).
  - FAQ: "If the router hides the SSID and is on channel 12 or 13, the ESP end product can not scan the router … set policy=WIFI_COUNTRY_POLICY_MANUAL".
  - FAQ: "channel 14 only supports 802.11b. ESP end products cannot connect to routers on channel 14 by default." ([FAQ] "How to configure the Wi-Fi country code … sold worldwide")
- **2.4 GHz chips have no DFS**, because DFS is a 5 GHz concept.
- **C5 5 GHz DFS:** "ESP32-C5 supports DFS channels in the 5 GHz band, but only supports passive radar detection … can connect to APs operating on DFS channels … If the AP detects radar signals and switches to another channel using Channel Switch Announcement (CSA), ESP32-C5 will follow the AP." C5 "cannot operate as a DFS AP in SoftAP mode". ([WIFI-DRV]/esp32c5 "Dynamic Frequency Selection (DFS)")
  - DFS channels "must use passive scanning" ([FAQ] C5 scan entry).
  - `wifi_5g_channel_mask` takes effect only with MANUAL policy (types.h:73-77).
- **CSA as STA on 2.4 GHz chips:** `WIFI_EVENT_HOME_CHANNEL_CHANGE` exists, with old/new primary and secondary (types.h:1121, 1248-1253).
  - ESP SoftAP does send CSA ("will notify the connected stations … using a Channel Switch Announcement") ([WIFI-DRV] "Home Channel"). `csa_count` default is 3 (types.h:541).
  - Following an AP's CSA is explicitly documented only for C5 DFS. STA-side CSA following on other chips is **unverified**.
  - An AP that changes channel without CSA leads to beacon loss, then reason 200 and a rescan. That is inference from the beacon-timeout description.
- **AP flipping HT20↔HT40:** log `wifi:new:<7,0>, old:<7,2>` means "router is switching between HT20 and HT40 minus. You can check the Wi-Fi bandwidth setting of the router" ([FAQ] "new:<…>, old:<…>" entry).
  - IDF#14087 (opened 2024-06-27, **open**): ESP32-S3 on a SAPIDO BRF71n joined HT40, the AP moved to HT20 (`WIFI_EVENT_HOME_CHANNEL_CHANGE … new_snd=0`), and then "ping unreachable". No Espressif fix posted.
- **AP+STA (C6) with a Wi-Fi 6 AP:** the STA connected but traffic failed. The fix was `esp_wifi_set_bandwidth(WIFI_IF_AP, WIFI_BW_HT20)` on the C6 SoftAP. (IDF#13679, opened 2024-04-23, closed 2024-06-10; UniFi U6-Pro and MikroTik)

## 6. AP features known to break or degrade ESP32

- **Disabled 11b rates / 12 Mbps minimum rate (C6):** an ESP32-C6 STA still transmits 802.11b (RTS at 2 Mbps, data at 5.5/1 Mbps) despite `esp_wifi_config_11b_rate(STA,true)`. It can stay at 1 Mbps uplink for 45-54 min against an AP with a 12 Mbps minimum.
  - `esp_wifi_set_protocol` without 11B returns `ESP_ERR_INVALID_ARG`. The C6 2.4 GHz validator accepts only 0x01, 0x03, 0x07 and 0x47 (plus LR) in v5.4-v5.5.5.
  - IDF#19164 (opened 2026-10-01, open, no Espressif reply yet).
  - The documented way to run "802.11g/gn" is bitmap plus `esp_wifi_config_11b_rate(ifx,true)`, called "after esp_wifi_init() and before esp_wifi_start()". The docs add: "Only when really need to disable 11b rate call this API". ([WIFI-DRV] protocol table; esp_wifi.h:1500-1513)
- **802.11ax-only AP:** the classic ESP32, S2, S3, C2 and C3 have no 11ax (datasheets), so an ax-only 2.4 GHz BSS cannot be joined by them. No Espressif doc states this as an errata; it follows from the capability table. C6 and C5 can join.
- **40 MHz on 2.4 GHz with C6/C5/C61:** forces 11n (no HE) on C6 ([FAQ]). It does not fail.
- **AP lacking DSSS Parameter Set and HT Operation IE:** log "wifi:AP has neither DSSS parameter nor HT Information, drop it". Seen with a UniFi UAP 6 Pro and a phone hotspot. Espressif: "upgrade to the latest release branch to get the fix". (IDF#9283, opened 2022-07-04, closed 2023-02-07; fixed IDF version not stated, unverified)
- **No AMPDU on AP:** "If the router does not support AMPDU, the ESP chip will automatically turn off AMPDU during connection, or a connection failure may occur … highly discouraged to turn off RX AMPDU". ESP also "will temporarily turn off TX AMPDU" in poor conditions. ([FAQ] "Does the ESP series chip support the AMPDU function?")
  - Periodic `wifi:<ba-add>` / `<ba-del>` logs every 5 min "may indicate that the router is updating the group secret key" ([FAQ] ba-add entry).
- **GTK rekey (short Group Key Update interval):** see IDF#8236 / IDF#7182 in section 2.
  - Reason 16 GROUP_KEY_UPDATE_TIMEOUT is documented only as "received from the AP" ([WIFI-DRV] row 16).
  - Reason 14 MIC_FAILURE is likewise only "received from the AP" ([WIFI-DRV] row 14). The local MIC-failure path is described in IDF#8236.
- **PMF-required, WPA3-only, H2E-only, OWE-only, SAE-PK-only, enterprise and IBSS APs:** all surface as 210 ([WIFI-DRV] row 210). See section 2 for which are fixable in config.
- **Band steering / dual-band same SSID:** the FAQ's advice for 2.4-only chips is "set your router to multi-frequency mode (can support 2.4 GHz and 5 GHz for one Wi-Fi account)" ([FAQ]). Espressif does not describe the ESP-side behavior under aggressive band steering (unverified).
- **TSF reset by AP** (AP reboot or firmware): reason **206 AP_TSF_RESET** ([WIFI-DRV] row 206).
- **Association comeback (PMF SA-query, AP busy):** reason **208 ASSOC_COMEBACK_TIME_TOO_LONG**, "Assoc comeback time in association response is too high" ([WIFI-DRV] row 208).
- **Short GI, uAPSD and PS on SoftAP:** "not supported" on ESP SoftAP ([FAQ]). These are SoftAP-only facts and say nothing about the STA side.
- **No Espressif source found** (2026-10-20) on these AP settings: beamforming (on/off), MU-MIMO (on/off), airtime fairness, multicast-to-unicast conversion, minimum basic rates on non-C6 chips, short guard interval as an AP setting, and 20/40 coexistence or HT40-intolerant bits as STA errata. The HE/VHT beamformee capability bits are STA-configurable (`he_su_beamformee_disabled`, `vht_su_beamformee_disabled` and so on; types.h:584-589).

## 7. Diagnostics on the ESP

Usability in Arduino: all of these are linked into the prebuilt libs, verified with `nm` on `lib/libnet80211.a`, `libpp.a` and `libesp_wifi.a` for esp32, s2, s3, c3, c5 and c6. They are callable from a sketch with `#include "esp_wifi.h"`, and raw WIFI_EVENTs are reached with `esp_event_handler_register(WIFI_EVENT, …)`. Arduino's own STA handler forwards only START, STOP, AUTHMODE_CHANGE, CONNECTED and DISCONNECTED (STA.cpp:189-236; `Network/src/NetworkEvents.h:50-68`).

### Identify the AP config

- **`esp_wifi_sta_get_ap_info(wifi_ap_record_t*)`** (esp_wifi.h:669). `wifi_ap_record_t` is at types.h:320-349. Fields:
  - `bssid`, `ssid`, `primary`, and `second` (HT40 above/below)
  - `rssi`, `authmode`, `pairwise_cipher`, `group_cipher` (reveals TKIP group, GCMP) and `ant`
  - `phy_11b/g/n/lr/a/ac/ax`, `wps` and `ftm_responder/initiator`
  - `country` (empty means the AP sends no country IE; esp_wifi.h:657)
  - `he_ap` {`bss_color`, `partial_bss_color`, `bss_color_disabled`, `bssid_index`} (types.h:310-315)
  - `bandwidth`, `vht_ch_freq1/2`
  - Arduino already calls it in `WiFi.RSSI()`, `BSSID()` and `printDiag` (STA.cpp:670-760).
- **`esp_wifi_sta_get_negotiated_phymode(wifi_phy_mode_t*)`** (esp_wifi.h:1669). Enum: LR, 11B, 11G, 11A, HT20, HT40, HE20, VHT20 (types.h:671-680).
  - Caution: the FAQ says "3 … Wi-Fi 4 … 5 … Wi-Fi 6". Those numbers predate the 11A entry; in 5.5, 3=11A, 5=HT40, 6=HE20. Compare against enum names, not numbers. ([FAQ] "How to determine whether the connected Wi-Fi applies Wi-Fi 4 or Wi-Fi 6")
- **`esp_wifi_get_bandwidth(ifx, *bw)`** (esp_wifi.h:775) is unsupported in `WIFI_BAND_MODE_AUTO`; use **`esp_wifi_get_bandwidths`** (esp_wifi.h:1852) on C5. The same split applies to `esp_wifi_get_protocol` (esp_wifi.h:736) and `esp_wifi_get_protocols` (esp_wifi.h:1814). AR#12292 shows the "can not get wifi protocol under WiFi band mode WIFI_BAND_MODE_AUTO" error on C5. Also: `esp_wifi_get_channel` (esp_wifi.h:815), `esp_wifi_get_country` (esp_wifi.h:871), `esp_wifi_get_country_code` (esp_wifi.h:1600).
- **`esp_wifi_sta_get_rssi(int*)`** (esp_wifi.h:1697), from the last beacon. **`esp_wifi_sta_get_aid`** (esp_wifi.h:1657). **`esp_wifi_get_tsf_time`** (esp_wifi.h:1376). **`esp_rrm_is_rrm_supported_connection`** and **`esp_wnm_is_btm_supported_connection`** (`wpa_supplicant/esp_supplicant/include/esp_rrm.h:62`, `esp_wnm.h:54`) are meaningful only on C3 prebuilt; they are false stubs elsewhere (section 3).
- **Scan records:** `esp_wifi_scan_get_ap_records` (esp_wifi.h:618) returns the same `wifi_ap_record_t` for every BSSID, which shows mixed-mode, cipher and phy flags before connecting.

### Events

- **WIFI_EVENT_STA_DISCONNECTED** (types.h:1072): `wifi_event_sta_disconnected_t` {ssid, ssid_len, bssid, `reason` (uint8), `rssi` (int8)} (types.h:1163-1169). In Arduino it is available as `info.wifi_sta_disconnected.reason/.rssi` in `WiFi.onEvent`; Arduino logs `Reason: N - NAME` at WARN (STA.cpp:139-145) and exposes `WiFi.STA.disconnectReasonName()` (WiFiSTA.h:103).
- **WIFI_EVENT_STA_AUTHMODE_CHANGE** (types.h:1073), with old and new mode (types.h:1174-1177). This is the AP changing security while connected.
- **WIFI_EVENT_STA_BSS_RSSI_LOW** (types.h:1090), payload `int32_t rssi` (types.h:1241-1243). It is armed by **`esp_wifi_set_rssi_threshold(int32_t)`** (esp_wifi.h:1437) and is one-shot: it must be re-armed after each event (esp_wifi.h:1426-1427).
- **WIFI_EVENT_STA_BEACON_TIMEOUT** (types.h:1094) fires before the 5-probe recovery. Tune it with **`esp_wifi_set_inactive_time` / `esp_wifi_get_inactive_time`** (esp_wifi.h:1396/1410) or Arduino `WiFi.STA.setInactiveTime()` (STA.cpp:617).
- **WIFI_EVENT_HOME_CHANNEL_CHANGE** (types.h:1121, payload types.h:1248-1253) catches AP channel moves and HT40→HT20 flips (IDF#14087).
- **WIFI_EVENT_STA_NEIGHBOR_REP** (types.h:1123, payload types.h:1456-1460) needs RRM, so C3 prebuilt only.
- **WIFI_EVENT_STA_BEACON_OFFSET_UNSTABLE** (types.h:1127, payload `float beacon_success_rate` types.h:1530-1532) needs `CONFIG_ESP_WIFI_SLP_SAMPLE_BEACON_FEATURE`, which is not enabled in the prebuilt libs. So it is **not available in Arduino**. `esp_wifi_beacon_offset_sample_beacon()` exists in the blob, but its declaration is compiled out (esp_wifi.h:1880-1892).
- **WIFI_EVENT_ITWT_SETUP/TEARDOWN/PROBE/SUSPEND, TWT_WAKEUP, BTWT_*** (types.h:1105-1111) are C6/C5 only.

### Counters and logs

- **`esp_wifi_statis_dump(uint32_t modules)`** (esp_wifi.h:1421) takes the masks `WIFI_STATIS_BUFFER|RXTX|HW|DIAG|PS|ALL` (types.h:1300-1305). Output goes to the log; whether it prints at the prebuilt ERROR log level is **unverified**.
- **HE RX/TX statistics** `esp_wifi_enable_rx_statistics` / `esp_wifi_enable_tx_statistics` (he.h:132/144) are C6/C5 only. The prebuilt libs have `# CONFIG_ESP_WIFI_ENABLE_WIFI_TX_STATS/RX_STATS is not set` (esp32c6/sdkconfig:2113-2114), so their usefulness in Arduino is unverified.
- **Wi-Fi blob log level:** prebuilt Arduino libs have `CONFIG_LOG_DEFAULT_LEVEL=1` and `CONFIG_LOG_MAXIMUM_LEVEL=1` (ERROR) on every chip (esp32/sdkconfig:2029, 2035).
  - `esp_wifi_init` sets the blob level from `CONFIG_LOG_MAXIMUM_LEVEL`, giving `WIFI_LOG_ERROR`.
  - A constructor sets the tag `"wifi"` to `CONFIG_LOG_DEFAULT_LEVEL`.
  - (esp-idf `components/esp_wifi/src/wifi_init.c` L109-139 @v5.5.1)
  - So the usual `wifi:state: auth -> assoc (…)` and `bcn_timeout` INFO/WARN lines are **suppressed in Arduino by default**. `esp_log_level_set("wifi", ESP_LOG_VERBOSE)` alone is likely insufficient. The private `esp_wifi_internal_set_log_level(WIFI_LOG_VERBOSE)` (priv.h:436) and `esp_wifi_internal_set_log_mod` (priv.h:454) exist. Whether both together restore verbose blob logs in a sketch is **unverified on hardware**.
- **State-machine log decoding:** "run -> init (fc0) … c0 indicates the received frame type (00 indicates a timeout), f indicates reason. Frame type: [a0 disassoc], [b0 auth], [c0 deauth]". In "auth-> init(200)", "The first two digits indicate error reasons" ([FAQ] "What does the number after the state machine switch in Wi-Fi log mean?").
- **CSI:** `CONFIG_ESP_WIFI_CSI_ENABLED=y` on all prebuilt chips (esp32/sdkconfig:1781). Use `esp_wifi_set_csi_rx_cb`, `esp_wifi_set_csi_config` and `esp_wifi_set_csi` (esp_wifi.h:1276/1289/1315). Open CSI-format issues exist on C5/C61/C6 (IDF#18982, opened 2026-08-16, open; IDF#14271, opened 2024-07-30, open).
- **Promiscuous capture** on the ESP itself (`esp_wifi_set_promiscuous*`, esp_wifi.h:930-1003) was used in IDF#16096 to prove AP sequence-number gaps. Espressif's escalation path is "capture Wi-Fi packets … Espressif Wireshark User Guide" ([WIFI-DRV] "Troubleshooting"; [FAQ] troubleshooting steps). The FAQ also suggests testing with `esp_wifi_set_ps(WIFI_PS_NONE)` and an OPEN AP to bisect.

### Reason codes mapped to AP configuration

Meanings are from the [WIFI-DRV] "Wi-Fi Reason Code" table; enum at types.h:113-178. The "AP-config pointer" is the Espressif doc's own wording where one exists, otherwise marked (inference).

| Code | Name | Espressif meaning | AP-config pointer |
|---|---|---|---|
| 2 | AUTH_EXPIRE | auth timed out, or received from AP | AP not answering auth (inference) |
| 3 | AUTH_LEAVE | deauth received from AP | AP kicked the STA |
| 4 | DISASSOC_DUE_TO_INACTIVITY | assoc timed out, or received from AP | AP idle timeout; BSS max idle on c3/c5/c6 only (inference) |
| 5 | ASSOC_TOOMANY | AP can't handle more STAs | AP client limit |
| 8 | ASSOC_LEAVE | from AP, or local `esp_wifi_disconnect()` | Arduino does not auto-reconnect on 8 (STA.cpp:159) |
| 12 | BSS_TRANSITION_DISASSOC | "AP wants us to move to another AP … BTM" | AP band steering, load balancing or BTM |
| 14 | MIC_FAILURE | received from AP | GTK, TKIP or power-save issue (IDF#8236) |
| 15 | 4WAY_HANDSHAKE_TIMEOUT | "Setting wrong password" | wrong PSK, or AP-side handshake trouble |
| 16 | GROUP_KEY_UPDATE_TIMEOUT | Group-key handshake timeout, received from AP | short GTK rekey interval plus STA sleep (IDF#8236) |
| 17 | IE_IN_4WAY_DIFFERS | RSN IE mismatch | AP RSN IE inconsistent between beacon and 4-way (inference) |
| 18-24 | GROUP/PAIRWISE_CIPHER_INVALID, AKMP_INVALID, UNSUPP_RSN_IE_VERSION, INVALID_RSN_IE_CAP, 802_1X_AUTH_FAILED, CIPHER_SUITE_REJECTED | received from AP | AP security policy vs STA RSN |
| 34 | MISSING_ACKS | "excessive number of frames … not acknowledged … poor channel conditions" | RF or channel |
| 200 | BEACON_TIMEOUT | "loses N beacons continuously" | RF, AP stopped beaconing, AP changed channel without CSA (inference) |
| 201 | NO_AP_FOUND | AP not found | SSID hidden on passive channel 12-13, channel 14, 5 GHz band on 2.4-only chips |
| 202 | AUTH_FAIL | auth failed, not a timeout | — |
| 203 | ASSOC_FAIL | assoc failed | AP rejected assoc (capabilities/rates; inference) |
| 204 | HANDSHAKE_TIMEOUT | "the handshake fails for the same reason as … 4WAY_HANDSHAKE_TIMEOUT" | wrong PSK or low RSSI |
| 205 | CONNECTION_FAIL | AP "in the blacklist" after a prior failure ([FAQ]) | — |
| 206 | AP_TSF_RESET | AP TSF reset | AP reboot |
| 207 | ROAMING | informational | — |
| 208 | ASSOC_COMEBACK_TIME_TOO_LONG | comeback time too high | PMF SA-Query or comeback |
| 209 | SA_QUERY_TIMEOUT | "AP did not reply of SA query" | PMF AP misbehavior |
| 210 | NO_AP_FOUND_W_COMPATIBLE_SECURITY | full list in section 2 | **PMF required/disabled mismatch, H2E-only, SAE-EXT-KEY, SAE-PK, OWE-only, enterprise, invalid RSNXE, IBSS, unsupported group-mgmt/pairwise cipher** |
| 211 | NO_AP_FOUND_IN_AUTHMODE_THRESHOLD | below threshold | WPA/TKIP AP vs Arduino default WPA2; WPA2-only AP vs threshold WPA2_WPA3 |
| 212 | NO_AP_FOUND_IN_RSSI_THRESHOLD | RSSI below threshold | — |

- When several APs with the same SSID fail, "the reason code reported is for the AP that failed connection due to the least important reason code" ([WIFI-DRV] reason-code preamble).
- **Arduino reconnect policy:** auto-reconnect only for 1, 2, 3, 4, 5, 6, 7, 9, 14, 15, 16, 17, 23, 49, 200, 201, 203, 204, 205, 206 and 207. Codes **210, 211, 212, 202 (after the first try), 12, 18-22 and 24** are *not* retried after the first attempt (STA.cpp:66-93, 158-173). This matters when an AP config change makes the security incompatible.
