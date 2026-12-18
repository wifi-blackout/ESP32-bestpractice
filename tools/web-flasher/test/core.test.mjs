import { createHash } from 'node:crypto';
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAnsiLine, newSgrState } from '../src/lib/ansi.js';
import { LineBuffer, classifyLine } from '../src/lib/linebuf.js';
import { parsePlotLine, PlotData } from '../src/lib/plotparse.js';
import { buildRpc, buildPacket, ImprovScanner, parseRpcResult, ImprovType, ImprovCommand } from '../src/lib/improv.js';
import { validateCatalog, isSafeRelativePath, sha256Hex } from '../src/lib/catalog.js';
import { parsePartitionTable, isSoundPartitionTable, partitionTableProblem } from '../src/lib/partitions.js';
import { parseImageHeader, classifyFile, checkPlan, eraseRegionProblem, setHeaderFlashSize } from '../src/lib/image.js';

test('ansi: colours, reset, state carried, other sequences removed', () => {
  const r = parseAnsiLine('\x1b[0;32mI (12) boot: ok\x1b[0m tail\x1b[2K\x1b]0;title\x07!', newSgrState());
  assert.equal(r.text, 'I (12) boot: ok tail!');
  assert.equal(r.segs[0].style.fg, 'c2');
  assert.equal(r.segs[1].style.fg, null);
  const open = parseAnsiLine('\x1b[1;31mred', newSgrState());
  assert.equal(open.endState.fg, 'c1');
  assert.equal(open.endState.bold, true);
  const next = parseAnsiLine('still red', open.endState);
  assert.equal(next.segs[0].style.fg, 'c1');
  assert.equal(parseAnsiLine('\x1b[38;5;196mx\x1b[48;2;1;2;3my', newSgrState()).segs[1].style.bg, 'rgb(1,2,3)');
});

test('ansi: incomplete trailing escape is withheld, controls dropped', () => {
  assert.equal(parseAnsiLine('abc\x1b[3', newSgrState()).text, 'abc');
  assert.equal(parseAnsiLine('abc\x1b', newSgrState()).text, 'abc');
  assert.equal(parseAnsiLine('a\x07b\x08c\td', newSgrState()).text, 'abc\td');
});

test('linebuf: partial lines are visible and updated in place', () => {
  const b = new LineBuffer({ now: () => 5 });
  b.feed('esp> ');
  assert.equal(b.lines.length, 1);
  assert.equal(b.lines[0].text, 'esp> ');
  assert.equal(b.lines[0].open, true);
  b.feed('help\r');
  b.feed('\nnext');
  assert.deepEqual(b.lines.map((l) => [l.text, l.open]), [['esp> help', false], ['next', true]]);
});

test('linebuf: CRLF split across chunks, lone CR overwrites, LF only, empty lines', () => {
  const b = new LineBuffer();
  b.feed('a\r');
  b.feed('\nb\n\nprogress 10%\rprogress 20%\rprogress 30%\nend\n');
  assert.deepEqual(b.lines.map((l) => l.text), ['a', 'b', '', 'progress 30%', 'end']);
  assert.ok(b.lines.every((l) => !l.open));
});

test('linebuf: escape sequence split across chunks, colour carried to next line', () => {
  const b = new LineBuffer();
  b.feed('\x1b[0;3');
  assert.equal(b.lines[0].text, '');
  b.feed('1mE (1) x: bad\r\nmore\x1b[0m\r\n');
  assert.equal(b.lines[0].text, 'E (1) x: bad');
  assert.equal(b.lines[0].segs[0].style.fg, 'c1');
  assert.equal(b.lines[1].segs[0].style.fg, 'c1');
  assert.equal(b.errors, 1);
});

test('linebuf: bounded history, ids stable, long lines split, error counting', () => {
  const b = new LineBuffer({ maxLines: 10, maxLineLength: 16 });
  for (let i = 0; i < 25; i++) b.feed(`line ${i}\n`);
  assert.equal(b.lines.length, 10);
  assert.equal(b.dropped, 15);
  assert.equal(b.get(24).text, 'line 24');
  assert.equal(b.get(3), null);
  b.clear();
  b.feed('x'.repeat(40) + '\n');
  assert.deepEqual(b.lines.map((l) => l.text.length), [16, 16, 8]);
  assert.equal(classifyLine('this mentions an error in passing'), '');
  assert.equal(classifyLine('E (123) wifi: failed'), 'e');
  assert.equal(classifyLine("Guru Meditation Error: Core  0 panic'ed (LoadProhibited)."), 'crash');
  assert.equal(classifyLine('rst:0x8 (TG1WDT_SYS_RESET),boot:0x13'), 'crash');
});

test('linebuf: system lines close the open line first', () => {
  const b = new LineBuffer();
  b.feed('partial');
  b.addLine('--- disconnected ---');
  assert.deepEqual(b.lines.map((l) => [l.kind, l.text]), [['rx', 'partial'], ['sys', '--- disconnected ---']]);
});

test('plot: accepted formats and rejected log text', () => {
  assert.deepEqual(parsePlotLine('1 2.5 -3e2'), [{ label: null, value: 1 }, { label: null, value: 2.5 }, { label: null, value: -300 }]);
  assert.deepEqual(parsePlotLine('1,2;3\t4').map((p) => p.value), [1, 2, 3, 4]);
  assert.deepEqual(parsePlotLine('temp:21.5, hum = 40'), [{ label: 'temp', value: 21.5 }, { label: 'hum', value: 40 }]);
  for (const s of ['', 'I (123) wifi: connected', 'hello 1 2', 'temp:hot', '0x10 2', 'a:1:2', 'rst:0x1 (POWERON)']) {
    assert.equal(parsePlotLine(s), null, s);
  }
});

test('plot: ring storage keeps the newest points in order', () => {
  const d = new PlotData(4);
  for (let i = 1; i <= 6; i++) d.push([{ label: 'a', value: i }]);
  assert.deepEqual(d.values('a'), [3, 4, 5, 6]);
  d.push([{ label: 'b', value: 9 }]);
  assert.deepEqual(d.values('a').slice(0, 3), [4, 5, 6]);
  assert.ok(Number.isNaN(d.values('a')[3]));
});

test('improv: packet layout matches the published protocol', () => {
  // "IMPROV", version 1, type RPC (3), length 2, command 2 (get state), data length 0, checksum, newline
  const p = buildRpc(ImprovCommand.GET_STATE);
  const body = [0x49, 0x4d, 0x50, 0x52, 0x4f, 0x56, 1, 3, 2, 2, 0];
  const sum = body.reduce((a, b) => (a + b) & 255, 0);
  assert.deepEqual([...p], [...body, sum, 10]);
  const w = buildRpc(ImprovCommand.SEND_WIFI, ['net', 'pw']);
  assert.deepEqual([...w.slice(9, 18)], [1, 7, 3, 110, 101, 116, 2, 112, 119]);
});

test('improv: scanner finds packets inside log noise, across chunk borders, and rejects bad checksums', () => {
  const s = new ImprovScanner();
  const state = buildPacket(ImprovType.CURRENT_STATE, [4]).slice(0, -1);
  const result = buildPacket(ImprovType.RPC_RESULT, [1, 9, 8, ...new TextEncoder().encode('http://x')]).slice(0, -1);
  const noise = new TextEncoder().encode('I (1) boot: IMPRO not a packet IMP\n');
  const stream = [...noise, ...state, ...noise, ...result];
  const got = [];
  for (let i = 0; i < stream.length; i += 5) got.push(...s.feed(Uint8Array.from(stream.slice(i, i + 5))));
  assert.equal(got.length, 2);
  assert.deepEqual([got[0].type, [...got[0].data]], [1, [4]]);
  assert.deepEqual(parseRpcResult(got[1].data), { command: 1, strings: ['http://x'] });
  const bad = Uint8Array.from(state);
  bad[bad.length - 1] ^= 1;
  assert.equal(new ImprovScanner().feed(bad).length, 0);
});

test('catalog: validation, path safety, sha256', async () => {
  const sha = 'a'.repeat(64);
  const good = {
    name: 'x', boards: [{ id: 'b1', name: 'Board', chips: ['ESP32-S3'] }],
    firmware: [{ id: 'f', builds: [{ board: 'b1', parts: [{ path: 'fw/app.bin', offset: '0x10000', sha256: sha }] }] }],
  };
  const r = validateCatalog(good);
  assert.deepEqual(r.errors, []);
  assert.equal(r.catalog.firmware[0].builds[0].parts[0].offset, 0x10000);
  for (const path of ['../x.bin', '/etc/x', 'http://h/x.bin', 'a//b', 'a\\b', '', './x']) {
    assert.equal(isSafeRelativePath(path), false, path);
    const bad = structuredClone(good);
    bad.firmware[0].builds[0].parts[0].path = path;
    assert.equal(validateCatalog(bad).catalog, null, path);
  }
  const noHash = structuredClone(good);
  delete noHash.firmware[0].builds[0].parts[0].sha256;
  assert.equal(validateCatalog(noHash).catalog, null);
  assert.equal(validateCatalog(null).catalog, null);
  assert.equal(validateCatalog({ boards: 'x', firmware: 3 }).catalog, null);
  assert.equal(await sha256Hex(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

function ptEntry(name, type, subtype, offset, size, flags = 0) {
  const e = new Uint8Array(32);
  const dv = new DataView(e.buffer);
  e[0] = 0xaa; e[1] = 0x50; e[2] = type; e[3] = subtype;
  dv.setUint32(4, offset, true); dv.setUint32(8, size, true);
  e.set(new TextEncoder().encode(name), 12);
  dv.setUint32(28, flags, true);
  return e;
}

function table(...entries) {
  const t = new Uint8Array(0xc00).fill(0xff);
  entries.forEach((e, i) => t.set(e, i * 32));
  const end = entries.length * 32;
  t.set([0xeb, 0xeb], end); // the MD5 entry: marker, 14 bytes of 0xff, then the digest of the entries
  t.set(createHash('md5').update(t.subarray(0, end)).digest(), end + 16);
  return t;
}

test('partitions: parse names, types, flags, md5 marker, garbage', () => {
  const t = table(ptEntry('nvs', 1, 2, 0x9000, 0x5000), ptEntry('app0', 0, 0x10, 0x10000, 0x140000),
    ptEntry('spiffs', 1, 0x82, 0x290000, 0x160000, 1));
  const r = parsePartitionTable(t);
  assert.equal(r.hasMd5, true);
  assert.deepEqual(r.entries.map((e) => [e.name, e.typeName, e.subtypeName, e.offset, e.encrypted]),
    [['nvs', 'data', 'nvs', 0x9000, false], ['app0', 'app', 'ota_0', 0x10000, false], ['spiffs', 'data', 'spiffs', 0x290000, true]]);
  assert.equal(parsePartitionTable(new Uint8Array(0xc00).fill(0xff)).entries.length, 0);
  assert.equal(parsePartitionTable(new Uint8Array(100).fill(0x12)).entries.length, 0);
  assert.equal(parsePartitionTable(new Uint8Array(0)).entries.length, 0);
});

function image(chipId, { app = false, size = 0x400 } = {}) {
  const d = new Uint8Array(size);
  const dv = new DataView(d.buffer);
  d[0] = 0xe9; d[1] = 3; d[2] = 2; d[3] = 0x20;
  dv.setUint16(12, chipId, true);
  if (app) {
    dv.setUint32(32, 0xabcd5432, true);
    d.set(new TextEncoder().encode('1.2.3'), 32 + 16);
    d.set(new TextEncoder().encode('demo'), 32 + 48);
    d.set(new TextEncoder().encode('v5.5.1'), 32 + 112);
  }
  return d;
}

test('image: header and app descriptor', () => {
  const h = parseImageHeader(image(9, { app: true }));
  assert.deepEqual([h.chipName, h.flashMode, h.flashSize, h.app.project, h.app.version, h.app.idf], ['ESP32-S3', 'dio', '4MB', 'demo', '1.2.3', 'v5.5.1']);
  assert.equal(parseImageHeader(new Uint8Array(64)), null);
  assert.equal(classifyFile(new Uint8Array(0)).kind, 'empty');
  const merged = new Uint8Array(0x9000).fill(0xff);
  merged.set(image(0), 0x1000);
  assert.equal(classifyFile(merged, 0x1000).kind, 'merged');
  assert.equal(classifyFile(merged, 0).kind, 'merged', 'a merged image for another chip is still recognised');
});

const s3 = { chipName: 'ESP32-S3', imageChipId: 9, bootloaderOffset: 0, flashSizeBytes: 8 * 1048576, secureBoot: false, flashEncryption: false };
const esp32 = { ...s3, chipName: 'ESP32', imageChipId: 0, bootloaderOffset: 0x1000, flashSizeBytes: 4 * 1048576 };
const levels = (rows, dev) => checkPlan(rows, dev).map((i) => i.level).sort().join(',');

test('plan: a correct layout passes clean', () => {
  const rows = [
    { name: 'bootloader.bin', address: 0x1000, data: image(0) },
    { name: 'partitions.bin', address: 0x8000, data: table(ptEntry('nvs', 1, 2, 0x9000, 0x5000), ptEntry('app0', 0, 0x10, 0x10000, 0x100000)) },
    { name: 'app.bin', address: 0x10000, data: image(0, { app: true }) },
  ];
  assert.deepEqual(checkPlan(rows, esp32), []);
});

test('plan: wrong chip, wrong bootloader offset, overlap, bounds, encryption', () => {
  assert.equal(levels([{ name: 'a', address: 0x10000, data: image(0, { app: true }) }], s3), 'block');
  assert.match(checkPlan([{ name: 'bl', address: 0x1000, data: image(9) }], s3)[0].msg, /belongs at 0x0/);
  assert.match(checkPlan([{ name: 'bl', address: 0x0, data: image(0) }], esp32)[0].msg, /belongs at 0x1000/);
  assert.equal(levels([{ name: 'a', address: 0x10000, data: image(9, { app: true, size: 0x2000 }) }, { name: 'b', address: 0x11000, data: image(9, { app: true }) }], s3), 'fatal');
  assert.equal(levels([{ name: 'a', address: 8 * 1048576 - 16, data: image(9, { app: true }) }], s3), 'fatal,warn');
  assert.equal(levels([{ name: 'a', address: 0x10000, data: new Uint8Array(0) }], s3), 'fatal');
  assert.equal(levels([], s3), 'fatal');
  assert.equal(levels([{ name: 'a', address: 0x10000, data: image(9, { app: true }) }], { ...s3, flashEncryption: true, secureBoot: true }), 'block,block');
  const merged = new Uint8Array(0x9000).fill(0xff);
  merged.set(image(0), 0x1000);
  merged.set(table(ptEntry('app0', 0, 0x10, 0x10000, 0x100000)), 0x8000); // a merged image that does carry its table
  assert.deepEqual(checkPlan([{ name: 'm', address: 0, data: merged }], esp32), []);
  assert.equal(levels([{ name: 'm', address: 0x1000, data: merged }], esp32), 'block');
});

test('plan: app checked against the device partition table', () => {
  const partitions = [{ name: 'nvs', type: 1, offset: 0x9000, size: 0x5000 }, { name: 'app0', type: 0, offset: 0x10000, size: 0x300 }];
  const dev = { ...s3, partitions };
  assert.equal(levels([{ name: 'a', address: 0x10000, data: image(9, { app: true }) }], dev), 'block');
  assert.equal(levels([{ name: 'a', address: 0x20000, data: image(9, { app: true }) }], dev), 'warn');
  assert.equal(levels([{ name: 'a', address: 0x9000, data: image(9, { app: true }) }], dev), 'warn');
});

test('checkPlan: review regressions', () => {
  const img = (chipId, app) => {
    const d = new Uint8Array(0x400); d[0] = 0xe9; d[1] = 1; d[2] = 2; d[3] = 0x20; d[12] = chipId;
    if (app) new DataView(d.buffer).setUint32(32, 0xabcd5432, true);
    return d;
  };
  const levels = (rows, dev) => checkPlan(rows, dev).map((i) => i.level + ':' + i.msg);
  // two rows that do not overlap but share a 4 KB sector
  let r = levels([{ name: 'a', address: 0x20000, data: new Uint8Array(0x800).fill(1) }, { name: 'b', address: 0x20800, data: new Uint8Array(0x800).fill(1) }], s3);
  assert.ok(r.some((m) => m.startsWith('fatal:') && m.includes('share the 4 KB sector')), r.join('\n'));
  // adjacent sectors are fine
  r = levels([{ name: 'a', address: 0x20000, data: new Uint8Array(0x1000).fill(1) }, { name: 'b', address: 0x21000, data: new Uint8Array(0x800).fill(1) }], s3);
  assert.ok(!r.some((m) => m.startsWith('fatal:')), r.join('\n'));
  // a merged ESP32 image offered to an ESP32-S3 is caught as built for another chip
  const merged = new Uint8Array(0x9000).fill(0xff); merged.set(img(0, false), 0x1000);
  r = levels([{ name: 'm', address: 0, data: merged }], s3);
  assert.ok(r.some((m) => m.startsWith('block:') && m.includes('built for')), r.join('\n'));
  // a bootloader placed in the application area
  r = levels([{ name: 'bl', address: 0x10000, data: img(9, false) }], s3);
  assert.ok(r.some((m) => m.startsWith('block:') && m.includes('looks like a bootloader')), r.join('\n'));
  r = levels([{ name: 'app', address: 0x10000, data: img(9, true) }], s3);
  assert.ok(!r.some((m) => m.startsWith('block:')), r.join('\n'));
  // addresses the protocol cannot express
  r = levels([{ name: 'x', address: 0x100000000, data: img(9, true) }], { ...s3, flashSizeBytes: null });
  assert.ok(r.some((m) => m.startsWith('fatal:') && m.includes('beyond')), r.join('\n'));
  // unknown security state is said, not assumed off
  r = levels([{ name: 'app', address: 0x10000, data: img(9, true) }], { ...s3, secureBoot: null, flashEncryption: null });
  assert.ok(r.some((m) => m.startsWith('warn:') && m.includes('could not be read')), r.join('\n'));
});

test('catalog: encoded dot segments are refused', () => {
  for (const p of ['%2e%2e/x.bin', 'a/%2E%2E/%2e%2e/x.bin', 'x.bin?y', 'x.bin#y']) assert.equal(isSafeRelativePath(p), false, p);
  assert.equal(isSafeRelativePath('blink/app.bin'), true);
});

test('partitions: MD5 row is checked and overlaps are found in unsorted tables', async () => {
  const { createHash } = await import('node:crypto');
  const e = (name, type, sub, off, size) => { const b = new Uint8Array(32); const dv = new DataView(b.buffer); dv.setUint16(0, 0x50aa, true); b[2] = type; b[3] = sub; dv.setUint32(4, off, true); dv.setUint32(8, size, true); b.set(new TextEncoder().encode(name), 12); return b; };
  const body = new Uint8Array([...e('app', 0, 0x10, 0x10000, 0x100000), ...e('nvs', 1, 2, 0x9000, 0x5000)]);
  const md5 = new Uint8Array(32).fill(0xff); md5[0] = 0xeb; md5[1] = 0xeb; md5.set(createHash('md5').update(body).digest(), 16);
  const good = new Uint8Array([...body, ...md5]);
  assert.deepEqual(parsePartitionTable(good).warnings, []);
  const bad = good.slice(); bad[8] ^= 1;
  assert.ok(parsePartitionTable(bad).warnings.some((w) => w.includes('MD5')));
  const overlap = new Uint8Array([...e('b', 1, 2, 0x20000, 0x1000), ...e('a', 0, 0x10, 0x10000, 0x20000)]);
  assert.ok(parsePartitionTable(overlap).warnings.some((w) => w.includes('overlaps')));
});

test('erase region: nothing the 32-bit loader protocol would wrap or misplace is accepted', () => {
  assert.equal(eraseRegionProblem(0x9000, 0x5000, 4 * 1048576), '');
  assert.equal(eraseRegionProblem(0x9000, 0x5000, null), '');
  assert.equal(eraseRegionProblem(0xfffff000, 0x1000, null), '', 'the last sector of a 4 GB space');
  // with the flash size undetected, 0x100000000 used to reach the chip as address 0
  assert.match(eraseRegionProblem(0x100000000, 0x1000, null), /beyond what the loader can address/);
  assert.match(eraseRegionProblem(0xfffff000, 0x2000, null), /beyond what the loader can address/);
  assert.match(eraseRegionProblem(0x1000, 0x100000000, null), /beyond what the loader can address/);
  assert.match(eraseRegionProblem(0x3ff000, 0x2000, 4 * 1048576), /past the end of the flash/);
  assert.match(eraseRegionProblem(0x9001, 0x1000, null), /multiples of 0x1000/);
  assert.match(eraseRegionProblem(0x9000, 0x800, null), /multiples of 0x1000/);
  for (const [a, s] of [[-0x1000, 0x1000], [0x9000, 0], [0x9000, -0x1000], [NaN, 0x1000], [0x9000, 1.5], [2 ** 60, 0x1000]]) {
    assert.notEqual(eraseRegionProblem(a, s, null), '', `${a}, ${s}`);
  }
});

/** A one-segment ESP32-family image with a correct checksum and, optionally, an appended SHA-256. */
async function builtImage({ sizeCode = 0x20, hash = true, tail = 0 } = {}) {
  const { createHash } = await import('node:crypto');
  const len = 0x34;
  const end = (24 + 8 + len + 16) & ~15;
  const d = new Uint8Array(end + (hash ? 32 : 0) + tail).fill(0xff);
  d.fill(0, 0, end);
  d[0] = 0xe9; d[1] = 1; d[2] = 2; d[3] = sizeCode | 0x0f; d[23] = hash ? 1 : 0;
  new DataView(d.buffer).setUint32(24 + 4, len, true);
  let sum = 0xef;
  for (let i = 0; i < len; i++) { d[32 + i] = (i * 7 + 3) & 0xff; sum ^= d[32 + i]; }
  d[end - 1] = sum;
  if (hash) d.set(createHash('sha256').update(d.subarray(0, end)).digest(), end);
  return { data: d, end };
}

test('header flash size: the field is set and an appended SHA-256 is recomputed', async () => {
  const { createHash } = await import('node:crypto');
  const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
  const hexOf = (bytes) => Buffer.from(bytes).toString('hex');

  const { data, end } = await builtImage({ tail: 12 });
  const before = data.slice();
  const { image, note } = await setHeaderFlashSize(data, 0x40);
  assert.deepEqual(data, before, 'the caller\'s bytes are not modified');
  assert.equal(image[3], 0x4f, 'size nibble replaced, frequency nibble kept');
  assert.equal(hexOf(image.subarray(end, end + 32)), sha(image.subarray(0, end)), 'digest matches the changed image');
  assert.notEqual(hexOf(image.subarray(end, end + 32)), hexOf(data.subarray(end, end + 32)));
  assert.deepEqual(image.subarray(end + 32), data.subarray(end + 32), 'bytes after the digest are kept');
  assert.equal(image.length, data.length);
  assert.match(note, /16MB; SHA-256 recomputed/);
  assert.equal(parseImageHeader(image).flashSize, '16MB');

  // no digest: only the one byte changes
  const plain = await builtImage({ hash: false });
  const p = await setHeaderFlashSize(plain.data, 0x30);
  assert.deepEqual([...p.image].map((b, i) => (b !== plain.data[i] ? i : -1)).filter((i) => i >= 0), [3]);
  assert.doesNotMatch(p.note, /SHA/);

  // already the wanted size: the same bytes come back
  const same = await setHeaderFlashSize(data, 0x20);
  assert.equal(same.image, data);
  assert.equal(same.note, '');

  // anything that is not a well-formed image is left alone, and said so
  const badSum = data.slice(); badSum[end - 1] ^= 1;
  const truncated = data.subarray(0, end + 10);
  const segmentPastEnd = data.slice(); new DataView(segmentPastEnd.buffer).setUint32(28, 0x10000, true);
  for (const bad of [badSum, truncated, segmentPastEnd, new Uint8Array(4096).fill(0xff), new Uint8Array(0)]) {
    const r = await setHeaderFlashSize(bad, 0x40);
    assert.equal(r.image, bad);
    assert.match(r.note, /not changed/);
  }
});

test('plan: an app is checked against the table the plan writes, not the one being replaced', () => {
  const app = { name: 'app.bin', address: 0x20000, data: image(9, { app: true }) };
  const oldTable = [{ name: 'app0', type: 0, offset: 0x10000, size: 0x100000 }];
  const newTable = { name: 'partitions.bin', address: 0x8000, data: table(ptEntry('nvs', 1, 2, 0x9000, 0x5000), ptEntry('app0', 0, 0x10, 0x20000, 0x100000)) };
  const msgs = (rows, dev) => checkPlan(rows, dev).map((i) => `${i.level}:${i.msg}`);
  // against the device's table alone, 0x20000 is not a partition start
  assert.match(msgs([app], { ...s3, partitions: oldTable }).join('\n'), /warn:.*not the start of any partition in the device's current table/);
  // with the new table in the plan the same placement is right
  assert.deepEqual(msgs([app, newTable], { ...s3, partitions: oldTable }), []);
  // and a placement that suited the old table is flagged against the new one
  const stale = { ...app, address: 0x10000 };
  assert.match(msgs([stale, newTable], { ...s3, partitions: oldTable }).join('\n'), /warn:.*not the start of any partition in the partition table in this plan/);
  // too big for the partition in the new table
  const small = { ...newTable, data: table(ptEntry('app0', 0, 0x10, 0x20000, 0x300)) };
  assert.match(msgs([app, small], { ...s3, partitions: oldTable }).join('\n'), /block:.*do not fit partition "app0"/);
  // a merged image carries its table at 0x8000
  const merged = new Uint8Array(0x9000).fill(0xff);
  merged.set(image(9), 0);
  merged.set(table(ptEntry('app0', 0, 0x10, 0x20000, 0x100000)).subarray(0, 0x400), 0x8000);
  assert.deepEqual(msgs([{ name: 'm.bin', address: 0, data: merged }, app], { ...s3, partitions: oldTable }), []);
  // after a full erase the device's table is gone: it is not used for checks
  assert.deepEqual(msgs([app], { ...s3, partitions: oldTable, eraseAll: true }), []);
});

test('plan: adversary-review regressions (2026-12-06)', () => {
  const msgs = (rows, dev) => checkPlan(rows, dev).map((i) => i.level + ':' + i.msg);
  // unknown flash size is said, not passed over
  const app = { name: 'app.bin', address: 0x10000, data: image(0, { app: true }) };
  assert.ok(msgs([app], { ...esp32, flashSizeBytes: null }).some((m) => /^warn:The flash size was not detected/.test(m)));
  assert.ok(!msgs([app], esp32).some((m) => /flash size was not detected/.test(m)));
  // a bootloader that runs into the partition table
  const long = new Uint8Array(0x7800);
  long.set(image(0));
  assert.ok(msgs([{ name: 'bl', address: 0x1000, data: long }], esp32).some((m) => /^block:bl: erases the default partition table position/.test(m)));
  assert.ok(!msgs([{ name: 'bl', address: 0x1000, data: image(0) }], esp32).some((m) => /default partition table position/.test(m)));
  // raw data placed on the table
  assert.ok(msgs([{ name: 'blob', address: 0x8000, data: new Uint8Array(64).fill(1) }], esp32).some((m) => /^block:blob: erases the default partition table position/.test(m)));
  // a real table and a merged image are not reported
  const tbl = table(ptEntry('app0', 0, 0x10, 0x10000, 0x1000));
  assert.ok(!msgs([{ name: 't', address: 0x8000, data: tbl }], esp32).some((m) => /default partition table position/.test(m)));
  // a table file at another address is not taken as the table the device will have:
  // the app is judged against the device's table (1 MB slot: fits), not the file's (4 KB slot)
  const dev = { ...esp32, partitions: [{ name: 'app0', type: 0, offset: 0x10000, size: 0x100000 }] };
  const big = { name: 'app.bin', address: 0x10000, data: new Uint8Array(0x3000) };
  big.data.set(image(0, { app: true }));
  const elsewhere = msgs([{ name: 't', address: 0x9000, data: tbl }, big], dev);
  assert.ok(!elsewhere.some((m) => /do not fit/.test(m)), elsewhere.join(' | '));
  assert.ok(elsewhere.some((m) => /checked against the device's current table, not this file/.test(m)));
  const atDefault = msgs([{ name: 't', address: 0x8000, data: tbl }, big], dev);
  assert.ok(atDefault.some((m) => /^block:app.bin: .* do not fit/.test(m)), atDefault.join(' | '));
});

test('plan: second adversary-review regressions (2026-12-14)', () => {
  const msgs = (rows, dev) => checkPlan(rows, dev).map((i) => i.level + ':' + i.msg);
  const hit = /default partition table position/;
  const tbl = table(ptEntry('app0', 0, 0x10, 0x20000, 0x1000));
  // a row inside the table's sector, past the table's own bytes: its sector erase takes the table
  assert.ok(msgs([{ name: 'd', address: 0x8c00, data: new Uint8Array(0x400).fill(1) }], esp32).some((m) => hit.test(m)));
  // a table file that is not at 0x8000 but runs across it is not exempt
  const wide = new Uint8Array(0xc00).fill(0xff);
  wide.set(tbl);
  assert.ok(msgs([{ name: 't', address: 0x7800, data: wide }], esp32).some((m) => m.startsWith('block:') && hit.test(m)), 'a misplaced table does not excuse itself');
  // data ending exactly at 0x8000, and data starting at 0x9000, are left alone
  assert.ok(!msgs([{ name: 'd', address: 0x7000, data: new Uint8Array(0x1000).fill(1) }], esp32).some((m) => hit.test(m)));
  assert.ok(!msgs([{ name: 'd', address: 0x9000, data: new Uint8Array(0x1000).fill(1) }], esp32).some((m) => hit.test(m)));
  // a long bootloader on a chip with its table elsewhere: warned, not blocked, when the plan carries that table
  const long = new Uint8Array(0x9000);
  long.set(image(9));
  const alone = msgs([{ name: 'bl', address: 0, data: long }], s3);
  assert.ok(alone.some((m) => m.startsWith('block:') && hit.test(m)), alone.join(' | '));
  const withTable = msgs([{ name: 'bl', address: 0, data: long }, { name: 't', address: 0x10000, data: tbl }], s3);
  assert.ok(withTable.some((m) => m.startsWith('warn:') && hit.test(m)), withTable.join(' | '));
  assert.ok(!withTable.some((m) => m.startsWith('block:') && hit.test(m)));
});

test('plan: a merged image without a table at 0x8000 is not exempt from the table check', () => {
  const msgs = (rows, dev) => checkPlan(rows, dev).map((i) => i.level + ':' + i.msg);
  const hit = /default partition table position/;
  const bare = new Uint8Array(0x9000).fill(0xff); // padding, a bootloader at 0x1000, nothing at 0x8000
  bare.set(image(0), 0x1000);
  assert.equal(classifyFile(bare, 0x1000).kind, 'merged');
  const out = msgs([{ name: 'm', address: 0, data: bare }], esp32);
  assert.ok(out.some((m) => m.startsWith('block:') && hit.test(m)), out.join(' | '));
  const full = bare.slice();
  full.set(table(ptEntry('app0', 0, 0x10, 0x10000, 0x100000)), 0x8000);
  assert.ok(!msgs([{ name: 'm', address: 0, data: full }], esp32).some((m) => hit.test(m)));
});

test('plan: Antigravity review regressions (2026-12-14)', () => {
  const msgs = (rows, dev) => checkPlan(rows, dev).map((i) => i.level + ':' + i.msg);
  const hit = /default partition table position/;
  const tbl = table(ptEntry('app0', 0, 0x10, 0x20000, 0x100000));
  // a table file misplaced in the bootloader area does not turn another row's block into a warning
  const long = new Uint8Array(0x9000);
  long.set(image(9));
  const out = msgs([{ name: 'bl', address: 0, data: long }, { name: 't', address: 0x1000 + 0x9000, data: tbl }], s3);
  assert.ok(out.some((m) => m.startsWith('warn:') && hit.test(m)), 'a table row past the default sector does');
  const bad = msgs([{ name: 'bl', address: 0x10000, data: image(9, { app: true }) }, { name: 't', address: 0x1000, data: tbl }, { name: 'x', address: 0x7000, data: new Uint8Array(0x2000).fill(1) }], s3);
  assert.ok(bad.some((m) => m.startsWith('block:x:') && hit.test(m)), bad.join(' | '));
  // a merged image for a bootloader-at-0 chip with its table at 0x10000 is warned, not blocked
  const merged = new Uint8Array(0x11000).fill(0xff);
  merged.set(image(9));
  merged.set(tbl, 0x10000);
  const m = msgs([{ name: 'merged.bin', address: 0, data: merged }], s3);
  assert.ok(m.some((x) => x.startsWith('warn:') && hit.test(x)), m.join(' | '));
  assert.ok(!m.some((x) => x.startsWith('block:') && hit.test(x)));
  // no table to check against: the message does not claim one
  const none = msgs([{ name: 't', address: 0x10000, data: tbl }], { ...s3, partitions: [{ name: 'a', type: 0, offset: 0x10000, size: 0x1000 }], eraseAll: true });
  assert.ok(none.some((x) => /Applications are not checked against this file/.test(x)), none.join(' | '));
});

test('plan: adversary review regressions (2026-12-18)', () => {
  const msgs = (rows, dev) => checkPlan(rows, dev).map((i) => i.level + ':' + i.msg);
  const hit = /default partition table position/;
  const blocked = (rows, dev) => msgs(rows, dev).some((m) => m.startsWith('block:') && hit.test(m));
  const tbl = table(ptEntry('app0', 0, 0x10, 0x20000, 0x100000));
  const blob = (n, fill = 1) => new Uint8Array(n).fill(fill);
  // a file that starts inside the table sector is blocked like one that runs into it
  assert.ok(blocked([{ name: 'd', address: 0x8000, data: blob(0x800) }], esp32));
  assert.ok(blocked([{ name: 'd', address: 0x8800, data: blob(0x100) }], esp32));
  assert.ok(blocked([{ name: 'a', address: 0x8000, data: image(9, { app: true }) }], esp32));
  // two magic bytes are not a table: neither in another row nor inside the same file
  const fake = blob(0x100); fake[0] = 0xaa; fake[1] = 0x50;
  assert.ok(blocked([{ name: 'd', address: 0x7800, data: blob(0x1000) }, { name: 'f', address: 0x10000, data: fake }], esp32));
  const inner = blob(0x2000); inner[0x1800] = 0xaa; inner[0x1801] = 0x50; // lands on flash 0x9000
  assert.ok(blocked([{ name: 'd', address: 0x7800, data: inner }], esp32));
  // a real table in another row still turns the block into a warning
  assert.ok(!blocked([{ name: 'd', address: 0x7800, data: blob(0x1000) }, { name: 't', address: 0x10000, data: tbl }], esp32));
  // a long file that merely starts like a table is not a table file at 0x8000
  const long = blob(0x100000); long.set(tbl);
  assert.ok(msgs([{ name: 'big', address: 0x8000, data: long }], esp32).some((m) => /^block:big: .*longer than one 4 KB sector/.test(m)));
  // the real thing at 0x8000 stays clean
  assert.ok(!msgs([{ name: 't', address: 0x8000, data: tbl }], esp32).some((m) => hit.test(m)));
});

test('partitions: what makes a table usable', () => {
  const good = table(ptEntry('nvs', 1, 2, 0x9000, 0x5000), ptEntry('app0', 0, 0x10, 0x10000, 0x100000));
  assert.equal(partitionTableProblem(good), '');
  const noMd5 = new Uint8Array(0xc00).fill(0xff);
  noMd5.set(ptEntry('app0', 0, 0x10, 0x10000, 0x100000));
  assert.ok(isSoundPartitionTable(noMd5), 'a table without an MD5 entry is legitimate');
  const padded = new Uint8Array(0x1000).fill(0xff); padded.set(good);
  assert.ok(isSoundPartitionTable(padded));
  assert.ok(isSoundPartitionTable(ptEntry('app0', 0, 0x10, 0x10000, 0x100000)), 'one bare entry');
  const badMd5 = good.slice(); badMd5[64 + 20] ^= 1;
  assert.match(partitionTableProblem(badMd5), /MD5/);
  assert.match(partitionTableProblem(table(ptEntry('a', 0, 0x10, 0x10000, 0x100000), ptEntry('b', 1, 2, 0x20000, 0x1000))), /overlaps/);
  // bytes that start like an entry and are followed by blank flash
  const stray = new Uint8Array(0x100).fill(0xff); stray.fill(0x33, 0, 32); stray[0] = 0xaa; stray[1] = 0x50;
  assert.match(partitionTableProblem(stray), /not one a partition tool writes/);
  assert.match(partitionTableProblem(new Uint8Array(64)), /does not start/);
});

test('plan: a table written at 0x8000 has to be a usable one', () => {
  const levels = (rows, dev) => checkPlan(rows, dev).map((i) => i.level + ':' + i.msg);
  const bad = /^block:.*partition table it writes at 0x8000 is not usable/;
  const good = table(ptEntry('app0', 0, 0x10, 0x10000, 0x100000));
  const badMd5 = good.slice(); badMd5[32 + 20] ^= 1;
  assert.ok(levels([{ name: 't', address: 0x8000, data: badMd5 }], esp32).some((m) => bad.test(m) && /MD5/.test(m)));
  const fake = new Uint8Array(0x800).fill(1); fake[0] = 0xaa; fake[1] = 0x50;
  assert.ok(levels([{ name: 't', address: 0x8000, data: fake }], esp32).some((m) => bad.test(m)));
  const overlap = table(ptEntry('a', 0, 0x10, 0x10000, 0x100000), ptEntry('b', 1, 2, 0x20000, 0x1000));
  assert.ok(levels([{ name: 't', address: 0x8000, data: overlap }], esp32).some((m) => bad.test(m) && /overlaps/.test(m)));
  // the length boundary: one sector is a table file, one byte more is not
  const sector = new Uint8Array(0x1000).fill(0xff); sector.set(good);
  assert.deepEqual(checkPlan([{ name: 't', address: 0x8000, data: sector }], esp32), []);
  const over = new Uint8Array(0x1001).fill(0xff); over.set(good);
  const o = levels([{ name: 't', address: 0x8000, data: over }], esp32);
  assert.ok(o.some((m) => bad.test(m) && /longer than one 4 KB sector/.test(m)), o.join(' | '));
  assert.ok(!o.some((m) => /is not a partition table placed there/.test(m)), 'one reason, the true one');
  // a merged image with a damaged table says so, once
  const merged = new Uint8Array(0x9000).fill(0xff);
  merged.set(image(0), 0x1000); merged.set(badMd5, 0x8000);
  const m = levels([{ name: 'm', address: 0, data: merged }], esp32);
  assert.ok(m.some((x) => bad.test(x) && /MD5/.test(x)), m.join(' | '));
  assert.ok(!m.some((x) => /is not a partition table placed there/.test(x)));
  // a table inside the same file past file offset 0x20000 is not looked for: still blocked
  const far = new Uint8Array(0x31000).fill(0xff); far.set(image(9)); far.set(good, 0x30000);
  assert.ok(levels([{ name: 'far', address: 0, data: far }], s3).some((x) => /^block:far: erases the default partition table position/.test(x)));
  // ESP8266 has no table at 0x8000: a row starting there is not flagged
  const e8 = { ...esp32, chipName: 'ESP8266', family: 'esp8266', bootloaderOffset: 0 };
  assert.ok(!levels([{ name: 'd', address: 0x8000, data: new Uint8Array(64).fill(1) }], e8).some((x) => /partition table/.test(x)));
});
