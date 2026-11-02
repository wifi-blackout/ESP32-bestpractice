# Enterprise and prosumer AP vendors: settings that affect ESP32-class clients

Research notes for the "ESP32 WiFi errata" guide. Scope: Ubiquiti UniFi, Cisco (Catalyst 9800 / AireOS WLC),
Cisco Meraki MR, RUCKUS (SmartZone / Unleashed / ZoneDirector / RUCKUS One), HPE Aruba Networking
(Instant / AOS 8 / AOS 10 / Central). All sources were retrieved on 2026-10-20. "Updated" dates are the dates shown
on each vendor page (or in the page's machine-readable modified date); "undated" means the page shows no date.

Conventions (same as `consumer_and_isp_routers.md`):
- **label unverified**: no vendor page retrieved for these notes gives the exact UI or CLI label.
- **default: not stated**: no vendor source gives the default. These notes do not guess defaults.
- **[community]**: vendor-forum or user-forum material. It is never the only basis for a setting name or default.
- **[third-party]**: consultant, MSP or blog material, not the vendor.
- **[search-extracted]**: the vendor page refused direct download (HTTP 403 from the doc site). Its wording comes from
  the search engine's extract of that page, so it should be re-checked in a browser before quoting verbatim.
  This applies to most of `arubanetworking.hpe.com/techdocs` and the cisco.com best-practice HTML.
- "IoT impact" covers what the setting does to a 2.4 GHz-only, 1x1, 802.11b/g/n (C6: 11ax 20 MHz), WPA2 or
  limited-WPA3, power-save client. Where the vendor gives no mechanism, the note says so or marks the reasoning
  as **(inference)**. The ESP32-side mechanism belongs to the Espressif notes.

---

## 1. Ubiquiti UniFi (UniFi Network application)

Primary sources (help.ui.com; dates are the article "updated" stamps):
- [U1] "UniFi WiFi SSID and AP Settings Overview", https://help.ui.com/hc/en-us/articles/32065480092951 (updated 2026-10-08)
- [U2] "Unable to Connect to WiFi", https://help.ui.com/hc/en-us/articles/23283660456599 (updated 2026-09-23).
  Its section "IoT Device Connectivity and Security Recommendations for the 2.4GHz Band" is the most complete
  vendor-published IoT recipe found for any enterprise or prosumer vendor.
- [U3] "Ensure Your IoT Devices Work with WiFi 7 on U7 Access Points", https://help.ui.com/hc/en-us/articles/27053048844055 (updated 2026-10-07)
- [U4] "Optimizing WiFi Connectivity and Reducing Latency", https://help.ui.com/hc/en-us/articles/221029967 (updated 2026-10-08)
- [U5] "Maximizing Wireless Speeds", https://help.ui.com/hc/en-us/articles/360012947634 (updated 2026-10-12)
- [U6] "UniFi Channel AI and Automated WiFi Optimization", https://help.ui.com/hc/en-us/articles/37367741854743 (updated 2026-09-28)
- [U7] "Managing Broadcast Traffic with UniFi", https://help.ui.com/hc/en-us/articles/27384925962647 (updated 2026-07-27)
- [U8] "UniFi Gateway - Multicast DNS (mDNS) Proxy", https://help.ui.com/hc/en-us/articles/12648701398807 (updated 2026-10-09)
- [U9] "Creating UniFi WiFi SSIDs", https://help.ui.com/hc/en-us/articles/26136823938583 (updated 2026-10-07)

The [U2] IoT recipe says to set the following to **Off or Auto** for IoT: Multi-Link-Operation Off, Band Steering Off,
Hide WiFi Name Off, Client Device Isolation Off, Proxy ARP Off, BSS Transition Off, UAPSD Off, Fast Roaming Off,
WiFi Speed Limit Off, Multicast Enhancement Off, Multicast and Broadcast Control Off, 802.11 DTIM Period Auto,
Minimum Data Rate Control Auto, MAC Address Filter Off, RADIUS MAC Authentication Off, Group Rekey Interval Off,
WiFi Blackout Scheduler Off. It also says: use a 2.4 GHz network for IoT, use WPA2, "WPA3 is not recommended for
2.4GHz networks due to compatibility issues", and "We recommend you disable PMF".

### Settings

- **Enhanced IoT Connectivity** (SSID > Advanced; [U1] label). Default: not stated. Vendor text: "Enables specialized
  AP functions to improve compatibility with certain smart home and IoT devices... generally not needed in modern
  networks but can help resolve connectivity issues with legacy or low-power devices that struggle to stay connected."
  The vendor does not list what it changes. [U2] instead says "create a dedicated WiFi SSID and enable IoT under
  WiFi Optimization", so the label differs between articles (**label conflict**).
  [third-party] HostiFi reports that the vendor describes it as optimizing beacons, moving to WPA2 and disabling
  unused features, and that HostiFi's testing found it turns off Band Steering and BSS Transition:
  https://support.hostifi.com/en/articles/10227077-unifi-what-does-enhanced-iot-connectivity-do (undated).
- **WiFi Band** (2.4 GHz / 5 GHz / 6 GHz per SSID). Default: "all relevant frequencies" ([U9]). IoT guidance:
  "limiting those devices to a 2.4GHz network if you are experiencing connectivity issues" ([U2]); for U7 (WiFi 7)
  APs, "Create a new wireless network for IoT devices... Switch to 2.4 GHz-only for this SSID. Switch to WPA2
  encryption for this SSID" ([U3]).
- **Multi-Link Operation (MLO)**. Default: not stated. "This setting also enables WPA3 security, which may limit
  connectivity with IoT clients" ([U1]). IoT: Off ([U2]).
- **Channel width, 2.4 GHz** (Radios > Edit Radios, or per AP in UniFi Devices > Settings; exact field label not
  quoted in the articles). Default: not stated. Guidance: "20 MHz for 2.4 GHz to reduce interference" for both
  residential and high-density ([U4]); "The 2.4 GHz radio should remain on 20 MHz" ([U5]); manual channels "only
  select from channels 1, 6, and 11" ([U5]).
- **Channel AI** (AirView > Radios > Channel AI View > Optimize > Apply Changes). Default: run manually per band.
  Vendor claim: the plan is "applied non-disruptively, without impacting active clients"; channel width and transmit
  power are unchanged ([U6]). The current article describes no automatic schedule. A nightly "Nightly Channel
  Optimization" / channelization schedule appears only in older third-party guides (**label unverified** for the
  current release). IoT impact (inference): any applied channel change is a channel switch for 2.4 GHz clients; the
  vendor's "non-disruptive" claim is not explained (no mention of CSA).
- **Airtime Scan** (UniFi Devices > AP > AirView > Environment > Airtime Scan; Quick / Full). A **Full** scan
  "will give you data on all wireless channels at the cost of kicking all active clients on that radio" ([U5]).
- **Security Protocol** (WPA2/WPA3). Default: "WPA2/3 Personal with optional PMF" ([U9]). Guidance: WPA2/WPA3 for
  most environments; "WPA2 only may be necessary for legacy IoT devices"; WPA3 only when enabling MLO ([U1]).
  "some IoT clients may not be tolerant of this encryption standard; by toggling Advanced from Auto to Manual, you
  can set WPA2 Personal, however this will disable 6 GHz connectivity for that SSID" ([U9]).
- **Protected Management Frames (PMF)**: Optional / Required / Disabled. Default: **Optional** ([U1]: "Optional
  (default)"). IoT: "We recommend you disable PMF, as it can cause compatibility issues with some IoT clients. PMF
  is disabled by default for WPA2 networks, however it cannot be disabled for WPA2/3 and WPA3 networks" ([U2]).
  Note the internal conflict: [U1] says Optional is the default, [U2] says WPA2 SSIDs default to PMF disabled.
  Reading both: WPA2/3 SSIDs default to Optional; WPA2-only SSIDs default to Disabled (inference).
- **Band Steering** (SSID). Default: enabled ([U9]: defaults include "enabling Band Steering and BSS Transition").
  Mechanism: "Encourages client devices connected to 2.4 GHz instead to move to the higher performance 5 GHz band
  using BSS transition frames"; the old AP-level band steering "is fully deprecated" ([U1]). IoT: Off ([U2]).
- **BSS Transition** (802.11v). Default: enabled ([U9]). "some very old devices may not support this feature properly
  and could experience roaming issues when it's enabled" ([U1]). IoT: Off ([U2]).
- **Fast Roaming (802.11r)**. Default: not stated ([U1]: "Our strong recommendation is to have this feature turned
  on"; [U4]: "Keep enabled"). Legacy guidance: "Legacy clients often do not support 802.11r Fast Transitions.
  Disable this for maximum compatibility" ([U2]). IoT: Off ([U2]).
- **UAPSD**. Default: not stated. "some legacy or non-compliant clients may experience connectivity issues when this
  feature is enabled" ([U1]). IoT: Off ([U2]).
- **Minimum RSSI** (per AP). Default: not stated. "Tells the AP to disconnect clients based on signal strength...
  some devices may refuse to connect to an AP from which they have been kicked multiple times. This is generally not
  recommended unless running a high density deployment" ([U1]).
- **Interference Blocker** (per AP). Extension of Minimum RSSI; associations below the threshold are treated as noise
  ([U1]). IoT impact (inference): a weak 1x1 client below the threshold cannot associate at all.
- **Roaming Assistant** (per AP, Network 9.2+). Uses BSS transition frames to warn clients they will be dissociated
  below a signal level; "generally recommended to be set to a value below -70 dBm" ([U1]).
- **802.11 DTIM Period** (per band, or Auto). Defaults: **1 for 2.4 GHz, 3 for 5/6 GHz** ([U1]: "Our defaults of 1
  and 3 for 2.4Ghz and 5/6Ghz respectively"). Vendor: raising DTIM "may negatively affect airtime efficiency, battery
  life, and connectivity for IoT devices". IoT: Auto ([U2]).
  [community] Home Assistant users report older UniFi controllers exposing DTIM under "802.11 RATE AND BEACON
  CONTROLS" (old UI label).
- **Minimum Data Rate Control**. Default: not stated (the IoT recipe says Auto). Vendor: raising it "can also block
  legacy or low-speed IoT devices that rely on outdated data rates" ([U1]); "Legacy clients prefer lower data rates.
  Reduce this for maximum compatibility" ([U2]). The labels "2G Data Rate Control" and "Legacy Support" are
  **label unverified** for the current UI.
  [community] Home Assistant thread "If you run a unifi access point and your ESP32s keep going offline" (opened
  2023-02-07, Network 7.3, AC Pro): poster fixed ESP32 (with BLE active) drop-outs by changing Minimum Data Rate
  Control from auto to a fixed 11 Mbps; others used 12 Mbps with occasional drops remaining; one fixed it with manual
  channel and transmit power; two users fixed it by turning **Multicast Enhancement** off (it "kept switching on after
  updates"): https://community.home-assistant.io/t/if-you-run-a-unifi-access-point-and-your-esp32s-keep-going-offline/531982
- **Multicast Enhancement** (multicast-to-unicast). Default: not stated. "Some smart home devices may require it to
  be disabled" ([U4]). IoT: Off ([U2]). [U7] calls the checkbox "Multicast to Unicast" (Settings > WiFi > SSID) and
  recommends it for small and medium networks (**label conflict** between [U1]/[U4] and [U7]).
- **Multicast and Broadcast Control**. Default: not stated. Restricts multicast/broadcast to approved MAC addresses;
  "Blocks: Cross-AP device discovery (e.g., Apple TVs won't work across APs)"; "Allow your DHCP server's MAC address,
  or clients won't get IPs" ([U7]). IoT: Off ([U2]). IoT impact: blocks mDNS discovery (ESPHome / Home Assistant
  `_esphomelib._tcp`) unless the relevant MACs are allowed (inference from the vendor mechanism).
- **Proxy ARP** (ARP and IPv6 NDP answered by the AP). Default: not stated. IoT: Off ([U2]).
- **Client Device Isolation**. Default: not stated. [U1] calls it "ideal for guest or IoT networks"; [U2] lists it as
  Off for IoT. IoT impact: blocks device-to-device traffic including discovery and casting ([U7]); a Home Assistant
  host on the same SSID cannot reach isolated ESP32 nodes (inference).
- **Hide WiFi Name**. Default: not stated. IoT: Off ([U2]).
- **Group Rekey Interval**. Default: not stated. "We strongly recommend keeping the default setting" ([U1]); IoT recipe
  says Off ([U2]).
- **Multicast DNS (mDNS) Proxy** (gateway feature; modes Auto / Off / Custom). Default: "automatically enabled on newly
  created networks"; "All services are shared, unless manually disabled". Per-gateway limits on mDNS networks
  (Express / UXG Lite: 2; UDR / UDM: 30; others 50-60). The FAQ adds: "APs will forward all multicast traffic from wired
  to wireless clients, unless Multicast Filtering is enabled in WiFi settings" ([U8]; "Multicast Filtering" is a
  third name for the WiFi-side control, **label conflict**). Custom mode accepts entries in the form
  `_service._protocol.local` ([U8]), so `_esphomelib._tcp.local` could be added (inference; not named by vendor).
- **Private Pre-Shared Keys (PPSK)**: "requires the use of WPA2 encryption" ([U1]).
- **Wi-Fi 6/7-only mode, TWT, OFDMA, MU-MIMO, airtime fairness toggles**: no UniFi article retrieved names these as
  SSID settings (**label unverified**).

---

## 2. Cisco Catalyst 9800 / AireOS WLC

Primary sources:
- [C1] "Cisco Catalyst 9800 Series Configuration Best Practices",
  https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9800-series-wireless-controllers/guide-c07-743627.html
  (updated 2026-09-04; read in sections via the fetch tool; plain download refused with HTTP 403).
- [C2] "WPA3 Deployment Guide", https://www.cisco.com/c/en/us/products/collateral/wireless/catalyst-9100ax-access-points/wpa3-dep-guide-og.pdf
  (updated 2025-10-06; references the 17.8.1 configuration guide; IOS XE 17.12 behaviour noted).
- [C3] "Catalyst 9800 Event History Quick Reference" (doc 216863),
  https://www.cisco.com/c/en/us/support/docs/wireless/catalyst-9800-series-wireless-controllers/216863-catalyst-9800-event-history-quick-refere.html
  (shows DCA-driven channel changes in logs, reason "DCA Algorithm") [search-extracted].

### Settings

- **Channel width 2.4 GHz** (RF profile / DBS). Default: not stated for 2.4 GHz. [C1]: bonding "is not practical for
  2.4 GHz, as there are a very limited number of nonoverlapping 20-MHz channels available"; for 5 GHz "a 40 MHz channel
  width it's a safe bet", "In high density or industrial deployments you may need to go to 20 MHz".
- **DCA (Dynamic Channel Assignment) / RRM**. Default interval: "By default, the interval is set to 10 minutes";
  recommendation: "choose a longer interval in hours, for example between 4 and 6 hours" ([C1]). Avoid "DCA Cisco AP
  Load", "as it could trigger too frequent changes in DCA due to varying load conditions" ([C1]).
  Channel-change client impact: no Cisco document retrieved states whether DCA changes use CSA.
  [community] Cisco Community reply: "Whenever an AP's channel is changed clients will be briefly disconnected.
  Depending on client roaming behavior, clients may either reconnect to the same AP... or roam":
  https://community.cisco.com/t5/wireless/dca-droping-clients-every-10-minutes/m-p/3819221
- **Band Select** (per WLAN). Default: **disabled** ("Band select is configurable per WLAN and is disabled by default";
  "Do not use band select if you will deploy voice or video services") ([C1]). [community] Cisco staff: band select
  has no effect if 2.4 GHz is disabled.
- **Optimized Roaming**. Default: not stated. [C1]: "Optimized roaming should be disabled" because modern clients use
  802.11r/k/v. (Optimized Roaming disassociates clients by RSSI/data-rate thresholds; mechanism not quoted from [C1].)
- **802.11k** (neighbor list, dual-band). [C1]: enable with dual-band reporting; 802.11k "can cause disconnections or
  association failures on some legacy devices, so test before enabling". Default: not stated.
- **802.11v** (BSS Transition, BSS Max Idle, Directed Multicast Service). [C1]: keep the default options enabled
  (BSS Transition, BSS Max Idle, DMS); do not enable "Unsolicited transition request" (CLI only) or Optimized roaming.
- **802.11r Fast Transition** (Adaptive / Enabled / Disabled; "over the DS"). Default: **Adaptive FT enabled** on the
  C9800 ([C1]). [C1] revision history: recommendation changed (2024) to "set 802.11r mixed mode instead of adaptive
  802.11r": enable FT and select both FT and non-FT AKMs; keep "over the DS" disabled; clients without 802.11r cannot
  join an FT-only SSID.
- **WPA3 transition (WPA2+WPA3 Personal) / PMF (802.11w)**. [C2]: transition mode "should be used only when
  necessary"; in transition "it is optional to configure PMF. However, you cannot disable PMF"; "For WPA3, PMF is
  mandatory"; the transition-mode CLI example includes `no security ft` (802.11r off); SAE + FT needs 17.9 or later.
  Enterprise transition note: "Some older devices (like Wi-Fi 5) may not support transition method and may not be
  able to associate". **Transition Disable**: "not generally recommended"; "will cause the migrated clients to fail
  when moved to a location with WPA2 only". [C1]: legacy WPA2 PSK without PMF is listed "only for legacy clients".
  Wi-Fi 7 WLANs require WPA3 on all bands, beacon protection, GCMP-256 and mandatory PMF ([C1]), so a WPA2-only client
  cannot join a Wi-Fi 7 (MLO) WLAN (inference from the requirement list).
- **TKIP**: no Cisco document retrieved discusses TKIP defaults. [community] esp8266.com: an ESP8266 failed on a Cisco
  controller SSID set to WPA TKIP only.
- **DTIM period** (WLAN config sub-mode keyword `dtim`; per-band). Default for 9800: **not stated** in any Cisco 9800
  page retrieved. Other Cisco product lines document a default of 2 (Aironet autonomous AP help) or 2 (small-business
  WAP emulators); these do not apply to the 9800.
- **Data rates** (802.11b/g/n rates per band, Mandatory / Supported / Disabled). Default: not stated in [C1].
  [C1] guidance: "Disable all 11b rates, unless needed"; "Use 12Mbps mandatory as a default starting point for most
  networks"; "Use 24Mbps mandatory for well-designed high-density networks"; "Use 6 Mbps mandatory where range is
  prioritized"; "Disable all rates below the mandatory rate"; "Beacons are sent at the lowest mandatory rate";
  "Multicast is sent at the lowest mandatory data rate selected". [community] Forum posts report the 2.4 GHz global
  defaults as 1/2/5.5/11 Mbps mandatory "for compatibility". IoT impact (inference): disabling 11b rates is compatible
  with ESP32 (OFDM-capable) but shrinks the usable cell for a 1x1 low-power client.
- **Multicast** (multicast forwarding mode, CAPWAP multicast group, IGMP/MLD snooping). [C1]: multicast forwarding is
  "the recommended setting"; avoid CAPWAP group addresses "used by other protocols, such as 224.0.0.251, which breaks
  mDNS"; IGMP snooping recommended, but "some implementations don't send IGMP joins or refresh them properly".
- **mDNS** (per-WLAN bridging; mDNS gateway). Default: **mDNS bridging enabled per WLAN**; the mDNS gateway is the
  preferred design; client VLANs need an SVI only before 17.9.1 ([C1]). In high-density sites build a custom service
  list. ESPHome's `_esphomelib._tcp` would need to be in a custom service list if the gateway filters services
  (inference; Cisco does not name it).
- **ARP proxy** (`ipv4 arp-proxy` in the policy profile). Default: not stated. [C1]: recommended because the controller
  answers ARP for clients, which saves client battery. **Passive client** (`passive-client`): for headless devices
  with static IPs (printers); also enable `arp broadcast` on the client VLAN (central switching) or `no arp-caching`
  (Flex local switching).
- **DHCP Required**. Default: not stated. [C1]: can break voice, some Android/Linux clients and some printers; avoid on
  non-Windows WLANs. IoT impact (inference): ESPHome nodes with `manual_ip` (static) would be refused.
- **Session timeout / Idle timeout / Exclusion / broadcast key interval**. [C1]: session timeout **28800 s** recommended
  for all SSIDs; idle timeout **300 s** for high-density, **3600 s** "for clients that move in and out of coverage or
  sleep often"; enable exclusion (normally 60 s); "set the EAP broadcast key interval higher than" the idle timeout.
  Client exclusion default triggers include "Five consecutive 802.11 association failures" ([C1]); a mis-provisioned
  device in a fast retry loop is excluded for the exclusion period (inference).
- **Peer-to-peer blocking**: "Disable this feature for WLANs supporting voice or video services"; use on guest SSIDs
  ([C1]). Default: not stated.
- **Aironet IE**: for legacy Cisco voice devices, WGBs, CCKM ([C1]); default not stated.
- **SSIDs per radio**: "one to three SSIDs per radio band for an enterprise" ([C1]).
- **WMM policy** (Allowed / Required): **label unverified** for 9800. [community] IoTaWatt forum: an ESP8266 on a
  Cisco 2504 WLC connected only after the WLAN's WMM requirement was relaxed:
  https://community.iotawatt.com/t/wi-fi-issue-wmm-not-supported-resolved/4369
- **TWT, OFDMA, MU-MIMO, 802.11ax per-WLAN toggles**: not found in retrieved Cisco sources (**label unverified**).

---

## 3. Cisco Meraki MR

Primary sources (documentation.meraki.com; dates are each page's `dateModified`):
- [M1] "RF Profiles", .../Wireless/Operate_and_Maintain/User_Guides/Radio_Settings/RF_Profiles (2026-10-02)
- [M2] "Band Steering", .../Wireless/Operate_and_Maintain/User_Guides/Radio_Settings/Band_Steering (2026-09-17)
- [M3] "AI-RRM", .../Wireless/Operate_and_Maintain/User_Guides/Radio_Settings/AI_-_RRM (2026-10-16)
- [M4] "Troubleshooting Wireless Issues", .../Wireless/Troubleshooting_and_Support/Troubleshooting/Wireless_Issue_Resolution_Guide (2026-10-02)
- [M5] "Multicast-Unicast Conversion", .../Wireless/Operate_and_Maintain/How_Tos/Features_and_Integrations/Multicast-Unicast_Conversion (2026-09-18)
- [M6] "Broadcast Suppression and Control Technologies for MR Access Points", .../Wireless/Design_and_Configure/Architecture_and_Best_Practices/Broadcast_Suppression_and_Control_Technologies_for_MR_Access_Points (2026-10-01)
- [M7] "802.11k and 802.11r Overview", .../Wireless/Design_and_Configure/Architecture_and_Best_Practices/802.11k_and_802.11r_Overview (2026-09-16)
- [M8] "802.11w Management Frame Protection MFP", .../Wireless/Design_and_Configure/Architecture_and_Best_Practices/802.11w_Management_Frame_Protection_MFP (2026-09-16)
- [M9] "Roaming Technologies", .../Wireless/Design_and_Configure/Architecture_and_Best_Practices/Roaming_Technologies (2026-10-02)
- [M10] "Multi-SSID Deployment Considerations", .../Wireless/Design_and_Configure/Architecture_and_Best_Practices/Multi-SSID_Deployment_Considerations (2026-09-17)
- [M11] "Access Control", .../Wireless/Design_and_Configure/Configuration_Guides/Access_Control (2026-06-25)
- [M12] "Meraki Wireless for Enterprise Best Practices - Architecture / Security / RF Design",
  .../Platform_Management/Dashboard_Administration/Design_and_Configure/Architectures_and_Best_Practices/Meraki_Wireless_for_Enterprise_Best_Practices/
  (Architecture 2026-09-28; Security 2026-10-18; RF Design 2026-10-12)
- [M13] "WPA3 Encryption and Configuration Guide", https://documentation.meraki.com/MR/WiFi_Basics_and_Best_Practices/WPA3_Encryption_and_Configuration_Guide (undated on page)

### Settings

- **Channel Width** (RF profile). "Channel Width - Available only on 5/6 GHz" ([M1]); there is no 2.4 GHz width
  control, so 2.4 GHz runs 20 MHz (inference from the absent control). RF design table: 2.4 GHz 20 MHz ([M12] RF Design).
- **AutoChannel / Auto RF / AI-RRM**. "Autochannel on 2.4 GHz only uses channels 1, 6 and 11" ([M1]). Channel changes:
  "When the AP switches channels, it sends a Channel Switch Announcement (CSA) to all connected clients to help maintain
  their connection. **Many clients do not support CSA on the 2.4 GHz band, which means those clients will disconnect and
  must re-associate**" ([M4]). This is the clearest vendor statement found that automatic channel changes disconnect
  2.4 GHz clients. Mitigation: **Busy hour** (Auto or manual) "will avoid unnecessary RF changes during the defined period
  ... This will eliminate client disconnections or roaming due to channel changes"; exceptions are DFS, jammed channels
  and AP additions; Tx power changes are not avoided ([M3]). A "Channel Change Health" metric flags APs with more than
  four channel changes per day ([M3]). **Flexible Radio Assignment** in AI-RRM can switch off 2.4 GHz radios that add
  co-channel interference ([M3]); fewer 2.4 GHz APs means fewer roaming targets for 2.4-only clients (inference).
  RF profile changes "might take up to 60 minutes" to apply ([M1]).
- **Band selection / Band steering** (RF profile: "Dual band operation", "Dual band operation with Band Steering",
  "2.4 GHz", "5 GHz band only"). Vendor recommends "Dual-band with band steering" when 2.4 GHz support is needed ([M1]).
  Behaviour ([M2]): before MR 29.1, "APs will stop advertising that SSID in 2.4 GHz beacons. Since 2.4 GHz-only clients
  that rely on a passive scan will not 'see' that SSID... they might not be able to join"; from MR 29.1 the SSID is
  always in 2.4 GHz beacons, the first 2.4 GHz probe response is suppressed and later ones within 60 s are answered,
  and 802.11v-capable clients are actively steered every five minutes. Steering is 2.4 to 5 GHz only. Default: not stated.
- **Minimum bitrate** (RF profile, per band or per SSID). Default: not stated. Built-in RF profile templates use
  **12 or 24 Mbps** on 2.4/5 GHz (Outdoors: 6 Mbps) ([M1]). The troubleshooting test SSID uses "Minimum bitrate: 1"
  ([M4]). [M10]: "Legacy bit rates should be disabled on each SSID"; disabling them sets the lowest rate to 6 Mbps and
  "may reduce the connectivity options of 802.11b clients"; beacons default to 1 Mbps on 2.4 GHz.
- **RX-SOP** (RF profile). Migration default "-95 dBm"; values above -78 dBm should be tested at the cell edge
  ([M1], [M12] RF Design). IoT impact (inference): the AP ignores frames weaker than the threshold, so a weak 1x1 client
  at the cell edge can become deaf to the AP's receiver.
- **Client balancing**. Default: **off** for newly created networks ([M12] Architecture: "Client Balancing is turned off
  by default for newly created Meraki Networks"); active mode uses BSS-TM for 802.11v clients (MR 29+).
- **802.11k**: "enabled by default" ([M7]). **802.11v BSS-TM**: enabled by default from MR 29.1 ([M9]).
- **802.11r** (Disabled / Adaptive / Enabled). Default: **disabled** ([M9]). "some legacy devices may not connect to an
  802.11r network... a device audit is encouraged first" ([M9]). Adaptive 802.11r targets iOS devices and is WPA2 only
  ([M9], [M11]). "enabling/disabling 802.11r can cause clients to disassociate" ([M7]). Not available in NAT mode.
- **802.11w** (Disabled / Enabled / Required). Default: **disabled** ([M8]). "Some legacy devices that do not support
  802.11w may not be able to connect to an SSID even if in mixed mode. This may be due to the device improperly
  handling the advertised information contained within the beacons" ([M8]). For WPA3 Transition Mode, "It's recommended
  to set 802.11w to Enabled" ([M13]).
- **WPA encryption mode** ("WPA1 and WPA2" / "WPA2 only"; WPA3 options "WPA3 Transition Mode", "WPA3 only").
  Default: not stated in [M11]. "WPA1 and WPA2... is recommended for SSIDs that need to support Legacy devices that do
  not support WPA2" ([M11]). WPA2 is not permitted on 6 GHz ([M13]).
  [community] Meraki Community thread "ESP8266 and frequent reconnects fail with latest AP firmware MR 25.9" (MR 25.9
  era; thread now redirects to community.cisco.com): the poster found "WPA1 and WPA2" caused the failures and "WPA2 only"
  fixed them; a parallel report traced it to DHCP and fixed it with a static IP.
- **Multicast to unicast conversion** (Network-wide > General > Wireless Multicast to Unicast Conversion). Default:
  **enabled** on all MR APs ([M5]). Uses IGMP snooping (MLD for IPv6). "Currently mDNS traffic is not converted from
  multicast to unicast" ([M12] Architecture).
- **Proxy ARP**: "enabled by default on MR access points" ([M6]). **Broadcast/multicast suppression**: built in;
  "DHCP and ARP frames are excluded from the suppression engines" ([M6]). Neither has a documented off switch in [M6].
- **DTIM period**: no dashboard setting found in Meraki documentation (**label unverified / not exposed**).
  [community] Meraki Community "Adjust DTIM?" reply: no dashboard control found; suggested contacting support.
- **Bonjour Forwarding** (Access control). Forwards Bonjour requests from an SSID to chosen VLANs/services; the service
  VLAN cannot be the native untagged VLAN; client and server need an L3 path ([M11]). With Layer 2 LAN isolation, enable
  "Allow Bonjour forwarding exception" (MR 30.x+); then services on the **same** VLAN are not discoverable ([M11]).
- **Layer 2 LAN isolation / Wireless Client Isolation**. Default: disabled in bridge mode; **always on in NAT mode**
  ([M12] Security). NAT mode "will completely isolate your wireless devices, making roaming and mDNS impossible"
  ([M12] Architecture). IoT impact: an ESP32 on a NAT-mode SSID cannot be reached by a LAN-side Home Assistant
  (inference from the vendor mechanism).
- **Mandatory DHCP**. Default: **disabled**; when enabled, clients with static IPs cannot associate ([M11]).
- **Hide SSID**: exists in Access Control ([M11]); default not stated.
- **Multiple SSIDs**: "No more than 3 SSIDs should be enabled on any single access point" ([M10]).
- **Identity PSK** (IPSK, WPA1+WPA2 / WPA2 only): positioned for IoT devices without 802.1X ([M12] Security). Meraki's
  6 GHz migration design puts "legacy devices or IoT devices if IoT will be mostly PSK" on 2.4 GHz ([M12] Architecture).
- **TWT, OFDMA, MU-MIMO, 802.11ax-only toggles**: not found in retrieved Meraki pages (**label unverified**).

---

## 4. RUCKUS (RUCKUS One, SmartZone, Unleashed, ZoneDirector)

Primary sources:
- [R1] RUCKUS One Online Help, "Additional Network Settings",
  https://docs.cloud.ruckuswireless.com/ruckusone/userguide/GUID-DE6DA99E-CA9C-4A01-A9BE-05D4EB03E3ED.html
  (800-73868-001 Rev A, 12 February 2026)
- [R2] RUCKUS One, "Configuring Additional Settings for a Wi-Fi Network", .../GUID-8AE1D265-5C9B-4B71-9A5C-A57C3CFA586A.html
  (800-73868-001 Rev I, 7 October 2026)
- [R3] RUCKUS One, venue "Radio Settings", .../GUID-C1324048-5F2A-436C-A8BE-9B94BCB5CF14.html (Rev I, 7 October 2026)
- [R4] RUCKUS One, "Creating a Network That Uses a Passphrase (PSK/SAE)", .../GUID-EBBB942A-3E3B-4C02-9E2A-8E6E5F9AF5F1.html
  and "Supported Network Types and Security Protocols", .../GUID-DBDA5CC3-EF4C-4F31-B427-051284A78640.html (Rev I, 7 October 2026)
- [R5] SmartZone 5.1 SZ100/vSZ-E Administrator Guide, "ChannelFly and Background Scanning",
  https://docs.ruckuswireless.com/smartzone/5.1/sz100-vsze-administrator-guide/GUID-A4D634D2-1CB4-4D80-A16D-80BB64AD7005.html
  (SmartZone 5.1; older release, no newer equivalent page retrieved)
- [R6] ZoneDirector 10.2 User Guide, "Advanced Options" (WLAN),
  https://docs.ruckuswireless.com/zonedirector/10.2/GUID-A4A27D84-AFB9-43E2-88CA-419D718BD90C.html (800-71885-001 Rev A; legacy platform)

### Settings

- **Channel Selection Method** (Background Scanning / ChannelFly / Manual channel selection; per band). Default for
  2.4/5 GHz: not stated in [R3]; 6 GHz default ChannelFly. **Channel Change Frequency** (ChannelFly only) 1-100,
  default **33**; background scan interval default **20 s** on 2.4/5 GHz ([R3]).
  Vendor IoT-relevant guidance ([R5]): "if you have clients that do not support the 802.11h standard, ChannelFly may
  cause significant connectivity issues during the initial capacity assessment stage... If you have 2.4 GHz clients
  that do not support 802.11h, Ruckus recommends disabling ChannelFly for 2.4 GHz but leaving it enabled for the 5 GHz
  band." This is the only vendor statement found that ties auto-channel to a client capability (CSA/802.11h).
  [community] RUCKUS forum users report Ecobee thermostats and printers struggling with 2.4 GHz channel changes and fixing
  it by disabling background scanning / ChannelFly on 2.4 GHz or fixing channels 1/6/11:
  https://community.ruckuswireless.com/t5/To-Be-Moved/Channel-Fly-Background-Channel-Scan-Causing-2-4-GHz-Issues/m-p/43981
- **Bandwidth** (2.4 GHz: Auto / 20 MHz / 40 MHz). Default: not stated ([R3]).
- **Security** ([R4]): WPA2 (Recommended), WPA3, **WPA2/WPA3 mixed mode**, WPA, WEP (legacy only). In mixed mode the
  admin enters a **WPA2 Passphrase and a WPA3 SAE Passphrase** ("you must configure both WPA2 and WPA3 SAE passphrases
  separately"). IoT impact (inference): if the two passphrases differ, a client that picks SAE (an ESP32 with WPA3
  enabled sees SAE advertised) must have the SAE passphrase; provisioning one passphrase for "the network" can fail.
  [community] RUCKUS forum "WPA3 / WPA2 Issues with Control4 and other devices" (Unleashed 200.17): after an upgrade,
  devices only reconnected in WPA2/WPA3 mode once both passphrases were set identical; RUCKUS staff called it a bug:
  https://community.ruckuswireless.com/discussion/103045/wpa3-wpa2-issues-with-control4-and-other-devices
- **Management Frame Protection (802.11w)** (with WPA2): Disabled (**default**) / Optional / Required ([R4]).
  6 GHz radios support WPA3 only ([R4]).
- **Band Balancing** (venue: enabled by default; 2.4 GHz client-load % slider; Steering Mode **Basic (default)**:
  "Delays probe and authentication responses during connection time in a heavily loaded band", Proactive: adds
  802.11v BTM, Strict: forceful BTM) ([R3]). Per network: "Band Balancing (disabled for DPSK3 networks)... automatically
  disabled to prevent client connectivity issues" ([R2]). On ZoneDirector band balancing is disabled by default on all
  WLANs ([R6]). IoT impact (inference): Basic mode delays probe/auth responses on a loaded 2.4 GHz radio, which lengthens
  connect time for 2.4-only clients with short connect timeouts.
- **Load Balancing** (venue: default **OFF**, needs Background Scanning; network-level toggle "enabled by default")
  and **Sticky Client Steering** (default disabled; SNR threshold default 15 dB, Neighbor AP default 20%). "In Strict
  mode for non-802.11v clients, the Sticky Client Steering algorithm will send an IEEE 802.11 disassociation message to
  the client" ([R3]).
- **Join RSSI Threshold**, **Transient Client Management** (Join Wait Time / Join Expire Time / Join Wait Threshold),
  **Optimized Connectivity Experience (OCE)** with "RSSI-Based Association Rejection Threshold": optional toggles
  ([R1]); defaults not stated. ZD 10.2: transient-client RSSI threshold "below which the AP will withhold probe
  responses" ([R6]). IoT impact (inference): each delays or refuses association for weak or "transient" clients.
- **Agile Multiband (AMB)** (802.11k/v/u/r bundle), **Enable 802.11k neighbor reports**: optional toggles ([R1]);
  defaults not stated. 802.11r label in RUCKUS One: "802.11r Fast BSS Transition" (Enterprise AAA page, unavailable with
  GCMP-256) [search-extracted]. **SmartRoam**: **label unverified** in current docs.
- **DTIM Interval** 1-255 ([R1]). Default: not stated in RUCKUS One. ZD 10.2: "Setting the DTIM interval to a lower value
  results in more frequent DTIM messages, which can prevent mobile devices from going into power save mode" ([R6]).
  [community] An Unleashed forum post states the default DTIM is 2.
- **Data Rate Control (2.4 GHz & 5 GHz)** ([R2]): **BSS Min Rate** None / 1 / 2 / 5.5 / 12 / 24 Mbps (default not
  stated); **Mgmt Tx Rate** default **6 Mbps** (RUCKUS One; ZD 10.2 default 2 Mbps [R6]); **OFDM only (Disables 802.11b)**
  default **disabled**: "Higher minimum data rates improve overall network throughput but reduce the distance at which
  clients can remain connected".
- **Directed MC/BC Threshold** (0-5 in RUCKUS One [R1]): client count at which the AP stops converting group-addressed
  traffic to unicast ([R6]). Default: not stated. **Multicast Filter**, **Multicast Rate Limiting**: optional toggles ([R1]).
- **Proxy ARP**: default **disabled** (RUCKUS One [R2]).
- **Client Isolation**: default **disabled**; "Isolation Packets: Unicast, Multicast/broadcast, or Unicast and
  Multicast/broadcast" ([R2]). Isolating multicast/broadcast would block mDNS discovery between clients (inference).
- **Hide SSID**: default disabled ([R2]). **Max clients per radio**: default 100 (1-512) ([R2]).
- **Client Inactivity Timeout**: 60-86400 s; default not stated ([R1]). ZD 10.2: 1-10 minutes ([R6]).
- **GTK Rekey**: optional toggle "required for the periodic generation of a new group key" ([R1]); default not stated.
- **Airtime Decongestion**: optional toggle ([R1]).
- **Enable WiFi 6/7** (Wi-Fi 7 section): vendor text "When this feature is enabled, it allows legacy Wi-Fi 5 clients with
  out-of-date drivers to inter-operate with a Wi-Fi 6/7 AP" ([R1]); default not stated. **Enable Multi-Link operation
  (MLO)**: only with WPA3, WPA2/WPA3 mixed or OWE ([R1]).
- **Bonjour gateway / mDNS across VLANs**: not covered in retrieved RUCKUS pages (**label unverified**).
- [community] RUCKUS forum "ESP8266 Wemos D1 disconnect with Firmware higher than 200.12.10.105.109" (Unleashed R610,
  opened 2023-06-16): ESP32/ESP8266 clients dropped every 5-30 minutes on newer firmware; staff advised upgrading to 200.14
  and reading "reason=" codes in the AP support log; no resolution posted:
  https://community.ruckuswireless.com/discussion/60818/esp8266-wemos-d1-disconnect-with-firmware-higher-than-200-12-10-105-109

---

## 5. HPE Aruba Networking (Instant / AOS 8 / AOS 10 / Central)

Direct download of `arubanetworking.hpe.com/techdocs` returned HTTP 403 for every page tried. Settings below come from
the Aruba Central On-Premises help mirror (downloadable) and from search extracts of techdocs pages.

Primary sources:
- [A1] Aruba Central On-Premises 2.5.2 help, "Configuring Wireless Network Profiles on Instant APs",
  https://help.centralon-prem.arubanetworks.com/2.5.2/documentation/online_help/content/nms-on-prem/access-points/cfg/networks/conf_wlan_ssid.htm
  (Central On-Prem 2.5.2; undated; older than current AOS 10 docs)
- [A2] Aruba Central On-Premises 2.5.3 help, "Configuring ARM Features",
  https://help.centralon-prem.arubanetworks.com/2.5.3/documentation/online_help/content/nms-on-prem/access-points/cfg/radio-mgmt/conf_arm_features.htm (undated)
- [A3] AOS 10 "ClientMatch", https://arubanetworking.hpe.com/techdocs/aos/aos10/services/clientmatch/ [search-extracted]
- [A4] Instant CLI reference "wlan ssid-profile", https://arubanetworking.hpe.com/techdocs/CLI-Bank/Content/instant/wlan-ssid-prof.htm [search-extracted]
- [A5] AOS 8.3 Web Help (archived) "Channel Switch Announcement" and CLI-Bank "rf dot11a-radio-profile",
  https://arubanetworking.hpe.com/techdocs/Archived/AOS-8/ArubaOS_83_Web_Help/Content/ArubaFrameStyles/AP_Config/name_group_ap_channl_swtch_announc.htm,
  https://arubanetworking.hpe.com/techdocs/CLI-Bank/Content/aos8/rf-11a-rad-pro.htm [search-extracted]
- [A6] AOS Wi-Fi 7 "Planning and deployment", https://arubanetworking.hpe.com/techdocs/aos/wifi-design-deploy/generations/wifi7/plan-deploy/
  and "WPA3-Enterprise", https://arubanetworking.hpe.com/techdocs/aos/wifi-design-deploy/security/modes/wpa3-enterprise/ [search-extracted]
- [A7] AOS 10 "Architecture of the AirGroup technology", https://arubanetworking.hpe.com/techdocs/aos/aos10/services/airgroup/architecture/ [search-extracted]

### Settings

- **Broadcast filtering** (`broadcast-filter`: All / ARP / Unicast-ARP-Only / Disabled). Default: **ARP** ([A1]: "By
  default, the Instant AP is configured to ARP mode"; also [A4]). ARP mode "drops broadcast and multicast frames except
  DHCP and ARP, IGMP group queries, and IPv6 neighbor discovery protocols. Additionally, it converts ARP requests to
  unicast" ([A1]). IoT impact: **mDNS (224.0.0.251) is multicast and is not in the ARP-mode exception list**, so
  wired-to-wireless mDNS (e.g. Home Assistant queries to ESPHome nodes) is dropped by default on Instant unless
  AirGroup or DMO handles it (inference from the vendor list). [community] Airheads: "broadcast filtering set to
  DISABLED should do the trick" for a Sonos mDNS issue (2023). Note: a Central 2.5.8 page is reported to say broadcast
  filtering is disabled by default on AP (AOS 10) [search-extracted], so the default differs by platform.
- **DTIM Interval** (`dtim-period`). Default: **1** ("The default value is 1, which means the client checks for buffered
  data on the Instant AP at every beacon. You can also configure a higher DTIM value for power saving") ([A1]).
  Central microbranch (AOS 10) range 1-10 beacons, default 1 [search-extracted].
- **Multicast transmission optimization**: default **disabled**; when enabled multicast goes at up to 24 Mbps based on
  the lowest client unicast rate; default multicast rate is 1 Mbps (2.4 GHz) / 6 Mbps (5 GHz) ([A1]).
- **Dynamic Multicast Optimization (DMO)**: converts multicast streams to unicast; must be enabled on all SSIDs in the
  same VLAN; **DMO channel utilization threshold** default **90%** ([A1]). DMO default: not stated in the text retrieved.
- **Transmit Rates (Legacy Only)**: 2.4 GHz default min **1 Mbps**, max 54 Mbps; 5 GHz min 6 Mbps ([A1]).
  Basic/supported rate labels (`a-basic-rates`, `g-basic-rates`, etc.) **label unverified** from fetched text.
- **Band Steering Mode** (Prefer 5 GHz / Force 5 GHz / Balance Bands / Disable; newer "Prefer higher band") ([A2]).
  Default: not stated in [A2]. [community] Older Airheads posts say Aruba recommends Prefer 5 GHz and that ClientMatch
  overrides legacy band steering.
- **Client Match / ClientMatch**. [A2] (Instant via Central On-Prem): "The Client Match option is disabled by default";
  calculating interval default 3 s; threshold default 5. AOS 10 behaviour ([A3]): moves use 802.11v BSS Transition first;
  after 5 or more failed BTM attempts ClientMatch falls back to a **deauth move** that deauthenticates the client and
  blocks it from other radios for a period; band steering blocks 2.4 GHz association for clients known to be 5/6 GHz
  capable, acting on 2.4 GHz clients worse than -45 dBm toward targets better than -65 dBm; un-steerable clients are
  listed for 24-48 h; load-balancing steers use 802.11v only. IoT impact (inference): a 2.4-only ESP32 should not be
  band-steered, but sticky-client steering of a non-11v client is by deauth.
- **ARM channel control** ([A2]): **Client Aware** default enabled ("When the Client Match mode is disabled, an IAP may
  change to a more optimal channel, which disrupts current client traffic"); backoff time default 240 s; free channel
  index default 25. **Wide Channel Bands** (40 MHz on 2.4 / 5 GHz): "If the AP density is low, enable in the 2.4 GHz
  band" ([A2]); default not stated. **AirMatch** (AOS 8/10 central RF planning): `deploy-hour` selects the hour updates
  are pushed [search-extracted]; AirMatch default 2.4 GHz width **label unverified**.
- **Channel Switch Announcement** (AOS 8 radio profile, `csa`): default **disabled**, `csa-count` default 4 ([A5]):
  "Clients must support CSA in order to track the channel change without experiencing disruption."
- **WPA3 / transition** ([A1] labels): Key Management "WPA-2 Personal", "WPA Personal", "Both (WPA-2&WPA)",
  "WPA-3 Personal"; with WPA3 selected, toggles **WPA3 Transition** and **Legacy Support** appear. Defaults: not stated
  in [A1]. AOS 10 / Wi-Fi 7 ([A6]): transition mode advertises WPA2-PSK alongside SAE with PMF optional on 2.4/5 GHz;
  `sae-sub-mode` options legacy / mix-mode / gcm256-only-mode (transition not supported with gcm256-only-mode);
  WPA3-Enterprise CCM-128 transition is enabled by default from AOS 10.5 [search-extracted].
  [community] Airheads: transition mode is the default for IAP and AOS 10, and "there are a bunch of wireless devices out
  there that don't operate very well when transition mode is enabled"; suggested fix was disabling it for the failing
  device's SSID: https://airheads.hpe.com/discussion/wifi-and-samsung-smart-tvs
- **Management Frame Protection** toggle ([A1]). Default: not stated. TKIP appears only under WPA/"Both" modes ([A1]).
- **802.11k / 802.11v / 802.11r** toggles ([A1]). Defaults: not stated in retrieved text.
- **Inactivity timeout**: default **1000 s** (60-3600 s in Central; up to 86400 in CLI) ([A1], [A4]).
- **Max clients threshold**: default **64** (0-255) in [A1]; current CLI reference reportedly 0-1023, default 1023
  [search-extracted, A4]. Default differs by release.
- **Local Probe Request Threshold** and **Min RSSI for auth request** ([A1]): ignore probes / refuse auth below an RSSI.
  Defaults: not stated. IoT impact (inference): weak 1x1 clients at the cell edge can be ignored.
- **Deny inter user bridging**, **Deny Intra VLAN Traffic** ([A1]): client-to-client blocking. Defaults: not stated.
- **WiFi Multimedia Power Save (U-APSD)** ([A1]): checkbox; default not stated.
- **Hide SSID** ([A1]); **Band** (2.4 GHz / 5 GHz / All, default **All**) ([A1]).
- **Enable 11ax** per SSID: "By default, VHT is enabled on all SSIDs" ([A1]; wording appears copy-pasted from the
  11ac entry). An HE-only / "11ax only" mode is **label unverified**.
- **Airtime Fairness Mode** (Default Access / Fair Access / Preferred Access) ([A2]); default label "Default Access"
  is listed first, default not explicitly stated.
- **AirGroup** (mDNS/SSDP across VLANs). AOS 10 splits AirGroup into a Central service plus an AP mDNS module ([A7]).
  When enabling AirGroup in Central On-Prem, "mDNS (Bonjour) and SSDP (DLNA/UPNP) check-boxes are selected by default"
  [search-extracted]. Whether AirGroup can carry custom service types such as `_esphomelib._tcp` was not found
  (**gap**).

---

## 6. Vendor statements that name IoT / ESP-class failures

| Vendor | Statement | Source |
|---|---|---|
| UniFi | Full IoT recipe: 2.4 GHz, WPA2, PMF off, band steering / BSS transition / 802.11r / UAPSD / proxy ARP / multicast enhancement / multicast control / isolation / group rekey off, DTIM and min rate Auto | [U2] 2026-09-23 |
| UniFi | U7 (WiFi 7) APs: separate 2.4 GHz-only WPA2 SSID for IoT | [U3] 2026-10-07 |
| UniFi | Multicast Enhancement: "Some smart home devices may require it to be disabled" | [U4] 2026-10-08 |
| Meraki | "Many clients do not support CSA on the 2.4 GHz band... will disconnect and must re-associate" | [M4] 2026-10-02 |
| Meraki | Pre-MR 29.1 band steering hides SSID from 2.4 GHz beacons; passive-scan 2.4-only clients may not join | [M2] 2026-09-17 |
| Meraki | 802.11w "Enabled" (mixed) can still block some legacy devices | [M8] 2026-09-16 |
| RUCKUS | Disable ChannelFly on 2.4 GHz if 2.4 GHz clients lack 802.11h | [R5] SZ 5.1 |
| RUCKUS | Band balancing auto-disabled on DPSK3 (WPA2/WPA3 mixed) "to prevent client connectivity issues" | [R2] 2026-10-07 |
| Cisco | 802.11k "can cause disconnections or association failures on some legacy devices" | [C1] 2026-09-04 |
| Cisco | Idle timeout 3600 s for clients that "sleep often"; ARP proxy saves client battery | [C1] 2026-09-04 |
| Aruba | CSA disabled by default; clients must support CSA to follow a channel change without disruption | [A5] AOS 8.3 (archived) |

No vendor document retrieved names ESP32 or ESP8266. All ESP-named reports are **[community]**: UniFi (Home Assistant
forum, min data rate / Multicast Enhancement), Meraki (MR 25.9, "WPA1 and WPA2" vs "WPA2 only"), RUCKUS (Unleashed
firmware drops, unresolved), Cisco (WMM required / TKIP-only on older WLCs).

---

## 7. Cross-vendor table

Cells: UI or CLI name (default). "n/s" = default not stated in retrieved vendor docs. "unverified" = label unverified.

| Setting | UniFi | Cisco 9800 | Meraki MR | RUCKUS (One / SZ / ZD) | Aruba (Instant / AOS) |
|---|---|---|---|---|---|
| 2.4 GHz channel width | Channel width in Radios (n/s; vendor says 20 MHz) | RF profile / DBS (n/s; vendor: wide not practical on 2.4) | not configurable (only 5/6 GHz) | Bandwidth Auto/20/40 (n/s) | Wide Channel Bands (n/s; 40 MHz only "if AP density is low") |
| Auto channel | Channel AI (manual Optimize/Apply) | DCA (interval 10 min; rec. 4-6 h) | AutoChannel / AI-RRM, Busy hour | Channel Selection Method: ChannelFly (freq 33) / Background Scanning (20 s) / Manual | ARM / AirMatch (`deploy-hour`); Client Aware (enabled) |
| CSA on channel change | n/s | n/s | sends CSA; many 2.4 GHz clients ignore it | 802.11h caveat for ChannelFly | CSA (disabled), csa-count (4) |
| Security, transition | Security Protocol WPA2/WPA3 (WPA2/3 default) | WPA2+WPA3 transition (use only when necessary) | WPA3 Transition Mode (n/s) | WPA2/WPA3 mixed mode, two passphrases | WPA3 Transition + Legacy Support (n/s); default-on per community/AOS 10.5 Enterprise |
| PMF | PMF (Optional; Disabled on WPA2-only) | 802.11w (optional in transition, cannot disable) | 802.11w (Disabled) | Management Frame Protection (Disabled) | Management Frame Protection (n/s) |
| TKIP / WPA1 | unverified | n/s | WPA1 and WPA2 / WPA2 only (n/s) | WPA (legacy) | WPA Personal / Both (WPA-2&WPA) |
| IoT compatibility switch | Enhanced IoT Connectivity (n/s) | none found | none found | none found | none found |
| Band steering | Band Steering (enabled; 11v based) | Band Select (disabled) | Dual band operation with Band Steering (n/s) | Band Balancing (venue enabled, mode Basic) | Band Steering Mode (n/s) / ClientMatch |
| Client kicking | Minimum RSSI (n/s), Interference Blocker, Roaming Assistant | Optimized Roaming (rec. disabled) | RX-SOP (-95 dBm on migration); Client balancing (off) | Sticky Client Steering (disabled), Join RSSI Threshold, OCE RSSI rejection | ClientMatch (disabled in Central On-Prem 2.5.3 doc), Min RSSI for auth request |
| 802.11r | Fast Roaming (n/s; vendor recommends on) | Fast Transition (Adaptive enabled; rec. mixed mode) | 802.11r (Disabled) | Agile Multiband / 802.11r FT (n/s) | 802.11r (n/s) |
| 802.11k | unverified | 802.11k neighbor list (n/s) | 802.11k (enabled) | Enable 802.11k neighbor reports (n/s) | 802.11k (n/s) |
| 802.11v | BSS Transition (enabled) | BSS Transition (keep default on) | BSS-TM (enabled MR 29.1+) | via AMB / Proactive band balancing | 802.11v (n/s) |
| DTIM | 802.11 DTIM Period (1 on 2.4, 3 on 5/6) | `dtim` (n/s) | not exposed | DTIM Interval 1-255 (n/s; community: 2) | DTIM Interval (1) |
| Multicast to unicast | Multicast Enhancement / Multicast to Unicast (n/s) | Multicast VLAN, DMS via 11v (n/s) | Wireless Multicast to Unicast Conversion (enabled; not applied to mDNS) | Directed MC/BC Threshold (n/s) | Dynamic Multicast Optimization (n/s; threshold 90%) |
| Broadcast/multicast filter | Multicast and Broadcast Control (n/s) | n/s | built-in suppression (DHCP/ARP exempt) | Multicast Filter (n/s) | Broadcast filtering (ARP on Instant) |
| Proxy ARP | Proxy ARP (n/s) | `ipv4 arp-proxy` (n/s; recommended) | Proxy ARP (enabled) | Proxy ARP (disabled) | part of broadcast-filter ARP |
| Min / legacy data rates | Minimum Data Rate Control (n/s) | per-band data rates (n/s; rec. 12 Mbps mandatory) | Minimum bitrate (templates 12/24) | BSS Min Rate (n/s), OFDM only (disabled), Mgmt Tx Rate (6) | Transmit Rates Legacy Only (min 1 Mbps) |
| Wi-Fi 6/7 / MLO | MLO (n/s; forces WPA3) | Wi-Fi 7 profile (WPA3 + GCMP-256 + PMF required) | unverified | Enable WiFi 6/7 (n/s), MLO | Enable 11ax (enabled) |
| TWT / OFDMA / MU-MIMO | unverified | unverified | unverified | unverified | unverified |
| Client isolation | Client Device Isolation (n/s) | Peer-to-peer blocking (n/s) | Layer 2 LAN isolation (disabled bridge; forced in NAT) | Client Isolation (disabled) | Deny inter user bridging (n/s) |
| mDNS across VLANs | mDNS Proxy on gateway (Auto on new networks) | mDNS gateway (bridging enabled per WLAN) | Bonjour Forwarding (n/s) | unverified | AirGroup (mDNS/SSDP boxes selected when enabled) |
| GTK rekey | Group Rekey Interval (n/s) | EAP broadcast key interval (n/s) | unverified | GTK Rekey (n/s) | unverified |
| Idle timeout | unverified | idle timeout (n/s; rec. 300 / 3600 s) | unverified | Client Inactivity Timeout (n/s) | Inactivity timeout (1000 s) |
| Session timeout | unverified | session timeout (n/s; rec. 28800 s) | unverified | unverified | unverified |
| Max clients | unverified | n/s | unverified | Max clients per radio (100) | Max clients threshold (64; newer CLI 1023) |
| U-APSD | UAPSD (n/s) | unverified | unverified | unverified | WiFi Multimedia Power Save (U-APSD) (n/s) |
| Hide SSID | Hide WiFi Name (n/s) | broadcast SSID (n/s) | Hide SSID (n/s) | Hide SSID (disabled) | Hide SSID (n/s) |
| Mandatory DHCP | n/a found | DHCP Required (n/s; avoid on non-Windows) | Mandatory DHCP (disabled) | Force DHCP (ZD; n/s) | unverified |

---

## 8. Coverage gaps

- Cisco 9800 DTIM default, 2.4 GHz default data-rate set, WLAN WMM policy default, PMF default for a new WPA2 WLAN,
  default idle/session timeouts, TWT/OFDMA toggles: not found in retrievable Cisco pages.
- Cisco AireOS-specific pages were not retrieved separately; the 9800 best-practice guide is the basis.
- Meraki: no DTIM control, no WPA encryption mode default, no TKIP or TWT detail in vendor docs.
- RUCKUS: current SmartZone 7.x WLAN guide was not retrievable; ChannelFly guidance is from SmartZone 5.1. Unleashed-
  specific docs not retrieved. DTIM, inactivity timeout and 802.11r/k defaults not stated. No Bonjour gateway page found.
- Aruba: techdocs blocked direct download; AOS 10 defaults for 802.11r/k/v, MFP, WPA3 transition (Personal), DMO,
  band steering mode and AirMatch 2.4 GHz width come only from search extracts or community posts. The Instant
  ClientMatch default (Central On-Prem doc says disabled) conflicts with community statements that it is enabled.
- No vendor doc in this set names ESP32/ESP8266; all ESP-named evidence is community.
