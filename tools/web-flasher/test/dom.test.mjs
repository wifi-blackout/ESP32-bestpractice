// The save helpers that decide whether a backup counts as saved.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickSaveFile, saveConfirmed } from '../src/dom.js';

function fakeHandle({ failWrite = false, shortBy = 0 } = {}) {
  const h = {
    name: 'chosen.bin', stored: null, aborted: false,
    async createWritable() {
      let buf = null;
      return {
        async write(data) { if (failWrite) throw new Error('disk full'); buf = data.slice(0, data.length - shortBy); },
        async close() { h.stored = buf; },
        async abort() { h.aborted = true; },
      };
    },
    async getFile() { return { size: h.stored.length }; },
  };
  return h;
}

test('saveConfirmed reports saved only after the file is written, closed and the right size', async () => {
  const data = Uint8Array.from({ length: 1000 }, (_, i) => i & 0xff);
  const ok = fakeHandle();
  assert.deepEqual(await saveConfirmed(ok, 'suggested.bin', data), { saved: true, name: 'chosen.bin' });
  assert.deepEqual(ok.stored, data);

  const full = fakeHandle({ failWrite: true });
  await assert.rejects(saveConfirmed(full, 'x.bin', data), /could not save chosen.bin: disk full/);
  assert.equal(full.aborted, true);
  assert.equal(full.stored, null);

  await assert.rejects(saveConfirmed(fakeHandle({ shortBy: 10 }), 'x.bin', data), /saved with 990 bytes instead of 1000/);
});

test('pickSaveFile: no dialog in this browser gives null, a cancelled dialog throws', async (t) => {
  t.after(() => { delete globalThis.showSaveFilePicker; });
  delete globalThis.showSaveFilePicker;
  assert.equal(await pickSaveFile('a.bin'), null);

  const asked = [];
  globalThis.showSaveFilePicker = async (o) => { asked.push(o); return 'handle'; };
  assert.equal(await pickSaveFile('a.bin'), 'handle');
  assert.deepEqual(asked, [{ suggestedName: 'a.bin' }]);

  globalThis.showSaveFilePicker = async () => { throw new DOMException('The user aborted a request.', 'AbortError'); };
  await assert.rejects(pickSaveFile('a.bin'), { name: 'AbortError' });

  // not allowed in this context (no user gesture, embedded page): fall back to a download
  globalThis.showSaveFilePicker = async () => { throw new DOMException('Must be handling a user gesture.', 'SecurityError'); };
  assert.equal(await pickSaveFile('a.bin'), null);
});
