/**
 * Read-only FAT12/FAT16/FAT32 reader for ESP32 data partitions.
 *
 * Handles both layouts ESP-IDF produces:
 *  - FAT on top of the wear-levelling layer, version 2
 *    (esp_vfs_fat_spiflash_mount_rw_wl, wl_fatfsgen.py), and
 *  - raw FAT starting at offset 0 (read-only images from fatfsgen.py).
 *
 * Wear-levelling layout for a partition of P bytes and 4096-byte sectors
 * (WL_Flash::config):
 *
 *   [ data sectors, one of them the "dummy" ] [ state copy 1 ] [ state copy 2 ] [ config ]
 *
 * Each state copy is a 64-byte wl_state_t followed by one 16-byte record per
 * dummy-sector move. The number of valid records is the current dummy
 * position `pos`; `move_count` in the state counts full passes. Logical
 * address A lives at (WL_Flash::calcAddr):
 *
 *   r = (flash_size - move_count * page + A) % flash_size;  if (r >= pos * page) r += page
 *
 * The image is untrusted: all offsets are bounds-checked, cluster chains and
 * directory recursion are capped and loop-protected.
 */

const WL_SECTOR_SIZE = 4096;
const WL_STATE_SIZE = 64;
const WL_STATE_CRC_LEN = 60;
const WL_RECORD_SIZE = 16;
const WL_CONFIG_CRC_LEN = 32; // eight 32-bit fields, then the CRC

const ATTR_READ_ONLY = 0x01;
const ATTR_HIDDEN = 0x02;
const ATTR_SYSTEM = 0x04;
const ATTR_VOLUME_ID = 0x08;
const ATTR_DIRECTORY = 0x10;
const ATTR_LONG_NAME = ATTR_READ_ONLY | ATTR_HIDDEN | ATTR_SYSTEM | ATTR_VOLUME_ID;

const DIR_ENTRY_SIZE = 32;
const MAX_DEPTH = 32;
const MAX_ENTRIES = 65536;
const MAX_DIR_BYTES = 4 * 1024 * 1024;

/** Offsets of the 13 UTF-16 code units inside a long-file-name directory entry. */
const LFN_CHAR_OFFSETS = [1, 3, 5, 7, 9, 14, 16, 18, 20, 22, 24, 28, 30];

const le16 = (buf, off) => buf[off] | (buf[off + 1] << 8);
const le32 = (buf, off) =>
  (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/**
 * crc32_le(UINT32_MAX, ...) as used by the wear-levelling layer: the ROM
 * routine inverts its seed, so the register starts at zero.
 */
function wlCrc(buf, start, end) {
  let crc = 0;
  for (let i = start; i < end; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return ~crc >>> 0;
}

/**
 * Parse the wear-levelling layer of a whole-partition image.
 *
 * When neither state copy has a valid CRC the initial mapping (no moves) is
 * returned with `stateValid: false`: that is what WL_Flash::init falls back
 * to on the device, and it lets the caller test for a boot sector there.
 *
 * @returns {null | { stateValid: boolean, flashSize: number, pos: number, moveCount: number,
 *   maxPos: number, version: number, deviceId: number, warnings: string[] }} null when the
 *   image is too small to hold the layer.
 */
function readWearLevelling(image) {
  const partitionSize = image.length - (image.length % WL_SECTOR_SIZE);
  const sectors = partitionSize / WL_SECTOR_SIZE;
  const stateSize =
    Math.ceil((WL_STATE_SIZE + sectors * WL_RECORD_SIZE) / WL_SECTOR_SIZE) * WL_SECTOR_SIZE;
  const configAddr = partitionSize - WL_SECTOR_SIZE;
  const stateAddrs = [configAddr - 2 * stateSize, configAddr - stateSize];
  const flashSize = stateAddrs[0] - WL_SECTOR_SIZE; // one data sector is always the dummy
  if (flashSize < WL_SECTOR_SIZE) return null;

  const valid = stateAddrs.filter(
    (addr) => wlCrc(image, addr, addr + WL_STATE_CRC_LEN) === le32(image, addr + WL_STATE_CRC_LEN),
  );
  const warnings = [];
  if (valid.length === 0) {
    warnings.push('No wear-levelling state copy has a valid CRC; assuming the initial sector mapping');
    return { stateValid: false, flashSize, pos: 0, moveCount: 0, maxPos: flashSize / WL_SECTOR_SIZE + 1,
      version: 0, deviceId: 0, warnings };
  }
  if (valid.length === 1) warnings.push('Only one wear-levelling state copy has a valid CRC; using it');
  const state = valid[0];

  const maxPos = le32(image, state + 4);
  const moveCount = le32(image, state + 8);
  const blockSize = le32(image, state + 20);
  const version = le32(image, state + 24);
  const deviceId = le32(image, state + 28);
  if (version !== 2) warnings.push(`Wear-levelling state version ${version} is not the supported version 2`);
  if (blockSize !== WL_SECTOR_SIZE) warnings.push(`Wear-levelling block size ${blockSize} is not 4096`);
  if (maxPos !== flashSize / WL_SECTOR_SIZE + 1) {
    warnings.push('Wear-levelling state does not match the image size; is this the whole partition?');
  }
  if (wlCrc(image, configAddr, configAddr + WL_CONFIG_CRC_LEN) !== le32(image, configAddr + WL_CONFIG_CRC_LEN)) {
    warnings.push('Wear-levelling config sector has a bad CRC');
  }

  // WL_Flash::recoverPos: the dummy position is the number of leading valid move records.
  const limit = Math.min(maxPos, Math.floor((stateSize - WL_STATE_SIZE) / WL_RECORD_SIZE));
  const word = new Uint8Array(4);
  const recordIsSet = (n) => {
    const record = state + WL_STATE_SIZE + n * WL_RECORD_SIZE;
    for (let i = 0; i < 4; i++) {
      const value = (deviceId + n * 4 + i) >>> 0;
      word.set([value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, value >>> 24]);
      if (wlCrc(word, 0, 4) !== le32(image, record + i * 4)) return false;
    }
    return true;
  };
  let pos = 0;
  while (pos < limit && recordIsSet(pos)) pos++;
  if (pos === maxPos && pos !== 0) pos--;

  return { stateValid: true, flashSize, pos, moveCount, maxPos, version, deviceId, warnings };
}

/** Rebuild the logical (FAT-visible) device from a wear-levelled image. */
function unwrapWearLevelling(image, wl) {
  const out = new Uint8Array(wl.flashSize);
  const dummyAddr = wl.pos * WL_SECTOR_SIZE;
  const shift = (wl.moveCount * WL_SECTOR_SIZE) % wl.flashSize;
  for (let addr = 0; addr < wl.flashSize; addr += WL_SECTOR_SIZE) {
    let phys = (wl.flashSize - shift + addr) % wl.flashSize;
    if (phys >= dummyAddr) phys += WL_SECTOR_SIZE;
    out.set(image.subarray(phys, phys + WL_SECTOR_SIZE), addr);
  }
  return out;
}

/**
 * Validate a boot sector and derive the volume geometry.
 * @returns {object | null} null when the sector is not a plausible FAT boot sector.
 */
function parseBootSector(dev) {
  if (dev.length < 512 || dev[510] !== 0x55 || dev[511] !== 0xaa) return null;
  if (dev[0] !== 0xeb && dev[0] !== 0xe9) return null;
  const sectorSize = le16(dev, 11);
  const sectorsPerCluster = dev[13];
  const reservedSectors = le16(dev, 14);
  const fatCount = dev[16];
  const rootEntryCount = le16(dev, 17);
  const totalSectors = le16(dev, 19) || le32(dev, 32);
  const fatSectors = le16(dev, 22) || le32(dev, 36);
  if (![512, 1024, 2048, 4096].includes(sectorSize)) return null;
  if (sectorsPerCluster === 0 || (sectorsPerCluster & (sectorsPerCluster - 1)) !== 0) return null;
  if (reservedSectors === 0 || fatCount < 1 || fatCount > 2 || fatSectors === 0 || totalSectors === 0) return null;

  const rootDirSectors = Math.ceil((rootEntryCount * DIR_ENTRY_SIZE) / sectorSize);
  const firstDataSector = reservedSectors + fatCount * fatSectors + rootDirSectors;
  if (firstDataSector >= totalSectors) return null;
  const clusterCount = Math.floor((totalSectors - firstDataSector) / sectorsPerCluster);
  const fatBits = clusterCount < 4085 ? 12 : clusterCount < 65525 ? 16 : 32;
  if (fatBits !== 32 && rootEntryCount === 0) return null;

  const labelOffset = fatBits === 32 ? 71 : 43;
  return {
    sectorSize,
    clusterSize: sectorSize * sectorsPerCluster,
    clusterCount,
    totalSectors,
    fatBits,
    fatOffset: reservedSectors * sectorSize,
    fatBytes: fatSectors * sectorSize,
    rootDirOffset: (reservedSectors + fatCount * fatSectors) * sectorSize,
    rootDirBytes: rootEntryCount * DIR_ENTRY_SIZE,
    rootCluster: fatBits === 32 ? le32(dev, 44) : 0,
    dataOffset: firstDataSector * sectorSize,
    bootLabel: decodeOem(dev.subarray(labelOffset, labelOffset + 11)).trimEnd(),
  };
}

/** Decode OEM-codepage bytes; only ASCII is exact, other bytes map to Latin-1. */
function decodeOem(bytes) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
}

/** Checksum of an 11-byte short name, stored in each of its long-name entries. */
function shortNameChecksum(dev, off) {
  let sum = 0;
  for (let i = 0; i < 11; i++) sum = (((sum & 1) << 7) + (sum >>> 1) + dev[off + i]) & 0xff;
  return sum;
}

/** Decode an 8.3 name, honouring the Windows NT lower-case flags. */
function decodeShortName(dev, off) {
  const flags = dev[off + 12];
  const raw = dev.slice(off, off + 11);
  if (raw[0] === 0x05) raw[0] = 0xe5;
  let base = decodeOem(raw.subarray(0, 8)).trimEnd();
  let ext = decodeOem(raw.subarray(8, 11)).trimEnd();
  if (flags & 0x08) base = base.toLowerCase();
  if (flags & 0x10) ext = ext.toLowerCase();
  return ext ? `${base}.${ext}` : base;
}

/** FAT date/time fields to Unix seconds (the fields carry no time zone; UTC is assumed). */
function fatTimestamp(date, time) {
  if (date === 0) return undefined;
  const ms = Date.UTC(
    1980 + (date >>> 9),
    ((date >>> 5) & 0x0f) - 1,
    date & 0x1f,
    time >>> 11,
    (time >>> 5) & 0x3f,
    (time & 0x1f) * 2,
  );
  return Math.floor(ms / 1000);
}

class FatReader {
  constructor(dev, geometry, warnings) {
    this.dev = dev;
    this.g = geometry;
    this.warnings = warnings;
    this.entries = [];
    this.files = new Map();
    this.label = '';
  }

  /** Raw FAT entry for a cluster, or null when it lies outside the table. */
  fatEntry(cluster) {
    const { fatBits, fatOffset, fatBytes } = this.g;
    const dev = this.dev;
    const off = fatOffset + (fatBits === 12 ? cluster + (cluster >> 1) : cluster * (fatBits / 8));
    const width = fatBits === 32 ? 4 : 2;
    if (off + width > fatOffset + fatBytes || off + width > dev.length) return null;
    if (fatBits === 12) return cluster & 1 ? le16(dev, off) >> 4 : le16(dev, off) & 0xfff;
    return fatBits === 16 ? le16(dev, off) : le32(dev, off) & 0x0fffffff;
  }

  /** Next cluster in the chain, or null at end of chain / bad value. */
  nextCluster(cluster) {
    const value = this.fatEntry(cluster);
    return value !== null && value >= 2 && value < this.g.clusterCount + 2 ? value : null;
  }

  /**
   * Collect the clusters of a chain, stopping at `maxClusters`, at the end
   * marker, or at the first cluster seen twice.
   */
  clusterChain(first, maxClusters) {
    const chain = [];
    const seen = new Set();
    let cluster = first;
    while (cluster !== null && cluster >= 2 && cluster < this.g.clusterCount + 2 && chain.length < maxClusters) {
      if (seen.has(cluster)) throw new Error('cluster chain loops');
      seen.add(cluster);
      chain.push(cluster);
      cluster = this.nextCluster(cluster);
    }
    return chain;
  }

  clusterData(cluster) {
    const start = this.g.dataOffset + (cluster - 2) * this.g.clusterSize;
    if (start + this.g.clusterSize > this.dev.length) throw new Error(`cluster ${cluster} is outside the image`);
    return this.dev.subarray(start, start + this.g.clusterSize);
  }

  /** Byte ranges `[start, end)` of the device that make up a directory. */
  directoryExtents(firstCluster) {
    const { g, dev } = this;
    if (firstCluster === 0 && g.fatBits !== 32) {
      return [[g.rootDirOffset, Math.min(g.rootDirOffset + g.rootDirBytes, dev.length)]];
    }
    const chain = this.clusterChain(firstCluster || g.rootCluster, Math.ceil(MAX_DIR_BYTES / g.clusterSize));
    return chain.map((cluster) => {
      const data = this.clusterData(cluster);
      return [data.byteOffset - dev.byteOffset, data.byteOffset - dev.byteOffset + data.length];
    });
  }

  listDirectory(firstCluster, prefix, depth, visited) {
    const where = prefix || '/';
    if (depth > MAX_DEPTH) {
      this.warnings.push(`Directory nesting deeper than ${MAX_DEPTH} at ${where}; not descending`);
      return;
    }
    if (visited.has(firstCluster)) {
      this.warnings.push(`Directory ${where} links back to an already visited directory`);
      return;
    }
    visited.add(firstCluster);

    let extents;
    try {
      extents = this.directoryExtents(firstCluster);
    } catch (err) {
      this.warnings.push(`Directory ${where}: ${err.message}`);
      return;
    }

    const dev = this.dev;
    let lfn = null; // { checksum, next, units: number[] } while collecting long-name entries
    for (const [start, end] of extents) {
      for (let off = start; off + DIR_ENTRY_SIZE <= end; off += DIR_ENTRY_SIZE) {
        const first = dev[off];
        if (first === 0x00) return; // end of directory
        if (first === 0xe5) {
          lfn = null;
          continue;
        }
        const attr = dev[off + 11];
        if ((attr & 0x3f) === ATTR_LONG_NAME) {
          lfn = this.collectLongName(lfn, off);
          continue;
        }
        const longName = lfn && lfn.next === 0 && lfn.checksum === shortNameChecksum(dev, off) ? lfn.units : null;
        lfn = null;
        if (attr & ATTR_VOLUME_ID) {
          if (depth === 0 && !this.label) this.label = decodeOem(dev.subarray(off, off + 11)).trimEnd();
          continue;
        }
        if (this.entries.length >= MAX_ENTRIES) return;
        this.addEntry(off, attr, longName, prefix, depth, visited);
      }
    }
  }

  /** Fold one long-name entry (stored last piece first) into the pending name. */
  collectLongName(lfn, off) {
    const dev = this.dev;
    const seq = dev[off] & 0x3f;
    const checksum = dev[off + 13];
    if (dev[off] & 0x40) {
      lfn = { checksum, next: seq, units: [] };
    }
    if (!lfn || seq === 0 || seq !== lfn.next || checksum !== lfn.checksum) return null;
    const piece = [];
    for (const charOff of LFN_CHAR_OFFSETS) {
      const unit = le16(dev, off + charOff);
      if (unit === 0x0000) break;
      piece.push(unit);
    }
    lfn.units = piece.concat(lfn.units);
    lfn.next = seq - 1;
    return lfn;
  }

  addEntry(off, attr, longName, prefix, depth, visited) {
    const dev = this.dev;
    const name = longName ? String.fromCharCode(...longName) : decodeShortName(dev, off);
    if (name === '.' || name === '..') return;
    const isDir = (attr & ATTR_DIRECTORY) !== 0;
    const cluster = le16(dev, off + 26) + (this.g.fatBits === 32 ? le16(dev, off + 20) * 65536 : 0);
    const path = `${prefix}/${name}`;
    const entry = { path, name, isDir, size: isDir ? 0 : le32(dev, off + 28) };
    const mtime = fatTimestamp(le16(dev, off + 24), le16(dev, off + 22));
    if (mtime !== undefined) entry.mtime = mtime;
    if (this.files.has(path)) {
      this.warnings.push(`Duplicate directory entry ${path} ignored`);
      return;
    }
    this.entries.push(entry);
    this.files.set(path, { isDir, cluster, size: entry.size });
    if (isDir) {
      if (cluster < 2) this.warnings.push(`Directory ${path} has no valid start cluster`);
      else this.listDirectory(cluster, path, depth + 1, visited);
    }
  }

  readFile(cluster, size) {
    const { clusterSize } = this.g;
    if (size > this.dev.length) throw new Error('file size exceeds the image size');
    const needed = Math.ceil(size / clusterSize);
    const chain = this.clusterChain(cluster, needed);
    if (chain.length < needed) throw new Error('cluster chain is shorter than the file size');
    const out = new Uint8Array(size);
    chain.forEach((c, i) => {
      const length = Math.min(clusterSize, size - i * clusterSize);
      out.set(this.clusterData(c).subarray(0, length), i * clusterSize);
    });
    return out;
  }

  /** Bytes in allocated clusters, from the first FAT. */
  usedBytes() {
    let used = 0;
    for (let cluster = 2; cluster < this.g.clusterCount + 2; cluster++) {
      const value = this.fatEntry(cluster);
      if (value === null) break;
      if (value !== 0) used++;
    }
    return used * this.g.clusterSize;
  }
}

/**
 * Open a FAT image, with or without the ESP-IDF wear-levelling layer.
 *
 * @param {Uint8Array} image Whole partition contents.
 * @returns {{
 *   type: 'fat',
 *   info: { blockSize: number, blockCount: number, usedBytes: number, label: string,
 *           fatType: 'FAT12' | 'FAT16' | 'FAT32', clusterSize: number, clusterCount: number,
 *           wearLevelling: null | { stateValid: boolean, pos: number, moveCount: number, maxPos: number,
 *                                   version: number, deviceId: number } },
 *   warnings: string[],
 *   list: () => Array<{ path: string, name: string, isDir: boolean, size: number, mtime?: number }>,
 *   read: (path: string) => Uint8Array,
 * }} Handle. `blockSize`/`blockCount` are the FAT sector size and count;
 *   `mtime` is Unix seconds with the FAT local time taken as UTC.
 * @throws {Error} When no FAT boot sector is found in either layout.
 */
export function openFat(image) {
  if (!(image instanceof Uint8Array)) throw new Error('FAT: image must be a Uint8Array');
  const warnings = [];
  let dev = null;
  let geometry = null;
  let wearLevelling = null;

  const wl = image.length >= 5 * WL_SECTOR_SIZE ? readWearLevelling(image) : null;
  if (wl) {
    const logical = unwrapWearLevelling(image, wl);
    geometry = parseBootSector(logical);
    if (geometry) {
      dev = logical;
      warnings.push(...wl.warnings);
      wearLevelling = {
        stateValid: wl.stateValid,
        pos: wl.pos,
        moveCount: wl.moveCount,
        maxPos: wl.maxPos,
        version: wl.version,
        deviceId: wl.deviceId,
      };
    }
  }
  if (!geometry) {
    geometry = parseBootSector(image);
    dev = image;
  }
  if (!geometry) {
    throw new Error(
      'Not a FAT image: no boot sector at offset 0 and none behind an ESP-IDF wear-levelling layer',
    );
  }
  if (geometry.totalSectors * geometry.sectorSize > dev.length) {
    warnings.push('The FAT volume is larger than the image; files stored past the end cannot be read');
  }

  const fs = new FatReader(dev, geometry, warnings);
  fs.listDirectory(0, '', 0, new Set());
  if (fs.entries.length >= MAX_ENTRIES) warnings.push(`Listing stopped after ${MAX_ENTRIES} entries`);
  fs.entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const bootLabel = geometry.bootLabel === 'NO NAME' ? '' : geometry.bootLabel;

  return {
    type: 'fat',
    info: {
      blockSize: geometry.sectorSize,
      blockCount: geometry.totalSectors,
      usedBytes: fs.usedBytes(),
      label: fs.label || bootLabel,
      fatType: `FAT${geometry.fatBits}`,
      clusterSize: geometry.clusterSize,
      clusterCount: geometry.clusterCount,
      wearLevelling,
    },
    warnings,
    list: () => fs.entries.map((e) => ({ ...e })),
    read(path) {
      const file = fs.files.get(path);
      if (!file || file.isDir) throw new Error(`FAT: no such file: ${path}`);
      try {
        return fs.readFile(file.cluster, file.size);
      } catch (err) {
        throw new Error(`FAT: cannot read ${path}: ${err.message}`);
      }
    },
  };
}
