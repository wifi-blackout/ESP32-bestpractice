# A classic ESP32 dev board shipped with ESP-AT: examination (2026-11-28)

One development board with a CP2102 bridge, attached to a Mac by USB. The owner reads `ESP-32U` on the module's shield (the external-antenna form of the WROOM-32 class module: a connector and no PCB antenna), and an antenna was attached throughout; the board has BOOT and EN buttons and one red LED that is always on. Tags: (m) measured, (f) read from the flash image, (i) inference. The image is not in this repository.

## The board

| Item | Value | Evidence |
|---|---|---|
| Chip | ESP32-D0WD-V3 revision v3.1, dual core, 40 MHz crystal | (m) |
| Flash | 4 MB, manufacturer `0xC4`, device `0x6016`, 3.3 V | (m) |
| USB | Silicon Labs CP2102, vendor `0x10C4`, product `0xEA60` | (m) |
| eFuses | No flash encryption, no secure boot, coding scheme none, `ADC_VREF` 1128 mV, ROM BASIC console disabled | (m) |
| LED | One red LED, on whenever the board is powered and unaffected by GPIO2 toggling: a power LED. There is no user LED, which agrees with GPIO2 following its internal pulls | (m), owner's observation |
| Pins | 20 header GPIOs tested: 19 free, GPIO0 held high (BOOT pull-up); no bridges; all drive both ways (measured at the chip; the header solder joints were not probed) | (m) |
| Radios | With the external antenna attached: Wi-Fi scans 20 to 21 networks, strongest −44 to −49 dBm; Bluetooth LE 34 devices | (m) |

## The firmware it arrived with

Espressif's ESP-AT, read back and verified (f): project `esp-at`, application version string `v2.3.0.0_esp32c3-142-g5641e0a-d`, compiled 20 May 2022 against ESP-IDF `qa-test-v4.3.3-20220423`; the boot log prints `module_name:WROOM-32` and `2.4.0` (m). Partition table: `phy_init`, `otadata`, `nvs`, a 896 K `at_customize` area, and two 1.5 MB app slots of which only the first is used.

The `at_customize` area has its own table: Bluetooth LE service data, three certificate and key sets (server, client, MQTT), a `factory_param` block and an empty FAT area. `factory_param` decodes to: AT port UART1 at 115200 baud, TX GPIO17, RX GPIO16, CTS GPIO15, RTS GPIO14, 13 Wi-Fi channels from 1, country `CN`, transmit power 78 (in 0.25 dBm steps, 19.5 dBm) (f).

## Findings

### 1. AT commands do not work over the USB port

The USB bridge is UART0, which carries only the boot log. `AT` and `AT+GMR` sent there got no reply (m). The AT port is UART1 on GPIO17 and GPIO16 (f). A board sold as "AT firmware" that seems not to answer is probably being addressed on the wrong pins.

### 2. The image carries private keys

The server, client and MQTT key slots each hold an RSA private key in PEM form (f). They are the sample keys the AT firmware is built with, the same on every board running the stock image (i), so TLS that relies on them authenticates nothing. A product that keeps AT firmware has to replace them; a flash dump of any such board yields them.

### 3. The firmware's settings do not match where the board is used

Country `CN` and channels 1 to 13 are compiled into `factory_param` (f). Under AT firmware the radio follows that, not the place of use, until `AT+CWCOUNTRY` is set. Your own firmware starts from the SDK defaults instead; NVS here held no stored network (f).

### 4. Version strings disagree

The application descriptor says `v2.3.0.0_esp32c3-…`, the boot log says `2.4.0`, and the IDF tag is a `qa-test` build (f, m). Identify an AT image by what `AT+GMR` prints on the AT port, not by the descriptor.

### 5. Host-side observations

- `esptool` needed 6 to 9 sync attempts to connect on most runs, which points to marginal automatic-reset timing on this board (m, i). It always connected in the end.
- After a session left the stub loader at 230400 baud (`--after no-reset`), the next command with `--before no-reset` at the default rate failed with "No serial data received". Reconnecting with a reset worked (m).
- On the very first open of the port, before any reset, the host received 3.6 MB in 10 seconds of a repeating 33-byte pattern, far more than 115200 baud can carry. It did not recur after the first reset and is unexplained.

## Self-test

[`board/esp32_devkit_test`](../esp32_devkit_test/README.md) was flashed after the backup: 5 passed, 0 failed (m).

## Not done

- The AT port itself (needs a second serial adapter on GPIO16/17).
- Board maker and pin count. Whether the module is Espressif's: the marking is `ESP-32U`, not `ESP32-WROOM-32U`, and the flash manufacturer code is `0xC4`, so it is probably a third-party module built around a genuine ESP32-D0WD-V3 (i). The firmware calling itself `WROOM-32` says nothing either way; it is a build setting.
- The BOOT rerun: the run counter had been reset by an EN press when it was read, so a BOOT press was not confirmed.
- Anything on the input-only pins beyond their raw level.
