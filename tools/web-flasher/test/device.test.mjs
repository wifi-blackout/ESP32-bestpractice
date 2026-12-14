// The bootloader session against fake ports and a stubbed loader: the parts that decide
// what is sent to the chip and whether the session can always be closed.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Transport } from 'esptool-js/bundle.js';
import { DeviceSession, fixChipQuirks } from '../src/device.js';
import { md5Hex } from '../src/lib/md5.js';

function fakePort({ failWrite = false } = {}) {
  const port = {
    readable: new ReadableStream({}),
    writable: new WritableStream({ write() { if (failWrite) throw new Error('The device has been lost.'); } }),
    closed: 0,
    getInfo: () => ({}),
    async close() {
      if (port.readable.locked || port.writable.locked) throw new TypeError('Cannot close a port with locked streams');
      port.closed++;
    },
  };
  return port;
}

function session(port = fakePort()) {
  const lines = [];
  const s = new DeviceSession(port, { baud: 115200, log: (t) => lines.push(t) });
  s.lines = lines;
  return s;
}

test('a rejected serial write does not leave the port locked, and the session closes', async () => {
  // the library's own write keeps the lock: this is what made the page hang until reload
  const leaky = fakePort({ failWrite: true });
  const lib = new Transport(leaky, false);
  lib.trace = () => {};
  await assert.rejects(lib.write(Uint8Array.of(1, 2, 3)), /lost/);
  assert.equal(leaky.writable.locked, true, 'esptool-js 0.7.1 still leaks the lock (if this fails, the workaround can go)');

  const port = fakePort({ failWrite: true });
  const s = session(port);
  await assert.rejects(s.transport.write(Uint8Array.of(1, 2, 3)), /lost/);
  assert.equal(port.writable.locked, false);
  const t0 = Date.now();
  await s.close();
  assert.equal(port.closed, 1);
  assert.ok(Date.now() - t0 < 1500, 'closed without waiting for the deadline');
  await s.close(); // twice is safe
});

test('close() returns even when a stream lock is never released', async () => {
  const port = fakePort();
  const s = session(port);
  const held = port.writable.getWriter(); // not released: stands for any fault this tool does not know about
  const t0 = Date.now();
  await s.close();
  const took = Date.now() - t0;
  assert.ok(took >= 2500 && took < 6000, `returned after ${took} ms`);
  assert.equal(s.open, false);
  assert.ok(s.lines.some((l) => /did not close cleanly/.test(l)), s.lines.join('\n'));
  // the library's abandoned wait must not close the port later, when someone else has it open
  held.releaseLock();
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(port.closed, 0, 'the direct close failed on the lock, and nothing closed the port afterwards');
});

test('eraseRegion sends exactly the confirmed region, or nothing', async () => {
  const s = session();
  const sent = [];
  s.info = { flashSizeBytes: null };
  s.loader.IS_STUB = true;
  s.loader.checkCommand = async (_desc, op, data) => { sent.push({ op, data: [...data] }); };
  await assert.rejects(s.eraseRegion(0x100000000, 0x1000), /beyond what the loader can address/);
  await assert.rejects(s.eraseRegion(0xfffff000, 0x2000), /beyond what the loader can address/);
  await assert.rejects(s.eraseRegion(0x9000, 0x1001), /multiples of 0x1000/);
  assert.deepEqual(sent, [], 'nothing reached the chip');
  await s.eraseRegion(0x9000, 0x5000);
  assert.deepEqual(sent, [{ op: 0xd1, data: [0x00, 0x90, 0, 0, 0x00, 0x50, 0, 0] }]);
  s.info.flashSizeBytes = 0x400000;
  await assert.rejects(s.eraseRegion(0x3ff000, 0x2000), /past the end of the flash/);
  assert.equal(sent.length, 1);
});

test('partition-table warnings stay with the session until the table is replaced or dropped', async () => {
  const s = session();
  const raw = new Uint8Array(0xc00).fill(0xff);
  const entry = (name, off, size, at) => {
    raw.set([0xaa, 0x50, 1, 2], at);
    new DataView(raw.buffer).setUint32(at + 4, off, true);
    new DataView(raw.buffer).setUint32(at + 8, size, true);
    raw.set(new TextEncoder().encode(name), at + 12);
  };
  entry('a', 0x9000, 0x6000, 0);
  entry('b', 0xb000, 0x1000, 32); // overlaps a
  s.read = async () => raw;
  const t = await s.readPartitions();
  assert.equal(s.partitions.length, 2);
  assert.ok(s.tableWarnings.some((w) => /overlaps/.test(w)));
  assert.equal(s.tableWarnings, t.warnings);
  s.forgetPartitions();
  assert.deepEqual([s.partitions, s.tableWarnings], [[], []]);
});

test('write with "set to detected" sends an image whose SHA-256 matches its new header', async () => {
  const len = 0x40;
  const end = (24 + 8 + len + 16) & ~15;
  const img = new Uint8Array(end + 32);
  img[0] = 0xe9; img[1] = 1; img[2] = 2; img[3] = 0x20; img[23] = 1;
  new DataView(img.buffer).setUint32(28, len, true);
  let sum = 0xef;
  for (let i = 0; i < len; i++) { img[32 + i] = i; sum ^= i; }
  img[end - 1] = sum;
  img.set(createHash('sha256').update(img.subarray(0, end)).digest(), end);

  const s = session();
  s.info = { chipName: 'ESP32', bootloaderOffset: 0x1000, flashSize: '8MB', canVerify: true };
  s.loader.chip = { FLASH_SIZES: { '4MB': 0x20, '8MB': 0x30 } };
  const calls = [];
  s.loader.writeFlash = async (o) => { calls.push(o); o.calculateMD5Hash(o.fileArray[0].data); };
  s.deviceMd5 = async () => md5Hex(calls.at(-1).fileArray[0].data);

  assert.equal(await s.write(img, 0x1000, { flashSize: 'detect' }), 'verified');
  const sent = calls[0].fileArray[0].data;
  assert.equal(calls[0].flashSize, 'keep', 'the library is not asked to patch the header');
  assert.equal(sent[3], 0x30);
  assert.equal(Buffer.from(sent.subarray(end)).toString('hex'), createHash('sha256').update(sent.subarray(0, end)).digest('hex'));
  assert.ok(s.lines.some((l) => /8MB; SHA-256 recomputed/.test(l)));

  // not at the bootloader offset: sent untouched
  await s.write(img, 0x10000, { flashSize: 'detect' });
  assert.equal(calls[1].fileArray[0].data, img);
  assert.equal(calls[1].flashSize, 'keep');
  // keep: untouched
  await s.write(img, 0x1000);
  assert.equal(calls[2].fileArray[0].data, img);
  // size not detected: refused before anything is sent
  s.info.flashSize = null;
  await assert.rejects(s.write(img, 0x1000, { flashSize: 'detect' }), /flash size was not detected/);
  assert.equal(calls.length, 3);
  // the ESP8266 format has no digest: left to the library
  s.info = { chipName: 'ESP8266', bootloaderOffset: 0, flashSize: '4MB', canVerify: false };
  await s.write(img, 0, { flashSize: 'detect' });
  assert.equal(calls[3].flashSize, 'detect');
});

test('read() stops at once when the session has been closed', async () => {
  const s = session();
  s.info = { stub: true, secureDownloadMode: false, flashSizeBytes: 0x400000 };
  let asked = 0;
  s.loader.readFlash = async () => { asked++; throw new Error('timeout'); };
  s.open = false;
  await assert.rejects(s.read(0x8000, 0xc00), /session has ended/);
  assert.equal(asked, 0);
});

test('ESP8266: the SPI data-length registers it does not have are marked absent, not offset 0', async () => {
  const { ESP8266ROM } = await import('esptool-js/bundle.js').then((m) => m, () => ({}));
  const chip = ESP8266ROM ? new ESP8266ROM() : { CHIP_NAME: 'ESP8266', SPI_MOSI_DLEN_OFFS: 0, SPI_MISO_DLEN_OFFS: 0 };
  if (ESP8266ROM) assert.equal(chip.SPI_MOSI_DLEN_OFFS, 0, 'esptool-js 0.7.1 still ships the wrong value (if this fails, the fix can go)');
  fixChipQuirks(chip);
  // the library takes the old-style register layout only when these are null
  assert.deepEqual([chip.SPI_MOSI_DLEN_OFFS, chip.SPI_MISO_DLEN_OFFS], [null, null]);
  const esp32 = { CHIP_NAME: 'ESP32', SPI_MOSI_DLEN_OFFS: 0x28, SPI_MISO_DLEN_OFFS: 0x2c };
  assert.deepEqual(fixChipQuirks({ ...esp32 }), esp32);
});

test('flashChanges counts every operation that changes flash, including one that fails', async () => {
  const s = session();
  s.info = { flashSizeBytes: 0x400000, chipName: 'ESP32', bootloaderOffset: 0x1000 };
  s.loader.IS_STUB = true;
  assert.equal(s.flashChanges, 0);
  s.loader.checkCommand = async () => {};
  await assert.rejects(s.eraseRegion(0x9000, 0x1001), /multiples of 0x1000/);
  assert.equal(s.flashChanges, 0, 'a refused erase sent nothing and changed nothing');
  await s.eraseRegion(0x9000, 0x1000);
  assert.equal(s.flashChanges, 1);
  s.loader.eraseFlash = async () => {};
  await s.eraseAll();
  assert.equal(s.flashChanges, 2);
  s.loader.writeFlash = async () => { throw new Error('link lost'); };
  await assert.rejects(s.write(new Uint8Array(16), 0x10000), /link lost/);
  assert.equal(s.flashChanges, 3, 'a write that failed part-way has changed flash too');
});
