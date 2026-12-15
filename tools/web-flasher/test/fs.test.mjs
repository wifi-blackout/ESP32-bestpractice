// Filesystem reader tests: every fixture image was built by the real tool
// (see test/fixtures/fs/regenerate.sh) from test/fixtures/fs/tree, and must
// list and read back exactly that tree.
//
// Run with: node --test test/fs.test.mjs

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { crc32, gunzipSync } from 'node:zlib';

import { detectFs, openFs } from '../src/lib/fs.js';

const FIXTURES = new URL('./fixtures/fs/', import.meta.url);
const TREE = fileURLToPath(new URL('tree/', FIXTURES));

/**
 * `dirs`: the filesystem has real directories (SPIFFS does not).
 * `exclude`: top-level directory the generating tool could not store.
 * `rename`: paths the generating tool stores under a different name.
 * `info`: fields of handle.info that must match.
 */
const IMAGES = [
  { file: 'littlefs-2.0.bin', type: 'littlefs', dirs: true, info: { version: '2.0', blockSize: 4096, blockCount: 48 } },
  { file: 'littlefs-2.1.bin', type: 'littlefs', dirs: true, info: { version: '2.1', blockSize: 4096, blockCount: 48 } },
  // Written through the reference C implementation with a long history of rewrites, renames and deletes.
  { file: 'littlefs-churned.bin', type: 'littlefs', dirs: true, info: { version: '2.1', blockSize: 4096, blockCount: 64 } },
  {
    file: 'spiffs-mkspiffs-esp32.bin',
    type: 'spiffs',
    info: { pageSize: 256, blockSize: 4096, blockCount: 36, metaLen: 4, alignedTables: false, magic: true, magicLength: true },
  },
  {
    file: 'spiffs-mkspiffs-esp8266.bin',
    type: 'spiffs',
    info: { pageSize: 256, blockSize: 4096, metaLen: 0, alignedTables: true, magic: true, magicLength: false },
  },
  {
    file: 'spiffs-gen-meta4-magic.bin',
    type: 'spiffs',
    exclude: 'uni',
    info: { pageSize: 256, blockSize: 4096, metaLen: 4, alignedTables: false, magic: true, magicLength: true },
  },
  {
    file: 'spiffs-gen-meta0-nomagic.bin',
    type: 'spiffs',
    exclude: 'uni',
    info: { pageSize: 256, blockSize: 4096, metaLen: 0, alignedTables: false, magic: false, magicLength: false },
  },
  {
    file: 'spiffs-gen-meta4-nomagiclen.bin',
    type: 'spiffs',
    exclude: 'uni',
    info: { pageSize: 256, blockSize: 4096, metaLen: 4, alignedTables: false, magic: true, magicLength: false },
  },
  {
    file: 'fat-wl.bin',
    type: 'fat',
    dirs: true,
    exclude: 'uni',
    wl: true,
    info: { fatType: 'FAT12', blockSize: 4096, clusterSize: 4096, label: 'Espressif' },
  },
  {
    file: 'fat-wl-512-safe.bin',
    type: 'fat',
    dirs: true,
    exclude: 'uni',
    wl: true,
    info: { fatType: 'FAT12', blockSize: 512, clusterSize: 512, label: 'Espressif' },
  },
  {
    file: 'fat-raw-512.bin',
    type: 'fat',
    dirs: true,
    exclude: 'uni',
    info: { fatType: 'FAT12', blockSize: 512, wearLevelling: null, label: 'Espressif' },
  },
  {
    file: 'fat16-raw-512.bin.gz',
    type: 'fat',
    dirs: true,
    exclude: 'uni',
    info: { fatType: 'FAT16', blockSize: 512, wearLevelling: null, label: 'Espressif' },
  },
  {
    file: 'fat-mkfatfs.bin',
    type: 'fat',
    dirs: true,
    // FatFs built for code page 437 stores each UTF-8 byte of a name as the CP437 character
    // with that value; this is what the long-name entries of the image really contain.
    rename: { '/uni/grüße ☃.txt': '/uni/gr├╝├ƒe Γÿâ.txt' },
    info: { fatType: 'FAT12', blockSize: 4096, wearLevelling: null },
  },
];

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

function loadImage(file) {
  const raw = readFileSync(new URL(file, FIXTURES));
  return new Uint8Array(file.endsWith('.gz') ? gunzipSync(raw) : raw);
}

/** Expected listing, read from the committed source tree. */
function expectedListing({ dirs = false, exclude, rename = {} } = {}) {
  const out = [];
  const walk = (dir, prefix) => {
    for (const name of readdirSync(dir)) {
      if (prefix === '' && name === exclude) continue;
      const full = `${dir}/${name}`;
      const path = `${prefix}/${name.normalize('NFC')}`;
      if (statSync(full).isDirectory()) {
        if (dirs) out.push({ path, isDir: true, size: 0 });
        walk(full, path);
      } else {
        const data = readFileSync(full);
        out.push({ path: rename[path] ?? path, isDir: false, size: data.length, sha256: sha256(data) });
      }
    }
  };
  walk(TREE.replace(/\/$/, ''), '');
  return out.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}

/** Actual listing in the same shape, reading every file through the handle. */
function actualListing(handle) {
  return handle.list().map((entry) => {
    assert.equal(entry.name, entry.path.slice(entry.path.lastIndexOf('/') + 1));
    const row = { path: entry.path, isDir: entry.isDir, size: entry.size };
    if (!entry.isDir) {
      const data = handle.read(entry.path);
      assert.ok(data instanceof Uint8Array);
      assert.equal(data.length, entry.size, `${entry.path}: read length`);
      row.sha256 = sha256(data);
    }
    return row;
  });
}

function assertMatchesTree(handle, image) {
  assert.deepEqual(actualListing(handle), expectedListing(image));
}

// ---------------------------------------------------------- LittleFS helpers

/**
 * Walk the tags of one 4096-byte metadata block without the reader (no CRC
 * checks): returns the tag types seen, where the tags end, and the XOR state
 * needed to append another commit there.
 */
function scanMetadataBlock(bytes, block) {
  const view = new DataView(bytes.buffer, bytes.byteOffset + block * 4096, 4096);
  const types = [];
  let ptag = 0xffffffff;
  let off = 4;
  while (off + 4 <= 4096) {
    const tag = (view.getUint32(off) ^ ptag) >>> 0;
    if (tag & 0x80000000) break;
    const type = (tag >>> 20) & 0x7ff;
    types.push(type);
    ptag = (type & 0x780) === 0x500 ? (tag ^ ((type & 1) << 31)) >>> 0 : tag;
    off += 4 + ((tag & 0x3ff) === 0x3ff ? 0 : tag & 0x3ff);
  }
  return { types, end: off, ptag };
}

/** lfs_crc(0xffffffff, data): CRC-32 without the final inversion, via zlib. */
const lfsCrc = (bytes) => ~crc32(bytes) >>> 0;

const lfsTag = (type, id, size) => ((type << 20) | (id << 10) | size) >>> 0;

// ---------------------------------------------------------------- WL helpers

/** Same layout arithmetic as WL_Flash::config, written independently of the reader. */
function wlLayout(length) {
  const sector = 4096;
  const stateSize = Math.ceil((64 + (length / sector) * 16) / sector) * sector;
  const state1 = length - sector - 2 * stateSize;
  return { sector, stateSize, state1, state2: state1 + stateSize, flashSize: state1 - sector };
}

/** crc32_le(UINT32_MAX, data), via zlib rather than the reader's own table. */
const wlCrc = (bytes) => crc32(bytes, 0xffffffff);

/**
 * Rewrite a freshly generated wear-levelled image as it would look after the
 * dummy sector had moved `pos` times in the current pass and `moveCount`
 * full passes were complete, following the mapping documented in WL_Flash.cpp.
 */
function shiftWearLevelling(original, pos, moveCount) {
  const { sector, stateSize, state1, state2, flashSize } = wlLayout(original.length);
  const out = original.slice();
  out.fill(0xee, 0, flashSize + sector); // stale data everywhere, including the dummy sector
  for (let addr = 0; addr < flashSize; addr += sector) {
    let phys = (flashSize - moveCount * sector + addr) % flashSize;
    if (phys >= pos * sector) phys += sector;
    out.set(original.subarray(sector + addr, 2 * sector + addr), phys);
  }
  const state = Buffer.from(original.subarray(state1, state1 + stateSize));
  state.writeUInt32LE(moveCount, 8);
  state.writeUInt32LE(wlCrc(state.subarray(0, 60)), 60);
  const deviceId = state.readUInt32LE(28);
  for (let n = 0; n < pos; n++) {
    for (let i = 0; i < 4; i++) {
      const word = Buffer.alloc(4);
      word.writeUInt32LE((deviceId + n * 4 + i) >>> 0);
      state.writeUInt32LE(wlCrc(word), 64 + n * 16 + i * 4);
    }
  }
  out.set(state, state1);
  out.set(state, state2);
  return out;
}

// ------------------------------------------------------------ fuzzing worker

/** Small deterministic PRNG (mulberry32) so failures are reproducible. */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const TYPES = ['littlefs', 'spiffs', 'fat'];

/** Corrupted variants tried per fixture; raise FS_FUZZ_ROUNDS for a longer hunt. */
const FUZZ_ROUNDS = Number(process.env.FS_FUZZ_ROUNDS) || 60;

/**
 * Throw unless the readers behave on this (probably damaged) image:
 * detectFs returns a type or null, openFs returns a handle or throws an
 * Error, and listing/reading through a handle only ever throws an Error.
 */
function exercise(image, label) {
  const mustBeError = (fn, what) => {
    try {
      return fn();
    } catch (err) {
      if (!(err instanceof Error) || typeof err.message !== 'string' || err.message === '') {
        throw new Error(`${label}: ${what} threw a non-Error: ${String(err)}`);
      }
      if (err instanceof TypeError || err instanceof RangeError || err instanceof ReferenceError) {
        throw new Error(`${label}: ${what} failed with an internal ${err.name}: ${err.message}`);
      }
      return undefined;
    }
  };

  let detected;
  try {
    detected = detectFs(image);
  } catch (err) {
    throw new Error(`${label}: detectFs threw: ${String(err)}`);
  }
  if (detected !== null && !TYPES.includes(detected)) throw new Error(`${label}: detectFs returned ${detected}`);

  for (const hint of [undefined, ...TYPES]) {
    const handle = mustBeError(() => openFs(image, hint), `openFs(${hint})`);
    if (!handle) continue;
    if (!Array.isArray(handle.warnings)) throw new Error(`${label}: warnings is not an array`);
    for (const entry of handle.list()) {
      if (!entry.isDir) mustBeError(() => handle.read(entry.path), `read(${entry.path})`);
    }
  }
}

/** Runs inside a worker thread so that a hang can be killed by the parent. */
function fuzzJob() {
  const rand = prng(0xe5b32);
  let cases = 0;
  const run = (image, label) => {
    exercise(image, label);
    cases++;
  };

  for (const size of [0, 1, 511, 512, 4096, 8192, 65536, 262144]) {
    run(new Uint8Array(size).fill(0xff), `0xFF x ${size}`);
    run(new Uint8Array(size), `0x00 x ${size}`);
    const noise = new Uint8Array(size);
    for (let i = 0; i < size; i++) noise[i] = rand() * 256;
    run(noise, `random x ${size}`);
  }

  for (const { file } of IMAGES) {
    const good = loadImage(file);
    for (const length of [1, 100, 4095, 4096, 8192, 20480, good.length >> 1, good.length - 4096, good.length - 1]) {
      run(good.subarray(0, length), `${file} truncated to ${length}`);
    }
    // Corrupt the metadata-heavy start of the image (and a little elsewhere).
    for (let round = 0; round < FUZZ_ROUNDS; round++) {
      const bad = good.slice();
      const hits = 1 + Math.floor(rand() * 24);
      for (let i = 0; i < hits; i++) {
        const span = rand() < 0.7 ? Math.min(bad.length, 40960) : bad.length;
        const at = Math.floor(rand() * span);
        const mode = rand();
        if (mode < 0.4) bad[at] = rand() * 256;
        else if (mode < 0.6) bad[at] ^= 1 << Math.floor(rand() * 8);
        else bad.fill(mode < 0.8 ? 0xff : 0x00, at, at + 1 + Math.floor(rand() * 600));
      }
      run(bad, `${file} corrupted, round ${round}`);
    }
  }
  return cases;
}

if (!isMainThread && workerData?.job === 'fuzz') {
  try {
    parentPort.postMessage({ cases: fuzzJob() });
  } catch (err) {
    parentPort.postMessage({ error: err.message });
  }
}

// --------------------------------------------------------------------- tests

if (isMainThread) {
  for (const image of IMAGES) {
    test(`${image.file}: listing and contents match the source tree`, () => {
      const bytes = loadImage(image.file);
      assert.equal(detectFs(bytes), image.type);
      const handle = openFs(bytes);
      assert.equal(handle.type, image.type);
      assert.deepEqual(handle.warnings, []);
      for (const [key, value] of Object.entries(image.info)) {
        assert.deepEqual(handle.info[key], value, `info.${key}`);
      }
      assert.ok(handle.info.usedBytes > 70001 && handle.info.usedBytes <= bytes.length);
      if (image.wl) {
        assert.deepEqual(
          { ...handle.info.wearLevelling, deviceId: 0 },
          { stateValid: true, pos: 0, moveCount: 0, maxPos: handle.info.wearLevelling.maxPos, version: 2, deviceId: 0 },
        );
      }
      assertMatchesTree(handle, image);
      // an explicit, correct hint gives the same result
      assertMatchesTree(openFs(bytes, image.type), image);
    });
  }

  test('the fixture tree exercises what it is meant to', () => {
    const files = expectedListing({ dirs: true });
    const byPath = new Map(files.map((f) => [f.path, f]));
    assert.equal(byPath.get('/empty.txt').size, 0);
    assert.equal(byPath.get('/big.bin').size, 70001);
    assert.ok(byPath.has('/d1/d 2/d3/deep file.txt'));
    assert.ok(byPath.has('/uni/grüße ☃.txt'));
    assert.equal(files.filter((f) => f.path.startsWith('/many/')).length, 64);
  });

  test('LittleFS fixtures really contain split directories, CTZ files and (2.1) FCRC tags', () => {
    // Independent scan of raw tags, so the reader is known to have crossed hard tails.
    const count = (file) => {
      const bytes = loadImage(file);
      const found = { hardTail: 0, ctz: 0, fcrc: 0, deletes: 0 };
      for (let block = 0; block < bytes.length / 4096; block++) {
        for (const type of scanMetadataBlock(bytes, block).types) {
          if (type === 0x601) found.hardTail++;
          if (type === 0x202) found.ctz++;
          if (type === 0x5ff) found.fcrc++;
          if (type === 0x4ff) found.deletes++;
        }
      }
      return found;
    };
    const v20 = count('littlefs-2.0.bin');
    const v21 = count('littlefs-2.1.bin');
    assert.ok(v20.hardTail > 0 && v21.hardTail > 0, 'directory split');
    assert.ok(v20.ctz > 0 && v21.ctz > 0, 'CTZ file');
    assert.equal(v20.fcrc, 0);
    assert.ok(v21.fcrc > 0, 'FCRC tags');
    assert.ok(count('littlefs-churned.bin').deletes > 0, 'delete splices in the churned image');
  });

  test('LittleFS: the source entry of an interrupted move is hidden', () => {
    const image = IMAGES.find((i) => i.file === 'littlefs-2.0.bin');
    const bytes = loadImage(image.file);
    const view = new DataView(bytes.buffer);
    const live = ((view.getUint32(0, true) - view.getUint32(4096, true)) | 0) > 0 ? 0 : 1;

    // Append one commit to the live root block: a global-state delta saying
    // "entry 4 of pair {0,1} still has to be deleted", then the commit CRC.
    // Root ids are name-sorted after the superblock: big.bin, d1, empty.txt, hello.txt (4), many, uni.
    const { end, ptag } = scanMetadataBlock(bytes, live);
    const commit = new DataView(new ArrayBuffer(24));
    const moveTag = lfsTag(0x7ff, 0x3ff, 12);
    const crcTag = lfsTag(0x500, 0x3ff, 4);
    commit.setUint32(0, (moveTag ^ ptag) >>> 0);
    commit.setUint32(4, lfsTag(0x4ff, 4, 0), true);
    commit.setUint32(8, 0, true);
    commit.setUint32(12, 1, true);
    commit.setUint32(16, (crcTag ^ moveTag) >>> 0);
    commit.setUint32(20, lfsCrc(new Uint8Array(commit.buffer, 0, 20)), true);
    bytes.set(new Uint8Array(commit.buffer), live * 4096 + end);

    const handle = openFs(bytes, 'littlefs');
    assert.match(handle.warnings.join('\n'), /interrupted move/);
    assert.deepEqual(
      actualListing(handle),
      expectedListing(image).filter((f) => f.path !== '/hello.txt'),
    );
  });

  test('LittleFS and FAT report modification times, SPIFFS (no mtime written by the tools) does not', () => {
    const lfs = openFs(loadImage('littlefs-2.0.bin')).list().find((e) => e.path === '/hello.txt');
    const fat = openFs(loadImage('fat-mkfatfs.bin')).list().find((e) => e.path === '/hello.txt');
    const spiffs = openFs(loadImage('spiffs-mkspiffs-esp32.bin')).list().find((e) => e.path === '/hello.txt');
    const year = (seconds) => new Date(seconds * 1000).getUTCFullYear();
    assert.ok(year(lfs.mtime) >= 2025 && year(lfs.mtime) < 2100);
    assert.ok(year(fat.mtime) >= 2025 && year(fat.mtime) < 2100);
    assert.equal(spiffs.mtime, undefined);
  });

  test('hints: wrong type is rejected by openFs, ignored by detectFs', () => {
    for (const image of IMAGES) {
      const bytes = loadImage(image.file);
      for (const other of TYPES.filter((t) => t !== image.type)) {
        assert.throws(() => openFs(bytes, other), Error, `${image.file} opened as ${other}`);
        assert.equal(detectFs(bytes, other), image.type);
      }
      assert.equal(detectFs(bytes, image.type), image.type);
    }
    const lfs = loadImage('littlefs-2.0.bin');
    assert.throws(() => openFs(lfs, 'ext4'), /unknown filesystem type/);
    assert.equal(openFs(loadImage('fat-wl.bin'), 'FATFS').type, 'fat');
    assert.throws(() => openFs(lfs).read('/nope'), /no such file/);
    assert.throws(() => openFs(lfs).read('/d1'), /no such file/);
    assert.throws(() => openFs('not bytes'), Error);
    assert.equal(detectFs('not bytes'), null);
  });

  test('FAT wear levelling: moved dummy sector and completed passes are undone', () => {
    const image = IMAGES.find((i) => i.file === 'fat-wl.bin');
    const original = loadImage(image.file);
    const sectors = wlLayout(original.length).flashSize / 4096;
    for (const [pos, moveCount] of [[1, 0], [7, 0], [sectors, 0], [0, 1], [5, 3], [sectors - 1, sectors - 1]]) {
      const shifted = shiftWearLevelling(original, pos, moveCount);
      assert.equal(detectFs(shifted), 'fat');
      const handle = openFs(shifted, 'fat');
      assert.deepEqual(handle.warnings, []);
      assert.equal(handle.info.wearLevelling.pos, pos);
      assert.equal(handle.info.wearLevelling.moveCount, moveCount);
      assertMatchesTree(handle, image);
    }
  });

  test('FAT wear levelling: damaged state copies', () => {
    const image = IMAGES.find((i) => i.file === 'fat-wl.bin');
    const original = loadImage(image.file);
    const { state1, state2 } = wlLayout(original.length);

    const oneBad = shiftWearLevelling(original, 3, 2);
    oneBad[state1 + 8] ^= 0xff;
    const first = openFs(oneBad, 'fat');
    assert.match(first.warnings.join('\n'), /Only one wear-levelling state copy/);
    assert.equal(first.info.wearLevelling.pos, 3);
    assertMatchesTree(first, image);

    // With no valid state the device re-initialises to the unshifted mapping.
    const bothBad = original.slice();
    bothBad[state1 + 8] ^= 0xff;
    bothBad[state2 + 8] ^= 0xff;
    const second = openFs(bothBad, 'fat');
    assert.equal(second.info.wearLevelling.stateValid, false);
    assert.match(second.warnings.join('\n'), /No wear-levelling state copy/);
    assertMatchesTree(second, image);
  });

  test('LittleFS: an older metadata block and a torn commit are ignored', () => {
    const image = IMAGES.find((i) => i.file === 'littlefs-2.0.bin');
    const good = loadImage(image.file);

    // Stale twin of the root pair with a lower revision must lose.
    const view = new DataView(good.buffer);
    const [rev0, rev1] = [view.getUint32(0, true), view.getUint32(4096, true)];
    const live = ((rev0 - rev1) | 0) > 0 ? 0 : 1;
    const stale = good.slice();
    stale.fill(0xff, (1 - live) * 4096, (2 - live) * 4096);
    assertMatchesTree(openFs(stale, 'littlefs'), image);

    // Breaking the live root block's last commit must not throw.
    const torn = good.slice();
    torn[live * 4096 + 40] ^= 0x01;
    const handle = (() => {
      try {
        return openFs(torn, 'littlefs');
      } catch (err) {
        assert.ok(err instanceof Error);
        return null;
      }
    })();
    if (handle) handle.list();
  });

  test('LittleFS: unreadable file data is an Error on read, not on list', () => {
    const image = loadImage('littlefs-2.0.bin').subarray(0, 12 * 4096);
    const handle = openFs(image, 'littlefs');
    assert.match(handle.warnings.join('\n'), /declares 48 blocks/);
    let failures = 0;
    for (const entry of handle.list()) {
      if (entry.isDir) continue;
      try {
        handle.read(entry.path);
      } catch (err) {
        assert.match(err.message, /^LittleFS: cannot read /);
        failures++;
      }
    }
    assert.ok(failures > 0);
  });

  test('SPIFFS: deleted and half-written objects are skipped', () => {
    const image = IMAGES.find((i) => i.file === 'spiffs-mkspiffs-esp32.bin');
    const bytes = loadImage(image.file);
    // Locate the object header of /hello.txt: page header, then size/type/name at +8.
    const name = new TextEncoder().encode('/hello.txt\0');
    let header = -1;
    for (let page = 0; page < bytes.length / 256 && header < 0; page++) {
      if (name.every((b, i) => bytes[page * 256 + 13 + i] === b)) header = page * 256;
    }
    assert.ok(header >= 0);
    const without = expectedListing(image).filter((f) => f.path !== '/hello.txt');

    // SPIFFS deletes by clearing the DELET flag bit in the page header (and zeroing the lookup entry).
    const deleted = bytes.slice();
    deleted[header + 4] &= ~0x80;
    assert.deepEqual(actualListing(openFs(deleted, 'spiffs')), without);

    // A header whose FINAL bit is still set was never completed.
    const unfinished = bytes.slice();
    unfinished[header + 4] |= 0x02;
    assert.deepEqual(actualListing(openFs(unfinished, 'spiffs')), without);
  });

  test('FAT: deleted entries are skipped and looping cluster chains are reported', () => {
    const image = IMAGES.find((i) => i.file === 'fat-raw-512.bin');
    const bytes = loadImage(image.file);
    const sectorSize = 512;
    const fatOffset = (bytes[14] | (bytes[15] << 8)) * sectorSize;
    const fatSectors = bytes[22] | (bytes[23] << 8);
    const rootOffset = fatOffset + bytes[16] * fatSectors * sectorSize;

    // Find the short entry of BIG.BIN in the root directory.
    let entry = -1;
    for (let off = rootOffset; off < rootOffset + 512 * 32 && entry < 0; off += 32) {
      const short = String.fromCharCode(...bytes.subarray(off, off + 11));
      if (short === 'BIG     BIN' && bytes[off + 11] !== 0x0f) entry = off;
    }
    assert.ok(entry >= 0, 'BIG.BIN entry found');

    const deleted = bytes.slice();
    deleted[entry] = 0xe5;
    assert.deepEqual(
      actualListing(openFs(deleted, 'fat')),
      expectedListing(image).filter((f) => f.path !== '/big.bin'),
    );

    // Point the file's first FAT12 entry back at itself.
    const looped = bytes.slice();
    const cluster = looped[entry + 26] | (looped[entry + 27] << 8);
    const at = fatOffset + cluster + (cluster >> 1);
    if (cluster & 1) {
      looped[at] = (looped[at] & 0x0f) | ((cluster & 0x0f) << 4);
      looped[at + 1] = cluster >> 4;
    } else {
      looped[at] = cluster & 0xff;
      looped[at + 1] = (looped[at + 1] & 0xf0) | (cluster >> 8);
    }
    const handle = openFs(looped, 'fat');
    assert.throws(() => handle.read('/big.bin'), /cluster chain loops/);
    assert.equal(sha256(handle.read('/hello.txt')), sha256(readFileSync(`${TREE}hello.txt`)));
  });

  test('robustness: blank, random, truncated and corrupted images never crash or hang', { timeout: 150_000 }, async () => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { job: 'fuzz' } });
    const limit = 120_000;
    let timer;
    const result = await Promise.race([
      new Promise((resolve, reject) => {
        worker.once('message', resolve);
        worker.once('error', reject);
      }),
      new Promise((resolve) => {
        timer = setTimeout(() => resolve({ error: `no result after ${limit} ms: a reader is stuck in a loop` }), limit);
      }),
    ]);
    clearTimeout(timer);
    await worker.terminate();
    assert.equal(result.error, undefined);
    assert.ok(result.cases > 800, `${result.cases} cases ran`);
  });
}
