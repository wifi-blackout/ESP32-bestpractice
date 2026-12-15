// Improv Wi-Fi serial protocol (https://www.improv-wifi.com/serial/): packet codec and a
// stream scanner. Transport-agnostic: the caller supplies bytes and sends what build*() returns.

const HEADER = [0x49, 0x4d, 0x50, 0x52, 0x4f, 0x56, 1]; // "IMPROV" + protocol version

export const ImprovType = { CURRENT_STATE: 1, ERROR_STATE: 2, RPC: 3, RPC_RESULT: 4 };
export const ImprovCommand = { SEND_WIFI: 1, GET_STATE: 2, GET_INFO: 3, SCAN_WIFI: 4 };
export const ImprovStateNames = { 0: 'stopped', 2: 'ready', 3: 'provisioning', 4: 'provisioned' };
export const ImprovErrorNames = {
  0: 'no error', 1: 'invalid RPC packet', 2: 'unknown RPC command', 3: 'unable to connect',
  5: 'bad hostname', 0xfe: 'timeout', 0xff: 'unknown error',
};

/**
 * Build a packet of the given type.
 * @param {number} type
 * @param {number[]|Uint8Array} data
 * @returns {Uint8Array} packet including checksum and a trailing newline
 */
export function buildPacket(type, data) {
  if (data.length > 255) throw new Error('Improv payload too long.');
  const body = [...HEADER, type, data.length, ...data];
  const sum = body.reduce((a, b) => (a + b) & 0xff, 0);
  return new Uint8Array([...body, sum, 0x0a]);
}

/**
 * Build an RPC packet.
 * @param {number} command
 * @param {Array<string>} [strings] length-prefixed string arguments
 * @returns {Uint8Array}
 */
export function buildRpc(command, strings = []) {
  const enc = new TextEncoder();
  const args = [];
  for (const s of strings) {
    const b = enc.encode(s);
    if (b.length > 255) throw new Error('Improv string argument too long.');
    args.push(b.length, ...b);
  }
  return buildPacket(ImprovType.RPC, [command, args.length, ...args]);
}

/**
 * Split the payload of an RPC result into strings.
 * @param {Uint8Array} data payload: command, total length, then length-prefixed strings
 * @returns {{command: number, strings: string[]}}
 */
export function parseRpcResult(data) {
  const dec = new TextDecoder();
  const strings = [];
  const command = data[0];
  const end = Math.min(data.length, 2 + (data[1] ?? 0));
  let i = 2;
  while (i < end) {
    const len = data[i];
    if (i + 1 + len > end) break;
    strings.push(dec.decode(data.subarray(i + 1, i + 1 + len)));
    i += 1 + len;
  }
  return { command, strings };
}

/** Finds Improv packets inside an arbitrary byte stream (log text may surround them). */
export class ImprovScanner {
  constructor() {
    this._buf = [];
  }

  /**
   * @param {Uint8Array} bytes
   * @returns {Array<{type: number, data: Uint8Array}>} complete, checksum-valid packets
   */
  feed(bytes) {
    const out = [];
    const buf = this._buf;
    for (const b of bytes) {
      buf.push(b);
      const n = buf.length;
      if (n <= HEADER.length) {
        if (b !== HEADER[n - 1]) {
          // restart, keeping this byte if it could begin a header
          buf.length = 0;
          if (b === HEADER[0]) buf.push(b);
        }
        continue;
      }
      if (n < HEADER.length + 2) continue;
      const len = buf[HEADER.length + 1];
      if (n < HEADER.length + 2 + len + 1) continue;
      let sum = 0;
      for (let i = 0; i < n - 1; i++) sum = (sum + buf[i]) & 0xff;
      if (sum === buf[n - 1]) {
        out.push({ type: buf[HEADER.length], data: Uint8Array.from(buf.slice(HEADER.length + 2, n - 1)) });
      }
      buf.length = 0;
    }
    return out;
  }
}
