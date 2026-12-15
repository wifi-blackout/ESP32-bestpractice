# An "ESP32 Devkit_C" board with blank flash: examination and self-test (2026-11-29)

One development board from an ESP32 drone kit, silk on the underside "ESP32 Devkit_C", attached to a Mac by USB, nothing on its headers. Tags: (m) measured, (o) owner's observation, (i) inference.

## The board

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-D0WDQ6 revision v1.1, dual core, 240 MHz, 40 MHz crystal | (m) |
| Flash | 4 MB, manufacturer `0x46`, device `0x4016`; flash voltage 3.3 V chosen by the GPIO12 strap, not fixed by eFuse | (m) |
| PSRAM | None found | (m) |
| USB | CH340 bridge (vendor `0x1A86`, product `0x7523`) to UART0 | (m) |
| eFuses | No flash encryption, no secure boot, JTAG enabled, coding scheme none, `ADC_VREF` 1107 mV, ROM BASIC console disabled | (m) |
| Flash contents as delivered | **Blank**: all 4 MB read back as `0xFF`, and the read verified | (m) |
| Pins | 20 header GPIOs tested at the chip: 18 free, GPIO0 held high (BOOT pull-up), GPIO2 held low by its LED (the owner saw it blink when the test toggled the pin); no bridges; 19 drive both ways (GPIO0 not driven). The header solder joints were not probed | (m) |
| Radios | Wi-Fi: 16 to 18 networks per scan, strongest −39 to −44 dBm. Bluetooth LE: 26 to 28 devices per 4 s scan, strongest −40 to −46 dBm, over six runs | (m) |

## Findings

### 1. A new board can arrive with nothing on it

With the port opened, the board printed the ROM banner, `flash read err, 1000`, and reset through the RTC watchdog, in a loop (m). That message with a working flash chip is what erased flash looks like: the ROM finds no bootloader header. It is not a dead board and not a failed flash chip; `esptool flash-id` answered normally and the first upload worked. A kit that expects its own firmware to be flashed by the buyer ships like this.

### 2. Old silicon: revision v1.1

ESP32 revision 1 predates the fixes in revision 3 (the earlier ESP-32U board in this repository is v3.1). Current arduino-esp32 3.3.12 built and ran on it unchanged (m). Two things follow for a v1 chip: PSRAM workarounds apply if PSRAM is ever added, and security features that depend on revision 3 (secure boot V2, disabling UART download) are not available (i, from Espressif's revision notes, from memory).

### 3. This CH340 fails at 460800 baud for reads

Every one of the sixteen 256 KB chunk reads failed twice at 460800 baud and succeeded at 230400 (m). Uploads were therefore run at 230400 (`PLATFORMIO_UPLOAD_SPEED=230400`), and all three succeeded. The inventory guide's advice stands: read in chunks with a falling baud rate, and verify.

### 4. GPIO2 reads "held low" on a board with an LED there

Against the internal pull-up GPIO2 stayed low; every other pin followed its pulls (m). An LED with its series resistor to ground sits below the input-high threshold when fed only by a 45 kΩ pull-up, so this is the expected reading for a board with an LED on GPIO2 and not a short (i). The owner then saw the LED blink at the rate the test toggles GPIO2, which confirms the LED (o). The first version of the self-test called it a failure, and its bridge test then reported every pin as bridged to GPIO2, because a pin that is already low looks like it follows whichever pin is driven. Both are fixed: the LED pin held low is reported, not failed, and pins low before the walk are left out as followers.

### 5. Straps to keep in mind for a flight controller (i)

Standard for the chip, not measured here: GPIO12 selects the flash voltage at reset and must not be pulled high by anything wired to it on this board, since no eFuse fixes the voltage (m for the eFuse state); GPIO0 and GPIO2 select the boot mode; GPIO15 controls ROM messages; GPIO5 is a timing strap. Motor drivers, receivers or sensors wired to these pins can stop the board booting or flashing.

## Self-test

[`board/esp32_devkit_test`](../esp32_devkit_test/README.md): 5 passed, 0 failed with the corrected test (m). The same build ran three times in a row with `r`, Bluetooth included each time, which confirms on hardware the teardown fix made after the review of 2026-11-28. The owner saw BOOT start a rerun (o).

## Not done

- No factory firmware to read; the kit's own firmware was not looked at.
- The header joints, the 5 V and 3.3 V rails, current draw, antenna range.
