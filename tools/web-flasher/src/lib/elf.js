/**
 * Minimal ELF32 + DWARF `.debug_line` reader: a dependency-free addr2line for
 * ESP32 firmware (Xtensa and RISC-V). Runs unchanged in browsers and Node.
 *
 * Function names come from `.symtab`, file:line from the DWARF line number
 * programs (versions 2 to 5). `.debug_info` is not read, so inlined functions
 * are reported under the name of the function they were inlined into, together
 * with the file:line of the inlined code (what `addr2line -i` prints as the
 * first location and the last function name).
 */

const EM_XTENSA = 94;
const EM_RISCV = 243;

const SHT_SYMTAB = 2;
const SHT_NOBITS = 8;
const SHF_ALLOC = 0x2;
const SHF_EXECINSTR = 0x4;
const SHF_COMPRESSED = 0x800;
const SHN_LORESERVE = 0xff00;
const STT_FUNC = 2;
const STB_WEAK = 2;

const ELF_HEADER_SIZE = 52;
const SECTION_HEADER_SIZE = 40;
const SYMBOL_SIZE = 16;

// DWARF line number program opcodes.
const DW_LNS_copy = 1;
const DW_LNS_advance_pc = 2;
const DW_LNS_advance_line = 3;
const DW_LNS_set_file = 4;
const DW_LNS_set_column = 5;
const DW_LNS_negate_stmt = 6;
const DW_LNS_set_basic_block = 7;
const DW_LNS_const_add_pc = 8;
const DW_LNS_fixed_advance_pc = 9;
const DW_LNS_prologue_end = 10;
const DW_LNS_epilogue_begin = 11;
const DW_LNS_set_isa = 12;
const DW_LNE_end_sequence = 1;
const DW_LNE_set_address = 2;
const DW_LNE_define_file = 3;

// DWARF 5 line header entry content types and the forms they may use.
const DW_LNCT_path = 1;
const DW_LNCT_directory_index = 2;
const DW_FORM_data2 = 0x05;
const DW_FORM_data4 = 0x06;
const DW_FORM_data8 = 0x07;
const DW_FORM_string = 0x08;
const DW_FORM_block = 0x09;
const DW_FORM_data1 = 0x0b;
const DW_FORM_sdata = 0x0d;
const DW_FORM_strp = 0x0e;
const DW_FORM_udata = 0x0f;
const DW_FORM_data16 = 0x1e;
const DW_FORM_line_strp = 0x1f;

/** Marks "no entry" in the file and directory tables. */
const NONE = -1;
/** File id of the row that closes a sequence: addresses from there on are unmapped. */
const END_OF_SEQUENCE = 0xffffffff;
/** File id of a row whose file register points outside the unit's file table. */
const UNKNOWN_FILE = 0xfffffffe;

const TWO_POW_32 = 0x100000000;
/** LEB128 values are capped at ten bytes (70 bits), enough for any 64-bit quantity. */
const LEB128_MAX_SCALE = 2 ** 70;
const utf8 = new TextDecoder();

/** Thrown inside the line decoder for a damaged unit; never leaves this module. */
class MalformedDwarf extends Error {}

/**
 * Bounds-checked little-endian cursor over a slice of the ELF image.
 */
class Cursor {
  /**
   * @param {Uint8Array} data whole ELF image
   * @param {number} pos first byte to read
   * @param {number} end one past the last readable byte
   */
  constructor(data, pos, end) {
    this.data = data;
    this.pos = pos;
    this.end = end;
  }

  need(count) {
    if (count < 0 || this.pos + count > this.end) throw new MalformedDwarf('truncated');
  }

  u8() {
    this.need(1);
    return this.data[this.pos++];
  }

  u16() {
    this.need(2);
    const d = this.data;
    const p = this.pos;
    this.pos = p + 2;
    return d[p] | (d[p + 1] << 8);
  }

  u32() {
    this.need(4);
    const d = this.data;
    const p = this.pos;
    this.pos = p + 4;
    return (d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24)) >>> 0;
  }

  /** Unsigned little-endian integer of `size` bytes (exact up to 2^53). */
  uint(size) {
    this.need(size);
    let value = 0;
    let scale = 1;
    for (let i = 0; i < size; i++) {
      value += this.data[this.pos++] * scale;
      scale *= 256;
    }
    return value;
  }

  uleb() {
    const d = this.data;
    const end = this.end;
    let value = 0;
    let scale = 1;
    for (;;) {
      if (this.pos >= end) throw new MalformedDwarf('truncated LEB128');
      const byte = d[this.pos++];
      value += (byte & 0x7f) * scale;
      if (byte < 0x80) return value;
      scale *= 128;
      if (scale > LEB128_MAX_SCALE) throw new MalformedDwarf('LEB128 too long');
    }
  }

  sleb() {
    const d = this.data;
    const end = this.end;
    let value = 0;
    let scale = 1;
    for (;;) {
      if (this.pos >= end) throw new MalformedDwarf('truncated LEB128');
      const byte = d[this.pos++];
      value += (byte & 0x7f) * scale;
      scale *= 128;
      if (byte < 0x80) return byte & 0x40 ? value - scale : value;
      if (scale > LEB128_MAX_SCALE) throw new MalformedDwarf('LEB128 too long');
    }
  }

  skip(count) {
    this.need(count);
    this.pos += count;
  }

  /** Skips a NUL-terminated string and returns the offset it started at. */
  cstring() {
    const start = this.pos;
    const at = this.data.indexOf(0, start);
    if (at < 0 || at >= this.end) throw new MalformedDwarf('unterminated string');
    this.pos = at + 1;
    return start;
  }
}

/**
 * Address-sorted file:line table decoded from every unit of `.debug_line`.
 * Rows live in typed arrays; file and directory names stay in the ELF image
 * and are referenced by offset until a lookup needs them.
 */
class LineTable {
  /**
   * @param {Uint8Array} data whole ELF image
   * @param {{debugLine: Section, lineStr: Section|null, debugStr: Section|null}} sections
   * @param {(addr: number) => boolean} acceptSequence whether a sequence starting at `addr` is live code
   */
  constructor(data, sections, acceptSequence) {
    this.data = data;
    this.lineStr = sections.lineStr;
    this.debugStr = sections.debugStr;
    this.acceptSequence = acceptSequence;

    // File and directory tables of all units, concatenated. Names are absolute
    // offsets into the image (NONE when unknown).
    this.fileName = [];
    this.fileDir = [];
    this.dirName = [];
    this.dirBase = [];
    this.pathCache = new Map();

    // Rows in decoding order, then replaced by the address-sorted table.
    this.rowAddr = new Uint32Array(1 << 16);
    this.rowFile = new Uint32Array(1 << 16);
    this.rowLine = new Uint32Array(1 << 16);
    this.rowCount = 0;
    this.seqStart = 0;
    this.seqValid = true;
    /** Flat list of kept sequences: first row, one past the last row. */
    this.sequences = [];

    this.decodeSection(sections.debugLine);
    this.sortSequences();
  }

  /**
   * Finds the row covering `addr`.
   * @param {number} addr
   * @returns {{file: string|null, line: number|null}|null}
   */
  find(addr) {
    const addrs = this.rowAddr;
    let lo = 0;
    let hi = this.rowCount;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (addrs[mid] <= addr) lo = mid + 1;
      else hi = mid;
    }
    if (lo === 0) return null;
    const file = this.rowFile[lo - 1];
    if (file === END_OF_SEQUENCE) return null;
    return { file: this.filePath(file), line: this.rowLine[lo - 1] || null };
  }

  decodeSection(section) {
    let pos = section.offset;
    const sectionEnd = section.offset + section.size;
    while (pos + 4 <= sectionEnd) {
      const cursor = new Cursor(this.data, pos, sectionEnd);
      let unitEnd;
      try {
        let length = cursor.u32();
        let offsetSize = 4;
        if (length === 0xffffffff) {
          length = cursor.uint(8);
          offsetSize = 8;
        }
        unitEnd = cursor.pos + length;
        if (unitEnd > sectionEnd) return;
        cursor.end = unitEnd;
        this.decodeUnit(cursor, offsetSize);
      } catch (err) {
        if (!(err instanceof MalformedDwarf)) throw err;
        if (unitEnd === undefined) return;
      }
      // A unit that stops without DW_LNE_end_sequence leaves an open sequence.
      this.rowCount = this.seqStart;
      this.seqValid = true;
      pos = unitEnd;
    }
  }

  decodeUnit(cursor, offsetSize) {
    const version = cursor.u16();
    if (version < 2 || version > 5) throw new MalformedDwarf(`line table version ${version}`);
    if (version >= 5) cursor.skip(2); // address_size, segment_selector_size
    const headerLength = cursor.uint(offsetSize);
    const programStart = cursor.pos + headerLength;
    if (programStart > cursor.end) throw new MalformedDwarf('header overruns unit');
    const minInstLength = cursor.u8();
    const maxOpsPerInst = (version >= 4 ? cursor.u8() : 1) || 1;
    cursor.skip(1); // default_is_stmt: is_stmt is ignored, as binutils does
    const lineBase = (cursor.u8() << 24) >> 24;
    const lineRange = cursor.u8();
    const opcodeBase = cursor.u8();
    if (lineRange === 0 || opcodeBase === 0) throw new MalformedDwarf('bad line header');
    const opcodeLengths = this.data.subarray(cursor.pos, cursor.pos + opcodeBase - 1);
    cursor.skip(opcodeBase - 1);

    const fileBase = this.fileName.length;
    let dirs = { base: 0, limit: 0 };
    try {
      const header = new Cursor(this.data, cursor.pos, programStart);
      dirs = version >= 5 ? this.readTablesV5(header, offsetSize) : this.readTablesV2(header);
    } catch (err) {
      // Rows are still usable without names; their files resolve to null.
      if (!(err instanceof MalformedDwarf)) throw err;
      this.fileName.length = fileBase;
      this.fileDir.length = fileBase;
    }
    cursor.pos = programStart;
    this.runProgram(cursor, {
      fileBase,
      dirs,
      minInstLength,
      maxOpsPerInst,
      lineBase,
      lineRange,
      opcodeBase,
      opcodeLengths,
    });
  }

  /**
   * DWARF 2-4: include_directories then file_names, both NUL-terminated lists.
   * @returns {{base: number, limit: number}} directory `n` of the unit is entry `base + n` for 1 <= n < limit
   */
  readTablesV2(header) {
    // Directory 0 is the compilation directory, which only .debug_info knows.
    const dirs = { base: this.dirName.length - 1, limit: 1 };
    while (header.u8() !== 0) {
      header.pos--;
      this.dirName.push(header.cstring());
      this.dirBase.push(NONE);
      dirs.limit++;
    }
    // File numbers start at 1.
    this.fileName.push(NONE);
    this.fileDir.push(NONE);
    while (header.u8() !== 0) {
      header.pos--;
      this.readFileEntryV2(header, dirs);
    }
    return dirs;
  }

  readFileEntryV2(cursor, dirs) {
    this.fileName.push(cursor.cstring());
    const dir = cursor.uleb();
    this.fileDir.push(dir >= 1 && dir < dirs.limit ? dirs.base + dir : NONE);
    cursor.uleb(); // modification time
    cursor.uleb(); // length
  }

  /**
   * DWARF 5: self-describing directory and file name tables, both 0-based.
   * @returns {{base: number, limit: number}} see {@link LineTable#readTablesV2}
   */
  readTablesV5(header, offsetSize) {
    const dirBase = this.dirName.length;
    const dirs = this.readEntriesV5(header, offsetSize);
    for (const entry of dirs) {
      this.dirName.push(entry.path);
      this.dirBase.push(dirBase);
    }
    const files = this.readEntriesV5(header, offsetSize);
    for (const entry of files) {
      this.fileName.push(entry.path);
      this.fileDir.push(entry.dir < dirs.length ? dirBase + entry.dir : NONE);
    }
    return { base: dirBase, limit: dirs.length };
  }

  readEntriesV5(header, offsetSize) {
    const formatCount = header.u8();
    const formats = [];
    for (let i = 0; i < formatCount; i++) {
      formats.push({ type: header.uleb(), form: header.uleb() });
    }
    const count = header.uleb();
    // Every entry takes at least one byte, which bounds a hostile count.
    if (formatCount > 0 && count > header.end - header.pos) throw new MalformedDwarf('entry count');
    const entries = [];
    for (let i = 0; i < count && formatCount > 0; i++) {
      const entry = { path: NONE, dir: 0 };
      for (const { type, form } of formats) {
        const value = this.readForm(header, form, offsetSize);
        if (type === DW_LNCT_path) entry.path = value;
        else if (type === DW_LNCT_directory_index) entry.dir = value;
      }
      entries.push(entry);
    }
    return entries;
  }

  /**
   * Reads one attribute value. String forms yield the absolute image offset of
   * the string (NONE if it points outside its section), other forms a number.
   */
  readForm(cursor, form, offsetSize) {
    switch (form) {
      case DW_FORM_string:
        return cursor.cstring();
      case DW_FORM_line_strp:
        return stringOffset(this.lineStr, cursor.uint(offsetSize));
      case DW_FORM_strp:
        return stringOffset(this.debugStr, cursor.uint(offsetSize));
      case DW_FORM_udata:
        return cursor.uleb();
      case DW_FORM_sdata:
        return cursor.sleb();
      case DW_FORM_data1:
        return cursor.u8();
      case DW_FORM_data2:
        return cursor.u16();
      case DW_FORM_data4:
        return cursor.u32();
      case DW_FORM_data8:
        return cursor.uint(8);
      case DW_FORM_data16:
        cursor.skip(16);
        return 0;
      case DW_FORM_block:
        cursor.skip(cursor.uleb());
        return 0;
      default:
        throw new MalformedDwarf(`unsupported form 0x${form.toString(16)}`);
    }
  }

  /** Executes the line number program of one unit and collects its rows. */
  runProgram(cursor, unit) {
    const { fileBase, dirs, minInstLength, maxOpsPerInst, lineBase, lineRange, opcodeBase, opcodeLengths } =
      unit;
    const data = this.data;
    const end = cursor.end;
    const constAddPc = Math.floor((255 - opcodeBase) / lineRange);

    let address = 0;
    let opIndex = 0;
    let file = 1;
    let line = 1;

    const advance = (operationAdvance) => {
      if (maxOpsPerInst === 1) {
        address = (address + minInstLength * operationAdvance) % TWO_POW_32;
      } else {
        const ops = opIndex + operationAdvance;
        address = (address + minInstLength * Math.floor(ops / maxOpsPerInst)) % TWO_POW_32;
        opIndex = ops % maxOpsPerInst;
      }
    };
    const fileId = () => {
      const count = this.fileName.length - fileBase;
      return file < count ? fileBase + file : UNKNOWN_FILE;
    };

    while (cursor.pos < end) {
      const opcode = data[cursor.pos++];
      if (opcode >= opcodeBase) {
        const adjusted = opcode - opcodeBase;
        advance(Math.floor(adjusted / lineRange));
        line += lineBase + (adjusted % lineRange);
        this.addRow(address, fileId(), line);
        continue;
      }
      switch (opcode) {
        case 0: {
          const length = cursor.uleb();
          const next = cursor.pos + length;
          if (length === 0 || next > end) throw new MalformedDwarf('bad extended opcode');
          const sub = data[cursor.pos++];
          if (sub === DW_LNE_end_sequence) {
            this.endSequence(address);
            address = 0;
            opIndex = 0;
            file = 1;
            line = 1;
          } else if (sub === DW_LNE_set_address) {
            const value = cursor.uint(length - 1);
            // Addresses above 4 GiB cannot belong to a 32-bit image.
            if (value >= TWO_POW_32) this.seqValid = false;
            address = value % TWO_POW_32;
            opIndex = 0;
          } else if (sub === DW_LNE_define_file) {
            // Units are decoded one after another, so this unit's files are
            // the tail of the shared table and the new entry gets the next number.
            this.readFileEntryV2(cursor, dirs);
          }
          // DW_LNE_set_discriminator and unknown sub-opcodes carry nothing we use.
          cursor.pos = next;
          break;
        }
        case DW_LNS_copy:
          this.addRow(address, fileId(), line);
          break;
        case DW_LNS_advance_pc:
          advance(cursor.uleb());
          break;
        case DW_LNS_advance_line:
          line += cursor.sleb();
          break;
        case DW_LNS_set_file:
          file = cursor.uleb();
          break;
        case DW_LNS_set_column:
        case DW_LNS_set_isa:
          cursor.uleb();
          break;
        case DW_LNS_negate_stmt:
        case DW_LNS_set_basic_block:
        case DW_LNS_prologue_end:
        case DW_LNS_epilogue_begin:
          break;
        case DW_LNS_const_add_pc:
          advance(constAddPc);
          break;
        case DW_LNS_fixed_advance_pc:
          address = (address + cursor.u16()) % TWO_POW_32;
          opIndex = 0;
          break;
        default:
          // Unknown standard opcode: the header says how many operands to skip.
          for (let i = opcodeLengths[opcode - 1]; i > 0; i--) cursor.uleb();
      }
    }
  }

  addRow(addr, file, line) {
    let n = this.rowCount;
    if (n > this.seqStart) {
      const prev = n - 1;
      const prevAddr = this.rowAddr[prev];
      if (addr === prevAddr) {
        n = prev; // The last row for an address is the one lookups report.
      } else if (addr < prevAddr) {
        this.seqValid = false;
      } else if (this.rowFile[prev] === file && this.rowLine[prev] === line) {
        return; // Extends the previous row.
      }
    }
    if (n === this.rowAddr.length) this.growRows();
    this.rowAddr[n] = addr;
    this.rowFile[n] = file;
    this.rowLine[n] = line < 0 || line > 0xffffffff ? 0 : line;
    this.rowCount = n + 1;
  }

  growRows() {
    for (const name of ['rowAddr', 'rowFile', 'rowLine']) {
      const grown = new Uint32Array(this[name].length * 2);
      grown.set(this[name]);
      this[name] = grown;
    }
  }

  endSequence(endAddr) {
    const first = this.seqStart;
    const last = this.rowCount - 1;
    const keep =
      this.seqValid &&
      last >= first &&
      endAddr > this.rowAddr[first] &&
      endAddr >= this.rowAddr[last] &&
      this.acceptSequence(this.rowAddr[first]);
    if (keep) {
      this.addRow(endAddr, END_OF_SEQUENCE, 0);
      this.sequences.push(first, this.rowCount);
      this.seqStart = this.rowCount;
    } else {
      this.rowCount = first;
    }
    this.seqValid = true;
  }

  /**
   * Rebuilds the row arrays in address order. Sequences are internally sorted;
   * one that overlaps an earlier-starting sequence is dropped.
   */
  sortSequences() {
    const seqs = this.sequences;
    const oldAddr = this.rowAddr;
    const order = new Uint32Array(seqs.length / 2);
    for (let i = 0; i < order.length; i++) order[i] = i;
    order.sort((a, b) => oldAddr[seqs[a * 2]] - oldAddr[seqs[b * 2]] || a - b);

    const addr = new Uint32Array(this.rowCount);
    const file = new Uint32Array(this.rowCount);
    const line = new Uint32Array(this.rowCount);
    let n = 0;
    let prevEnd = 0;
    for (const index of order) {
      const first = seqs[index * 2];
      const last = seqs[index * 2 + 1];
      if (oldAddr[first] < prevEnd) continue;
      addr.set(oldAddr.subarray(first, last), n);
      file.set(this.rowFile.subarray(first, last), n);
      line.set(this.rowLine.subarray(first, last), n);
      n += last - first;
      prevEnd = oldAddr[last - 1];
    }
    this.rowAddr = addr;
    this.rowFile = file;
    this.rowLine = line;
    this.rowCount = n;
    this.sequences = [];
  }

  filePath(fileId) {
    if (fileId === UNKNOWN_FILE) return null;
    let path = this.pathCache.get(fileId);
    if (path === undefined) {
      path = this.buildPath(fileId);
      this.pathCache.set(fileId, path);
    }
    return path;
  }

  buildPath(fileId) {
    const name = this.string(this.fileName[fileId]);
    if (name === null) return null;
    if (isAbsolutePath(name)) return normalizePath(name);
    const dirId = this.fileDir[fileId];
    if (dirId === NONE) return normalizePath(name);
    let dir = this.string(this.dirName[dirId]);
    if (dir === null) return normalizePath(name);
    const baseId = this.dirBase[dirId];
    if (!isAbsolutePath(dir) && baseId !== NONE && baseId !== dirId) {
      const base = this.string(this.dirName[baseId]);
      if (base !== null) dir = `${base}/${dir}`;
    }
    return normalizePath(`${dir}/${name}`);
  }

  string(offset) {
    return offset === NONE ? null : readCString(this.data, offset);
  }
}

function stringOffset(section, offset) {
  return section && offset < section.size ? section.offset + offset : NONE;
}

function readCString(data, offset) {
  let end = data.indexOf(0, offset);
  if (end < 0) end = data.length;
  return utf8.decode(data.subarray(offset, end));
}

function isAbsolutePath(path) {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path);
}

/** Collapses `.` and `..` segments so paths read the way addr2line prints them. */
function normalizePath(path) {
  const out = [];
  for (const part of path.split('/')) {
    if (part === '.' || (part === '' && out.length > 0)) continue;
    if (part === '..' && out.length > 0 && out[out.length - 1] !== '..' && out[out.length - 1] !== '') {
      out.pop();
    } else {
      out.push(part);
    }
  }
  return out.join('/');
}

/**
 * @typedef {object} Section
 * @property {string} name
 * @property {number} type
 * @property {number} flags
 * @property {number} addr
 * @property {number} offset
 * @property {number} size
 * @property {number} link
 */

/**
 * @typedef {object} ElfLocation
 * @property {number} addr the address that was looked up
 * @property {string|null} fn symbol name (mangled for C++), null if no FUNC symbol covers the address
 * @property {number|null} fnOffset bytes from the start of `fn`
 * @property {string|null} file source path from the line table
 * @property {number|null} line 1-based source line; null when the compiler recorded none
 */

/**
 * Symbol and line-number view of a firmware ELF file.
 */
export class ElfDebug {
  /**
   * Parses a 32-bit little-endian ELF image. Only headers and the symbol table
   * are read here; the line table is decoded on the first {@link ElfDebug#lookup}.
   * @param {Uint8Array|ArrayBuffer} bytes the whole file
   * @returns {ElfDebug}
   * @throws {Error} if the input is not a 32-bit little-endian ELF file
   */
  static load(bytes) {
    const data = bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes;
    if (!(data instanceof Uint8Array)) throw new TypeError('ELF input must be a Uint8Array');
    return new ElfDebug(data);
  }

  /** @param {Uint8Array} data */
  constructor(data) {
    if (data.length < ELF_HEADER_SIZE || data[0] !== 0x7f || data[1] !== 0x45 || data[2] !== 0x4c || data[3] !== 0x46) {
      throw new Error('Not an ELF file (missing \\x7fELF signature)');
    }
    if (data[4] !== 1) throw new Error('Unsupported ELF: 64-bit files are not supported (ESP32 firmware is 32-bit)');
    if (data[5] !== 1) throw new Error('Unsupported ELF: big-endian files are not supported');

    const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    const machine = view.getUint16(18, true);

    /** @type {Uint8Array} */
    this.data = data;
    /** @type {'xtensa'|'riscv'|'unknown'} */
    this.arch = machine === EM_XTENSA ? 'xtensa' : machine === EM_RISCV ? 'riscv' : 'unknown';
    /** @type {number} entry point address */
    this.entry = view.getUint32(24, true);

    const sections = readSections(data, view);
    /** @type {Array<[number, number]>} [start, end) of every executable section, sorted by start */
    this.textRanges = sections
      .filter((s) => s.flags & SHF_ALLOC && s.flags & SHF_EXECINSTR && s.size > 0)
      .map((s) => [s.addr, s.addr + s.size])
      .sort((a, b) => a[0] - b[0]);
    this.allocSections = sections
      .map((s, index) => ({ index, start: s.addr, end: s.addr + s.size, flags: s.flags }))
      .filter((s) => s.flags & SHF_ALLOC && s.end > s.start);

    this.loadSymbols(sections, view);
    /** @type {boolean} whether the file has FUNC symbols */
    this.hasSymbols = this.symAddr.length > 0;

    const debugSection = (name) =>
      sections.find((s) => s.name === name && s.type !== SHT_NOBITS && s.size > 0 && !(s.flags & SHF_COMPRESSED)) ?? null;
    this.lineSections = {
      debugLine: debugSection('.debug_line'),
      lineStr: debugSection('.debug_line_str'),
      debugStr: debugSection('.debug_str'),
    };
    /** @type {boolean} whether the file has an uncompressed `.debug_line` section */
    this.hasLineInfo = this.lineSections.debugLine !== null;
    /** @type {LineTable|null} */
    this.lineTable = null;
  }

  /**
   * Whether `addr` lies inside an executable section of the image.
   * @param {number} addr
   * @returns {boolean}
   */
  isCodeAddress(addr) {
    if (!Number.isInteger(addr)) return false;
    return this.textRanges.some(([start, end]) => addr >= start && addr < end);
  }

  /**
   * Resolves an address to its function and source line.
   * @param {number} addr
   * @returns {ElfLocation|null} null when neither a symbol nor a line row covers the address
   */
  lookup(addr) {
    if (!Number.isInteger(addr) || addr < 0 || addr > 0xffffffff) return null;
    const sym = this.findSymbol(addr);
    const row = this.hasLineInfo ? this.lines().find(addr) : null;
    if (sym < 0 && row === null) return null;
    return {
      addr,
      fn: sym < 0 ? null : readCString(this.data, this.symName[sym]),
      fnOffset: sym < 0 ? null : addr - this.symAddr[sym],
      file: row ? row.file : null,
      line: row ? row.line : null,
    };
  }

  lines() {
    if (this.lineTable === null) {
      const hasText = this.textRanges.length > 0;
      // The linker leaves garbage-collected code at address 0 (or another
      // address outside every section) in the line table.
      const accept = (addr) => addr !== 0 && (!hasText || this.isCodeAddress(addr));
      this.lineTable = new LineTable(this.data, this.lineSections, accept);
    }
    return this.lineTable;
  }

  loadSymbols(sections, view) {
    const symtab = sections.find((s) => s.type === SHT_SYMTAB && s.size >= SYMBOL_SIZE);
    const strtab = symtab ? sections[symtab.link] : undefined;
    const found = [];
    if (symtab && strtab && strtab.type !== SHT_NOBITS) {
      const end = symtab.offset + symtab.size - SYMBOL_SIZE;
      for (let at = symtab.offset; at <= end; at += SYMBOL_SIZE) {
        const info = view.getUint8(at + 12);
        const shndx = view.getUint16(at + 14, true);
        const name = view.getUint32(at, true);
        if ((info & 0xf) !== STT_FUNC || shndx === 0 || shndx >= SHN_LORESERVE || name >= strtab.size) continue;
        found.push(at);
      }
    }
    // Among aliases at one address the last entry is the one lookups report:
    // a weak symbol is normally the alias, so strong and local names win, and
    // of those the earliest in the symbol table.
    const bindRank = (at) => (view.getUint8(at + 12) >> 4 === STB_WEAK ? 0 : 1);
    found.sort(
      (a, b) =>
        view.getUint32(a + 4, true) - view.getUint32(b + 4, true) || bindRank(a) - bindRank(b) || b - a,
    );

    const count = found.length;
    this.symAddr = new Uint32Array(count);
    this.symSize = new Uint32Array(count);
    this.symName = new Uint32Array(count);
    this.symSection = new Uint16Array(count);
    /** Highest symbol end among this symbol and all before it; bounds the backward search. */
    this.symMaxEnd = new Float64Array(count);
    let maxEnd = 0;
    for (let i = 0; i < count; i++) {
      const at = found[i];
      this.symAddr[i] = view.getUint32(at + 4, true);
      this.symSize[i] = view.getUint32(at + 8, true);
      this.symName[i] = strtab.offset + view.getUint32(at, true);
      this.symSection[i] = view.getUint16(at + 14, true);
      maxEnd = Math.max(maxEnd, this.symAddr[i] + this.symSize[i]);
      this.symMaxEnd[i] = maxEnd;
    }
  }

  /** @returns {number} symbol index, or -1 */
  findSymbol(addr) {
    const addrs = this.symAddr;
    let lo = 0;
    let hi = addrs.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (addrs[mid] <= addr) lo = mid + 1;
      else hi = mid;
    }
    const nearest = lo - 1;
    for (let i = nearest; i >= 0 && this.symMaxEnd[i] > addr; i--) {
      if (addr - addrs[i] < this.symSize[i]) return i;
    }
    // Hand-written assembly often has no .size: accept the nearest preceding
    // symbol when the address is still in that symbol's section.
    if (nearest >= 0 && this.symSize[nearest] === 0) {
      const section = this.allocSections.find((s) => addr >= s.start && addr < s.end);
      if (section && section.index === this.symSection[nearest]) return nearest;
    }
    return -1;
  }
}

/** @returns {Section[]} section headers whose contents lie inside the image */
function readSections(data, view) {
  const shoff = view.getUint32(32, true);
  const shentsize = view.getUint16(46, true);
  const shnum = view.getUint16(48, true);
  const shstrndx = view.getUint16(50, true);
  if (shoff === 0 || shnum === 0 || shentsize < SECTION_HEADER_SIZE || shoff + shnum * shentsize > data.length) {
    return [];
  }
  const sections = [];
  for (let i = 0; i < shnum; i++) {
    const at = shoff + i * shentsize;
    const section = {
      name: '',
      nameOffset: view.getUint32(at, true),
      type: view.getUint32(at + 4, true),
      flags: view.getUint32(at + 8, true),
      addr: view.getUint32(at + 12, true),
      offset: view.getUint32(at + 16, true),
      size: view.getUint32(at + 20, true),
      link: view.getUint32(at + 24, true),
    };
    // A section that claims bytes outside the file is treated as empty.
    if (section.type !== SHT_NOBITS && section.offset + section.size > data.length) section.size = 0;
    sections.push(section);
  }
  const names = sections[shstrndx];
  if (names && names.type !== SHT_NOBITS) {
    for (const section of sections) {
      if (section.nameOffset < names.size) section.name = readCString(data, names.offset + section.nameOffset);
    }
  }
  return sections;
}
