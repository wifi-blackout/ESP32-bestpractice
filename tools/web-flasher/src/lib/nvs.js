/**
 * ESP-IDF NVS (non-volatile storage) partition reader and generator, format v2.
 *
 * Layout (ESP-IDF components/nvs_flash, nvs_page.hpp / nvs_types.hpp):
 *   page   = 4096 bytes: 32-byte header, 32-byte entry-state bitmap, 126 entries
 *   header = state u32, sequence number u32, version u8, 19 x 0xFF, CRC32 of bytes 4..27
 *   bitmap = 2 bits per entry, LSB first: 0b11 empty, 0b10 written, 0b00 erased
 *   entry  = ns index u8, type u8, span u8, chunk index u8, CRC32 u32 (of bytes
 *            0..3 and 8..31), key char[16], data u8[8]
 *
 * No dependencies; runs unchanged in browsers and in Node.
 */

const PAGE_SIZE = 4096;
const ENTRY_SIZE = 32;
const ENTRY_COUNT = 126;
const BITMAP_OFFSET = 32;
const ENTRIES_OFFSET = 64;
const KEY_OFFSET = 8;
const KEY_SIZE = 16;
const DATA_OFFSET = 24;
const MIN_PARTITION_SIZE = 0x3000;
const NVS_VERSION = 0xfe; // format v2; v1 pages carry 0xff and are still readable
const MAX_NAME_BYTES = KEY_SIZE - 1;
const MAX_NAMESPACES = 254; // index 0 is the namespace table itself, 255 means "any"
const CHUNK_MAX_SIZE = ENTRY_SIZE * (ENTRY_COUNT - 1); // 4000, also the string limit
const MAX_BLOB_SIZE = 127 * CHUNK_MAX_SIZE;
const NS_TABLE_INDEX = 0;
const CHUNK_ANY = 0xff;
const MAX_DETAIL_WARNINGS = 20;

const ENTRY_WRITTEN = 0b10;
const ENTRY_EMPTY = 0b11;

const STATE_UNINITIALIZED = 0xffffffff;
const STATE_FULL = 0xfffffffc;
const PAGE_STATE_NAMES = new Map([
  [0xfffffffe, 'active'],
  [STATE_FULL, 'full'],
  [0xfffffff8, 'freeing'],
  [0xfffffff0, 'corrupt'],
]);
const DATA_PAGE_STATES = new Set(['active', 'full', 'freeing']);

const TYPE_U8 = 0x01;
const TYPE_SZ = 0x21;
const TYPE_BLOB = 0x41; // legacy single-page blob (format v1)
const TYPE_BLOB_DATA = 0x42;
const TYPE_BLOB_IDX = 0x48;

/** Integer types: on-flash type code = (signed ? 0x10 : 0) | size in bytes. */
const INT_TYPES = new Map(
  [1, 2, 4, 8].flatMap((size) => [
    [`u${size * 8}`, { code: size, size, signed: false }],
    [`i${size * 8}`, { code: 0x10 | size, size, signed: true }],
  ]),
);
const INT_NAME_BY_CODE = new Map([...INT_TYPES].map(([name, type]) => [type.code, name]));

/** Value types an entry can have, in the order an editor should offer them. */
export const nvsTypes = Object.freeze([
  'u8', 'i8', 'u16', 'i16', 'u32', 'i32', 'u64', 'i64', 'string', 'blob',
]);

const utf8Encoder = new TextEncoder();
const utf8Lossy = new TextDecoder('utf-8');
const utf8Strict = new TextDecoder('utf-8', { fatal: true });

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

/**
 * CRC32 as computed by `esp_rom_crc32_le(seed, data, length)`. NVS always
 * starts from 0xFFFFFFFF; pass a previous result as `seed` to chain buffers.
 * @param {Uint8Array} data
 * @param {number} [seed=0xffffffff]
 * @returns {number} unsigned 32-bit CRC
 */
export function crc32(data, seed = 0xffffffff) {
  let crc = ~seed;
  for (let i = 0; i < data.length; i++) crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/** CRC of a 32-byte entry: everything except the CRC field itself (bytes 4..7). */
function entryCrc(entry) {
  return crc32(entry.subarray(KEY_OFFSET, ENTRY_SIZE), crc32(entry.subarray(0, 4)));
}

function headerCrc(page) {
  return crc32(page.subarray(4, 28));
}

function viewOf(bytes) {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function entriesFor(dataSize) {
  return Math.ceil(dataSize / ENTRY_SIZE);
}

// ---------------------------------------------------------------- validation

function intRange({ size, signed }) {
  const bits = BigInt(size * 8);
  return signed ? [-(1n << (bits - 1n)), (1n << (bits - 1n)) - 1n] : [0n, (1n << bits) - 1n];
}

function nameProblem(what, name) {
  if (typeof name !== 'string') return `${what} must be a string`;
  if (name.length === 0) return `${what} must not be empty`;
  if (name.includes('\0')) return `${what} must not contain a NUL character`;
  if (utf8Encoder.encode(name).length > MAX_NAME_BYTES) {
    return `${what} "${name}" is longer than ${MAX_NAME_BYTES} characters`;
  }
  return null;
}

function intProblem(type, value) {
  const isInteger = typeof value === 'bigint' || Number.isSafeInteger(value);
  if (!isInteger) return `${type} value must be an integer (number or BigInt)`;
  const [min, max] = intRange(INT_TYPES.get(type));
  const big = BigInt(value);
  return big < min || big > max ? `value ${value} is out of range for ${type} (${min}..${max})` : null;
}

function stringProblem(value) {
  if (typeof value !== 'string') return 'string value must be a string';
  if (value.includes('\0')) return 'string value must not contain a NUL character';
  const size = utf8Encoder.encode(value).length + 1;
  return size > CHUNK_MAX_SIZE
    ? `string is ${size} bytes including the terminating NUL; the maximum is ${CHUNK_MAX_SIZE}`
    : null;
}

function blobProblem(value) {
  if (!(value instanceof Uint8Array)) return 'blob value must be a Uint8Array';
  return value.length > MAX_BLOB_SIZE
    ? `blob is ${value.length} bytes; the maximum is ${MAX_BLOB_SIZE}`
    : null;
}

function valueProblem(type, value) {
  if (INT_TYPES.has(type)) return intProblem(type, value);
  if (type === 'string') return stringProblem(value);
  if (type === 'blob') return blobProblem(value);
  return `unknown type "${type}" (expected one of ${nvsTypes.join(', ')})`;
}

/**
 * Check one entry the way {@link generateNvs} will, without building an image.
 * 64-bit values may be BigInt or a safe-integer number; smaller integers too.
 * @param {{namespace: string, key: string, type: string, value: *}} entry
 * @returns {string|null} human-readable problem, or null when the entry is valid
 */
export function validateEntry(entry) {
  if (entry === null || typeof entry !== 'object') return 'entry must be an object';
  return (
    nameProblem('namespace', entry.namespace) ??
    nameProblem('key', entry.key) ??
    valueProblem(entry.type, entry.value)
  );
}

// ------------------------------------------------------------------- parsing

function isErased(bytes) {
  return bytes.every((byte) => byte === 0xff);
}

function entryState(page, index) {
  return (page[BITMAP_OFFSET + (index >> 2)] >> ((index & 3) * 2)) & 3;
}

function countEntryStates(page) {
  const counts = { used: 0, erased: 0, free: 0 };
  for (let i = 0; i < ENTRY_COUNT; i++) {
    const state = entryState(page, i);
    if (state === ENTRY_WRITTEN) counts.used++;
    else if (state === ENTRY_EMPTY) counts.free++;
    else counts.erased++;
  }
  return counts;
}

/** Classify a page the way `Page::load` does and describe it for the caller. */
function readPageInfo(page, index, warnings) {
  const view = viewOf(page);
  const rawState = view.getUint32(0, true);
  const headerCrcOk = rawState !== STATE_UNINITIALIZED && headerCrc(page) === view.getUint32(28, true);
  const info = { index, state: 'corrupt', seq: null, version: null, headerCrcOk, used: 0, erased: 0, free: 0 };
  // Whatever such a page held is not in the result, so the caller has to be told: without a
  // warning a rewrite of the partition would drop those keys silently.
  const damaged = (why) => {
    warnings.push(`page ${index}: ${why}; its entries were not read`);
    return info;
  };
  if (rawState === STATE_UNINITIALIZED) {
    if (!isErased(page)) return damaged('the header is erased but the page still holds data');
    return Object.assign(info, { state: 'uninitialized', free: ENTRY_COUNT });
  }
  if (!headerCrcOk) return damaged('the header CRC does not match');
  info.seq = view.getUint32(4, true);
  info.version = page[8];
  if (info.version < NVS_VERSION) {
    info.state = 'unsupported';
    warnings.push(`page ${index}: format version byte 0x${info.version.toString(16)} is newer than this reader; page skipped`);
    return info;
  }
  info.state = PAGE_STATE_NAMES.get(rawState) ?? 'corrupt';
  if (info.state === 'corrupt') return damaged(`page state 0x${rawState.toString(16)} is marked corrupt or is not a known state`);
  return DATA_PAGE_STATES.has(info.state) ? Object.assign(info, countEntryStates(page)) : info;
}

function readKey(entry, warnings, where) {
  const raw = entry.subarray(KEY_OFFSET, KEY_OFFSET + KEY_SIZE);
  const end = raw.indexOf(0);
  const bytes = end < 0 ? raw : raw.subarray(0, end);
  try {
    return utf8Strict.decode(bytes);
  } catch {
    warnings.push(`${where}: key is not valid UTF-8; undecodable bytes were replaced`);
    return utf8Lossy.decode(bytes);
  }
}

function readItemHeader(page, index, warnings, where) {
  const offset = ENTRIES_OFFSET + index * ENTRY_SIZE;
  const raw = page.subarray(offset, offset + ENTRY_SIZE);
  const view = viewOf(raw);
  return {
    nsIndex: raw[0],
    type: raw[1],
    span: raw[2],
    chunkIndex: raw[3],
    crcOk: view.getUint32(4, true) === entryCrc(raw),
    key: readKey(raw, warnings, where),
    data: raw.subarray(DATA_OFFSET, ENTRY_SIZE),
    dataSize: view.getUint16(DATA_OFFSET, true),
    dataCrc: view.getUint32(DATA_OFFSET + 4, true),
    blobSize: view.getUint32(DATA_OFFSET, true),
    payload: null,
  };
}

function isVariableLength(type) {
  return type === TYPE_SZ || type === TYPE_BLOB || type === TYPE_BLOB_DATA;
}

function variableLengthProblem(item, index) {
  if (item.type === TYPE_BLOB_DATA && item.chunkIndex === CHUNK_ANY) return 'blob chunk has no chunk index';
  if (item.span > ENTRY_COUNT - index) return 'span runs past the end of the page';
  if (item.span !== entriesFor(item.dataSize) + 1) return 'span does not match the data size';
  return null;
}

function blobIndexProblem(item) {
  if (item.span !== 1 || item.chunkIndex !== CHUNK_ANY) return 'malformed blob index';
  return item.blobSize > MAX_BLOB_SIZE ? 'blob index size is impossible' : null;
}

/** Mirror of `Item::checkHeaderConsistency`: returns a problem text or null. */
function itemHeaderProblem(item, index) {
  if (!item.crcOk) return 'entry CRC mismatch';
  if (INT_NAME_BY_CODE.has(item.type)) return item.span === 1 ? null : 'integer entry with span other than 1';
  if (item.type === TYPE_BLOB_IDX) return blobIndexProblem(item);
  if (isVariableLength(item.type)) return variableLengthProblem(item, index);
  return `unknown entry type 0x${item.type.toString(16)}`;
}

function spanIsWritten(page, index, span) {
  for (let i = index; i < index + span; i++) {
    if (entryState(page, i) !== ENTRY_WRITTEN) return false;
  }
  return true;
}

/** Attach the data that follows a variable-length header; returns a problem text or null. */
function attachPayload(page, item, index) {
  if (!spanIsWritten(page, index, item.span)) return 'data entries are not all written';
  const start = ENTRIES_OFFSET + (index + 1) * ENTRY_SIZE;
  const payload = page.subarray(start, start + item.dataSize);
  if (crc32(payload) !== item.dataCrc) return 'data CRC mismatch';
  item.payload = payload;
  return null;
}

/** Collect the valid written items of one data page, in entry order. */
function readPageItems(page, pageIndex, warnings, stats) {
  const items = [];
  let index = 0;
  while (index < ENTRY_COUNT) {
    if (entryState(page, index) !== ENTRY_WRITTEN) {
      index++;
      continue;
    }
    const where = `page ${pageIndex} entry ${index}`;
    const item = readItemHeader(page, index, warnings, where);
    const headerProblem = itemHeaderProblem(item, index);
    stats.headers++;
    if (headerProblem) {
      stats.badHeaders++;
      warnings.push(`${where}: ${headerProblem}; skipped`);
      index++;
      continue;
    }
    const payloadProblem = isVariableLength(item.type) ? attachPayload(page, item, index) : null;
    if (payloadProblem) warnings.push(`${where} ("${item.key}"): ${payloadProblem}; skipped`);
    else items.push(item);
    index += item.span;
  }
  return items;
}

function readPages(image, warnings, stats) {
  const pages = [];
  for (let index = 0; (index + 1) * PAGE_SIZE <= image.length; index++) {
    const page = image.subarray(index * PAGE_SIZE, (index + 1) * PAGE_SIZE);
    const info = readPageInfo(page, index, warnings);
    const items = DATA_PAGE_STATES.has(info.state) ? readPageItems(page, index, warnings, stats) : [];
    pages.push({ info, items });
  }
  return pages;
}

function recordId(item) {
  return `${item.nsIndex}\0${item.key}`;
}

function chunkId(nsIndex, key, chunkIndex) {
  return `${nsIndex}\0${key}\0${chunkIndex}`;
}

/**
 * Reduce items (oldest first) to the live set: one record per namespace+key
 * and one chunk per namespace+key+chunk index, the most recently written wins.
 */
function selectLiveItems(items, warnings) {
  const live = { namespaces: new Map(), records: new Map(), chunks: new Map() };
  for (const item of items) {
    if (item.nsIndex === NS_TABLE_INDEX) {
      if (item.type === TYPE_U8) live.namespaces.set(item.data[0], item.key);
      else warnings.push(`namespace table entry "${item.key}" has an unexpected type; skipped`);
    } else if (item.type === TYPE_BLOB_DATA) {
      live.chunks.set(chunkId(item.nsIndex, item.key, item.chunkIndex), item);
    } else {
      const before = live.records.get(recordId(item));
      const blobby = (t) => t === TYPE_BLOB || t === TYPE_BLOB_IDX;
      if (before && before.type !== item.type && !(blobby(before.type) && blobby(item.type))) {
        warnings.push(`key "${item.key}" is stored under two types (0x${before.type.toString(16)} and 0x${item.type.toString(16)}); only the most recently written is shown`);
      }
      live.records.delete(recordId(item));
      live.records.set(recordId(item), item);
    }
  }
  return live;
}

function decodeInt(item) {
  const { size, signed } = INT_TYPES.get(INT_NAME_BY_CODE.get(item.type));
  const view = viewOf(item.data);
  if (size === 8) return signed ? view.getBigInt64(0, true) : view.getBigUint64(0, true);
  if (size === 4) return signed ? view.getInt32(0, true) : view.getUint32(0, true);
  if (size === 2) return signed ? view.getInt16(0, true) : view.getUint16(0, true);
  return signed ? view.getInt8(0) : view.getUint8(0);
}

function decodeString(item, warnings) {
  const bytes = item.payload.at(-1) === 0 ? item.payload.subarray(0, -1) : item.payload;
  try {
    return utf8Strict.decode(bytes);
  } catch {
    warnings.push(`string "${item.key}" is not valid UTF-8; undecodable bytes were replaced`);
    return utf8Lossy.decode(bytes);
  }
}

/** Join the chunks named by a blob index; returns undefined (with a warning) if incomplete. */
function assembleBlob(index, chunks, usedChunks, warnings) {
  const chunkCount = index.data[4];
  const chunkStart = index.data[5];
  const blob = new Uint8Array(index.blobSize);
  let offset = 0;
  for (let n = 0; n < chunkCount; n++) {
    const id = chunkId(index.nsIndex, index.key, chunkStart + n);
    const chunk = chunks.get(id);
    if (!chunk || chunk.payload.length > blob.length - offset) break;
    blob.set(chunk.payload, offset);
    offset += chunk.payload.length;
    usedChunks.add(id);
  }
  if (offset === blob.length) return blob;
  warnings.push(`blob "${index.key}": chunks are missing or do not add up to ${blob.length} bytes; skipped`);
  return undefined;
}

function decodeRecord(item, chunks, usedChunks, warnings) {
  if (item.type === TYPE_SZ) return { type: 'string', value: decodeString(item, warnings) };
  if (item.type === TYPE_BLOB) return { type: 'blob', value: item.payload.slice() };
  if (item.type === TYPE_BLOB_IDX) {
    return { type: 'blob', value: assembleBlob(item, chunks, usedChunks, warnings) };
  }
  return { type: INT_NAME_BY_CODE.get(item.type), value: decodeInt(item) };
}

function buildEntries({ namespaces, records, chunks }, warnings) {
  const entries = [];
  const usedChunks = new Set();
  for (const item of records.values()) {
    const namespace = namespaces.get(item.nsIndex);
    if (namespace === undefined) {
      warnings.push(`key "${item.key}" belongs to unknown namespace index ${item.nsIndex}; skipped`);
      continue;
    }
    const { type, value } = decodeRecord(item, chunks, usedChunks, warnings);
    if (value !== undefined) entries.push({ namespace, key: item.key, type, value });
  }
  const orphans = chunks.size - usedChunks.size;
  if (orphans > 0) warnings.push(`${orphans} blob chunk(s) without a matching blob index were ignored`);
  return entries;
}

function bySequenceNumber(a, b) {
  return a.info.seq - b.info.seq || a.info.index - b.info.index;
}

/** Image-level findings that explain why little or nothing could be read. */
function diagnose(image, pages, stats) {
  const findings = [];
  if (image.length === 0) return ['Image is empty (0 bytes).'];
  const tail = image.length % PAGE_SIZE;
  if (tail !== 0) {
    findings.push(`Image size is not a multiple of ${PAGE_SIZE}: the last ${tail} byte(s) were ignored (truncated image?).`);
  }
  const validHeaders = pages.some((page) => page.info.headerCrcOk);
  if (!validHeaders && !isErased(image)) {
    findings.push('No page has a valid NVS header CRC: this is not an NVS partition, or it is encrypted (flash encryption).');
  }
  if (stats.headers > 0 && stats.badHeaders === stats.headers) {
    findings.push('Page headers are valid but no entry passes its CRC: the partition is probably NVS-encrypted and cannot be read without its key.');
  }
  return findings;
}

function limitWarnings(findings, details) {
  const shown = details.slice(0, MAX_DETAIL_WARNINGS);
  const hidden = details.length - shown.length;
  return [...findings, ...shown, ...(hidden > 0 ? [`${hidden} further warning(s) not shown.`] : [])];
}

/**
 * @typedef {object} NvsEntry
 * @property {string} namespace
 * @property {string} key
 * @property {'u8'|'i8'|'u16'|'i16'|'u32'|'i32'|'u64'|'i64'|'string'|'blob'} type
 * @property {number|bigint|string|Uint8Array} value u64/i64 are BigInt, blobs are
 *   Uint8Array copies, strings come without their terminating NUL
 *
 * @typedef {object} NvsPageInfo
 * @property {number} index page number within the image
 * @property {'active'|'full'|'freeing'|'corrupt'|'uninitialized'|'unsupported'} state
 *   'uninitialized' is an erased (all 0xFF) page; 'corrupt' covers a bad header CRC,
 *   an unknown state word and a half-erased page; 'unsupported' is a newer format
 * @property {number|null} seq sequence number, null without a valid header
 * @property {number|null} version raw version byte (0xFE = v2, 0xFF = v1), null without a valid header
 * @property {boolean} headerCrcOk false for uninitialized pages as well
 * @property {number} used entries marked written
 * @property {number} erased entries marked erased
 * @property {number} free entries still empty (126 on an uninitialized page)
 */

/**
 * Read an NVS partition image. Never throws on bad content: anything that
 * cannot be read is skipped and reported in `warnings`: image-level findings
 * first (empty, truncated, not NVS, probably encrypted), then lost keys, then
 * individual bad entries; the list is capped, so it is safe to show as is.
 *
 * Entries come back in the order they were written. Erased entries are
 * ignored, and when a namespace+key occurs more than once the most recently
 * written item (highest page sequence number, then highest entry) wins.
 * @param {Uint8Array} image raw partition content
 * @returns {{entries: NvsEntry[], pages: NvsPageInfo[], warnings: string[]}}
 */
export function parseNvs(image) {
  if (!(image instanceof Uint8Array)) {
    return { entries: [], pages: [], warnings: ['Image must be a Uint8Array.'] };
  }
  const scanWarnings = [];
  const recordWarnings = [];
  const stats = { headers: 0, badHeaders: 0 };
  const pages = readPages(image, scanWarnings, stats);
  const items = pages.filter((page) => page.items.length > 0).sort(bySequenceNumber).flatMap((page) => page.items);
  const entries = buildEntries(selectLiveItems(items, recordWarnings), recordWarnings);
  return {
    entries,
    pages: pages.map((page) => page.info),
    warnings: limitWarnings(diagnose(image, pages, stats), [...recordWarnings, ...scanWarnings]),
  };
}

// ---------------------------------------------------------------- generation

function encodeName(name) {
  const bytes = new Uint8Array(KEY_SIZE);
  bytes.set(utf8Encoder.encode(name));
  return bytes;
}

function encodeInt(type, value) {
  const { size, signed } = INT_TYPES.get(type);
  const data = new Uint8Array(8).fill(0xff);
  const view = viewOf(data);
  if (signed) view.setBigInt64(0, BigInt(value), true);
  else view.setBigUint64(0, BigInt(value), true);
  return data.fill(0xff, size);
}

function variableLengthData(payload) {
  const data = new Uint8Array(8).fill(0xff);
  const view = viewOf(data);
  view.setUint16(0, payload.length, true);
  view.setUint32(4, crc32(payload), true);
  return data;
}

function blobIndexData(blobSize, chunkCount) {
  const data = new Uint8Array(8).fill(0xff);
  viewOf(data).setUint32(0, blobSize, true);
  data[4] = chunkCount;
  data[5] = 0; // chunkStart: a fresh blob is always "version 0"
  return data;
}

/** Appends entries to consecutive pages of an erased image, as nvs_partition_gen.py does. */
class ImageWriter {
  #image;
  #dataPages;
  #page = 0;
  #entry = 0;

  constructor(sizeBytes) {
    this.#image = new Uint8Array(sizeBytes).fill(0xff);
    this.#dataPages = sizeBytes / PAGE_SIZE - 1; // IDF needs one page left erased
  }

  #nextPage() {
    this.#page++;
    this.#entry = 0;
  }

  #append(bytes) {
    if (this.#page >= this.#dataPages) {
      throw new Error(
        `NVS data does not fit in ${this.#image.length} bytes ` +
          `(${this.#dataPages} usable page(s); one page must stay free)`,
      );
    }
    const pageStart = this.#page * PAGE_SIZE;
    this.#image.set(bytes, pageStart + ENTRIES_OFFSET + this.#entry * ENTRY_SIZE);
    for (let n = 0; n < entriesFor(bytes.length); n++, this.#entry++) {
      this.#image[pageStart + BITMAP_OFFSET + (this.#entry >> 2)] &= ~(1 << ((this.#entry & 3) * 2));
    }
  }

  #writeHeader(nsIndex, type, span, chunkIndex, key, data) {
    const entry = new Uint8Array(ENTRY_SIZE);
    entry.set([nsIndex, type, span, chunkIndex]);
    entry.set(encodeName(key), KEY_OFFSET);
    entry.set(data, DATA_OFFSET);
    viewOf(entry).setUint32(4, entryCrc(entry), true);
    this.#append(entry);
  }

  #ensureRoom(entries) {
    if (this.#entry + entries > ENTRY_COUNT) this.#nextPage();
  }

  /** Bytes of variable-length data the current page can still take after an entry header. */
  #tailroom() {
    return Math.max(0, ENTRY_COUNT - this.#entry - 1) * ENTRY_SIZE;
  }

  #writeVariable(nsIndex, type, chunkIndex, key, payload) {
    this.#writeHeader(nsIndex, type, entriesFor(payload.length) + 1, chunkIndex, key, variableLengthData(payload));
    if (payload.length > 0) this.#append(payload);
  }

  writeSingle(nsIndex, type, key, data) {
    this.#ensureRoom(1);
    this.#writeHeader(nsIndex, type, 1, CHUNK_ANY, key, data);
  }

  writeString(nsIndex, key, text) {
    const payload = utf8Encoder.encode(`${text}\0`);
    this.#ensureRoom(entriesFor(payload.length) + 1);
    this.#writeVariable(nsIndex, TYPE_SZ, CHUNK_ANY, key, payload);
  }

  /** Blob as BLOB_DATA chunks, each filling what is left of its page, then one BLOB_IDX. */
  writeBlob(nsIndex, key, blob) {
    let offset = 0;
    let chunkCount = 0;
    do {
      if (this.#tailroom() === 0) this.#nextPage();
      const chunk = blob.subarray(offset, offset + this.#tailroom());
      this.#writeVariable(nsIndex, TYPE_BLOB_DATA, chunkCount, key, chunk);
      offset += chunk.length;
      chunkCount++;
    } while (offset < blob.length);
    this.writeSingle(nsIndex, TYPE_BLOB_IDX, key, blobIndexData(blob.length, chunkCount));
  }

  /**
   * Stamp page headers and return the image. Like nvs_partition_gen.py, every
   * page except the reserved last one gets a header in state FULL, used or not.
   */
  finish() {
    for (let index = 0; index < this.#dataPages; index++) {
      const page = this.#image.subarray(index * PAGE_SIZE, (index + 1) * PAGE_SIZE);
      const view = viewOf(page);
      view.setUint32(0, STATE_FULL, true);
      view.setUint32(4, index, true);
      page[8] = NVS_VERSION;
      view.setUint32(28, headerCrc(page), true);
    }
    return this.#image;
  }
}

function checkSize(sizeBytes) {
  const valid = Number.isInteger(sizeBytes) && sizeBytes >= MIN_PARTITION_SIZE && sizeBytes % PAGE_SIZE === 0;
  if (!valid) {
    throw new Error(
      `Invalid NVS partition size ${sizeBytes}: must be a multiple of ${PAGE_SIZE} ` +
        `and at least 0x${MIN_PARTITION_SIZE.toString(16)} bytes`,
    );
  }
}

function checkEntries(entries) {
  if (!Array.isArray(entries)) throw new Error('NVS entries must be an array');
  const seen = new Set();
  entries.forEach((entry, position) => {
    const problem = validateEntry(entry);
    if (problem) throw new Error(`NVS entry ${position + 1}: ${problem}`);
    const id = `${entry.namespace}\0${entry.key}`;
    if (seen.has(id)) throw new Error(`NVS entry ${position + 1}: duplicate key "${entry.key}" in namespace "${entry.namespace}"`);
    seen.add(id);
  });
}

function writeEntry(writer, nsIndex, { key, type, value }) {
  if (type === 'string') writer.writeString(nsIndex, key, value);
  else if (type === 'blob') writer.writeBlob(nsIndex, key, value);
  else writer.writeSingle(nsIndex, INT_TYPES.get(type).code, key, encodeInt(type, value));
}

/**
 * Build a fresh NVS v2 partition image, laid out like ESP-IDF's
 * nvs_partition_gen.py: a namespace entry before the first key of each
 * namespace, entries in input order, blobs as BLOB_DATA chunks plus a
 * BLOB_IDX, every page but the reserved last one in state FULL.
 * @param {NvsEntry[]} entries
 * @param {number} sizeBytes partition size: a multiple of 4096, at least 0x3000
 * @returns {Uint8Array} image of exactly `sizeBytes` bytes
 * @throws {Error} on an invalid size or entry (see {@link validateEntry}), a
 *   duplicate namespace+key, more than 254 namespaces, or data that does not fit
 */
export function generateNvs(entries, sizeBytes) {
  checkSize(sizeBytes);
  checkEntries(entries);
  const writer = new ImageWriter(sizeBytes);
  const namespaceIndexes = new Map();
  for (const entry of entries) {
    if (!namespaceIndexes.has(entry.namespace)) {
      if (namespaceIndexes.size === MAX_NAMESPACES) {
        throw new Error(`Too many namespaces: NVS supports at most ${MAX_NAMESPACES}`);
      }
      namespaceIndexes.set(entry.namespace, namespaceIndexes.size + 1);
      const index = namespaceIndexes.get(entry.namespace);
      writer.writeSingle(NS_TABLE_INDEX, TYPE_U8, entry.namespace, encodeInt('u8', index));
    }
    writeEntry(writer, namespaceIndexes.get(entry.namespace), entry);
  }
  return writer.finish();
}
