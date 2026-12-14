/**
 * Finds code addresses in ESP32 / ESP8266 crash output and resolves them
 * against a firmware ELF.
 *
 * Address conventions (checked against ESP-IDF's panic handler sources):
 * - Xtensa `Backtrace:` entries are printed by the firmware through
 *   `esp_cpu_process_stack_pc()`, which already subtracts 3 from every PC so
 *   it lands inside the call instruction. `idf.py monitor` and PlatformIO's
 *   `esp32_exception_decoder` therefore pass them to addr2line unchanged, and
 *   so does this module: they are NOT marked `isReturnAddress`. The same holds
 *   for `abort() was called at PC`, which is `__builtin_return_address(0) - 3`.
 * - RISC-V `RA` and every word taken from a stack dump are raw return
 *   addresses: they point at the instruction after the call. They are marked
 *   `isReturnAddress` and looked up one instruction earlier, as GDB does for
 *   caller frames.
 */

/**
 * @typedef {object} CrashAddress
 * @property {number} addr the value as printed in the log
 * @property {string} label where it came from: 'PC', 'EXCVADDR', 'backtrace #0', 'MEPC', 'RA', 'MTVAL', 'abort PC', 'epc1', 'stack'
 * @property {boolean} [isReturnAddress] points after a call instruction; resolve the instruction before it
 * @property {boolean} [candidate] a raw stack word that may or may not be a code address
 * @property {boolean} [isData] a data address (fault address): shown, never resolved as code
 */

/**
 * @typedef {object} CrashSummary
 * @property {string|null} reason panic reason, e.g. 'LoadProhibited' or 'abort() was called'
 * @property {number|null} core core that crashed
 * @property {'xtensa'|'riscv'|null} arch architecture inferred from the register names
 * @property {string|null} elfSha256 (prefix of the) SHA-256 of the ELF the firmware was built from
 */

/**
 * @typedef {object} DecodedFrame
 * @property {string} label
 * @property {number} addr the value as printed in the log
 * @property {string|null} fn
 * @property {string|null} file
 * @property {number|null} line
 */

const HEX8 = '[0-9a-fA-F]{8}';

/** `PC      : 0x400d15f1` style register dump entries worth reporting. */
const REGISTERS = [
  { name: 'PC', re: /(?:^|\s)PC\s*: 0x([0-9a-fA-F]{8})/ },
  { name: 'EXCVADDR', re: /(?:^|\s)EXCVADDR\s*: 0x([0-9a-fA-F]{8})/, flags: { isData: true } },
  { name: 'MEPC', re: /(?:^|\s)MEPC\s*: 0x([0-9a-fA-F]{8})/ },
  { name: 'RA', re: /(?:^|\s)RA\s*: 0x([0-9a-fA-F]{8})/, flags: { isReturnAddress: true } },
  { name: 'MTVAL', re: /(?:^|\s)MTVAL\s*: 0x([0-9a-fA-F]{8})/, flags: { isData: true } },
];

const BACKTRACE_LINE = /Backtrace:((?:\s*0x[0-9a-fA-F]{8}:0x[0-9a-fA-F]{8})+)/;
const BACKTRACE_ENTRY = new RegExp(`0x(${HEX8}):0x${HEX8}`, 'g');
const ABORT_LINE = /abort\(\) was called at PC 0x([0-9a-fA-F]{1,8}) on core\s+(\d+)/;
/** ESP-IDF RISC-V `Stack memory:` row: `3fc9a2b0: 0x00000000 0x42001234 ...`. */
const IDF_STACK_ROW = new RegExp(`(?:^|\\s)${HEX8}:((?: 0x${HEX8})+)\\s*$`);
/** ESP8266 `>>>stack>>>` row: `3ffffe60:  40201d9d 3ffe8504 ...` (optional trailing `<`). */
const ESP8266_STACK_ROW = new RegExp(`^${HEX8}:((?:\\s+${HEX8})+)\\s*<?\\s*$`);
const ESP8266_EPC = /\bepc1=0x([0-9a-fA-F]{8})/;
const WORD = new RegExp(`(?:0x)?(${HEX8})`, 'g');

/**
 * Lists every address of interest in a crash log, in order of appearance.
 * An address that shows up again under the same label is reported once.
 * @param {string} text console output containing one or more crash reports
 * @returns {CrashAddress[]}
 */
export function extractCrashAddresses(text) {
  const found = [];
  const seen = new Set();
  const add = (addr, label, flags) => {
    const key = `${label}@${addr}`;
    if (seen.has(key)) return;
    seen.add(key);
    found.push({ addr, label, ...flags });
  };
  const addStackWords = (words) => {
    for (const match of words.matchAll(WORD)) {
      add(parseInt(match[1], 16), 'stack', { candidate: true, isReturnAddress: true });
    }
  };

  let inEsp8266Stack = false;
  for (const line of String(text).split(/\r?\n/)) {
    if (line.includes('>>>stack>>>')) {
      inEsp8266Stack = true;
      continue;
    }
    if (line.includes('<<<stack<<<')) {
      inEsp8266Stack = false;
      continue;
    }
    if (inEsp8266Stack) {
      const row = ESP8266_STACK_ROW.exec(line.trim());
      if (row) addStackWords(row[1]);
      continue;
    }

    // Several matches can share a line; keep them in the order they are printed.
    const hits = [];
    for (const { name, re, flags } of REGISTERS) {
      const match = re.exec(line);
      if (match) hits.push({ at: match.index, addr: parseInt(match[1], 16), label: name, flags });
    }
    const abort = ABORT_LINE.exec(line);
    if (abort) hits.push({ at: abort.index, addr: parseInt(abort[1], 16), label: 'abort PC' });
    const epc = ESP8266_EPC.exec(line);
    if (epc) hits.push({ at: epc.index, addr: parseInt(epc[1], 16), label: 'epc1' });
    hits.sort((a, b) => a.at - b.at);
    for (const hit of hits) add(hit.addr, hit.label, hit.flags);

    const backtrace = BACKTRACE_LINE.exec(line);
    if (backtrace) {
      let frame = 0;
      for (const entry of backtrace[1].matchAll(BACKTRACE_ENTRY)) {
        add(parseInt(entry[1], 16), `backtrace #${frame++}`, { isReturnAddress: false });
      }
      continue;
    }
    const stackRow = IDF_STACK_ROW.exec(line);
    if (stackRow) addStackWords(stackRow[1]);
  }
  return found;
}

/**
 * Summarises the first crash report in a log.
 * @param {string} text console output
 * @returns {CrashSummary}
 */
export function extractCrashSummary(text) {
  const log = String(text);
  const summary = { reason: null, core: null, arch: null, elfSha256: null };

  const guru = /Guru Meditation Error: Core\s+(\d+) panic'ed \((.*?)\)\. /.exec(log);
  const abort = ABORT_LINE.exec(log);
  const assert = /assert failed: [^\r\n]+/.exec(log);
  const esp8266 = /^Exception \((\d+)\):/m.exec(log);
  const first = [guru, abort, assert, esp8266]
    .filter(Boolean)
    .sort((a, b) => a.index - b.index)[0];
  if (first === guru && guru) {
    summary.core = Number(guru[1]);
    summary.reason = guru[2];
  } else if (first === assert && assert) {
    summary.reason = assert[0].trim();
  } else if (first === abort && abort) {
    summary.core = Number(abort[2]);
    summary.reason = 'abort() was called';
  } else if (esp8266) {
    summary.reason = `Exception (${esp8266[1]})`;
  }

  if (/\bMEPC\s*: 0x|\bMCAUSE\s*: 0x/.test(log)) summary.arch = 'riscv';
  else if (/\bEXCVADDR\s*: 0x|\bEXCCAUSE\s*: 0x|Backtrace: ?0x|\bepc1=0x/.test(log)) summary.arch = 'xtensa';

  const sha = /ELF file SHA256:\s*([0-9a-fA-F]+)/.exec(log);
  if (sha) summary.elfSha256 = sha[1].toLowerCase();
  return summary;
}

/**
 * Resolves every address of a crash log against the firmware ELF.
 * Stack-dump candidates are kept only when they are code addresses that fall
 * inside a known function; data addresses are returned unresolved.
 * @param {string} text console output
 * @param {import('./elf.js').ElfDebug} elf
 * @returns {DecodedFrame[]}
 */
export function decodeCrash(text, elf) {
  const frames = [];
  for (const entry of extractCrashAddresses(text)) {
    const { addr, label } = entry;
    const isCode = !entry.isData && elf.isCodeAddress(addr);
    if (entry.candidate && !isCode) continue;
    // A return address belongs to the line of the call just before it.
    const hit = isCode ? elf.lookup(entry.isReturnAddress ? addr - 1 : addr) : null;
    if (entry.candidate && !hit?.fn) continue;
    frames.push({ label, addr, fn: hit?.fn ?? null, file: hit?.file ?? null, line: hit?.line ?? null });
  }
  return frames;
}
