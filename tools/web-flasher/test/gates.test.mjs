// The decisions taken before a write: backup, confirmation text, changed plan, NVS rewrite.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { backupPlan, backupCurrent, writeConfirmation, planChanged, nvsWriteBlock, nvsTargetProblem, liveSession, backupRecord } from '../src/lib/gates.js';

test('backupPlan: a wanted backup that cannot be made gives a reason, never a silent skip', () => {
  const ok = { wanted: true, alreadyBackedUp: false, canRead: true, flashSizeBytes: 4 << 20 };
  assert.deepEqual(backupPlan(ok), { backup: true, reason: '' });
  assert.deepEqual(backupPlan({ ...ok, wanted: false }), { backup: false, reason: '' });
  assert.deepEqual(backupPlan({ ...ok, alreadyBackedUp: true }), { backup: false, reason: '' });
  const noRead = backupPlan({ ...ok, canRead: false });
  assert.equal(noRead.backup, false);
  assert.match(noRead.reason, /cannot be read back/);
  const noSize = backupPlan({ ...ok, flashSizeBytes: null });
  assert.equal(noSize.backup, false);
  assert.match(noSize.reason, /flash size was not detected/);
});

test('writeConfirmation: no backup is stated and needs a typed word', () => {
  const base = { count: 2, totalText: '1.2 MB', chipName: 'ESP32', eraseFirst: false, blocked: false, noBackupReason: '' };
  assert.deepEqual(writeConfirmation(base), { title: 'Write 2 files to ESP32?', text: '1.2 MB in total.', word: '' });
  const nb = writeConfirmation({ ...base, count: 1, noBackupReason: 'the flash size was not detected' });
  assert.equal(nb.title, 'Write 1 file to ESP32?');
  assert.match(nb.text, /NO BACKUP will be made: the flash size was not detected\./);
  assert.equal(nb.word, 'NO BACKUP');
  // the stronger words win, but the text still says there is no backup
  const all = writeConfirmation({ ...base, eraseFirst: true, blocked: true, noBackupReason: 'x' });
  assert.equal(all.word, 'ERASE');
  assert.match(all.text, /ENTIRE flash/);
  assert.match(all.text, /overriding/);
  assert.match(all.text, /NO BACKUP/);
  assert.equal(writeConfirmation({ ...base, blocked: true }).word, 'OVERRIDE');
});

test('planChanged: any difference from what was confirmed stops the write', () => {
  const rows = [{}, {}];
  const session = {};
  const checked = { rows, addresses: ['0x1000', '0x10000'], session };
  const now = { rows, addresses: ['0x1000', '0x10000'], session, working: false };
  assert.equal(planChanged(checked, now), false);
  assert.equal(planChanged(checked, { ...now, rows: [...rows] }), true, 'list replaced');
  assert.equal(planChanged(checked, { ...now, addresses: ['0x1000', '0x20000'] }), true, 'address edited');
  assert.equal(planChanged(checked, { ...now, addresses: ['0x1000'] }), true, 'row count');
  assert.equal(planChanged(checked, { ...now, session: {} }), true, 'another session');
  assert.equal(planChanged(checked, { ...now, session: null }), true, 'session ended');
  assert.equal(planChanged(checked, { ...now, working: true }), true, 'another operation started');
});

test('nvsWriteBlock: each reason not to offer a rewrite', () => {
  const dev = { flashEncryption: false, tableWarnings: [] };
  const v2 = { warnings: [], pages: [{ state: 'full', version: 0xfe }, { state: 'uninitialized', version: null }] };
  assert.equal(nvsWriteBlock({}, dev, v2), '');
  assert.match(nvsWriteBlock({ readonly: true }, dev, v2), /read-only/);
  assert.match(nvsWriteBlock({ encrypted: true }, dev, v2), /encrypted/);
  assert.match(nvsWriteBlock({}, { ...dev, flashEncryption: true }, v2), /encrypted/);
  assert.match(nvsWriteBlock({}, { ...dev, flashEncryption: null }, v2), /encrypted/, 'unknown state counts as encrypted');
  assert.match(nvsWriteBlock({}, { ...dev, tableWarnings: ['bad md5'] }, v2), /partition table has problems/);
  assert.match(nvsWriteBlock({}, dev, { ...v2, warnings: ['x'] }), /could not be read/);
  assert.match(nvsWriteBlock({}, dev, { warnings: [], pages: [{ state: 'corrupt', version: null }] }), /could not be read/);
  assert.match(nvsWriteBlock({}, dev, { warnings: [], pages: [{ state: 'active', version: 0xff }] }), /version 1/);
  assert.match(nvsWriteBlock({}, dev, { warnings: [], pages: [{ state: 'freeing', version: 0xff }, { state: 'uninitialized', version: null }] }), /version 1/);
});

test('nvsTargetProblem: the entry must still be in the table, aligned, in bounds and of the built size', () => {
  const p = { name: 'nvs', offset: 0x9000, size: 0x5000, type: 1, subtype: 2, flags: 0 };
  const table = [p, { name: 'app0', offset: 0x10000, size: 0x100000 }];
  assert.equal(nvsTargetProblem(p, 0x5000, 4 << 20, table), '');
  assert.equal(nvsTargetProblem(p, 0x5000, null, table), '', 'unknown flash size does not block');
  assert.match(nvsTargetProblem(p, 0x5000, 4 << 20, [{ ...p, offset: 0xa000 }]), /table changed/);
  assert.match(nvsTargetProblem(p, 0x5000, 4 << 20, []), /table changed/);
  // same place, but the table now says read-only, encrypted, or another type
  assert.match(nvsTargetProblem(p, 0x5000, 4 << 20, [{ ...p, flags: 2 }]), /table changed/);
  assert.match(nvsTargetProblem(p, 0x5000, 4 << 20, [{ ...p, flags: 1 }]), /table changed/);
  assert.match(nvsTargetProblem(p, 0x5000, 4 << 20, [{ ...p, subtype: 0x82 }]), /table changed/);
  assert.match(nvsTargetProblem(p, 0x4000, 4 << 20, table), /not usable/);
  const low = { ...p, offset: 0x8000, size: 0x1000 };
  assert.match(nvsTargetProblem(low, 0x1000, 4 << 20, [low]), /not usable/);
  const odd = { ...p, offset: 0x9100 };
  assert.match(nvsTargetProblem(odd, 0x5000, 4 << 20, [odd]), /not usable/);
  const far = { ...p, offset: 0x3ff000, size: 0x2000 };
  assert.match(nvsTargetProblem(far, 0x2000, 4 << 20, [far]), /not usable/);
});

test('backupCurrent: a backup stops counting once flash has been changed', () => {
  assert.equal(backupCurrent({ saved: true, at: 0, changes: 0 }), true);
  assert.equal(backupCurrent({ saved: true, at: 2, changes: 2 }), true);
  assert.equal(backupCurrent({ saved: true, at: 0, changes: 1 }), false, 'a write or erase happened since');
  assert.equal(backupCurrent({ saved: false, at: 0, changes: 0 }), false);
  // and then a ticked box leads to a new backup, not a silent skip
  const stale = backupCurrent({ saved: true, at: 0, changes: 1 });
  assert.deepEqual(backupPlan({ wanted: true, alreadyBackedUp: stale, canRead: true, flashSizeBytes: 4 << 20 }), { backup: true, reason: '' });
});

test('liveSession: a session that ended while a dialog was open is a plain error', () => {
  const s = {};
  assert.equal(liveSession(s), s);
  assert.throws(() => liveSession(null), /session has ended.*nothing was sent/);
});

test('backupRecord: only a saved backup of the current session replaces the record', () => {
  const had = { saved: true, at: 3 };
  assert.deepEqual(backupRecord(had, { saved: false, sameSession: true, changes: 3 }), had, 'unconfirmed repeat keeps the earlier one');
  assert.deepEqual(backupRecord(had, { saved: true, sameSession: false, changes: 0 }), had, 'another session');
  assert.deepEqual(backupRecord({ saved: false, at: -1 }, { saved: true, sameSession: true, changes: 5 }), { saved: true, at: 5 });
  assert.deepEqual(backupRecord({ saved: false, at: -1 }, { saved: false, sameSession: true, changes: 5 }), { saved: false, at: -1 });
});

test('nvsTargetProblem: an entry without type, subtype or flags is refused', () => {
  const bare = { name: 'nvs', offset: 0x9000, size: 0x5000 };
  assert.match(nvsTargetProblem(bare, 0x5000, 4 << 20, [bare]), /incomplete/);
});
