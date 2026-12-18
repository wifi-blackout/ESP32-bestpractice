// ESP-IDF partition table parser (binary format, 32-byte entries).

export const PARTITION_TABLE_OFFSET = 0x8000;
export const PARTITION_TABLE_MAX_LEN = 0xc00;

const ENTRY_MAGIC = 0x50aa; // bytes AA 50
const MD5_MAGIC = 0xebeb; // bytes EB EB

import { md5Hex } from './md5.js';
const ENTRY_SIZE = 32;

const APP_SUBTYPES = { 0x00: 'factory', 0x20: 'test' };
const DATA_SUBTYPES = {
  0x00: 'ota', 0x01: 'phy', 0x02: 'nvs', 0x03: 'coredump', 0x04: 'nvs_keys', 0x05: 'efuse',
  0x06: 'undefined', 0x80: 'esphttpd', 0x81: 'fat', 0x82: 'spiffs', 0x83: 'littlefs',
};

/**
 * Name a partition type/subtype pair the way gen_esp32part.py does.
 * @param {number} type
 * @param {number} subtype
 * @returns {{type: string, subtype: string}}
 */
export function partitionTypeNames(type, subtype) {
  const hex = (n) => '0x' + n.toString(16).padStart(2, '0');
  if (type === 0) {
    let s = APP_SUBTYPES[subtype];
    if (!s && subtype >= 0x10 && subtype <= 0x1f) s = 'ota_' + (subtype - 0x10);
    return { type: 'app', subtype: s || hex(subtype) };
  }
  if (type === 1) return { type: 'data', subtype: DATA_SUBTYPES[subtype] || hex(subtype) };
  if (type === 2) return { type: 'bootloader', subtype: hex(subtype) };
  if (type === 3) return { type: 'partition_table', subtype: hex(subtype) };
  return { type: hex(type), subtype: hex(subtype) };
}

/**
 * True when the buffer starts with a partition table entry.
 * @param {Uint8Array} data
 * @returns {boolean}
 */
export function looksLikePartitionTable(data) {
  return data.length >= ENTRY_SIZE && data[0] === 0xaa && data[1] === 0x50;
}

/**
 * True when the buffer holds a table that parses cleanly: at least one entry and nothing wrong
 * with it. Two magic bytes are not enough to excuse a write that erases the table position.
 * @param {Uint8Array} data
 * @returns {boolean}
 */
export function isSoundPartitionTable(data) {
  return partitionTableProblem(data) === '';
}

/**
 * What is wrong with the buffer as a partition table, or '' when it is a usable one: it parses
 * without a warning (magic, MD5 when present, no overlap) and every entry is one the build
 * tools could have written (4 KB aligned, not empty, inside 4 GB). A table without an MD5 entry
 * is legitimate, so the entries themselves are what tells a table from bytes that start like one.
 * @param {Uint8Array} data
 * @returns {string}
 */
export function partitionTableProblem(data) {
  if (!looksLikePartitionTable(data)) return 'it does not start with a partition entry';
  const t = parsePartitionTable(data.subarray(0, PARTITION_TABLE_MAX_LEN));
  if (t.warnings.length) return t.warnings[0].replace(/\.$/, '');
  if (!t.entries.length) return 'it has no entries';
  const odd = t.entries.find((e) => e.offset % 0x1000 || e.size === 0 || e.offset + e.size > 0x100000000);
  if (odd) return `entry "${odd.name}" is not one a partition tool writes (offset 0x${odd.offset.toString(16)}, size 0x${odd.size.toString(16)})`;
  return '';
}

/**
 * Parse a binary partition table.
 * @param {Uint8Array} data bytes read from the table offset (up to 0xC00)
 * @returns {{entries: Array<{name:string,type:number,subtype:number,typeName:string,subtypeName:string,
 *   offset:number,size:number,flags:number,encrypted:boolean,readonly:boolean}>, hasMd5: boolean, warnings: string[]}}
 */
export function parsePartitionTable(data) {
  const entries = [];
  const warnings = [];
  let hasMd5 = false;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const limit = Math.min(data.length, PARTITION_TABLE_MAX_LEN);
  for (let o = 0; o + ENTRY_SIZE <= limit; o += ENTRY_SIZE) {
    const magic = dv.getUint16(o, true);
    if (magic === 0xffff) break;
    if (magic === MD5_MAGIC) {
      hasMd5 = true;
      // 16 bytes of marker and padding, then the MD5 of all entries before this one
      let stored = '';
      for (let i = 16; i < 32; i++) stored += data[o + i].toString(16).padStart(2, '0');
      if (stored !== md5Hex(data.subarray(0, o))) warnings.push('The table\'s MD5 does not match its entries: the table is damaged.');
      break;
    }
    if (magic !== ENTRY_MAGIC) {
      warnings.push(`Entry ${o / ENTRY_SIZE}: bad magic 0x${magic.toString(16)}; stopped.`);
      break;
    }
    const type = data[o + 2];
    const subtype = data[o + 3];
    const offset = dv.getUint32(o + 4, true);
    const size = dv.getUint32(o + 8, true);
    let name = '';
    for (let i = 0; i < 16; i++) {
      const c = data[o + 12 + i];
      if (c === 0) break;
      name += c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : '?';
    }
    const flags = dv.getUint32(o + 28, true);
    const names = partitionTypeNames(type, subtype);
    entries.push({
      name, type, subtype, typeName: names.type, subtypeName: names.subtype, offset, size, flags,
      encrypted: (flags & 1) !== 0, readonly: (flags & 2) !== 0,
    });
  }
  if (!entries.length && !warnings.length) warnings.push('No partition entries found at this offset.');
  const byOffset = [...entries].sort((a, b) => a.offset - b.offset);
  for (let i = 1; i < byOffset.length; i++) {
    const prev = byOffset[i - 1];
    if (byOffset[i].offset < prev.offset + prev.size) {
      warnings.push(`Partition "${byOffset[i].name}" overlaps "${prev.name}".`);
    }
  }
  return { entries, hasMd5, warnings };
}
