# ESP flasher and serial console, in one HTML file

`web-flasher.html` is a serial console and a flasher for Espressif chips that runs in the browser. It is a single file with no server: open it from disk (`file://`) in Chrome, Edge or Opera on a computer, and it makes no network requests. When served from a web server it can load an optional `catalog.json` and the firmware files that catalog names, from the same folder. Flashing is done by [esptool-js](https://github.com/espressif/esptool-js) 0.7.1, bundled in.

It was written after reading the source of 34 browser flashers and consoles and listing what each gets wrong. The points below are the ones most of them miss.

## What it does

**Console**
- Survives serial errors. A framing, break, parity or overrun error re-acquires the reader instead of closing the port; a lost device reconnects when it is plugged back in. The browser gives a page no serial number, so a device with the same USB IDs is taken to be the same board and the console says so; on the next bootloader entry the chip's MAC is compared with the last one and a different board is reported.
- Shows a line before its newline arrives, so prompts are visible.
- Keeps capturing while the tab is hidden or the view is paused; the capture is a bounded ring buffer.
- Any baud rate (including 74880), line endings, send history (kept until the page is closed, not stored: it can hold passwords), hex view, timestamps, filter, ANSI colours, save as text.
- Reset, reset to bootloader, DTR and RTS, 1200-baud touch.
- Plots `name:value` and comma- or space-separated numbers.
- Decodes crash backtraces (Xtensa and RISC-V) against an ELF you load: function, file and line, from the symbol table and DWARF `.debug_line`.

**Flash**
- Identifies the chip, flash size, USB mode, secure boot and flash encryption.
- Checks the plan before writing: image built for another chip (merged images included), bootloader at the wrong offset for this chip, rows that overlap or share a 4 KB sector, rows past the end of flash, secure boot or flash encryption on or unreadable. Some findings can be overridden; fatal ones cannot.
- Verifies every write: the chip's own MD5 of the written range must equal the MD5 of the bytes sent, or the run stops. It reports "unverifiable" rather than "verified" where the loader has no MD5 command (ESP8266 ROM, secure download mode).
- Backup of the whole flash or one partition, each piece checked against the chip's MD5 and re-read on a mismatch. Erase all, erase a region.
- "Back up full flash first" asks where to save before it reads, and the write starts only once that file is written. A backup made earlier in the same bootloader session counts until something is written or erased; after that a ticked box means a new backup. Where no backup can be made (the chip cannot be read back, or its flash size was not detected) the confirmation says so and a word has to be typed; the plan then also carries a warning that rows are not checked against the end of the flash. Where the browser has no save dialog (Chrome on Android) the backup is a download and you are asked to confirm it arrived.
- "Header flash size: set to detected" changes the bootloader header and recomputes its appended SHA-256 (esptool-js 0.7.1 leaves the digest stale, so this is done here).
- Optional `catalog.json` beside the page (when served over http) to pick a board and firmware; every part needs a SHA-256, checked before anything is written.

**Device**
- Partition table, app descriptor of each app partition. Problems in the table (bad MD5, overlapping entries) stay listed under it.
- NVS viewer and editor (unencrypted NVS). Writing needs a typed confirmation and saves the old partition to a file first. It is not offered when any page or entry could not be read, or when the partition table has problems.
- Read-only file browser for LittleFS, SPIFFS and FAT (with or without wear levelling).

**Wi-Fi**
- Improv serial: state, device info, scan, send credentials.

## What it does not do

- No eFuse writing, no secure-boot or encryption key handling.
- No filesystem writing; no encrypted NVS.
- The NVS generator fills pages the way `nvs_partition_gen.py` does; it does not edit pages in place.

## What has been tested, and what has not

| Area | State |
|---|---|
| Parsers and generators (`src/lib`) | 148 node tests in all (3 skipped where `addr2line` is absent), most of them here; NVS and filesystem readers against images made by ESP-IDF's and the Arduino cores' own tools; crash decoding against `addr2line` (file and line 100%, function names 95 to 97%) |
| Console | Driven in Chrome from `file://` with a simulated serial port: partial lines, error recovery, reconnect, pause, filter, hex, baud change, export |
| Bootloader session (`src/device.js`) | Run from Node against two boards, an ESP32 behind a CH343 bridge and an ESP32-S2 on native USB: identify, security state, full 4 MB backup checked against the chip's MD5, verified write, read-back, region erase, restore, and reset to firmware. Flash contents were identical before and after. A second run (2026-12-05) on the same boards: out-of-range region erases refused with nothing sent, a real one-sector erase, the bootloader rewritten with another header size and then with "set to detected" (the result was the original bootloader byte for byte, SHA-256 included), and a serial fault injected during a write, after which the session closed at once. Flash identical before and after again. The same run later passed on an ESP32-H2 and an ESP32-C6 (USB-Serial-JTAG), a second ESP32, an ESP32-S3 through its UART bridge, and an ESP8266 (1 MB; its flash size is detected only with the fix for esptool-js's ESP8266 flash-ID read that is in `src/device.js`) |
| Decisions before a write (`src/lib/gates.js`), port ownership (`src/port.js`) | Node tests: whether a backup is made and what the confirmation says, a plan changed after it was confirmed, when an NVS rewrite is offered and whether its partition entry still holds; the port manager against a simulated port (acquire, release, loss while busy, which device a reconnect adopts) |
| Flash, Device and Wi-Fi tabs | The handlers that call that code, the locking of the file rows during a write, and the rest of the page have no tests. The same session code, but the pages themselves have **not** been clicked through against a device: the browser's port chooser needs a person. NVS write-back and Improv have not run against a device |
| Other chips (C3, P4, and others not named above), secure boot, flash encryption, secure download mode | Not tested on hardware |
| Android / WebUSB path (`src/usbserial.js`) | **Experimental, never run on hardware.** Written from the adapters' documented protocols. Node tests against a simulated USB device cover open, line settings, control lines, read, write and unplug for CDC-ACM, CP210x and FTDI |

Take a backup before the first write on any board you care about.

## Build

```
npm ci
npm test
npm run build      # writes web-flasher.html
```

`build.mjs` bundles `src/main.js` with esbuild and inlines the script and stylesheet into `src/index.html`. The crash-decoder tests that compare with `addr2line` are skipped unless `ELF_XTENSA`, `ELF_RISCV`, `ADDR2LINE_XTENSA` and `ADDR2LINE_RISCV` are set.

## Catalog format

```json
{
  "name": "My boards",
  "boards": [{ "id": "devkit", "name": "ESP32 DevKit", "chips": ["ESP32"], "notes": "Hold BOOT if it does not connect." }],
  "firmware": [{ "id": "blink", "name": "Blink", "version": "1.0",
    "builds": [{ "board": "devkit", "eraseAll": false,
      "parts": [{ "path": "blink/bootloader.bin", "offset": "0x1000", "sha256": "<64 hex digits>" }] }] }]
}
```

Paths are relative to the catalog and cannot leave its folder.

## A note on esptool-js 0.7.1

The package published to npm as 0.7.1 does not verify on its own: `writeFlash` compares MD5s only if the caller supplies a hash function, `readFlash` leaves the stub's trailing digest unread, and `flashMd5sum` mis-formats the ROM loader's answer. This tool issues the MD5 command itself (`src/device.js`). Its hard reset also only releases RTS, which leaves a chip behind a UART bridge in the loader; the tool pulses the reset line itself.

Upstream state, checked 2026-12-14 (0.7.1 is still the latest release): the unreleased changelog on esptool-js `main` fixes the ESP8266 flash-ID read and the hard reset that this tool works around, makes verification built in, and loads the stubs from the `esp-flasher-stub` npm package (1.5.0, where 0.7.1 carries 1.2.2). On the next release, re-check the workarounds in `src/device.js` against the package as published, and rebuild [`LICENSES/`](LICENSES/README.md) from what that package bundles. Open there and not yet merged: a board can reset when the port is reopened for a baud-rate change (issue 277, seen on a CH343 bridge under Windows; the loader then falls back to 115200). This tool takes that code path unchanged; if a higher rate fails, use 115200.

## Licences

This folder's own code is under the repository's MIT licence. The built page bundles esptool-js 0.7.1 (Apache-2.0) with the flasher stubs it ships (Apache-2.0 or MIT; the ESP8266 stub contains miniz, MIT), pako 2.1.0 (MIT and Zlib) and atob-lite 2.0.0 (MIT). Their licence texts and the provenance of the stubs are in [`LICENSES/`](LICENSES/README.md), and the build embeds the texts at the end of `web-flasher.html` so the file carries them when passed on alone. The test fixtures taken from ESP-IDF are listed in the repository's `THIRD_PARTY_NOTICES.md`.
