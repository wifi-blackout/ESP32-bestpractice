// The one owner of the serial port. The console reads through it; the flasher borrows the
// port with exclusive(); nothing else touches SerialPort directly.

import { requestUsbSerial, usbSerialFor } from './usbserial.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const ESPRESSIF_VID = 0x303a;
const USB_JTAG_SERIAL_PID = 0x1001;
const RECOVERABLE = new Set(['BufferOverrunError', 'BreakError', 'FramingError', 'ParityError']);

export const hasWebSerial = typeof navigator !== 'undefined' && 'serial' in navigator;
export const hasWebUsb = typeof navigator !== 'undefined' && 'usb' in navigator;

/**
 * Describe a port from its USB IDs.
 * @param {{usbVendorId?: number, usbProductId?: number}} info
 */
export function describePort(info) {
  if (!info || info.usbVendorId === undefined) return 'serial port';
  const id = `${info.usbVendorId.toString(16).padStart(4, '0')}:${(info.usbProductId ?? 0).toString(16).padStart(4, '0')}`;
  const names = {
    0x10c4: 'CP210x bridge', 0x1a86: 'CH34x bridge', 0x0403: 'FTDI bridge', 0x303a: 'Espressif native USB',
    0x067b: 'PL2303 bridge', 0x2341: 'Arduino',
  };
  let name = names[info.usbVendorId] || 'USB serial';
  if (info.usbVendorId === ESPRESSIF_VID && info.usbProductId === USB_JTAG_SERIAL_PID) name = 'Espressif USB-Serial-JTAG';
  return `${name} (${id})`;
}

export class PortManager extends EventTarget {
  constructor() {
    super();
    this.port = null;
    this.viaUsb = false;
    /** 'none' | 'closed' | 'console' | 'busy' | 'lost' */
    this.state = 'none';
    this.baud = 115200;
    this.dtr = false;
    this.rts = false;
    this.autoReconnect = true;
    this._reader = null;
    this._loop = null;
    this._stopping = false;
    this._wantConsole = false;
    this._lastInfo = null;
    /** true after a reconnect that matched on USB IDs only: it may be another board with the same bridge */
    this.adoptedByIds = false;
    /** Counts the ports chosen by the user (not reconnects), so others can tell a new choice from a replug. */
    this.choice = 0;
    this._taps = new Set();
    this._usbDevice = null;
    if (hasWebSerial) {
      navigator.serial.addEventListener('disconnect', (e) => this._onDisconnect(e.target));
      navigator.serial.addEventListener('connect', (e) => this._onConnect(e.target));
    } else if (hasWebUsb) {
      // WebUSB ports are wrappers made here, so the events name the USB device, not the port
      navigator.usb.addEventListener('disconnect', (e) => {
        if (this.viaUsb && e.device === this._usbDevice) this._onDisconnect(this.port);
      });
      navigator.usb.addEventListener('connect', (e) => {
        if (!this.viaUsb || this.state !== 'lost') return;
        const port = usbSerialFor(e.device);
        this._onConnect(port); // adopts the port before its first await when it is the same board
        if (this.port === port) this._usbDevice = e.device;
      });
    }
  }

  _set(state) {
    if (this.state === state) return;
    this.state = state;
    this.dispatchEvent(new CustomEvent('state', { detail: state }));
  }

  _note(text) {
    this.dispatchEvent(new CustomEvent('note', { detail: text }));
  }

  get info() {
    try { return this.port?.getInfo?.() ?? null; } catch (_) { return null; }
  }

  get isUsbJtagSerial() {
    const i = this.info;
    return !!i && i.usbVendorId === ESPRESSIF_VID && i.usbProductId === USB_JTAG_SERIAL_PID;
  }

  /** Previously granted Web Serial ports. */
  async knownPorts() {
    return hasWebSerial ? navigator.serial.getPorts() : [];
  }

  /** Ask the user for a port. Must be called from a user gesture. */
  async choose() {
    let port;
    let viaUsb = false;
    let usbDevice = null;
    if (hasWebSerial) port = await navigator.serial.requestPort();
    else if (hasWebUsb) { ({ port, device: usbDevice } = await requestUsbSerial()); viaUsb = true; }
    else throw new Error('This browser has neither Web Serial nor WebUSB.');
    await this.use(port, viaUsb);
    this._usbDevice = usbDevice;
  }

  /** Switch to a port object. */
  async use(port, viaUsb = false) {
    if (this.port) await this.closeConsole();
    this.port = port;
    this.viaUsb = viaUsb;
    this.adoptedByIds = false;
    this.choice++;
    this._lastInfo = this.info;
    this._set('closed');
  }

  /** Register a raw byte listener; returns the function that removes it. */
  tap(fn) {
    this._taps.add(fn);
    return () => this._taps.delete(fn);
  }

  /** Open the port for the console and start reading. */
  async openConsole(baud = this.baud) {
    if (!this.port) throw new Error('No port chosen.');
    if (this.state === 'console' || this.state === 'busy') return;
    this.baud = baud;
    this._wantConsole = true;
    await this.port.open({ baudRate: baud, bufferSize: 1 << 16 });
    // open() may raise both lines on some bridges; put them in the idle (run) state
    this.dtr = false;
    this.rts = false;
    try { await this.port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch (_) { /* no control lines */ }
    this._stopping = false;
    this._set('console');
    this._loop = this._readLoop();
  }

  async _readLoop() {
    const port = this.port;
    let fatal = null;
    while (port.readable && !this._stopping) {
      const reader = port.readable.getReader();
      this._reader = reader;
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          if (value && value.length) {
            this.dispatchEvent(new CustomEvent('data', { detail: value }));
            for (const fn of this._taps) fn(value);
          }
        }
      } catch (e) {
        // Framing, break, parity and overrun errors leave the port usable: Chrome replaces
        // port.readable and reading continues. Anything else ends the session.
        if (RECOVERABLE.has(e.name)) this._note(`serial ${e.name.replace('Error', '').toLowerCase()} error (data may be missing)`);
        else fatal = e;
      } finally {
        this._reader = null;
        try { reader.releaseLock(); } catch (_) { /* stream already errored */ }
      }
      if (fatal) break;
    }
    if (!this._stopping) {
      // the device went away underneath us
      try { await port.close(); } catch (_) { /* gone */ }
      this._note(fatal ? `port lost: ${fatal.message}` : 'port closed by the device');
      this._set('lost');
    }
  }

  async _stopReading() {
    this._stopping = true;
    try { await this._reader?.cancel(); } catch (_) { /* already released */ }
    await this._loop;
    this._loop = null;
  }

  /** Stop the console and close the port. */
  async closeConsole() {
    this._wantConsole = false;
    if (this.state === 'console') {
      await this._stopReading();
      try { await this.port.close(); } catch (_) { /* gone */ }
    }
    if (this.port) this._set('closed');
  }

  /** Reopen at another baud rate. */
  async setBaud(baud) {
    this.baud = baud;
    if (this.state !== 'console') return;
    await this._stopReading();
    try { await this.port.close(); } catch (_) { /* gone */ }
    this._set('closed');
    await this.openConsole(baud);
  }

  /** Send bytes to the device. */
  async write(bytes) {
    if (this.state !== 'console' || !this.port.writable) throw new Error('Port is not open.');
    // one writer at a time: a console send and an Improv request may overlap
    const turn = (this._writeChain || Promise.resolve()).catch(() => {}).then(async () => {
      if (this.state !== 'console' || !this.port.writable) throw new Error('Port is not open.');
      const w = this.port.writable.getWriter();
      try { await w.write(bytes); } finally { w.releaseLock(); }
    });
    this._writeChain = turn;
    await turn;
  }

  async setSignals({ dtr = this.dtr, rts = this.rts } = {}) {
    this.dtr = dtr;
    this.rts = rts;
    await this.port.setSignals({ dataTerminalReady: dtr, requestToSend: rts });
    this.dispatchEvent(new CustomEvent('signals'));
  }

  /**
   * Reset the chip into its firmware. On the usual auto-reset circuit RTS drives EN and DTR
   * drives GPIO0, each inverted; USB-Serial-JTAG interprets the same lines.
   */
  async resetToRun() {
    await this.setSignals({ dtr: false, rts: true });
    await sleep(100);
    await this.setSignals({ dtr: false, rts: false });
  }

  /** Reset the chip into the ROM bootloader. */
  async resetToBootloader() {
    if (this.isUsbJtagSerial) {
      await this.setSignals({ dtr: false, rts: false });
      await sleep(100);
      await this.setSignals({ dtr: true, rts: false });
      await sleep(100);
      await this.setSignals({ dtr: true, rts: true });
      await this.setSignals({ dtr: false, rts: true });
      await sleep(100);
      await this.setSignals({ dtr: false, rts: false });
    } else {
      await this.setSignals({ dtr: false, rts: true });
      await sleep(100);
      await this.setSignals({ dtr: true, rts: false });
      await sleep(50);
      await this.setSignals({ dtr: false, rts: false });
    }
  }

  /**
   * Open at 1200 baud and drop DTR: TinyUSB/Arduino CDC firmware reboots into the ROM
   * bootloader, which appears as a different port.
   */
  async touch1200() {
    const want = this._wantConsole;
    if (this.state === 'busy' || this._claiming) throw new Error('The port is busy.');
    this._claiming = true;
    try {
      await this.closeConsole();
      await this.port.open({ baudRate: 1200 });
      // the reboot is triggered by DTR falling while the port is at 1200 baud
      try { await this.port.setSignals({ dataTerminalReady: true, requestToSend: false }); } catch (_) { /* fine */ }
      await sleep(50);
      try { await this.port.setSignals({ dataTerminalReady: false, requestToSend: false }); } catch (_) { /* fine */ }
      await sleep(100);
      try { await this.port.close(); } catch (_) { /* device already rebooting */ }
    } finally {
      this._claiming = false;
      this._wantConsole = want;
    }
  }

  /**
   * Borrow the closed port. The console is stopped first and restarted afterwards if it was running.
   * @template T
   * @param {(port: SerialPort) => Promise<T>} fn
   * @param {{resume?: boolean}} [opts]
   * @returns {Promise<T>}
   */
  async exclusive(fn, { resume = true } = {}) {
    if (!this.port) throw new Error('No port chosen.');
    if (this.state === 'busy' || this._claiming) throw new Error('The port is busy.');
    const was = this.state === 'console';
    this._claiming = true;
    try {
      if (was) {
        await this._stopReading();
        try { await this.port.close(); } catch (_) { /* gone */ }
      }
      this._set('busy');
    } finally {
      this._claiming = false;
    }
    try {
      return await fn(this.port);
    } finally {
      this._set('closed');
      if (resume && (was || this._wantConsole)) {
        try { await this.openConsole(this.baud); } catch (e) { this._note('could not reopen the port: ' + e.message); this._set('lost'); }
      }
    }
  }

  /** Mark the port busy without a callback (long bootloader sessions). */
  async acquire() {
    if (!this.port) throw new Error('No port chosen.');
    if (this.state === 'busy' || this._claiming) throw new Error('The port is busy.');
    this._claiming = true;
    try {
      if (this.state === 'console') {
        await this._stopReading();
        try { await this.port.close(); } catch (_) { /* gone */ }
      }
      this._set('busy');
    } finally {
      this._claiming = false;
    }
    return this.port;
  }

  /** End a session started with acquire(). */
  async release({ resume = true, lost = false } = {}) {
    if (this.state !== 'busy') return;
    if (lost) return this._set('lost'); // unplugged: wait for it to come back
    this._set('closed');
    if (resume && this._wantConsole) {
      try { await this.openConsole(this.baud); } catch (e) { this._note('could not reopen the port: ' + e.message); this._set('lost'); }
    }
  }

  _onDisconnect(target) {
    if (target !== this.port) return;
    if (this.state === 'busy') {
      this.dispatchEvent(new CustomEvent('lost-while-busy'));
      return;
    }
    if (this.state === 'closed') this._set('lost');
    // in console state the read loop notices by itself
  }

  async _onConnect(target) {
    if (this.state !== 'lost' || !this.autoReconnect) return;
    const a = this._lastInfo;
    let b = null;
    try { b = target.getInfo(); } catch (_) { /* no info */ }
    const same = target === this.port
      || (a && b && a.usbVendorId !== undefined && a.usbVendorId === b.usbVendorId && a.usbProductId === b.usbProductId);
    if (!same) {
      this._note('a different serial device appeared; choose the port if it is the same board');
      return;
    }
    if (target !== this.port) {
      // no serial number is available to the page: say what is known, and let the flasher check the chip
      this.adoptedByIds = true;
      this._note('a device with the same USB IDs appeared and is taken to be the same board');
    }
    this.port = target;
    this._set('closed');
    if (!this._wantConsole) return;
    // the device may still be enumerating
    for (let i = 0; i < 5; i++) {
      // stop if the port was changed or taken while waiting
      if (this.port !== target || this.state !== 'closed') return;
      try {
        await this.openConsole(this.baud);
        this._note('reconnected');
        return;
      } catch (_) {
        await sleep(300);
      }
    }
    if (this.port === target && this.state === 'closed') this._set('lost');
  }
}
