#!/bin/sh
# Rebuilds the binary NVS fixtures in this directory.
#
# Every image here is output of Espressif's nvs_partition_gen.py that ships,
# prebuilt, inside the ESP-IDF source tree (Apache-2.0, synthetic test data).
# They are copied, not regenerated, so the script needs no generator install;
# two of them ship NVS-encrypted with published test keys and are decrypted.
#
#   basic.bin           built by IDF from basic.csv with
#                       `nvs_partition_gen.py generate --version 2 <csv> <bin> 0x6000`
#   two_namespaces.bin  same command, from two_namespaces.csv (shipped encrypted)
#   multipage_blob.bin  older generator, v2 blobs spilling onto a second page
#                       (shipped encrypted, truncated by IDF to two pages)
#   legacy_blob.bin     generator `--version 1`: single-page BLOB (0x41) items
#   encrypted.bin       the still-encrypted form of multipage_blob.bin
#
# basic.csv and two_namespaces.csv are the exact generator inputs. IDF does not
# ship the inputs of the other two; multipage_blob.csv and legacy_blob.csv were
# written by hand from the values IDF's own test asserts for these images
# (components/nvs_flash/test_apps/main/test_nvs.c) and are not touched here.
#
# usage: IDF_PATH=/path/to/esp-idf [PYTHON=python3] ./regenerate.sh
#        (PYTHON needs the `cryptography` package)
set -eu

here=$(cd "$(dirname "$0")" && pwd)
nvs="${IDF_PATH:?set IDF_PATH to an ESP-IDF checkout}/components/nvs_flash"
example="$IDF_PATH/examples/storage/nvs/nvs_bootloader"
python="${PYTHON:-python3}"

# NVS encryption is XTS-AES-256 over each 32-byte entry, tweak = byte offset of
# the entry in the partition. Page header and entry-state bitmap stay plain.
decrypt() {
    "$python" - "$1" "$2" "$3" <<'PY'
import sys
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

encrypted, keys, out = sys.argv[1:4]
data = bytearray(open(encrypted, 'rb').read())
key = open(keys, 'rb').read()[:64]
for page in range(0, len(data), 4096):
    if data[page:page + 4] == b'\xff' * 4:
        continue
    for off in range(page + 64, page + 4096, 32):
        block = bytes(data[off:off + 32])
        if block == b'\xff' * 32:
            continue
        tweak = off.to_bytes(4, 'little') + bytes(12)
        decryptor = Cipher(algorithms.AES(key), modes.XTS(tweak)).decryptor()
        data[off:off + 32] = decryptor.update(block) + decryptor.finalize()
open(out, 'wb').write(data)
PY
}

cp "$nvs/test_apps_bootloader/partition_nvs_data.csv" "$here/basic.csv"
cp "$nvs/test_apps_bootloader/main/nvs_partition.bin" "$here/basic.bin"

cp "$example/nvs_data.csv" "$here/two_namespaces.csv"
decrypt "$example/main/nvs_encrypted.bin" "$example/main/encryption_keys.bin" "$here/two_namespaces.bin"

cp "$nvs/test_apps/main/partition_encrypted.bin" "$here/encrypted.bin"
decrypt "$here/encrypted.bin" "$nvs/test_apps/main/encryption_keys.bin" "$here/multipage_blob.bin"

cp "$nvs/nvs_partition_generator/part_old_blob_format.bin" "$here/legacy_blob.bin"

for f in sample.hex sample.base64 sample.txt sample_multipage_blob.bin; do
    cp "$nvs/nvs_partition_generator/testdata/$f" "$here/files/$f"
done
