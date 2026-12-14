// Tests for src/lib/nvs.js. Run: node --test test/nvs.test.mjs
//
// Ground truth is in test/fixtures/nvs/: partition images built by Espressif's
// nvs_partition_gen.py (taken from the ESP-IDF tree, see regenerate.sh there)
// together with the CSV each one was built from.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { parseNvs, generateNvs, validateEntry, nvsTypes, crc32 } from '../src/lib/nvs.js';

const PAGE = 4096;
const FIXTURES = new URL('./fixtures/nvs/', import.meta.url);

const fixtureBytes = (name) => new Uint8Array(readFileSync(new URL(name, FIXTURES)));
const fixtureText = (name) => readFileSync(new URL(name, FIXTURES), 'utf8');
const hexToBytes = (hex) => new Uint8Array(Buffer.from(hex.trim(), 'hex'));
const base64ToBytes = (text) => new Uint8Array(Buffer.from(text.trim(), 'base64'));

// ------------------------------------------------- generator CSV -> entries

/** Minimal RFC 4180 reader: quoted fields may contain commas and newlines. */
function csvRows(text) {
  const rows = [[]];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') field += text[++i];
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',' || ch === '\n') {
      rows.at(-1).push(field);
      field = '';
      if (ch === '\n') rows.push([]);
    } else if (ch !== '\r') {
      field += ch;
    }
  }
  rows.at(-1).push(field);
  return rows.filter((row) => row.length === 4 && !row[0].startsWith('#'));
}

function csvValue(kind, encoding, raw) {
  const fromFile = kind === 'file';
  if (encoding === 'binary') return fixtureBytes(raw);
  const text = fromFile ? fixtureText(raw) : raw;
  if (encoding === 'string') return text;
  if (encoding === 'hex2bin') return hexToBytes(text);
  if (encoding === 'base64') return base64ToBytes(text);
  return encoding.endsWith('64') ? BigInt(text) : Number(text);
}

/** Entries that nvs_partition_gen.py would store for a fixture CSV. */
function entriesFromCsv(name) {
  const entries = [];
  let namespace = null;
  for (const [key, kind, encoding, raw] of csvRows(fixtureText(name)).slice(1)) {
    if (kind === 'namespace') {
      namespace = key;
      continue;
    }
    const value = csvValue(kind, encoding, raw);
    const type = value instanceof Uint8Array ? 'blob' : encoding;
    entries.push({ namespace, key, type, value });
  }
  return entries;
}

// ------------------------------------------------------------ image helpers

const pageOf = (image, index) => image.subarray(index * PAGE, (index + 1) * PAGE);

/** Rewrite a page's sequence number and state, keeping the header CRC valid. */
function restampPage(page, seq, state = 0xfffffffe) {
  const view = new DataView(page.buffer, page.byteOffset, PAGE);
  view.setUint32(0, state, true);
  view.setUint32(4, seq, true);
  view.setUint32(28, crc32(page.subarray(4, 28)), true);
}

/** Mark entry `index` of a page erased (bitmap bits 00), as IDF does on delete. */
function eraseEntry(page, index) {
  page[32 + (index >> 2)] &= ~(0b11 << ((index & 3) * 2));
}

function concatPages(...pages) {
  const image = new Uint8Array(pages.length * PAGE).fill(0xff);
  pages.forEach((page, index) => image.set(page, index * PAGE));
  return image;
}

function seededBytes(length, seed) {
  const bytes = new Uint8Array(length);
  let state = seed >>> 0;
  for (let i = 0; i < length; i++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[i] = state >>> 24;
  }
  return bytes;
}

const single = (key, value, type = 'u8', namespace = 'ns') => ({ namespace, key, type, value });

// ------------------------------------------------------------------- crc32

test('crc32 matches the standard check value and the IDF seed convention', () => {
  const digits = new TextEncoder().encode('123456789');
  assert.equal(crc32(digits, 0), 0xcbf43926);
  const page = pageOf(fixtureBytes('basic.bin'), 0);
  const stored = new DataView(page.buffer).getUint32(28, true);
  assert.equal(crc32(page.subarray(4, 28)), stored);
  assert.equal(crc32(page.subarray(10, 28), crc32(page.subarray(4, 10))), stored, 'chaining');
});

// -------------------------------------- parsing images from the real generator

for (const name of ['basic', 'two_namespaces', 'multipage_blob', 'legacy_blob']) {
  test(`parseNvs reads generator image ${name}.bin exactly as ${name}.csv describes`, () => {
    const expected = entriesFromCsv(`${name}.csv`);
    assert.ok(expected.length > 0);
    const { entries, warnings } = parseNvs(fixtureBytes(`${name}.bin`));
    assert.deepEqual(warnings, []);
    assert.deepEqual(entries, expected);
  });
}

test('fixture CSVs cover strings, both blob formats and a multi-page blob', () => {
  const types = (name) => new Set(entriesFromCsv(`${name}.csv`).map((entry) => entry.type));
  assert.deepEqual(types('basic'), new Set(['u8', 'i8', 'u16', 'u32', 'i32', 'string']));
  assert.ok(types('two_namespaces').has('i16'));
  const big = entriesFromCsv('multipage_blob.csv').find((entry) => entry.key === 'binFileKey');
  assert.equal(big.value.length, 5120);
  // legacy_blob.bin stores blobs as type 0x41, multipage_blob.bin as 0x42 + 0x48
  assert.equal(pageOf(fixtureBytes('legacy_blob.bin'), 0)[64 + 8 * 32 + 1], 0x41);
  assert.equal(pageOf(fixtureBytes('multipage_blob.bin'), 0)[64 + 8 * 32 + 1], 0x42);
});

test('parseNvs reports page state, sequence, version and entry counts', () => {
  const { pages } = parseNvs(fixtureBytes('basic.bin'));
  assert.equal(pages.length, 6);
  assert.deepEqual(pages[0], {
    index: 0, state: 'full', seq: 0, version: 0xfe, headerCrcOk: true, used: 14, erased: 0, free: 112,
  });
  assert.deepEqual(pages[4], {
    index: 4, state: 'full', seq: 4, version: 0xfe, headerCrcOk: true, used: 0, erased: 0, free: 126,
  });
  assert.deepEqual(pages[5], {
    index: 5, state: 'uninitialized', seq: null, version: null, headerCrcOk: false, used: 0, erased: 0, free: 126,
  });

  const old = parseNvs(fixtureBytes('multipage_blob.bin')).pages;
  assert.deepEqual(old.map((page) => [page.state, page.seq, page.version]), [
    ['active', 0, 0xff],
    ['active', 1, 0xff],
  ]);
  assert.equal(old[0].used, 126);
});

test('parseNvs flags an NVS-encrypted partition instead of returning garbage', () => {
  const { entries, pages, warnings } = parseNvs(fixtureBytes('encrypted.bin'));
  assert.deepEqual(entries, []);
  assert.ok(pages.every((page) => page.headerCrcOk), 'encrypted NVS keeps plain page headers');
  assert.match(warnings[0], /probably NVS-encrypted/);
  assert.ok(warnings.length <= 22, 'per-entry warnings are capped');
  assert.match(warnings.at(-1), /further warning/);
});

// ----------------------------------- generator output vs nvs_partition_gen.py

for (const name of ['basic', 'two_namespaces']) {
  test(`generateNvs is byte-identical to nvs_partition_gen.py for ${name}.csv`, () => {
    const reference = fixtureBytes(`${name}.bin`);
    const image = generateNvs(entriesFromCsv(`${name}.csv`), reference.length);
    assert.equal(Buffer.compare(image, reference), 0);
  });
}

test('generateNvs lays out multi-page blobs like nvs_partition_gen.py', () => {
  // multipage_blob.bin comes from an older generator release that stamped
  // version byte 0xFF and left every page ACTIVE, and IDF ships it cut to its
  // two used pages. So the 32-byte page headers legitimately differ; the entry
  // bitmap and all 126 entries of both pages must be identical.
  const reference = fixtureBytes('multipage_blob.bin');
  const image = generateNvs(entriesFromCsv('multipage_blob.csv'), 0x3000);
  for (const index of [0, 1]) {
    const ours = pageOf(image, index);
    const theirs = pageOf(reference, index);
    assert.equal(Buffer.compare(ours.subarray(32), theirs.subarray(32)), 0, `page ${index} body`);
    assert.deepEqual([...ours.subarray(4, 8)], [...theirs.subarray(4, 8)], `page ${index} sequence number`);
  }
  assert.ok(pageOf(image, 2).every((byte) => byte === 0xff), 'reserved page stays erased');
});

// --------------------------------------------------------------- round trip

function roundTripEntries() {
  const text4000 = 'x'.repeat(3999); // 4000 bytes with the terminating NUL
  const entries = [
    single('u8min', 0, 'u8', 'limits'),
    single('u8max', 255, 'u8', 'limits'),
    single('i8min', -128, 'i8', 'limits'),
    single('i8max', 127, 'i8', 'limits'),
    single('u16max', 65535, 'u16', 'limits'),
    single('i16min', -32768, 'i16', 'limits'),
    single('i16max', 32767, 'i16', 'limits'),
    single('u32max', 4294967295, 'u32', 'limits'),
    single('i32min', -2147483648, 'i32', 'limits'),
    single('i32max', 2147483647, 'i32', 'limits'),
    single('u64zero', 0n, 'u64', 'limits'),
    single('u64max', 18446744073709551615n, 'u64', 'limits'),
    single('i64min', -9223372036854775808n, 'i64', 'limits'),
    single('i64max', 9223372036854775807n, 'i64', 'limits'),
    single('empty', '', 'string', 'text'),
    single('short', 'hello', 'string', 'text'),
    single('exact32', 'a'.repeat(31), 'string', 'text'),
    single('unicode', 'zażółć gęślą jaźń ✓', 'string', 'text'),
    single('fifteen_chars__', 'max key length', 'string', 'namespace_15ch_'),
    single('max', text4000, 'string', 'text'),
    single('none', new Uint8Array(0), 'blob', 'blobs'),
    single('one', Uint8Array.of(0), 'blob', 'blobs'),
    single('exact32', seededBytes(32, 1), 'blob', 'blobs'),
    single('multipage', seededBytes(9000, 2), 'blob', 'blobs'),
  ];
  for (let i = 0; i < 400; i++) entries.push(single(`key${i}`, i * 1000, 'u32', `spill${i % 3}`));
  entries.push(single('after', seededBytes(4000, 3), 'blob', 'blobs'));
  entries.push(single('last', 'interleaved namespaces keep their order', 'string', 'text'));
  return entries;
}

test('parseNvs(generateNvs(x)) returns x for every type, across pages and namespaces', () => {
  const entries = roundTripEntries();
  const image = generateNvs(entries, 0x10000);
  assert.equal(image.length, 0x10000);
  const parsed = parseNvs(image);
  assert.deepEqual(parsed.warnings, []);
  assert.deepEqual(parsed.entries, entries);

  const states = parsed.pages.map((page) => page.state);
  assert.deepEqual(states, [...Array(15).fill('full'), 'uninitialized']);
  assert.ok(parsed.pages.filter((page) => page.used > 0).length >= 6, 'data spans several pages');
  assert.deepEqual(parsed.pages.slice(0, 15).map((page) => page.seq), [...Array(15).keys()]);
});

test('generateNvs accepts numbers for 64-bit types and BigInt for small ones', () => {
  const image = generateNvs([single('a', 5, 'u64'), single('b', -1n, 'i8')], 0x3000);
  assert.deepEqual(parseNvs(image).entries, [single('a', 5n, 'u64'), single('b', -1, 'i8')]);
});

test('generateNvs fills the smallest partition right up to its two usable pages', () => {
  // 2 pages x 126 entries = 1 namespace entry + 251 single-entry values.
  const entries = Array.from({ length: 251 }, (_, i) => single(`k${i}`, i % 256));
  const { pages, entries: parsed } = parseNvs(generateNvs(entries, 0x3000));
  assert.deepEqual(parsed, entries);
  assert.deepEqual(pages.map((page) => page.free), [0, 0, 126]);
  entries.push(single('one_too_many', 1));
  assert.throws(() => generateNvs(entries, 0x3000), /does not fit/);
});

// ------------------------------------------- erased entries and page ordering

test('parseNvs ignores erased entries', () => {
  const image = generateNvs([single('keep', 1), single('gone', 2), single('text', 'bye', 'string')], 0x3000);
  eraseEntry(pageOf(image, 0), 2); // entry 0 is the namespace, 1 = keep, 2 = gone
  eraseEntry(pageOf(image, 0), 3); // string header
  eraseEntry(pageOf(image, 0), 4); // string data
  const { entries, pages, warnings } = parseNvs(image);
  assert.deepEqual(entries, [single('keep', 1)]);
  assert.deepEqual(warnings, []);
  assert.deepEqual([pages[0].used, pages[0].erased, pages[0].free], [2, 3, 121]);
});

test('parseNvs lets the page with the higher sequence number win, wherever it sits', () => {
  const older = pageOf(generateNvs([single('x', 1), single('only_old', 7)], 0x3000), 0);
  const newer = pageOf(generateNvs([single('x', 2, 'u16')], 0x3000), 0);
  restampPage(older, 5, 0xfffffffc);
  restampPage(newer, 6);
  const expected = [single('only_old', 7), single('x', 2, 'u16')];
  const blank = new Uint8Array(PAGE).fill(0xff);
  assert.deepEqual(parseNvs(concatPages(older, newer, blank)).entries, expected);
  assert.deepEqual(parseNvs(concatPages(newer, blank, older)).entries, expected);
});

test('parseNvs lets the later entry win inside one page', () => {
  const first = pageOf(generateNvs([single('x', 1)], 0x3000), 0);
  const second = pageOf(generateNvs([single('x', 2)], 0x3000), 0);
  first.set(second.subarray(64 + 32, 64 + 64), 64 + 64); // append x=2 as entry 2
  first[32] &= ~(1 << 4); // mark entry 2 written
  assert.deepEqual(parseNvs(concatPages(first)).entries, [single('x', 2)]);
});

// ------------------------------------------------------------------ damage

test('parseNvs skips an entry with a bad CRC and keeps the rest', () => {
  const image = generateNvs([single('a', 1), single('b', 2), single('c', 3)], 0x3000);
  image[64 + 2 * 32 + 24] ^= 0xff; // value byte of "b"
  const { entries, warnings } = parseNvs(image);
  assert.deepEqual(entries, [single('a', 1), single('c', 3)]);
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /page 0 entry 2: entry CRC mismatch/);
});

test('parseNvs skips a string whose data CRC is wrong', () => {
  const image = generateNvs([single('s', 'payload', 'string'), single('n', 9)], 0x3000);
  image[64 + 2 * 32] ^= 0x01; // first data byte of "s"
  const { entries, warnings } = parseNvs(image);
  assert.deepEqual(entries, [single('n', 9)]);
  assert.match(warnings[0], /"s"\): data CRC mismatch/);
});

test('parseNvs drops a blob with a missing chunk and reports it', () => {
  const image = generateNvs([single('big', seededBytes(9000, 4), 'blob'), single('n', 9)], 0x6000);
  eraseEntry(pageOf(image, 1), 0); // header of the second chunk
  const { entries, warnings } = parseNvs(image);
  assert.deepEqual(entries, [single('n', 9)]);
  assert.ok(warnings.some((warning) => /blob "big": chunks are missing/.test(warning)));
  assert.ok(warnings.some((warning) => /without a matching blob index/.test(warning)));
});

test('parseNvs treats a page with a bad header CRC as corrupt', () => {
  const image = generateNvs([single('a', 1)], 0x3000);
  image[5] ^= 0x01;
  const { entries, pages, warnings } = parseNvs(image);
  assert.deepEqual(entries, []);
  assert.deepEqual([pages[0].state, pages[0].headerCrcOk, pages[0].seq], ['corrupt', false, null]);
  assert.ok(warnings.some((warning) => /page 0: the header CRC does not match; its entries were not read/.test(warning)), warnings.join('\n'));
});

test('parseNvs always warns about a page it could not read, so a rewrite is not offered', () => {
  // 130 keys fill page 0 (namespace + 125 keys) and put 5 keys on page 1
  const keys = Array.from({ length: 130 }, (_, i) => single('k' + i, i % 200));
  const damage = [
    ['header CRC', (page) => { page[5] ^= 0x01; }, /page 1: the header CRC does not match/],
    ['state marked corrupt', (page) => restampPage(page, 1, 0xfffffff0), /page 1: page state 0xfffffff0/],
    ['unknown state', (page) => restampPage(page, 1, 0x12345678), /page 1: page state 0x12345678/],
    ['erased header over live data', (page) => page.fill(0xff, 0, 32), /page 1: the header is erased but the page still holds data/],
  ];
  for (const [what, hurt, expected] of damage) {
    const image = generateNvs(keys, 0x4000);
    assert.equal(parseNvs(image).entries.length, 130);
    hurt(pageOf(image, 1));
    const { entries, pages, warnings } = parseNvs(image);
    assert.equal(entries.length, 125, what);
    assert.equal(pages[1].state, 'corrupt', what);
    assert.ok(warnings.some((warning) => expected.test(warning)), `${what}: ${warnings.join(' | ')}`);
  }
});

test('parseNvs warns when a key is not valid UTF-8', () => {
  const image = generateNvs([single('bad', 1)], 0x3000);
  const entry = pageOf(image, 0).subarray(64 + 32, 64 + 64); // entry 0 is the namespace table
  entry[8] = 0xff;
  const crc = crc32(entry.subarray(8), crc32(entry.subarray(0, 4)));
  new DataView(entry.buffer, entry.byteOffset, 32).setUint32(4, crc, true);
  const { entries, warnings } = parseNvs(image);
  assert.equal(entries.length, 1);
  assert.ok(entries[0].key.includes('\uFFFD'));
  assert.ok(warnings.some((w) => /page 0 entry 1: key is not valid UTF-8/.test(w)), warnings.join('\n'));
});

test('parseNvs skips keys of a namespace index that is not in the table', () => {
  const image = generateNvs([single('a', 1)], 0x3000);
  eraseEntry(pageOf(image, 0), 0);
  const { entries, warnings } = parseNvs(image);
  assert.deepEqual(entries, []);
  assert.match(warnings[0], /unknown namespace index 1/);
});

// ------------------------------------------------------- garbage robustness

test('parseNvs returns nothing and no warning for an erased partition', () => {
  const { entries, pages, warnings } = parseNvs(new Uint8Array(0x6000).fill(0xff));
  assert.deepEqual(entries, []);
  assert.deepEqual(warnings, []);
  assert.ok(pages.length === 6 && pages.every((page) => page.state === 'uninitialized'));
});

test('parseNvs survives a zero-length image and non-Uint8Array input', () => {
  assert.deepEqual(parseNvs(new Uint8Array(0)), { entries: [], pages: [], warnings: ['Image is empty (0 bytes).'] });
  for (const bad of [undefined, null, 'text', [1, 2, 3], new ArrayBuffer(8)]) {
    const result = parseNvs(bad);
    assert.deepEqual(result.entries, []);
    assert.match(result.warnings[0], /Uint8Array/);
  }
});

test('parseNvs reads the whole pages of a truncated image and says it was truncated', () => {
  const full = fixtureBytes('basic.bin');
  const { entries, pages, warnings } = parseNvs(full.subarray(0, PAGE + 1000));
  assert.deepEqual(entries, entriesFromCsv('basic.csv'));
  assert.equal(pages.length, 1);
  assert.match(warnings[0], /last 1000 byte\(s\) were ignored/);

  const partial = parseNvs(full.subarray(0, 300));
  assert.deepEqual(partial.entries, []);
  assert.equal(partial.pages.length, 0);
  assert.match(partial.warnings.join('\n'), /not an NVS partition/);
});

test('parseNvs says so when random bytes are not an NVS partition', () => {
  for (const [seed, length] of [[1, 0x6000], [2, PAGE], [3, 12345], [4, 31], [5, 1]]) {
    const { entries, warnings } = parseNvs(seededBytes(length, seed));
    assert.deepEqual(entries, []);
    assert.match(warnings.join('\n'), /not an NVS partition, or it is encrypted/);
  }
});

test('parseNvs never throws on corrupted but plausible images', () => {
  const sources = [fixtureBytes('multipage_blob.bin'), generateNvs(roundTripEntries(), 0x10000)];
  let state = 99;
  const random = (limit) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0;
    return (state >>> 8) % limit;
  };
  for (const source of sources) {
    for (let round = 0; round < 300; round++) {
      const image = source.slice();
      for (let n = 0; n <= round % 40; n++) image[random(image.length)] = random(256);
      const result = parseNvs(image);
      assert.ok(Array.isArray(result.entries) && Array.isArray(result.warnings));
      assert.ok(result.warnings.length <= 30);
    }
  }
});

test('parseNvs stays in bounds when every entry claims the maximum span', () => {
  // Valid headers and bitmap, entries with correct CRCs but spans that would
  // run off the page if they were trusted.
  const image = generateNvs([single('a', 'x'.repeat(200), 'string')], 0x3000);
  const page = pageOf(image, 0);
  page.fill(0xaa, 32, 64); // every entry marked written
  for (let index = 1; index < 126; index++) {
    const entry = page.subarray(64 + index * 32, 96 + index * 32);
    entry.set([1, 0x42, 126, 0]);
    entry.fill(0x41, 8, 23);
    entry[23] = 0;
    new DataView(entry.buffer, entry.byteOffset, 32).setUint16(24, 4000, true);
    const crc = crc32(entry.subarray(8), crc32(entry.subarray(0, 4)));
    new DataView(entry.buffer, entry.byteOffset, 32).setUint32(4, crc, true);
  }
  const { entries, warnings } = parseNvs(image);
  assert.deepEqual(entries, []);
  assert.ok(warnings.length > 0);
});

// --------------------------------------------------------------- generator errors

test('generateNvs rejects invalid partition sizes', () => {
  for (const size of [0, 0x2000, 0x3001, 0x3000 + 512, -4096, 1.5, NaN, '12288', undefined]) {
    assert.throws(() => generateNvs([], size), /Invalid NVS partition size/, String(size));
  }
  assert.equal(generateNvs([], 0x3000).length, 0x3000);
});

test('generateNvs rejects names that are too long, empty or duplicated', () => {
  assert.throws(() => generateNvs([single('k'.repeat(16), 1)], 0x3000), /key "k{16}" is longer than 15/);
  assert.throws(() => generateNvs([single('k', 1, 'u8', 'n'.repeat(16))], 0x3000), /namespace "n{16}" is longer than 15/);
  assert.throws(() => generateNvs([single('', 1)], 0x3000), /key must not be empty/);
  assert.throws(() => generateNvs([single('k', 1, 'u8', '')], 0x3000), /namespace must not be empty/);
  assert.throws(() => generateNvs([single('k', 1), single('k', 2, 'u16')], 0x3000), /entry 2: duplicate key "k"/);
  assert.doesNotThrow(() => generateNvs([single('k'.repeat(15), 1, 'u8', 'n'.repeat(15))], 0x3000));
});

test('generateNvs rejects more than 254 namespaces', () => {
  const entries = Array.from({ length: 255 }, (_, i) => single('k', 1, 'u8', `ns${i}`));
  assert.throws(() => generateNvs(entries, 0x10000), /Too many namespaces/);
  const parsed = parseNvs(generateNvs(entries.slice(0, 254), 0x10000));
  assert.deepEqual(parsed.entries, entries.slice(0, 254));
});

test('generateNvs rejects strings over 4000 bytes including the NUL', () => {
  assert.throws(() => generateNvs([single('s', 'x'.repeat(4000), 'string')], 0x6000), /4001 bytes including the terminating NUL/);
  assert.throws(() => generateNvs([single('s', 'é'.repeat(2000), 'string')], 0x6000), /4001 bytes/);
  assert.throws(() => generateNvs([single('s', 'a\0b', 'string')], 0x6000), /NUL/);
});

test('generateNvs rejects values outside the range of their type', () => {
  const outOfRange = [
    ['u8', 256], ['u8', -1], ['i8', 128], ['i8', -129], ['u16', 65536], ['i16', -32769],
    ['u32', 4294967296], ['i32', 2147483648], ['i32', -2147483649],
    ['u64', -1n], ['u64', 18446744073709551616n], ['i64', 9223372036854775808n], ['i64', -9223372036854775809n],
  ];
  for (const [type, value] of outOfRange) {
    assert.throws(() => generateNvs([single('k', value, type)], 0x3000), /out of range/, `${type} ${value}`);
  }
  for (const value of [1.5, NaN, '7', null, undefined, 2 ** 60]) {
    assert.throws(() => generateNvs([single('k', value, 'u32')], 0x3000), /must be an integer/, String(value));
  }
});

test('generateNvs rejects wrong value kinds and unknown types', () => {
  assert.throws(() => generateNvs([single('k', 5, 'string')], 0x3000), /string value must be a string/);
  assert.throws(() => generateNvs([single('k', [1, 2], 'blob')], 0x3000), /blob value must be a Uint8Array/);
  assert.throws(() => generateNvs([single('k', 1, 'float')], 0x3000), /unknown type "float"/);
  assert.throws(() => generateNvs([null], 0x3000), /entry 1: entry must be an object/);
  assert.throws(() => generateNvs('nope', 0x3000), /must be an array/);
});

test('generateNvs reports data that does not fit and always keeps one page free', () => {
  const blob = (size) => [single('b', new Uint8Array(size), 'blob')];
  // 0x3000 = 2 usable pages. Page 0: namespace + chunk header + 124 data entries;
  // page 1: chunk header + 124 data entries + the blob index.
  assert.equal(parseNvs(generateNvs(blob(248 * 32), 0x3000)).entries[0].value.length, 248 * 32);
  assert.throws(() => generateNvs(blob(248 * 32 + 1), 0x3000), /does not fit in 12288 bytes/);
  assert.doesNotThrow(() => generateNvs(blob(248 * 32 + 1), 0x4000));
});

// ------------------------------------------------------------- editor helpers

test('nvsTypes lists every supported type and validateEntry agrees with generateNvs', () => {
  assert.deepEqual([...nvsTypes], ['u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'u64', 'i64', 'string', 'blob']);
  for (const entry of roundTripEntries()) assert.equal(validateEntry(entry), null);
  assert.match(validateEntry(single('k', 300)), /out of range for u8 \(0\.\.255\)/);
  assert.match(validateEntry(single('this_key_is_too_long', 1)), /longer than 15/);
  assert.match(validateEntry({ namespace: 'ns', key: 'k', type: 'u8' }), /must be an integer/);
  assert.match(validateEntry(undefined), /must be an object/);
});

test('parseNvs warns when one key is stored under two types', () => {
  const img = generateNvs([
    { namespace: 'cfg', key: 'aa', type: 'u8', value: 1 },
    { namespace: 'cfg', key: 'ab', type: 'u16', value: 2 },
  ], 0x3000);
  assert.deepEqual(parseNvs(img).warnings, []);
  // rename the second key to the first: entries are 32 bytes, key at 8, CRC at 4 over bytes 0..3 and 8..31
  let at = -1;
  for (let o = 64; o + 32 <= 4096; o += 32) if (img[o + 8] === 0x61 && img[o + 9] === 0x62 && img[o + 10] === 0) at = o;
  assert.ok(at > 0);
  img[at + 9] = 0x61;
  const e = img.subarray(at, at + 32);
  new DataView(img.buffer, img.byteOffset).setUint32(at + 4, crc32(e.subarray(8, 32), crc32(e.subarray(0, 4))), true);
  const out = parseNvs(img);
  assert.equal(out.entries.filter((x) => x.key === 'aa').length, 1);
  assert.ok(out.warnings.some((w) => /"aa" is stored under two types/.test(w)), out.warnings.join(' | '));
});
