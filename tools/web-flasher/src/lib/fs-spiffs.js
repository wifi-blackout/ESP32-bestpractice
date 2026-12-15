/**
 * Read-only SPIFFS reader for the configurations used on ESP32 (and ESP8266).
 *
 * Fixed assumptions (true for arduino-esp32, ESP-IDF and mkspiffs builds):
 * little-endian, 16-bit object id / page index / span index, object name
 * length 32. Variable, and detected from the image: page and block size,
 * metadata length (4 in ESP-IDF, 0 in old builds), aligned object index
 * tables (ESP8266), and whether a per-block magic is present.
 *
 * Layout (see spiffs_nucleus.h and ESP-IDF's spiffsgen.py):
 *  - Every block starts with object-lookup pages: one 16-bit object id per
 *    remaining page of the block (0xFFFF free, 0x0000 deleted, top bit set
 *    for index pages). With SPIFFS_USE_MAGIC the last two id slots of the
 *    lookup area hold the magic and the erase count.
 *  - Every other page has a 5-byte header: object id, span index, flags.
 *  - The index page with span 0 is the object header: after padding to 8
 *    bytes come size (LE32), type, name[32] and meta[], then the table of
 *    data page indices. Further index pages hold only the 8-byte header and
 *    more table entries.
 *  - Data pages carry page_size - 5 bytes of file content.
 *
 * SPIFFS has no directories; names may contain '/', and are presented as
 * paths. The image is untrusted: all indices are bounds-checked.
 */

const OBJ_ID_FREE = 0xffff;
const OBJ_ID_DELETED = 0x0000;
const OBJ_ID_IX_FLAG = 0x8000;
const UNDEFINED_LEN = 0xffffffff;

// Page header flags are active-low: a cleared bit means the property holds.
const FLAG_USED = 0x01;
const FLAG_FINAL = 0x02;
const FLAG_INDEX = 0x04;
const FLAG_IXDELE = 0x40;
const FLAG_DELET = 0x80;

const PAGE_HEADER_LEN = 5;
const INDEX_HEADER_LEN = 8; // page header padded to the alignment of the size field
const OBJ_NAME_LEN = 32;
const MAGIC_BASE = 0x20140529;
const MAX_OBJECT_TYPE = 4; // file, dir, hard link, soft link

/** Page/block geometries tried in order; the first is the ESP32 default. */
const GEOMETRIES = [
  { pageSize: 256, blockSize: 4096 },
  { pageSize: 256, blockSize: 8192 },
  { pageSize: 512, blockSize: 4096 },
  { pageSize: 512, blockSize: 8192 },
];

/** Object-header variants tried in order; the first is the ESP32 default. */
const HEADER_VARIANTS = [
  { metaLen: 4, alignedTables: false },
  { metaLen: 0, alignedTables: false },
  { metaLen: 0, alignedTables: true },
  { metaLen: 4, alignedTables: true },
];

const utf8 = new TextDecoder('utf-8');

const le16 = (buf, off) => buf[off] | (buf[off + 1] << 8);
const le32 = (buf, off) =>
  (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0;

/** A page is live when it is used, finalised and not deleted. */
const isLive = (flags) => (flags & (FLAG_USED | FLAG_FINAL | FLAG_DELET)) === FLAG_DELET;

/**
 * Scan the object-lookup tables for one geometry and check them against the
 * page headers they describe.
 */
function scanGeometry(image, { pageSize, blockSize }) {
  const blockCount = Math.floor(image.length / blockSize);
  if (blockCount < 1) return null;
  const pagesPerBlock = blockSize / pageSize;
  const lookupPages = Math.ceil((pagesPerBlock * 2) / pageSize);
  const entriesPerBlock = pagesPerBlock - lookupPages;

  const scan = {
    pageSize,
    blockSize,
    blockCount,
    pageCount: blockCount * pagesPerBlock,
    livePages: 0,
    mismatches: 0,
    headerCount: 0,
    /** object id * 65536 + index span -> page index, live index pages only */
    indexPages: new Map(),
    duplicates: 0,
    magicBlocks: 0,
    magicLengthBlocks: 0,
  };

  for (let block = 0; block < blockCount; block++) {
    const base = block * blockSize;
    const magic = le16(image, base + lookupPages * pageSize - 4);
    if (magic === ((MAGIC_BASE ^ pageSize) & 0xffff)) scan.magicBlocks++;
    if (magic === ((MAGIC_BASE ^ pageSize ^ (blockCount - block)) & 0xffff)) scan.magicLengthBlocks++;

    for (let entry = 0; entry < entriesPerBlock; entry++) {
      const id = le16(image, base + entry * 2);
      if (id === OBJ_ID_FREE || id === OBJ_ID_DELETED) continue;
      const page = block * pagesPerBlock + lookupPages + entry;
      const off = page * pageSize;
      const flags = image[off + 4];
      const isIndex = (id & OBJ_ID_IX_FLAG) !== 0;
      if (le16(image, off) !== id || (flags & FLAG_USED) !== 0 || isIndex !== ((flags & FLAG_INDEX) === 0)) {
        scan.mismatches++;
        continue;
      }
      if (!isLive(flags)) continue; // being written or deleted when power was lost
      scan.livePages++;
      if (!isIndex) continue;
      const span = le16(image, off + 2);
      if (span === 0) {
        if ((flags & FLAG_IXDELE) === 0) continue; // object is being deleted
        const type = image[off + INDEX_HEADER_LEN + 4];
        if (type === 0 || type > MAX_OBJECT_TYPE) {
          scan.mismatches++;
          continue;
        }
        scan.headerCount++;
      }
      const key = (id & ~OBJ_ID_IX_FLAG) * 65536 + span;
      if (scan.indexPages.has(key)) scan.duplicates++;
      else scan.indexPages.set(key, page);
    }
  }

  const blocksNeeded = Math.ceil(blockCount * 0.9);
  scan.magicLength = scan.magicLengthBlocks >= blocksNeeded;
  scan.magic = scan.magicLength || scan.magicBlocks >= blocksNeeded;
  const structureOk = scan.headerCount > 0 && scan.mismatches * 20 <= scan.livePages;
  const emptyButFormatted = scan.magic && scan.mismatches === 0;
  return structureOk || emptyButFormatted ? scan : null;
}

class SpiffsReader {
  constructor(image, scan) {
    this.image = image;
    this.scan = scan;
    this.pageSize = scan.pageSize;
    this.dataPerPage = scan.pageSize - PAGE_HEADER_LEN;
    this.entriesPerIndexPage = Math.floor((scan.pageSize - INDEX_HEADER_LEN) / 2);
    this.warnings = [];
    this.setVariant(HEADER_VARIANTS[0]);
  }

  setVariant(variant) {
    this.variant = variant;
    let headerLen = INDEX_HEADER_LEN + 4 + 1 + OBJ_NAME_LEN + variant.metaLen;
    if (variant.alignedTables) headerLen = (headerLen + 1) & ~1;
    this.headerLen = headerLen;
    this.entriesInHeader = Math.floor((this.pageSize - headerLen) / 2);
  }

  /** Page index of the data page holding data span `span` of object `id`. */
  dataPage(id, span) {
    let indexSpan = 0;
    let entryOff = this.headerLen + span * 2;
    if (span >= this.entriesInHeader) {
      const rest = span - this.entriesInHeader;
      indexSpan = 1 + Math.floor(rest / this.entriesPerIndexPage);
      entryOff = INDEX_HEADER_LEN + (rest % this.entriesPerIndexPage) * 2;
    }
    const indexPage = this.scan.indexPages.get(id * 65536 + indexSpan);
    if (indexPage === undefined) throw new Error(`index page ${indexSpan} is missing`);
    const page = le16(this.image, indexPage * this.pageSize + entryOff);
    if (page >= this.scan.pageCount) throw new Error(`data page ${span} is not allocated`);
    const off = page * this.pageSize;
    const flags = this.image[off + 4];
    if (le16(this.image, off) !== id || le16(this.image, off + 2) !== span || (flags & FLAG_INDEX) === 0 || !isLive(flags)) {
      throw new Error(`data page ${span} does not belong to the file`);
    }
    return page;
  }

  /** Size of an object from its header page; a never-written file has no length yet. */
  objectSize(headerPage) {
    const size = le32(this.image, headerPage * this.pageSize + INDEX_HEADER_LEN);
    return size === UNDEFINED_LEN ? 0 : size;
  }

  /**
   * Pick the header variant under which the index tables of the existing
   * files point at their own data pages.
   */
  detectVariant(headers) {
    let best = null;
    for (const variant of HEADER_VARIANTS) {
      this.setVariant(variant);
      let score = 0;
      for (const { id, page } of headers) {
        const size = this.objectSize(page);
        const spans = Math.min(Math.ceil(size / this.dataPerPage), this.entriesInHeader);
        for (let span = 0; span < spans; span++) {
          try {
            this.dataPage(id, span);
            score++;
          } catch {
            score--;
          }
        }
      }
      if (!best || score > best.score) best = { variant, score };
    }
    this.setVariant(best.variant);
    if (best.score <= 0 && headers.length > 0) {
      this.warnings.push(
        'No file has readable data, so the metadata length could not be verified; assuming the ESP-IDF default (4)',
      );
    }
  }

  readFile(id, size) {
    if (size > this.scan.pageCount * this.dataPerPage) throw new Error('file size exceeds the filesystem size');
    const out = new Uint8Array(size);
    for (let span = 0, done = 0; done < size; span++) {
      const start = this.dataPage(id, span) * this.pageSize + PAGE_HEADER_LEN;
      const length = Math.min(this.dataPerPage, size - done);
      out.set(this.image.subarray(start, start + length), done);
      done += length;
    }
    return out;
  }
}

/**
 * Open a SPIFFS image.
 *
 * @param {Uint8Array} image Whole partition contents.
 * @returns {{
 *   type: 'spiffs',
 *   info: { blockSize: number, blockCount: number, pageSize: number, usedBytes: number,
 *           objNameLen: number, metaLen: number, alignedTables: boolean,
 *           magic: boolean, magicLength: boolean },
 *   warnings: string[],
 *   list: () => Array<{ path: string, name: string, isDir: boolean, size: number, mtime?: number }>,
 *   read: (path: string) => Uint8Array,
 * }} Handle. The listing contains files only (SPIFFS is flat); `mtime` is the
 *   Unix time ESP-IDF keeps in the 4-byte metadata, when set.
 * @throws {Error} When the image does not look like SPIFFS in any supported geometry.
 */
export function openSpiffs(image) {
  if (!(image instanceof Uint8Array)) throw new Error('SPIFFS: image must be a Uint8Array');
  let scan = null;
  for (const geometry of GEOMETRIES) {
    scan = scanGeometry(image, geometry);
    if (scan) break;
  }
  if (!scan) {
    throw new Error('Not a SPIFFS image: object lookup tables do not match the page headers in any supported geometry');
  }

  const fs = new SpiffsReader(image, scan);
  if (scan.mismatches > 0) {
    fs.warnings.push(`${scan.mismatches} object lookup entries do not match their pages and were ignored`);
  }
  if (scan.duplicates > 0) {
    fs.warnings.push(`${scan.duplicates} duplicate index pages found (interrupted update); the first copy is used`);
  }

  const headers = [];
  for (const [key, page] of scan.indexPages) {
    if (key % 65536 === 0) headers.push({ id: Math.floor(key / 65536), page });
  }
  fs.detectVariant(headers);

  const entries = [];
  const files = new Map();
  for (const { id, page } of headers) {
    const off = page * scan.pageSize;
    const nameStart = off + INDEX_HEADER_LEN + 5;
    let nameEnd = nameStart;
    while (nameEnd < nameStart + OBJ_NAME_LEN && image[nameEnd] !== 0) nameEnd++;
    const rawName = utf8.decode(image.subarray(nameStart, nameEnd));
    const path = rawName.startsWith('/') ? rawName : `/${rawName}`;
    if (files.has(path)) {
      fs.warnings.push(`Two objects are named ${path}; only the first is listed`);
      continue;
    }
    const entry = { path, name: path.slice(path.lastIndexOf('/') + 1), isDir: false, size: fs.objectSize(page) };
    if (fs.variant.metaLen === 4) {
      const mtime = le32(image, nameStart + OBJ_NAME_LEN);
      if (mtime !== 0 && mtime !== 0xffffffff) entry.mtime = mtime;
    }
    entries.push(entry);
    files.set(path, { id, size: entry.size });
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  return {
    type: 'spiffs',
    info: {
      blockSize: scan.blockSize,
      blockCount: scan.blockCount,
      pageSize: scan.pageSize,
      usedBytes: scan.livePages * scan.pageSize,
      objNameLen: OBJ_NAME_LEN,
      metaLen: fs.variant.metaLen,
      alignedTables: fs.variant.alignedTables,
      magic: scan.magic,
      magicLength: scan.magicLength,
    },
    warnings: fs.warnings,
    list: () => entries.map((e) => ({ ...e })),
    read(path) {
      const file = files.get(path);
      if (!file) throw new Error(`SPIFFS: no such file: ${path}`);
      try {
        return fs.readFile(file.id, file.size);
      } catch (err) {
        throw new Error(`SPIFFS: cannot read ${path}: ${err.message}`);
      }
    },
  };
}
