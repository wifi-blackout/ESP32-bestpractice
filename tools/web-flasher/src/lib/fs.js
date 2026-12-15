/**
 * Read-only access to the filesystems found in ESP32 data partitions:
 * LittleFS, SPIFFS and FAT (with or without ESP-IDF wear levelling).
 *
 * All readers work on a partition image already read out of flash and never
 * modify it.
 */

import { openFat } from './fs-fat.js';
import { openLittleFs } from './fs-littlefs.js';
import { openSpiffs } from './fs-spiffs.js';

/**
 * @typedef {'littlefs' | 'spiffs' | 'fat'} FsType
 *
 * @typedef {object} FsEntry
 * @property {string} path  Absolute path starting with '/'.
 * @property {string} name  Last path component.
 * @property {boolean} isDir
 * @property {number} size  File size in bytes; 0 for directories.
 * @property {number} [mtime]  Modification time in Unix seconds, when the filesystem records one.
 *
 * @typedef {object} FsHandle
 * @property {FsType} type
 * @property {{ blockSize: number, blockCount: number, pageSize?: number, usedBytes?: number,
 *   label?: string, version?: string }} info  Geometry plus filesystem-specific fields.
 * @property {string[]} warnings  Damage and oddities found while opening and listing.
 * @property {() => FsEntry[]} list  Full recursive listing, sorted by path.
 * @property {(path: string) => Uint8Array} read  Contents of one file; throws on unknown paths.
 */

/**
 * Readers in detection order. LittleFS and FAT have positive signatures;
 * SPIFFS has none without its optional magic, so it is tried last.
 */
const READERS = [
  ['littlefs', openLittleFs],
  ['fat', openFat],
  ['spiffs', openSpiffs],
];

/** Accepts partition-table subtype spellings as well as the canonical names. */
function normaliseHint(hint) {
  if (typeof hint !== 'string') return null;
  const key = hint.trim().toLowerCase();
  if (key === 'fatfs' || key === 'ffat' || key === 'vfat') return 'fat';
  if (key === 'lfs') return 'littlefs';
  return READERS.some(([type]) => type === key) ? key : null;
}

/** Readers with the hinted type moved to the front. */
function orderedReaders(hint) {
  const type = normaliseHint(hint);
  return [...READERS].sort((a, b) => (b[0] === type) - (a[0] === type));
}

function tryOpen(open, image) {
  try {
    return open(image);
  } catch {
    return null;
  }
}

/**
 * Identify the filesystem in a partition image. Never throws.
 *
 * @param {Uint8Array} image Whole partition contents.
 * @param {string} [hint] Type to try first, e.g. the partition subtype
 *   ('littlefs', 'spiffs', 'fat'). Only a preference: Arduino LittleFS
 *   images usually sit in a partition whose subtype says 'spiffs'.
 * @returns {FsType | null}
 */
export function detectFs(image, hint) {
  if (!(image instanceof Uint8Array)) return null;
  for (const [type, open] of orderedReaders(hint)) {
    if (tryOpen(open, image)) return type;
  }
  return null;
}

/**
 * Open a partition image for browsing.
 *
 * @param {Uint8Array} image Whole partition contents.
 * @param {string} [hint] Filesystem type. When given, only that reader is
 *   used and its error is thrown if the image is something else; when
 *   omitted the type is auto-detected.
 * @returns {FsHandle}
 * @throws {Error} When the image is not the hinted filesystem, or not a
 *   recognised filesystem at all.
 */
export function openFs(image, hint) {
  if (!(image instanceof Uint8Array)) throw new Error('openFs: image must be a Uint8Array');
  if (hint !== undefined && hint !== null) {
    const type = normaliseHint(hint);
    const reader = READERS.find(([name]) => name === type);
    if (!reader) throw new Error(`openFs: unknown filesystem type "${hint}"`);
    return reader[1](image);
  }
  for (const [, open] of READERS) {
    const handle = tryOpen(open, image);
    if (handle) return handle;
  }
  throw new Error('No LittleFS, FAT or SPIFFS filesystem recognised in this image');
}
