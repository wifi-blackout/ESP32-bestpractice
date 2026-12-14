#!/bin/sh
# Rebuilds the source tree and the filesystem images used by test/fs.test.mjs.
#
# Every image is produced by the real PlatformIO / ESP-IDF tooling so that the
# JavaScript readers are checked against independent implementations.
# Requires: PlatformIO with the espressif32 platform (Arduino and ESP-IDF
# frameworks) installed, and node on PATH. The LittleFS 2.1 image additionally
# needs the mklittlefs 4.x that the Arduino IDE installs with the esp32 core
# (macOS path below); it is skipped with a note when that tool is absent.
#
# The images embed file timestamps, so the tree is given a fixed one.
#
# Usage: sh test/fixtures/fs/regenerate.sh      (from any directory)
set -eu

HERE=$(cd "$(dirname "$0")" && pwd)
PIO="$HOME/.platformio"
PKG="$PIO/packages"
PY="$PIO/penv/bin/python"          # has the 'construct' module fatfsgen needs
IDF="$PKG/framework-espidf/components"
TREE="$HERE/tree"
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT

# ---------------------------------------------------------------- source tree
rm -rf "$TREE"
mkdir -p "$TREE/d1/d 2/d3" "$TREE/many" "$TREE/uni"
: > "$TREE/empty.txt"
printf 'Hello from the fixture tree.\n' > "$TREE/hello.txt"
printf 'three levels down\n' > "$TREE/d1/d 2/d3/deep file.txt"
printf 'one level down\n' > "$TREE/d1/level1.txt"
UNI_NAME=$(printf 'gr\303\274\303\237e \342\230\203.txt')   # "grüße ☃.txt" in UTF-8
printf 'Gr\303\274\303\237e, \346\227\245\346\234\254\n' > "$TREE/uni/$UNI_NAME"
i=0
while [ "$i" -lt 64 ]; do
  n=$(printf '%02d' "$i")
  printf 'file number %s\n' "$n" > "$TREE/many/f$n.txt"
  i=$((i + 1))
done
# 70001 bytes from a fixed linear congruential generator: reproducible, and
# long enough for an 18-block LittleFS CTZ skip list and SPIFFS extra index pages.
node -e '
  const out = new Uint8Array(70001);
  let x = 0x1234abcd;
  for (let i = 0; i < out.length; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out[i] = x >>> 24;
  }
  require("fs").writeFileSync(process.argv[1], out);
' "$TREE/big.bin"

# Fixed timestamps keep the images reproducible.
find "$TREE" -exec touch -t 202601020304.06 {} +

# The IDF generators mishandle non-ASCII names (fatfsgen.py refuses them,
# spiffsgen.py pads the name field by characters instead of bytes and so
# writes a misplaced index table), so they get the tree without uni/. The
# test applies the same exclusion.
ASCII="$WORK/tree-ascii"
cp -Rp "$TREE" "$ASCII"
rm -rf "$ASCII/uni"

# Images whose tool is optional are kept when that tool is missing.
KEEP="$WORK/keep"
mkdir "$KEEP"
for f in littlefs-2.1.bin littlefs-churned.bin; do
  [ -f "$HERE/$f" ] && mv "$HERE/$f" "$KEEP/$f"
done
rm -f "$HERE"/*.bin "$HERE"/*.bin.gz
restore_kept() { [ -f "$KEEP/$1" ] && mv "$KEEP/$1" "$HERE/$1"; echo "note: $2, $1 not rebuilt" >&2; }

# ------------------------------------------------------------------- LittleFS
# PlatformIO's mklittlefs writes on-disk format 2.0.
"$PKG/tool-mklittlefs/mklittlefs" -c "$TREE" -b 4096 -p 256 -s 196608 "$HERE/littlefs-2.0.bin" > /dev/null
# mklittlefs 4.x writes on-disk format 2.1 (FCRC tags).
MKLFS4=$(ls -d "$HOME"/Library/Arduino15/internal/esp32_mklittlefs_4*/mklittlefs 2> /dev/null | head -n 1 || true)
if [ -n "$MKLFS4" ]; then
  "$MKLFS4" -c "$TREE" -b 4096 -p 256 -s 196608 "$HERE/littlefs-2.1.bin" > /dev/null
else
  restore_kept littlefs-2.1.bin "mklittlefs 4.x not found"
fi

# A filesystem with history, written by the reference C implementation through
# littlefs-python (installed into a throwaway venv; skipped when pip cannot
# fetch it). Files are created under other names, rewritten, renamed across
# directories and deleted, and the end state is exactly the source tree. This
# leaves stale commits, create/delete splices, compacted and relocated
# metadata pairs and move records behind.
if python3 -m venv "$WORK/venv" > /dev/null 2>&1 &&
  "$WORK/venv/bin/pip" install --quiet --disable-pip-version-check littlefs-python==0.19.1 > /dev/null 2>&1; then
  "$WORK/venv/bin/python" - "$TREE" "$HERE/littlefs-churned.bin" << 'PYEOF'
import os
import sys
from littlefs import LittleFS

tree, out = sys.argv[1], sys.argv[2]
# Geometry of esp_littlefs (Arduino-ESP32 and ESP-IDF) with its default Kconfig values.
fs = LittleFS(block_size=4096, block_count=64, read_size=128, prog_size=128,
              cache_size=512, lookahead_size=128, block_cycles=512)

def write(path, data):
    with fs.open(path, 'wb') as f:
        f.write(data)

source = {}
for root, _dirs, names in os.walk(tree):
    for name in names:
        full = os.path.join(root, name)
        with open(full, 'rb') as f:
            source['/' + os.path.relpath(full, tree).replace(os.sep, '/')] = f.read()

# Directories and files that will not survive.
for d in ('/scratch', '/scratch/inner', '/d1', '/d1/d 2', '/d1/d 2/d3', '/many', '/uni', '/incoming'):
    fs.mkdir(d)
for i in range(40):
    write('/scratch/junk%02d.bin' % i, bytes([i]) * (i * 11))
write('/scratch/inner/large.bin', b'\xa5' * 12000)

# The big file is written wrongly under a temporary name, then again in synced pieces.
big = source['/big.bin']
write('/incoming/big.part', big[::-1][:30000])
with fs.open('/incoming/big.part', 'wb') as f:
    for start in range(0, len(big), 7000):
        f.write(big[start:start + 7000])
        f.flush()

# many/: created out of order with temporary neighbours, then renamed and pruned.
order = sorted((p for p in source if p.startswith('/many/')), key=lambda p: (int(p[7:9]) * 37) % 64)
for n, path in enumerate(order):
    write(path + '.tmp', b'draft ' + source[path])
    write('/many/zz%02d' % n, b'x' * n)
for n, path in enumerate(order):
    write(path + '.tmp', source[path])
    fs.rename(path + '.tmp', path)
    if n % 2 == 0:
        fs.remove('/many/zz%02d' % n)
for n in range(1, len(order), 2):
    fs.remove('/many/zz%02d' % n)

# Small files: rewritten many times (forces compaction), then moved into place.
for i in range(150):
    write('/hello.txt', b'revision %d\n' % i)
    write('/scratch/level1.txt', b'r%d' % i * (i % 40))
write('/hello.txt', source['/hello.txt'])
write('/scratch/level1.txt', source['/d1/level1.txt'])
fs.rename('/scratch/level1.txt', '/d1/level1.txt')
write('/incoming/deep', source['/d1/d 2/d3/deep file.txt'])
fs.rename('/incoming/deep', '/d1/d 2/d3/deep file.txt')
fs.rename('/incoming/big.part', '/big.bin')
write('/empty.txt', b'not empty yet')
with fs.open('/empty.txt', 'wb'):
    pass
uni = next(p for p in source if p.startswith('/uni/'))
write('/uni/old name.txt', source[uni])
fs.rename('/uni/old name.txt', uni)

# Remove everything temporary.
for i in range(40):
    fs.remove('/scratch/junk%02d.bin' % i)
fs.remove('/scratch/inner/large.bin')
fs.rmdir('/scratch/inner')
fs.rmdir('/scratch')
fs.rmdir('/incoming')

# The end state must be exactly the source tree.
found = {}
for root, _dirs, names in fs.walk('/'):
    for name in names:
        path = root.rstrip('/') + '/' + name
        with fs.open(path, 'rb') as f:
            found[path] = f.read()
assert found == source, sorted(set(found) ^ set(source))

fs.unmount()
with open(out, 'wb') as f:
    f.write(fs.context.buffer)
PYEOF
else
  restore_kept littlefs-churned.bin "littlefs-python unavailable"
fi

# --------------------------------------------------------------------- SPIFFS
SPIFFS_SIZE=147456
# mkspiffs, ESP32 builds: meta length 4, magic with length. The Arduino and
# ESP-IDF builds must agree byte for byte, so only one image is kept.
"$PKG/tool-mkspiffs/mkspiffs_espressif32_arduino" -c "$TREE" -b 4096 -p 256 -s $SPIFFS_SIZE "$HERE/spiffs-mkspiffs-esp32.bin" > /dev/null
"$PKG/tool-mkspiffs/mkspiffs_espressif32_espidf" -c "$TREE" -b 4096 -p 256 -s $SPIFFS_SIZE "$WORK/spiffs-espidf.bin" > /dev/null
cmp "$HERE/spiffs-mkspiffs-esp32.bin" "$WORK/spiffs-espidf.bin"
# mkspiffs, ESP8266 build: no metadata, magic without length, aligned index tables.
"$PKG/tool-mkspiffs/mkspiffs_espressif8266_arduino" -c "$TREE" -b 4096 -p 256 -s $SPIFFS_SIZE "$HERE/spiffs-mkspiffs-esp8266.bin" > /dev/null
# spiffsgen.py: IDF defaults, the legacy layout (no metadata, no magic), and magic without length.
"$PY" "$IDF/spiffs/spiffsgen.py" $SPIFFS_SIZE "$ASCII" "$HERE/spiffs-gen-meta4-magic.bin"
"$PY" "$IDF/spiffs/spiffsgen.py" --meta-len 0 --no-magic $SPIFFS_SIZE "$ASCII" "$HERE/spiffs-gen-meta0-nomagic.bin"
"$PY" "$IDF/spiffs/spiffsgen.py" --meta-len 4 --no-magic-len $SPIFFS_SIZE "$ASCII" "$HERE/spiffs-gen-meta4-nomagiclen.bin"

# ------------------------------------------------------------------------ FAT
# Wear-levelled FAT12, 4096-byte sectors: what esp_vfs_fat_spiflash_mount_rw_wl expects.
"$PY" "$IDF/fatfs/wl_fatfsgen.py" --long_name_support --partition_size 458752 \
  --output_file "$HERE/fat-wl.bin" "$ASCII"
# Wear-levelled FAT12, 512-byte sectors, "safe" mode (two extra reserved sectors).
"$PY" "$IDF/fatfs/wl_fatfsgen.py" --long_name_support --sector_size 512 --wl_mode safe \
  --partition_size 196608 --output_file "$HERE/fat-wl-512-safe.bin" "$ASCII"
# Raw (read-only mount) FAT12, 512-byte sectors.
"$PY" "$IDF/fatfs/fatfsgen.py" --long_name_support --sector_size 512 --partition_size 180224 \
  --output_file "$HERE/fat-raw-512.bin" "$ASCII"
# Raw FAT16 needs at least 4085 clusters; the 2.5 MB image is mostly empty, so it is stored gzipped.
"$PY" "$IDF/fatfs/fatfsgen.py" --long_name_support --sector_size 512 --partition_size 2621440 \
  --output_file "$WORK/fat16-raw-512.bin" "$ASCII"
gzip -9 -n -c "$WORK/fat16-raw-512.bin" > "$HERE/fat16-raw-512.bin.gz"
# mkfatfs embeds the real FatFs, so it takes the full tree. FatFs is built for
# code page 437 here (as in the ESP-IDF default), so the UTF-8 bytes of a name
# are stored as the CP437 characters with those byte values.
"$PKG/tool-mkfatfs/mkfatfs" -c "$TREE" -s 524288 "$HERE/fat-mkfatfs.bin" > /dev/null 2>&1

ls -l "$HERE"/*.bin "$HERE"/*.bin.gz
