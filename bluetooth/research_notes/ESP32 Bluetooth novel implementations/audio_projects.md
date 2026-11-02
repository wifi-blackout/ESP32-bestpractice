# ESP32 Bluetooth Audio Projects (headphones, speakers, mics, bridges) — Catalog & Architecture

Scope: open-source GitHub projects for ESP32 Bluetooth audio, emphasizing newer SoCs
(S3, C3, C6, C5, H2, H4, P4) and novel approaches. Star counts fetched
2026-09-19 via `gh api repos/<owner>/<repo> --jq .stargazers_count`. Current as of Sept 2026.

**The one distinction that governs everything (read first):**
- **A2DP, AVRCP, HFP/HSP are CLASSIC Bluetooth (BR/EDR) profiles.** They exist in
  hardware ONLY on the original ESP32 (and the emerging ESP32-S31, see below).
- **ESP32-S3, -C3, -C6, -C5, -H2, -P4 are BLE-only** (no BR/EDR radio) → **cannot do A2DP/HFP at all.**
  This is a hardware limitation, not software. — [pschatzmann/ESP32-A2DP Discussion #566 / ESP32 forum t=23059](https://esp32.com/viewtopic.php?t=23059)
- **BLE (GATT/notify) is a data pipe, not an audio profile.** "Bluetooth audio" on BLE-only
  chips means either (a) custom PCM/Opus over GATT to a companion app, (b) USB Audio Class instead
  of Bluetooth, or (c) the new **LE Audio / LC3** stack, which only arrives with ESP32-H4 / ESP32-S31.

---

## Q1: Headphones / speakers — A2DP sink & source, and how BLE-only chips get audio

### Takeaway
A2DP works only on classic ESP32 and is dominated by one library (pschatzmann/ESP32-A2DP,
~2.7k stars). BLE-only chips (S3/C3/C6) cannot receive Bluetooth music; real projects instead
use USB Audio Class (UAC) on the S3, or pair the chip with a classic-BT audio module, or wait for LE Audio.

### Cited Findings — A2DP libraries & sink/speaker projects (classic ESP32 only)
- **pschatzmann/ESP32-A2DP** — ~2749 stars. The de-facto A2DP library; Arduino + PlatformIO + ESP-IDF
  component. Classes `BluetoothA2DPSink` (receive → PCM via I2S DAC) and `BluetoothA2DPSource` (send to
  BT speaker). Decodes SBC → PCM, exposes AVRCP metadata. Explicitly: "Hands-Free Profile (HFP),
  Headset Profile (HSP) and standalone AVRCP without A2DP are **not** supported." Now steers output
  through pschatzmann/arduino-audio-tools (`I2SStream`) because Espressif retired the legacy I2S API in
  Arduino v3 / IDF v5. — [github.com/pschatzmann/ESP32-A2DP](https://github.com/pschatzmann/ESP32-A2DP)
- **pschatzmann/arduino-audio-tools** — ~2384 stars. General audio framework (I2S/codecs/streams); the
  recommended output layer for ESP32-A2DP. — [repo](https://github.com/pschatzmann/arduino-audio-tools)
- **cfint/esp32-a2dp-sink** — ~284 stars. A2DP sink with **extra codecs** beyond stock SBC. — [repo](https://github.com/cfint/esp32-a2dp-sink)
- **WillyBilly06/ESP32-A2DP-SINK-WITH-CODECS-UPDATED** (~57★) and **esp32-a2dp-sink-with-LDAC-APTX-AAC**
  (~34★, archived) — A2DP sink adding **LDAC, aptX, aptX-HD, AAC** decode, plus BLE GATT control, DSP,
  level meters. Companion **WillyBilly06/LHDC-V5-Decoder** for LHDC/LDAC-family. Novel: high-res codec
  decode on ESP32. — [repo](https://github.com/WillyBilly06/ESP32-A2DP-SINK-WITH-CODECS-UPDATED)
- **schreibfaul1/ESP32-A2DP-Sink** (~19★) and **ESP32_A2DP_Source** (~65★) — minimal Arduino A2DP sink/source. — [source repo](https://github.com/schreibfaul1/ESP32_A2DP_Source)
- **ThingPulse/esp32-icon64-a2dp** — ~71 stars. Stock firmware for "Icon64": a BT speaker with an
  8x8 graphical spectrum analyzer. — [repo](https://github.com/ThingPulse/esp32-icon64-a2dp)
- **redchenjs/bluetooth_visual_speaker_esp32** — ~114 stars. BT speaker driving a full-color LED "light
  cube" music visualizer (ESP-IDF). — [repo](https://github.com/redchenjs/bluetooth_visual_speaker_esp32)
- **GiacoBot/ESP32MP3** — ~19 stars. A2DP **source** MP3 player: reads files from microSD, transmits to
  wireless BT headphones/speakers (classic ESP32 as the sender). — [repo](https://github.com/GiacoBot/ESP32MP3)
- **nopnop2002/esp-idf-a2dp-source** (~22★) — clean ESP-IDF A2DP source example. — [repo](https://github.com/nopnop2002/esp-idf-a2dp-source)

### Cited Findings — how BLE-only newer chips get audio (USB Audio Class, not Bluetooth)
- ESP32-S3 has **USB 2.0 OTG (full-speed)**; the standard workaround for "no BT audio" is a **USB Audio
  Class (UAC)** device/host via TinyUSB. — [atomic14: ESP32-S3 as a USB Audio Device](https://atomic14.substack.com/p/esp32-s3-as-a-usb-audio-device)
- **atomic14/esp32-usb-uac-experiments** — ~34 stars. Experiments running USB UAC on ESP32-S3. — [repo](https://github.com/atomic14/esp32-usb-uac-experiments)
- **Averyy/esp-uac2-host** — ~21 stars. **USB Audio Class 2.0 HOST** driver for ESP32-S3 (S3 acts as
  the USB host that pulls audio from a UAC device — unusual direction). — [repo](https://github.com/Averyy/esp-uac2-host)
- **ZDarow/dq-dsp** — 2-in/4-out audio DSP on ESP32-S3 as a **USB Audio Class soundcard** with live
  browser control over Web Serial (active crossover, PEQ, room EQ). Novel: S3 as a USB DSP soundcard. — [repo](https://github.com/ZDarow/dq-dsp)
- **Prithul0218/USB-UAC-Loopback-on-ESP32-S3** (~4★) — USB-C audio loopback via ring buffer on S3. — [repo](https://github.com/Prithul0218/USB-UAC-Loopback-on-ESP32-S3)

### Novel / reusable bridges
- **amedes/esp_a2dp_sink_spdif** — ~55 stars. **A2DP → S/PDIF** bridge: receives BT audio and outputs
  optical/coax digital S/PDIF (drives the I2S peripheral to synthesize the S/PDIF bitstream). Novel
  BT-to-digital-audio bridge. — [repo](https://github.com/amedes/esp_a2dp_sink_spdif)
- **chemicstry/A2DP_iPod** — ~15 stars. Retro hack: ESP32 emulates an **iPod** on the 30-pin dock
  connector so you can stream Bluetooth music into old iPod-dock speakers/car stereos. — [repo](https://github.com/chemicstry/A2DP_iPod)
- **hash6iron/powadcr** and **StarCompute/bluemusic** — both vendor pschatzmann's `BluetoothA2DPSink.h`
  in-tree (found via `gh search code "BluetoothA2DPSink"`), illustrating how ubiquitous that one library is.

### Inferences
- For a "Bluetooth speaker/headphone that receives music," the classic ESP32 + pschatzmann/ESP32-A2DP
  is still the only turnkey path in 2026; every newer chip project either switches transport to USB or
  waits for LE Audio.
- The high-res-codec forks (LDAC/aptX/AAC/LHDC) are the main frontier of novelty on classic ESP32,
  since stock A2DP only does SBC.

### Gaps
- Whether any project uses an external classic-BT audio module (e.g. a BM83/CSR chip) alongside an
  S3/C6 was not confirmed with a specific repo; likely exists but unverified.

---

## Q2: Microphones — building a "Bluetooth microphone" on ESP32

### Takeaway
There is no single clean answer: classic ESP32 can be an A2DP source or HFP mic; BLE-only chips
stream mic PCM as **Opus/PCM over a custom BLE GATT link** to a companion app, and the highest-quality
approach on S3 is not Bluetooth at all but **USB (UAC)** or **Wi-Fi**. Voice assistants overwhelmingly
use Wi-Fi, not BLE, for the mic stream.

### Cited Findings — Opus-over-BLE mic (the modern novel pattern, BLE-only chips)
- **78/voicestick** — ~90 stars. ESP-IDF firmware for **M5Stack StickS3 (ESP32-S3)** as a push-to-talk
  Bluetooth mic. Audio path: `mic → ES8311/I2S PCM (16 kHz mono) → Opus → BLE notifications → macOS →
  Ogg Opus → ASR`. The chip advertises as `VS-XXXX`; the desktop app owns the state machine. Clean,
  reusable custom-GATT voice protocol (documented in `docs/protocol.md`). Novel & well-executed. — [repo](https://github.com/78/voicestick)
- **visorbarnis/voice-assistant** — ~31 stars. ESP32-S3 is the "ears and mouth"; wake word + record +
  playback, with **Opus encode/decode** and noise suppression handled in middleware. — [repo](https://github.com/visorbarnis/voice-assistant)
- **Alexaznavour/micemul** — ~2 stars. ESP32-S3 emulates a mic so **macOS Siri** can hear it, plus media
  buttons/voice-assistant trigger. — [repo](https://github.com/Alexaznavour/micemul)
- **litianc/vibedeck-atom** — M5Stack ATOM Echo (ESP32) as a one-button Bluetooth mic / prompt
  controller for voice coding on macOS. — [repo](https://github.com/litianc/vibedeck-atom)

### Cited Findings — classic ESP32 mic over Bluetooth (A2DP-source / HFP)
- **embedcod/ESP32-Bluetooth-Microphone-** (0★) and **ramjipatel041/ESP32-Bluetooth-Microphone-SPY-BUG-**
  — INMP441 I2S MEMS mic → ESP32 as **A2DP source**, appearing to a phone/PC as a Bluetooth audio input.
  Note constraint: A2DP source into a phone is limited; many "BT mic" projects actually stream to a PC. — [repo](https://github.com/embedcod/ESP32-Bluetooth-Microphone-)
- **elementchen/VoxTriple_Classic** (~1★) — ESP32 as a **HID keyboard + HFP microphone** system
  (uses HFP so the phone/PC treats it as a headset mic). — [repo](https://github.com/elementchen/VoxTriple_Classic)
- **coroiu/PandaMicTx** — ESP32 wireless mic transmitter over **both Bluetooth and Wi-Fi**. — [repo](https://github.com/coroiu/PandaMicTx)
- **hablijack/digikazoo** (~1★) — novelty: ESP32 + mic → **Bluetooth MIDI** wind instrument (pitch over
  BLE-MIDI, not audio streaming). — [repo](https://github.com/hablijack/digikazoo)
- pschatzmann's own guidance on "transmitting mic signal to phone" lives in ESP32-A2DP Discussion #499
  (A2DP source path). — [Discussion #499](https://github.com/pschatzmann/ESP32-A2DP/discussions/499)

### Cited Findings — USB (not Bluetooth) mic arrays on ESP32-S3 (highest quality)
- **cupcake08/esp32-s3-noise-cancelling-mic** (~1★) — dual-mic **USB Audio Class** device on S3 with
  real-time beamforming, NLMS adaptive noise cancellation, AGC. — [repo](https://github.com/cupcake08/esp32-s3-noise-cancelling-mic)
- **lzl1994-a11y/ESP32-S3-4-Mic-UAC-Array-Sound-Localization** (~2★) — 4x INMP441 → **UAC** 4-channel PC
  recording interface + on-chip sound-source localization (azimuth over UART). Novel. — [repo](https://github.com/lzl1994-a11y/ESP32-S3-4-Mic-UAC-Array-Sound-Localization)
- **bsingh19/esp32_hfp_hf_msbc** (~6★) — classic ESP32 HFP-HF capturing **mSBC** wideband voice to SD. — [repo](https://github.com/bsingh19/esp32_hfp_hf_msbc)

### Cited Findings — voice assistants use Wi-Fi, not BLE, for the mic stream
- **Home Assistant Voice PE** — ESP32-S3 + **XMOS XU316** front-end (AEC, noise removal, AGC) +
  TI AIC3204 DAC (48 kHz). Mic audio goes to Home Assistant over **Wi-Fi via ESPHome**; on-device wake
  word. BLE 5.0 present but not used for the audio stream. — [home-assistant.io/voice-pe](https://www.home-assistant.io/voice-pe/), [DeepWiki](https://deepwiki.com/esphome/home-assistant-voice-pe)
- **MichalZaniewicz/esphome-waveshare-esp32-s3-audio-va** — HA voice satellite on Waveshare S3 board,
  pure ESPHome, on-device wake word, shared I2S bus — Wi-Fi transport. — [repo](https://github.com/MichalZaniewicz/esphome-waveshare-esp32-s3-audio-va)

### Inferences
- Why BLE-not-Wi-Fi for mics: BLE is chosen when the target is a phone/PC companion app and low power /
  simple pairing matters (VoiceStick). Wi-Fi is chosen for home-network voice assistants (HA) needing
  full-duplex 48 kHz and integration with a hub. USB is chosen when the device is tethered and needs
  driverless multichannel quality (mic arrays, DSP).
- "Bluetooth microphone" is the most confused category: on BLE-only chips it is *always* a custom GATT
  data stream (usually Opus), never a real HFP/A2DP mic profile.

### Gaps
- No high-star (>100) canonical "BLE Opus mic" library emerged; the space is many small bespoke repos.

---

## Q3: LE Audio (LC3, CIS/BIS, Auracast) — shipping reality vs roadmap

### Takeaway
Classic ESP32 and all first-gen BLE-only chips (C3/C6/S3/H2) do **NOT** support LE Audio — Espressif
marked it "Won't Do" for C6. LE Audio (LC3 + CIS/BIS + Auracast) arrives with the **new** silicon:
**ESP32-H4** (announced, BLE 5.4, sampling) and **ESP32-S31** (dedicated dev platform, ESP-IDF v6.1
support, with a demo doing LE Audio unicast + broadcast + dual-device synchronized playback).

### Cited Findings — NOT supported on existing chips
- **espressif/esp-idf issue #12277 "Support LE Audio on ESP32-C6"** (opened 2023-09-20) is labeled
  **"Resolution: Won't Do"** / "Status: Done" — Espressif will not add LE Audio to the C6 despite its
  BLE 5.3 radio. — [Issue #12277](https://github.com/espressif/esp-idf/issues/12277)
- General guidance: first-gen ESP32 BLE chips "support Bluetooth LE" but have no built-in LE Audio /
  LC3 in the standard ESP-IDF Bluedroid path. — [ESP-IDF BLE overview](https://docs.espressif.com/projects/esp-idf/en/latest/esp32c3/api-reference/bluetooth/index.html)

### Cited Findings — the new silicon that DOES do LE Audio
- **ESP32-H4** (announced ~Apr 2024, sampling): dual-core RISC-V @96 MHz, 320 KB SRAM, 128 KB ROM,
  up to 4 MB PSRAM; **802.15.4 + Bluetooth 5.4 (LE)**; explicitly introduces **LE Audio, LE Isochronous
  Channels (BIS and CIS)**, Connection Subrating, PAwR, and AoA/AoD direction finding. Marketing:
  "passed Bluetooth 6.0 certification." No Classic BT. — [Espressif ESP32-H4 announcement](https://www.espressif.com/en/news/ESP32-H4), [ESP32-H4 product page](https://www.espressif.com/en/products/socs/esp32-h4)
- **ESP32-S31** — has its own developer platform (esp32-s31.espressif.com) and is a **supported ESP-IDF
  v6.1 target** with full LE Audio docs. Described as having "stronger Classic Bluetooth, LE Audio, and
  system integration." Its Bluetooth audio demo "showcases **LE Audio unicast, broadcast, and dual-device
  synchronized playback**." Notably it appears to be dual-mode (Classic BT **and** LE Audio) — a
  significant step beyond the original ESP32. — [ESP-IDF v6.1 LE Audio intro (esp32s31 target)](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s31/api-guides/esp-ble-audio/ble-audio-introduction.html), [ESP32-S31 platform](https://esp32-s31.espressif.com/en)
  - **Unverified:** whether "ESP32-S31" is a final product name, a preview/masked codename, or the same
    silicon family as H4. Treat the exact branding as not yet settled, but the ESP-IDF v6.1 target,
    docs, and audio demo are real.

### Cited Findings — the software stack (real ESP-IDF components)
- **espressif/esp-ble-audio-lib** (~1★, official) — binary libraries implementing the Bluetooth Audio
  Profiles, used as an ESP-IDF submodule. **The majority of the code is derived from the Zephyr Project**
  (Apache-2.0). — [repo](https://github.com/espressif/esp-ble-audio-lib)
- ESP-IDF LE Audio architecture exposes two components: **ESP-BLE-ISO** (direct CIS/BIS access) and
  **ESP-BLE-AUDIO** (higher-level profile stack that auto-manages the ISO layer). Profiles/services
  covered: **BAP** (unicast + broadcast, Unicast Client/Server, Broadcast Source/Sink), **CAP**
  (multi-device coordination), GATT services **PACS, ASCS, BASS, VCS, MICS**; transport is **CIS/BIS**;
  codec is **LC3** ("better audio quality at lower bitrates compared to SBC"); broadcast = **Auracast™**. — [ESP-IDF v6.1 LE Audio intro](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s31/api-guides/esp-ble-audio/ble-audio-introduction.html)
- ESP32-H4 marketed as integrating with **ESP-BLE-MESH** and **ESP-BLE-AUDIO**. — [ESP32-H4 sample announcement](https://www.espressif.com/en/news/ESP32_H4_Sample)

### Cited Findings — third-party / community LE Audio
- **sskoog/ble_audio** (0★) — self-described "Bluetooth 5.3+ Low Energy Audio, Auracast implementation
  on ESP32 devices." Very new/experimental, near-zero traction; treat as aspirational, unverified. — [repo](https://github.com/sskoog/ble_audio)

### Inferences
- The LE Audio question has a clean answer for a report: **shipping reality = none of the popular ESP32
  chips do LE Audio today; roadmap = ESP32-H4 / ESP32-S31 with the ESP-BLE-AUDIO (Zephyr-derived) stack
  in ESP-IDF v6.1.** Anyone wanting Auracast/LC3 on ESP32 must move to the new silicon.
- Espressif reusing Zephyr's LE Audio host is notable: it's why the feature could not simply be
  back-ported to Bluedroid on the C6 (different host stack + controller ISO support needed).

### Gaps
- No mature, high-star community LE Audio *application* repo exists yet (expected, given the chips are
  new). The only demos are Espressif's own in-docs examples.
- Retail availability dates and pricing for H4/S31 not confirmed in these sources.

---

## Q4: HFP (hands-free) — esp_hf_client / esp_hf_ag projects

### Takeaway
HFP is classic-BT only; ESP-IDF ships both roles (`hfp_ag` audio gateway, `hfp_hf`/`esp_hf_client`
hands-free unit). The most charming real projects are retro-phone conversions turning a rotary phone
into a Bluetooth handset.

### Cited Findings
- ESP-IDF `examples/bluetooth/bluedroid/classic_bt/hfp_ag` and `hfp_hf` implement the two roles via
  `esp_hf_ag` and `esp_hf_client` APIs. Codecs: **CVSD** (default, narrowband), **mSBC** (HFP Wideband
  Speech), and — on the new target — **LC3-SWB** (32 kHz super-wideband). Two data paths: **PCM**
  (audio routed straight to GPIO, bypassing Bluedroid) or **vHCI** (audio up through the stack to the
  app). Supported targets stated as "commonly available ESP32 and ESP32-S31" (S31 "HFP only supports
  HCI"). — [ESP-IDF hfp_ag README](https://github.com/espressif/esp-idf/blob/master/examples/bluetooth/bluedroid/classic_bt/hfp_ag/README.md)
- **cristianonescu/esp32-call-answer** (~1★) — pure ESP-IDF Classic-BT **HFP client** for call control
  (answer/hang up via physical buttons, Android + iPhone). — [repo](https://github.com/cristianonescu/esp32-call-answer)
- **edgarallan/Vintage-Tel-ESP32** (0★) — 1970s Italian rotary phone makes/receives calls over
  Bluetooth HFP; original pulse dial + electromechanical bell still work (bell rung by its own coils).
  C on ESP-IDF, ESP32. Novel/retro. — [repo](https://github.com/edgarallan/Vintage-Tel-ESP32)
- **zimmon-pl/ddr-rotary-phone** (~1★) — 1981 DDR rotary phone → Bluetooth headset + AI voice assistant;
  ESP32 Audio Kit V2.2, ES8388 codec, HFP. — [repo](https://github.com/zimmon-pl/ddr-rotary-phone)

### Inferences
- HFP on ESP32 is mostly used for **call-control appliances** (buttons, retro phones) rather than
  general audio, because the SCO voice link is narrowband and awkward vs A2DP for music.

### Gaps
- No large-star canonical HFP library equivalent to pschatzmann/ESP32-A2DP; HFP users go straight to the
  ESP-IDF examples.

---

## Q5: Novelty roundup (multi-speaker sync, bridges, retro, cross-transport)

### Takeaway
The most genuinely novel work clusters around transport bridges, retro emulation, and the new
LE-Audio-only sync capability.

### Cited Findings
- **BT-to-digital bridge:** amedes/esp_a2dp_sink_spdif — A2DP → S/PDIF optical/coax (~55★). — [repo](https://github.com/amedes/esp_a2dp_sink_spdif)
- **Retro dock emulation:** chemicstry/A2DP_iPod — ESP32 pretends to be an iPod on a 30-pin dock (~15★). — [repo](https://github.com/chemicstry/A2DP_iPod)
- **Retro telephony:** edgarallan/Vintage-Tel-ESP32, zimmon-pl/ddr-rotary-phone (HFP rotary phones). — [repo](https://github.com/edgarallan/Vintage-Tel-ESP32)
- **USB-DSP soundcard:** ZDarow/dq-dsp — S3 as 2-in/4-out UAC soundcard with crossover/PEQ + Web Serial UI. — [repo](https://github.com/ZDarow/dq-dsp)
- **On-chip mic-array + localization over UAC:** lzl1994-a11y/ESP32-S3-4-Mic-UAC-Array-Sound-Localization. — [repo](https://github.com/lzl1994-a11y/ESP32-S3-4-Mic-UAC-Array-Sound-Localization)
- **High-res codec decode on A2DP:** WillyBilly06 family (LDAC/aptX/aptX-HD/AAC/LHDC). — [repo](https://github.com/WillyBilly06/ESP32-A2DP-SINK-WITH-CODECS-UPDATED)
- **Multi-speaker sync (LE Audio native):** ESP32-S31 demo shows **dual-device synchronized playback**
  and Auracast broadcast — a capability classic A2DP never had; the sync is inherent to BIS/CIS
  isochronous channels. — [ESP32-S31 LE Audio docs](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s31/api-guides/esp-ble-audio/ble-audio-introduction.html)
- **Bluetooth-MIDI instrument:** hablijack/digikazoo — mic pitch → BLE-MIDI (audio-adjacent novelty). — [repo](https://github.com/hablijack/digikazoo)
- **P4 architecture pattern (relevant to audio):** ESP32-P4 has no radio; it pairs with an **ESP32-C6
  companion** over SDIO via **ESP-Hosted-MCU** (ESPHome calls it "ESP32 Hosted"). P4 brings USB 2.0 OTG,
  MIPI-DSI/CSI, H.264, and runs ESP-ADF for audio — so a P4 audio device gets Bluetooth *only* through
  the BLE-only C6 (still no A2DP; LE Audio would depend on the companion). — [CNX Software: Waveshare P4+C6](https://www.cnx-software.com/2025/11/19/waveshare-esp32-p4-esp32-c6-poe-development-board-targets-hmi-and-iot-applications/), [Espressif ESP32-P4](https://www.espressif.com/en/products/socs/esp32-p4)

### Inferences
- Framework split: A2DP/AVRCP projects lean Arduino (pschatzmann ecosystem); HFP, USB-UAC, LE Audio,
  and voice-streaming projects lean ESP-IDF.
- The next wave of novelty (Auracast broadcasters, LC3 earbuds, synced multi-speaker) is gated on
  H4/S31 availability, not on software creativity.

### Gaps
- No confirmed open-source project yet implements Auracast broadcast on shipping ESP32 hardware with
  meaningful traction; sskoog/ble_audio is the only claimant and is unverified (0 stars).
