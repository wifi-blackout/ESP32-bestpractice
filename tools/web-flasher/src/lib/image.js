// Firmware image inspection and write-plan checks. No device access here.

import { looksLikePartitionTable, isSoundPartitionTable, partitionTableProblem, parsePartitionTable, PARTITION_TABLE_MAX_LEN } from './partitions.js';

const IMAGE_MAGIC = 0xe9;
const APP_DESC_MAGIC = 0xabcd5432;
const APP_DESC_OFFSET = 24 + 8; // image header + first segment header
const PT_LOW = 0x8000; // below this lies the bootloader area

const FLASH_MODES = ['qio', 'qout', 'dio', 'dout'];
const FLASH_SIZES = ['1MB', '2MB', '4MB', '8MB', '16MB', '32MB', '64MB', '128MB'];

/** Image-header chip IDs (esp_chip_id_t). */
export const CHIP_ID_NAMES = {
  0: 'ESP32', 2: 'ESP32-S2', 5: 'ESP32-C3', 9: 'ESP32-S3', 12: 'ESP32-C2', 13: 'ESP32-C6',
  16: 'ESP32-H2', 18: 'ESP32-P4', 20: 'ESP32-C61', 23: 'ESP32-C5', 25: 'ESP32-H21', 28: 'ESP32-H4',
  31: 'ESP32-E22', 32: 'ESP32-S31',
};

function cstr(data, off, len) {
  let s = '';
  for (let i = 0; i < len && off + i < data.length; i++) {
    const c = data[off + i];
    if (c === 0) break;
    s += c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : '?';
  }
  return s;
}

/**
 * Parse an ESP image header at `at`.
 * @param {Uint8Array} data
 * @param {number} [at]
 * @returns {null | {segments:number, flashMode:string, flashSize:string, entry:number, chipId:number,
 *   chipName:string|null, minRev:number, hashAppended:boolean,
 *   app: null | {project:string, version:string, idf:string, date:string, time:string}}}
 */
export function parseImageHeader(data, at = 0) {
  if (data.length < at + 24 || data[at] !== IMAGE_MAGIC) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const segments = data[at + 1];
  if (segments === 0 || segments > 16) return null;
  const chipId = dv.getUint16(at + 12, true);
  const header = {
    segments,
    flashMode: FLASH_MODES[data[at + 2]] || '0x' + data[at + 2].toString(16),
    flashSize: FLASH_SIZES[data[at + 3] >> 4] || '?',
    entry: dv.getUint32(at + 4, true),
    chipId,
    chipName: CHIP_ID_NAMES[chipId] || null,
    minRev: data[at + 14],
    hashAppended: data[at + 23] === 1,
    app: null,
  };
  const d = at + APP_DESC_OFFSET;
  if (data.length >= d + 144 && dv.getUint32(d, true) === APP_DESC_MAGIC) {
    header.app = {
      version: cstr(data, d + 16, 32),
      project: cstr(data, d + 48, 32),
      time: cstr(data, d + 80, 16),
      date: cstr(data, d + 96, 16),
      idf: cstr(data, d + 112, 32),
    };
  }
  return header;
}

/**
 * Classify a file by its content.
 * @param {Uint8Array} data
 * @param {number} bootloaderOffset the connected chip's bootloader offset
 * @returns {{kind:'empty'|'image'|'merged'|'partition-table'|'data', header: ReturnType<typeof parseImageHeader>}}
 */
export function classifyFile(data, bootloaderOffset = 0) {
  if (!data.length) return { kind: 'empty', header: null };
  if (looksLikePartitionTable(data)) return { kind: 'partition-table', header: null };
  const header = parseImageHeader(data, 0);
  if (header) {
    const merged = data.length > 0x8000 + 32 && looksLikePartitionTable(data.subarray(0x8000));
    return { kind: merged ? 'merged' : 'image', header };
  }
  // A merged image starts with padding when its chip's bootloader is not at 0. Look at every
  // such offset, whatever chip is connected, so that a merged image for another chip is seen.
  for (const off of new Set([bootloaderOffset, 0x1000, 0x2000])) {
    if (off <= 0) continue;
    const inner = parseImageHeader(data, off);
    if (inner) return { kind: 'merged', header: inner };
  }
  return { kind: 'data', header: null };
}

const hex = (n) => '0x' + n.toString(16);

/**
 * Where the image data ends (header, segments, checksum byte padded to 16), or null when the
 * bytes are not a well-formed image with a correct checksum. Not for the ESP8266 format.
 * @param {Uint8Array} data
 * @returns {number|null}
 */
function imageDataEnd(data) {
  if (data.length < 24 || data[0] !== IMAGE_MAGIC) return null;
  const segments = data[1];
  if (segments === 0 || segments > 16) return null;
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let at = 24;
  let sum = 0xef;
  for (let s = 0; s < segments; s++) {
    if (at + 8 > data.length) return null;
    const len = dv.getUint32(at + 4, true);
    at += 8;
    if (len > data.length - at) return null;
    for (let i = 0; i < len; i++) sum ^= data[at + i];
    at += len;
  }
  const end = (at + 16) & ~15; // the checksum is the last byte of the next 16-byte boundary
  if (end > data.length || data[end - 1] !== sum) return null;
  return end;
}

/**
 * Set the flash-size field of an image header, and recompute the appended SHA-256 when the
 * image has one (a bootloader checks its own digest at start-up).
 * @param {Uint8Array} data an ESP32-family image (not ESP8266)
 * @param {number} sizeCode the header code for the size, already shifted (0x20 = 4 MB)
 * @returns {Promise<{image: Uint8Array, note: string}>} `image` is `data` itself when nothing changed
 */
export async function setHeaderFlashSize(data, sizeCode) {
  const end = imageDataEnd(data);
  if (end === null) return { image: data, note: 'header flash size not changed: the file is not a valid image' };
  if ((data[3] & 0xf0) === (sizeCode & 0xf0)) return { image: data, note: '' };
  const hashed = data[23] === 1;
  if (hashed && end + 32 > data.length) return { image: data, note: 'header flash size not changed: the image says it has a SHA-256 but is too short to hold one' };
  const image = new Uint8Array(data);
  image[3] = (data[3] & 0x0f) | (sizeCode & 0xf0);
  if (hashed) image.set(new Uint8Array(await crypto.subtle.digest('SHA-256', image.subarray(0, end))), end);
  return { image, note: `header flash size set to ${FLASH_SIZES[sizeCode >> 4] || hex(sizeCode)}` + (hashed ? '; SHA-256 recomputed' : '') };
}

/**
 * Why a region cannot be erased, or '' when it can.
 * @param {number} address
 * @param {number} size
 * @param {number|null} flashSizeBytes null when the flash size was not detected
 * @returns {string}
 */
export function eraseRegionProblem(address, size, flashSizeBytes) {
  if (!Number.isSafeInteger(address) || !Number.isSafeInteger(size) || address < 0 || size <= 0) {
    return 'Offset and size must be whole numbers, and the size more than zero.';
  }
  if (address % 0x1000 || size % 0x1000) return 'Offset and size must be multiples of 0x1000.';
  // the loader takes 32-bit numbers: anything larger would wrap round to a different region
  if (address + size > 0x100000000) return 'The region ends beyond what the loader can address (4 GB).';
  if (flashSizeBytes && address + size > flashSizeBytes) return 'The region ends past the end of the flash.';
  return '';
}

/** The partition table a plan would put on the device, or null when the plan has none. */
function plannedPartitions(rows, bootloaderOffset) {
  for (const r of rows) {
    if (!Number.isInteger(r.address)) continue;
    const { kind } = classifyFile(r.data, bootloaderOffset);
    // only a table at the default offset is the one the bootloader will read
    if (kind === 'partition-table' && r.address === 0x8000) return parsePartitionTable(r.data).entries;
    if (kind === 'merged' && r.address === 0 && r.data.length >= 0x8000 + 32 && looksLikePartitionTable(r.data.subarray(0x8000))) {
      return parsePartitionTable(r.data.subarray(0x8000, 0x8000 + PARTITION_TABLE_MAX_LEN)).entries;
    }
  }
  return null;
}

/**
 * Check a write plan against the connected device.
 * `fatal` issues can never be overridden; `block` issues need an explicit override; `warn` is advice.
 * @param {Array<{name:string, address:number, data:Uint8Array}>} rows
 * @param {{chipName:string, imageChipId:number|null, bootloaderOffset:number, flashSizeBytes:number|null,
 *   secureBoot:boolean, flashEncryption:boolean, eraseAll?:boolean,
 *   partitions?:Array<{name:string,type:number,offset:number,size:number}>}} dev
 *   `partitions` is the table now on the device; `eraseAll` says the flash is erased before the write
 * @returns {Array<{level:'fatal'|'block'|'warn'|'info', row:number|null, msg:string}>}
 */
export function checkPlan(rows, dev) {
  const issues = [];
  const add = (level, row, msg) => issues.push({ level, row, msg });
  if (!rows.length) add('fatal', null, 'Nothing to write.');
  if (dev.secureBoot) add('block', null, 'Secure boot is enabled on this chip: unsigned images will not boot.');
  if (dev.flashEncryption) {
    add('block', null, 'Flash encryption is enabled: plaintext written through the ROM loader will not be readable by the chip.');
  }
  if (dev.secureBoot == null || dev.flashEncryption == null) {
    add('warn', null, 'Secure boot and flash encryption state could not be read from this chip; the checks for them were not made.');
  }
  if (rows.length && !dev.flashSizeBytes) {
    add('warn', null, 'The flash size was not detected: rows are not checked against the end of the flash.');
  }
  const isEsp8266 = dev.chipName === 'ESP8266';
  // Applications are checked against the table that will be on the device after the write:
  // the one in this plan when there is one, and no table at all after a full erase.
  const planned = plannedPartitions(rows, dev.bootloaderOffset);
  const partitions = planned ?? (dev.eraseAll ? [] : dev.partitions || []);
  const whichTable = planned ? 'the partition table in this plan' : 'the device\'s current table';

  rows.forEach((r, i) => {
    const label = r.name || `row ${i + 1}`;
    if (!Number.isInteger(r.address) || r.address < 0) {
      add('fatal', i, `${label}: invalid address.`);
      return;
    }
    const { kind, header } = classifyFile(r.data, dev.bootloaderOffset);
    if (kind === 'empty') {
      add('fatal', i, `${label}: file is empty.`);
      return;
    }
    const end = r.address + r.data.length;
    if (end > 0x100000000) {
      add('fatal', i, `${label}: ${hex(r.address)} is beyond what the loader can address.`);
      return;
    }
    if (dev.flashSizeBytes && end > dev.flashSizeBytes) {
      add('fatal', i, `${label}: ends at ${hex(end)}, past the ${dev.flashSizeBytes / 1048576} MB flash.`);
    }
    if (r.address % 0x1000) {
      add('warn', i, `${label}: ${hex(r.address)} is not on a 4 KB sector boundary; the whole sector is erased first.`);
    }
    if (header && !isEsp8266 && dev.imageChipId != null && header.chipId !== dev.imageChipId) {
      const built = header.chipName || `chip ID ${header.chipId}`;
      add('block', i, `${label}: image was built for ${built}, but the connected chip is ${dev.chipName}.`);
    }
    if (kind === 'merged') {
      if (r.address !== 0) add('block', i, `${label}: looks like a merged image, which belongs at 0x0, not ${hex(r.address)}.`);
    } else if (kind === 'image' && r.address < PT_LOW) {
      if (r.address !== dev.bootloaderOffset) {
        add('block', i, `${label}: a bootloader for ${dev.chipName} belongs at ${hex(dev.bootloaderOffset)}, not ${hex(r.address)}.`);
      }
      if (header.app) add('block', i, `${label}: this is an application image, placed in the bootloader area.`);
    } else if (kind === 'data' && r.address < PT_LOW) {
      add('warn', i, `${label}: no image header found, but it is placed in the bootloader area.`);
    } else if (kind === 'partition-table' && r.address !== 0x8000) {
      add('warn', i, `${label}: partition table placed at ${hex(r.address)}; the default is 0x8000. ${partitions.length ? `Applications are checked against ${whichTable}, not this file.` : 'Applications are not checked against this file.'}`);
    }
    // Anything else whose erased sectors reach 0x8000 replaces the table there without the plan
    // saying so. A table file at 0x8000 and a merged image with a table at 0x8000 are exempt (a
    // merged image placed elsewhere than 0 is blocked above). 0x8000 is the default position, not a certainty: a plan
    // that carries a table file for another address gets a warning, not a block.
    // What this row puts at 0x8000 as a table, when it does, and what is wrong with it. A table
    // file is one sector at most; a longer file that merely starts like one is not a table file.
    let badTable = '';
    if (kind === 'partition-table' && r.address === 0x8000) {
      badTable = r.data.length > 0x1000 ? 'the file is longer than one 4 KB sector' : partitionTableProblem(r.data);
    } else if (kind === 'merged' && r.address === 0 && r.data.length >= 0x8000 + 32 && looksLikePartitionTable(r.data.subarray(0x8000))) {
      badTable = partitionTableProblem(r.data.subarray(0x8000));
    }
    if (badTable && !isEsp8266) add('block', i, `${label}: the partition table it writes at 0x8000 is not usable: ${badTable}. A chip with a bad table does not start.`);
    const isTable = badTable !== '' || (kind === 'partition-table' && r.address === 0x8000)
      // a merged image is exempt only when it does put a table at 0x8000: one recognised by an
      // inner bootloader header alone may carry none, and still erases the sector
      || (kind === 'merged' && (r.address !== 0
        || (r.data.length >= 0x8000 + 32 && isSoundPartitionTable(r.data.subarray(0x8000)))));
    const firstSector = Math.floor(r.address / 0x1000) * 0x1000;
    if (!isTable && !isEsp8266 && firstSector < 0x8000 + 0x1000 && end > 0x8000) {
      // another row that is a table file placed past the default sector, or a table inside this
      // very image at a later 4 KB boundary (a merged image built with a custom table offset)
      let tableElsewhere = rows.some((o) => o !== r && Number.isInteger(o.address) && o.address >= 0x9000
        && o.data.length <= 0x1000 && isSoundPartitionTable(o.data));
      for (let off = 0x9000 - r.address; !tableElsewhere && off <= 0x20000 && off + 32 <= r.data.length; off += 0x1000) {
        if (off >= 0 && kind !== 'partition-table' && isSoundPartitionTable(r.data.subarray(off))) tableElsewhere = true;
      }
      // a row that starts inside the table sector destroys the table just as one that runs into it does
      add(r.address < 0x8000 + 0x1000 && !tableElsewhere ? 'block' : 'warn', i,
        `${label}: erases the default partition table position at 0x8000 (its sectors span ${hex(firstSector)} to ${hex(Math.ceil(end / 0x1000) * 0x1000)}) and is not a partition table placed there.`);
    }
    if (kind === 'image' && !header.app && r.address >= PT_LOW && !isEsp8266) {
      add('block', i, `${label}: has no application descriptor, so it looks like a bootloader, which belongs at ${hex(dev.bootloaderOffset)}, not ${hex(r.address)}.`);
    }
    if (kind === 'image' && header.app && r.address >= PT_LOW && partitions.length) {
      const part = partitions.find((p) => p.offset === r.address);
      if (!part) {
        add('warn', i, `${label}: ${hex(r.address)} is not the start of any partition in ${whichTable}.`);
      } else if (part.type !== 0) {
        add('warn', i, `${label}: application image placed in data partition "${part.name}".`);
      } else if (r.data.length > part.size) {
        add('block', i, `${label}: ${r.data.length} bytes do not fit partition "${part.name}" (${part.size} bytes).`);
      }
    }
  });

  const sorted = rows.map((r, i) => ({ i, start: r.address, end: r.address + r.data.length }))
    .filter((r) => Number.isInteger(r.start)).sort((a, b) => a.start - b.start);
  // Each row is written on its own and its sectors are erased first, so two rows must not
  // even share a 4 KB sector: the later write would erase part of the earlier one.
  let prev = null;
  for (const cur of sorted) {
    if (prev && cur.start < prev.end) {
      add('fatal', cur.i, `Rows ${prev.i + 1} and ${cur.i + 1} overlap at ${hex(cur.start)}.`);
    } else if (prev && Math.floor(cur.start / 0x1000) < Math.ceil(prev.end / 0x1000)) {
      add('fatal', cur.i, `Rows ${prev.i + 1} and ${cur.i + 1} share the 4 KB sector at ${hex(Math.floor(cur.start / 0x1000) * 0x1000)}; writing one would erase part of the other.`);
    }
    if (!prev || cur.end > prev.end) prev = cur;
  }
  return issues;
}
