// A bootloader session: everything that talks to the ROM/stub loader through esptool-js.

import { ESPLoader, Transport } from 'esptool-js/bundle.js';
import { sleep } from './port.js';
import { parsePartitionTable, PARTITION_TABLE_OFFSET, PARTITION_TABLE_MAX_LEN } from './lib/partitions.js';
import { md5Hex } from './lib/md5.js';
import { setHeaderFlashSize, eraseRegionProblem } from './lib/image.js';

// RTC watchdog registers for chips whose esptool-js target lacks watchdogReset().
// Values from esptool 5.4 (targets/esp32s2.py, esp32s3.py).
const WDT = {
  'ESP32-S2': { option1: 0x3f408128, cfg0: 0x3f408094, cfg1: 0x3f408098, wprotect: 0x3f4080ac, strap: 0x3f404038 },
  'ESP32-S3': { option1: 0x6000812c, cfg0: 0x60008098, cfg1: 0x6000809c, wprotect: 0x600080b0, strap: 0x60004038 },
};
const WDT_KEY = 0x50d83aa1;
const FORCE_DOWNLOAD_BOOT = 0x1;
const STRAP_SPI_BOOT = 1 << 3;
const ESP_ERASE_REGION = 0xd1;
const ESP_SPI_FLASH_MD5 = 0x13;
const USB_JTAG_SERIAL_PID = 0x1001;
const ESPRESSIF_VID = 0x303a;
const CLOSE_WAIT_MS = 3000;

const popcount = (n) => { let c = 0; for (; n; n >>>= 1) c += n & 1; return c; };

/**
 * Correct chip definitions that esptool-js 0.7.1 gets wrong.
 * ESP8266: the target marks the two SPI data-length registers it does not have with 0, but
 * the SPI flash command code tests for null, takes 0 as a real offset and reads a garbage
 * flash ID (0x80), so the flash size is never detected.
 * @param {object} chip the loader's target object; changed in place
 */
export function fixChipQuirks(chip) {
  if (chip.CHIP_NAME === 'ESP8266') {
    chip.SPI_MOSI_DLEN_OFFS = null;
    chip.SPI_MISO_DLEN_OFFS = null;
  }
  return chip;
}

export class DeviceSession {
  /**
   * @param {SerialPort} port a closed port
   * @param {{baud: number, log: (text: string) => void}} opts
   */
  constructor(port, { baud, log }) {
    this.port = port;
    this.log = log;
    this.transport = new Transport(port, false);
    this.transport.trace = () => {}; // esptool-js 0.7.1 logs some traces to the browser console unconditionally
    // esptool-js 0.7.1's Transport.write() keeps its writer locked when the write is rejected
    // (cable pulled, bridge error). disconnect() then waits for that lock for ever. Same
    // write, with the lock always released.
    this.transport.write = async function write(data) {
      const out = this.slipWriter(data);
      if (!this.device.writable) return;
      const writer = this.device.writable.getWriter();
      try { await writer.write(out); } finally { writer.releaseLock(); }
    };
    let partial = '';
    const terminal = {
      clean() {},
      writeLine: (s) => { log(partial + s); partial = ''; },
      write: (s) => { partial += s; },
    };
    this.loader = new ESPLoader({ transport: this.transport, baudrate: baud, romBaudrate: 115200, terminal, debugLogging: false });
    this.info = null;
    this.partitions = null;
    /** Problems found in the table that `partitions` came from. */
    this.tableWarnings = [];
    /** Counts the operations that changed flash: a backup taken before the last one is out of date. */
    this.flashChanges = 0;
    this.open = false;
  }

  /**
   * Enter the bootloader and identify the chip.
   * @param {'default_reset'|'no_reset'} mode
   */
  async connect(mode) {
    const l = this.loader;
    const description = await l.main(mode);
    this.open = true;
    const chip = fixChipQuirks(l.chip);
    const sdm = l.secureDownloadMode;
    const info = {
      chipName: chip.CHIP_NAME,
      description,
      imageChipId: chip.IMAGE_CHIP_ID ?? null,
      bootloaderOffset: chip.BOOTLOADER_FLASH_OFFSET,
      features: [], crystal: null, mac: null,
      flashId: null, flashSize: null, flashSizeBytes: null,
      stub: l.IS_STUB === true,
      usbMode: 'UART bridge',
      // null = could not be determined
      secureDownloadMode: sdm, secureBoot: null, flashEncryption: null, securityFlags: null,
      // SPI_FLASH_MD5 exists in every stub and in every ROM except the ESP8266's
      canVerify: !sdm && (l.IS_STUB === true || chip.CHIP_NAME !== 'ESP8266'),
    };
    if (!sdm) {
      info.features = await chip.getChipFeatures(l);
      info.crystal = await chip.getCrystalFreq(l);
      info.mac = await chip.readMac(l);
      info.flashId = await l.readFlashId();
      const size = await l.detectFlashSize();
      if (size) {
        info.flashSize = size;
        info.flashSizeBytes = l.flashSizeBytes(size);
      }
    }
    if (this.transport.getVid() === ESPRESSIF_VID && this.transport.getPid() === USB_JTAG_SERIAL_PID) info.usbMode = 'USB-Serial-JTAG';
    else if (await l.usesUsbOtg()) info.usbMode = 'USB-OTG (CDC)';
    try {
      const sec = await l.getSecurityInfo();
      info.securityFlags = sec.parsedFlags;
      info.secureBoot = !!sec.parsedFlags.SECURE_BOOT_EN;
      // flash encryption is on when an odd number of SPI_BOOT_CRYPT_CNT bits is set
      info.flashEncryption = popcount(sec.flashCryptCnt) % 2 === 1;
    } catch (_) {
      // The ESP32 and ESP8266 ROMs have no security-info command. The ESP8266 has neither
      // feature; on the ESP32 the eFuses say (EFUSE_BLK0 word 0 bits 20-26, word 6 bits 4-5).
      if (chip.CHIP_NAME === 'ESP8266') {
        info.secureBoot = false;
        info.flashEncryption = false;
      } else if (chip.CHIP_NAME === 'ESP32' && !sdm) {
        try {
          const cryptCnt = ((await l.readReg(0x3ff5a000)) >>> 20) & 0x7f;
          const absDone = (await l.readReg(0x3ff5a018)) & 0x30;
          info.flashEncryption = popcount(cryptCnt) % 2 === 1;
          info.secureBoot = absDone !== 0;
        } catch (_e) { /* stays unknown */ }
      }
    }
    this.info = info;
    return info;
  }

  /** Whether flash is encrypted or the ROM refuses reads. */
  get canRead() {
    return this.info && !this.info.secureDownloadMode && this.info.stub;
  }

  /**
   * The chip's own MD5 of a flash range.
   * esptool-js 0.7.1's flashMd5sum() mis-formats the ROM loader's answer (32 ASCII hex
   * characters, where the stub sends 16 raw bytes), so the command is issued here.
   * @returns {Promise<string>} 32 lowercase hex digits
   */
  async deviceMd5(address, size) {
    const l = this.loader;
    const pkt = new Uint8Array(16);
    const dv = new DataView(pkt.buffer);
    dv.setUint32(0, address, true);
    dv.setUint32(4, size, true);
    const timeout = Math.max(3000, l.timeoutPerMb(l.MD5_TIMEOUT_PER_MB, size));
    const res = await l.checkCommand('calculate md5sum', ESP_SPI_FLASH_MD5, pkt, 0, l.IS_STUB ? 16 : 32, timeout);
    if (!(res instanceof Uint8Array) || res.length < (l.IS_STUB ? 16 : 32)) throw new Error('The chip did not return an MD5.');
    if (l.IS_STUB) return Array.from(res.subarray(0, 16), (b) => b.toString(16).padStart(2, '0')).join('');
    return String.fromCharCode(...res.subarray(0, 32)).toLowerCase();
  }

  /**
   * Read flash. Every piece is compared with the chip's MD5 of the same range and re-read
   * on a mismatch; the function throws if a piece cannot be read cleanly.
   * @param {number} address
   * @param {number} size
   * @param {(done: number, total: number) => void} [progress]
   * @returns {Promise<Uint8Array>}
   */
  async read(address, size, progress) {
    if (!this.canRead) throw new Error('Reading flash needs the stub loader, which is not running on this chip.');
    const total = this.info.flashSizeBytes;
    // The whole range is held in one buffer, so a bogus size must be refused rather than
    // turned into an allocation. 64 MB is past the largest ESP flash (32 MB).
    const MAX_READ = 64 * 1048576;
    if (!Number.isInteger(address) || !Number.isInteger(size) || address < 0 || size <= 0 || size > MAX_READ) {
      throw new Error(`cannot read ${Number(size)} bytes at 0x${Number(address).toString(16)}: the size must be between 1 and ${MAX_READ / 1048576} MB`);
    }
    if (address + size > (total || 0x100000000)) {
      throw new Error(`cannot read 0x${size.toString(16)} bytes at 0x${address.toString(16)}: outside the flash`);
    }
    const PIECE = 0x40000;
    const out = new Uint8Array(size);
    for (let done = 0; done < size;) {
      const n = Math.min(PIECE, size - done);
      const at = address + done;
      let piece = null;
      for (let attempt = 1; !piece; attempt++) {
        if (!this.open) throw new Error('the bootloader session has ended');
        try {
          const got = await this.loader.readFlash(at, n, (_p, len) => progress?.(done + len, size));
          if (got.length !== n) throw new Error(`short read: ${got.length} of ${n} bytes`);
          // The stub ends a read with its own 16-byte MD5 of the data, which esptool-js 0.7.1
          // leaves unread. Take it; if it is not there, ask for the MD5 with a command.
          let want = null;
          try {
            const digest = await this.transport.read(3000);
            if (digest instanceof Uint8Array && digest.length === 16) {
              want = Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('');
            }
          } catch (_) { /* no digest frame */ }
          if (!want) want = await this.deviceMd5(at, n);
          if (md5Hex(got) !== want) throw new Error('data does not match the chip\'s MD5');
          piece = got;
        } catch (e) {
          if (attempt >= 3) throw new Error(`read at 0x${at.toString(16)} failed three times: ${e.message}`);
          this.log(`read at 0x${at.toString(16)} failed (${e.message}); retrying`);
          await this.transport.drainInput?.(200, 1000);
        }
      }
      out.set(piece, done);
      done += n;
      progress?.(done, size);
    }
    return out;
  }

  /** Read and parse the partition table. */
  async readPartitions(offset = PARTITION_TABLE_OFFSET) {
    const raw = await this.read(offset, PARTITION_TABLE_MAX_LEN);
    const table = parsePartitionTable(raw);
    this.partitions = table.entries;
    this.tableWarnings = table.warnings;
    return table;
  }

  /** Drop the table: the flash was erased, or the table can no longer be trusted. */
  forgetPartitions() {
    this.partitions = [];
    this.tableWarnings = [];
  }

  /**
   * Write one part, then compare the chip's MD5 of the written range with the MD5 of the
   * bytes that were sent. Throws on any failure, including a mismatch.
   * @param {Uint8Array} data
   * @param {number} address
   * @param {{flashSize?: 'keep'|'detect', progress?: (written: number, total: number) => void}} [opts]
   *   `detect` sets the header flash size of a bootloader image to the detected size
   * @returns {Promise<'verified'|'unverifiable'>}
   */
  async write(data, address, { flashSize = 'keep', progress } = {}) {
    // esptool-js 0.7.1 changes the header but leaves the image's appended SHA-256 as it was
    // (it tests the flag byte for the character '1', not the number 1), so the size is set
    // here. The ESP8266 format has no such digest and stays with the library.
    if (flashSize === 'detect' && this.info.chipName !== 'ESP8266') {
      flashSize = 'keep';
      if (address === this.info.bootloaderOffset) {
        if (!this.info.flashSize) throw new Error('the flash size was not detected, so the header cannot be set to it. Set “Header flash size” to keep');
        const patched = await setHeaderFlashSize(data, this.loader.parseFlashSizeArg(this.info.flashSize));
        if (patched.note) this.log(patched.note);
        data = patched.image;
      } else if (address === 0 && this.info.bootloaderOffset !== 0 && data.length > this.info.bootloaderOffset
        && data[this.info.bootloaderOffset] === 0xe9) {
        this.log('header flash size left as it is: “set to detected” applies to a bootloader written on its own, not to one inside a merged image');
      }
    }
    // The library may patch the image header (flash size) and pads to 4 bytes; the hook below
    // sees the bytes actually sent. It returns '' so the library's own comparison, which is
    // wrong for the ROM loader, stays out of the way.
    let sent = null;
    this.flashChanges++; // counted before the first byte goes out: a failed write has changed flash too
    await this.loader.writeFlash({
      fileArray: [{ data, address }],
      flashMode: 'keep', flashFreq: 'keep', flashSize,
      eraseAll: false, compress: true,
      reportProgress: (_i, written, total) => progress?.(written, total),
      calculateMD5Hash: (image) => { sent = { md5: md5Hex(image), length: image.length }; return ''; },
    });
    if (!this.info.canVerify) return 'unverifiable';
    if (!sent) throw new Error('The write could not be verified: the library did not report what it sent.');
    const onChip = await this.deviceMd5(address, sent.length);
    if (onChip !== sent.md5) throw new Error(`verification failed: flash holds MD5 ${onChip}, expected ${sent.md5}`);
    return 'verified';
  }

  async eraseAll() {
    this.flashChanges++;
    await this.loader.eraseFlash();
  }

  /**
   * Erase whole sectors.
   * @param {number} address multiple of 4096
   * @param {number} size multiple of 4096
   */
  async eraseRegion(address, size) {
    const l = this.loader;
    if (!l.IS_STUB) throw new Error('Erasing a region needs the stub loader.');
    const problem = eraseRegionProblem(address, size, this.info.flashSizeBytes);
    if (problem) throw new Error(problem);
    this.flashChanges++; // only once something is about to be sent
    const pkt = new Uint8Array(8);
    const dv = new DataView(pkt.buffer);
    dv.setUint32(0, address, true);
    dv.setUint32(4, size, true);
    const timeout = Math.max(3000, l.timeoutPerMb(l.ERASE_REGION_TIMEOUT_PER_MB, size));
    await l.checkCommand('erase region', ESP_ERASE_REGION, pkt, 0, 0, timeout);
  }

  /**
   * Leave the bootloader and start the firmware.
   * @returns {Promise<string>} what was done
   */
  async resetToFirmware() {
    const l = this.loader;
    const regs = WDT[l.chip.CHIP_NAME];
    if (regs && !l.secureDownloadMode) {
      // Mirrors esptool's ESP32-S2/S3 hard_reset(): clear the forced-download flag, then use
      // the RTC watchdog when the chip was strapped into download mode over its own USB.
      try { await l.writeReg(regs.option1, 0, FORCE_DOWNLOAD_BOOT); } catch (_) { /* ignore, as esptool does */ }
      if (await l.usesUsbOtg()) {
        const strap = await l.readReg(regs.strap);
        const forced = await l.readReg(regs.option1);
        if ((strap & STRAP_SPI_BOOT) === 0 && (forced & FORCE_DOWNLOAD_BOOT) === 0) {
          await l.writeReg(regs.wprotect, WDT_KEY);
          await l.writeReg(regs.cfg1, 2000);
          await l.writeReg(regs.cfg0, ((1 << 31) | (5 << 28) | (1 << 8) | 2) >>> 0);
          await l.writeReg(regs.wprotect, 0);
          await sleep(500);
          return 'watchdog reset';
        }
      }
    }
    if (!regs && typeof l.chip.watchdogReset === 'function' && !l.secureDownloadMode && (await l.usesUsbOtg())) {
      try {
        await l.chip.watchdogReset(l);
        return 'watchdog reset';
      } catch (_) {
        // not implemented for this target in this esptool-js release: fall through
      }
    }
    // esptool-js 0.7.1's hard reset only releases RTS, which is already released after the
    // bootloader entry sequence, so the chip would stay in the loader. Pulse EN as esptool does.
    const t = this.transport;
    const otg = await l.usesUsbOtg().catch(() => false);
    await t.setDTR(false);
    await t.setRTS(true);
    await sleep(otg ? 200 : 100);
    await t.setRTS(false);
    if (otg) await sleep(200);
    return 'hard reset';
  }

  /**
   * Close the port. Safe to call twice and after the device has gone. Always returns: the
   * library's disconnect waits for its stream locks without a limit, so it gets a deadline.
   */
  async close() {
    this.open = false;
    const closed = this.transport.disconnect().then(() => true, () => true); // rejected: already closed or lost
    if (await Promise.race([closed, sleep(CLOSE_WAIT_MS).then(() => false)])) return;
    this.log('the port did not close cleanly; unplug and replug the board if it cannot be opened again');
    // The library is still polling for the lock and would close the port whenever it comes
    // free, perhaps after the console has reopened it. Give it nothing to act on.
    this.transport.device = { readable: null, writable: null, close: async () => {} };
    try { await this.port.close(); } catch (_) { /* still locked, or gone */ }
  }
}
