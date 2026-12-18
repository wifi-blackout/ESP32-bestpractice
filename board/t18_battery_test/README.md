# LilyGO T18 V3.0 battery run test

A small Arduino firmware (PlatformIO, arduino-esp32 3.3.x) that shows whether the board runs from its 18650 cell with USB unplugged, when there is no serial port to watch. Original code. It joins no network and prints no network names.

It reports in two ways:

- **A log in flash.** Every 10 s, one 32-byte checked record in the 896 KB `spiffs` partition: boot number, uptime, lowest, mean and highest battery voltage, reset reason, Wi-Fi scans, free heap. 28,672 records, about 79 hours. A start-up is recorded before any radio is switched on.
- **Its Bluetooth LE name**, `T18 b<boot> <uptime>s <battery>mV B` (or `W`), updated with each record. A phone's BLE scanner shows it; `watch.py` records it on a computer together with the USB port coming and going.

The load repeats every ten minutes: five with Bluetooth only (`B`), five with back-to-back active Wi-Fi scans as well (`W`).

```
pio run -t upload
python watch.py 3600 run.csv        # needs: pip install bleak pyserial
```

Over serial (115200), `d` prints the log and `e` erases it. Opening the port resets the board, which adds a boot to the log.

- **The first start erases the `spiffs` partition** if it does not already hold a log. Back the flash up first. NVS is left alone (compared before and after on the one board tested).
- **Voltages are twice what GPIO35 reads.** The divide-by-two has not been checked with a meter.
- **Low battery:** after three records below 3.1 V in a row the board goes into deep sleep until it is reset. This has not been triggered. Use a protected cell.

Result on one board (2026-12-16): 11 minutes on the cell, no reset, no missing record. See the [note](../research_notes/lilygo_t18_v3_examination.md).
