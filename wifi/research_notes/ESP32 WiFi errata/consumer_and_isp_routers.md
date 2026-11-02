# Consumer and ISP routers: settings that affect ESP32-class clients

Research notes for the "ESP32 WiFi errata" guide. Scope: consumer routers, mesh systems and ISP gateways.
All sources were retrieved on 2026-10-20. "Updated" dates are the dates shown on each vendor page; "undated"
means the page shows no date.

Conventions:
- **label unverified**: the setting exists in community reports but no vendor page in these notes gives its exact UI label.
- **default: not stated**: no vendor source states a default. These notes do not guess defaults.
- "IoT impact" covers what the setting does to a 2.4 GHz, 1x1, 802.11b/g/n (C6: 11ax 20 MHz), WPA2 or limited-WPA3,
  power-save client. Where the vendor gives no mechanism, the note says so; the ESP32-side mechanism belongs to
  the Espressif notes, not here.
- Community-forum material is marked **[community]** and is never the only basis for a setting name or default.

---

## 1. TP-Link: Archer routers

- **Smart Connect** (exact label in the Archer AX73 V1 user guide, Wireless Settings): "assign[s] your devices to best
  wireless bands". Default: not stated. IoT impact: one SSID for all bands, so a phone on 5 GHz cannot provision
  a 2.4 GHz-only device "on the same network" by band. Official IoT guidance: the Tapo setup FAQ says "Ensure your home Wi-Fi network
  is on 2.4 GHz". Source: https://www.tp-link.com/us/user-guides/archer-ax73_v1/chapter-6-wireless-settings (undated user guide);
  https://www.tp-link.com/us/support/faq/2615/ (updated 2026-09-04).
- **Security** drop-down: "None", "WPA/WPA2-Personal", "WPA2/WPA3-Personal", "WPA/WPA2-Enterprise" (AX73 V1; no standalone
  WPA3-Personal on that model). Default: not stated ("don't change the default settings unless necessary").
  Official IoT guidance: the Tapo FAQ says to set "encryption method to WPA2". Sources: AX73 guide above; FAQ 2615.
- **Channel / Channel Width** (2.4 GHz). Defaults: Channel "Auto" is recommended. Width values are not listed in the guide text.
  Official IoT guidance (Tapo FAQ 2615): "set channel to 1, 6, or 11; bandwidth to 20 MHz; and encryption method to WPA2".
  This is the most specific vendor-published 2.4 GHz IoT recipe found for any brand.
- **Mode** (transmission mode). Default: "leave it at default". The mode values are not listed in the guide text, so the
  **"802.11b/g/n mixed" / "802.11ax only" labels are unverified** for Archer.
- **OFDMA**: default **disabled** (AX73 V1). **TWT** (Target Wake Time): default **disabled** (AX73 V1). The guide says OFDMA
  gives full benefit only when clients support it. Some models have no OFDMA toggle **[community: TP-Link moderator on AX23]**.
- **Airtime Fairness**: default not stated. **WMM**: default not stated. **AP Isolation**: "Prevents connected wireless devices
  from accessing each other"; default not stated.
- **Beacon Interval**: 40–1000 ms, default **100**. **DTIM Interval**: 1–15, default **1**. **RTS Threshold**: default 2346.
  **Group Key Update Period**: default **0** (no rekey). **Transmit Power**: High/Middle/Low, default **High**. (AX73 V1 guide.)
  IoT impact: DTIM 1 means a DTIM beacon every 100 ms, so a power-save client must wake for each one to catch broadcast and
  multicast frames. The vendor does not discuss power-save clients.
- **IoT Network** (Advanced > Wireless > IoT Network; Tether: More > IoT Network): a "dedicated wireless network" for IoT
  devices that "enhances their connection stability". You can enable a 2.4 GHz and/or 5 GHz IoT SSID. Security options in
  Tether: "Encrypted", "Enhanced Open", "No Password". The FAQ does not say whether WiFi 6 features or WPA3 are switched off on
  this SSID, or whether it is isolated from the main LAN. Source: https://www.tp-link.com/us/support/faq/3775/ (updated 2026-05-08).

## 2. TP-Link: Deco mesh

- **Combined SSID**: Deco broadcasts one name for all bands. To get a 2.4 GHz-only network, use the IoT Network or the 2.4 GHz guest network.
- **IoT Network** (Deco app: More > IoT Network). Toggle it on, then set name and password. **Bands**: "2.4GHz" or "5GHz".
  **Security**: "WPA2", "WPA/WPA2", "None". No WPA3 option is listed. Official guidance: set it up **before** pairing devices
  "to avoid band mismatch". The same FAQ (Q4) also suggests enabling 5 GHz on the IoT network to offload 2.4 GHz, which
  contradicts its own 2.4 GHz advice. Source: https://www.tp-link.com/us/support/faq/4420/ (updated 2026-07-02).
- **Fast Roaming** (More > Advanced): 802.11r. Official guidance: turn it off if a device "cannot connect at all" (FAQ 4420).
  FAQ 3039 explains that clients that don't support 802.11r "can't read its related information in Deco's Beacon frames" and
  may fail to connect or disconnect. Default: **not stated** (community reports conflict). Sources: FAQ 4420;
  https://www.tp-link.com/us/support/faq/3039/ (updated 2021-04-12).
- **Beamforming** (More > Advanced): turn it off if a device "disconnects or times out frequently" (FAQ 4420). Not on all models.
- **Wireless Network Mode** (More > Advanced): "Optimal Performance" / "High Capacity" in the screenshot ("High Capacity or
  Stable" in the text). Use High Capacity for more than 20 smart-home devices or when devices drop. Wi-Fi 7 and select 6E models only.
- **Device Isolation** (Security > Device Isolation): keep it **off** so HomeKit and Google Home can discover devices (FAQ 4420).
- **Mesh Technology** (per client): disable it for stationary clients to stop roaming suggestions. The FAQ says clients "may refuse
  the roaming suggestion or respond slowly". Source: https://www.tp-link.com/us/support/faq/3038/ (updated 2022-07-22).
- **Generic "client won't connect" FAQ**: (1) test with a **guest network with no security on 2.4 GHz only**; (3) no special
  characters in SSID or password; (4) "Change the wireless security of your network to WPA2"; (6) "Disable the 'Beamforming' and
  'Fast Roaming' Features". Source: https://www.tp-link.com/us/support/faq/3669/ (updated 2023-07-12).
- **WiFi 6 / OFDMA / TWT toggles on Deco**: not found in official sources (**gap**).

## 3. ASUS (ASUSWRT, AiMesh)

- **Enable Smart Connect** (Wireless > General on firmware older than 3.0.0.6.102_35404). On newer firmware (Interface 1) it is
  **Network > Main network profile**: tick only the band you want, then "Add Network" for another SSID. App label: "Dual-Band /
  Tri-Band Smart Connect". **Smart Connect Rule** has Steering Trigger Condition, STA Selection Policy, Interface Select and
  Qualify Procedures, and Bounce Detect. VHT = "AC only" blocks 802.11n-only clients. Default on/off: not stated.
  Source: https://www.asus.com/support/faq/1012132/ (updated 2024-12-09).
- **Official IoT FAQ, WiFi 6 routers**: "How to improve compatibility of IoT device with ASUS WiFi 6 (802.11ax) router?".
  Under Wireless > General: turn off **Enable Smart Connect** and pick a band, disable **802.11ax / WiFi 6 mode**, disable
  **Wi-Fi Agile Multiband**, disable **Target Wake Time**, disable **Protected Management Frames**. The stated rationale is
  that when "802.11ax-only OFDMA conversations are occurring, RTS/CTS mechanisms will be used to defer legacy transmissions".
  Defaults: not stated. Source: https://www.asus.com/us/support/FAQ/1042475 (updated 2024-07-22).
- **Official IoT FAQ, WiFi 7 (BE) routers**: the main network defaults to **WPA2/WPA3-Personal**. The **IoT network defaults to
  WPA2-Personal** and gets an "_IoT" suffix on its name. Steps: put the device on the IoT SSID; disable **WiFi 7 mode** on the
  main profile if the device lacks WiFi 7; disable **MLO** (Wireless > MLO, "Enable MLO" is **on by default**); after a firmware
  update, factory reset. Source: https://www.asus.com/us/support/FAQ/1054763 (updated 2025-06-03).
- **IoT Network** (Guest Network Pro > IoT Network; renamed **[Network]** from 3.0.0.6.102_35404; earlier name "Smart home
  Master"). Needs 3.0.0.6.102_34312+ (FAQ 1053540) or _34946+ (FAQ 1053665); the two FAQs disagree.
  **"Use same subnet as main network"** is **enabled by default**. ASUS advises disabling it "to create a dedicated IoT Network",
  but local-discovery apps then need cross-subnet reachability. The band and WiFi 6 feature state of the IoT SSID are not
  documented in the FAQ. Sources: https://www.asus.com/us/support/FAQ/1053540 (updated 2025-08-20);
  https://asus.com/support/faq/1053665 (updated 2026-08-13).
- **Protected Management Frames** (Wireless > General). Choosing WPA3 "will forcibly enable" it. Guidance: "Some older devices
  may not support WPA3, it is recommended to use WPA2 or IoT network." Option labels (Disable/Capable/Required) appear only in the
  screenshot, so they are **unverified in text**. Default: not stated. Source: https://www.asus.com/us/support/faq/1042472/ (updated 2025-02-04).
- **Channel bandwidth** (Wireless > General): "In default, ASUS router will adjust the channel bandwidth automatically". 2.4 GHz
  allows 20/40 MHz for 11n. No IoT advice. **20/40 MHz coexistence label: unverified** for ASUS.
  Source: https://www.asus.com/us/support/FAQ/1011431 (updated 2026-07-02).
- **Roaming assistant** (Wireless > Professional, per band). "Disconnect clients with RSSI lower than **-70 (default value)**
  dBm". Enabled/disabled default: not stated. IoT impact: an AP-side kick of a weak-RSSI client. A 2.4 GHz-only sensor at the
  edge of coverage with no better AP gets disconnected repeatedly. ASUS gives no IoT guidance.
  Source: https://www.asus.com/us/support/faq/1036730/ (updated 2025-09-18).
- **Wireless > Professional** (2.4 GHz list): **DTIM Interval** (default not stated in the FAQ), **Beacon Interval** (default
  **100 ms**), **Enable WMM APSD**, **Airtime Fairness**, **OFDMA/802.11ax MU-MIMO**, **Target Wake Time**, **Enabled IGMP
  Snooping**, **Tx power adjustment**, **Multicast Rate (Mbps)**, **Explicit Beamforming**, **Universal Beamforming**, and
  **Set IP Isolated** (the page's label; commonly called "Set AP Isolated"). The page gives no defaults except Beacon Interval
  and says "default values are recommended". Source: https://www.asus.com/us/support/faq/1011438/ (updated 2025-09-12).
- **AiMesh device binding** (AiMesh > Topology > client > "Bind"; app: Devices > ALL > device > Bind). Firmware later than
  3.0.0.4.386. If the bound node goes off, the device moves; if the signal is weak, the device "can go offline". This is the
  vendor way to pin a stationary ESP32 to one node. Source: https://www.asus.com/in/support/faq/1046957/ (updated 2026-03-03).
- **Asuswrt-Merlin**: no official Merlin documentation was consulted (**gap**). Merlin inherits stock ASUSWRT labels.

## 4. NETGEAR: Nighthawk routers

- **Enable Smart Connect** (BASIC > Wireless, or Settings > Setup > Wireless Setup). Default: "might or might not be disabled
  by default" depending on model. Source: https://kb.netgear.com/25346/What-is-Smart-Connect-and-how-do-I-enable-or-disable-it-on-my-Nighthawk-router (updated 2025-07-07).
- **Enable AX** (Wireless Setup): clear it to disable WiFi 6. Default: "By default, WiFi 6 features are enabled on all NETGEAR
  WiFi 6 routers." The KB does not say which features (OFDMA, TWT) this toggle covers. Source:
  https://kb.netgear.com/000060387/How-do-I-enable-or-disable-WiFi-6-features-on-my-NETGEAR-router (updated 2025-07-07).
- **Enable 20/40 MHz Coexistence** (ADVANCED > Advanced Setup > Wireless Settings): **enabled by default**. The 2.4 GHz radio
  uses 40 MHz until it detects a neighbouring 40 MHz network, then falls back to 20 MHz. IoT impact: favourable for a 20 MHz
  client, because clearing it pins 40 MHz in a crowded band. Source: https://kb.netgear.com/app/answers/detail/a_id/30228 (updated 2025-07-07).
- **WiFi 7 security default and IoT fix**: Nighthawk and Orbi WiFi 7 default to **WPA2-PSK + WPA3-Personal**. Nighthawk has
  **no dedicated IoT network** (at article date). Option 1: turn off **Enable Smart Connect** and set both bands to mixed WPA
  modes (this lowers security network-wide). Option 2: **Enable Guest Network** with **"WPA-Personal + WPA2-Personal"**
  ("a good balance between security and compatibility"). Source:
  https://kb.netgear.com/000066695/How-to-resolve-issues-connecting-devices-to-your-NETGEAR-WiFi-7-network (updated 2025-07-07).
- **Guest network LAN access**: if the phone app must discover the device, the label **"Allow guests to see each other and access
  my local network"** is reported **[community: NETGEAR staff reply]**. **Label unverified** in KB.
- **[community]** RS700 firmware 1.0.9.6 (Jul 2025): legacy 2.4 GHz devices reportedly failed on WPA2/WPA3 mixed with Smart
  Connect. Workaround: Smart Connect off or WPA2-only. https://community.netgear.com/discussions/nighthawk-wifi-7-be/rs700-firmware-update-1-0-9-6/2460988/replies/2463335

## 5. NETGEAR: Orbi mesh

- **Combined SSID, no split**: "Separating the 2.4GHz and 5GHz frequencies into two different networks is not supported at this
  time" (Orbi Cable, WiFi 5, Voice, WiFi 6, Cellular, RBE773). Source:
  https://kb.netgear.com/000062547/Can-I-choose-if-my-Orbi-router-broadcasts-separate-WiFi-networks-for-2-4GHz-and-5GHz (updated 2025-07-07).
- **Enable IoT Network** (Wireless > Wireless Setup > **Wireless IoT Settings**). "By default, this SSID is disabled." The
  IoT SSID "is used to connect all of your smart devices". Models: WiFi 6E RBKE95x/96x, WiFi 7 RBE972S/973S and others.
  Source: https://kb.netgear.com/000064267/How-do-I-enable-or-disable-the-Internet-of-things-IoT-network-on-my-Orbi-WiFi-6E-System (updated 2025-07-07).
- **IoT band**: "2.4GHz and 5GHz" (**default**), "2.4GHz only" (use it "if your smart devices have trouble connecting"), "5GHz
  only". Source: https://kb.netgear.com/000064270/How-do-I-change-the-Internet-of-things-IoT-WiFi-band-on-my-Orbi-WiFi-6E-System (updated 2025-07-07).
- **IoT security**: on Orbi WiFi 7, NETGEAR recommends **WPA2-PSK [AES]** for the IoT network (KB 000066695 above).
- **Broadcast SSID on 5G** untick, as a temporary 2.4 GHz-only window on older Orbi: **[community]**, **label unverified**.
- **Daisy-chain**, Orbi **beamforming / MU-MIMO / OFDMA** toggles: no official source found (**gap**).

## 6. eero (Amazon)

- **Single SSID, cannot be split**: "There is no way to permanently separate the frequencies". Smart-home/IoT devices "often have
  a strict 2.4 GHz requirement that prevents them from connecting to eero networks under default settings".
  **Pause 5 GHz and 6 GHz** (Settings > Troubleshooting > My device won't connect > My device is 2.4 GHz only). Bands
  "automatically re-enable after **30 minutes**". "Devices that connect will stay connected" afterwards. Older third-party
  copies say 10 or 15 minutes, so use the current eero page. Source:
  https://eero.com/support/articles/can-i-set-my-eeros-to-use-the-2-4-5-or-6-ghz-frequency (undated).
- **Encryption** (Settings > Network settings > Encryption, per band): **Standard (WPA2)**, **Hybrid (WPA2 + WPA3)**,
  **Enhanced (WPA3)**. **Defaults: 2.4 GHz Standard (WPA2), 5 GHz Standard (WPA2), 6 GHz Enhanced (WPA3)**. eero says "Hybrid
  and Enhanced encryption may impact the roaming behavior of some wifi devices. If a device has trouble connecting or staying
  connected, try using Standard encryption." Source: https://eero.com/support/articles/what-is-wpa3 (undated; page title
  "What is encryption in the eero app?").
- **Advanced networking > Wireless**: **Client steering** (steers devices seen on both bands to 5/6 GHz and toward the nearest
  eero; "Toggle this feature on or off ... to improve compatibility"), **WPA3** ("you can disable WPA3 to further increase
  compatibility"), **Thread**, and **Multi-link operation**. Defaults for Client steering are not stated. **UPnP** is "enabled by
  default". Source: https://eero.com/support/articles/what-are-the-advanced-networking-settings (undated; references app 6.46.1).
- **Multi-link operation** (Wi-Fi 7 eeros, app 6.50+): "if the 6 GHz is present on the network and MLO is turned on, WPA3 will be
  turned on by default for all the MLO capable bands ... Devices that do not support WPA3 may have difficulty connecting". Fix:
  toggle WPA3 off. eero recommends disabling MLO on mixed Wi-Fi 7 / non-Wi-Fi 7 eero networks. Source:
  https://eero.com/support/articles/what-is-multi-link-operation-mlo (undated).
- **Compatibility Mode** (support-enabled only; contact eero Support): disables **WPA3, Client Steering, DFS** as a group for
  "devices that won't connect". Source: https://eero.com/support/articles/what-is-compatibility-mode (undated).
- **Legacy Mode** (Troubleshooting > "My device can't detect Wi-Fi 6"): for older 802.11ac drivers (e.g. Intel) that don't show
  802.11ax networks. "Legacy Mode may reduce network speeds". It is a temporary measure and is not aimed at IoT. Source:
  https://eero.com/support/articles/how-do-i-connect-a-device-that-cant-detect-my-eero-6-or-eero-pro-6-network (undated).
- **Dedicated IoT network**: no official eero "IoT network" article was found (404 on likely URLs), so **unverified / likely absent**.
  The guest network as an IoT workaround is not documented here (**gap**).

## 7. Google Nest Wifi / Nest Wifi Pro / Google Wifi

- **Single SSID, no split**: "A single network name is used across all the bands." The **Band Steering** feature "will attempt
  to guide your connected devices to the band with the best performance". Google notes "some smart home devices can only use the
  2.4 Ghz band". The fix is to connect the phone manually to 2.4 GHz during setup. No pause-5 GHz option is documented. Source:
  https://support.google.com/googlenest/answer/6293481 (undated).
- **Use Wi-Fi Protected Access 3** (Google Home app: Wi-Fi > Settings > Advanced Networking). Default: "By default, Google Nest
  Wifi and Google Wifi use the WPA2 protocol to maximize compatibility with legacy connected devices". "Some legacy WPA2
  devices may be incompatible with WPA3 and experience connection issues when WPA3 transition mode is on." Toggling it restarts
  the network. Source: https://support.google.com/googlenest/answer/6309220 (undated).
- **Google's own requirements for its Nest smart-home devices on any router** (useful as a vendor-neutral IoT baseline): WPA2
  recommended; 802.11 b/g/n enabled; channel Auto; **Power Save Mode on**; **Multicast on**; **Wireless isolation off**; **DHCP
  lease of at least 2 hours**; guest networks not recommended; 1st/2nd-gen Nest thermostats and Protects are 2.4 GHz-only.
  Source: https://support.google.com/googlehome/answer/9240155 (undated).
- **Guest network as a 2.4 GHz-only network**: only third-party and community claims, and they conflict (**unverified**).
- No user control of channel width, DTIM, PMF, WiFi 6 features or roaming thresholds was found in official docs.

## 8. ISP gateways

### Xfinity (XB7 / XB8)
- **Band steering**: "your gateway picks the best WiFi band (2.4 GHz, 5 GHz, or 6 GHz band) for your device". It requires one
  name and password on all bands. "All Xfinity Gateway models support this feature." Source:
  https://www.xfinity.com/support/articles/benefits-same-wifi-network-password-name-xfi-gateway (undated).
- **Security mode** (Xfinity app: WiFi > WiFi details > Edit WiFi settings; Admin Tool: Gateway > Connection > Wi-Fi > Edit):
  "WiFi Protected Access 2 (WPA2)", "WiFi Protected Access — Personal (WPA3)", and "WiFi Protected Access —
  Personal-Transition (WPA3)". Transition is "Suitable for networks with both new and most old devices", and a few may fail.
  "If you have WiFi Extenders, you can't change your security settings in the Admin Tool." Default: not stated. Source:
  https://www.xfinity.com/support/articles/change-wifi-security-mode (undated).
- **Splitting bands**: no official article found. **[community: Xfinity staff]** says newer gateways cannot split, with XB7 the
  last with that option, and Pods/extenders hide advanced settings. Users report temporarily disabling 5 GHz in the Admin Tool,
  and that settings revert after gateway events. **Labels unverified.**

### AT&T (BGW210 / BGW320 / All-Fi)
- **Band steering**: "For band steering to work, make sure the radios ... have the same Wi-Fi network name and password". 2.4 GHz
  is "most compatible with older or IoT Wi-Fi devices". Source: https://www.att.com/support/article/internet/KM1202337/ (updated 2025-06-04).
- No official procedure was found for a 2.4 GHz-only SSID or for gateway WPA3/PMF settings (**gap**).

### Verizon Fios (G1100 / G3100)
- **Self-Organizing Network (SON)**: merges 2.4 and 5 GHz into a "Single Wi-Fi Name (SSID)" and steers between bands and
  extenders. "WPA2 is the only encryption supported by SON." Off: My Verizon app > Account > Home > Internet >
  Self-Organizing Network (or the router GUI). Reboot after changing it. Default: the G3100 FAQ says SON "is supported by default".
  The residential page says "If you have not previously opted into the SON enhancement, SON will be disabled by default"
  (written for G1100/extender). The two sources disagree by model. Sources:
  https://www.verizon.com/support/residential/internet/equipment/network-extender/son (undated);
  https://www.verizon.com/supportresources/content/dam/verizon/support/consumer/documents/home-router-faqs-r2.pdf (undated).
- Router GUI path "Wireless Settings > Advanced Security Settings > Other Advanced Wireless Options > Self-Organizing Network":
  **[community]**, **label unverified**.

### BT (UK)
- **Smart Hub 2 cannot split bands**: it "doesn't have this capability as it's designed for use with Complete Wi-Fi". The older
  **BT Smart Hub** has a **"Separate bands"** switch (Advanced Settings > Wireless). Home Hub 4/5 have **"Sync with 2.4GHz"** = No.
  Source: https://www.bt.com/help/broadband/fix-a-problem/broadband-and-wi-fi/i-want-to-improve-my-wi-fi/how-do-i-split-my-bt-hub-s-ssid--wireless-network-name-- (undated).
- **Smart Wireless** (automatic channel selection): "we don't recommend turning Smart Wireless off". Source:
  https://www.bt.com/help/broadband/getting-set-up/home-networks/a-wi-fi-home-network/what-is-the-smart-wireless-feature-in-my-bt-hub- (undated).
- **[community]** Smart Hub 2 workaround: switch 5 GHz off in Hub Manager, pair, then switch it back on.

### Sky (UK)
- No official Sky help page found. **[community]**: older black hubs have "Synchronise 2.4GHz and 5GHz settings" (untick to
  split). The Sky Max (WiFi 6) hub cannot split; temporarily disable 5 GHz in the My Sky app, or lower security from WPA3 to
  WPA2-PSK. **All labels unverified.** https://helpforum.sky.com/t5/Broadband/How-do-I-split-5GHZ-and-2-4GHZ-on-the-new-Sky-max-hub/td-p/4636150

---

## 9. Cross-vendor table

Legend: **D** = documented with exact label (default given if known). **U** = label unverified or community-only. **—** = no user
control found or not documented. "def" = default.

| Setting | TP-Link Archer | TP-Link Deco | ASUS | NETGEAR Nighthawk | NETGEAR Orbi | eero | Google Nest/Wifi | Xfinity | AT&T | Verizon Fios | BT |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Combined SSID / band steering | D "Smart Connect" (def ?) | always combined | D "Enable Smart Connect" / Main network profile (def ?) | D "Enable Smart Connect" (def varies by model) | always combined; split not supported | always combined; "Client steering" toggle | always combined; Band Steering, no toggle | D band steering; split U | D band steering needs same name | D "SON" (def conflicts) | SH2 cannot split; Smart Hub "Separate bands" |
| Temporary 2.4 GHz-only | — | via IoT / guest | via separate network | via guest | U untick 5G broadcast | D "Pause 5 GHz and 6 GHz", 30 min | — (manual 2.4 GHz join) | U disable 5 GHz | — | disable SON | U 5 GHz off |
| Dedicated IoT SSID | D "IoT Network" (2.4/5) | D "IoT Network" (2.4/5, WPA2) | D "IoT Network" (WPA2-Personal def) | — (use guest) | D "Enable IoT Network" (def off; band def 2.4+5) | — not found | — | — | — | — | — |
| WiFi 6/7 mode toggle | U | — | D "802.11ax / WiFi 6 mode", "WiFi 7 mode" | D "Enable AX" (def on) | — | Legacy Mode (driver issue) | — | — | — | — | — |
| MLO | — | — | D "Enable MLO" (def on, BE) | — | — | D "Multi-link operation" (forces WPA3 with 6 GHz) | — | — | — | — | — |
| WPA2/WPA3 choice | D (WPA2/WPA3-Personal) | U (WPA2 advised) | D (main def WPA2/WPA3) | D (WiFi 7 def WPA2+WPA3) | D (WPA2-PSK [AES] advised for IoT) | D per band, def WPA2 on 2.4/5 | D "Use Wi-Fi Protected Access 3", def WPA2 | D 3 modes (def ?) | — | WPA2 only with SON | — |
| PMF | — | — | D "Protected Management Frames" (forced on with WPA3) | — | — | via WPA3 (MFP) | — | — | — | — | — |
| 2.4 GHz width / coexistence | D Channel Width (Tapo FAQ: 20 MHz) | — | D auto by default | D "Enable 20/40 MHz Coexistence" (def on) | — | — | — | — | — | — | — |
| Auto channel | D Auto | — | — | — | — | — | — | — | — | — | D "Smart Wireless" |
| Fast roaming 802.11r | — | D "Fast Roaming" (turn off for IoT) | — | — | — | — | — | — | — | — | — |
| RSSI kick / steering | — | D "Mesh Technology" per client | D "Roaming assistant" (-70 dBm def) | — | — | D "Client steering" | — | — | — | — | — |
| Node binding | — | (preferred Deco, some models) | D AiMesh "Bind" | — | — | — | — | — | — | — | — |
| Beamforming | — | D "Beamforming" (turn off if drops) | D Explicit / Universal | — | — | — | — | — | — | — | — |
| OFDMA / MU-MIMO | D OFDMA (def off) | — | D "OFDMA/802.11ax MU-MIMO" | — (KB does not say what Enable AX covers) | — | — | — | — | — | — | — |
| TWT | D TWT (def off) | — | D "Target Wake Time" (disable for IoT) | — | — | — | — | — | — | — | — |
| Agile Multiband | — | — | D "Wi-Fi Agile Multiband" (disable for IoT) | — | — | — | — | — | — | — | — |
| Airtime fairness | D | — | D | — | — | — | — | — | — | — | — |
| DTIM / Beacon | D DTIM 1 / Beacon 100 | — | D DTIM (def ?), Beacon 100 | — | — | — | — | — | — | — | — |
| WMM APSD | — (WMM only) | — | D "Enable WMM APSD" | — | — | — | — | — | — | — | — |
| Multicast rate / IGMP | — | — | D "Multicast Rate", "Enabled IGMP Snooping" | — | — | — | (Google: multicast on) | — | — | — | — |
| Client / AP isolation | D "AP Isolation" | D "Device Isolation" (keep off) | D "Set IP Isolated" | U guest "Allow guests to see each other..." | — | — | (Google: isolation off) | — | — | — | — |
| Group rekey | D def 0 (off) | — | — | — | — | — | — | — | — | — | — |
| Support-only compat bundle | — | — | — | — | — | D "Compatibility Mode" (WPA3, steering, DFS off) | — | — | — | — | — |
