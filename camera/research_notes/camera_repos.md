# Camera projects: verification of the pasted list (2026-11-03)

Starting point: a pasted list of seven projects said to support a no-name ESP32-S3 camera board marked `ESPS3 RE:1.0`. Every claim in that list was checked through the GitHub API and the pinned files on 2026-11-03. Commits are the default-branch `HEAD` on that date.

| Claim in the list | Checked | Result |
|---|---|---|
| MJPEG2SD has the board built in as `CAMERA_MODEL_NEW_ESPS3_RE1_0` with SD and mic pins | `src/camera_pins.h` at `b0f6a95` | Confirmed: camera, SD (42/39/41), I2S mic (35/37/36), LED 33/34; comment "uses slow 8MB QSPI PSRAM, only 4MB addressable" |
| MJPEG2SD README says to avoid the board | README line 27 | Confirmed: "avoid no-name boards marked `ESPS3 RE:1.0`" |
| Issue #379 has the board pinout; #418 fixes the SD pin | both issues | Confirmed: #379 (2024-03, closed) carries a full boot log and the pin block; #418 (2024-04, closed) corrects `SD_MMC_D0` from 4 to 41; the board arrived in version 9.62 via a user pull request |
| ESP32-RTSPServer's example pin file includes the board | `examples/BasicVideo/camera_pins.h` at `ea41b76` | Confirmed: `CAMERA_MODEL_NEW_ESPS3_RE1_0` at line 435 and `CAMERA_MODEL_UICPAL_ESP32` at 508; README test table is for an OV2640 on an S3 (VGA/SVGA 25 fps, XGA–SXGA 12.5, UXGA 5) |
| ESP3D names the board as `CAMERA_MODEL_UICPAL_ESP32S3` | `esp3d/src/include/esp3d_pins.h` at `8cbc5e9` | Confirmed; same camera pins as MJPEG2SD |
| nopnop2002 IDF camera projects have a Kconfig entry "UICPAL ESPS3 CAM RE:1.0" | `main/Kconfig.projbuild`, `main/camera_pin.h` in esp-idf-http-camera at `a75bca2` | Confirmed (`BOARD_ESPS3_CAM_UICPAL`); pins identical. Siblings: mqtt `ade2488` (no licence file), ftp `38c6368`, smb `ba5b9e8`, websocket `461bce9`, all MIT except mqtt |
| micropython-camera-API supports the board | release v1.27.0 assets | Confirmed: `mpy_cam-v1.27.0-NEW_ESPS3_RE1_0.zip`, alongside generic S3 builds for quad and octal PSRAM |
| esp32cam-rtsp has no profile for the board | `boards/` at `14057dd`, code search for "UICPAL" | Confirmed: 22 board JSONs, none for it; `esp32cam_s3_wroom_n16r8.json` is the template (`memory_type: qio_opi`, pins as `CAMERA_CONFIG_PIN_*` flags) |
| ESPHome `esp32_camera` takes any pin map | esphome.io component page | Confirmed; `psram:` block with `mode` and `speed`, warning about GPIO16 on PSRAM boards |
| Build notes: ESP32S3 Dev Module, QSPI PSRAM, 16 MB flash | MJPEG2SD README build section; esp3d.io page | Consistent: MJPEG2SD lists `ESP32S3 Dev Module`, PSRAM enabled, `8M with spiffs` or `16MB (3MB APP…)`; esp3d.io says 16 MB flash and "8MB PSRAM (qspi)" |

Additional facts found while reading:

- esp3d.io's board page: the UART bridge needs DTR and RTS off to show serial output (`monitor_dtr = 0`, `monitor_rts = 0`); SD is 1-bit SDIO; WS2812 on 33.
- MJPEG2SD on the classic ESP32 records SVGA at 20 fps and XGA–UXGA at 5 fps against the OV2640's 25 and 12.5; an S3 with an N8R8 module runs "about double" and records at full sensor rates except UXGA (10 fps). OV5640 recording on an S3: FHD 6, QHD 6, QXGA 5, WQXGA 5, QSXGA 4 fps. SD 4-bit mode measured at double the 1-bit speed on the S3 by a user (issue #529).
- espressif/esp32-camera `281d951`: driver supports ESP32, S2 and S3; fourteen sensors; PSRAM required above CIF in JPEG; one buffer waits for VSYNC, two or more double the rate but JPEG only; YUV/RGB can drop data, convert from JPEG instead; `CONFIG_CAMERA_PSRAM_DMA` off by default.
- arduino-esp32 3.3.12 `CameraWebServer`: 20 MHz XCLK, JPEG quality 12 → 10 with PSRAM, `fb_count` 1 → 2, `GRAB_WHEN_EMPTY` → `GRAB_LATEST`, SVGA in DRAM without PSRAM; 16 board profiles, none for the RE:1.0 board.
- ESP-IDF v5.5.1 S3 `Kconfig.spiram`: quad or octal mode; 40, 80 or 120 MHz, with 120 MHz stable for quad and experimental for octal.

Repositories (stars, last push, licence): s60sc/ESP32-CAM_MJPEG2SD 1777, 2026-11-03, AGPL-3.0; rjsachse/ESP32-RTSPServer 93, 2025-09-07, MIT; luc-github/ESP3D 2002, 2026-10-30, GPL-3.0; nopnop2002/esp-idf-http-camera 31, 2026-10-22, MIT; cnadler86/micropython-camera-API 170, 2026-01-12, MIT; rzeldent/esp32cam-rtsp 1218, 2026-10-12, GPL-3.0; espressif/esp32-camera 2836, 2026-10-30, Apache-2.0.
