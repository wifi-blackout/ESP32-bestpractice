import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { md5Hex } from '../src/lib/md5.js';

test('md5: RFC 1321 vectors', () => {
  const enc = (s) => new TextEncoder().encode(s);
  assert.equal(md5Hex(enc('')), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(md5Hex(enc('abc')), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(md5Hex(enc('12345678901234567890123456789012345678901234567890123456789012345678901234567890')), '57edf4a22be3c955ac49da2e2107b67a');
});

test('md5: matches node crypto across block boundaries and for a 4 MB buffer', () => {
  for (const n of [1, 55, 56, 57, 63, 64, 65, 119, 120, 128, 4095, 4096, 65537, 4 * 1048576]) {
    const data = new Uint8Array(randomBytes(n));
    assert.equal(md5Hex(data), createHash('md5').update(data).digest('hex'), `length ${n}`);
  }
});
