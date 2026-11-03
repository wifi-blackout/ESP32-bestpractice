# Inventory the board before you choose a pattern

Every guide in this repository routes by what the board has: which chip, how much internal RAM and PSRAM, which radios, which panel and touch controller, what sits on the I2C bus, which pins are already spoken for. This note is the step before those routers: a starting report for an unfamiliar board, built from what the chip and the core can tell you at boot, plus a few runtime probes for what they cannot. It is written for arduino-esp32 3.3.12 (ESP-IDF 5.5), the pin the other guides use, and it reproduces no vendor code.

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

That last table is the fastest honest answer to "which pins does this firmware already use". Two caveats: with `ARDUINO_USB_CDC_ON_BOOT` the report waits up to two seconds for a serial monitor before printing (s), and on the prebuilt S3 libraries `psramFound()` is not a hardware check, so read the SPIRAM total rather than trusting the section's presence (see the GUI guide's PSRAM gotcha).

**How.** Build once with `-DCORE_DEBUG_LEVEL=4` or the macro, open the monitor, and paste the two blocks into the project's notes as the first entry of the inventory. Then turn it off for production builds; it costs boot time and prints the partition map to anyone on the port.

## Practice 2: add the probes the report leaves out

**What.** Four things the boot report does not say, each one `Serial.printf` line, kept behind a console command or a boot-time flag so they can be re-run after a hardware change.

**Why and how (s unless marked).**

- **Why the chip last reset.** `esp_reset_reason()` separates power-on from brownout, watchdogs, panic and software restart. The debugging guide's Practice 1 turns this into a ring with a snapshot; the inventory needs only the current value.
- **What the chip can do at all.** The `SOC_*_SUPPORTED` macros in ESP-IDF's `soc_caps.h` are compile-time truth per target. The ones that change routing decisions, from the v5.5.1 headers:

  | Target | WiFi | BLE | BT Classic | 802.15.4 | USB OTG | USB Serial/JTAG | SDMMC host | LCD I80 | LCD RGB | MIPI-DSI | Camera (LCDCAM) | TWAI | Touch pads | DAC | Ethernet MAC | Temp sensor |
  |---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
  | ESP32 | yes | yes | yes | | | | yes | yes | | | | yes | yes | yes | yes | |
  | ESP32-S2 | yes | | | | yes | | | yes | | | | yes | yes | yes | | yes |
  | ESP32-S3 | yes | yes | yes* | | yes | yes | yes | yes | yes | | yes | yes | yes | | | yes |
  | ESP32-C3 | yes | yes | yes* | | | yes | | | | | | yes | | | | yes |
  | ESP32-C6 | yes | yes | yes* | yes | | yes | | | | | | yes | | | | yes |
  | ESP32-C5 | yes | yes | yes* | yes | | yes | | | | | | yes | | | | yes |
  | ESP32-P4 | | | | | yes | yes | yes | yes | yes | yes | yes | yes | yes | | yes | yes |

  \* `SOC_BT_SUPPORTED` is set on the S3, C3, C6 and C5 headers, but it means the Bluetooth controller exists; those chips have no Classic BT radio, and `esp_chip_info()`'s `CHIP_FEATURE_BT` bit is the runtime check for Classic. The Bluetooth guide's Practice 1 has the per-chip radio matrix. Print the macros you care about with `#ifdef` lines once; they do not change at runtime.
- **Whether flash encryption and secure boot are on.** `esp_flash_encryption_enabled()` and `esp_secure_boot_enabled()` (ESP-IDF `esp_flash_encrypt.h`, `esp_secure_boot.h`) tell you whether the board you were handed is already locked, which changes what `esptool` can read back and whether a plain OTA image will boot. Print both before any flash read for the debugging guide's Practice 6.
- **Identity and temperature.** `ESP.getEfuseMac()` for a stable device ID; `temperatureRead()` (°C, the on-die sensor on S2/S3/C-series/P4) as a sanity check that the chip is not already hot in its case.
- **What is on the I2C bus.** `Wire.begin(sda, scl)` on the board's I2C pins, then `Wire.beginTransmission(a); Wire.endTransmission() == 0` for `a` in 0x08 to 0x77. Pull the pins from the vendor variant's `pins_arduino.h` or the vendor README (GUI guide, Practice 15). An address is a hint, not an identification; the table below is the usual suspects on display and sensor boards (h), and 0x34 alone cannot tell an AXP2101 power chip from a TCA8418 keypad controller.

  | Address | Usually | Address | Usually |
  |---|---|---|---|
  | 0x15 | CST816 touch | 0x44 | SHT4x humidity |
  | 0x18 | ES8311 codec, PCA9557 expander | 0x51 | PCF8563 / PCF85063 RTC |
  | 0x20–0x27 | XL9535 / PCF8574 expander | 0x55 | BQ27220 fuel gauge |
  | 0x34 | AXP192 / AXP2101 PMIC, TCA8418 keypad | 0x5A | DRV2605 haptic |
  | 0x38 | FT6336 / FT5x06 touch | 0x5D or 0x14 | GT911 touch |
  | 0x3C / 0x3D | SSD1306 OLED | 0x68 / 0x69 | MPU6050, BMI270 IMU |
  | 0x40 | ES7210 ADC, INA219 | 0x6A / 0x6B | QMI8658 IMU |
  | 0x76 / 0x77 | BME280 / BMP280 | | |

  SPI devices do not answer a scan. Touch controllers such as XPT2046 and the panel itself are found only by the vendor's pin map.
- **The card slot.** `SD.begin(cs, spi)` then `SD.cardType()` and `SD.cardSize()` on the board's SD pins. On boards where the display, touch and card each want a bus, the vendor's notes say which one loses hardware SPI (the CYD is the known case; GUI guide, Practice 15).
- **PSRAM for real.** `ESP.getPsramSize()` from the boot report, then one `heap_caps_malloc(…, MALLOC_CAP_SPIRAM)` of a few hundred kilobytes, a write and read-back, and `free()`. A board definition that claims PSRAM it does not have fails here, not three weeks later.
- **Which image is running.** `esp_ota_get_running_partition()` and `esp_ota_get_state_partition()` say which slot booted and whether it is still pending verification; the appliance case study's rollback discussion depends on knowing this.

## Practice 3: identify the board, not just the chip

**What.** Record the model string printed on the PCB, the vendor variant the core has for it, and the revision markers the vendor warns about, before trusting any example.

**Why (d).** The chip report cannot distinguish boards that share a module. The Cheap Yellow Display family is the cautionary case: three boards carry the same `ESP32-2432S028` marking, and the two-USB-port one inverts the panel colours while a third clone ships an ST7789 in place of the ILI9341, so the same sketch shows a black or mirrored screen on one of them ([cyd.md](https://github.com/witnessmenow/ESP32-Cheap-Yellow-Display/blob/0564a140c76de76ef34a8b7115044e7c6c852695/cyd.md), [Sunton board notes](https://github.com/rzeldent/platformio-espressif32-sunton/blob/e49cbfed45800d22e3d38c3dfd7b4a1e5a3b3e47/README.md)). Waveshare's ESP32-P4 boards need a `ChipVariant` build flag that matches the silicon revision (GUI guide, Practice 15). LilyGO's T-Display-S3 needs GPIO15 high before the panel will power at all.

**How.**
- Photograph the back of the board and write the printed model and any version mark into the inventory.
- Look for the board under `variants/` in arduino-esp32 (118 vendor variants at 3.3.12: Adafruit, DFRobot, LilyGO, M5Stack, Seeed, SparkFun, Waveshare) and note `ARDUINO_BOARD` from the boot report. If there is no variant, note which generic board you built for and why.
- Run the vendor's example or factory image before your own code (GUI guide, Practice 15) and write down the commit, core version and IDE settings that worked.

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
#include <esp_chip_info.h>
#include <esp_flash_encrypt.h>
#include <esp_secure_boot.h>
#include <esp_ota_ops.h>
#include <esp_heap_caps.h>
#include "soc/soc_caps.h"

ENABLE_CHIP_DEBUG_REPORT                    // the core prints chip, memory, flash, partitions, board, GPIO table

static void inventory(int sda, int scl, int sd_cs) {
  esp_chip_info_t ci; esp_chip_info(&ci);
  Serial.printf("chip %s rev %u cores %u feat%s%s%s%s  reset %d  mac %012llx  temp %.1f C\n",
    ESP.getChipModel(), ci.revision, ci.cores,
    (ci.features & CHIP_FEATURE_WIFI_BGN) ? " wifi" : "", (ci.features & CHIP_FEATURE_BLE) ? " ble" : "",
    (ci.features & CHIP_FEATURE_BT) ? " bt" : "", (ci.features & CHIP_FEATURE_IEEE802154) ? " 802.15.4" : "",
    (int)esp_reset_reason(), ESP.getEfuseMac(), temperatureRead());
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
  // I2C scan
  if (sda >= 0 && Wire.begin(sda, scl)) {
    Serial.printf("i2c sda %d scl %d:", sda, scl);
    for (uint8_t a = 0x08; a <= 0x77; a++) { Wire.beginTransmission(a); if (Wire.endTransmission() == 0) Serial.printf(" 0x%02X", a); }
    Serial.println();
  }
  // SD card
  if (sd_cs >= 0) {
    if (SD.begin(sd_cs)) Serial.printf("sd type %d size %llu MB\n", (int)SD.cardType(), SD.cardSize() / (1024 * 1024)); else Serial.println("sd none");
  }
}

void setup() {
  Serial.begin(115200);
  inventory(/*sda*/ -1, /*scl*/ -1, /*sd_cs*/ -1);   // fill the pins in from the vendor's pin map
}
void loop() {}
```

The `#ifdef` block is deliberately verbose: `SOC_*_SUPPORTED` macros are defined or absent, not 0 or 1, so they cannot go straight into a format argument (s).

## Pre-flight checklist

- [ ] Boot report captured once (`ENABLE_CHIP_DEBUG_REPORT` or debug level 4) and pasted into the project notes; turned off again for production.
- [ ] Model string from the PCB, vendor variant name, and the vendor example's commit and core version recorded.
- [ ] Reset reason, flash-encryption and secure-boot state, running partition and OTA state printed.
- [ ] SOC capability macros that matter to the project printed once and checked against the plan (USB, SDMMC, LCD bus, 802.15.4, Classic BT).
- [ ] I2C scan on the board's pins with the found addresses mapped to likely parts; SPI-only parts listed from the vendor pin map.
- [ ] PSRAM allocation test passed, not just `getPsramSize()`.
- [ ] SD probe result recorded, and which bus it shares.
- [ ] After-setup GPIO table reviewed; free pins listed from the vendor pinout.
- [ ] The inventory kept as a console command and its output as a file, so it can be diffed after a swap.

## Common mistakes to avoid

- Trusting `psramFound()` or a board definition's PSRAM claim without allocating.
- Reading an I2C address as an identification. Two parts share 0x34 on display boards alone.
- Leaving the boot report on in production: it waits for a USB monitor with CDC on boot and prints the partition map.
- Treating `SOC_BT_SUPPORTED` as Classic Bluetooth. Use the chip feature bit.
- Identifying a board by its module. The CYD family shares one marking across three panels.

## Sources

- arduino-esp32 3.3.12 at `94afccf`: [`cores/esp32/chip-debug-report.cpp`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/chip-debug-report.cpp), [`main.cpp`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/main.cpp), [`Arduino.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/Arduino.h), [`Esp.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/Esp.h), [`esp32-hal.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/cores/esp32/esp32-hal.h) (`temperatureRead`), [`libraries/Wire/src/Wire.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/Wire/src/Wire.h), [`libraries/SD/src/SD.h`](https://github.com/espressif/arduino-esp32/blob/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/libraries/SD/src/SD.h), [`variants/`](https://github.com/espressif/arduino-esp32/tree/94afccf35fb1e401facddbcf9e13bcf7c76a31d8/variants)
- ESP-IDF v5.5.1: [`esp_chip_info.h`](https://github.com/espressif/esp-idf/blob/v5.5.1/components/esp_hw_support/include/esp_chip_info.h), [`esp_flash_encrypt.h`](https://github.com/espressif/esp-idf/blob/v5.5.1/components/bootloader_support/include/esp_flash_encrypt.h), [`esp_secure_boot.h`](https://github.com/espressif/esp-idf/blob/v5.5.1/components/bootloader_support/include/esp_secure_boot.h), and `components/soc/<target>/include/soc/soc_caps.h` for esp32, esp32s2, esp32s3, esp32c3, esp32c6, esp32c5 and esp32p4
- Cheap Yellow Display: [witnessmenow/ESP32-Cheap-Yellow-Display](https://github.com/witnessmenow/ESP32-Cheap-Yellow-Display/tree/0564a140c76de76ef34a8b7115044e7c6c852695) (`cyd.md`, `TROUBLESHOOTING.md`, `PINS.md`), [rzeldent/platformio-espressif32-sunton](https://github.com/rzeldent/platformio-espressif32-sunton/tree/e49cbfed45800d22e3d38c3dfd7b4a1e5a3b3e47)
- Related practices in this repository: GUI guide Practice 15 (vendor bring-up by manufacturer), Bluetooth guide Practice 1 (radio matrix by chip), debugging guide Practice 1 (reset-reason ring), WiFi errata diagnostics section (what the radio can report).
