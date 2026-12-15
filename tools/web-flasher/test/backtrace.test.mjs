import test from 'node:test';
import assert from 'node:assert/strict';
import { extractCrashAddresses, extractCrashSummary, decodeCrash } from '../src/lib/backtrace.js';

// Samples follow the text produced by ESP-IDF's panic handler
// (esp_system/panic.c, port/arch/{xtensa,riscv}/panic_arch.c, debug_helpers.c).

const XTENSA_PANIC = [
  "Guru Meditation Error: Core  1 panic'ed (LoadProhibited). Exception was unhandled.",
  '',
  'Core  1 register dump:',
  'PC      : 0x400d15f1  PS      : 0x00060b30  A0      : 0x800d1609  A1      : 0x3ffb21d0  ',
  'A2      : 0x00000000  A3      : 0x00000003  A4      : 0x00000020  A5      : 0x0000ff00  ',
  'A6      : 0x00ff0000  A7      : 0xff000000  A8      : 0x800d15ee  A9      : 0x3ffb21b0  ',
  'A10     : 0x00000001  A11     : 0x3f400120  A12     : 0x00000000  A13     : 0x3ffb21e0  ',
  'A14     : 0x00000000  A15     : 0x00000000  SAR     : 0x0000000a  EXCCAUSE: 0x0000001c  ',
  'EXCVADDR: 0x00000004  LBEG    : 0x400014fd  LEND    : 0x4000150d  LCOUNT  : 0xfffffffe  ',
  '',
  '',
  'Backtrace: 0x400d15ee:0x3ffb21d0 0x400d1606:0x3ffb21f0 0x400d2a41:0x3ffb2210 0x40086f25:0x3ffb2230',
  '',
  '',
  '',
  'ELF file SHA256: 9f2b6c1d0a3e4f57',
  '',
  'Rebooting...',
].join('\r\n');

const XTENSA_ABORT = [
  '',
  'abort() was called at PC 0x400d1a2b on core 0',
  '',
  '',
  'Backtrace: 0x40081f2e:0x3ffb5e40 0x40086a15:0x3ffb5e60 0x4008b2d1:0x3ffb5e80 0x400d1a2b:0x3ffb5ef0 |<-CORRUPTED',
  '',
].join('\r\n');

const RISCV_PANIC = [
  "Guru Meditation Error: Core  0 panic'ed (Store access fault). Exception was unhandled.",
  '',
  'Core  0 register dump:',
  'MEPC    : 0x4200a1b6  RA      : 0x4200a1ae  SP      : 0x3fc9a2b0  GP      : 0x3fc8b400  ',
  'TP      : 0x3fc86d08  T0      : 0x4005890e  T1      : 0x0000000f  T2      : 0x00000000  ',
  'S0/FP   : 0x00000000  S1      : 0x00000000  A0      : 0x00000001  A1      : 0x3fc9a290  ',
  'MSTATUS : 0x00001881  MTVEC   : 0x40800001  MCAUSE  : 0x00000007  MTVAL   : 0x00000010  ',
  'MHARTID : 0x00000000  ',
  '',
  'Stack memory:',
  '3fc9a2b0: 0x00000000 0x00000000 0x3fc9a2d0 0x4200a2f4 0x00000000 0x00000000 0x00000000 0x42010c7e',
  '3fc9a2d0: 0x00000000 0xa5a5a5a5 0x4200a2f4 0x40808ffe 0x00000000 0x00000000 0x00000000 0x00000000',
  '',
  '',
  '',
  'ELF file SHA256: 0A1B2C3D4E5F6071',
  '',
].join('\r\n');

const ESP8266_CRASH = [
  'Exception (28):',
  'epc1=0x40201d9d epc2=0x00000000 epc3=0x00000000 excvaddr=0x00000000 depc=0x00000000',
  '',
  '>>>stack>>>',
  '',
  'ctx: cont',
  'sp: 3ffffe60 end: 3fffffc0 offset: 01a0',
  '3ffffff0:  feefeffe feefeffe 3ffe8504 40201e21  ',
  '3fffffb0:  3fffdad0 00000000 3ffee55c 40202b6c  <',
  '<<<stack<<<',
].join('\n');

test('backtrace: Xtensa panic gives PC, fault address and frames in order', () => {
  const found = extractCrashAddresses(XTENSA_PANIC);
  assert.deepEqual(
    found.map((f) => [f.label, f.addr]),
    [
      ['PC', 0x400d15f1],
      ['EXCVADDR', 0x00000004],
      ['backtrace #0', 0x400d15ee],
      ['backtrace #1', 0x400d1606],
      ['backtrace #2', 0x400d2a41],
      ['backtrace #3', 0x40086f25],
    ],
  );
  assert.equal(found[1].isData, true);
  // The firmware already subtracted 3 from every backtrace PC.
  assert.ok(found.slice(2).every((f) => f.isReturnAddress === false));
});

test('backtrace: Xtensa abort gives abort PC and frames up to the corruption marker', () => {
  const found = extractCrashAddresses(XTENSA_ABORT);
  assert.deepEqual(
    found.map((f) => [f.label, f.addr]),
    [
      ['abort PC', 0x400d1a2b],
      ['backtrace #0', 0x40081f2e],
      ['backtrace #1', 0x40086a15],
      ['backtrace #2', 0x4008b2d1],
      ['backtrace #3', 0x400d1a2b],
    ],
  );
  assert.deepEqual(extractCrashSummary(XTENSA_ABORT), {
    reason: 'abort() was called',
    core: 0,
    arch: 'xtensa',
    elfSha256: null,
  });
});

test('backtrace: uppercase hex from esp_backtrace_print and unpadded abort PC', () => {
  const found = extractCrashAddresses(
    'Backtrace: 0x400D15EE:0x3FFB21D0 0x400D1606:0x3FFB21F0\nabort() was called at PC 0x1234 on core 1\n',
  );
  assert.deepEqual(
    found.map((f) => [f.label, f.addr]),
    [
      ['backtrace #0', 0x400d15ee],
      ['backtrace #1', 0x400d1606],
      ['abort PC', 0x1234],
    ],
  );
});

test('backtrace: RISC-V panic gives MEPC, RA, MTVAL and stack candidates', () => {
  const found = extractCrashAddresses(RISCV_PANIC);
  assert.deepEqual(
    found.slice(0, 3).map((f) => [f.label, f.addr]),
    [
      ['MEPC', 0x4200a1b6],
      ['RA', 0x4200a1ae],
      ['MTVAL', 0x00000010],
    ],
  );
  assert.equal(found[1].isReturnAddress, true);
  assert.equal(found[2].isData, true);
  const stack = found.slice(3);
  assert.ok(stack.every((f) => f.label === 'stack' && f.candidate === true && f.isReturnAddress === true));
  // 16 words, with 0x00000000 and 0x4200a2f4 repeated: each value is listed once.
  assert.deepEqual(
    stack.map((f) => f.addr),
    [0x00000000, 0x3fc9a2d0, 0x4200a2f4, 0x42010c7e, 0xa5a5a5a5, 0x40808ffe],
  );
});

test('backtrace: ESP8266 exception block', () => {
  const found = extractCrashAddresses(ESP8266_CRASH);
  assert.deepEqual(found[0], { addr: 0x40201d9d, label: 'epc1' });
  assert.deepEqual(
    found.slice(1).map((f) => f.addr),
    [0xfeefeffe, 0x3ffe8504, 0x40201e21, 0x3fffdad0, 0x00000000, 0x3ffee55c, 0x40202b6c],
  );
  assert.ok(found.slice(1).every((f) => f.candidate));
  assert.deepEqual(extractCrashSummary(ESP8266_CRASH), {
    reason: 'Exception (28)',
    core: null,
    arch: 'xtensa',
    elfSha256: null,
  });
});

test('backtrace: a crash repeated in a reboot loop is reported once', () => {
  const found = extractCrashAddresses(`${XTENSA_PANIC}\r\n${XTENSA_PANIC}`);
  assert.equal(found.length, 6);
});

test('backtrace: ordinary log lines yield nothing', () => {
  const log = [
    'I (312) wifi:mode : sta (24:6f:28:aa:bb:cc)',
    'I (500) app: free heap 0x3ffb0000: 0x12345678',
    'rst:0x1 (POWERON_RESET),boot:0x13 (SPI_FAST_FLASH_BOOT)',
    'load:0x3fff0030,len:1184',
    'entry 0x400805f0',
  ].join('\n');
  assert.deepEqual(extractCrashAddresses(log), []);
  assert.deepEqual(extractCrashAddresses(''), []);
  assert.deepEqual(extractCrashSummary(log), { reason: null, core: null, arch: null, elfSha256: null });
});

test('summary: reason, core, architecture and ELF hash', () => {
  assert.deepEqual(extractCrashSummary(XTENSA_PANIC), {
    reason: 'LoadProhibited',
    core: 1,
    arch: 'xtensa',
    elfSha256: '9f2b6c1d0a3e4f57',
  });
  assert.deepEqual(extractCrashSummary(RISCV_PANIC), {
    reason: 'Store access fault',
    core: 0,
    arch: 'riscv',
    elfSha256: '0a1b2c3d4e5f6071',
  });
  const wdt = "Guru Meditation Error: Core  0 panic'ed (Interrupt wdt timeout on CPU0). \r\n";
  assert.equal(extractCrashSummary(wdt).reason, 'Interrupt wdt timeout on CPU0');
  const failed = '\r\nassert failed: app_main main.c:42 (ptr != NULL)\r\n\r\nBacktrace: 0x40081f2e:0x3ffb5e40\r\n';
  assert.equal(extractCrashSummary(failed).reason, 'assert failed: app_main main.c:42 (ptr != NULL)');
});

/** Stand-in for ElfDebug: code is 0x42000000..0x42020000, one function per 0x1000 bytes. */
const fakeElf = {
  lookups: [],
  isCodeAddress: (addr) => addr >= 0x42000000 && addr < 0x42020000,
  lookup(addr) {
    this.lookups.push(addr);
    const index = (addr - 0x42000000) >>> 12;
    // Function 0x10 has no symbol.
    if (index === 0x10) return { addr, fn: null, fnOffset: null, file: null, line: null };
    return { addr, fn: `fn_${index.toString(16)}`, fnOffset: addr & 0xfff, file: `/src/f${index}.c`, line: index + 1 };
  },
};

test('decodeCrash: resolves frames, keeps data labels, filters stack candidates', () => {
  fakeElf.lookups = [];
  const frames = decodeCrash(RISCV_PANIC, fakeElf);
  assert.deepEqual(frames, [
    { label: 'MEPC', addr: 0x4200a1b6, fn: 'fn_a', file: '/src/f10.c', line: 11 },
    { label: 'RA', addr: 0x4200a1ae, fn: 'fn_a', file: '/src/f10.c', line: 11 },
    { label: 'MTVAL', addr: 0x00000010, fn: null, file: null, line: null },
    { label: 'stack', addr: 0x4200a2f4, fn: 'fn_a', file: '/src/f10.c', line: 11 },
    // 0x42010c7e is a code address without a function, 0x40808ffe is not in the ELF.
  ]);
  // MEPC is looked up as printed; return addresses one byte earlier.
  assert.deepEqual(fakeElf.lookups, [0x4200a1b6, 0x4200a1ad, 0x4200a2f3, 0x42010c7d]);
});

test('decodeCrash: Xtensa backtrace PCs are looked up unchanged', () => {
  fakeElf.lookups = [];
  const frames = decodeCrash('Backtrace: 0x42001003:0x3ffb21d0 0x42002000:0x3ffb21f0 0x400d1606:0x3ffb2210\n', fakeElf);
  assert.deepEqual(frames, [
    { label: 'backtrace #0', addr: 0x42001003, fn: 'fn_1', file: '/src/f1.c', line: 2 },
    { label: 'backtrace #1', addr: 0x42002000, fn: 'fn_2', file: '/src/f2.c', line: 3 },
    // Not in this ELF (wrong firmware or ROM): kept so the frame count stays right.
    { label: 'backtrace #2', addr: 0x400d1606, fn: null, file: null, line: null },
  ]);
  assert.deepEqual(fakeElf.lookups, [0x42001003, 0x42002000]);
});
