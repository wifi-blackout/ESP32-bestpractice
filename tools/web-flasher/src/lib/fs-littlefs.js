/**
 * Read-only LittleFS v2 reader (on-disk format 2.0 and 2.1).
 *
 * Works on a partition image held in memory. The image is untrusted flash
 * content: every block address, offset and length is bounds-checked, every
 * chain is capped, and damage to one entry is reported in `warnings` without
 * aborting the listing.
 *
 * Format summary (see the littlefs SPEC.md):
 *  - A directory is a linked list of metadata pairs. Each pair is two blocks;
 *    the one with the newer revision count that still holds a valid commit is
 *    the live one.
 *  - A metadata block is: revision (LE32), then commits. A commit is a run of
 *    tags, each stored big-endian and XORed with the previous tag, ending in
 *    a CRC tag whose 32-bit CRC covers everything since the previous commit.
 *  - A tag is `valid:1 | type:11 | id:10 | size:10`.
 *  - File data is either inline in the metadata or a CTZ skip-list of blocks.
 */

const BLOCK_NULL = 0xffffffff;

const TYPE_REG = 0x001;
const TYPE_DIR = 0x002;
const TYPE_SUPERBLOCK = 0x0ff;
const TYPE_NAME = 0x000;
const TYPE_STRUCT = 0x200;
const TYPE_DIRSTRUCT = 0x200;
const TYPE_INLINESTRUCT = 0x201;
const TYPE_CTZSTRUCT = 0x202;
const TYPE_USERATTR = 0x300;
const TYPE_SPLICE = 0x400;
const TYPE_CREATE = 0x401;
const TYPE_CCRC = 0x500;
const TYPE_TAIL = 0x600;
const TYPE_MOVESTATE = 0x7ff;

/** Block sizes tried in order; 4096 is what every ESP32 port uses. */
const BLOCK_SIZES = [4096, 512, 1024, 2048, 8192, 16384, 32768, 65536, 256, 128];

const MAX_DEPTH = 32;
const MAX_ENTRIES = 65536;

/** User attribute written by esp_littlefs and mklittlefs: modification time, LE32 seconds. */
const ATTR_MTIME = 0x74;

const utf8 = new TextDecoder('utf-8');

const mktag = (type, id, size) => ((type << 20) | (id << 10) | size) >>> 0;
const tagType1 = (tag) => (tag >>> 20) & 0x700;
const tagType3 = (tag) => (tag >>> 20) & 0x7ff;
const tagChunk = (tag) => (tag >>> 20) & 0xff;
const tagSplice = (tag) => (tagChunk(tag) << 24) >> 24;
const tagId = (tag) => (tag >>> 10) & 0x3ff;
const tagIsDelete = (tag) => (tag & 0x3ff) === 0x3ff;
const tagSize = (tag) => (tagIsDelete(tag) ? 0 : tag & 0x3ff);

const le32 = (buf, off) =>
  (buf[off] | (buf[off + 1] << 8) | (buf[off + 2] << 16) | (buf[off + 3] << 24)) >>> 0;
const be32 = (buf, off) =>
  ((buf[off] << 24) | (buf[off + 1] << 16) | (buf[off + 2] << 8) | buf[off + 3]) >>> 0;

/** Sequence comparison of two revision counts (lfs_scmp). */
const seqCompare = (a, b) => (a - b) | 0;

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** lfs_crc: reflected CRC-32 (poly 0x04c11db7), no final XOR. */
function lfsCrc(crc, buf, start, end) {
  for (let i = start; i < end; i++) crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  return crc >>> 0;
}

const popcount = (x) => {
  let n = 0;
  for (; x; x &= x - 1) n++;
  return n;
};
const ctz = (x) => 31 - Math.clz32(x & -x);

/**
 * Index of the CTZ block that holds byte `pos`, and the offset of that byte
 * inside the block, pointers included (lfs_ctz_index).
 */
function ctzIndex(blockSize, pos) {
  const b = blockSize - 8;
  let i = Math.floor(pos / b);
  if (i === 0) return { index: 0, off: pos };
  i = Math.floor((pos - 4 * (popcount(i - 1) + 2)) / b);
  return { index: i, off: pos - b * i - 4 * popcount(i) };
}

class LittleFsReader {
  constructor(image, blockSize) {
    this.image = image;
    this.blockSize = blockSize;
    this.blockCount = Math.floor(image.length / blockSize);
    this.warnings = [];
    this.move = null;
    this.entries = [];
    this.refs = new Map();
    this.metadataBlocks = new Set();
    this.dataBlocks = 0;
  }

  block(index) {
    if (index >= this.blockCount) {
      throw new Error(`block ${index} is outside the image (${this.blockCount} blocks)`);
    }
    return this.image.subarray(index * this.blockSize, (index + 1) * this.blockSize);
  }

  /**
   * Parse one metadata block, keeping only the tags of commits whose CRC is
   * valid. Returns null when the block has no valid commit.
   */
  parseMetadataBlock(index) {
    const buf = this.block(index);
    const size = this.blockSize;
    const committed = { tags: [], count: 0, tail: [BLOCK_NULL, BLOCK_NULL], split: false };
    let haveCommit = false;
    const pending = [];
    let count = 0;
    let tail = committed.tail;
    let split = false;
    let crc = lfsCrc(0xffffffff, buf, 0, 4);
    let ptag = 0xffffffff;
    let off = 4;

    while (off + 4 <= size) {
      const tag = (be32(buf, off) ^ ptag) >>> 0;
      if (tag & 0x80000000) break;
      const dsize = 4 + tagSize(tag);
      if (off + dsize > size) break;
      crc = lfsCrc(crc, buf, off, off + 4);
      ptag = tag;

      // 0x500..0x57f is the commit CRC; 0x5ff (FCRC, format 2.1) is ordinary data here
      if (((tag >>> 20) & 0x780) === TYPE_CCRC) {
        if (off + 8 > size || crc !== le32(buf, off + 4)) break;
        ptag = (ptag ^ ((tagChunk(tag) & 1) << 31)) >>> 0;
        for (const t of pending) committed.tags.push(t);
        pending.length = 0;
        committed.count = count;
        committed.tail = tail;
        committed.split = split;
        haveCommit = true;
        crc = 0xffffffff;
        off += dsize;
        continue;
      }

      crc = lfsCrc(crc, buf, off + 4, off + dsize);
      const type1 = tagType1(tag);
      if (type1 === TYPE_NAME) {
        if (tagId(tag) >= count) count = tagId(tag) + 1;
      } else if (type1 === TYPE_SPLICE) {
        count += tagSplice(tag);
      } else if (type1 === TYPE_TAIL && tagSize(tag) >= 8) {
        split = (tagChunk(tag) & 1) === 1;
        tail = [le32(buf, off + 4), le32(buf, off + 8)];
      }
      pending.push({ tag, off: off + 4 });
      off += dsize;
    }

    if (!haveCommit) return null;
    return { block: index, buf, rev: le32(buf, 0), ...committed };
  }

  /** Fetch a metadata pair: the newer block with a valid commit wins (lfs_dir_fetch). */
  fetch(pair) {
    const candidates = [];
    for (const index of pair) {
      if (index < this.blockCount) candidates.push({ index, rev: le32(this.block(index), 0) });
    }
    if (candidates.length === 2 && seqCompare(candidates[1].rev, candidates[0].rev) > 0) {
      candidates.reverse();
    }
    for (const { index } of candidates) {
      const dir = this.parseMetadataBlock(index);
      if (dir) {
        dir.pair = pair;
        this.metadataBlocks.add(pair[0]).add(pair[1]);
        return dir;
      }
    }
    throw new Error(`corrupted metadata pair {${pair[0]}, ${pair[1]}}`);
  }

  /**
   * Find the newest tag matching `gtag` under `gmask`, walking the block
   * backwards and shifting the wanted id across create/delete splices, exactly
   * like lfs_dir_getslice. Returns `{ tag, off, size }` or null.
   */
  get(dir, gmask, gtag) {
    let idDiff = 0;
    const wantsId = tagId(gmask) !== 0;
    const move = this.move;
    if (move && wantsId && pairsEqual(move.pair, dir.pair) && move.id <= tagId(gtag)) {
      idDiff -= 1; // an unfinished move still owes this directory one delete
    }

    for (let i = dir.tags.length - 1; i >= 0; i--) {
      const { tag, off } = dir.tags[i];
      let want = (gtag - idDiff * 1024) >>> 0;
      if (wantsId && tagType1(tag) === TYPE_SPLICE && tagId(tag) <= tagId(want)) {
        if (tag === mktag(TYPE_CREATE, tagId(want), 0)) return null; // reached our creation
        idDiff += tagSplice(tag);
        want = (gtag - idDiff * 1024) >>> 0;
      }
      if (((gmask & tag) >>> 0) === ((gmask & want) >>> 0)) {
        if (tagIsDelete(tag)) return null;
        return { tag: (tag + idDiff * 1024) >>> 0, off, size: tagSize(tag) };
      }
    }
    return null;
  }

  /** Read and validate the superblock entry of the root pair. */
  readSuperblock() {
    const root = this.fetch([0, 1]);
    const name = this.get(root, mktag(0x7ff, 0x3ff, 0), mktag(TYPE_SUPERBLOCK, 0, 8));
    if (!name || name.size !== 8 || utf8.decode(root.buf.subarray(name.off, name.off + 8)) !== 'littlefs') {
      throw new Error('no "littlefs" superblock entry');
    }
    const sb = this.get(root, mktag(0x7ff, 0x3ff, 0), mktag(TYPE_INLINESTRUCT, 0, 24));
    if (!sb || sb.size < 24) throw new Error('superblock structure missing');
    const b = root.buf;
    return {
      version: le32(b, sb.off),
      blockSize: le32(b, sb.off + 4),
      blockCount: le32(b, sb.off + 8),
      nameMax: le32(b, sb.off + 12),
      fileMax: le32(b, sb.off + 16),
      attrMax: le32(b, sb.off + 20),
      revision: root.rev,
    };
  }

  /**
   * XOR the global-state deltas of every metadata pair to learn whether a
   * move was interrupted, in which case the source entry must be hidden.
   */
  loadGlobalState() {
    const gstate = [0, 0, 0];
    const seen = new Set();
    let pair = [0, 1];
    try {
      while (pair[0] !== BLOCK_NULL || pair[1] !== BLOCK_NULL) {
        if (seen.has(pair[0]) || seen.size > this.blockCount) {
          this.warnings.push('Metadata chain loops; global state may be incomplete');
          break;
        }
        seen.add(pair[0]);
        const dir = this.fetch(pair);
        const delta = this.get(dir, mktag(0x7ff, 0, 0), mktag(TYPE_MOVESTATE, 0, 12));
        if (delta && delta.size >= 12) {
          for (let i = 0; i < 3; i++) gstate[i] = (gstate[i] ^ le32(dir.buf, delta.off + 4 * i)) >>> 0;
        }
        pair = dir.tail;
      }
    } catch (err) {
      this.warnings.push(`Could not walk every metadata pair (${err.message}); pending moves are ignored`);
      return;
    }
    if (tagType1(gstate[0]) !== 0) {
      this.move = { id: tagId(gstate[0]), pair: [gstate[1], gstate[2]] };
      this.warnings.push(
        `An interrupted move was pending in metadata pair {${gstate[1]}, ${gstate[2]}}; its source entry is hidden`,
      );
    }
  }

  /** Recursively list the directory that starts at `pair`. */
  listDirectory(pair, prefix, depth, visited) {
    if (depth > MAX_DEPTH) {
      this.warnings.push(`Directory nesting deeper than ${MAX_DEPTH} at ${prefix || '/'}; not descending`);
      return;
    }
    while (pair[0] !== BLOCK_NULL || pair[1] !== BLOCK_NULL) {
      if (visited.has(pair[0]) || visited.has(pair[1])) {
        this.warnings.push(`Directory ${prefix || '/'} links back to an already visited metadata pair`);
        return;
      }
      visited.add(pair[0]).add(pair[1]);
      let dir;
      try {
        dir = this.fetch(pair);
      } catch (err) {
        this.warnings.push(`Directory ${prefix || '/'}: ${err.message}`);
        return;
      }
      for (let id = 0; id < dir.count && this.entries.length < MAX_ENTRIES; id++) {
        try {
          this.readEntry(dir, id, prefix, depth, visited);
        } catch (err) {
          this.warnings.push(`Entry ${id} in ${prefix || '/'}: ${err.message}`);
        }
      }
      if (!dir.split) return;
      pair = dir.tail;
    }
  }

  readEntry(dir, id, prefix, depth, visited) {
    const nameTag = this.get(dir, mktag(0x780, 0x3ff, 0), mktag(TYPE_NAME, id, 0));
    if (!nameTag) return;
    const type = tagType3(nameTag.tag);
    if (type === TYPE_SUPERBLOCK) return;
    const name = utf8.decode(dir.buf.subarray(nameTag.off, nameTag.off + nameTag.size));
    const path = `${prefix}/${name}`;
    const struct = this.get(dir, mktag(0x700, 0x3ff, 0), mktag(TYPE_STRUCT, id, 0));
    if (!struct) throw new Error(`"${name}" has no structure tag`);
    const structType = tagType3(struct.tag);
    const entry = { path, name, isDir: type === TYPE_DIR, size: 0 };

    const mtime = this.get(dir, mktag(0x7ff, 0x3ff, 0), mktag(TYPE_USERATTR + ATTR_MTIME, id, 0));
    if (mtime && mtime.size === 4) entry.mtime = le32(dir.buf, mtime.off);

    if (type === TYPE_DIR) {
      if (structType !== TYPE_DIRSTRUCT || struct.size < 8) throw new Error(`"${name}" has a bad directory structure`);
      this.entries.push(entry);
      this.listDirectory([le32(dir.buf, struct.off), le32(dir.buf, struct.off + 4)], path, depth + 1, visited);
    } else if (type === TYPE_REG) {
      if (structType === TYPE_INLINESTRUCT) {
        entry.size = struct.size;
        this.refs.set(path, { data: dir.buf.subarray(struct.off, struct.off + struct.size) });
      } else if (structType === TYPE_CTZSTRUCT && struct.size >= 8) {
        entry.size = le32(dir.buf, struct.off + 4);
        this.refs.set(path, { head: le32(dir.buf, struct.off), size: entry.size });
        if (entry.size > 0) this.dataBlocks += ctzIndex(this.blockSize, entry.size - 1).index + 1;
      } else {
        throw new Error(`"${name}" has an unknown structure type 0x${structType.toString(16)}`);
      }
      this.entries.push(entry);
    } else {
      throw new Error(`"${name}" has an unknown file type 0x${type.toString(16)}`);
    }
  }

  /**
   * Read a CTZ skip-list file. Block n starts with ctz(n)+1 pointers, the
   * first of which points at block n-1, so the list is walked from the head
   * (last block) back to block 0.
   */
  readCtz(head, size) {
    if (size > this.blockCount * this.blockSize) throw new Error('file size exceeds the filesystem size');
    const out = new Uint8Array(size);
    if (size === 0) return out;
    const last = ctzIndex(this.blockSize, size - 1);
    let block = head;
    let end = size;
    for (let index = last.index; index >= 0; index--) {
      const buf = this.block(block);
      const dataStart = index === 0 ? 0 : 4 * (ctz(index) + 1);
      // ctzIndex offsets are raw block offsets, i.e. they include the pointer area
      const dataEnd = index === last.index ? last.off + 1 : this.blockSize;
      const length = dataEnd - dataStart;
      end -= length;
      if (length < 0 || end < 0) throw new Error('CTZ list is inconsistent with the file size');
      out.set(buf.subarray(dataStart, dataStart + length), end);
      if (index > 0) block = le32(buf, 0);
    }
    return out;
  }
}

const pairsEqual = (a, b) => a[0] === b[0] || a[1] === b[1] || a[0] === b[1] || a[1] === b[0];

/**
 * Open a LittleFS v2 image.
 *
 * @param {Uint8Array} image Whole partition contents.
 * @returns {{
 *   type: 'littlefs',
 *   info: { blockSize: number, blockCount: number, usedBytes: number, version: string,
 *           nameMax: number, fileMax: number, attrMax: number },
 *   warnings: string[],
 *   list: () => Array<{ path: string, name: string, isDir: boolean, size: number, mtime?: number }>,
 *   read: (path: string) => Uint8Array,
 * }} Handle; `mtime` is Unix seconds from the `t` user attribute when present.
 * @throws {Error} When no valid LittleFS v2 superblock is found.
 */
export function openLittleFs(image) {
  if (!(image instanceof Uint8Array)) throw new Error('LittleFS: image must be a Uint8Array');
  let fs = null;
  let superblock = null;
  for (const blockSize of BLOCK_SIZES) {
    if (image.length < 2 * blockSize) continue;
    const candidate = new LittleFsReader(image, blockSize);
    try {
      const sb = candidate.readSuperblock();
      if (sb.blockSize === blockSize) {
        fs = candidate;
        superblock = sb;
        break;
      }
    } catch {
      // not this block size
    }
  }
  if (!fs) throw new Error('Not a LittleFS image: no valid "littlefs" superblock in blocks 0/1');

  const major = superblock.version >>> 16;
  const minor = superblock.version & 0xffff;
  if (major !== 2) throw new Error(`Unsupported LittleFS on-disk version ${major}.${minor} (only v2 is supported)`);
  if (minor > 1) fs.warnings.push(`On-disk version 2.${minor} is newer than the 2.1 this reader knows`);
  if (superblock.blockCount > fs.blockCount) {
    fs.warnings.push(
      `Superblock declares ${superblock.blockCount} blocks but the image holds only ${fs.blockCount}; ` +
        'files stored past the end of the image cannot be read',
    );
  } else {
    fs.blockCount = superblock.blockCount;
  }

  fs.metadataBlocks.clear();
  fs.loadGlobalState();
  fs.listDirectory([0, 1], '', 0, new Set());
  if (fs.entries.length >= MAX_ENTRIES) fs.warnings.push(`Listing stopped after ${MAX_ENTRIES} entries`);
  fs.entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  return {
    type: 'littlefs',
    info: {
      blockSize: fs.blockSize,
      blockCount: superblock.blockCount,
      usedBytes: (fs.metadataBlocks.size + fs.dataBlocks) * fs.blockSize,
      version: `${major}.${minor}`,
      nameMax: superblock.nameMax,
      fileMax: superblock.fileMax,
      attrMax: superblock.attrMax,
    },
    warnings: fs.warnings,
    list: () => fs.entries.map((e) => ({ ...e })),
    read(path) {
      const ref = fs.refs.get(path);
      if (!ref) throw new Error(`LittleFS: no such file: ${path}`);
      if (ref.data) return ref.data.slice();
      try {
        return fs.readCtz(ref.head, ref.size);
      } catch (err) {
        throw new Error(`LittleFS: cannot read ${path}: ${err.message}`);
      }
    },
  };
}
