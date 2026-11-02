# Internal vs External Antenna Selection on ESP32 Boards and Modules

## Module antenna variants (WROOM-32 / -32U / WROVER / C6 / C3 / S3)

### Takeaway
Most ESP32 modules ship in two hardware SKUs that differ only in antenna: a PCB/on-board antenna variant and an external-antenna variant with an IPEX/U.FL connector. The antenna is fixed at manufacture on classic WROOM/WROVER modules — there is no software switch on the module itself. Software-selectable switching is a *board-level* feature (e.g. Seeed XIAO C6), not a module-level one.

### Cited Findings
- ESP32-WROOM-32D comes with a PCB antenna, while ESP32-WROOM-32U comes with a connector for an external antenna; the WROOM-32U uses an IPEX (U.FL) connector — [ESP32-WROOM-32D & ESP32-WROOM-32U Datasheet, Espressif](https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32d_esp32-wroom-32u_datasheet_en.pdf)
- The "U" suffix across the Espressif naming scheme denotes the external-IPEX-connector variant of an otherwise identical module (e.g. WROOM-32U, C6-WROOM-1U) — [ESP32-WROOM-32D & ESP32-WROOM-32U Datasheet, Espressif](https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32d_esp32-wroom-32u_datasheet_en.pdf)
- ESP32-WROVER is provided in two versions: one with a PCB antenna, the other with an IPEX antenna; WROVER adds 8 MB PSRAM over WROOM — [ESP32-WROVER Datasheet, Espressif](https://www.makerfabs.com/desfile/files/esp32-wrover_datasheet_en.pdf)
- For IPEX-connector modules the output/antenna-port impedance is 50 Ω — [ESP32-WROOM-32D & -32U Datasheet, Espressif](https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32d_esp32-wroom-32u_datasheet_en.pdf)
- ESP32-C6-WROOM-1 uses an on-board PCB antenna, whereas ESP32-C6-WROOM-1U uses an external antenna connector — [ESP32-C6-DevKitC-1 v1.2 User Guide, Espressif](https://documentation.espressif.com/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitc-1/user_guide.html)
- The Seeed XIAO ESP32C3 has no on-board PCB/ceramic antenna; it ships with an external antenna via a U.FL-R-SMT1 connector (labeled LNA_IN) and requires that antenna to be attached — [XIAO ESP32C3 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/XIAO_ESP32C3_Getting_Started/)
- The Seeed XIAO ESP32C6 has *both* a built-in ceramic antenna and a U.FL external connector, plus an on-board RF switch to select between them (see next section) — [XIAO ESP32C6 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/)

### Inferences
- Because the antenna is hardwired on classic WROOM/WROVER modules, "switching in software" only ever applies to boards that add an external RF switch IC between the module RF pin and two antennas (XIAO C6 being the canonical example). If you buy a WROOM-32 (PCB) you cannot get external-antenna performance without physically swapping to a WROOM-32U.
- Naming convention shortcut: a trailing "U" in an Espressif module part number = external IPEX/U.FL connector variant; no "U" = PCB antenna.

### Gaps
- The C3/C6/S3 XIAO SKUs are sometimes sold with or without the antenna in the box; exact box contents vary by reseller and were not confirmed from a single authoritative Seeed page.

## Boards with a software-selectable antenna switch: exact GPIO and procedure

### Takeaway
The Seeed XIAO ESP32C6 is the main board with a documented, GPIO-controlled RF switch: drive **GPIO3 LOW** to power/enable the RF switch, then set **GPIO14** to pick the antenna (LOW = built-in ceramic, HIGH = external U.FL). The XIAO ESP32C3 has *no* switch (external U.FL only). Standard Espressif DevKitC boards have *no* switch either — antenna is fixed by which module (WROOM-1 vs -1U) is populated.

### Cited Findings — XIAO ESP32C6 (official Seeed code)
- "you must first set GPIO3 to a low level, as this activates the RF switch control" — [XIAO ESP32C6 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/)
- "GPIO14 Low Level (Default Setting): The device uses the built-in ceramic antenna." / "GPIO14 High Level: The device switches to the external antenna." — [XIAO ESP32C6 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/)
- Exact official snippet (external antenna selected):

```cpp
void setup() {
  pinMode(WIFI_ENABLE, OUTPUT);        // pinMode(3, OUTPUT);
  digitalWrite(WIFI_ENABLE, LOW);      // digitalWrite(3, LOW);  // enable RF switch
  delay(100);
  pinMode(WIFI_ANT_CONFIG, OUTPUT);    // pinMode(14, OUTPUT);
  digitalWrite(WIFI_ANT_CONFIG, HIGH); // digitalWrite(14, HIGH); // use external antenna
}
```
— [XIAO ESP32C6 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/)

- `WIFI_ENABLE` (= GPIO3) and `WIFI_ANT_CONFIG` (= GPIO14) are symbolic pin macros in the board variant; raw numbers 3 and 14 can be used directly — [XIAO ESP32C6 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/)
- Starting with ESP32 Arduino core 3.0.4, the RF switch is enabled and the internal antenna is selected in software automatically at boot; you only need custom GPIO code to force the *external* antenna — [XIAO ESP32C6 forum thread, Seeed Studio Forum](https://forum.seeedstudio.com/t/xiao-esp32c6-switching-between-builtin-and-external-antenna/276374)
- Real-world measurements in the same thread showed RSSI varying by ~20+ dB depending on whether the RF switch/antenna was configured correctly — [XIAO ESP32C6 forum thread, Seeed Studio Forum](https://forum.seeedstudio.com/t/xiao-esp32c6-switching-between-builtin-and-external-antenna/276374)

### Cited Findings — XIAO ESP32C3
- No RF switch and no GPIO antenna-selection mechanism; the board uses the external U.FL antenna only, which must be attached for usable range — [XIAO ESP32C3 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/XIAO_ESP32C3_Getting_Started/)

### Cited Findings — Espressif DevKitC / DevKitM
- ESP32-C6-DevKitC-1 documentation describes no RF switch, GPIO control, or solder jumper for antenna selection; antenna type is determined solely by whether the WROOM-1 (PCB) or WROOM-1U (external connector) module is populated — [ESP32-C6-DevKitC-1 v1.2 User Guide, Espressif](https://documentation.espressif.com/esp-dev-kits/en/latest/esp32c6/esp32-c6-devkitc-1/user_guide.html)

### Cited Findings — M5Stack
- M5 Cardputer core is the M5StampS3 (ESP32-S3) with a built-in 3D antenna; adding an external antenna requires opening the unit and hardware modification, not a software switch — [external-cardputer-antenna guide, GitHub](https://github.com/henriquesebastiao/external-cardputer-antenna); [Cardputer, m5-docs](https://docs.m5stack.com/en/core/Cardputer)
- M5 Atom/AtomS3/AtomS3-Lite use a built-in 3D antenna (ESP32-S3FN8 on AtomS3-Lite); official docs do not list a U.FL connector — [AtomS3 Lite, m5-docs](https://docs.m5stack.com/en/core/AtomS3%20Lite)
- M5Stack Core2 has unpopulated pads that appear to be for a U.FL connector under the 3D antenna, but using them requires desoldering the 3D antenna (hardware mod, not software) — [M5Stack Core2 External WiFi antenna, M5Stack Community](https://community.m5stack.com/topic/5835/m5stack-core-2-external-wifi-antenna)

### Inferences
- Pattern for any board with an RF-switch IC: there are typically two control lines — an enable/power line and a select line — and both must be driven to defined levels before RF is active. On the XIAO C6 the enable line is GPIO3 (active LOW) and the select line is GPIO14.
- M5Stack devices are effectively "internal-antenna only" from a firmware standpoint; treat external-antenna use on them as a hardware modification task, not a software one.

### Gaps
- No official Seeed statement was found that pins GPIO3/GPIO14 must be set *before* WiFi init on the C6 (see software-ordering section) — the requirement is inferred and community-corroborated, not documented verbatim by Seeed.
- Whether any StampS3/Cardputer revision adds a native U.FL pad set was not confirmed from official M5 docs.

## Tradeoffs: PCB/chip antenna vs external antenna

### Takeaway
PCB/ceramic antennas are cheap, need no configuration, and give adequate short-range performance; external U.FL antennas give better range and orientation control but require a U.FL pigtail plus a properly matched 50 Ω antenna. On external-only signal paths you should not transmit WiFi with no antenna attached.

### Cited Findings
- XIAO C6 on-board (ceramic) antenna is rated up to ~80 m BLE/Wi-Fi range in Seeed's material — [XIAO ESP32C6 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/xiao_esp32c6_getting_started/)
- External-antenna module SKUs (WROOM-32U, WROVER-IPEX, C6-WROOM-1U) exist specifically to let integrators use a placed/oriented antenna for "better RF performance" over the fixed PCB antenna — [XIAO ESP32C3 Getting Started, Seeed Studio Wiki](https://wiki.seeedstudio.com/XIAO_ESP32C3_Getting_Started/); [ESP32-WROOM-32D & -32U Datasheet, Espressif](https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32d_esp32-wroom-32u_datasheet_en.pdf)
- Ground planes or metal near/under the antenna detune it by 100–200 MHz and cause very poor performance — [ESP32 Antenna Design Guide, NextPCB](https://www.nextpcb.com/blog/esp32-antenna-design-guide)
- External-antenna port is 50 Ω, so the chosen antenna and cable must also be 50 Ω to avoid mismatch loss — [ESP32-WROOM-32D & -32U Datasheet, Espressif](https://www.espressif.com/sites/default/files/documentation/esp32-wroom-32d_esp32-wroom-32u_datasheet_en.pdf)

### Inferences
- Enclosure choice matters: a metal enclosure around a PCB/ceramic antenna acts like the "metal near antenna" detuning/shielding case and can cripple range; a plastic enclosure is far more transparent to 2.4 GHz. For metal enclosures, route the antenna outside via a U.FL external antenna.
- On external-only paths (XIAO C3, WROOM-32U, or a C6 with GPIO14 HIGH but no U.FL antenna plugged in), transmitting with no antenna presents a severe impedance mismatch: the RF energy reflects back into the PA, range collapses, and it stresses the output stage. Best practice: never run WiFi TX on an external-only path with the connector empty. (General RF principle; not a specific destroy-the-chip claim for these robust integrated PAs.)
- Choosing external requires a *certified/matched* antenna + short low-loss U.FL pigtail; a random antenna can perform worse than the PCB antenna and can also break regulatory (FCC/CE/TELEC) compliance of the finished product.

### Gaps
- No single authoritative figure comparing PCB-vs-external range for the same board under identical conditions was found; the 80 m figure is vendor marketing for the on-board antenna.

## RF / layout best practices from Espressif hardware design guidelines

### Takeaway
Espressif's guidelines are explicit: keep at least 15 mm clearance in all directions around the PCB antenna, place the antenna at/over the board edge (ideally overhanging), clear all copper layers under the antenna and under the IPEX connector, hold RF traces to 50 Ω, and place the matching (CLC/pi) network close to the pin. No firmware setting (including TX power) can compensate for violating these.

### Cited Findings
- "A clearance of at least 15 mm is recommended in all directions" around the PCB antenna — [PCB Layout Design - ESP32, ESP Hardware Design Guidelines](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32/pcb-layout-design.html)
- "It is suggested to place the module's on-board PCB antenna outside the base board, and the feed point of the antenna close to the edge of the base board." If it cannot overhang, keep the feed point as close to the edge as possible and "cut off the base board on both sides of the antenna and below it" — [PCB Layout Design - ESP32, ESP Hardware Design Guidelines](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32/pcb-layout-design.html)
- RF trace must maintain "50 Ω characteristic impedance"; on a two-layer board the RF trace is normally over 20 mil wide (wider than on a four-layer board) — [PCB Layout Design - ESP32, ESP Hardware Design Guidelines](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32/pcb-layout-design.html)
- "A CLC matching circuit is required for chip tuning. Please use 0201 components and place them close to the pin in a zigzag." An additional CLC matching circuit for antenna tuning should be placed "as close to the antenna as possible" — [PCB Layout Design - ESP32, ESP Hardware Design Guidelines](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32/pcb-layout-design.html)
- "It is recommended to keep all layers clear under the IPEX antenna connector," with "sufficient ground copper and dense ground vias ... on the base board near the antenna" — [PCB Layout Design - ESP32, ESP Hardware Design Guidelines](https://docs.espressif.com/projects/esp-hardware-design-guidelines/en/latest/esp32/pcb-layout-design.html)
- Keep the antenna away from crystal oscillators and do not route high-frequency signal traces near the RF trace — [ESP32 Antenna Design Guide, NextPCB](https://www.nextpcb.com/blog/esp32-antenna-design-guide) (corroborates Espressif guidance)

### Inferences
- Why `WiFi.setTxPower()` alone won't fix a bad antenna: TX power sets how much RF the radio *emits into the feedline*. If the antenna is detuned (copper under it, metal nearby) or mismatched (wrong-impedance external antenna, empty connector), most of that power is reflected or absorbed rather than radiated. The fix is antenna tuning/keep-out/placement, not cranking TX power (which also raises current draw, heat, and can breach regulatory EIRP limits). setTxPower is useful for *reducing* power (battery/thermal/regulatory), not for rescuing a bad RF layout.
- The per-target Espressif pages (ESP32, ESP32-S2, ESP32-S3, ESP32-C6) all carry the same core keep-out/edge/50 Ω/matching-network rules, so this guidance is portable across the family.

### Gaps
- The 15 mm keep-out is stated as a recommendation for the classic ESP32; exact per-chip numeric keep-out for every variant page was not individually re-verified beyond ESP32 and the shared guidance.

## Software ordering: set the antenna-select GPIO before WiFi init

### Takeaway
On switchable boards the antenna-select GPIOs should be driven to their final state **before** the WiFi stack starts (`WiFi.begin()` / `esp_wifi_start()`), so the radio calibrates and transmits into the intended antenna path. On the XIAO C6 with Arduino core ≥ 3.0.4 the default (internal antenna) is set automatically at boot; only overriding to external needs your own early GPIO code.

### Cited Findings
- With ESP32 Arduino core ≥ 3.0.4 "the RF switch is enabled and the internal antenna is selected in software at boot time" — [XIAO ESP32C6 forum thread, Seeed Studio Forum](https://forum.seeedstudio.com/t/xiao-esp32c6-switching-between-builtin-and-external-antenna/276374)
- ESPHome users reported the external antenna would not activate when GPIO3/GPIO14 were merely set via on-boot output configs, pointing to execution-order/timing as the failure mode — [Enable external wifi antenna on XIAO_ESP32C6, Home Assistant Community](https://community.home-assistant.io/t/enable-external-wifi-antenna-on-xiao-esp32c6/910303)
- An ESPHome PR added antenna config that "initializes by default to overcome radio issues," i.e. it forces the antenna GPIO state early in init rather than after WiFi comes up — [esphome PR #19406 (Seeed XIAO ESP32C6 antenna config)](https://github.com/esphome/esphome/pull/19406)

### Inferences
- Recommended pattern (XIAO C6, external antenna): put the GPIO3-LOW / delay / GPIO14-HIGH sequence at the very top of `setup()` (or in an early init hook), and only afterward call `WiFi.mode()/WiFi.begin()`. Switching the antenna path *after* the radio has started risks TX/calibration against the wrong antenna until re-init.
- For a generic RF-switch-IC board: treat "configure the antenna-select GPIO(s)" as a boot-time step that must complete before `esp_wifi_start()`. In ESP-IDF, do the GPIO config before `esp_wifi_init()`/`esp_wifi_start()`; in Arduino, before `WiFi.begin()`.

### Gaps
- Seeed's own wiki does not state the "must be before WiFi init" ordering in words; the ordering requirement is corroborated by ESPHome community reports and the ESPHome PR behavior rather than by an official Seeed sentence. Marked as strong-inference, not a verbatim vendor spec.
