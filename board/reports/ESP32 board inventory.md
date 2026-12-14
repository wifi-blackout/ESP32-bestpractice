# Inventory the board before you choose a pattern

Every guide in this repository routes by what the board has: which chip, how much internal RAM and PSRAM, which radios, which panel and touch controller, what sits on the I2C bus, which pins are already spoken for. This note is the step before those routers: a starting report for an unfamiliar board, built from what the chip and the core can tell you at boot, plus a few runtime probes for what they cannot. It is written for arduino-esp32 3.3.12 (ESP-IDF 5.5), the pin most guides use (the debugging and power guides are on arduino-esp32 2.0.14, ESP-IDF 4.4.6, and say so), and it reproduces no vendor code.

## How to read this note

| Tag | Meaning |
|---|---|
| (s) | Verified by reading pinned source: arduino-esp32 3.3.12, commit [`94afccf`](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8), and ESP-IDF [v5.5.1](https://github.com/espressif/esp-idf/tree/v5.5.1) headers |
| (d) | Vendor documentation, read 2026-11-03 |
| (h) | Datasheet fact, from memory of the part's documentation and not re-fetched for this note |
| (i) | Inference or recommendation from this repository |

## Practice 1: turn on the core's own boot report first

**What.** Before writing a line of your own, let the core print what it knows. arduino-esp32 ships a chip debug report that runs before and after `setup()`. It prints at `CORE_DEBUG_LEVEL` 4 (`DEBUG`) or above, or at any level if the sketch defines one function (s):

```cpp
#include <Arduino.h>
ENABLE_CHIP_DEBUG_REPORT   // expands to: bool shouldPrintChipDebugReport(void) { return true; }
```

**Why (s).** `cores/esp32/main.cpp` calls `printBeforeSetupInfo()` and `printAfterSetupInfo()` around `setup()`, guarded by `ARDUHAL_LOG_LEVEL >= ARDUHAL_LOG_LEVEL_DEBUG` or by `shouldPrintChipDebugReport()`, a weak function that returns false unless the sketch overrides it; `Arduino.h` provides the `ENABLE_CHIP_DEBUG_REPORT` macro for that ([main.cpp#L43-L72](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/main.cpp#L43-L72), [Arduino.h#L246-L250](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/Arduino.h#L246-L250)). The report, in [`chip-debug-report.cpp`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/chip-debug-report.cpp), prints:

- **Chip:** model (every chip through C5, C61 and H21), package from eFuse, revision, cores, CPU and XTAL frequency, and the `esp_chip_info()` feature bits decoded as embedded flash, embedded PSRAM, 2.4 GHz WiFi, Classic BT, BLE and IEEE 802.15.4.
- **Memory:** total, free, allocated, minimum free and largest free block for internal RAM, and the same for SPIRAM with its bus mode (OPI or QSPI) when `psramFound()` is true.
- **Flash:** size read from the chip, block, sector and page size, bus speed with its source clock and divider, and the bus mode the image was built for (OPI, QIO, QOUT, DIO, DOUT).
- **Partitions:** every partition with address, size, type and subtype (factory, OTA_n, NVS, coredump, FAT, SPIFFS, LittleFS and the rest).
- **Software:** compile date and host OS, ESP-IDF and Arduino core versions.
- **Board:** `ARDUINO_BOARD`, `ARDUINO_VARIANT`, the FQBN or, failing that, the core debug level, which core Arduino and its events run on, `ARDUINO_USB_MODE` and `ARDUINO_USB_CDC_ON_BOOT`.
- **After setup:** the memory figures again, so you can see what `setup()` cost, and a **GPIO table** from the peripheral manager listing every pin that a driver has claimed, with its bus type, unit and channel.

That last table is the fastest honest answer to "which pins does this firmware already use"; it lists pins claimed by drivers the running sketch initialised, so run it inside the vendor example or the application, not a blank sketch. Two caveats: with `ARDUINO_USB_CDC_ON_BOOT` the report waits up to two seconds for a serial monitor before printing (s), and on the prebuilt S3 libraries `psramFound()` is not a hardware check: with `CONFIG_SPIRAM_BOOT_INIT` the detection block is compiled out and it returns true whether or not the boot-time init succeeded (s), so read the SPIRAM total rather than trusting the section's presence. A wrong bus mode shows as a PSRAM error line early in the boot log, after which the sketch runs with no PSRAM (see the GUI guide's PSRAM gotcha).

**How.** Build once with `-DCORE_DEBUG_LEVEL=4` or the macro, open the monitor, and paste the two blocks into the project's notes as the first entry of the inventory. The report carries the eFuse MAC and the partition map; redact the MAC before the notes go anywhere public (i). Then turn it off for production builds; it costs boot time and prints the partition map to anyone on the port.

## Practice 2: add the probes the report leaves out

**What.** Four things the boot report does not say, each one `Serial.printf` line, kept behind a console command or a boot-time flag so they can be re-run after a hardware change.

**Why and how (s unless marked).**

- **Why the chip last reset.** `esp_reset_reason()` separates power-on from brownout, watchdogs, panic and software restart. The debugging guide's Practice 1 turns this into a ring with a snapshot; the inventory needs only the current value.
- **What the chip can do at all.** The `SOC_*_SUPPORTED` macros in ESP-IDF's `soc_caps.h` are compile-time truth per target. The ones that change routing decisions, from the v5.5.1 headers:

  | Target | WiFi | BLE | BT Classic | 802.15.4 | USB OTG | USB Serial/JTAG | SDMMC host | LCD I80 | LCD RGB | MIPI-DSI | Camera (DVP) | TWAI | Touch pads | DAC | Ethernet MAC | Temp sensor |
  |---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
  | ESP32 | yes | yes | yes | | | | yes | yes | | | yes (I2S0) | yes | yes | yes | yes | |
  | ESP32-S2 | yes | | | | yes | | | yes | | | yes (I2S0) | yes | yes | yes | | yes |
  | ESP32-S3 | yes | yes | * | | yes | yes | yes | yes | yes | | yes | yes | yes | | | yes |
  | ESP32-C3 | yes | yes | * | | | yes | | | | | | yes | | | | yes |
  | ESP32-C6 | yes | yes | * | yes | | yes | | | | | | yes | | | | yes |
  | ESP32-C5 | yes | yes | * | yes | | yes | | | | | | yes | | | | yes |
  | ESP32-P4 | | | | | yes | yes | yes | yes | yes | yes | yes (+MIPI-CSI) | yes | yes | | yes | yes |

  \* `SOC_BT_SUPPORTED` is set on the S3, C3, C6 and C5 headers, but it only means a Bluetooth controller exists; the Classic macro is `SOC_BT_CLASSIC_SUPPORTED`, which only the ESP32 header defines, and `esp_chip_info()`'s `CHIP_FEATURE_BT` bit is the runtime check (s). The camera column is `SOC_LCDCAM_CAM_SUPPORTED` on the S3 and P4 and `SOC_I2S_SUPPORTS_LCD_CAMERA` on the ESP32 and S2, which is how the esp32-camera driver covers all three older chips; the P4 adds MIPI-CSI (s). The Bluetooth guide's Practice 1 has the per-chip radio matrix. Print the macros you care about with `#ifdef` lines once; they do not change at runtime.
- **Whether flash encryption and secure boot are on.** `esp_flash_encryption_enabled()` and `esp_secure_boot_enabled()` (ESP-IDF `esp_flash_encrypt.h`, `esp_secure_boot.h`) tell you what the board you were handed already enforces: with flash encryption `esptool` reads back ciphertext (and in release mode cannot read at all) while a plain OTA image still boots, because the OTA writer encrypts as it goes; with secure boot an unsigned image will not boot (e). Neither says anything about anti-rollback or download-mode restrictions, which are separate eFuses. Print both before any flash read for the debugging guide's Practice 6. Every one of these states is an eFuse, and eFuses are one-time: a wrong key or a wrong flag burned in development mode cannot be undone, so practise the whole provisioning sequence on boards you can afford to lose before it runs on one you cannot (e).
- **Identity and temperature.** `esp_efuse_mac_get_default()` into six bytes for a stable device ID (`ESP.getEfuseMac()` packs the same bytes little-endian into a `uint64_t`, so printing it with `%012llx` reverses them (s)); `temperatureRead()` (°C, the on-die sensor on S2/S3/C-series/P4; the classic ESP32 path is the old uncalibrated reading) as a sanity check that the chip is not already hot in its case. `esp_chip_info_t::revision` is `major * 100 + minor` on IDF 5 (s).
- **Which peripheral `Serial` is.** The boot report's `Arduino USB Mode` and `CDC On Boot` lines decide it (s, `HardwareSerial.h`): CDC on boot 1 with USB mode 1 makes `Serial` the `HWCDCSerial` on the USB Serial/JTAG controller; CDC on boot 1 with USB mode 0 makes it `USBSerial`, TinyUSB on the OTG peripheral; CDC on boot 0 makes it `Serial0`, UART0 on the module's TXD0 and RXD0. On the S3 both USB paths use GPIO19 (D-) and GPIO20 (D+) (h); the after-setup GPIO table shows them as `USB_DM` and `USB_DP` once `Serial` has begun, since `HWCDC` registers them with the peripheral manager (s). Reconfiguring them removes the device from the host (e), and a sketch that does so is recovered by holding GPIO0 low through a reset. Write down which `Serial`, which pins, and where panic output goes (debugging guide, Practice 3).
- **Which ADC each analog pin is on.** Two converters, and only one of them is yours while Wi-Fi runs. On the classic ESP32, ADC1 is GPIO32 to 39 (34 to 39 are input-only, with no internal pull resistors (h)) and ADC2 is GPIO0, 2, 4, 12 to 15 and 25 to 27 (e). On the S3, ADC1 is GPIO1 to 10 and ADC2 is GPIO11 to 20 (e), so the USB pins are ADC2 channels too. ADC2 is shared with the Wi-Fi driver: on the classic ESP32 under IDF 4.4 a read "will always fail with `ESP_ERR_TIMEOUT`" once `esp_wifi_start()` has run, on the S3 it "may fail" between start and stop, and IDF 5 arbitrates between the two but still returns `ESP_ERR_TIMEOUT` when it loses (e). What the Arduino core does with that error is the trap: arduino-esp32 2.0.14 logs "ADC2 is in use by Wi-Fi" at error level, while 3.3.12 `analogRead()` discards the return code of `adc_oneshot_read()` and hands back the zero it started with, so a battery monitor on an ADC2 pin reads 0 V from the moment Wi-Fi comes up, with nothing in the log (s). Put every analog input on ADC1. Then read it calibrated: `analogReadMilliVolts()` applies the factory eFuse calibration (curve fitting on the S3, line fitting on the classic ESP32, where the reference "can range from 1000 mV to 1200 mV among different chips" (e)), and a raw `analogRead()` scaled by 3300/4095 does not. Keep the signal inside the attenuation's measurable range: at the default 11 dB (12 dB in IDF 5 naming) that is 150 to 2450 mV on the classic ESP32 and 0 to 3100 mV on the S3 (e); a 1:1 divider from a 4.2 V cell lands at 2.1 V, inside both. The power guide's Practice 2 has the calibration-against-a-meter procedure.
- **What is on the I2C bus.** First set both pins `INPUT_PULLUP` and read them, a held-low check only (the internal pull-ups make a floating bus read high, so this says nothing about whether the external pull-ups exist or the rise time is adequate): a line held low by a hung slave makes every address time out, 50 ms each by default (s, `Wire.setTimeOut`), so the scan takes about six seconds and reports nothing, which is not the same as an empty bus (i). A low SDA with a free SCL is the stuck-slave case and needs nine clocks on SCL before anything answers (i). Then `Wire.begin(sda, scl)` on the board's I2C pins, then `Wire.beginTransmission(a); Wire.endTransmission() == 0` for `a` in 0x08 to 0x77. Pull the pins from the vendor variant's `pins_arduino.h` or the vendor README (GUI guide, Practice 15). An address is a hint, not an identification; the table below is the usual suspects on display and sensor boards (h), and 0x34 alone cannot tell an AXP2101 power chip from a TCA8418 keypad controller.

  | Address | Usually | Address | Usually |
  |---|---|---|---|
  | 0x15 | CST816 touch | 0x44 | SHT4x humidity |
  | 0x18 | ES8311 codec, PCA9557 expander | 0x51 | PCF8563 / PCF85063 RTC |
  | 0x20–0x27 | XL9535 / PCF8574 expander | 0x55 | BQ27220 fuel gauge |
  | 0x34 | AXP192 / AXP2101 PMIC, TCA8418 keypad | 0x5A | DRV2605 haptic |
  | 0x38 | FT6336 / FT5x06 touch | 0x5D or 0x14 | GT911 touch |
  | 0x3C / 0x3D | SSD1306 or SH1106 type OLED | 0x68 / 0x69 | MPU6050, MPU6886, BMI270 IMU |
  | 0x40 | ES7210 ADC, INA219 | 0x6A / 0x6B | QMI8658 IMU |
  | 0x76 / 0x77 | BME280 / BMP280 | | |

  SPI devices do not answer a scan. Touch controllers such as XPT2046 and the panel itself are found only by the vendor's pin map.
- **A small display nobody documented.** With no pin map at all, [`board/screen_probe`](../screen_probe/README.md) scans I2C on every pair of free pins and then draws lettered frames for a person to choose from. Run it only with nothing else wired to those pins: it drives each of them. On one unbranded ESP32-C3 board it found the OLED in six seconds, and sizing the glass took two attempts ([note](../research_notes/esp32c3_oled_examination.md)). What that taught (i, from one board):
  - Some small OLED modules show only a window of the controller's memory (128 × 64 on SSD1306-type parts, 132 × 64 on the SH1106). That board's glass is 72 × 40 at column 28. No register reports the size or the offset, and a 0x3C answer does not name the controller: SSD1306, SSD1315, SSD1309 and SH1106 parts all appear there.
  - A frame that looks complete is not proof of the size. A 64 × 32 frame looked complete on that 72 × 40 glass. Light everything outside the chosen frame and expect a dark screen, and scan all 64 rows while you do: with the multiplex ratio set for fewer rows, the rows beyond them cannot light whatever the glass has. Do it with the picture not inverted and with no scrolling left on by the previous firmware. Mind which rows you light: with the reversed row scan (`0xC8`) and display offset 0, a frame set up with fewer rows scanned sits lower in memory once all 64 are, by 64 minus the rows it scanned (rows 0 to 39 become 24 to 63 on that board), so lighting "the rows after the frame" by its old numbers lights the glass and seems to show a taller panel. The probe's fill test (`z`) does this arithmetic.
  - Once the size is known, use a library constructor written for that glass, and confirm it with a one-pixel box on the outermost rows and columns, shown normal and inverted ([`board/c3_oled042_test`](../c3_oled042_test/README.md)). U8g2's `U8G2_SSD1306_72X40_ER` constructors (2.36.5) fitted that board unchanged. With all 64 rows scanned, as a 128 × 64 constructor does, the same glass showed memory rows 24 to 63, so the hand-added offsets there are 28 and 24, not 28 and 0. The reason is the reversed row scan (`0xC8`) that these drivers use: it counts down from the multiplex ratio, so the window moves when the ratio changes. With the normal scan (`0xC0`) it would stay at rows 0 to 39 (i, from the SSD1306 command description; not tried).
  - The probe's search for SPI panels by display-ID read has never found a panel on real hardware. A working ST7789V2 on an M5Stack StickC-Plus gave an earlier version no answer ([note](../research_notes/m5stickc_examination.md)); the read code was corrected afterwards and has not run against a panel since. It reads only the display's data line, so modules that answer on a separate MISO pin are outside it. For SPI panels the vendor's pin map remains the method.
- **The card slot.** For an SPI slot, `SPI.begin(sck, miso, mosi, cs)` then `SD.begin(cs, SPI)`, `SD.cardType()` and `SD.cardSize()`; `SD.begin(cs)` alone probes the variant's default SPI pins. For an SDMMC slot, which is how camera boards wire theirs (camera guide, Practice 7), `SD_MMC.setPins(clk, cmd, d0)` then `SD_MMC.begin("/sdcard", true)`. A probe on the wrong bus says nothing about the card. On boards where the display, touch and card each want a bus, the vendor's notes say which one loses hardware SPI (the CYD is the known case; GUI guide, Practice 15).
- **PSRAM for real.** `ESP.getPsramSize()` from the boot report, then one `heap_caps_malloc(…, MALLOC_CAP_SPIRAM)` of a few hundred kilobytes, a write and read-back, and `free()`. A board definition that claims PSRAM it does not have fails here, not three weeks later.
- **Which image is running.** `esp_ota_get_running_partition()` and `esp_ota_get_state_partition()` say which slot booted and whether it is still pending verification; the appliance case study's rollback discussion depends on knowing this. The partition list in the boot report also sets the firmware's size ceiling and says whether OTA is possible at all: arduino-esp32 3.3.12's stock tables give two app slots of 1.25 MB (`default`, 4 MB flash), 1.875 MB (`min_spiffs`), 3.19 MB (`default_8MB`) or 6.25 MB (`default_16MB`), and `huge_app` gives one 3 MB slot and no OTA (s). A build that grows past its slot fails to upload, not to run, so note the slot size next to the current image size.

## Practice 3: identify the board, not just the chip

**What.** Record the model string printed on the PCB, the vendor variant the core has for it, and the revision markers the vendor warns about, before trusting any example.

**Why (d).** The chip report cannot distinguish boards that share a module. The Cheap Yellow Display family is the cautionary case: three boards carry the same `ESP32-2432S028` marking, and the two-USB-port one inverts the panel colours while a third clone ships an ST7789 in place of the ILI9341, so the same sketch shows a black or mirrored screen on one of them ([cyd.md](https://github.com/witnessmenow/ESP32-Cheap-Yellow-Display/blob/0564a140c76de76ef34a8b7115044e7c6c852695/cyd.md), [Sunton board notes](https://github.com/rzeldent/platformio-espressif32-sunton/blob/e49cbfed45800d22e3d38c3dfd7b4a1e5a3b3e47/README.md)). Waveshare's ESP32-P4 boards need a `ChipVariant` build flag that matches the silicon revision (GUI guide, Practice 15). LilyGO's T-Display-S3 needs GPIO15 high before the panel will power at all.

**How.**
- Photograph the back of the board and write the printed model and any version mark into the inventory.
- Look for the board under `variants/` in arduino-esp32 (118 vendor variants at 3.3.12: Adafruit, DFRobot, LilyGO, M5Stack, Seeed, SparkFun, Waveshare) and note `ARDUINO_BOARD` from the boot report. If there is no variant, note which generic board you built for and why.
- Back up the factory image before the first flash (`esptool read-flash 0 ALL`, then `verify-flash`). With no schematic it is the pin map: the constants passed to `SPI.begin`, `Wire.begin`, `SD.begin` and `pinMode` can be read from a disassembly, as was done for a LilyGO T-Dongle ESP32-S2 ([note](../research_notes/lilygo_t_dongle_s2_factory_firmware.md)); the vendor's source, found later, matched. The same dump shows what a previous owner or the factory left in NVS, Wi-Fi passwords included; `esptool erase-flash` before passing a board on.
- Check whether a connector uses the UART0 pins (GPIO43/44 on the S2 and S3, GPIO1/3 on the classic ESP32). On that dongle the I2C connector does, so the ROM's boot messages and any UART0 console land on the I2C clock line.
- Run the vendor's example or factory image before your own code (GUI guide, Practice 15) and write down the commit, core version and IDE settings that worked.
- Note the module's strapping pins and its flash and PSRAM voltage. On the S3 the strapping pins are GPIO0 and GPIO46 (boot mode), GPIO45 (`VDD_SPI` voltage) and GPIO3 (JTAG source, no internal pull; ignored at reset unless `EFUSE_STRAP_JTAG_SEL` is burned, so on a stock chip it is not a strap in practice) (h, ESP32-S3-WROOM-1 datasheet v1.8). GPIO45 has a weak pull-down and is sampled at reset: low gives the flash and PSRAM rail 3.3 V, high gives 1.8 V, unless `EFUSE_VDD_SPI_FORCE` is burned, when `EFUSE_VDD_SPI_TIEH` decides and the pin is ignored (h). So a peripheral that pulls GPIO45 high at boot on an ordinary module starves the flash, and the other direction is worse: on a 1.8 V design whose eFuse is not burned, GPIO45 low at reset puts 3.3 V on 1.8 V memory. On a V-suffix module (1.8 V PSRAM; `N16R16VA` in the WROOM-1 family) the datasheet states the rail is 1.8 V without saying how it is fixed, so read `espefuse.py summary` for `VDD_SPI_FORCE` and `VDD_SPI_TIEH` before treating GPIO45 as free (i), and never put 3.3 V logic on GPIO47 or GPIO48 there, which sit in the 1.8 V domain (h). Octal PSRAM takes GPIO33 to GPIO37 on the chip; the WROOM-1 brings out only 35 to 37 of those, and marks them as taken on R8 and R16V modules (h). The camera guide's Practice 7 has the same list for a bare-chip board. The other chips' strapping pins, from their datasheets (h): classic ESP32, GPIO0 and GPIO2 (boot mode), GPIO12 (`MTDI`, the `VDD_SDIO` flash voltage, pulled high at reset it selects 1.8 V and a 3.3 V module does not boot until the pin is released), GPIO15 (`MTDO`, ROM log on U0TXD) and GPIO5; ESP32-C3, GPIO2, GPIO8 and GPIO9 (boot mode, GPIO8 also the ROM log), USB on GPIO18 and 19; ESP32-C6, GPIO8, GPIO9 and GPIO15 (boot mode, ROM log, JTAG source) plus GPIO4 and GPIO5 for SDIO timing, USB on GPIO12 and 13. A button or a sensor that holds one of these at reset changes the boot, not the firmware, which is why the symptom is a board that "sometimes" will not start.

## Practice 4: write the report down, and keep the command

**What.** The inventory is a file in the project, not a scrollback. One screen, in this order:

```
Board        : <printed model, revision mark>  variant: <ARDUINO_BOARD>  vendor example: <repo@commit, core x.y.z>
Chip         : <model> rev <r>, <n> cores @ <MHz>, features: WiFi/BLE/BT/802.15.4
Memory       : internal <total> KB (largest block <KB>), PSRAM <MB> <OPI|QSPI> (alloc test: pass/fail)
Flash        : <MB> <mode> @ <MHz>; partitions: <app slots, nvs, coredump, fs>; encryption: <on/off>; secure boot: <on/off>
Running image: <partition> state <state>; last reset: <reason>
Radios       : <from SOC caps + chip features>
Panel/touch  : <controller, bus, pins, from vendor>; backlight pin <n>
I2C <pins>   : <addresses found> -> <likely parts>
SD <pins>    : <card type, size> or none
Pins claimed : <from the after-setup GPIO table>
Free pins    : <what is left on the connectors, per vendor pinout>
```

**Why (i).** Every later decision in these guides reads off this sheet: the WiFi guide's band and TLS budget from the radios and free RAM, the GUI guide's sprite placement from the PSRAM line, the Bluetooth guide's stack choice from the feature bits, the debugging guide's coredump partition from the partition list, the appliance case study's rollback from the running-image line. Keeping the probes as a `inventory` console command means the sheet can be regenerated after a board swap, a core upgrade or a partition-table change, and diffed.

## Reference implementation (trimmed)

```cpp
#include <Arduino.h>
#include <Wire.h>
#include <SD.h>
#include <SD_MMC.h>          // its contents are guarded by SOC_SDMMC_HOST_SUPPORTED, so the probe below is too
#include <esp_mac.h>
#include <esp_chip_info.h>
#include <esp_flash_encrypt.h>
#include <esp_secure_boot.h>
#include <esp_ota_ops.h>
#include <esp_heap_caps.h>
#include "soc/soc_caps.h"

ENABLE_CHIP_DEBUG_REPORT                    // the core prints chip, memory, flash, partitions, board, GPIO table

static void inventory(int sda, int scl, int sd_sck, int sd_miso, int sd_mosi, int sd_cs, int sd_clk, int sd_cmd, int sd_d0) {
  esp_chip_info_t ci; esp_chip_info(&ci);
  uint8_t mac[6]; esp_efuse_mac_get_default(mac);                // not ESP.getEfuseMac() with %012llx: that prints the bytes reversed
  Serial.printf("chip %s rev %u.%02u cores %u feat%s%s%s%s  reset %d  mac %02x:%02x:%02x:%02x:%02x:%02x  temp %.1f C\n",
    ESP.getChipModel(), ci.revision / 100, ci.revision % 100, ci.cores,
    (ci.features & CHIP_FEATURE_WIFI_BGN) ? " wifi" : "", (ci.features & CHIP_FEATURE_BLE) ? " ble" : "",
    (ci.features & CHIP_FEATURE_BT) ? " bt" : "", (ci.features & CHIP_FEATURE_IEEE802154) ? " 802.15.4" : "",
    (int)esp_reset_reason(), mac[0], mac[1], mac[2], mac[3], mac[4], mac[5], temperatureRead());   // temperatureRead: uncalibrated on the classic ESP32
  Serial.printf("soc caps: usb_otg %d usb_jtag %d sdmmc %d lcd_rgb %d lcd_i80 %d twai %d touch %d\n",
#ifdef SOC_USB_OTG_SUPPORTED
    1,
#else
    0,
#endif
#ifdef SOC_USB_SERIAL_JTAG_SUPPORTED
    1,
#else
    0,
#endif
#ifdef SOC_SDMMC_HOST_SUPPORTED
    1,
#else
    0,
#endif
#ifdef SOC_LCD_RGB_SUPPORTED
    1,
#else
    0,
#endif
#ifdef SOC_LCD_I80_SUPPORTED
    1,
#else
    0,
#endif
#ifdef SOC_TWAI_SUPPORTED
    1,
#else
    0,
#endif
#ifdef SOC_TOUCH_SENSOR_SUPPORTED
    1
#else
    0
#endif
  );
  Serial.printf("security: flash encryption %d, secure boot %d\n", esp_flash_encryption_enabled(), esp_secure_boot_enabled());
  const esp_partition_t* run = esp_ota_get_running_partition(); esp_ota_img_states_t st;
  Serial.printf("running %s state %s\n", run ? run->label : "?", esp_ota_get_state_partition(run, &st) == ESP_OK ? String((int)st).c_str() : "n/a");
  // PSRAM: allocate, touch, free
  size_t want = 256 * 1024; uint8_t* p = (uint8_t*)heap_caps_malloc(want, MALLOC_CAP_SPIRAM);
  bool ok = p != nullptr; if (ok) { memset(p, 0xA5, want); ok = p[0] == 0xA5 && p[want - 1] == 0xA5; free(p); }
  Serial.printf("psram %u KB, %u KB alloc test %s\n", ESP.getPsramSize() / 1024, want / 1024, ok ? "ok" : "FAILED");
  // I2C scan: check the lines are free first, a held-low line times out on every address and looks like an empty bus.
  // Run this before the application's Wire.begin(), or Wire.end() first: on 3.x, pinMode() on a pin the I2C bus owns detaches it.
  if (sda >= 0) {
    pinMode(sda, INPUT_PULLUP); pinMode(scl, INPUT_PULLUP);
    delayMicroseconds(50);                                         // let the weak pull-ups raise a few hundred pF before reading
    int sdaLevel = digitalRead(sda), sclLevel = digitalRead(scl);
    if (!sdaLevel || !sclLevel) Serial.printf("i2c sda %d scl %d: line held low (sda %d scl %d), scan skipped\n", sda, scl, sdaLevel, sclLevel);
    else if (Wire.begin(sda, scl)) {
      Serial.printf("i2c sda %d scl %d:", sda, scl);
      for (uint8_t a = 0x08; a <= 0x77; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) Serial.printf(" 0x%02X", a); }
      Serial.println();
    }
  }
  // SD card on an SPI slot: set the bus pins first, SD.begin(cs) alone probes the variant's default SPI pins
  if (sd_cs >= 0) {
    SPI.begin(sd_sck, sd_miso, sd_mosi, sd_cs);
    if (SD.begin(sd_cs, SPI)) Serial.printf("sd (spi) type %d size %llu MB\n", (int)SD.cardType(), SD.cardSize() / (1024 * 1024)); else Serial.println("sd (spi) none");
  }
  // SD card on an SDMMC slot (camera boards: CLK/CMD/D0, 1-bit); on the classic ESP32 setPins only checks the fixed slot-1 pins 14/15/2
#ifdef SOC_SDMMC_HOST_SUPPORTED
  if (sd_clk >= 0) {
    SD_MMC.setPins(sd_clk, sd_cmd, sd_d0);
    if (SD_MMC.begin("/sdcard", true)) Serial.printf("sd (mmc) type %d size %llu MB\n", (int)SD_MMC.cardType(), SD_MMC.cardSize() / (1024 * 1024)); else Serial.println("sd (mmc) none");
  }
#endif
}

void setup() {
  Serial.begin(115200);
  inventory(/*sda*/ -1, /*scl*/ -1, /*spi sck,miso,mosi,cs*/ -1, -1, -1, -1, /*sdmmc clk,cmd,d0*/ -1, -1, -1);   // fill the pins in from the vendor's pin map
}
void loop() {}
```

The `#ifdef` block is deliberately verbose: `SOC_*_SUPPORTED` macros are defined or absent, not 0 or 1, so they cannot go straight into a format argument (s).

## Pre-flight checklist

- [ ] Boot report captured once (`ENABLE_CHIP_DEBUG_REPORT` or debug level 4) and pasted into the project notes; turned off again for production.
- [ ] Model string from the PCB, vendor variant name, and the vendor example's commit and core version recorded.
- [ ] Reset reason, flash-encryption and secure-boot state, running partition and OTA state printed.
- [ ] SOC capability macros that matter to the project printed once and checked against the plan (USB, SDMMC, LCD bus, 802.15.4, Classic BT).
- [ ] I2C scan on the board's pins, after both lines read high, with the found addresses mapped to likely parts; SPI-only parts listed from the vendor pin map.
- [ ] `Serial` binding (HWCDC, USBCDC or UART0) and its pins written down.
- [ ] Every analog input on ADC1 (GPIO32–39 on the classic ESP32, GPIO1–10 on the S3), read with `analogReadMilliVolts()`, inside the attenuation's range.
- [ ] App slot size from the partition list noted next to the current image size; OTA needs two slots.
- [ ] Factory flash backed up and verified before the first write; BOOT button located on boards whose only port is native USB (ESP32-S2).
- [ ] No connector or peripheral on the UART0 pins, or the console moved off UART0 (the ROM still prints its boot messages on the TX pin at every reset, whatever the application does).
- [ ] Strapping pins (GPIO0, 3, 45, 46 on the S3) and the `VDD_SPI` eFuse state noted; nothing loads GPIO45 at boot.
- [ ] A display with no documentation: its size and its window in the controller's memory confirmed by lighting the area outside the window (all 64 rows scanned, the window's rows recalculated for that scan), then by a one-pixel box on the outermost pixels.
- [ ] PSRAM allocation test passed, not just `getPsramSize()`.
- [ ] SD probe result recorded, and which bus it shares.
- [ ] After-setup GPIO table reviewed; free pins listed from the vendor pinout.
- [ ] The inventory kept as a console command and its output as a file, so it can be diffed after a swap.

## Common mistakes to avoid

- Trusting `psramFound()` or a board definition's PSRAM claim without allocating.
- Reading an I2C address as an identification. Two parts share 0x34 on display boards alone.
- Leaving the boot report on in production: it waits for a USB monitor with CDC on boot and prints the partition map.
- Treating `SOC_BT_SUPPORTED` as Classic Bluetooth. Use `SOC_BT_CLASSIC_SUPPORTED` or the chip feature bit.
- Identifying a board by its module. The CYD family shares one marking across three panels.
- Scanning I2C with a line held low and reading the empty result as "no devices".
- Taking the first test frame that looks complete as the display's size. A smaller frame looks complete on a larger glass.
- Reading a silent factory board as dead. One factory test waits for the vendor's own Wi-Fi with no timeout and prints to its display only.
- Flashing over the factory image without a backup. It was the only record of the pin map.
- Loading GPIO45 at boot on an S3. It sets the flash and PSRAM rail voltage.
- A battery or sensor on an ADC2 pin with Wi-Fi up. When the read loses to the radio (always on the classic ESP32 under IDF 4.4, intermittently elsewhere), 3.3.12 `analogRead()` returns 0 and logs nothing; 2.0.14 logs and returns 0.
- Scaling a raw `analogRead()` by 3300/4095 and calling it volts. The reference varies by chip; the calibrated call exists for this.

## Sources

- arduino-esp32 3.3.12 at `94afccf`: [`cores/esp32/chip-debug-report.cpp`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/chip-debug-report.cpp), [`main.cpp`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/main.cpp), [`Arduino.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/Arduino.h), [`Esp.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/Esp.h), [`esp32-hal.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal.h) (`temperatureRead`), [`libraries/Wire/src/Wire.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/Wire/src/Wire.h), [`libraries/SD/src/SD.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/SD/src/SD.h), [`variants/`](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/variants)
- ESP-IDF v5.5.1: [`esp_chip_info.h`](https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_hw_support/include/esp_chip_info.h), [`esp_flash_encrypt.h`](https://github.com/espressif/esp-idf/blob/v5.5.1/components/bootloader_support/include/esp_flash_encrypt.h), [`esp_secure_boot.h`](https://github.com/espressif/esp-idf/blob/v5.5.1/components/bootloader_support/include/esp_secure_boot.h), and `components/soc/<target>/include/soc/soc_caps.h` for esp32, esp32s2, esp32s3, esp32c3, esp32c6, esp32c5 and esp32p4
- Cheap Yellow Display: [witnessmenow/ESP32-Cheap-Yellow-Display](https://github.com/witnessmenow/ESP32-Cheap-Yellow-Display/tree/0564a140c76de76ef34a8b7115044e7c6c852695) (`cyd.md`, `TROUBLESHOOTING.md`, `PINS.md`), [rzeldent/platformio-espressif32-sunton](https://github.com/rzeldent/platformio-espressif32-sunton/tree/e49cbfed45800d22e3d38c3dfd7b4a1e5a3b3e47)
- arduino-esp32 3.3.12: [`cores/esp32/HardwareSerial.h`](https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/HardwareSerial.h) (`Serial` bound by `ARDUINO_USB_CDC_ON_BOOT` and `ARDUINO_USB_MODE`), [`libraries/Wire/src/Wire.cpp`](https://github.com/espressif/arduino-esp32/blob/3.3.12/libraries/Wire/src/Wire.cpp) (50 ms default timeout).
- ADC: ESP-IDF v4.4.6 ADC pages for the [ESP32](https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32/api-reference/peripherals/adc.html) (channel lists, `ESP_ERR_TIMEOUT` once `esp_wifi_start()`, attenuation ranges) and the [ESP32-S3](https://docs.espressif.com/projects/esp-idf/en/v4.4.6/esp32s3/api-reference/peripherals/adc.html) ("may fail" with Wi-Fi, ranges); ESP-IDF v5.5.1 [ADC oneshot](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32/api-reference/peripherals/adc_oneshot.html) ("ADC2 is also used by Wi-Fi", `ESP_ERR_TIMEOUT`) and [ADC calibration](https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32/api-reference/peripherals/adc_calibration.html) (1000 to 1200 mV reference); arduino-esp32 [3.3.12 `esp32-hal-adc.c`](https://github.com/espressif/arduino-esp32/blob/3.3.12/cores/esp32/esp32-hal-adc.c) (`analogRead` ignores the read's return code; `analogReadMilliVolts` uses `adc_cali`) and [2.0.14 `esp32-hal-adc.c`](https://github.com/espressif/arduino-esp32/blob/2.0.14/cores/esp32/esp32-hal-adc.c) ("ADC2 is in use by Wi-Fi" log line); arduino-esp32 3.3.12 `tools/partitions/*.csv` (slot sizes).
- Datasheets (HTML editions at documentation.espressif.com, read 2026-11-06): ESP32 (strapping pins GPIO0, 2, 5, 12, 15), ESP32-C3 (GPIO2, 8, 9; USB on 18/19), ESP32-C6 (GPIO4, 5, 8, 9, 15; USB on 12/13); ESP32-WROVER-E datasheet v2.4 pin table (ADC channels, input-only GPIO34–39).
- ESP32-S3-WROOM-1 / WROOM-1U datasheet v1.8 (pin definitions, strapping pins, `VDD_SPI` voltage control, octal-PSRAM and 1.8 V module notes): https://www.espressif.com/sites/default/files/documentation/esp32-s3-wroom-1_wroom-1u_datasheet_en.pdf; ESP-IDF USB Serial/JTAG Controller Console page (GPIO19/20, fixed function, lost in sleep): https://docs.espressif.com/projects/esp-idf/en/v5.5.1/esp32s3/api-guides/usb-serial-jtag-console.html
- U8g2 2.36.5: [`csrc/u8x8_d_ssd1306_72x40.c`](https://github.com/olikraus/u8g2/blob/2.36.5/csrc/u8x8_d_ssd1306_72x40.c) (multiplex `0x27`, display offset 0, column offset 28, `0xAD 0x30`, scan `0xC8`).
- Related practices in this repository: GUI guide Practice 15 (vendor bring-up by manufacturer), Bluetooth guide Practice 1 (radio matrix by chip), debugging guide Practice 1 (reset-reason ring), WiFi errata diagnostics section (what the radio can report).
