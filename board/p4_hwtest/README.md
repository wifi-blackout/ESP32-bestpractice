# WT9932P4-TINY hardware self-test

A small ESP-IDF firmware (built with PlatformIO, pioarduino platform 55.03.312, ESP-IDF 5.5.5) that checks an ESP32-P4 board from its own pins, with no fixture. Written for the Wireless-Tag WT9932P4-TINY; the pin table at the top of `src/main.c` is the only board-specific part.

Status: both environments build. `p4_rev3` ran on one WT9932P4 TINY (revision v3.2) on 2026-11-27 and passed 7 of 7; `p4_rev1` has not run on hardware. The BOOT rerun was confirmed over 14 presses. A press during a run used to fail the GPIO35 check; it is now reported as INFO (that path has not been re-tested on hardware). The pin probe confirmed all 47 signal positions of the WT9932P4-TINY headers (J6 pins 1 to 26, J7 pins 1 to 8, 10 to 13 and 15 to 23; J7 pins 9 and 14 are ground) against the table.

## What it checks

| Test | Passes when |
|---|---|
| `chip` | reported only: revision, cores, IDF version, reset reason, base MAC (remove that line before sharing a log) |
| `flash` | size is 16 MB; JEDEC id is printed |
| `psram_size`, `psram_rw` | 32 MB detected; every 1 MB block the heap gives is filled and read back |
| `die_temp` | the internal sensor answers with 5 to 90 °C |
| `ldo4` | on-chip LDO channel 4 is acquired at 3.3 V (the supply of GPIO39 to GPIO48 on this board) |
| `gpio_pulls` | each pin follows the internal pull-up and pull-down; pins with an external pull-up must at least not be held low |
| `gpio_bridges` | driving one pin low pulls no other pin low |
| `i2c` | reported only: devices found on GPIO7/GPIO8 |
| `led` | reported only: red, green, blue, white on GPIO51, to confirm by eye |

Not covered: the MIPI DSI and CSI lanes, the high-speed USB port, the SD socket, ADC accuracy, supply voltages.

## Use

Run it with nothing connected to the headers: the bridge test drives every pin low in turn.

1. Cable on the USB Serial/JTAG port (J3).
2. Read the revision and back up the flash before the first write:

   ```
   esptool --port <port> chip-id
   esptool --port <port> read-flash 0 ALL factory_backup.bin
   ```

3. Flash the environment that matches the revision: `p4_rev3` for v3.0 and later, `p4_rev1` for v0.x and v1.x.

   ```
   pio run -e p4_rev3 -t upload --upload-port <port>
   pio device monitor --port <port>
   ```

4. The report is printed once at boot and again every five seconds, each line starting `P4HW/1 PASS`, `FAIL` or `INFO`. The LED settles on green or red. Press BOOT to run the tests again.

## Pin probe

Between runs every pin in the table is an input with its pull-up on, and a pin pulled to ground is reported once:

```
P4HW/1 PROBE n=9 gpio=5 table_says=J6-9
```

The LED flashes blue for each one, and the order of all probed pins is repeated with every report as `P4HW/1 INFO probe_history`, so nothing has to be listening while the pins are touched. Take a jumper from a ground pin, preferably through about 1 kΩ, and touch the header positions in order: the sequence shows which GPIO is really at each position. Without the resistor, keep the jumper off the supply pins (on this board J7 pins 24, 25 and 27). Pins on the `LDO_VO4` domain answer only because the `ldo4` test has switched the channel on.

Read the result with a program that does not reset the board when it opens the port, or the history is lost: the USB Serial/JTAG port resets the chip when RTS is set while DTR is clear. pyserial with its default settings is safe on macOS; setting `dtr=False` and `rts=False` before `open()` is not (measured; see the [TRM reading](../research_notes/esp32_p4_trm_reading.md)). Check by watching `uptime_s` across two opens.

To restore the board: `esptool --port <port> write-flash 0 factory_backup.bin`.
