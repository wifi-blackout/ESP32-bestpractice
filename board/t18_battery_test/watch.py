"""Watch the T18 battery test over Bluetooth LE while USB is unplugged.

    python watch.py <seconds> <output.csv>      needs: pip install bleak pyserial

One line per change of the board's advertised name, and one whenever its USB serial port comes or goes.
"""
import asyncio, re, sys, time
from bleak import BleakScanner
from serial.tools import list_ports

NAME = re.compile(r"^T18 b(\d+) (\d+)s (\d+)mV ([BW])$")


async def main(seconds, path):
    last, seen, t0 = None, time.time(), time.time()
    out = open(path, "a", buffering=1)

    def log(*a):
        line = ",".join([time.strftime("%H:%M:%S")] + [str(x) for x in a])
        print(line, flush=True)
        out.write(line + "\n")

    def found(_dev, adv):
        nonlocal last, seen
        m = NAME.match(adv.local_name or "")
        if not m:
            return
        seen = time.time()
        if m.groups() != last:
            last = m.groups()
            log("ble", f"boot={last[0]}", f"uptime_s={last[1]}", f"vbat_mv={last[2]}", last[3], f"rssi={adv.rssi}")

    usb, silent = None, False
    async with BleakScanner(found):
        while time.time() - t0 < seconds:
            now = any(p.vid == 0x1A86 and p.pid == 0x55D4 for p in list_ports.comports())
            if now != usb:
                usb = now
                log("usb", "present" if usb else "gone")
            if (time.time() - seen > 35) != silent:
                silent = not silent
                log("ble", "SILENT for 35 s" if silent else "heard again")
            await asyncio.sleep(0.5)


asyncio.run(main(float(sys.argv[1]), sys.argv[2]))
