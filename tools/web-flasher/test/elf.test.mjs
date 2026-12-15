import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { ElfDebug } from '../src/lib/elf.js';

// ---------------------------------------------------------------------------
// A hand-assembled ELF with one DWARF 3 and one DWARF 5 line unit, so the
// decoder is exercised without the (large, uncommitted) firmware ELFs.
// ---------------------------------------------------------------------------

const TEXT = 0x42000000;
const enc = new TextEncoder();
const u8 = (...v) => v;
const u16 = (v) => [v & 0xff, (v >> 8) & 0xff];
const u32 = (v) => [v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff];
const cstr = (s) => [...enc.encode(s), 0];
const uleb = (v) => {
  const out = [];
  do {
    const byte = v & 0x7f;
    v >>>= 7;
    out.push(v ? byte | 0x80 : byte);
  } while (v);
  return out;
};
const sleb = (v) => {
  const out = [];
  for (;;) {
    const byte = v & 0x7f;
    v >>= 7;
    if ((v === 0 && !(byte & 0x40)) || (v === -1 && byte & 0x40)) return [...out, byte];
    out.push(byte | 0x80);
  }
};

const LINE_BASE = -5;
const LINE_RANGE = 14;
const OPCODE_BASE = 13;
const special = (addrAdvance, lineAdvance) => [lineAdvance - LINE_BASE + LINE_RANGE * addrAdvance + OPCODE_BASE];
const setAddress = (addr) => [0, 5, 2, ...u32(addr)];
const endSequence = [0, 1, 1];

/** Wraps header tables and a program into a `.debug_line` unit. */
function lineUnit(version, tables, program) {
  const afterHeaderLength = [
    1, // minimum_instruction_length
    ...(version >= 4 ? [1] : []), // maximum_operations_per_instruction
    1, // default_is_stmt
    LINE_BASE & 0xff,
    LINE_RANGE,
    OPCODE_BASE,
    ...[0, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 1], // standard_opcode_lengths
    ...tables,
  ];
  const body = [
    ...u16(version),
    ...(version >= 5 ? [4, 0] : []), // address_size, segment_selector_size
    ...u32(afterHeaderLength.length),
    ...afterHeaderLength,
    ...program,
  ];
  return [...u32(body.length), ...body];
}

function buildElf({ machine = 243, corruptFirstUnit = false } = {}) {
  const lineStr = [];
  const lineStrp = (s) => {
    const at = lineStr.length;
    lineStr.push(...cstr(s));
    return u32(at);
  };

  // Unit 1, DWARF 3: main.c in include directory 1, plus a discarded sequence at 0.
  const unit1 = lineUnit(
    corruptFirstUnit ? 9 : 3,
    [...cstr('src'), 0, ...cstr('main.c'), 1, 0, 0, ...cstr('/abs/inc.h'), 0, 0, 0, 0],
    [
      ...setAddress(TEXT),
      ...u8(3), ...sleb(9), // advance_line -> 10
      ...u8(1), // copy: 0x00 main.c:10
      ...special(4, 1), // 0x04 main.c:11
      ...u8(4), ...uleb(2), // set_file 2
      ...u8(3), ...sleb(89), // line 100
      ...u8(2), ...uleb(4), // advance_pc
      ...u8(1), // copy: 0x08 inc.h:100
      ...u8(4), ...uleb(1),
      ...u8(3), ...sleb(-88), // line 12
      ...u8(9), ...u16(8), // fixed_advance_pc
      ...u8(1), // copy: 0x10 main.c:12
      ...u8(8), // const_add_pc: +17
      ...special(0, 3), // 0x21 main.c:15, superseded below
      ...[0, 2, 4, 7], // set_discriminator
      ...special(0, 1), // 0x21 main.c:16
      ...u8(2), ...uleb(0x0f),
      ...endSequence, // 0x30
      ...setAddress(0), // garbage-collected function
      ...special(0, 4),
      ...special(8, 1),
      ...u8(2), ...uleb(0x20),
      ...endSequence,
    ],
  );

  // Unit 2, DWARF 5: two directories, two files with an MD5, strings in .debug_line_str.
  const unit2 = lineUnit(
    5,
    [
      1, 1, 0x1f, // directory format: path, line_strp
      2, ...lineStrp('/proj'), ...lineStrp('lib'),
      3, 1, 0x1f, 2, 0x0f, 5, 0x1e, // file format: path line_strp, dir udata, MD5 data16
      2,
      ...lineStrp('x.c'), 0, ...new Array(16).fill(0xaa),
      ...lineStrp('util.h'), 1, ...new Array(16).fill(0xbb),
    ],
    [
      ...setAddress(TEXT + 0x40),
      ...special(0, 6), // 0x40 util.h:7 (file register starts at 1)
      ...u8(4), ...uleb(0),
      ...special(6, 13 - 7), // 0x46 x.c:13
      ...u8(4), ...uleb(7), // file number outside the table
      ...special(2, 1), // 0x48 ?:14
      ...u8(2), ...uleb(8),
      ...endSequence, // 0x50
    ],
  );

  const strtab = [0];
  const symbol = (name, value, size, info, shndx) => {
    const at = strtab.length;
    strtab.push(...cstr(name));
    return [...u32(at), ...u32(value), ...u32(size), info, 0, ...u16(shndx)];
  };
  const FUNC = 2;
  const symtab = [
    ...new Array(16).fill(0),
    ...symbol('alpha', TEXT, 0x30, FUNC, 1),
    ...symbol('beta_weak_alias', TEXT + 0x40, 0x10, (2 << 4) | FUNC, 1),
    ...symbol('beta', TEXT + 0x40, 0x10, FUNC, 1),
    ...symbol('asm_entry', TEXT + 0x60, 0, (1 << 4) | FUNC, 1),
    ...symbol('a_variable', TEXT + 0x20, 4, 1, 1), // OBJECT: ignored
    ...symbol('undefined_fn', 0, 0, (1 << 4) | FUNC, 0),
  ];

  const shstrtab = [0];
  const sections = [];
  const section = (name, type, flags, addr, bytes, link = 0) => {
    const nameAt = shstrtab.length;
    shstrtab.push(...cstr(name));
    sections.push({ nameAt, type, flags, addr, bytes, link });
  };
  section('.text', 1, 0x6, TEXT, new Array(0x80).fill(0));
  section('.debug_line', 1, 0, 0, [...unit1, ...unit2]);
  section('.debug_line_str', 1, 0x30, 0, lineStr);
  section('.symtab', 2, 0, 0, symtab, 5);
  section('.strtab', 3, 0, 0, strtab);
  section('.shstrtab', 3, 0, 0, shstrtab);

  const image = new Array(52).fill(0);
  const headers = [new Array(40).fill(0)];
  for (const s of sections) {
    headers.push([
      ...u32(s.nameAt), ...u32(s.type), ...u32(s.flags), ...u32(s.addr),
      ...u32(image.length), ...u32(s.bytes.length), ...u32(s.link), ...u32(0), ...u32(1), ...u32(0),
    ]);
    image.push(...s.bytes);
  }
  const shoff = image.length;
  image.push(...headers.flat());
  const header = [
    0x7f, 0x45, 0x4c, 0x46, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0,
    ...u16(2), ...u16(machine), ...u32(1), ...u32(TEXT + 0x40), ...u32(0), ...u32(shoff), ...u32(0),
    ...u16(52), ...u16(0), ...u16(0), ...u16(40), ...u16(headers.length), ...u16(headers.length - 1),
  ];
  image.splice(0, 52, ...header);
  return Uint8Array.from(image);
}

const at = (elf, offset) => {
  const hit = elf.lookup(TEXT + offset);
  return hit && `${hit.fn}+${hit.fnOffset} ${hit.file}:${hit.line}`;
};

test('elf: rejects input that is not a 32-bit little-endian ELF', () => {
  assert.throws(() => ElfDebug.load(new Uint8Array(64)), /Not an ELF file/);
  assert.throws(() => ElfDebug.load(new Uint8Array(3)), /Not an ELF file/);
  assert.throws(() => ElfDebug.load('nope'), TypeError);
  const wide = buildElf();
  wide[4] = 2;
  assert.throws(() => ElfDebug.load(wide), /64-bit/);
  const big = buildElf();
  big[5] = 2;
  assert.throws(() => ElfDebug.load(big), /big-endian/);
});

test('elf: header fields, text ranges and code address test', () => {
  const elf = ElfDebug.load(buildElf());
  assert.equal(elf.arch, 'riscv');
  assert.equal(ElfDebug.load(buildElf({ machine: 94 })).arch, 'xtensa');
  assert.equal(ElfDebug.load(buildElf({ machine: 40 })).arch, 'unknown');
  assert.equal(elf.entry, TEXT + 0x40);
  assert.equal(elf.hasSymbols, true);
  assert.equal(elf.hasLineInfo, true);
  assert.deepEqual(elf.textRanges, [[TEXT, TEXT + 0x80]]);
  assert.equal(elf.isCodeAddress(TEXT), true);
  assert.equal(elf.isCodeAddress(TEXT + 0x7f), true);
  assert.equal(elf.isCodeAddress(TEXT + 0x80), false);
  assert.equal(elf.isCodeAddress(0), false);
  assert.equal(elf.isCodeAddress(NaN), false);
  assert.equal(ElfDebug.load(buildElf().buffer).arch, 'riscv');
});

test('elf: DWARF 3 line program (standard, special and extended opcodes)', () => {
  const elf = ElfDebug.load(buildElf());
  assert.equal(at(elf, 0x00), 'alpha+0 src/main.c:10');
  assert.equal(at(elf, 0x03), 'alpha+3 src/main.c:10');
  assert.equal(at(elf, 0x04), 'alpha+4 src/main.c:11');
  assert.equal(at(elf, 0x08), 'alpha+8 /abs/inc.h:100');
  assert.equal(at(elf, 0x10), 'alpha+16 src/main.c:12');
  assert.equal(at(elf, 0x20), 'alpha+32 src/main.c:12');
  // Two rows share 0x21: the later one wins, as in binutils.
  assert.equal(at(elf, 0x21), 'alpha+33 src/main.c:16');
  assert.equal(at(elf, 0x2f), 'alpha+47 src/main.c:16');
});

test('elf: DWARF 5 line program (entry formats, .debug_line_str, directories)', () => {
  const elf = ElfDebug.load(buildElf());
  assert.equal(at(elf, 0x40), 'beta+0 /proj/lib/util.h:7');
  assert.equal(at(elf, 0x46), 'beta+6 /proj/x.c:13');
  assert.equal(at(elf, 0x48), 'beta+8 null:14');
  assert.equal(at(elf, 0x4f), 'beta+15 null:14');
});

test('elf: addresses outside sequences, symbols and sections', () => {
  const elf = ElfDebug.load(buildElf());
  // Past the end of a sequence and of the symbol: nothing.
  assert.equal(elf.lookup(TEXT + 0x30), null);
  assert.equal(elf.lookup(TEXT + 0x50), null);
  // A FUNC symbol without size covers the rest of its section, but no further.
  assert.deepEqual(elf.lookup(TEXT + 0x64), { addr: TEXT + 0x64, fn: 'asm_entry', fnOffset: 4, file: null, line: null });
  assert.equal(elf.lookup(TEXT + 0x80), null);
  // The sequence at address 0 belongs to discarded code.
  assert.equal(elf.lookup(0), null);
  assert.equal(elf.lookup(8), null);
  for (const bad of [-1, 0x100000000, 1.5, NaN, undefined]) assert.equal(elf.lookup(bad), null);
});

test('elf: a malformed unit is skipped and the next one still decodes', () => {
  const elf = ElfDebug.load(buildElf({ corruptFirstUnit: true }));
  assert.equal(at(elf, 0x00), 'alpha+0 null:null');
  assert.equal(at(elf, 0x40), 'beta+0 /proj/lib/util.h:7');
});

test('elf: damaged input never hangs or throws from lookup', () => {
  const good = buildElf();
  let seed = 12345;
  const random = (n) => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    return (seed >>> 8) % n;
  };
  const probe = (bytes) => {
    let elf;
    try {
      elf = ElfDebug.load(bytes);
    } catch (err) {
      assert.ok(err instanceof Error);
      return;
    }
    for (let offset = 0; offset < 0x80; offset += 4) elf.lookup(TEXT + offset);
    elf.lookup(0);
  };
  for (let round = 0; round < 3000; round++) {
    const bytes = good.slice();
    for (let flips = 1 + random(4); flips > 0; flips--) bytes[random(bytes.length)] = random(256);
    probe(bytes);
  }
  for (let length = 0; length < good.length; length += 7) probe(good.slice(0, length));
});

// ---------------------------------------------------------------------------
// Real firmware ELFs, compared with the toolchain's addr2line. Inputs come
// from the environment only; without them the tests are skipped.
// ---------------------------------------------------------------------------

const readElf = (path) => {
  const file = readFileSync(path);
  return new Uint8Array(file.buffer, file.byteOffset, file.length);
};
const symbolName = (elf, index) => {
  const start = elf.symName[index];
  return new TextDecoder().decode(elf.data.subarray(start, elf.data.indexOf(0, start)));
};
const basename = (path) => (path === null ? null : path.split('/').pop());
const percent = (part, whole) => `${((100 * part) / whole).toFixed(3)} %`;

/** Runs `addr2line -a -f -i` and returns, per address, its frames from innermost to outermost. */
function addr2line(tool, elfPath, addrs) {
  const run = spawnSync(tool, ['-a', '-f', '-i', '-e', elfPath], {
    input: addrs.map((a) => `0x${a.toString(16)}\n`).join(''),
    maxBuffer: 1 << 30,
    encoding: 'utf8',
  });
  assert.equal(run.status, 0, run.stderr);
  const results = [];
  const lines = run.stdout.split('\n');
  for (let i = 0; i < lines.length; i++) {
    if (/^0x[0-9a-f]{8}$/.test(lines[i])) {
      results.push([]);
    } else if (lines[i] !== '') {
      const loc = /^(.*?):(\d+|\?)(?: \(discriminator \d+\))?$/.exec(lines[i + 1]);
      results[results.length - 1].push({
        fn: lines[i] === '??' ? null : lines[i],
        file: loc[1] === '??' ? null : basename(loc[1]),
        line: loc[2] === '?' || loc[2] === '0' ? null : Number(loc[2]),
      });
      i++;
    }
  }
  assert.equal(results.length, addrs.length);
  return results;
}

function compareWithAddr2line(t, elfPath, tool) {
  const elf = ElfDebug.load(readElf(elfPath));
  const aliases = new Map();
  const endsAt = new Map();
  const addrs = [];
  for (let i = 0; i < elf.symAddr.length; i++) {
    const start = elf.symAddr[i];
    const size = elf.symSize[i];
    const name = symbolName(elf, i);
    if (!aliases.has(start)) aliases.set(start, new Set());
    aliases.get(start).add(name);
    if (size === 0) continue;
    endsAt.set(start + size, name);
    addrs.push(start, start + (size >> 1), start + size - 1);
  }
  assert.ok(addrs.length >= 2000, `only ${addrs.length} sample addresses`);

  const reference = addr2line(tool, elfPath, addrs);
  const stripClone = (name) => name.replace(/[$.](?:constprop|isra|part|cold|lto_priv)[$.]\d+/g, '');
  const fnClasses = { exact: 0, cloneSuffix: 0, alias: 0, dwarfShortName: 0, addr2lineOffByOne: 0, unexplained: 0 };
  let lineMatches = 0;
  let lineRetried = 0;
  let inlined = 0;
  const failures = [];

  addrs.forEach((addr, index) => {
    const ours = elf.lookup(addr) ?? { fn: null, fnOffset: null, file: null, line: null };
    const frames = reference[index];
    let inner = frames[0];
    const outer = frames[frames.length - 1];
    if (frames.length > 1) inlined++;

    // addr2line without line info falls back to the symbol table's FILE symbol
    // ("foo.c.obj:?"); the line table has nothing for either tool then.
    const sameLine = (ref) =>
      (basename(ours.file) === ref.file && ours.line === ref.line) ||
      (ref.line === null && ours.file === null && ours.line === null);
    if (!sameLine(inner) && inner.file === null) {
      // In a long batch addr2line occasionally answers ??:? for an address it
      // resolves when asked alone; ask again before calling it a mismatch.
      inner = addr2line(tool, elfPath, [addr])[0][0];
      if (sameLine(inner)) lineRetried++;
    }
    if (sameLine(inner)) lineMatches++;
    else failures.push(`line 0x${addr.toString(16)}: ${basename(ours.file)}:${ours.line} != ${inner.file}:${inner.line}`);

    // The enclosing (non-inlined) function is the last frame of `addr2line -i`.
    // addr2line takes its name from .debug_info, this library from .symtab.
    if (ours.fn === outer.fn) fnClasses.exact++;
    else if (ours.fn !== null && stripClone(ours.fn) === outer.fn) fnClasses.cloneSuffix++;
    else if (ours.fn !== null && aliases.get(addr - ours.fnOffset).has(outer.fn)) fnClasses.alias++;
    else if (ours.fn !== null && outer.fn !== null && ours.fn.startsWith('_Z') && ours.fn.includes(`${outer.fn.length}${outer.fn}`)) {
      fnClasses.dwarfShortName++;
    } else if (ours.fnOffset === 0 && endsAt.get(addr) === outer.fn) fnClasses.addr2lineOffByOne++;
    else {
      fnClasses.unexplained++;
      failures.push(`fn 0x${addr.toString(16)}: ${ours.fn} != ${outer.fn}`);
    }
  });

  const total = addrs.length;
  const explained = total - fnClasses.unexplained;
  t.diagnostic(`${elf.arch}: ${total} addresses from ${total / 3} FUNC symbols, ${inlined} inside inlined code`);
  t.diagnostic(`${elf.arch}: file:line match ${percent(lineMatches, total)} (${lineRetried} needed a single-address re-query)`);
  t.diagnostic(`${elf.arch}: function exact match ${percent(fnClasses.exact, total)}, exact or explained ${percent(explained, total)}`);
  t.diagnostic(`${elf.arch}: function classes ${JSON.stringify(fnClasses)}`);
  for (const failure of failures.slice(0, 20)) t.diagnostic(failure);
  assert.ok(lineMatches / total >= 0.995, `file:line match rate ${percent(lineMatches, total)}`);
  assert.ok(explained / total >= 0.995, `function match rate ${percent(explained, total)}`);
}

for (const arch of ['XTENSA', 'RISCV']) {
  test(`elf: lookup agrees with addr2line (${arch})`, (t) => {
    const elfPath = process.env[`ELF_${arch}`];
    const tool = process.env[`ADDR2LINE_${arch}`];
    if (!elfPath || !tool) {
      t.skip(`set ELF_${arch} and ADDR2LINE_${arch} to run`);
      return;
    }
    compareWithAddr2line(t, elfPath, tool);
  });
}

test('elf: load and first-lookup time on the largest ELF', (t) => {
  const paths = [process.env.ELF_XTENSA, process.env.ELF_RISCV].filter(Boolean);
  if (paths.length === 0) {
    t.skip('set ELF_XTENSA or ELF_RISCV to run');
    return;
  }
  const bytes = paths.map(readElf).sort((a, b) => b.length - a.length)[0];
  const start = performance.now();
  const elf = ElfDebug.load(bytes);
  const loaded = performance.now();
  elf.lookup(elf.entry);
  const first = performance.now();
  for (let i = 0; i < 100000; i++) elf.lookup(elf.symAddr[i % elf.symAddr.length]);
  const many = performance.now();
  const mib = (n) => `${(n / 1048576).toFixed(2)} MiB`;
  const table = elf.lineTable;
  const rowBytes = table.rowAddr.byteLength + table.rowFile.byteLength + table.rowLine.byteLength;
  const symBytes = elf.symAddr.byteLength + elf.symSize.byteLength + elf.symName.byteLength + elf.symSection.byteLength + elf.symMaxEnd.byteLength;
  t.diagnostic(`ELF ${mib(bytes.length)}: load ${(loaded - start).toFixed(1)} ms, first lookup (line table decode) ${(first - loaded).toFixed(1)} ms`);
  t.diagnostic(`100000 further lookups ${(many - first).toFixed(1)} ms`);
  t.diagnostic(
    `retained besides the file: ${table.rowCount} line rows ${mib(rowBytes)}, ${elf.symAddr.length} functions ${mib(symBytes)}, ${table.fileName.length} file names by offset`,
  );
  assert.ok(first - start < 2000, 'load + first lookup must stay under two seconds');
});
