# WT9932P4-TINY factory firmware: what it does, and where it departs from the guides (2026-11-27)

The firmware that one Wireless-Tag WT9932P4-TINY arrived with was read back from flash, examined, and compared with [ESP32-P4 bring-up practices](../reports/ESP32-P4%20bring-up%20practices.md) and, where they apply, the other guides here. The image itself is the vendor's and is not in this repository; nothing below reproduces its code.

## Method and limits

- **Dump.** `esptool read-flash 0 ALL` over the USB Serial/JTAG port, 16 MB, checked with `verify-flash`. Secure boot and flash encryption are disabled on the board, so the image is plain.
- **Static reading (f).** Image and application headers with `esptool image-info`; printable strings; the RISC-V code segment disassembled with the toolchain's `objdump` and its string references annotated; constants read where a function fills a configuration structure.
- **Boot log (m).** The image was written back to the board and its output captured on the USB Serial/JTAG port from reset, with nothing connected to the headers or FPC connectors. The board was then returned to the self-test firmware.
- **Not done.** No command was ever sent to the firmware's test protocol, so the protocol section is read from format strings and control flow, not observed. No display, camera or SD card was attached, so those paths were read but not seen running. There are no symbols; a structure field identified by its value and position is marked (i).

## Identity

| Item | Value | Evidence |
|---|---|---|
| Project name | `wt_factory_esp32p4` | (f), (m) |
| Version | `1e2419f-dirty` | (f), (m) |
| Compiled | 16 Sep 2026 | (f) |
| ESP-IDF | v6.0.1 | (f), (m) |
| Chip revisions accepted | v3.1 to v3.99 | (f), (m) |
| CPU frequency | 400 MHz | (m) |
| PSRAM | 32 MB found, 200 MHz, 16-line mode, added to the heap | (m) |
| Size | 1.15 MB used of a 6 MB `factory` partition | (f) |
| Partition table | `nvs` 24 K, `phy_init` 4 K, `factory` 6 M; the remaining 10 MB is unallocated | (f) |
| NVS and `phy_init` contents | blank | (f) |
| Components | Wireless-Tag board package (`wt_bsp`), LVGL 9 through `esp_lvgl_port`, `esp_video`, `esp_tinyusb`, `button` 4.2.0, an SC2336 camera driver, panel drivers EK79007, ILI9881C and ST7123 | (f), (m) |

## What it does at boot

In the order the boot log shows (m):

1. Announces a "GPIO bring-up stage" for 39 pins and installs TinyUSB on the high-speed port. This is the "Wireless-Tag Factory DUT" CDC device seen on J4.
2. Starts the board package: button, on-chip LDO channel 4 "for SD card", shared I2C bus.
3. Probes I2C for a display at `0x28`, a touch controller at `0x55` and a camera at `0x30`. With none found it logs `I2C device detection failed: no devices found` and `BSP init failed: ESP_ERR_NOT_FOUND`, and carries on.
4. Tries to mount an SD card in 4-bit SDMMC mode, times out after one second, and releases the LDO.
5. Reports `Hardware status: DSI=0, CSI_init=0, SDMMC=0` and sets the LED.
6. With a display it would start LVGL with a camera preview and "LED Control" and "SD Card Mount" items (f); without one it logs "no display mode" and idles, leaving the fixture service running.

The LED is the factory verdict (f); the colour values are the ones passed to the LED routine:

| LED | Meaning | RGB |
|---|---|---|
| Off | Display, camera and SD card all found | 0, 0, 0 |
| Red | No peripherals detected | 255, 0, 0 |
| Orange | Camera and SD card missing | 255, 165, 0 |
| Pink | Screen missing | 255, 105, 180 |
| Blue | Camera failed to initialise | 0, 0, 255 |
| Yellow | SD card missing | 255, 255, 0 |

**A bare board, as sold, therefore shows red.** Red here means "nothing is plugged into the connectors", not a fault (m: `No peripherals detected - LED RED`).

## The fixture protocol on the high-speed port (f)

A line protocol for a production jig that drives and reads header pins. Read from the code, never exercised.

- Request: `WTFT/1 <sequence> <command> [arguments]`. Replies are `WTFT/1 <sequence> OK …` or `ERR …`.
- `HELLO <board> <token>` opens a session and is answered `OK HELLO <board> <pin count> <mode>`; a wrong board name gives `ERR BOARD_MISMATCH`. `DONE` closes it. Mode is `GPIO+CDC` or `CDC_ONLY`.
- `DRIVE <gpio> <level>`, `INPUT <gpio> <n>`, `READ <gpio>`, `RELEASE <gpio>`, and `ECHO <text>`.
- Errors: `BAD_REQUEST`, `NO_SESSION`, `GPIO_LOCKED`, `GPIO_DISABLED`, `GPIO_RELEASE`, `UNSUPPORTED_GPIO`, `UNKNOWN_COMMAND`.
- Pins are released when the USB host disconnects or after an idle timeout. With no session, a status line is printed every second with the pin window `OPEN`, `CLOSED` or `DISABLED`.
- Not recovered: the meaning of the second `INPUT` argument, how the `HELLO` token is checked, the length of the idle timeout, and what `retest=` counts.

## Pins the firmware uses (f)

| Use | Pins | How it was read |
|---|---|---|
| Fixture pin list (39) | GPIO2 to 6, 9 to 23, 28 to 34, 36 to 38, 45 to 50, 52 to 54 | A table of 39 integers beside the board name; the boot log gives the count (m) |
| Header pins the fixture leaves out (8) | GPIO26, 27 and GPIO39 to 44 | The 47 header GPIOs minus the list |
| BOOT button | GPIO35 | Constant stored before the button is created |
| RGB LED | GPIO51 | Constant stored before the LED is created |
| I2C | SDA GPIO7, SCL GPIO8 | Bus configuration |
| SD card | CLK 43, CMD 44, D0 to D3 on 39 to 42, 4-bit, mount point `/sdcard`, supply from LDO channel 4 | Slot configuration; boot log for the channel (m) |
| Display | Values 480 and 640 (resolution), 2 (data lanes), 1000 (probably Mbit/s per lane), PHY supply from LDO channel 3 at 2500 mV | Constants in the display configuration; the channel and voltage are also the defaults the board package fills in when they are zero. Field meanings are (i) |
| Display control lines | GPIO26 and GPIO27 | First two fields of the display configuration; probably backlight and reset, order not determined (i) |
| Console | UART0 on GPIO37 (TX) and GPIO38 (RX), with output copied to USB Serial/JTAG | `cpu_start: GPIO 38 and 37 are used as console UART I/O pins` (m) |

This answers two points left open in the [manual validation](wt9932p4_tiny_manual_validation.md): which eight header pins the fixture skips, and what feeds `VDD_MIPI_DPHY`. The firmware asks on-chip channel 3 for 2.5 V, as Espressif's example does, which suggests the board has no external PHY regulator (i); the schematic is still unread.

## Comparison with the P4 bring-up guide

| Practice | What the factory firmware does | Verdict |
|---|---|---|
| 1. Chip revision | Built for v3.1 to v3.99 and runs at 400 MHz on a v3.2 chip | Follows. The *manual* does not: it links IDF v5.4.2, which cannot build for this chip, and says 360 MHz |
| 2. USB ports | Takes the high-speed port for its own CDC device and offers no way back to the ROM from that port | Consistent with the guide's warning, and the reason a new owner cannot flash through J4 without the buttons |
| 2. USB identity | Uses the TinyUSB defaults: Espressif's vendor id `0x303A`, product id `0x4001`, and the fixed serial number "123456" | **Contrary to good practice (i).** Every unit has the same serial, so a host cannot tell two boards apart and gives them colliding port names |
| 3. Console | Primary console on UART0, GPIO37 and GPIO38; USB Serial/JTAG is the output-only secondary | **Contrary.** The board has no USB-UART bridge, so nothing can be typed at the firmware over a cable, and the two console pins are also header pins |
| 3. Console pins | GPIO37 and GPIO38 are in the fixture's pin list while UART0 owns them | **Contrary.** The guide says to leave them free; here one firmware gives them two jobs. What a `DRIVE` on GPIO37 does to the console was not tested |
| 4. Straps | GPIO34, 36, 37 and 38 are in the fixture's pin list, so the jig is wired to all four floating straps | **Contrary to "use them last, and keep GPIO36 from being held low".** Safe only if the jig is high-impedance through every reset; that could not be checked |
| 5. LDO, SD card | Powers the card from channel 4 | **Contrary to the guide's recommendation.** Channel 4 is limited to 50 mA (datasheet), below what many cards draw while writing. Not measured |
| 5. LDO, pin domain | Releases channel 4 after a failed mount, on every boot of a bare board, yet GPIO45 to 48, which that channel supplies, stay in the fixture's pin list | **Contrary.** In ESP-IDF the last release switches the channel off (`esp_ldo_release_channel`, v5.5.5 source). Whether the four pins still work for the jig afterwards was not measured (i) |
| 5. LDO, display PHY | Configured for channel 3 at 2500 mV (read from the code; no display was attached to see it run) | Follows; same values as Espressif's example |
| 6. Manual pin tables | Button on GPIO35, SD on the Espressif pin order, JTAG pins left alone | The firmware agrees with Espressif and with [the corrected pinout](../reports/WT9932P4-TINY%20pinout.md); it contradicts its own manual on the BOOT pin |
| Other: FS USB pins | Uses GPIO26 and GPIO27, the full-speed OTG pair, as display control lines | Not contrary, but it means the vendor's display support and full-speed USB cannot be used together |
| Other: bootloader offset | `0x2000` | Follows |

## Departures from the other guides

- **No core dump.** There is no `coredump` partition and no core-dump code in the image, although 10 MB of flash is unallocated. The [debugging guide](../../debugging/reports/ESP32%20crash%20capture%20and%20debugging%20practices.md) (Practice 5) keeps core dumps to flash enabled. The task watchdog, interrupt watchdog, brownout detector and panic handler are present (f).
- **Built from an uncommitted tree.** The version string ends in `-dirty`, so the shipped binary cannot be rebuilt from a commit. The debugging guide (Practice 4) depends on keeping the exact ELF and knowing what was built.
- **No update path.** One `factory` application, no OTA slots, no rollback. Reasonable for a test image; a product built on it would need a new partition table.
- **Nothing is stored.** NVS is blank and the firmware contains no NVS calls, so test results live only on the jig.
- **Unconditional SD mount.** The card socket is not fitted, yet every boot waits a second for a card and logs seven error lines. An error that is always present trains readers to ignore errors (i).
- **A fault-coloured LED for a normal state.** Red on a bare, healthy board (above).

## What it gets right

- Chip revision, bootloader offset and 400 MHz clock match the silicon.
- PSRAM is enabled, tested at boot and added to the heap.
- The fixture releases pins on disconnect and on idle timeout, refuses a mismatched board name, and has a locked state for the pins (`ERR GPIO_LOCKED`).
- It keeps the six SD lines it needs, and the two display control lines, out of the jig's reach.
- Pin choices follow Espressif's fixed functions throughout.

## What this means for someone using the board

- Back the factory image up before the first flash; it is the only copy of the vendor's display and camera bring-up for this board.
- A red LED out of the box is expected.
- Use J3 for everything during development; J4 belongs to the application.
- Enable LDO channel 4 yourself before touching GPIO39 to GPIO48, and channel 3 at 2.5 V before starting MIPI DSI or CSI.
- Set the console to USB Serial/JTAG in your own firmware; the factory configuration is not a template.

## Sources

- The flash image of one WT9932P4-TINY, read 2026-11-27; kept outside the repository.
- Its boot log on the USB Serial/JTAG port, captured 2026-11-27.
- ESP-IDF v5.5.5, `components/esp_hw_support/ldo/esp_ldo_regulator.c` for the release behaviour, and the sources listed in the bring-up guide.
- esptool 5.4.0; `riscv32-esp-elf-objdump` from the PlatformIO toolchain package.
