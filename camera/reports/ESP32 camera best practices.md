# ESP32 camera modules and boards: what the driver and the field projects agree on

A sub-topic note for camera work on ESP32 and ESP32-S3 boards: the image-sensor modules (OV2640, OV3660, OV5640 and the newer GalaxyCore and SmartSens parts), the board around them, and the open-source projects that turn a board into a recorder, a stream or a snapshot publisher. It is built from Espressif's camera driver documentation and from reading seven field projects, with one no-name ESP32-S3 camera board (marked `ESPS3 RE:1.0`) used throughout as the worked example, because every one of those projects has had to deal with it. Nothing here was built or run for this repository.

## How to read this note

| Tag | Meaning |
|---|---|
| (e) | Espressif documentation or source: the `esp32-camera` driver README at commit [`281d951`](https://github.com/espressif/esp32-camera/tree/281d951f75b6559adec3cdb8cf076366da103880) (2026-10-30), the arduino-esp32 3.3.12 `CameraWebServer` example at [`94afccf`](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/ESP32/examples/Camera/CameraWebServer), ESP-IDF v5.5.1 `Kconfig.spiram` for the S3 |
| (p) | Project source or README at the pinned commit named in the Sources |
| (d) | Vendor or maintainer documentation page, read 2026-11-03 |
| (h) | Hardware fact from a datasheet or module ordering table, not re-fetched for this note |
| (i) | Inference or recommendation from this repository |

The projects' own measurements are quoted as theirs. The frame-rate tables below come from two different projects on two different boards and are not directly comparable.

## Practice 1: find out which PSRAM the board has before you choose a sensor or a frame size

**What.** The camera driver puts frame buffers in PSRAM, and on the ESP32-S3 the PSRAM bus width decides the frame rate more than the sensor does. Read the module code or the board's documentation and write down: quad (QSPI, 4 data lines) or octal (OPI, 8 lines), and how many megabytes.

**Why.** The driver's README requires PSRAM for anything above CIF in JPEG, and says that writing to PSRAM "is not particularly fast", worse when WiFi is on (e); Espressif's own example bends the first rule with a single SVGA JPEG buffer in DRAM when no PSRAM is found (Practice 2), which works only while internal RAM is still unfragmented (i). The S3 clocks either bus at 40 or 80 MHz, with 120 MHz stable for quad and experimental for octal (e, `Kconfig.spiram`), so at the same clock an octal part moves twice the bytes per cycle (i). The field numbers follow that: the MJPEG2SD maintainer measured an S3 with an N8R8 module (octal) at "about double the speed" of a classic ESP32, recording at the OV2640's full frame rates for every size except UXGA, and attributes it "mainly" to the faster PSRAM (p). The same README tells readers to "avoid no-name boards marked `ESPS3 RE:1.0`"; its pin file explains why: that board "uses slow 8MB QSPI PSRAM, only 4MB addressable" (p). Read the second half as the maintainer's observation of that board, not a chip limit: the S3 maps up to 32 MB of external memory, shared with flash code and rodata, so 8 MB of PSRAM is normally addressable whatever its bus width (e, external RAM guide); the bandwidth is the penalty. The MicroPython camera port ships separate firmware for `ESP32_GENERIC_S3` and `ESP32_GENERIC_S3-SPIRAM_OCT`, and a dedicated build for that board (p).

**How.**
- Module code: Espressif S3 modules end in `N<flash>R<psram>`; `R8` is 8 MB octal, `R2` is 2 MB quad (h, module ordering tables; the Freenove and M5Stack UnitCamS3 boards are N8R8 and N16R8). A board that only says "8MB PSRAM" needs the schematic or the vendor page; the esp3d.io page for the RE:1.0 board says "8MB PSRAM (qspi)" (d).
- Build for what you have. Arduino IDE: `ESP32S3 Dev Module`, PSRAM `QSPI PSRAM` for a quad part and `OPI PSRAM` for octal; PlatformIO: `board_build.arduino.memory_type = qio_qspi` or `qio_opi`. The wrong choice fails only in the boot log: a PSRAM error line, then the sketch runs with no PSRAM, and `psramFound()` on the prebuilt S3 libraries still returns true (GUI guide), so print `ESP.getPsramSize()` and allocate a buffer (board inventory note).
- Expect a quad-PSRAM S3 to sit between a classic ESP32 and an octal S3. Stay at SVGA or XGA for recording and streaming, keep UXGA for stills, and measure before promising a frame rate (i).

## Practice 2: let the driver's own rules set frame buffers, grab mode and format

**What.** Three driver facts decide latency and frame rate; set them deliberately rather than inheriting an example's values.

**Why (e).** From the driver README's "Important to remember":
- With one frame buffer the driver waits for VSYNC, starts DMA, stops after the frame and hands the buffer over: more control, longer time per frame.
- With two or more buffers DMA runs continuously and frames queue up: "double the frame rate", more CPU and memory, and "please use only with JPEG".
- YUV or RGB capture strains the PSRAM path and can drop image data, especially with WiFi up; capture JPEG and convert with `fmt2rgb888` or `frame2bmp` when you need pixels.
- `CONFIG_CAMERA_PSRAM_DMA` (off by default) enables PSRAM DMA on S2 and S3, switchable at runtime with `esp_camera_set_psram_mode()`.

Espressif's own `CameraWebServer` example applies them: 20 MHz XCLK, JPEG, quality 12, one buffer and `CAMERA_GRAB_WHEN_EMPTY` as the base, then, when PSRAM is found, quality 10, two buffers and `CAMERA_GRAB_LATEST`; without PSRAM it drops to SVGA with the buffer in DRAM; and it starts streaming at QVGA regardless of the configured capture size (e).

**How.** For a stream or a recorder: JPEG, `fb_count = 2`, `CAMERA_GRAB_LATEST`, `CAMERA_FB_IN_PSRAM`. For a snapshot publisher that must not serve a stale frame, no grab mode is enough on its own: the driver fills a buffer as soon as one is free, which is right after `esp_camera_init()` or `esp_camera_fb_return()`, not when `esp_camera_fb_get()` is called, and its own header says the first `fb_count` frames under `WHEN_EMPTY` "might be old" (e). Take and return as many frames as there are buffers before keeping one, or compare the frame's timestamp with the request time, and accept the latency. Above XGA on a quad-PSRAM board, go back to one buffer (i: two buffers put the driver in continuous capture, which a quad bus already struggles to feed at UXGA, while one buffer paces capture to the consumer). Treat `jpeg_quality` as the first knob to turn when the SD card or the network cannot keep up: the range is 0 to 63 and lower numbers are larger files. Below about 10 at XGA and above the sensor's output can outgrow the driver's default JPEG buffer estimate and frames are dropped (i); `jpeg_buffer_size` sets it explicitly (e).

## Practice 3: match the sensor to the board's power and the chip's memory

**What.** OV2640 is the default and the safe choice; OV3660 and OV5640 fit the same connector but not the same power budget; the GalaxyCore and SmartSens parts are small-sensor options for specific boards.

**Why.** The driver lists OV2640 (1600 x 1200), OV3660 (2048 x 1536), OV5640 (2592 x 1944), OV7670, OV7725, NT99141, GC032A, GC0308, GC2145, BF3005, BF20A6, SC101IOT, SC030IOT and SC031GS, each with its formats (e). MJPEG2SD's maintainer notes that the OV5640 and OV3660 "pinouts are compatible with boards designed for the OV2640 but the voltage supply is too high for their internal 1.5V regulator, so the camera overheats unless a heat sink is applied"; that for recording the OV5640 "should only be used with an ESP32S3 board"; and that frame sizes above FHD "should only be used for still images due to memory limitations", with recordable OV5640 rates on an S3 of 4 to 6 fps from FHD up to QSXGA (p). Motion detection in that project stops above SXGA "due to jpeg decoder limitations" (p).

**How.** Buy the OV2640 unless you need the resolution. If you fit an OV5640 or OV3660 to a board designed for the OV2640, the maintainer's remedy is a heat sink (p); treat that as managing a regulator run out of spec rather than fixing it, and prefer a module or board built for the sensor's supply (i). Pair it with an S3 with octal PSRAM and plan FHD as the recording ceiling. Check the lens: wide-angle OV2640 modules exist and change the field of view without changing any code (i).

## Practice 4: count the buses before you plan the SD card, the microphone and the pins

**What.** A camera uses the parallel data lines plus XCLK, PCLK, VSYNC, HREF and the SCCB pair, which on an S3 is fourteen GPIOs. What is left must carry the SD card, a microphone, an LED and whatever else the project wants.

**Why (p).** MJPEG2SD runs the SD card in 1-bit MMC mode by default on the classic ESP32 because it is "practically as fast" as 4-bit there and frees pin 4 (the lamp) and pin 12 (a PIR input); on the S3 a user measured 4-bit mode at double the speed, so the choice is a real trade. Audio recording "works fine on ESP32S3 but is not viable on ESP32 as it significantly slows down the frame rate"; an I2S microphone works on both chips, a PDM microphone only on the S3 (the classic ESP32 does PDM on I2S0, which the camera already occupies there (e)); an I2S amplifier needs one free pin on the S3 if it shares the clock pins with an I2S microphone. The project's answer to running out of pins is an auxiliary board running the same firmware for motors and servos. On the classic AI-Thinker board, pin 16 belongs to the PSRAM and pin 32 switches camera power; ESPHome's documentation carries the same GPIO16 warning (d).

The SD bus itself differs by chip. The classic ESP32's SDMMC slot 1 is fixed by the IO MUX to GPIO14 (CLK), 15 (CMD), 2 (D0), 4 (D1), 12 (D2) and 13 (D3), and slot 0 sits on the flash pins (e), so a 4-bit card on an ESP32-CAM necessarily takes the lamp pin and GPIO12, which is also `MTDI`, the strapping pin that sets the flash voltage at reset (h); 1-bit mode is what gives those two back. The S3 routes SDMMC through the GPIO matrix, which is why `SD_MMC.setPins()` stores the pins there and, on the classic ESP32, only checks that they are the slot-1 pins (e, arduino-esp32 3.3.12 `SD_MMC.cpp`), and why the RE:1.0 board can put its card on 42, 39 and 41 (Practice 7).

**How.** Draw the pin map before buying: camera 14 pins, SD 3 (1-bit) or 6 (4-bit), I2S microphone 3, LED 1; on the classic ESP32 the SD pins are not yours to choose. On the RE:1.0 board that leaves almost nothing on the header (Practice 7): the S3 has pins to spare, the 16-pin ESP32-CAM footprint does not bring them out (i). If you need more, the camera board streams and a second board does the rest.

## Practice 5: choose the project by what leaves the board, then check it names your board

**What.** The seven projects below cover four jobs. Pick by job first, then by whether the project already has a pin profile for the board in hand, then by framework.

| Job | Project | Framework, licence | Board profiles |
|---|---|---|---|
| Record to SD on motion, stream MJPEG and RTSP, alert (MQTT with Home Assistant, Telegram), upload (FTP, WebDAV), audio and intercom | [ESP32-CAM_MJPEG2SD](https://github.com/s60sc/ESP32-CAM_MJPEG2SD/tree/b0f6a95afc5835134509a837377c8d011a39d4b4) (s60sc; 1777 stars, pushed 2026-11-03) | Arduino, AGPL-3.0 | 24 boards in `ESP32-CAM_MJPEG2SD.h`, including the RE:1.0 board as `CAMERA_MODEL_NEW_ESPS3_RE1_0` with its SD and microphone pins |
| Plain RTSP into an NVR, several clients, audio and subtitles, minimal UI | [ESP32-RTSPServer](https://github.com/rjsachse/ESP32-RTSPServer/tree/ea41b764eb7d36e3dde981eec6da0336b8009f44) (rjsachse; 93 stars, last push 2025-09-07) | Arduino library, MIT | Its `BasicVideo` example pin file carries `CAMERA_MODEL_NEW_ESPS3_RE1_0` and `CAMERA_MODEL_UICPAL_ESP32` |
| RTSP stream from a configured board, web setup, the largest user base | [esp32cam-rtsp](https://github.com/rzeldent/esp32cam-rtsp/tree/14057dde6b2c81e7a1d06c6d7740a1b4f130b8b7) (rzeldent; 1218 stars, pushed 2026-10-12) | PlatformIO Arduino, GPL-3.0 | 22 board JSONs (AI-Thinker, ESP-EYE, S3-EYE, S3-CAM V3, Freenove S3 N8R8, M5Stack family, XIAO ESP32S3 Sense, TTGO); no RE:1.0 profile |
| One snapshot, pushed over HTTP, MQTT, FTP, SMB or WebSocket | [esp-idf-http-camera](https://github.com/nopnop2002/esp-idf-http-camera/tree/a75bca2bed6ce1f5863232c0fc8950242d1b62ed) and its mqtt, ftp, smb and websocket siblings (nopnop2002; 7 to 31 stars each, pushed 2026-09/10) | ESP-IDF 5, MIT (the mqtt one has no licence file) | Kconfig choice "UICPAL ESPS3 CAM RE:1.0" plus AI-Thinker, Freenove WROVER and S3, ESP-EYE, T-Journal; frame size and shutter trigger in menuconfig |
| Camera from MicroPython | [micropython-camera-API](https://github.com/cnadler86/micropython-camera-API/tree/8df3f70b20e52adad24f3f3de42628366f11cc06) (cnadler86; 170 stars, pushed 2026-01-12) | MicroPython user module, MIT | Release firmware per board, including `NEW_ESPS3_RE1_0` and separate generic S3 builds for quad and octal PSRAM |
| Home Assistant camera with no code | ESPHome `esp32_camera` ([docs](https://esphome.io/components/esp32_camera.html)) | ESPHome, GPL/MIT mix | Any pin map in YAML; `psram:` block sets `mode: octal` or quad and the speed; resolution, frame-buffer count and location, idle and maximum frame rate are options |
| 3D-printer controller that also has a camera | [ESP3D](https://github.com/luc-github/ESP3D/tree/8cbc5e95db84c6dcc22207bbb941ff1e42abf729) (luc-github; 2002 stars, pushed 2026-10-30) | Arduino, GPL-3.0 | `CAMERA_MODEL_UICPAL_ESP32S3` in `esp3d_pins.h`; the camera is an add-on, not the purpose |

**Why.** The jobs differ in what they demand of the board. Recording to SD needs the card bus and PSRAM for the AVI assembly; RTSP needs stable frame pacing and a network stack that tolerates several clients; a snapshot publisher needs almost nothing and runs happily on a classic ESP32. MJPEG2SD's README warns that "the ESP32 cannot support all of the features as it will run out of heap space" (p). The maintainers' own frame-rate tables show the ceiling: MJPEG2SD on a classic ESP32 records SVGA at 20 fps and XGA and above at 5 fps against the OV2640's 25 and 12.5 (p); ESP32-RTSPServer on an S3 streams VGA and SVGA at 25 fps, XGA to SXGA at 12.5 and UXGA at 5 (p).

**How.** With a board no project names, write the pin profile yourself from a project that does (Practice 7) and submit it; MJPEG2SD's RE:1.0 support arrived that way, in version 9.62, and its SD pin typo was found and fixed by two users within a month ([#418](https://github.com/s60sc/ESP32-CAM_MJPEG2SD/issues/418)). For esp32cam-rtsp that means a board JSON with the pins and `memory_type = qio_qspi`, modelled on its `esp32cam_s3_wroom_n16r8.json` (p). Note the licences before you ship: MJPEG2SD is AGPL-3.0, esp32cam-rtsp and ESP3D are GPL-3.0; the RTSP library, the IDF publishers (except the mqtt one, which has no licence file) and the MicroPython module are MIT.

## Practice 6: run the project's own board identification before you suspect anything else

**What.** Every project in the table has a board-selection step, and a wrong board selection is the usual first cause of a "camera init" failure (i; MJPEG2SD #379 is the RE:1.0 case).

**Why (p).** MJPEG2SD's README says `Camera init error 0x105` and `Startup Failure: Check SD card inserted` "is usually a camera board selection issue", and separately that "some clone boards have different specs" and that the app's warnings are telling the user about their setup. esp32cam-rtsp opens its boards section with "there are a lot of boards available that are all called ESP32-CAM. However, there are differences in CPU, how the camera is connected, presence of PSRAM or not". The RE:1.0 board exists in the projects under two names, `NEW_ESPS3_RE1_0` and `UICPAL_ESP32S3`, for the same pins.

The number says what failed, not why. `0x105` is `ESP_ERR_NOT_FOUND`, which driver releases v2.0.0 to v2.0.15 return when the SCCB probe gets no answer at any sensor address; the pinned commit returns `0x106`, `ESP_ERR_NOT_SUPPORTED`, for that case and for a sensor that answered but no detector recognised (e); the log line before it tells them apart, since a recognised address prints `Camera PID=` first. Either way the driver found no usable sensor on the control bus. After a wrong pin map, the usual hardware cause is a 3.3 V rail that sags when the sensor clock, the PSRAM and the radio start together, on a board fed through a thin USB lead or a regulator at its limit (i); MJPEG2SD's README puts "inadequate power supply" behind its `Crash loop detected` warning in the line after the one on `0x105` (p).

**How.** Select the board by its printed marking, flash the project's stock build, and read the boot log: MJPEG2SD prints `PSRAM size`, `Camera init OK for model OV2640 on board <name>` and the SD card type and size before it does anything else ([#379](https://github.com/s60sc/ESP32-CAM_MJPEG2SD/issues/379) shows a full boot of the RE:1.0 board). Only after those three lines are right is a WiFi or recording problem a WiFi or recording problem. The board inventory note's probes (PSRAM allocation, I2C scan, SD probe) are the framework-neutral version of the same check. If the board name is right and the error stays, check the supply before the sensor: feed the board from a source with margin, measure the 3.3 V rail at the camera connector while the camera initialises, and add bulk capacitance at the board's input if it dips (i). Swapping sensors comes after that.

## Practice 7: the worked example, a no-name `ESPS3 RE:1.0` board

**What.** An AliExpress ESP32-S3 camera board labelled `ESPS3 RE:1.0` (also sold as "UICPAL ESP32-S3"), with 16 MB flash, 8 MB quad PSRAM, an OV2640, a microSD slot wired for 1-bit SDIO, an I2S microphone, a WS2812 RGB LED and a 3D antenna. It is the board the pasted project list was written for, and the one MJPEG2SD tells people to avoid.

**Pin map (p, three independent sources agree: MJPEG2SD `camera_pins.h`, ESP3D `esp3d_pins.h`, nopnop2002 `camera_pin.h`; SD and LED pins also on the esp3d.io page (d)).**

| Signal | GPIO | Signal | GPIO |
|---|---|---|---|
| XCLK | 10 | Y9…Y2 (D7…D0) | 11, 9, 8, 6, 4, 2, 3, 5 |
| SIOD / SIOC | 21 / 14 | VSYNC / HREF / PCLK | 13 / 12 / 7 |
| PWDN / RESET | not wired | SD CLK / CMD / D0 | 42 / 39 / 41 |
| I2S mic SD / WS / SCK | 35 / 37 / 36 | LED | 33 (WS2812) or 34 (green) |

The microphone and LED pins, 33 to 37, are the S3's octal-SPI lines (`SPIIO4` to `SPIIO7` and `SPIDQS`). They are free here only because this board's flash and PSRAM are quad; on an `R8` module they belong to the PSRAM, so do not copy this part of the map to an octal board, and do not build this board as `OPI PSRAM` (h, S3 datasheet pin table).

**Build (p, d).** Arduino `ESP32S3 Dev Module`, PSRAM `QSPI PSRAM` (not OPI), flash 16 MB, partition `16MB (3MB APP…)` or the `8M with spiffs` scheme MJPEG2SD lists. Keep UXGA off and use one frame buffer above XGA (Practice 2). Two quirks from the maintainers: the SD pin `D0` was published as 4 for a month and is 41 ([#418](https://github.com/s60sc/ESP32-CAM_MJPEG2SD/issues/418)); and the board's USB-UART bridge needs DTR and RTS de-asserted to show serial output, so set `monitor_dtr = 0` and `monitor_rts = 0` in PlatformIO or `rts=off,dtr=off` in `arduino-cli monitor`; the Arduino IDE cannot do that per board, and the esp3d.io page's workaround is to switch the board selection to a classic ESP32 entry while watching the monitor (d).

**What to expect (i, from Practices 1 and 2).** Frame rates between a classic ESP32 and an octal-PSRAM S3; fine for SVGA recording and RTSP at the OV2640's rates, short of what a Freenove or XIAO Sense board does at XGA and above. For a new purchase the projects' consensus is a board with an `R8` module; for a board already on the desk, the pin map above and a built-in profile in MJPEG2SD, the RTSP library, the IDF publishers, the MicroPython port, ESPHome or ESP3D will run it; esp32cam-rtsp needs the board JSON from Practice 5.

## Pre-flight checklist

- [ ] PSRAM bus (quad or octal) and size known from the module code or schematic, and the build set to match; `ESP.getPsramSize()` printed and a buffer allocated.
- [ ] Sensor chosen for the board's power and the chip's memory: OV2640 by default; heat sink and octal-PSRAM S3 for OV5640; FHD as the recording ceiling.
- [ ] Driver settings set on purpose: JPEG, `fb_count` 2 with `GRAB_LATEST` for streams, `fb_count` frames discarded (or a timestamp check) for fresh snapshots, buffers in PSRAM; one buffer above XGA on quad PSRAM.
- [ ] Pin budget drawn: camera 14, SD 3 or 6 (fixed to 14, 15, 2, 4, 12, 13 on the classic ESP32), microphone 3, LED, and what is left.
- [ ] Project chosen by job, with a board profile or one written and submitted; licence noted (AGPL, GPL, MIT).
- [ ] Project's stock build flashed first; the boot log shows PSRAM size, camera init with the right board name, and the SD card before anything else is debugged.
- [ ] On `Camera init error 0x105` (or `0x106` on the current driver): board selection first, then the 3.3 V rail during camera start-up, then the sensor.
- [ ] Serial monitor DTR/RTS handled on boards whose bridge needs it.

## Common mistakes to avoid

- Buying by "8MB PSRAM" without reading whether it is quad or octal, then blaming the sensor for the frame rate.
- Building with `OPI PSRAM` for a quad part, or the reverse, and trusting `psramFound()`.
- Expecting `CAMERA_GRAB_WHEN_EMPTY` with one buffer to guarantee a fresh frame; the driver fills the buffer when it is free, not when asked.
- Copying the RE:1.0 microphone and LED pins (33 to 37) to an octal-PSRAM module, where they are the PSRAM bus.
- Two frame buffers in RGB or YUV. The driver says JPEG only.
- Fitting an OV5640 to a classic ESP32 board, or without a heat sink.
- Enabling 4-bit SD and audio and a PIR on a board that has pins for two of the three.
- Debugging WiFi before the boot log shows the camera initialised on the right board name.
- Swapping the sensor on `Camera init error 0x105` before checking the pin map and the rail; the code only says the sensor did not answer.
- Assuming the Arduino IDE serial monitor shows nothing because the firmware is dead, on a board whose bridge needs DTR and RTS off.

## Sources

Read 2026-11-03; commits are the default-branch `HEAD` on that date unless a tag is given.

- espressif/esp32-camera `281d951f75b6559adec3cdb8cf076366da103880` (README: supported SoCs and sensors, "Important to remember"; `driver/esp_camera.c` `camera_probe()` returns `ESP_ERR_NOT_SUPPORTED` when no sensor answers, where tags v2.0.0 to v2.0.15 returned `ESP_ERR_NOT_FOUND`, the `0x105` the projects quote): https://github.com/espressif/esp32-camera
- arduino-esp32 3.3.12 `94afccf`, `libraries/ESP32/examples/Camera/CameraWebServer` (`CameraWebServer.ino` configuration, `camera_pins.h` board list): https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/ESP32/examples/Camera/CameraWebServer
- ESP-IDF v5.5.1 `components/esp_psram/esp32s3/Kconfig.spiram` (quad and octal modes, 40/80/120 MHz): https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_psram/esp32s3/Kconfig.spiram
- s60sc/ESP32-CAM_MJPEG2SD `b0f6a95afc5835134509a837377c8d011a39d4b4` (README, `ESP32-CAM_MJPEG2SD.h`, `src/camera_pins.h`), issues [#379](https://github.com/s60sc/ESP32-CAM_MJPEG2SD/issues/379) (RE:1.0 boot log and pins) and [#418](https://github.com/s60sc/ESP32-CAM_MJPEG2SD/issues/418) (SD D0 fix): https://github.com/s60sc/ESP32-CAM_MJPEG2SD
- rjsachse/ESP32-RTSPServer `ea41b764eb7d36e3dde981eec6da0336b8009f44` (README test table, `examples/BasicVideo/camera_pins.h`): https://github.com/rjsachse/ESP32-RTSPServer
- rzeldent/esp32cam-rtsp `14057dde6b2c81e7a1d06c6d7740a1b4f130b8b7` (README boards section, `boards/*.json`): https://github.com/rzeldent/esp32cam-rtsp
- nopnop2002/esp-idf-http-camera `a75bca2bed6ce1f5863232c0fc8950242d1b62ed` (`main/Kconfig.projbuild`, `main/camera_pin.h`): https://github.com/nopnop2002/esp-idf-http-camera; esp-idf-mqtt-camera `ade2488`, esp-idf-ftp-camera `38c6368`, esp-idf-smb-camera `ba5b9e8`, esp-idf-websocket-camera `461bce9`
- cnadler86/micropython-camera-API `8df3f70b20e52adad24f3f3de42628366f11cc06` (README, release v1.27.0 firmware list): https://github.com/cnadler86/micropython-camera-API
- luc-github/ESP3D `8cbc5e95db84c6dcc22207bbb941ff1e42abf729` (`esp3d/src/include/esp3d_pins.h`): https://github.com/luc-github/ESP3D; esp3d.io UICPAL ESP32 S3 page (specs, SD pins, DTR/RTS note): https://esp3d.io/esp3d/version-3x/hardware/esp_boards/esp32-s3/uicpal/
- ESPHome `esp32_camera` component documentation: https://esphome.io/components/esp32_camera.html
- ESP-IDF v5.5.1, ESP32 SD/MMC host driver (slot pin table, slot 0 on the flash pins): https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32/api-reference/peripherals/sdmmc_host.html; arduino-esp32 3.3.12 `libraries/SD_MMC/src/SD_MMC.cpp` (`setPins` under `SOC_SDMMC_USE_GPIO_MATRIX`); ESP32-WROVER-E datasheet v2.4 pin table (`MTDI` on GPIO12)
- Related in this repository: board inventory note (PSRAM test, I2C scan, SD probe); GUI guide Practice 15 (vendor bring-up) and its PSRAM gotchas; appliance case study (USB and SD under load).
