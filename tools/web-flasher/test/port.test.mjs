// PortManager against a fake SerialPort: who holds the port, what a disconnect does in each
// state, and which device a reconnect adopts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PortManager } from '../src/port.js';

function fakePort(vid = 0x1a86, pid = 0x55d3) {
  const p = {
    opens: [], closed: 0, isOpen: false, failOpen: 0, pending: null,
    getInfo: () => ({ usbVendorId: vid, usbProductId: pid }),
    async open(o) {
      if (p.failOpen > 0) { p.failOpen--; throw new Error('not ready'); }
      p.opens.push(o); p.isOpen = true;
      p.readable = { getReader: () => ({
        read: () => new Promise((resolve, reject) => { p.pending = { resolve, reject }; }),
        cancel: async () => { p.pending?.resolve({ done: true }); },
        releaseLock() {},
      }) };
    },
    async close() { p.closed++; p.isOpen = false; p.readable = null; },
    async setSignals() {},
  };
  return p;
}
const states = (m) => { const seen = []; m.addEventListener('state', (e) => seen.push(e.detail)); return seen; };
const notes = (m) => { const seen = []; m.addEventListener('note', (e) => seen.push(e.detail)); return seen; };

test('acquire stops the console and closes the port; release reopens it', async () => {
  const m = new PortManager();
  const p = fakePort();
  await m.use(p);
  await m.openConsole(115200);
  assert.equal(m.state, 'console');
  const seen = states(m);
  assert.equal(await m.acquire(), p);
  assert.equal(m.state, 'busy');
  assert.equal(p.isOpen, false);
  await assert.rejects(m.acquire(), /busy/);
  await assert.rejects(m.exclusive(async () => {}), /busy/);
  await assert.rejects(m.write(new Uint8Array(1)), /not open/);
  await m.release();
  assert.equal(m.state, 'console');
  assert.deepEqual(seen, ['busy', 'closed', 'console']);
  await m.closeConsole();
  assert.equal(m.state, 'closed');
});

test('release does not start a console that was not wanted, and does nothing when not busy', async () => {
  const m = new PortManager();
  const p = fakePort();
  await m.use(p);
  await m.release();
  assert.equal(m.state, 'closed');
  await m.acquire();
  await m.release();
  assert.equal(m.state, 'closed');
  assert.equal(p.opens.length, 0);
});

test('exclusive restores the console after the callback, also when it throws', async () => {
  const m = new PortManager();
  const p = fakePort();
  await m.use(p);
  await m.openConsole();
  await assert.rejects(m.exclusive(async () => { assert.equal(m.state, 'busy'); throw new Error('boom'); }), /boom/);
  assert.equal(m.state, 'console');
  await m.closeConsole();
});

test('a disconnect while busy is reported, not acted on; release({lost}) then waits for the device', async () => {
  const m = new PortManager();
  const p = fakePort();
  await m.use(p);
  await m.acquire();
  let lost = 0;
  m.addEventListener('lost-while-busy', () => lost++);
  m._onDisconnect(fakePort()); // another device: ignored
  assert.equal(lost, 0);
  m._onDisconnect(p);
  assert.equal(lost, 1);
  assert.equal(m.state, 'busy');
  await m.release({ lost: true });
  assert.equal(m.state, 'lost');
});

test('a disconnect of the closed port marks it lost; the same port object coming back is adopted quietly', async () => {
  const m = new PortManager();
  const p = fakePort();
  await m.use(p);
  m._onDisconnect(p);
  assert.equal(m.state, 'lost');
  const said = notes(m);
  await m._onConnect(p);
  assert.equal(m.state, 'closed');
  assert.equal(m.adoptedByIds, false);
  assert.deepEqual(said, []);
});

test('a reconnect matched on USB IDs only is adopted, flagged and announced', async () => {
  const m = new PortManager();
  const a = fakePort();
  await m.use(a);
  m._onDisconnect(a);
  const chosen = m.choice;
  const said = notes(m);
  const b = fakePort(); // same IDs, another object: possibly another board
  await m._onConnect(b);
  assert.equal(m.port, b);
  assert.equal(m.adoptedByIds, true);
  assert.match(said.join('\n'), /same USB IDs/);
  assert.equal(m.choice, chosen, 'a reconnect is not a new choice of port');
  await m.use(fakePort());
  assert.equal(m.adoptedByIds, false, 'choosing a port clears the flag');
  assert.equal(m.choice, chosen + 1, 'and counts as a new choice');
});

test('a device with other USB IDs is not adopted', async () => {
  const m = new PortManager();
  const a = fakePort();
  await m.use(a);
  m._onDisconnect(a);
  const said = notes(m);
  await m._onConnect(fakePort(0x10c4, 0xea60));
  assert.equal(m.port, a);
  assert.equal(m.state, 'lost');
  assert.match(said.join('\n'), /different serial device/);
});

test('a connect event is ignored unless the port is lost, or when auto-reconnect is off', async () => {
  const m = new PortManager();
  const a = fakePort();
  await m.use(a);
  const b = fakePort();
  await m._onConnect(b); // state is closed
  assert.equal(m.port, a);
  m._onDisconnect(a);
  m.autoReconnect = false;
  await m._onConnect(b);
  assert.equal(m.port, a);
  assert.equal(m.state, 'lost');
});

test('after a reconnect the wanted console is reopened, retrying while the device enumerates', async () => {
  const m = new PortManager();
  const a = fakePort();
  await m.use(a);
  await m.openConsole(74880);
  // the device goes away under the read loop
  a.pending.reject(new Error('device lost'));
  await m._loop;
  assert.equal(m.state, 'lost');
  a.failOpen = 2;
  const said = notes(m);
  await m._onConnect(a);
  assert.equal(m.state, 'console');
  assert.equal(a.opens.at(-1).baudRate, 74880);
  assert.match(said.join('\n'), /reconnected/);
  await m.closeConsole();
});
