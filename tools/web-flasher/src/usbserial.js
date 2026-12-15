// WebUSB serial ports for browsers without Web Serial (Chrome on Android).
// Each class offers the subset of the SerialPort interface the rest of the tool uses:
// open({baudRate}), close(), readable, writable, setSignals(), getInfo().
//
// EXPERIMENTAL: written from the USB class and vendor protocol definitions and not yet run
// against hardware. CH34x is delegated to esptool-js's own adapter.

import { WebUSBSerialPort } from 'esptool-js/bundle.js';

const VID_SILABS = 0x10c4;
const VID_FTDI = 0x0403;
const VID_WCH = 0x1a86;
const VID_ESPRESSIF = 0x303a;

/** Filters for the device chooser: common USB-UART bridges and Espressif native USB. */
export const USB_FILTERS = [
  { vendorId: VID_SILABS }, { vendorId: VID_FTDI }, { vendorId: VID_WCH }, { vendorId: VID_ESPRESSIF },
  { classCode: 0x02 }, // CDC
];

function findBulkEndpoints(alt) {
  const find = (dir) => alt.endpoints.find((e) => e.type === 'bulk' && e.direction === dir);
  return { in: find('in'), out: find('out') };
}

class UsbSerialBase {
  /** A control transfer that fails loudly: WebUSB reports a stall as a status, not an exception. */
  async _control(setup, data) {
    const r = await this.device.controlTransferOut(setup, data);
    if (r.status !== 'ok') throw new Error(`USB control request 0x${setup.request.toString(16)} failed: ${r.status}`);
    return r;
  }

  /** @param {USBDevice} device */
  constructor(device) {
    this.device = device;
    this.readable = null;
    this.writable = null;
    this._iface = null;
    this._in = null;
    this._out = null;
    this._dtr = false;
    this._rts = false;
    this._closing = false;
  }

  getInfo() {
    return { usbVendorId: this.device.vendorId, usbProductId: this.device.productId };
  }

  /** Pick the interface that carries the data endpoints. */
  _selectInterface(matchClass) {
    for (const iface of this.device.configuration.interfaces) {
      const alt = iface.alternate;
      if (matchClass != null && alt.interfaceClass !== matchClass) continue;
      const eps = findBulkEndpoints(alt);
      if (eps.in && eps.out) return { iface, eps };
    }
    return null;
  }

  async _openDevice(matchClass) {
    await this.device.open();
    if (!this.device.configuration) await this.device.selectConfiguration(1);
    const sel = this._selectInterface(matchClass);
    if (!sel) throw new Error('No serial data interface found on this USB device.');
    this._iface = sel.iface.interfaceNumber;
    this._in = sel.eps.in;
    this._out = sel.eps.out;
    await this.device.claimInterface(this._iface);
  }

  /** Bytes to drop at the start of every IN packet (FTDI status bytes). */
  get _inSkip() {
    return 0;
  }

  _createStreams() {
    this._closing = false;
    const dev = this.device;
    const ep = this._in;
    const skip = this._inSkip;
    this.readable = new ReadableStream({
      pull: async (controller) => {
        for (;;) {
          if (this._closing) { controller.close(); return; }
          let r;
          try {
            r = await dev.transferIn(ep.endpointNumber, ep.packetSize * 8);
          } catch (e) {
            if (this._closing) { controller.close(); return; }
            controller.error(e);
            return;
          }
          if (this._closing) { controller.close(); return; }
          if (r.status === 'stall') { await dev.clearHalt('in', ep.endpointNumber); continue; }
          const data = r.data ? new Uint8Array(r.data.buffer, r.data.byteOffset, r.data.byteLength) : null;
          if (!data || data.length <= skip) continue;
          if (!skip) { controller.enqueue(data.slice()); return; }
          // strip the per-packet status bytes
          const parts = [];
          for (let o = 0; o < data.length; o += ep.packetSize) {
            const end = Math.min(o + ep.packetSize, data.length);
            if (end - o > skip) parts.push(data.slice(o + skip, end));
          }
          if (!parts.length) continue;
          const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
          let w = 0;
          for (const p of parts) { out.set(p, w); w += p.length; }
          controller.enqueue(out);
          return;
        }
      },
      // reader.cancel(): stop asking the device for data
      cancel: () => { this._closing = true; },
    }, { highWaterMark: 0 });
    this.writable = new WritableStream({
      write: async (chunk) => {
        const r = await dev.transferOut(this._out.endpointNumber, chunk);
        if (r.status !== 'ok') throw new Error('USB write failed: ' + r.status);
      },
    });
  }

  async close() {
    this._closing = true;
    this.readable = null;
    this.writable = null;
    try { await this.device.releaseInterface(this._iface); } catch (_) { /* already gone */ }
    try { await this.device.close(); } catch (_) { /* already gone */ }
  }

  async setSignals(signals) {
    if (signals.dataTerminalReady !== undefined) this._dtr = signals.dataTerminalReady;
    if (signals.requestToSend !== undefined) this._rts = signals.requestToSend;
    await this._applySignals();
  }
}

/** USB CDC-ACM: Espressif native USB (USB-Serial-JTAG, TinyUSB CDC) and CDC bridges such as CH343. */
class CdcAcmPort extends UsbSerialBase {
  async open({ baudRate }) {
    await this._openDevice(0x0a);
    const ctrl = this.device.configuration.interfaces.find((i) => i.alternate.interfaceClass === 0x02);
    this._ctrl = ctrl ? ctrl.interfaceNumber : this._iface;
    if (ctrl && ctrl.interfaceNumber !== this._iface) await this.device.claimInterface(this._ctrl);
    const coding = new DataView(new ArrayBuffer(7));
    coding.setUint32(0, baudRate, true);
    coding.setUint8(6, 8); // 1 stop bit, no parity, 8 data bits
    await this._control(
      { requestType: 'class', recipient: 'interface', request: 0x20, value: 0, index: this._ctrl }, coding.buffer);
    await this._applySignals();
    this._createStreams();
  }

  async _applySignals() {
    await this._control({
      requestType: 'class', recipient: 'interface', request: 0x22,
      value: (this._dtr ? 1 : 0) | (this._rts ? 2 : 0), index: this._ctrl,
    });
  }

  async close() {
    const ctrl = this._ctrl;
    const own = this._iface;
    if (ctrl !== own) { try { await this.device.releaseInterface(ctrl); } catch (_) { /* closed */ } }
    await super.close();
  }
}

/** Silicon Labs CP210x. */
class Cp210xPort extends UsbSerialBase {
  _vendorOut(request, value, data) {
    return this._control(
      { requestType: 'vendor', recipient: 'interface', request, value, index: this._iface }, data);
  }

  async open({ baudRate }) {
    await this._openDevice(null);
    await this._vendorOut(0x00, 0x0001); // IFC_ENABLE
    const baud = new DataView(new ArrayBuffer(4));
    baud.setUint32(0, baudRate, true);
    await this._vendorOut(0x1e, 0, baud.buffer); // SET_BAUDRATE
    await this._vendorOut(0x03, 0x0800); // SET_LINE_CTL: 8 data bits, no parity, 1 stop
    await this._applySignals();
    this._createStreams();
  }

  _applySignals() {
    // SET_MHS: low byte = line states, high byte = write masks for DTR and RTS
    return this._vendorOut(0x07, 0x0300 | (this._dtr ? 1 : 0) | (this._rts ? 2 : 0));
  }
}

/** FTDI FT232/FT2232 family. */
class FtdiPort extends UsbSerialBase {
  get _inSkip() {
    return 2;
  }

  _vendorOut(request, value, index = this._iface + 1) {
    return this._control({ requestType: 'vendor', recipient: 'device', request, value, index });
  }

  async open({ baudRate }) {
    await this._openDevice(null);
    await this._vendorOut(0x00, 0); // reset
    // divisor in 1/8 steps of the 3 MHz base clock
    const fracCode = [0, 3, 2, 4, 1, 5, 6, 7];
    let div8 = Math.round((3000000 * 8) / baudRate);
    if (div8 < 8) div8 = 8;
    let value = (div8 >> 3) | (fracCode[div8 & 7] << 14);
    if (value === 1) value = 0; // 3 Mbaud
    else if (value === 0x4001) value = 1; // 2 Mbaud
    // wIndex: single-port chips (FT232R 0x0600, FT-X 0x1000, older) take the divisor's high bit
    // alone; multi-port and H-series chips take it in the high byte with the port number below.
    const bcd = (this.device.deviceVersionMajor << 8) | (this.device.deviceVersionMinor << 4) | this.device.deviceVersionSubminor;
    const multi = [0x0500, 0x0700, 0x0800, 0x0900].includes(bcd);
    const high = (value >> 16) & 1;
    const index = multi ? (high << 8) | (this._iface + 1) : high;
    await this._vendorOut(0x03, value & 0xffff, index);
    await this._vendorOut(0x04, 0x0008); // 8N1
    await this._vendorOut(0x02, 0); // no flow control
    await this._applySignals();
    this._createStreams();
  }

  async _applySignals() {
    // one request for both lines, so a reset sequence never passes through an unintended state
    await this._vendorOut(0x01, 0x0300 | (this._dtr ? 1 : 0) | (this._rts ? 2 : 0));
  }
}

/**
 * Wrap a USB device in a SerialPort-like object, choosing the driver by vendor.
 * @param {USBDevice} device
 */
export function usbSerialFor(device) {
  if (device.vendorId === VID_SILABS) return new Cp210xPort(device);
  if (device.vendorId === VID_FTDI) return new FtdiPort(device);
  if (device.vendorId === VID_WCH && device.productId !== 0x55d3) {
    return new WebUSBSerialPort(device).asSerialPort();
  }
  return new CdcAcmPort(device);
}

/**
 * Prompt for a USB serial device.
 * @returns {Promise<{port: object, device: USBDevice}>} the device is returned as well, to
 *   match it against navigator.usb's connect and disconnect events
 */
export async function requestUsbSerial() {
  const device = await navigator.usb.requestDevice({ filters: USB_FILTERS });
  return { port: usbSerialFor(device), device };
}
