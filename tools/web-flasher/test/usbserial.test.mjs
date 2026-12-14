// WebUSB serial drivers against a fake USBDevice: what is sent to the device on open, on a
// signal change and on a write, and how reads end.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { usbSerialFor } from '../src/usbserial.js';

const ep = (direction, n) => ({ type: 'bulk', direction, endpointNumber: n, packetSize: 64 });

function fakeDevice(vendorId, dataClass, { controlStatus = 'ok' } = {}) {
  const dev = {
    vendorId, productId: 0x1001, deviceVersionMajor: 6, deviceVersionMinor: 0, deviceVersionSubminor: 0,
    configuration: { interfaces: [
      { interfaceNumber: 0, alternate: { interfaceClass: 0x02, endpoints: [] } },
      { interfaceNumber: 1, alternate: { interfaceClass: dataClass, endpoints: [ep('in', 1), ep('out', 2)] } }] },
    control: [], sent: [], inbox: [], claimed: [], released: [], opened: 0, closed: 0, pendingIn: null,
    async open() { dev.opened++; },
    async close() { dev.closed++; dev.pendingIn?.reject(new Error('device closed')); },
    async selectConfiguration() {},
    async claimInterface(n) { dev.claimed.push(n); },
    async releaseInterface(n) { dev.released.push(n); },
    async controlTransferOut(setup, data) {
      dev.control.push({ ...setup, data: data ? [...new Uint8Array(data)] : null });
      return { status: controlStatus };
    },
    async transferOut(endpoint, chunk) { dev.sent.push({ endpoint, bytes: [...chunk] }); return { status: 'ok' }; },
    transferIn(endpoint) {
      assert.equal(endpoint, 1);
      if (dev.inbox.length) return Promise.resolve({ status: 'ok', data: new DataView(Uint8Array.from(dev.inbox.shift()).buffer) });
      return new Promise((resolve, reject) => { dev.pendingIn = { resolve, reject }; });
    },
  };
  return dev;
}

const KINDS = [['CDC-ACM', 0x303a, 0x0a], ['CP210x', 0x10c4, 0xff], ['FTDI', 0x0403, 0xff]];

for (const [name, vid, cls] of KINDS) {
  test(`${name}: opens, configures the line, writes to the OUT endpoint and reads from IN`, async () => {
    const dev = fakeDevice(vid, cls);
    const port = usbSerialFor(dev);
    await port.open({ baudRate: 115200 }); // used to throw "this._out is not a function"
    assert.ok(dev.control.length >= 2, 'line settings and signals were sent');
    assert.deepEqual(port.getInfo(), { usbVendorId: vid, usbProductId: 0x1001 });

    const w = port.writable.getWriter();
    await w.write(Uint8Array.of(0xc0, 1, 2, 0xc0));
    w.releaseLock();
    assert.deepEqual(dev.sent, [{ endpoint: 2, bytes: [0xc0, 1, 2, 0xc0] }]);

    // FTDI prefixes every IN packet with two status bytes
    dev.inbox.push(name === 'FTDI' ? [0x01, 0x60, 0x41, 0x42] : [0x41, 0x42]);
    const r = port.readable.getReader();
    assert.deepEqual([...(await r.read()).value], [0x41, 0x42]);

    // cancel with a transfer outstanding, as the console does before closing the port
    const pending = r.read();
    await new Promise((res) => setTimeout(res, 5));
    assert.ok(dev.pendingIn, 'a transfer is waiting on the device');
    await r.cancel();
    assert.equal((await pending).done, true);
    r.releaseLock();
    await port.close();
    assert.equal(dev.closed, 1);
    assert.ok(dev.released.includes(1));
  });
}

test('control requests carry the right line settings and signal states', async () => {
  const cdc = fakeDevice(0x303a, 0x0a);
  const p = usbSerialFor(cdc);
  await p.open({ baudRate: 460800 });
  const coding = cdc.control.find((c) => c.request === 0x20);
  assert.deepEqual(coding.data, [0x00, 0x08, 0x07, 0x00, 0, 0, 8], '460800 baud, 1 stop bit, no parity, 8 data bits');
  assert.equal(coding.index, 0, 'sent to the CDC control interface');
  assert.deepEqual(cdc.claimed.sort(), [0, 1]);
  cdc.control.length = 0;
  await p.setSignals({ dataTerminalReady: true, requestToSend: false });
  await p.setSignals({ requestToSend: true });
  assert.deepEqual(cdc.control.map((c) => [c.request, c.value]), [[0x22, 1], [0x22, 3]]);

  const cp = fakeDevice(0x10c4, 0xff);
  const q = usbSerialFor(cp);
  await q.open({ baudRate: 115200 });
  assert.deepEqual(cp.control.map((c) => c.request), [0x00, 0x1e, 0x03, 0x07]);
  assert.deepEqual(cp.control[1].data, [0x00, 0xc2, 0x01, 0x00]);
  cp.control.length = 0;
  await q.setSignals({ dataTerminalReady: false, requestToSend: true });
  assert.deepEqual(cp.control.map((c) => [c.request, c.value]), [[0x07, 0x0302]]);

  const ft = fakeDevice(0x0403, 0xff);
  const f = usbSerialFor(ft);
  await f.open({ baudRate: 115200 });
  const baud = ft.control.find((c) => c.request === 0x03);
  assert.equal(baud.value, 0x001a, '3 MHz / 115200 = 26');
  ft.control.length = 0;
  await f.setSignals({ dataTerminalReady: true, requestToSend: true });
  assert.deepEqual(ft.control.map((c) => [c.request, c.value]), [[0x01, 0x0303]]);
});

test('a stalled control request fails the open instead of passing silently', async () => {
  for (const [name, vid, cls] of KINDS) {
    const port = usbSerialFor(fakeDevice(vid, cls, { controlStatus: 'stall' }));
    await assert.rejects(port.open({ baudRate: 115200 }), /USB control request 0x[0-9a-f]+ failed: stall/, name);
  }
});

test('a device that goes away ends the read with an error, so the console sees the loss', async () => {
  const dev = fakeDevice(0x303a, 0x0a);
  const port = usbSerialFor(dev);
  await port.open({ baudRate: 115200 });
  const r = port.readable.getReader();
  const pending = r.read();
  await new Promise((res) => setTimeout(res, 5));
  dev.pendingIn.reject(new Error('The device was disconnected.'));
  await assert.rejects(pending, /disconnected/);
});
