# ESP32 Bluetooth Best Practices: Security, Power/Connection Tuning, BLE 5 Features, and Bluetooth Classic

Scope note: Developer-facing notes current as of 2026. API names verified against ESP-IDF v6.0/stable docs and h2zero NimBLE. Numeric ranges are Bluetooth SIG Core Spec values unless noted. Items I could not source are in Gaps and marked. Security content is framed for correct/defensive implementation.

## Area 1 — BLE Security (pairing, bonding, privacy)

### Takeaway
Use LE Secure Connections (LESC, ECDH-based) with bonding, and enable MITM protection via an authenticated pairing method (Passkey Entry or Numeric Comparison) whenever the device has any input/output UI; Just Works provides encryption but no MITM protection. The chosen pairing method is selected automatically from the two peers' IO capabilities. Combine LESC + bonding + privacy (RPA/IRK) to get confidentiality, authentication, and anti-tracking.

### Cited Findings

Pairing methods and MITM:
- BLE has two pairing modes: LE Legacy (Bluetooth 4.0+) and LE Secure Connections (Bluetooth 4.2+). Pairing methods are Just Works, Passkey Entry, Out Of Band (OOB), and Numeric Comparison — Numeric Comparison is available only in LE Secure Connections — [Rtone IoT Security / Medium](https://medium.com/rtone-iot-security/a-closer-look-at-ble-pairing-33f3ccd0a3d7)
- Just Works is simple but highly vulnerable to MITM due to lack of authentication; in LE Legacy the Temporary Key (TK) used in Just Works is all zeroes = 0 bits of entropy — [Rtone IoT Security / Medium](https://medium.com/rtone-iot-security/a-closer-look-at-ble-pairing-33f3ccd0a3d7)
- Passkey Entry: a 6-digit passkey is generated on one device and entered on the other; it is never transmitted over the air, which provides MITM protection — [Rtone IoT Security / Medium](https://medium.com/rtone-iot-security/a-closer-look-at-ble-pairing-33f3ccd0a3d7)
- Numeric Comparison (LESC only): same flow as Just Works but both devices compute and display a 6-digit value from the public keys and nonce, and the user confirms they match, adding MITM protection — [Rtone IoT Security / Medium](https://medium.com/rtone-iot-security/a-closer-look-at-ble-pairing-33f3ccd0a3d7); [Bluetooth SIG blog: LE Secure Connections – numeric comparison](https://www.bluetooth.com/blog/bluetooth-pairing-part-4/)
- LE Secure Connections was introduced in Bluetooth 4.2 and uses Elliptic Curve Diffie-Hellman (ECDH), a FIPS-compliant algorithm, for key generation and MITM protection — [Argenox BLE Security & Privacy Guide](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)
- General recommendation: use LE Secure Connections by default and avoid Just Works unless absolutely necessary; prefer Numeric Comparison or OOB for sensitive data — [Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)

IO capabilities and method selection:
- Different association models (Just Works, Passkey Entry, Numeric Comparison, OOB) are selected based on the two devices' IO capabilities and security requirements — [Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)
- NimBLE IO capability constants used with `setSecurityIOCap()` include `BLE_HS_IO_DISPLAY_ONLY`, `BLE_HS_IO_DISPLAY_YESNO`, `BLE_HS_IO_KEYBOARD_ONLY`, `BLE_HS_IO_NO_INPUT_OUTPUT`, `BLE_HS_IO_KEYBOARD_DISPLAY` — [NimBLE-Arduino issues thread](https://github.com/h2zero/NimBLE-Arduino/issues/588)
- Bluedroid IO capability enums follow the pattern `ESP_IO_CAP_*` (e.g., DisplayOnly / KeyboardOnly / NoInputNoOutput / DisplayYesNo / KeyboardDisplay) set via `esp_ble_gap_set_security_param` — [ESP-IDF GAP BLE API (stable)](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)

NimBLE API (h2zero NimBLE-Arduino / esp-nimble-cpp):
- Security is configured with `NimBLEDevice::setSecurityAuth(bool bonding, bool mitm, bool sc)`, `NimBLEDevice::setSecurityIOCap(uint8_t iocap)`, `NimBLEDevice::setSecurityPasskey(uint32_t passkey)`, plus `setSecurityInitKey()` / `setSecurityRespKey()` for key distribution — [NimBLE-Arduino issue #588](https://github.com/h2zero/NimBLE-Arduino/issues/588)
- Typical secure setup: `setSecurityAuth(true, true, true)` = bonding + MITM + Secure Connections — [NimBLE-Arduino issue #158](https://github.com/h2zero/NimBLE-Arduino/issues/158)
- Bonds persist in NVS only when `CONFIG_BT_NIMBLE_NVS_PERSIST=y`; this lets devices reconnect after reset/power-cycle without re-bonding — [NimBLE-Arduino issue #720](https://github.com/h2zero/NimBLE-Arduino/issues/720)

Bluedroid / ESP-IDF API:
- `esp_ble_gap_set_security_param()` sets a GAP security parameter value, overriding the default — [ESP-IDF GAP BLE API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)
- Auth request flags: `ESP_LE_AUTH_BOND` (bonding), `ESP_LE_AUTH_REQ_MITM` (MITM), `ESP_LE_AUTH_REQ_SC_ONLY` (Secure Connections only), and the combined `ESP_LE_AUTH_REQ_SC_MITM_BOND` (Secure Connections + MITM + bonding) — [ESP-IDF GAP BLE API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)
- `esp_ble_set_encryption()` initiates encryption on a connection with a specified security action; `esp_ble_passkey_reply()` handles legacy passkey; `esp_ble_confirm_reply()` handles numeric-comparison confirmation — [ESP-IDF GAP BLE API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)
- Walkthrough of setting `param_type = ESP_BLE_SM_AUTHEN_REQ_MODE` with the SC/BOND/MITM bits and applying via `esp_ble_gap_set_security_param()` — [ESP-IDF gatt_security_server example walkthrough](https://github.com/espressif/esp-idf/blob/master/examples/bluetooth/bluedroid/ble/gatt_security_server/tutorial/Gatt_Security_Server_Example_Walkthrough.md)

Bonding, LTK, privacy:
- The Long Term Key (LTK) is the most important key in BLE: if leaked, both past and future connections can be decrypted; it is derived via ECDH (in LESC) and stored during bonding for reconnection — [Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)
- Resolvable Private Addresses (RPAs) are generated using the Identity Resolving Key (IRK), allowing trusted (bonded) devices to recognize each other while remaining opaque to outsiders — [Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)
- Public/static MAC addresses that stay constant let passive observers track a device; advertising packets with static names/IDs are also trackable — this is why MAC randomization (RPA) was introduced — [Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)
- LE Secure Connections uses 128-bit AES-CCM for link-layer encryption — [Argenox](https://argenox.com/blog/bluetooth-low-energy-ble-security-privacy-a-2025-guide)
- ESP-IDF privacy/RPA/IRK APIs: `esp_ble_gap_config_local_privacy()` (enable local privacy + address resolution), `esp_ble_gap_get_local_irk()` (retrieves 16-byte local IRK), `esp_ble_gap_add_device_to_resolving_list()` (adds a peer for RPA resolution), `esp_ble_gap_set_resolvable_private_address_timeout()` (sets RPA validity/rotation duration), `esp_ble_gap_addr_create_static()`, `esp_ble_gap_addr_create_nrpa()` (non-resolvable private address) — [ESP-IDF GAP BLE API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)

### Inferences
- Method-selection logic (from IO capabilities): DisplayOnly + KeyboardOnly (or Keyboard/Display) → Passkey Entry; DisplayYesNo on both under LESC → Numeric Comparison; either side NoInputNoOutput → Just Works (no MITM). This is the standard SIG association-model matrix implied by the IO-capability-driven selection above.
- For OTA-over-BLE, requiring an encrypted+authenticated link (LESC+MITM+bonding) plus signed firmware images is the correct-implementation posture: link security prevents interception/tampering of the transfer, and image signing prevents accepting a malicious image even if the link were compromised.
- Characteristic-level permissions in both stacks can require encryption and/or authentication (MITM) before read/write; pairing with only Just Works cannot satisfy an "authenticated" (MITM) permission, so a UI-bearing device should advertise its IO capability accurately.

### Gaps
- Exact default RPA rotation period: the Bluetooth SIG recommended default for TGAP(private_addr_int) is commonly cited as 15 minutes (900 s), but I did not confirm this from a primary SIG/Espressif page in this pass; `esp_ble_gap_set_resolvable_private_address_timeout()` configures it but the default value was not confirmed. Mark as unverified.
- Precise NimBLE constant values / numeric bitmask values for `ESP_LE_AUTH_*` were not individually verified beyond names.
- No primary Espressif page confirming an OTA-over-BLE security checklist was retrieved; the OTA advice above is inference from general BLE security practice.

## Area 2 — Power and Connection Tuning

### Takeaway
Average current is dominated by radio duty cycle: lengthen advertising interval (20 ms–10.24 s range) and connection interval (7.5 ms–4 s range), and use slave/peripheral latency so the peripheral can skip connection events and sleep. The central decides final connection parameters; iOS imposes specific constraints (15 ms multiples, latency ≤ 30, timeout 2–6 s window). Combine with deep sleep for beacon-class battery life; TX power trades range for current.

### Cited Findings

Advertising interval and current:
- Advertising interval range is 20 ms to 10240 ms (10.24 s) — [Hubble: ESP32 BLE Power Consumption](https://hubble.com/community/guides/esp32-power-consumption-in-ble-mode-what-to-expect-from-advertising-scanning-and-connected-states/)
- Each advertising event takes roughly 2–4 ms; TX spikes to ~110–130 mA briefly per packet; average advertising current is ~10–25 mA depending on interval and payload — [Hubble: ESP32 BLE Power Consumption](https://hubble.com/community/guides/esp32-power-consumption-in-ble-mode-what-to-expect-from-advertising-scanning-and-connected-states/)
- Increasing advertising interval from 100 ms to 1000 ms cuts TX spikes ~90%, dropping average current from ~4 mA to ~1.1 mA (ESP32-S3 measurement) — [Hubble: Deep Sleep with BLE Advertising](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)
- Tradeoff: shorter advertising interval = faster discovery/lower latency but higher average current; longer = slower discovery, longer battery life — [Hubble: Advertising Interval vs Battery Life](https://hubble.com/community/guides/ble-advertising-interval-vs-battery-life-how-to-model-the-tradeoff-before-you-build/)

Connection parameters (SIG ranges):
- Connection interval is a multiple of 1.25 ms in the range 7.5 ms to 4.0 s — [Punchthrough: BLE Connection Parameters Guide](https://punchthrough.com/ble-connection-parameters-guide/)
- Slave (peripheral) latency: any value 0–499, but cannot exceed ((supervisionTimeout / connInterval) − 1) — [Punchthrough: BLE Connection Parameters Guide](https://punchthrough.com/ble-connection-parameters-guide/)
- Supervision timeout range is 100 ms to 32 s (max time between received packets before the link is declared lost); must satisfy: supervisionTimeout > (1 + peripheralLatency) × connInterval × 2, or spurious disconnects occur — [Punchthrough: BLE Connection Parameters Guide](https://punchthrough.com/ble-connection-parameters-guide/)
- To minimize power, increase connection interval and peripheral latency to reduce RF duty cycle and let the peripheral stay in sleep longer when there is no data to send — [Silicon Labs: Suitable Connection Parameters for Apple Devices](https://docs.silabs.com/bluetooth/9.1.1/mobile-apps-suitable-connection-parameters/)

Negotiation flow and Apple/iOS constraints:
- The central selects default parameters at connection; the peripheral may request an update, but the central can accept or reject; iOS may reject and propose its own set — [Silicon Labs: Suitable Connection Parameters for Apple Devices](https://docs.silabs.com/bluetooth/9.1.1/mobile-apps-suitable-connection-parameters/)
- Apple's connection parameter request guidelines: Interval Min ≥ 15 ms and a multiple of 15 ms; Interval Min ≤ 2 s; Interval Max ≥ Interval Min + 15 ms (or both = 15 ms); Peripheral Latency ≤ 30 connection intervals; Supervision Timeout 6 s to 18 s; Interval Max × (Peripheral Latency + 1) ≤ 6 s; Supervision Timeout > Interval Max × (Peripheral Latency + 1) × 3 — [Silicon Labs: Suitable Connection Parameters for Apple Devices](https://docs.silabs.com/bluetooth/9.1.1/mobile-apps-suitable-connection-parameters/)

TX power:
- Bluedroid: `esp_ble_tx_power_set()` sets TX power per type (advertising, scanning, connection, default) — [ESP-IDF Controller/VHCI API](https://docs.espressif.com/projects/esp-idf/en/v5.4/esp32/api-reference/bluetooth/controller_vhci.html)
- ESP32 BLE power levels: `ESP_PWR_LVL_N12` (−12 dBm) through `ESP_PWR_LVL_P9` (+9 dBm) in 3 dBm steps (N12/N9/N6/N3/N0/P3/P6/P9); if no type is set the default is `ESP_PWR_LVL_P3` (+3 dBm) — [ESP32 Forum: BLE TX power](https://esp32.com/viewtopic.php?t=14706); [ESP-IDF Controller/VHCI API](https://docs.espressif.com/projects/esp-idf/en/v5.4/esp32/api-reference/bluetooth/controller_vhci.html)
- NimBLE: `NimBLEDevice::setPower()` sets TX power; note some reports that TX power changes did not take effect on certain NimBLE/IDF versions (verify on target IDF) — [ESP-IDF issue #11001](https://github.com/espressif/esp-idf/issues/11001)

Deep sleep with BLE (beacon design and current numbers):
- Beacon pattern: wake on timer, advertise for ~2–10 s, return to deep sleep for 30 s to several minutes; ESP32 reboots and re-runs setup() each wake — [Hubble: Deep Sleep with BLE Advertising](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)
- Wake sources: timer via `esp_sleep_enable_timer_wakeup()` (argument in microseconds — common pitfall); also touch pins and GPIO/ext interrupts — [Hubble: Deep Sleep with BLE Advertising](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)
- Current numbers: deep sleep ~10 µA vs active advertising ~100 mA (~10,000x reduction). Example duty cycles: 5 s advertise + 60 s sleep ≈ 7.7 mA average (~130 h on 1000 mAh); 5 s advertise + 5 min sleep ≈ 1.65 mA average (~606 h / ~25 days on 1000 mAh) — [Hubble: Deep Sleep with BLE Advertising](https://hubble.com/community/guides/how-to-use-esp32-deep-sleep-with-ble-advertising/)

### Inferences
- Battery-peripheral tuning recipe: pick the longest connection interval the use case tolerates (within iOS's 15 ms-multiple, ≤ 2 s min rule), add non-zero peripheral latency so the device wakes only every Nth event, and set supervision timeout large enough to satisfy the inequality but within iOS's 6–18 s window. This keeps responsiveness on demand while sleeping between events.
- Because the central owns the final decision, a peripheral must treat its requested parameters as hints and design for the possibility that iOS/Android imposes different values.
- Deep-sleep beacons beat connectable peripherals on battery when no bidirectional link is needed, since they avoid maintaining connection events entirely.

### Gaps
- WiFi/BLE coexistence power impact: I did not find a primary source with quantified numbers. Qualitatively, running WiFi + BLE concurrently on a single radio uses time-division coexistence, raising average current and adding scheduling latency/jitter to BLE events, but I could not cite specific mA figures. Mark as unverified — needs Espressif coexistence app note.
- ESP32 max +9 dBm is the standard classic-ESP32 figure; some newer variants and the ESP32-C6/H2 may support different max TX power (and the C6/H2 have separate power-level enums) — not verified per-variant in this pass.

## Area 3 — BLE 5 Features on ESP32 (S3/C3/C6/H2)

### Takeaway
The BLE-5-capable ESP32 variants (C3, S3, C6, H2) support 2M PHY (throughput), Coded PHY (S=2/S=8 long range), Extended Advertising (payloads far beyond 31 bytes), Periodic Advertising, and multiple advertising sets. The original classic ESP32 supports the BLE 5 PDU format but generally lacks 2M/Coded PHY. Use extended advertising when you need larger payloads or long-range PHY; use legacy advertising for maximum interoperability with older scanners.

### Cited Findings

PHYs and variant support:
- ESP32-C3, ESP32-S3, and ESP32-C6 support 2M PHY (higher throughput) and Coded PHY (long range), plus extended advertising; ESP32-H2 is also fully supported for these BLE 5 features — [Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)
- The original ESP32 supports the BLE 5 extended PDU format but lacks 2M and Coded PHY (on older silicon revisions) — [Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)
- These features require ESP-IDF v5.x and a BLE-5-capable chip — [Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)
- PHY tradeoffs: 2M ≈ 2 Mbps (~0.8x range), 1M = baseline, Coded S=2 = 500 kbps (~1.5x range), Coded S=8 = 125 kbps (~4x range). Example: a 200-byte payload takes ~1 ms over the air on 2M PHY vs ~8 ms on Coded S=8 — [Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)

Extended advertising payload:
- Legacy BLE advertising is limited to 31 bytes; extended advertising supports up to 254 bytes in a single PDU and up to 1650 bytes via chained PDUs — [Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)

APIs:
- NimBLE extended advertising uses `ble_gap_ext_adv_configure()` (instance/params), `ble_gap_ext_adv_set_data()` (payload), and `ble_gap_ext_adv_start()` — these replace the legacy `ble_gap_adv_start()` path (in NimBLE-Arduino these are wrapped by `NimBLEExtAdvertisement` / `NimBLEExtAdvertising` classes) — [Hubble: ESP32 BLE5 Extended Advertising](https://hubble.com/community/guides/how-to-use-esp32-ble5-extended-advertising-for-larger-payloads/)
- Bluedroid extended advertising API: `esp_ble_gap_ext_adv_set_params()`, `esp_ble_gap_config_ext_adv_data_raw()`, `esp_ble_gap_config_ext_scan_rsp_data_raw()`, `esp_ble_gap_ext_adv_set_rand_addr()`, `esp_ble_gap_ext_adv_start()`, `esp_ble_gap_ext_adv_stop()` — [ESP-IDF GAP BLE API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_gap_ble.html)
- The C6/H2 also expose the GAP BLE API for these BLE 5 functions — [ESP-IDF GAP BLE API (ESP32-C6)](https://docs.espressif.com/projects/esp-idf/en/stable/esp32c6/api-reference/bluetooth/esp_gap_ble.html)

### Inferences
- When to use extended vs legacy advertising: choose extended advertising when the payload exceeds 31 bytes, when using Coded PHY for range or 2M for throughput, or when running multiple advertising sets/periodic advertising; keep legacy advertising when you must be discoverable by older phones/scanners that do not implement the BLE 5 scanning extensions.
- Periodic advertising plus multiple advertising sets let one device broadcast several independent payloads on different intervals/PHYs concurrently — useful for combined connectable + long-range broadcast roles.

### Gaps
- Per-variant confirmation from Espressif datasheets that H2/C6 support the identical extended-advertising/2M/Coded feature set was inferred from the Hubble guide and the ESP-IDF C6 GAP page, not each SoC datasheet. Mark as needing datasheet verification.
- I did not verify the exact maximum number of simultaneous advertising sets / periodic-advertising limits supported by each ESP32 controller (controller-dependent, set by Kconfig).

## Area 4 — Bluetooth Classic (BR/EDR, classic ESP32 only)

### Takeaway
Bluetooth Classic (BR/EDR) is only available on the original ESP32; the S2, S3, C3, C6, H2, and P4 are BLE-only. Classic still matters for A2DP audio (sink/source), SPP serial (RFCOMM), and HFP. A very common gotcha is expecting "Bluetooth Serial" (BluetoothSerial / SPP) to work on an ESP32-S3 — it fails to compile/run because the S3 has no Classic hardware. Classic requires the Bluedroid stack (not NimBLE).

### Cited Findings

Variant support / the S3 gotcha:
- The original ESP32 has the hardware for SPP (Bluetooth Classic / BR/EDR); the ESP32-S3 does not (BLE only). ESP32-C3, S2, C6, H2, and P4 support only BLE, not Classic — [Arduino-ESP32 issue #7937](https://github.com/espressif/arduino-esp32/issues/7937); [B4X forum: ESP32 S3 - No Classic Bluetooth](https://www.b4x.com/android/forum/threads/esp32-s3-no-classic-bluetooth.145742/)
- BluetoothSerial (SPP over RFCOMM) requires BR/EDR and only works on the regular ESP32; on the S3 you get "Serial Bluetooth not available or not enabled. It is only available for the ESP32 chip" — [PlatformIO Community: ESP32S3 cannot use Bluetooth Serial](https://community.platformio.org/t/esp32s3-cannot-use-bluetooth-serial-under-arduino-framework/43563); [ESP32 Forum: SerialToSerialBT compile fails for S3](https://esp32.com/viewtopic.php?t=32664)
- Arduino BluetoothSerial library implements Classic SPP and is documented as ESP32-only — [Arduino-ESP32 Bluetooth docs](https://docs.espressif.com/projects/arduino-esp32/en/latest/api/bluetooth.html)

A2DP / audio:
- pschatzmann/ESP32-A2DP implements A2DP audio: BluetoothA2DPSink (receive audio, output to I2S/DAC) and BluetoothA2DPSource (send audio to a Bluetooth speaker); it wraps the ESP-IDF Bluedroid A2DP examples in a C++ API and supports Arduino, PlatformIO, and ESP-IDF — [pschatzmann/ESP32-A2DP (GitHub)](https://github.com/pschatzmann/ESP32-A2DP)
- The underlying A2DP functionality uses the ESP32 Bluedroid stack — [pschatzmann/ESP32-A2DP (GitHub)](https://github.com/pschatzmann/ESP32-A2DP); [ESP-IDF A2DP API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_a2dp.html)
- Because A2DP/SPP are Classic profiles, they run only on the original ESP32 (they inherit the BR/EDR hardware requirement above) — [Arduino-ESP32 issue #7937](https://github.com/espressif/arduino-esp32/issues/7937)

Stack requirement:
- Classic BR/EDR (A2DP, SPP, HFP) requires Bluedroid; NimBLE is BLE-only and cannot provide Classic profiles — [ESP-IDF A2DP API](https://docs.espressif.com/projects/esp-idf/en/stable/esp32/api-reference/bluetooth/esp_a2dp.html); [pschatzmann/ESP32-A2DP (GitHub)](https://github.com/pschatzmann/ESP32-A2DP)

### Inferences
- Design guidance: if a project needs Bluetooth serial or audio streaming, pick the original ESP32 (or bridge an external Classic module like HC-05/HC-06 over UART on a BLE-only variant); do not choose an S3/C3/C6 expecting Classic profiles.
- HFP (Hands-Free Profile) support exists in ESP-IDF Bluedroid on the original ESP32 as a Classic profile alongside A2DP/SPP; like the others it is unavailable on BLE-only variants.

### Gaps
- I did not retrieve a primary ESP-IDF HFP API page in this pass to cite HFP specifics (client/audio gateway roles); confirm against the ESP-IDF `esp_hf_client`/`esp_hf_ag` API docs if HFP detail is needed.
- Exact list of Classic-capable silicon revisions and any ESP32-P4/future-variant Classic status should be re-checked against the latest Espressif product selector, as the SoC lineup evolves.
