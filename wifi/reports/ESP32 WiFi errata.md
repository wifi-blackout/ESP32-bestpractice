# Give ESP32 devices a plain 2.4 GHz WPA2 network, then read the symptoms

Most ESP32 WiFi "bugs" in a home or small-office network are interactions with access-point features designed for phones and laptops. An ESP32-class station is a single-antenna, mostly 2.4 GHz, mostly 802.11b/g/n device. It uses modem power save by default, does not roam on its own, and supports WPA3 only with caveats. Wide channels, WPA3 transition mode, band steering, mesh node hopping, aggressive power-save buffering, multicast "enhancement" and automatic channel changes each break it in a recognisable way.

This guide does two things:
1. It lists the access-point settings that matter, with the names each vendor uses for them.
2. It maps what the ESP32 can observe about itself (disconnect reason codes, the negotiated link, IDF events, timing patterns) back to the setting to check on the access point.

It is a companion to the [ESP32 WiFi best practices](ESP32%20WiFi%20best%20practices.md) guide, which covers the firmware side. That guide's [reason-code table](ESP32%20WiFi%20best%20practices.md#disconnect-reason-codes-and-what-the-core-does-with-each) and [band-selection section](ESP32%20WiFi%20best%20practices.md#band-selection-24-ghz-vs-5-ghz-across-the-esp32-family) are not repeated here.

**The short version.** Give ESP32 devices their own SSID, or the router's "IoT network", with these settings:
- **Band:** 2.4 GHz only.
- **Width:** 20 MHz.
- **Channel:** fixed at 1, 6 or 11.
- **Security:** WPA2-PSK (AES/CCMP), with PMF optional or off.
- **Steering and fast roaming:** band steering, 802.11r/k/v and minimum-RSSI kicking off.
- **Multicast:** multicast enhancement and multicast/broadcast filtering off.
- **Client isolation:** off.
- **DTIM:** 1–3; use 3 if the devices run `WIFI_PS_MAX_MODEM` ([4](#4-power-save-dtim-and-u-apsd)).
- **WiFi 6/7:** WiFi 6/7-only features (OFDMA, TWT, MLO) off on that SSID.

UniFi, ASUS, TP-Link and NETGEAR each publish a version of this recipe for IoT devices; eero and Google give partial advice (sources in each section below). Then run the [diagnostic sketch](#reference-implementation-diagnostic-sketch) and match what it prints against the [symptom table](#symptom--access-point-setting).

## How to read this guide

Every non-obvious claim carries an evidence tag:
- **(b) Source does** marks behaviour read in the arduino-esp32 core at commit `94afccf35fb1e401facddbcf9e13bcf7c76a31d8` (3.3.12), or in the ESP-IDF 5.5 headers and prebuilt configuration shipped with it (`esp-idf v5.5.5`, per the package's `versions.txt`).
- **(h) Espressif states** marks behaviour stated in Espressif documentation: the ESP-IDF WiFi driver guide, the ESP FAQ, datasheets, advisories, or an Espressif engineer in an issue thread.
- **(d) Vendor documents** marks a setting name, default or recommendation from the access-point vendor's own documentation, with the page's date.
- **(v) Field-validated** marks community reports: ESPHome, Tasmota and Home Assistant issues and forums, and vendor community forums. Each one gives an approximate count of independent reports, and anecdotes are labelled as such.
- **(t) Bench-tested** marks a result measured for this guide: up to ten boards (ESP32 ×2, S2 ×2, S3 ×2, C3, C6 ×2, C5) running arduino-esp32 3.3.12 on a UniFi U6 Lite, with one access-point or firmware setting changed and nothing else. The test firmware and raw logs are not published with this guide.

**Inference** and **unverified** are stated where they apply.

Vendor interfaces change often. Every vendor statement below was checked on **2026-10-20**. The raw notes, with every source and every setting whose label could not be confirmed, are in [`research_notes/ESP32 WiFi errata/`](../research_notes/ESP32%20WiFi%20errata/). No vendor document retrieved for this guide names the ESP32 or ESP8266 specifically; ESP-named reports are all community reports.

The diagnostic sketch was compiled for the ESP32, ESP32-S3, ESP32-C3 and ESP32-C6 against arduino-esp32 3.3.12. It has **not** been run against each access-point setting described here. Apart from the DTIM result in [4](#4-power-save-dtim-and-u-apsd) and the UniFi SSID-change result in [6](#6-automatic-channel-changes), both tagged (t), the symptom mappings come from the sources cited, not from a test bench.

## What the ESP32 radio can and cannot do

| Chip | Bands | 802.11 | Widest channel | WiFi 6 |
|---|---|---|---|---|
| ESP32, S2, S3, C3 | 2.4 GHz | b/g/n | 40 MHz (HT40) | no |
| ESP32-C2 | 2.4 GHz | b/g/n | 20 MHz only | no |
| ESP32-C6, C61 | 2.4 GHz | b/g/n/ax | 40 MHz in 11n; **11ax is 20 MHz only** | OFDMA, BSS colour, iTWT |
| ESP32-C5 | 2.4 or 5 GHz (one at a time) | a/b/g/n/ac/ax | 40 MHz in 11n; 11ac/11ax 20 MHz only | OFDMA, BSS colour, iTWT, bTWT |

All are single-stream (1T1R). Sources: Espressif datasheets and the per-chip WiFi driver guides; see the [Espressif notes](../research_notes/ESP32%20WiFi%20errata/espressif_capabilities_and_failure_modes.md#1-per-chip-radio-capabilities) for versions (h).

What arduino-esp32 3.3.12 actually configures when you call `WiFi.begin(ssid, pass)` (b), from [STA.cpp#L394-L412](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/STA.cpp#L394-L412):

| Setting | Arduino default | Consequence |
|---|---|---|
| Minimum security (`threshold.authmode`) | WPA2-PSK ([STA.cpp#L239](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/STA.cpp#L239)) | A WPA/TKIP-only network fails with reason 211 unless you call `WiFi.setMinSecurity(WIFI_AUTH_WPA_PSK)`. |
| PMF | optional (`pmf_cfg.capable = true`, `required = false`) | Joins networks with PMF optional *or* required. |
| WPA3 | enabled in the prebuilt libraries; a transition-mode AP is joined with WPA3 (h) | See [Security mode and PMF](#1-security-mode-and-pmf). |
| SAE H2E (`sae_pwe_h2e`) | 0 (left zeroed) | On ESP-IDF ≤ 5.5.2, 0 means hunt-and-peck only, so H2E-only WPA3 networks fail. Fixed in IDF 5.5.3 and later ([advisory AR2026-003](https://documentation.espressif.com/AR2026-003_OTA_Bug_Advisory_for_WPA3-SAE_H2E_Configuration_Issues_in_ESP-IDF_EN.html), 2026-04-29) (h). Check `versions.txt` in your installed `framework-arduinoespressif32-libs` package. |
| Scan method | `WIFI_FAST_SCAN` ([STA.cpp#L239](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/STA.cpp#L239)) | The scan "will end after find SSID match AP", so the station joins the first matching BSSID it hears, not the strongest (b). The sort method only applies to an all-channel scan. See [Mesh and multi-AP networks](#3-mesh-and-multi-ap-networks). |
| 802.11k/v/r, MBO | never enabled by Arduino; compiled into the prebuilt libraries only for the ESP32-C3 | The ESP does not roam on its own. It reconnects. |
| Power save | `WIFI_PS_MIN_MODEM` (S2: `WIFI_PS_NONE`) ([WiFiGeneric.cpp#L385-L389](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/WiFiGeneric.cpp#L385-L389)) | The station wakes every DTIM beacon (DTIM × 102.4 ms) to receive buffered traffic (h). |
| Country | IDF default `"01"`: channels 1–11 active, 12–14 passive; follows the AP's country element when connected (h) | A hidden SSID on channel 12 or 13 cannot be found. |
| WiFi driver log level | ERROR only (`CONFIG_LOG_MAXIMUM_LEVEL 1` in every prebuilt `sdkconfig.h`) | The driver's `wifi:` state and `bcn_timeout` lines are not printed in an Arduino build. Use the events and APIs in the [symptoms section](#reading-the-symptoms-what-the-esp32-can-tell-you) instead. |

## Errata: settings to change on the access point

Each item gives **What** to set, **Why** it matters to an ESP32, **Vendor names** for the setting, and **Symptoms** on the ESP side. The order is by strength of evidence.

### 1. Security mode and PMF

**What.** Use WPA2-PSK with AES (CCMP) on the SSID your ESP32 devices join. Set Protected Management Frames (PMF, 802.11w) to optional or off. Avoid WPA3-only, and use WPA2/WPA3 transition mode only if you've tested it with your devices. Never use TKIP or "WPA/WPA2 mixed". WiFi 7 MLO SSIDs force WPA3, so give ESP32 devices a separate non-MLO SSID.

**Why.**
- The ESP32 supports WPA3, but security mismatches all surface as a small set of "no compatible AP" reason codes, and Arduino stops retrying after the first attempt for most of them (b) ([STA.cpp#L66-L93](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/STA.cpp#L66-L93)).
- Espressif lists the causes of reason **210** `NO_AP_FOUND_W_COMPATIBLE_SECURITY` (h) ([ESP-IDF WiFi driver, reason codes](https://docs.espressif.com/projects/esp-idf/en/release-v5.5/esp32/api-guides/wifi.html)):
  - PMF required on one side but not the other;
  - an H2E-only AP against a hunt-and-peck station (the AR2026-003 bug above);
  - H2E disabled on the station while the AP is WPA3-EXT-PSK, which requires H2E (again the Arduino `sae_pwe_h2e = 0` case on IDF ≤ 5.5.2);
  - SAE-PK configured on the station but not supported by the AP;
  - OWE-only networks;
  - an invalid RSNXE.
- An AP that sets the WPA3 "transition disable" bit gives reason **211** ([esp-idf#13542](https://github.com/espressif/esp-idf/issues/13542)) (h), but only if the firmware opted in by setting `transition_disable` in `wifi_sta_config_t`. Arduino leaves it at 0, so a stock sketch is not affected (b).
- With PMF in use, a UniFi AP that still holds the station's previous association answers with "Association refused temporarily, comeback time ~1 s". Reconnects then take 10–40 s instead of about 2 s. Espressif confirmed this from captures and added a short delay in IDF ([esp-idf#8192](https://github.com/espressif/esp-idf/issues/8192)) (h).
- Community reports of transition mode failing where WPA2-only works span ESPHome, Shelly and Tuya devices from 2021 to 2024, about 7 independent reports. The failures are strongest on the ESP8266, which has no WPA3 in its Arduino SDK (v) ([esphome/issues#2736](https://github.com/esphome/issues/issues/2736), [#4362](https://github.com/esphome/issues/issues/4362), [esp-at#498](https://github.com/espressif/esp-at/issues/498)).
- Ruckus mixed mode uses two passphrases, one per protocol (d). An ESP32 that picks WPA3 needs the WPA3 one (inference).

**Vendor names.**
- **UniFi:** Security Protocol (default WPA2/WPA3); PMF Optional/Required/Disabled. UniFi's IoT recipe says "WPA3 is not recommended for 2.4GHz networks" and "We recommend you disable PMF". PMF cannot be disabled on WPA2/3 SSIDs (d) ([UniFi: Unable to Connect to WiFi](https://help.ui.com/hc/en-us/articles/23283660456599), 2026-09-23).
- **Cisco 9800:** use WPA2+WPA3 transition "only when necessary"; PMF cannot be disabled in transition mode (d).
- **Meraki:** 802.11w "Enabled" (mixed) can still block some legacy devices (d) ([Meraki 802.11w](https://documentation.meraki.com/Wireless/Design_and_Configure/Architecture_and_Best_Practices/802.11w_Management_Frame_Protection_MFP), 2026-09-16).
- **Ruckus:** WPA2/WPA3 mixed mode with two passphrases (d).
- **Aruba:** WPA3 Transition (d).
- **ASUS:** choosing WPA3 "will forcibly enable" PMF. ASUS recommends WPA2 or the IoT network for older devices (d) ([ASUS FAQ 1042472](https://www.asus.com/us/support/faq/1042472/), 2025-02-04).
- **NETGEAR:** WiFi 7 routers default to WPA2+WPA3; NETGEAR recommends WPA2-PSK [AES] for the Orbi IoT network (d) ([NETGEAR KB 000066695](https://kb.netgear.com/000066695/How-to-resolve-issues-connecting-devices-to-your-NETGEAR-WiFi-7-network), 2025-07-07).
- **eero:** Encryption per band, Standard (WPA2) by default on 2.4/5 GHz. eero says Hybrid and Enhanced "may impact" connecting (d) ([eero: encryption](https://eero.com/support/articles/what-is-wpa3)).
- **Google Nest Wifi:** WPA2 by default. Google warns that transition mode can break legacy devices (d) ([Google: WPA3](https://support.google.com/googlenest/answer/6309220)).
- **MLO (WiFi 7):** forces WPA3 on UniFi, eero and Cisco (d).

**Symptoms.**
- Never connects with reason **210** or **211** while phones join fine.
- Reason **202** `AUTH_FAIL` on a transition SSID, but fine on WPA2-only.
- Connects only after 10–40 s, with repeated attempts, on a PMF-enabled network.
- The connected-AP record shows `authmode` WPA3 or WPA2/WPA3 transition, or a TKIP cipher.

### 2. Band steering and combined SSIDs

**What.** Put ESP32 devices on an SSID that exists only on 2.4 GHz: a dedicated IoT network, a separately named 2.4 GHz SSID, or (where nothing else exists) a guest network with local access allowed. Turn band steering off on that SSID.

**Why.**
- 2.4 GHz-only clients on a combined SSID see the AP steering them toward a band they cannot use. Reported patterns (v), about 10 independent reports:
  - repeated `202 AUTH_FAIL` or `15 4WAY_HANDSHAKE_TIMEOUT` with the correct password ([esp-idf#5935](https://github.com/espressif/esp-idf/issues/5935), [arduino-esp32#2501](https://github.com/espressif/arduino-esp32/issues/2501));
  - success on a second attempt;
  - immediate success once 5 GHz is switched off.

  Much of this evidence predates 2022. Espressif could not reproduce esp-idf#5935. The "fails every second time" pattern in arduino-esp32#2501 belongs to the class Espressif addressed in IDF 4.4 with a short delay between the station's deauth and auth ([esp-idf#8192](https://github.com/espressif/esp-idf/issues/8192)). Expect fewer of these failures on current firmware.
- Meraki documents that band steering hid the SSID from 2.4 GHz beacons on firmware before MR 29.1, so passive-scanning 2.4 GHz-only clients may not join (d) ([Meraki band steering](https://documentation.meraki.com/Wireless/Operate_and_Maintain/User_Guides/Radio_Settings/Band_Steering), 2026-09-17).
- Ruckus band balancing delays probe and authentication responses (d).
- Espressif's own advice for 2.4 GHz-only chips is a router in "multi-frequency mode" (one SSID on both bands). It does not describe behaviour under aggressive steering (h, unverified).

**Vendor names.**
- **UniFi:** Band Steering (on by default; uses BSS transition frames) (d).
- **Cisco:** Band Select.
- **Meraki:** Band steering.
- **Ruckus:** Band Balancing (venue-enabled, mode Basic).
- **Aruba:** Band Steering / ClientMatch.
- **TP-Link, ASUS, NETGEAR:** Smart Connect.

Dedicated IoT SSIDs (d):
- **TP-Link:** "IoT Network" on Archer and Deco. Deco's is WPA2, and TP-Link says to set it up before pairing devices ([TP-Link FAQ 4420](https://www.tp-link.com/us/support/faq/4420/), 2026-07-02).
- **ASUS:** "IoT Network", WPA2-Personal by default ([ASUS FAQ 1054763](https://www.asus.com/us/support/FAQ/1054763), 2025-06-03).
- **NETGEAR Orbi:** "Enable IoT Network", off by default, 2.4+5 GHz until you choose "2.4GHz only" ([NETGEAR KB 000064270](https://kb.netgear.com/000064270/How-do-I-change-the-Internet-of-things-IoT-WiFi-band-on-my-Orbi-WiFi-6E-System)).
- **NETGEAR Nighthawk:** no IoT network; NETGEAR suggests a guest network.

Systems that cannot split bands (d):
- **eero:** "Pause 5 GHz and 6 GHz" for 30 minutes; devices that join stay connected ([eero: frequencies](https://eero.com/support/articles/can-i-set-my-eeros-to-use-the-2-4-5-or-6-ghz-frequency)).
- **Google Nest Wifi:** no pause; join the phone to 2.4 GHz manually during setup ([Google: bands](https://support.google.com/googlenest/answer/6293481)).
- **Xfinity and AT&T gateways:** steering requires one name on all bands (d); temporarily disabling 5 GHz is community advice only.
- **Verizon SON:** WPA2-only; can be turned off (d).
- **BT Smart Hub 2:** cannot split (d).

**Symptoms.**
- 202 or 15 with the right password.
- Works on the second attempt, or after 5 GHz is disabled.
- The scan of the SSID (sketch output) shows several BSSIDs.

### 3. Mesh and multi-AP networks

**What.** Make sure each ESP32 associates with the nearest node and stays there.
- **Firmware first:** call `WiFi.setScanMethod(WIFI_ALL_CHANNEL_SCAN)` and `WiFi.setSortMethod(WIFI_CONNECT_AP_BY_SIGNAL)` before `WiFi.begin()`. Arduino's default fast scan joins the first matching BSSID it hears.
- **Then, on the network side**, best first:
  1. A separate SSID per AP for stationary IoT devices.
  2. Node binding (ASUS AiMesh "Bind"; Deco per-client settings).
  3. Pinning the BSSID in firmware (`WiFi.begin(ssid, pass, channel, bssid)`; see the WiFi guide).

Prefer wired backhaul over wireless where you can.

**Why.**
- An ESP32 station does not roam (802.11k/v/r are off in Arduino). Worse, Arduino's default `WIFI_FAST_SCAN` "will end after find SSID match AP", so it joins the first node it hears, which may be a far one (b) ([STA.cpp#L239](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/STA.cpp#L239), [`wifi_scan_method_t`](https://github.com/espressif/esp-idf/blob/release/v5.5/components/esp_wifi/include/esp_wifi_types_generic.h)). Observed on an ESP32-C6 with fast scan (2026-10-20): it joined a mesh node at −71 dBm while another node of the same SSID was at −57 dBm.
- Community reports describe a mesh-specific signature (v), about 7 reports ([esphome/issues#5509](https://github.com/esphome/issues/issues/5509), [#6202](https://github.com/esphome/issues/issues/6202), [esp-idf#8192](https://github.com/espressif/esp-idf/issues/8192)):
  - a different reason code on each attempt (2, 202, 15 and others);
  - a different BSSID each time;
  - devices stuck on a far node;
  - OTA failing midway.
- Espressif notes that some mesh systems (Netgear Orbi, Google Wifi) answer neighbour-report queries with only the current AP. Espressif's position: "there is nothing ESP devices can do in this case" ([esp-idf#11936](https://github.com/espressif/esp-idf/issues/11936)) (h).
- Not every mesh misbehaves: one report describes a 6-node Deco with about 20 ESP devices working fine (v).

**Vendor names.**
- **ASUS:** AiMesh device binding ("Bind"); if the bound node is weak, the device "can go offline" ([ASUS FAQ 1046957](https://www.asus.com/in/support/faq/1046957/), 2026-03-03) (d).
- **TP-Link Deco:** per-client "Mesh Technology" off for stationary clients ([TP-Link FAQ 3038](https://www.tp-link.com/us/support/faq/3038/)) (d).
- **eero, Google, Orbi:** no per-client binding found in vendor docs.

**Symptoms.**
- The disconnect reason and BSSID change from one attempt to the next.
- RSSI is poor while a nearer node exists. With the default fast scan this can be the firmware, not the mesh.
- The sketch's SSID scan lists several BSSIDs on different channels.

### 4. Power save, DTIM and U-APSD

**What.**
- On the AP: keep the DTIM period at 1–3 and turn U-APSD off on the IoT SSID.
- If the devices use `WiFi.setSleep(WIFI_PS_MAX_MODEM)`: set the DTIM period to 3 on that SSID. Setting the station's `listen_interval` to the AP's DTIM period should also work, but was not tested (inference); `WiFi.begin()` resets it, so it has to be set with `esp_wifi_set_config()` afterwards. At DTIM 1 they miss about two thirds of broadcast and multicast traffic, including mDNS queries (t).
- On mains-powered ESP32s: also consider `WiFi.setSleep(false)` (`WIFI_PS_NONE`). That is a firmware change, not an AP setting, but it is the most reliable fix reported, and on the bench it removed the ping loss and cut downlink delay about fifteenfold on every chip (t). With Bluetooth active, turning modem sleep off is reported to degrade WiFi/BLE coexistence (v); test before combining them.

**Why.**
- In the default `WIFI_PS_MIN_MODEM`, the ESP32 wakes at each DTIM beacon to collect buffered broadcast and unicast traffic. Downlink latency "may be the same as the DTIM cycle" (h) ([ESP-IDF station sleep](https://docs.espressif.com/projects/esp-idf/en/release-v5.5/esp32/api-guides/wifi.html)).
- When an AP's buffering or traffic-indication handling misbehaves, the station looks connected but traffic *to* it stalls. Community reports, about 8 from 2019 to 2026 (v):
  - ping loss of 70–95 % with replies 0.5–3 s late;
  - unanswered ARP;
  - Home Assistant "unavailable" flapping and failing OTA;
  - sometimes reason 200 beacon timeout.

  Sources: [Tasmota#7098](https://github.com/arendst/Tasmota/issues/7098), [Tasmota#5469](https://github.com/arendst/Tasmota/issues/5469), [esp-idf#11615](https://github.com/espressif/esp-idf/issues/11615), and a [2026-10-12 Home Assistant analysis](https://community.home-assistant.io/t/why-power-save-mode-can-lead-to-slow-or-flaky-esphome-devices-with-some-mediatek-based-aps/1028573). That analysis blames a MediaTek traffic-indication bug on some UniFi APs; it is a single source.
- An open, unreproduced report says an ESP32-C6 loses broadcast frames under power save. A later comment, made with power save off, says it misses group frames the AP sends back to back after a DTIM beacon, breaking broadcast DHCP. Espressif could not reproduce it and asked for captures ([esp-idf#16096](https://github.com/espressif/esp-idf/issues/16096), open) (v).
- `WIFI_PS_MAX_MODEM` wakes for a beacon every `listen_interval` beacons, not every DTIM (b) ([esp_wifi_types_generic.h](https://github.com/espressif/esp-idf/blob/release/v5.5/components/esp_wifi/include/esp_wifi_types_generic.h), `wifi_ps_type_t`). Arduino never sets `listen_interval`: `WiFi.begin()` zeroes the whole station config ([STA.cpp#L397](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/STA.cpp#L397)), and 0 means the IDF default of 3 beacons (b). `WiFi.setSleep(WIFI_PS_MAX_MODEM)` only changes the mode ([WiFiGeneric.cpp#L779](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/WiFiGeneric.cpp#L779)). An AP sends buffered broadcast and multicast frames right after each DTIM beacon, so at DTIM 1 a station that hears one beacon in three also hears about one burst in three.
- Measured (t), 2026-10-24: all nine boards ran `WIFI_PS_MAX_MODEM` on the same 2.4 GHz SSID for 60 min at DTIM 1, then 60 min at DTIM 3, with nothing else changed.
  - **DTIM 1:** every board received 34–37 % of about 715 broadcasts and the same share of multicasts; mDNS queries were answered 22–50 % of the time.
  - **DTIM 3:** every board received 99 % (5–8 missed, the same as `WIFI_PS_MIN_MODEM`); mDNS was answered 92–100 % of the time.
  - All chips behaved alike. Neither setting caused disconnects, and unicast hardly changed (gateway ping loss 18.5–25.5 % against 17.0–21.3 % on a radio with 25 clients).
  - In earlier runs on 5 GHz, where UniFi's default DTIM is 3, an ESP32-C5 in `WIFI_PS_MAX_MODEM` lost almost nothing, while the same chip at DTIM 1 on 2.4 GHz lost two thirds.
- Measured (t), 2026-10-25: ten boards on one 2.4 GHz SSID (DTIM 1, 26–27 clients on the radio). Half ran `WIFI_PS_NONE` and half the default `WIFI_PS_MIN_MODEM` for 60 min, then they swapped, so every board ran both modes and each hour had five boards in each.
  - **Gateway ping loss** (1 s timeout): 11–21 % in `WIFI_PS_MIN_MODEM`, 0–1.2 % in `WIFI_PS_NONE`.
  - **Pings to the board:** 95th percentile 489–676 ms against 33–46 ms (median about 94 ms against 9 ms). Loss was 0.1–1.0 % either way: with power save the replies were late, not lost.
  - **Broadcast and multicast:** 65–93 of about 720 each missed, against 1–31; mDNS answered 88–95 % of the time, against 92–100 %.
  - Every board and every chip moved the same way. Neither mode caused a disconnect. Three later runs of 35–48 min in `WIFI_PS_NONE` repeated the result. Power draw was not measured.
- The cost of a longer DTIM is shared: every client on the SSID waits up to DTIM × 102.4 ms (about 300 ms at DTIM 3) for broadcast and multicast, and `WIFI_PS_MIN_MODEM` stations wake less often, so unicast to them can wait longer too. That follows from the mechanism; it was not measured here (inference). Keep DTIM 1 when the devices use the default `WIFI_PS_MIN_MODEM`.
- U-APSD: UniFi says "some legacy or non-compliant clients may experience connectivity issues" with it on (d), and shelly.guide (written by Shelly) reports dropped packets on Shelly devices (v).

**Vendor names.**
- **UniFi:** 802.11 DTIM Period; defaults 1 on 2.4 GHz and 3 on 5/6 GHz. UniFi warns that raising it hurts IoT ([UniFi SSID and AP settings](https://help.ui.com/hc/en-us/articles/32065480092951), 2026-10-08); for `WIFI_PS_MAX_MODEM` devices the bench test above found the opposite (t). Also UAPSD (d).
- **Aruba Instant:** DTIM Interval, default 1 (d).
- **Ruckus:** DTIM Interval 1–255 (d).
- **Meraki:** no DTIM setting (d).
- **TP-Link Archer AX73:** DTIM Interval, default 1 (d).
- **ASUS:** DTIM Interval, Enable WMM APSD (Wireless > Professional) ([ASUS FAQ 1011438](https://www.asus.com/us/support/faq/1011438/)) (d).

**Symptoms.**
- The router shows the device associated with good RSSI, but pings to it are lossy and slow, and the problem goes away with `WiFi.setSleep(false)` (t).
- Occasional reason 200 `BEACON_TIMEOUT` and `WIFI_EVENT_STA_BEACON_TIMEOUT` counts in the sketch.
- With `WIFI_PS_MAX_MODEM`: unicast works, but `.local` names resolve only now and then, and broadcast or multicast messages arrive about one time in three. The cause is DTIM 1 against the default listen interval of 3 (t).

### 5. Multicast, mDNS and client isolation

**What.** On the IoT SSID:
- turn off multicast-to-unicast conversion ("multicast enhancement");
- turn off multicast/broadcast filtering;
- turn off proxy ARP;
- turn off client isolation.

If IoT devices live on their own VLAN, forward mDNS (UDP 5353, 224.0.0.251) to the Home Assistant/ESPHome host with the gateway's mDNS proxy or reflector. Be careful with IGMP snooping that drops unregistered multicast.

**Why.**
- ESPHome discovery and the dashboard's online state depend on mDNS: "Anything that stops multicast reaching ESPHome breaks it" ([ESPHome FAQ](https://esphome.io/guides/faq/)) (v).
- The most-reported pattern, about 8 reports including a 147-comment thread ([esphome/issues#6311](https://github.com/esphome/issues/issues/6311)) (v):
  - `.local` names stop resolving minutes after boot;
  - the device stays pingable and usable in Home Assistant;
  - an AP reboot fixes it for a while.

  The causes split between AP multicast handling (UniFi Multicast Enhancement, IGMP snooping pruning, older UniFi 7.x firmware) and ESP-side mDNS stack bugs that were later fixed.
- Client isolation blocks local discovery and control from the start, while cloud access still works (d, v).
- Field advice on IGMP snooping conflicts: shelly.guide says avoid it, while some Tasmota users enable it (v). Treat it as something to toggle when bisecting.

**Vendor names.**
- **UniFi** (d):
  - Multicast Enhancement (also labelled "Multicast to Unicast"): "Some smart home devices may require it to be disabled".
  - Multicast and Broadcast Control: blocks cross-AP discovery and needs the DHCP server's MAC allowed.
  - Proxy ARP; Client Device Isolation.
  - mDNS Proxy on the gateway ([UniFi mDNS proxy](https://help.ui.com/hc/en-us/articles/12648701398807)).
- **Meraki:** Wireless Multicast to Unicast Conversion (on by default, but not applied to mDNS), Proxy ARP (on), Layer 2 LAN isolation, Bonjour Forwarding (d).
- **Aruba Instant** (Central On-Premises 2.5.2 documentation): Broadcast filtering, default "ARP" mode. By Aruba's documented exception list this drops wired-to-wireless mDNS (inference). AOS 10 reportedly defaults it off. Also Dynamic Multicast Optimization, Deny inter user bridging, AirGroup (d).
- **Ruckus:** Directed MC/BC Threshold, Multicast Filter, Proxy ARP (off), Client Isolation (off) (d).
- **Cisco:** `ipv4 arp-proxy` (recommended by Cisco), Peer-to-peer blocking, mDNS gateway (d).
- **TP-Link:** AP Isolation; Deco Device Isolation (keep off for HomeKit/Google Home discovery) (d).
- **ASUS:** Enabled IGMP Snooping, Multicast Rate, Set IP Isolated (d).
- **Google** (for its own Nest devices on any router): multicast on, wireless isolation off ([Google Nest network requirements](https://support.google.com/googlehome/answer/9240155)) (d).

**Symptoms.**
- Reachable by IP but `.local` fails, or the ESPHome dashboard shows "offline" while Home Assistant still works.
- Never discoverable locally although online. That points to isolation.
- No disconnect reason code is involved; this is a layer-3 symptom.

### 6. Automatic channel changes

**What.** Pin the 2.4 GHz channel (1, 6 or 11) on the IoT radio. Otherwise, schedule automatic channel optimisation for quiet hours or limit how often it runs.

**Why.**
- Meraki: "Many clients do not support CSA on the 2.4 GHz band, which means those clients will disconnect and must re-associate" (d) ([Meraki troubleshooting](https://documentation.meraki.com/Wireless/Troubleshooting_and_Support/Troubleshooting/Wireless_Issue_Resolution_Guide), 2026-10-02).
- Ruckus recommends disabling ChannelFly on 2.4 GHz when clients lack 802.11h ([SmartZone 5.1](https://docs.ruckuswireless.com/smartzone/5.1/sz100-vsze-administrator-guide/GUID-A4D634D2-1CB4-4D80-A16D-80BB64AD7005.html)) (d).
- Aruba ArubaOS 8.3 shipped CSA off by default (archived documentation, read via a search extract) (d).
- Cisco DCA runs every 10 minutes by default, and Cisco recommends 4–6 hours ([Cisco 9800 best practices](https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/guide-c07-743627.html), 2026-09-04) (d).
- Espressif documents following an AP's channel switch announcement only for the ESP32-C5 on 5 GHz DFS channels. On the 2.4 GHz chips it is **unverified**. Without CSA, the station loses beacons and disconnects with reason 200 (inference). On a UniFi U6 Lite no 2.4 GHz board followed a channel change (measured below, (t)); whether that AP sends CSA was not checked.
- One open report: an AP flipping between 40 and 20 MHz left an ESP32-S3 connected but unreachable. Espressif has not confirmed it ([esp-idf#14087](https://github.com/espressif/esp-idf/issues/14087), open) (v).
- Community reports describe disconnect clusters at a fixed clock time when nightly optimisation runs (v, anecdote to moderate).

**Vendor names.**
- **UniFi:** Channel AI. UniFi calls it "non-disruptive" without explaining how ([UniFi Channel AI](https://help.ui.com/hc/en-us/articles/37367741854743)). Separately, a Full Airtime Scan comes "at the cost of kicking all active clients on that radio" ([UniFi: Maximizing Wireless Speeds](https://help.ui.com/hc/en-us/articles/360012947634)) (d).
  - Measured (t), 2026-10-25: **adding an SSID on the UniFi controller took a U6 Lite's 2.4 GHz radio off the air**, even though no device used the new SSID. This happened in 3 of 3 tries, with ESP32-family boards on two SSIDs of that radio (ESP32, S2, S3, C3, C5, C6).
    - About 5 s after the change, every board stopped receiving traffic at once. Most then logged reason 200 `BEACON_TIMEOUT` and two reason 201 `NO_AP_FOUND` (about 20 s with no beacons), and rejoined after 24–47 s. A few stayed associated and simply received nothing for that time.
    - On the first rejoin, one C6 was refused: reason 49 `INVALID_PMKID` on the WPA2/WPA3 transition SSID in one try, and reason 4 in another. The next attempt worked.
    - Removing the unused SSID caused nothing, in one try.
    - Boards on a UniFi Dream Router 7 (2.4 GHz, same controller) saw no gap during any of these changes.
    - Firmware: U6 Lite 6.7.57, Dream Router 7 5.1.33. Other UniFi models and firmware are untested, and the 5 GHz radio was not measured during a change.
    - Inference: the U6 Lite re-provisions its radio to apply the change. Treat any WLAN change on such an AP as a ~30–45 s outage for its 2.4 GHz clients, and make it in quiet hours.
  - Measured (t), 2026-10-25: **a channel change on the same U6 Lite dropped every ESP32 on the radio at the same instant.** Two changes (1 → 11, then 11 → 6) were made with ten boards on its 2.4 GHz radio.
    - Each time all ten logged reason 200 `BEACON_TIMEOUT` within 0.1 s of each other, 13–15 s after the change was saved. None followed the AP to the new channel.
    - They had an IP again 3.5–5.4 s later (one C5 took 12.7–14 s because DHCP was slow), so each board lost 14–26 s of traffic. Every first rejoin worked.
  - Measured (t), 2026-10-25: **UniFi's IoT channel lock** (a WLAN setting; API field `iot_channel_lock`, UI label not checked) **blocks channel changes on the radio that serves that WLAN.** A manual channel change through the controller's API was refused with `RadioChannelLockedByIot`. That it also stops automatic changes is inferred from its purpose, not tested. Either way it pins the channel, which is what this section recommends.
    - Turning the lock off also reset the radio's channel setting to auto, and the AP moved to another channel within 30 s. Pick a fixed channel again after turning it off. Turning it back on changed only the lock.
- **Cisco:** DCA.
- **Meraki:** AutoChannel / AI-RRM, with "Busy hour".
- **Ruckus:** ChannelFly or Background Scanning.
- **Aruba:** ARM / AirMatch.
- **TP-Link:** Channel Auto.
- **BT:** Smart Wireless.

**Symptoms.**
- `WIFI_EVENT_HOME_CHANNEL_CHANGE` while connected (printed by the sketch). The event also fires while the station tunes to the AP's channel during a connection, so changes before the link is up mean nothing (observed on an ESP32-C6, 2026-10-20).
- Reason 200 disconnects clustered at the same clock time, or on every ESP32 of one radio within a fraction of a second (t).
- Problems that start after a channel change and clear after an AP reboot.

### 7. Channel width

**What.** 20 MHz on 2.4 GHz.

**Why.**
- It is universal vendor advice:
  - UniFi: "The 2.4 GHz radio should remain on 20 MHz" (d).
  - TP-Link's Tapo IoT recipe: "channel to 1, 6, or 11; bandwidth to 20 MHz; and encryption method to WPA2" ([TP-Link FAQ 2615](https://www.tp-link.com/us/support/faq/2615/), 2026-09-04) (d).
  - Cisco: wide channels are not practical on 2.4 GHz (d).
  - Aruba: 40 MHz only "if AP density is low" (d).
- An ESP32-C6 behind a 40 MHz AP drops from WiFi 6 to 802.11n, because its 11ax mode is 20 MHz only (h) ([ESP FAQ](https://docs.espressif.com/projects/esp-faq/en/latest/software-framework/wifi.html)).
- An AP switching between HT40 and HT20 has one open, unconfirmed failure report (item 6).
- The direct field evidence that 40 MHz *causes* ESP32 drops is mixed: one thread has as many failures as successes, plus a retraction ([esphome/issues#1237](https://github.com/esphome/issues/issues/1237)) (v). Treat 20 MHz as cheap hygiene, not a diagnosed cause.

**Vendor names.**
- **NETGEAR:** "Enable 20/40 MHz Coexistence" (on by default; falls back to 20 MHz near other networks) ([NETGEAR KB 30228](https://kb.netgear.com/app/answers/detail/a_id/30228)) (d).
- **ASUS:** channel bandwidth is automatic by default (d).
- **Meraki:** 2.4 GHz width is not configurable (d).

**Symptoms.**
- The sketch's AP records show `40MHz(2nd above)` or `40MHz(2nd below)` for an access point using 40 MHz.
- On a C6, the negotiated mode is `11n HT40` instead of `11ax HE20`.

### 8. Client steering and minimum-RSSI kicking

**What.** Turn off minimum-RSSI disconnects, roaming assistants and sticky-client steering on the IoT SSID or radio.

**Why.**
- These features deliberately disconnect weak clients so they roam. An ESP32 has nowhere better to go and reconnects to the same AP.
- UniFi: "some devices may refuse to connect to an AP from which they have been kicked multiple times" (d).
- ASUS's Roaming assistant disconnects clients below −70 dBm by default ([ASUS FAQ 1036730](https://www.asus.com/us/support/faq/1036730/), 2025-09-18) (d).
- Aruba ClientMatch falls back to deauthentication for clients that ignore steering (d).
- An AP that steers with a BSS Transition Management disassociation produces reason **12** `BSS_TRANSITION_DISASSOC` (h).
- No ESP-specific field log was found for minimum-RSSI kicks; reports are anecdotes (v).

**Vendor names.**
- **UniFi:** Minimum RSSI, Interference Blocker, Roaming Assistant.
- **Cisco:** Optimized Roaming (Cisco recommends disabled).
- **Meraki:** RX-SOP, Client balancing.
- **Ruckus:** Sticky Client Steering, Join RSSI Threshold.
- **Aruba:** ClientMatch, Min RSSI for auth request.
- **ASUS:** Roaming assistant.
- **eero:** Client steering.
- **TP-Link Deco:** Mesh Technology.

**Symptoms.**
- Disconnect reason 3 or 12 (sent by the AP) while RSSI sits near the threshold, followed by a reconnect to the same BSSID.
- The core does not auto-reconnect after reason 8 or 12, so the reconnect only happens if your firmware retries (the WiFi guide's loop timer does) (b).
- The sketch's `RSSI fell below` events just before.

### 9. Fast roaming (802.11r/k/v)

**What.** Turn off 802.11r (Fast Roaming / FT), and preferably 802.11k and 802.11v (BSS Transition), on the IoT SSID.

**Why.**
- Arduino never enables the ESP32's 802.11k/v/r support, so it gains nothing from them (b).
- Some vendors say legacy clients mis-handle the extra beacon information (d):
  - TP-Link: some clients "couldn't recognize the 802.11r related information in the Beacon frames broadcast by Deco" ([TP-Link FAQ 3039](https://www.tp-link.com/us/support/faq/3039/), 2021-04-12).
  - Cisco: "802.11k may cause problems on some legacy devices that react incorrectly to unknown information elements".
  - UniFi's IoT recipe turns off BSS Transition and Fast Roaming.
- No clean field report shows a plain Arduino ESP32 failing *only* because the AP advertises 802.11r (v).
- An IDF bug where a station *with* FT enabled failed against a TP-Link 802.11r SSID with reason 211 was fixed in IDF 5.3 ([esp-idf#13849](https://github.com/espressif/esp-idf/issues/13849)) (h).

Treat this as precautionary.

**Vendor names.**
- **UniFi:** Fast Roaming, BSS Transition (on by default).
- **Cisco:** Fast Transition (Adaptive), 802.11k neighbor list, BSS Transition.
- **Meraki:** 802.11r (off), 802.11k (on), BSS-TM.
- **Ruckus:** 802.11r FT, 802.11k neighbor reports.
- **Aruba:** 802.11r/k/v.
- **TP-Link Deco:** Fast Roaming.

**Symptoms.**
- Association failures that clear when the feature is turned off.
- Reason 12 if the AP uses BSS transition with disassociation.

### 10. WiFi 6 and WiFi 7 features

**What.** On the IoT SSID or 2.4 GHz radio, turn off:
- 802.11ax-only or WiFi 6/7 "mode";
- OFDMA on 2.4 GHz;
- Target Wake Time;
- Agile Multiband;
- MLO.

**Why.**
- ASUS's official IoT FAQ says to turn off "802.11ax / WiFi 6 mode", "Wi-Fi Agile Multiband", "Target Wake Time" and PMF, and to turn off Smart Connect (d) ([ASUS FAQ 1042475](https://www.asus.com/us/support/FAQ/1042475), 2024-07-22). ASUS's stated reason: when "802.11ax-only OFDMA conversations are occurring, RTS/CTS mechanisms will be used to defer legacy transmissions".
- Tasmota's FAQ reports devices that fail with OFDMA on 2.4 GHz (v) ([Tasmota FAQ](https://tasmota.github.io/docs/FAQ/)).
- The ESP32, S2, S3, C2 and C3 have no 802.11ax, so they cannot join an ax-only BSS at all (h, by capability).
- The strongest field pattern is the ESP8266 on WiFi 6 routers, where the router deauthenticates it right after association and forcing 802.11g fixes it (v, about 7 reports). For ESP32-class chips the evidence is vendor advice plus a few anecdotes.
- MLO forces WPA3 (item 1).
- iTWT bugs on the ESP32-C6/C5 matter only if your firmware negotiates TWT (h).

**Vendor names.**
- **ASUS:** 802.11ax / WiFi 6 mode, WiFi 7 mode, Enable MLO (on by default on BE routers), Target Wake Time, OFDMA/802.11ax MU-MIMO, Wi-Fi Agile Multiband.
- **NETGEAR:** Enable AX (on by default).
- **TP-Link Archer AX73:** OFDMA and TWT (both off by default).
- **UniFi:** Multi-Link Operation.
- **eero:** Multi-link operation; Legacy Mode is for older laptop drivers, not IoT.

**Symptoms.**
- Never connects on an ax-only network (non-ax chips).
- Drops with no clear reason code, with the router logging a deauthentication right after association.
- On a C6, compare the negotiated mode with the AP's `phy_11ax` flag.

### 11. Minimum data rates

**What.** Leave minimum or basic rates at the default, or at most 12 Mbps on the IoT SSID. If you have ESP32-C6 devices, be cautious about disabling 802.11b rates: one open report suggests the C6 handles it badly.

**Why.**
- Raising the minimum rate shrinks usable range for a 1x1 client and can block association at the edge:
  - UniFi: it "can also block legacy or low-speed IoT devices" (d).
  - shelly.guide: "Do not set it higher than 12 Mbps" (v).
- One open report with no Espressif reply yet: an ESP32-C6 still transmits some 802.11b frames even when told not to, and can sit at 1 Mbps uplink for 45–54 minutes against an AP with a 12 Mbps minimum ([esp-idf#19164](https://github.com/espressif/esp-idf/issues/19164), opened 2026-10-01) (v).
- An ESP32 has been reported ignoring an AP's 24 Mbps minimum and falling to 6 Mbps ([esphome/issues#6764](https://github.com/esphome/issues/issues/6764)) (v).
- A UniFi thread where a fixed 11–12 Mbps minimum fixed ESP32 drop-outs is split: 3 confirmed, the rest mixed or disputed (v).

**Vendor names.**
- **UniFi:** Minimum Data Rate Control.
- **Cisco:** per-band data rates (Cisco recommends a 12 Mbps lowest mandatory rate).
- **Meraki:** Minimum bitrate (built-in profiles use 12 or 24).
- **Ruckus:** BSS Min Rate, OFDM only.
- **Aruba:** basic/transmit rates.

**Symptoms.**
- Association failures at the edge of coverage.
- The connected-AP record lacks `b` in its PHY flags (`phy_11b` = 0). How the driver derives this flag is undocumented, so treating it as "11b rates disabled" is an inference.

### 12. Group key rekey interval

**What.** Keep the group key rekey interval at the vendor default or longer (an hour or more). Don't shorten it on IoT SSIDs.

**Why.**
- Espressif traced disconnects to a station in power save sleeping through the AP's group-key handshake. Their workarounds: a longer or disabled rekey interval, or power save off ([esp-idf#8236](https://github.com/espressif/esp-idf/issues/8236), [esp-idf#7182](https://github.com/espressif/esp-idf/issues/7182), which matched a Cisco AP's interval) (h). The fix was backported to IDF 4.3/4.4.
- Field evidence is a single confounded report (v).

**Vendor names.**
- **UniFi:** Group Rekey Interval. UniFi recommends keeping the default; its IoT recipe says off (d).
- **TP-Link Archer AX73:** Group Key Update Period (default 0, never).
- **Ruckus:** GTK Rekey.
- **Cisco:** EAP broadcast key interval.

**Symptoms.**
- Reason 16 `GROUP_KEY_UPDATE_TIMEOUT` or 14 `MIC_FAILURE`.
- Disconnects whose uptime matches the rekey interval (the sketch prints "link was up N s" at each disconnect).

### 13. Hidden SSIDs, channels 12–14 and country

**What.** Don't hide the IoT SSID. Use channels 1–11 unless you also set the ESP's country.

**Why.**
- With the IDF default country, channels 12–13 are scanned passively. A hidden AP sends no SSID in its beacons, so "the ESP end product can not scan the router". Channel 14 cannot be joined by default (h) ([ESP FAQ](https://docs.espressif.com/projects/esp-faq/en/latest/software-framework/wifi.html); [esp-idf#18307](https://github.com/espressif/esp-idf/issues/18307)).
- Hidden SSIDs in multi-AP networks also defeat best-AP selection (v).

**Vendor names.**
- **UniFi:** Hide WiFi Name (off in the IoT recipe).
- **Ruckus:** Hide SSID (off by default).
- **Cisco, Meraki, Aruba:** broadcast SSID / Hide SSID.

**Symptoms.**
- Reason 201 `NO_AP_FOUND` on every attempt while phones see the network. ESPHome logs this as "Probe Request Unsuccessful".
- The sketch shows `channel 12-14` or a blank country code.

### 14. DHCP, lease times and client limits

**What.**
- Give ESP32 devices DHCP reservations, or static addresses outside the pool.
- Keep lease times of at least 2 hours; Google's requirement for its own smart-home devices ([Google Nest network requirements](https://support.google.com/googlehome/answer/9240155)) (d).
- Know your router's client limit: some ISP routers cap WiFi clients near ten (v, shelly.guide).

**Why.**
- Recurring drops at a fixed period are reported on some ASUS and Fritz!Box setups (v, about 7 reports), for example exactly 3 h 20 min ([esphome/issues#1196](https://github.com/esphome/issues/issues/1196)), as are routers that list a client that cannot be pinged. A device-side static IP fixed them. The mechanism (lease renewal timing or stale router ARP/lease tables) is not established.
- For clients that "may go to sleep frequently", Cisco suggests "increasing the idle time out to 3600 seconds" (d). Cisco's site blocks automated download, so its wording was taken from the fetched page and a search extract.
- Aruba Instant's default inactivity timeout is 1000 s (d).
- The ESP32 sends keep-alive null frames, so idle-timeout kicks should be rare (h).

**Symptoms.**
- `LOST_IP` events or disconnects at a fixed period (the lease time, or half of it).
- Reason 4 `DISASSOC_DUE_TO_INACTIVITY` at a fixed idle time.
- Reason 5 `ASSOC_TOOMANY` when the AP is full.
- New devices cannot join while old ones stay up.

### Not worth changing without evidence

Turning off **airtime fairness**, **beamforming** and **MU-MIMO** is common advice, but no ESP-specific symptom or mechanism was found (v, anecdotes only). TP-Link's Deco FAQ does say to turn off Beamforming if a device "disconnects or times out frequently" (d). Change these only one at a time, while bisecting, and change them back if nothing improves.

## Reading the symptoms: what the ESP32 can tell you

### Rule out the device first

Reason 2 `AUTH_EXPIRE` on every network, especially from ESP32-C3 "SuperMini" or S2-mini clone boards, is usually poor RF or power on the board, not an AP setting. A 31-comment ESPHome thread was closed as a hardware fault ([esphome/issues#4893](https://github.com/esphome/issues/issues/4893)), sometimes worked around by lowering transmit power (v). Compare RSSI and behaviour with a known-good board before you change the access point.

### What you can read, and how

| Indicator | How to read it in an Arduino sketch | What it tells you |
|---|---|---|
| Disconnect reason, RSSI, BSSID | `WiFi.onEvent()`, `ARDUINO_EVENT_WIFI_STA_DISCONNECTED`, `info.wifi_sta_disconnected.reason` / `.rssi` / `.bssid` (b) | The reason code, and whether RSSI was fine and the BSSID stable |
| Reason name | `WiFi.STA.disconnectReasonName()`. It returns an empty string above 208, so print the number too (b). | — |
| Connected AP record | `esp_wifi_sta_get_ap_info(&wifi_ap_record_t)`: `primary`, `second`, `authmode`, `pairwise_cipher`, `group_cipher`, `phy_11b/g/n/ax`, `country`, `bandwidth` (b) | Channel and width, security mode, TKIP, 11b disabled, ax, country element |
| Negotiated link | `esp_wifi_sta_get_negotiated_phymode()`. Compare against enum names (`WIFI_PHY_MODE_HT40` and so on), not numbers, because the enum gained entries (h). | HT20 vs HT40; on a C6, 11ax vs 11n |
| Every BSSID of the SSID | `WiFi.scanNetworks(false, false, false, 300, 0, ssid)` then `WiFi.getScanInfoByIndex(i)`, which returns the raw `wifi_ap_record_t` (b) | Mesh nodes, band-steered radios, mixed security across APs |
| Beacon loss | IDF event `WIFI_EVENT_STA_BEACON_TIMEOUT`, registered with `esp_event_handler_register()` (Arduino does not forward it) (b) | Power-save buffering trouble, RF, or a channel move |
| Low RSSI | `esp_wifi_set_rssi_threshold()` plus `WIFI_EVENT_STA_BSS_RSSI_LOW`. One-shot: re-arm it after each event (b). | Whether kicks happen near a threshold |
| AP channel change | IDF event `WIFI_EVENT_HOME_CHANNEL_CHANGE` with old and new channel and secondary channel (b). It also fires while the station tunes to the AP's channel during a connection, so count it only while connected. | Automatic channel optimisation, HT40↔HT20 flips |
| AP security change | `ARDUINO_EVENT_WIFI_STA_AUTHMODE_CHANGE` (b) | The AP changed its security while connected |
| Lost IP | `ARDUINO_EVENT_WIFI_STA_LOST_IP` (b) | DHCP renewal trouble |
| Timing | `millis()` at each disconnect, uptime of each link, connect duration | Fixed periods (rekey, lease, nightly optimisation) and slow PMF reconnects |

Not available in a stock Arduino build (b):
- `WIFI_EVENT_STA_BEACON_OFFSET_UNSTABLE` exists in the headers, but the feature behind it is not enabled in the prebuilt libraries, so it never fires.
- 802.11k neighbour reports work only on the ESP32-C3 prebuilt.
- The WiFi driver's own log lines are compiled at ERROR level.
- `esp_wifi_statis_dump()` links, but whether it prints anything at that log level is unverified.

For anything deeper, Espressif's escalation path is an over-the-air packet capture with Wireshark ([ESP-IDF troubleshooting](https://docs.espressif.com/projects/esp-idf/en/release-v5.5/esp32/api-guides/wifi.html)) (h).

## Symptom → access-point setting

Start with the row that matches what you see, check the listed settings in order, and change one thing at a time.

| What the ESP32 shows | Check on the access point | Strength |
|---|---|---|
| Never connects; reason **210**; phones join fine | Security mode and PMF: WPA3-only, PMF required, H2E-only, OWE-only, SAE-PK. Also check the IDF version for the H2E bug. ([1](#1-security-mode-and-pmf)) | Espressif-documented |
| Never connects; reason **211** | WPA/TKIP-only network vs the Arduino WPA2 minimum; WPA3 "transition disable" if your firmware sets `transition_disable` ([1](#1-security-mode-and-pmf)) | Espressif-documented |
| Reason **202** or **15** with the correct password; works on retry or with 5 GHz off | Band steering / combined SSID ([2](#2-band-steering-and-combined-ssids)); PMF ([1](#1-security-mode-and-pmf)) | Well-supported (v), much of it before IDF 4.4 |
| First connect after a reset fails (202 or 15); an immediate retry works | AP still holds the old association (PMF, some Fritz!Box models). Add a ~1 s retry delay; the WiFi guide's retry timer already covers this. | Well-supported (v), Espressif-confirmed mechanism |
| Connect takes 10–40 s instead of ~2 s | PMF with an AP that keeps the stale association (UniFi) ([1](#1-security-mode-and-pmf)) | Espressif-confirmed |
| Reason and BSSID change on every attempt; poor RSSI although a nearer node exists | Firmware fast scan first, then mesh / multi-AP settings ([3](#3-mesh-and-multi-ap-networks)) | Well-supported (v); fast scan (b) |
| Associated with good RSSI, but pings to the device are slow or lost; fixed by `WiFi.setSleep(false)` | DTIM, U-APSD, AP power-save buffering ([4](#4-power-save-dtim-and-u-apsd)) | Well-supported (v); bench-tested (t) |
| Reason **200** beacon timeouts, beacon-timeout events | Power-save buffering ([4](#4-power-save-dtim-and-u-apsd)); unannounced channel changes ([6](#6-automatic-channel-changes)); RF | Moderate |
| Every ESP32 on one AP radio drops at the same moment (reason 200, sometimes then 201), rejoins within about a minute | A configuration change on the controller, such as an SSID added on UniFi, or a channel change ([6](#6-automatic-channel-changes)) | Bench-tested on one UniFi model |
| `HOME_CHANNEL_CHANGE` events while connected; disconnects at the same clock time each day | Automatic channel optimisation ([6](#6-automatic-channel-changes)) | Vendor-documented |
| `40MHz` in the AP record; C6 negotiates 11n instead of 11ax | Channel width ([7](#7-channel-width)) | C6 fallback Espressif-documented; effect on reliability mixed (v) |
| Firmware uses `WIFI_PS_MAX_MODEM`; `.local` resolves only now and then; about a third of broadcasts and multicasts arrive | DTIM period shorter than the listen interval (default 3) ([4](#4-power-save-dtim-and-u-apsd)) | Bench-tested (t) |
| Reachable by IP but `.local` fails, or the ESPHome dashboard shows offline | Multicast enhancement, multicast filtering, IGMP snooping ([5](#5-multicast-mdns-and-client-isolation)); also update the device firmware | Well-supported pattern, split cause (v) |
| Online with internet access, but never discoverable or controllable locally | Client isolation, guest network, VLAN without mDNS forwarding ([5](#5-multicast-mdns-and-client-isolation)) | Vendor-documented |
| Reason **3** or **12** near an RSSI threshold, then a reconnect to the same AP (only if your firmware retries) | Minimum RSSI, roaming assistant, client steering ([8](#8-client-steering-and-minimum-rssi-kicking)) | Mechanism documented; field anecdotal |
| Reason **16** or **14**; link uptime equals the rekey interval | Group rekey interval ([12](#12-group-key-rekey-interval)) | Espressif-confirmed mechanism |
| Reason **201** while phones see the network | Hidden SSID, channels 12–14 ([13](#13-hidden-ssids-channels-1214-and-country)) | Espressif-documented |
| `LOST_IP`, or drops at a fixed period that matches the lease | DHCP lease and reservations ([14](#14-dhcp-lease-times-and-client-limits)) | Well-supported (v), mechanism unclear |
| Reason **4** at a fixed idle time; reason **5** | Inactivity timeout; client limit ([14](#14-dhcp-lease-times-and-client-limits)) | Anecdote |
| Never joins an "ax only" network (ESP32/S2/S3/C2/C3) | WiFi 6/7-only mode ([10](#10-wifi-6-and-wifi-7-features)) | By capability |
| Reason 2 on every network, weak RSSI compared with a sibling board | **Not an AP setting.** Board RF or power. | Well-supported (v) |

## Reference implementation: diagnostic sketch

The sketch is read-only. It changes nothing on the device or the network. It prints:
- the connected AP's record;
- the negotiated link;
- every BSSID broadcasting the SSID;
- each disconnect with its reason, RSSI, BSSID and link uptime;
- the IDF events the Arduino layer does not forward;
- hints that point to the errata items above.

Hints are leads, not diagnoses. The low-RSSI event is one-shot and fires whenever the average RSSI is below the threshold, so the sketch re-arms it only after RSSI has recovered 3 dB above the threshold; otherwise a cell-edge device would report it continuously. It follows the WiFi guide's conventions:
- credentials in `credentials.h` (kept out of git);
- `persistent(false)` before anything that initialises WiFi;
- `std::atomic` for everything shared between tasks;
- handlers that only record.

The Arduino-event handler prints short lines, which is acceptable for a diagnostic tool on the 4 KB `arduino_events` task. The raw IDF handler runs on the default event-loop task, so it only counts.

Compiled with `-Wall -Wextra` and no warnings for `esp32dev`, `esp32-s3-devkitc-1`, `esp32-c3-devkitm-1` and `esp32-c6-devkitc-1` on pioarduino 55.03.312-1 (arduino-esp32 3.3.12). It has not been run against each access-point setting.

```cpp
// WiFi errata diagnostic sketch -- arduino-esp32 3.3.x (ESP-IDF 5.5). Read-only: it reports what the
// AP negotiated and how the link fails, and prints hints that point to errata items. It changes nothing.
#include <Arduino.h>
#include <WiFi.h>
#include <atomic>
#include "esp_wifi.h"
#include "esp_event.h"
#include "credentials.h"  // #define WIFI_SSID / WIFI_PASS -- keep this file out of git

static const int32_t  RSSI_LOW_DBM = -75;     // WIFI_EVENT_STA_BSS_RSSI_LOW threshold (one-shot, re-armed below)
static const uint32_t SUMMARY_MS   = 60000;   // periodic summary line

static std::atomic<bool>     reportDue{false};
static std::atomic<uint32_t> beaconTimeouts{0}, rssiLowEvents{0}, channelChanges{0};
static std::atomic<int32_t>  lastLowRssi{0};
static std::atomic<uint32_t> lastChannelChange{0};   // packed old_chan | old_snd<<8 | new_chan<<16 | new_snd<<24
static std::atomic<uint32_t> disconnects{0}, linkUpMs{0}, connectStartMs{0};  // arduino_events task + loop
static std::atomic<bool>     linkUp{false};  // set on the arduino_events task, read by the IDF event handler
static bool rssiArmed = false;                       // loop task only

static const char *authName(wifi_auth_mode_t m) {
  switch (m) {
    case WIFI_AUTH_OPEN:          return "OPEN";
    case WIFI_AUTH_WEP:           return "WEP";
    case WIFI_AUTH_WPA_PSK:       return "WPA-PSK (TKIP)";
    case WIFI_AUTH_WPA2_PSK:      return "WPA2-PSK";
    case WIFI_AUTH_WPA_WPA2_PSK:  return "WPA/WPA2-PSK mixed";
    case WIFI_AUTH_WPA3_PSK:      return "WPA3-SAE";
    case WIFI_AUTH_WPA2_WPA3_PSK: return "WPA2/WPA3 transition";
    case WIFI_AUTH_OWE:           return "OWE";
    default:                      return "enterprise/other";
  }
}

static const char *cipherName(wifi_cipher_type_t c) {
  switch (c) {
    case WIFI_CIPHER_TYPE_NONE:      return "none";
    case WIFI_CIPHER_TYPE_TKIP:      return "TKIP";
    case WIFI_CIPHER_TYPE_CCMP:      return "CCMP";
    case WIFI_CIPHER_TYPE_TKIP_CCMP: return "TKIP+CCMP";
    case WIFI_CIPHER_TYPE_GCMP:      return "GCMP";
    case WIFI_CIPHER_TYPE_GCMP256:   return "GCMP-256";
    default:                         return "other";
  }
}

static const char *phyName(wifi_phy_mode_t p) {  // compare enum names, never raw numbers
  switch (p) {
    case WIFI_PHY_MODE_LR:    return "LR";
    case WIFI_PHY_MODE_11B:   return "11b";
    case WIFI_PHY_MODE_11G:   return "11g";
    case WIFI_PHY_MODE_11A:   return "11a";
    case WIFI_PHY_MODE_HT20:  return "11n HT20";
    case WIFI_PHY_MODE_HT40:  return "11n HT40";
    case WIFI_PHY_MODE_HE20:  return "11ax HE20";
    case WIFI_PHY_MODE_VHT20: return "11ac VHT20";
    default:                  return "?";
  }
}

// "20MHz", or "40MHz(2nd above)"/"40MHz(2nd below)": where the second half of an HT40 channel sits.
static const char *widthText(wifi_second_chan_t s) {
  return s == WIFI_SECOND_CHAN_ABOVE ? "40MHz(2nd above)" : s == WIFI_SECOND_CHAN_BELOW ? "40MHz(2nd below)" : "20MHz";
}

static void printRecord(const wifi_ap_record_t &r) {
  Serial.printf("  %02x:%02x:%02x:%02x:%02x:%02x ch %u %s rssi %d | %s, pairwise %s, group %s | phy %s%s%s%s | country '%.2s'\n",
                r.bssid[0], r.bssid[1], r.bssid[2], r.bssid[3], r.bssid[4], r.bssid[5], r.primary, widthText(r.second), r.rssi,
                authName(r.authmode), cipherName(r.pairwise_cipher), cipherName(r.group_cipher), r.phy_11b ? "b" : "",
                r.phy_11g ? "g" : "", r.phy_11n ? "n" : "", r.phy_11ax ? "ax" : "", r.country.cc);
}

// Hints point to sections of the WiFi errata guide. They are leads, not diagnoses.
static void printHints(const wifi_ap_record_t &r, int bssidCount) {
  if (r.second != WIFI_SECOND_CHAN_NONE) Serial.println("  hint: AP uses 40 MHz on 2.4 GHz -> errata 'Channel width'");
  if (r.authmode == WIFI_AUTH_WPA2_WPA3_PSK || r.authmode == WIFI_AUTH_WPA3_PSK)
    Serial.println("  hint: WPA3 or transition mode -> errata 'Security mode and PMF'");
  if (r.pairwise_cipher == WIFI_CIPHER_TYPE_TKIP || r.group_cipher == WIFI_CIPHER_TYPE_TKIP ||
      r.pairwise_cipher == WIFI_CIPHER_TYPE_TKIP_CCMP)
    Serial.println("  hint: TKIP in use -> errata 'Security mode and PMF'");
  if (!r.phy_11b) Serial.println("  hint: AP may have 11b rates disabled (inference) -> errata 'Minimum data rates'");
  if (r.primary >= 12) Serial.println("  hint: channel 12-14 -> errata 'Hidden SSIDs, channels 12-14 and country'");
  if (r.country.cc[0] == 0) Serial.println("  hint: AP sends no country IE (ESP stays on world-safe '01' channels 1-11 active)");
  if (bssidCount > 1) Serial.println("  hint: several BSSIDs share this SSID -> errata 'Mesh and multi-AP' / 'Band steering'");
}

// Raw IDF events the Arduino layer does not forward. Runs on the default event-loop task: record, don't print.
static void onIdfWifiEvent(void *, esp_event_base_t, int32_t id, void *data) {
  if (id == WIFI_EVENT_STA_BEACON_TIMEOUT) {
    beaconTimeouts++;
  } else if (id == WIFI_EVENT_STA_BSS_RSSI_LOW) {
    rssiLowEvents++;
    lastLowRssi = static_cast<wifi_event_bss_rssi_low_t *>(data)->rssi;
  } else if (id == WIFI_EVENT_HOME_CHANNEL_CHANGE && linkUp) {
    // The event also fires while the radio tunes to the AP's channel during a connect: count it only while up.
    auto *c = static_cast<wifi_event_home_channel_change_t *>(data);
    lastChannelChange = c->old_chan | (uint32_t)c->old_snd << 8 | (uint32_t)c->new_chan << 16 | (uint32_t)c->new_snd << 24;
    channelChanges++;  // after the store, so loop() never prints a stale pair
  }
}

// Arduino events run on the arduino_events task (4 KB stack): short prints are fine for a diagnostic tool.
static void onArduinoEvent(WiFiEvent_t event, WiFiEventInfo_t info) {
  uint32_t now = millis();
  if (event == ARDUINO_EVENT_WIFI_STA_DISCONNECTED) {
    const wifi_event_sta_disconnected_t &d = info.wifi_sta_disconnected;
    linkUp = false;
    disconnects++;
    Serial.printf("[%lu s] DISCONNECTED reason %u %s, rssi %d, bssid %02x:%02x:%02x:%02x:%02x:%02x, link was up %lu s\n",
                  (unsigned long)(now / 1000), d.reason, WiFi.STA.disconnectReasonName((wifi_err_reason_t)d.reason), d.rssi,
                  d.bssid[0], d.bssid[1], d.bssid[2], d.bssid[3], d.bssid[4], d.bssid[5],
                  (unsigned long)(linkUpMs ? (now - linkUpMs) / 1000 : 0));
    linkUpMs = 0;
    if (!connectStartMs) connectStartMs = now;
  } else if (event == ARDUINO_EVENT_WIFI_STA_GOT_IP) {
    Serial.printf("[%lu s] GOT_IP %s, %lu ms after the attempt started\n", (unsigned long)(now / 1000),
                  WiFi.localIP().toString().c_str(), (unsigned long)(now - connectStartMs));
    linkUpMs = now;
    connectStartMs = 0;
    linkUp = true;
    reportDue = true;
  } else if (event == ARDUINO_EVENT_WIFI_STA_LOST_IP) {
    linkUp = false;
    Serial.printf("[%lu s] LOST_IP (DHCP lease not renewed?)\n", (unsigned long)(now / 1000));
  } else if (event == ARDUINO_EVENT_WIFI_STA_AUTHMODE_CHANGE) {
    Serial.printf("[%lu s] AP changed auth mode: %s -> %s\n", (unsigned long)(now / 1000),
                  authName(info.wifi_sta_authmode_change.old_mode), authName(info.wifi_sta_authmode_change.new_mode));
  }
}

static void reportConnection() {
  wifi_ap_record_t ap;
  if (esp_wifi_sta_get_ap_info(&ap) != ESP_OK) return;
  Serial.println("Connected AP:");
  printRecord(ap);
  wifi_phy_mode_t phy;
  if (esp_wifi_sta_get_negotiated_phymode(&phy) == ESP_OK) Serial.printf("  negotiated %s\n", phyName(phy));
  uint16_t aid = 0;
  if (esp_wifi_sta_get_aid(&aid) == ESP_OK) Serial.printf("  association id %u\n", aid);

  // Every BSSID broadcasting this SSID in the band(s) this chip can hear: mesh nodes, extra APs, neighbours.
  int16_t n = WiFi.scanNetworks(false, false, false, 300, 0, WIFI_SSID);
  Serial.printf("BSSIDs with this SSID: %d\n", n < 0 ? 0 : n);
  for (int i = 0; i < n; i++) {
    auto *r = static_cast<wifi_ap_record_t *>(WiFi.getScanInfoByIndex(i));
    if (r) printRecord(*r);
  }
  WiFi.scanDelete();
  printHints(ap, n);
  rssiArmed = esp_wifi_set_rssi_threshold(RSSI_LOW_DBM) == ESP_OK;
}

void setup() {
  Serial.begin(115200);
  WiFi.persistent(false);
  WiFi.mode(WIFI_STA);  // initialises WiFi and the default event loop, so the IDF handlers can be registered
  esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_BEACON_TIMEOUT, onIdfWifiEvent, nullptr);
  esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_STA_BSS_RSSI_LOW, onIdfWifiEvent, nullptr);
  esp_event_handler_register(WIFI_EVENT, WIFI_EVENT_HOME_CHANNEL_CHANGE, onIdfWifiEvent, nullptr);
  WiFi.onEvent(onArduinoEvent);
  connectStartMs = millis();
  WiFi.begin(WIFI_SSID, WIFI_PASS);
}

void loop() {
  static uint32_t lastSummary = 0, seenRssiLow = 0, seenChannelChanges = 0;
  if (reportDue.exchange(false)) reportConnection();

  if (channelChanges != seenChannelChanges) {
    seenChannelChanges = channelChanges;
    uint32_t c = lastChannelChange;
    Serial.printf("[%lu s] AP changed channel %u %s -> %u %s while connected -> errata 'Automatic channel changes'\n",
                  (unsigned long)(millis() / 1000), (unsigned)(c & 0xff), widthText((wifi_second_chan_t)((c >> 8) & 0xff)),
                  (unsigned)((c >> 16) & 0xff), widthText((wifi_second_chan_t)(c >> 24)));
  }
  if (rssiLowEvents != seenRssiLow) {
    seenRssiLow = rssiLowEvents;
    Serial.printf("[%lu s] RSSI fell below %ld dBm (%ld)\n", (unsigned long)(millis() / 1000), (long)RSSI_LOW_DBM, (long)lastLowRssi);
    rssiArmed = false;  // one-shot event: re-armed below once RSSI recovers, so a cell-edge device doesn't flood the log
  }
  if (millis() - lastSummary >= SUMMARY_MS) {
    lastSummary = millis();
    int rssi = 0;
    bool up = WiFi.isConnected() && esp_wifi_sta_get_rssi(&rssi) == ESP_OK;
    if (up && !rssiArmed && rssi > RSSI_LOW_DBM + 3) rssiArmed = esp_wifi_set_rssi_threshold(RSSI_LOW_DBM) == ESP_OK;
    Serial.printf("[%lu s] %s rssi %d | disconnects %lu, beacon timeouts %lu, rssi-low %lu, channel changes %lu\n",
                  (unsigned long)(millis() / 1000), up ? "up" : "down", rssi, (unsigned long)disconnects,
                  (unsigned long)beaconTimeouts, (unsigned long)rssiLowEvents, (unsigned long)channelChanges);
  }
}
```

How to use it:
- Flash it to an affected device, or a spare board placed where the device lives, and leave it running for at least a day.
- Read the connected-AP block and hints first.
- Then read the pattern of disconnect lines: reason, BSSID, and link uptime at each drop.
- Compare against the [symptom table](#symptom--access-point-setting).

The SSID scan only sees bands the chip can receive, so on a 2.4 GHz-only chip 5 GHz BSSIDs of a combined SSID do not appear.

## Pre-flight checklist (home network)

- [ ] **IoT devices are on a 2.4 GHz-only SSID or the router's IoT network**, not a steered combined SSID ([2](#2-band-steering-and-combined-ssids)).
- [ ] **WPA2-PSK (AES)** on that SSID; PMF optional or off; no TKIP; not an MLO SSID ([1](#1-security-mode-and-pmf)).
- [ ] **20 MHz, fixed channel 1, 6 or 11**; automatic channel optimisation off or limited to quiet hours; on UniFi, the WLAN's IoT channel lock does this ([6](#6-automatic-channel-changes), [7](#7-channel-width)).
- [ ] **Band steering, fast roaming (802.11r), BSS transition (802.11v), minimum-RSSI kicks and roaming assistants off** on the IoT SSID ([8](#8-client-steering-and-minimum-rssi-kicking), [9](#9-fast-roaming-80211rkv)).
- [ ] **DTIM 1–3, U-APSD off**; DTIM 3 if the devices use `WIFI_PS_MAX_MODEM` ([4](#4-power-save-dtim-and-u-apsd)).
- [ ] **Multicast enhancement, multicast/broadcast filtering, proxy ARP and client isolation off**; mDNS forwarded if devices sit on another VLAN ([5](#5-multicast-mdns-and-client-isolation)).
- [ ] **WiFi 6/7-only modes, 2.4 GHz OFDMA, TWT and Agile Multiband off** for the IoT SSID ([10](#10-wifi-6-and-wifi-7-features)).
- [ ] **Minimum data rate at the default or at most 12 Mbps**; caution with disabling 802.11b if you have C6 devices ([11](#11-minimum-data-rates)).
- [ ] **SSID not hidden; channel 1–11** ([13](#13-hidden-ssids-channels-1214-and-country)).
- [ ] **Stationary devices pinned to one AP or node** in mesh setups, and firmware set to `WIFI_ALL_CHANNEL_SCAN` so it picks the strongest node ([3](#3-mesh-and-multi-ap-networks)).
- [ ] **DHCP reservations for devices; lease of at least 2 hours** ([14](#14-dhcp-lease-times-and-client-limits)).
- [ ] **Firmware side:** the WiFi guide's reconnect timer is in place, because several security reason codes stop the core's own retries. `WiFi.setSleep(false)` is used on mains-powered devices without BLE.

## Common mistakes

**Changing several settings at once.** You will not learn which one mattered, and some changes (IGMP snooping, airtime fairness) have conflicting field advice. Change one, run the diagnostic sketch for a day, and keep or revert the change.

**Blaming the access point for a bad board.** Reason 2 on every network, or RSSI well below a sibling board in the same spot, is the board's antenna or power supply.

**Turning the whole network down to WPA2.** Only the IoT SSID needs WPA2. Phones and laptops can stay on WPA3 or transition mode on another SSID. Several vendors (UniFi, ASUS, TP-Link, NETGEAR) build their IoT recipe around exactly this.

**Trusting "non-disruptive" or "smart" automation.** Channel optimisation, steering and roaming assistants are tuned for clients that roam and support channel switch announcements. ESP32 stations do neither by default.

**Assuming the vendor default is the IoT setting.** Defaults differ by vendor and even by model: DTIM 1 or 3, PMF optional or off, band steering on, MLO on by default on ASUS WiFi 7 routers. Read the actual configuration.

**Fixing an mDNS problem in the access point when it is in the firmware.** The "offline but pingable" pattern also had ESP-side mDNS causes that later firmware fixed. Update the device firmware as one of the bisection steps.

## Sources

Full source lists, with dates, defaults and every setting whose label could not be confirmed, are in the research notes:
- [Espressif capabilities and failure modes](../research_notes/ESP32%20WiFi%20errata/espressif_capabilities_and_failure_modes.md)
- [Enterprise vendors (UniFi, Cisco, Meraki, Ruckus, Aruba)](../research_notes/ESP32%20WiFi%20errata/enterprise_vendors.md)
- [Consumer and ISP routers](../research_notes/ESP32%20WiFi%20errata/consumer_and_isp_routers.md)
- [Field reports and symptoms](../research_notes/ESP32%20WiFi%20errata/field_reports_and_symptoms.md)

**Espressif and arduino-esp32**
- [ESP-IDF 5.5 WiFi driver guide](https://docs.espressif.com/projects/esp-idf/en/release-v5.5/esp32/api-guides/wifi.html) (reason codes, power save, beacon timeout, country, troubleshooting) · [ESP-IDF 5.5 WiFi security](https://docs.espressif.com/projects/esp-idf/en/release-v5.5/esp32/api-guides/wifi-security.html) · [ESP FAQ: WiFi](https://docs.espressif.com/projects/esp-faq/en/latest/software-framework/wifi.html) · [Advisory AR2026-003 (SAE H2E)](https://documentation.espressif.com/AR2026-003_OTA_Bug_Advisory_for_WPA3-SAE_H2E_Configuration_Issues_in_ESP-IDF_EN.html)
- arduino-esp32 at commit 94afccf: [STA.cpp](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/STA.cpp) · [WiFiGeneric.cpp](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/WiFiGeneric.cpp) · [WiFiScan.h](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/WiFi/src/WiFiScan.h); ESP-IDF headers [esp_wifi.h](https://github.com/espressif/esp-idf/blob/release/v5.5/components/esp_wifi/include/esp_wifi.h) and [esp_wifi_types_generic.h](https://github.com/espressif/esp-idf/blob/release/v5.5/components/esp_wifi/include/esp_wifi_types_generic.h)
- Issues: [esp-idf#5935](https://github.com/espressif/esp-idf/issues/5935) · [#7182](https://github.com/espressif/esp-idf/issues/7182) · [#8192](https://github.com/espressif/esp-idf/issues/8192) · [#8236](https://github.com/espressif/esp-idf/issues/8236) · [#11615](https://github.com/espressif/esp-idf/issues/11615) · [#11936](https://github.com/espressif/esp-idf/issues/11936) · [#13542](https://github.com/espressif/esp-idf/issues/13542) · [#13849](https://github.com/espressif/esp-idf/issues/13849) · [#14087](https://github.com/espressif/esp-idf/issues/14087) · [#16096](https://github.com/espressif/esp-idf/issues/16096) · [#18307](https://github.com/espressif/esp-idf/issues/18307) · [#19164](https://github.com/espressif/esp-idf/issues/19164) · [arduino-esp32#2501](https://github.com/espressif/arduino-esp32/issues/2501) · [esp-at#498](https://github.com/espressif/esp-at/issues/498)

**Access-point vendors** (checked 2026-10-20)
- UniFi: [SSID and AP settings](https://help.ui.com/hc/en-us/articles/32065480092951) · [Unable to Connect to WiFi (IoT recommendations)](https://help.ui.com/hc/en-us/articles/23283660456599) · [Channel AI](https://help.ui.com/hc/en-us/articles/37367741854743) · [mDNS proxy](https://help.ui.com/hc/en-us/articles/12648701398807)
- Cisco: [Catalyst 9800 configuration best practices](https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/guide-c07-743627.html) · [WPA3 deployment guide](https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9100ax-access-points/wpa3-dep-guide-og.pdf)
- Meraki: [Band steering](https://documentation.meraki.com/Wireless/Operate_and_Maintain/User_Guides/Radio_Settings/Band_Steering) · [Troubleshooting wireless issues](https://documentation.meraki.com/Wireless/Troubleshooting_and_Support/Troubleshooting/Wireless_Issue_Resolution_Guide) · [802.11w MFP](https://documentation.meraki.com/Wireless/Design_and_Configure/Architecture_and_Best_Practices/802.11w_Management_Frame_Protection_MFP)
- Ruckus: [SmartZone 5.1 ChannelFly and Background Scanning](https://docs.ruckuswireless.com/smartzone/5.1/sz100-vsze-administrator-guide/GUID-A4D634D2-1CB4-4D80-A16D-80BB64AD7005.html) · RUCKUS One online help (see the enterprise notes)
- Aruba: [AOS 10 ClientMatch](https://arubanetworking.hpe.com/techdocs/aos/aos10/services/clientmatch/) · [Instant `wlan ssid-profile`](https://arubanetworking.hpe.com/techdocs/CLI-Bank/Content/instant/wlan-ssid-prof.htm)
- TP-Link: [FAQ 2615 (Tapo 2.4 GHz recipe)](https://www.tp-link.com/us/support/faq/2615/) · [FAQ 4420 (Deco IoT Network)](https://www.tp-link.com/us/support/faq/4420/) · [FAQ 3039 (Fast Roaming)](https://www.tp-link.com/us/support/faq/3039/) · [FAQ 3038 (Mesh Technology)](https://www.tp-link.com/us/support/faq/3038/)
- ASUS: [FAQ 1042475 (IoT on WiFi 6 routers)](https://www.asus.com/us/support/FAQ/1042475) · [FAQ 1054763 (IoT on WiFi 7 routers)](https://www.asus.com/us/support/FAQ/1054763) · [FAQ 1042472 (WPA3/PMF)](https://www.asus.com/us/support/faq/1042472/) · [FAQ 1036730 (Roaming assistant)](https://www.asus.com/us/support/faq/1036730/) · [FAQ 1011438 (Professional settings)](https://www.asus.com/us/support/faq/1011438/) · [FAQ 1046957 (AiMesh binding)](https://www.asus.com/in/support/faq/1046957/)
- NETGEAR: [KB 000066695 (WiFi 7 IoT)](https://kb.netgear.com/000066695/How-to-resolve-issues-connecting-devices-to-your-NETGEAR-WiFi-7-network) · [KB 000064270 (Orbi IoT band)](https://kb.netgear.com/000064270/How-do-I-change-the-Internet-of-things-IoT-WiFi-band-on-my-Orbi-WiFi-6E-System) · [KB 30228 (20/40 coexistence)](https://kb.netgear.com/app/answers/detail/a_id/30228)
- eero: [Frequencies and Pause 5 GHz](https://eero.com/support/articles/can-i-set-my-eeros-to-use-the-2-4-5-or-6-ghz-frequency) · [Encryption](https://eero.com/support/articles/what-is-wpa3)
- Google: [Bands](https://support.google.com/googlenest/answer/6293481) · [WPA3](https://support.google.com/googlenest/answer/6309220) · [Network requirements for Nest devices](https://support.google.com/googlehome/answer/9240155)
- ISP gateways (Xfinity, AT&T, Verizon, BT): see the consumer notes.

**Community and field** (v)
- [ESPHome WiFi component](https://esphome.io/components/wifi/) · [ESPHome FAQ](https://esphome.io/guides/faq/) · [Tasmota FAQ](https://tasmota.github.io/docs/FAQ/) · [shelly.guide router setup](https://shelly.guide/en/getting-started/wifi-router-setup/)
- [esphome/issues#1196](https://github.com/esphome/issues/issues/1196) · [#1237](https://github.com/esphome/issues/issues/1237) · [#2736](https://github.com/esphome/issues/issues/2736) · [#4362](https://github.com/esphome/issues/issues/4362) · [#4893](https://github.com/esphome/issues/issues/4893) · [#5509](https://github.com/esphome/issues/issues/5509) · [#6202](https://github.com/esphome/issues/issues/6202) · [#6311](https://github.com/esphome/issues/issues/6311) · [#6764](https://github.com/esphome/issues/issues/6764) · [Tasmota#5469](https://github.com/arendst/Tasmota/issues/5469) · [Tasmota#7098](https://github.com/arendst/Tasmota/issues/7098) · [Home Assistant: power save and MediaTek APs](https://community.home-assistant.io/t/why-power-save-mode-can-lead-to-slow-or-flaky-esphome-devices-with-some-mediatek-based-aps/1028573)
