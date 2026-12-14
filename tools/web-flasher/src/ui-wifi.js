// Wi-Fi tab: Improv provisioning over the console's serial connection.

import { $, h, clear, toast } from './dom.js';
import {
  buildRpc, ImprovScanner, parseRpcResult, ImprovType, ImprovCommand, ImprovStateNames, ImprovErrorNames,
} from './lib/improv.js';

export function initWifi(port) {
  const scanner = new ImprovScanner();
  /** @type {Set<(pkt: {type:number,data:Uint8Array}) => void>} */
  const waiters = new Set();
  let busy = false;
  const status = (text, cls = '') => { $('ivStatus').textContent = text; $('ivStatus').className = 'small ' + cls; };

  port.tap((bytes) => {
    for (const pkt of scanner.feed(bytes)) for (const w of [...waiters]) w(pkt);
  });

  /**
   * Send an RPC and collect packets until `done` says so or the time runs out.
   * @returns {Promise<Array<{type:number,data:Uint8Array}>>}
   */
  function rpc(command, strings, done, timeoutMs) {
    return new Promise((resolve, reject) => {
      const got = [];
      const finish = () => { clearTimeout(timer); waiters.delete(onPkt); resolve(got); };
      const onPkt = (pkt) => { got.push(pkt); if (done(pkt, got)) finish(); };
      const timer = setTimeout(finish, timeoutMs);
      waiters.add(onPkt);
      port.write(buildRpc(command, strings)).catch((e) => { clearTimeout(timer); waiters.delete(onPkt); reject(e); });
    });
  }

  async function guarded(fn) {
    if (busy) return;
    busy = true;
    refresh();
    try { await fn(); } catch (e) { status(e.message, 'errText'); } finally { busy = false; refresh(); }
  }

  const isError = (p) => p.type === ImprovType.ERROR_STATE && p.data.length > 0 && p.data[0] !== 0;
  const errorText = (p) => ImprovErrorNames[p.data[0]] || `error 0x${p.data[0].toString(16)}`;

  $('ivCheck').addEventListener('click', () => guarded(async () => {
    status('Asking the device…');
    const dl = clear($('ivInfo'));
    const st = await rpc(ImprovCommand.GET_STATE, [], (p) => p.type === ImprovType.CURRENT_STATE || isError(p), 2000);
    const cur = st.find((p) => p.type === ImprovType.CURRENT_STATE && p.data.length > 0);
    if (!cur) {
      return status('No Improv answer. The firmware may not support Improv, or the baud rate is wrong.', 'warnText');
    }
    const add = (k, v) => dl.append(h('dt', { text: k }), h('dd', { text: v }));
    add('State', ImprovStateNames[cur.data[0]] || `0x${cur.data[0].toString(16)}`);
    const info = await rpc(ImprovCommand.GET_INFO, [], (p) => p.type === ImprovType.RPC_RESULT || isError(p), 2000);
    const res = info.find((p) => p.type === ImprovType.RPC_RESULT);
    if (res) {
      const [firmware, version, chip, name] = parseRpcResult(res.data).strings;
      add('Firmware', `${firmware ?? '?'} ${version ?? ''}`);
      add('Chip', chip ?? '?');
      add('Name', name ?? '?');
    }
    status('Device answered.', 'okText');
  }));

  $('ivScan').addEventListener('click', () => guarded(async () => {
    status('Scanning (up to 15 s)…');
    // one result per network, then an empty result
    const pkts = await rpc(ImprovCommand.SCAN_WIFI, [],
      (p) => isError(p) || (p.type === ImprovType.RPC_RESULT && parseRpcResult(p.data).strings.length === 0), 15000);
    const err = pkts.find(isError);
    if (err) return status('Scan failed: ' + errorText(err), 'errText');
    const nets = new Map();
    for (const p of pkts) {
      if (p.type !== ImprovType.RPC_RESULT) continue;
      const [ssid, rssi, auth] = parseRpcResult(p.data).strings;
      if (ssid && !nets.has(ssid)) nets.set(ssid, { rssi, auth });
    }
    const list = clear($('ivNets'));
    for (const [ssid, n] of nets) list.append(h('option', { value: ssid, label: `${n.rssi} dBm${n.auth === 'YES' ? ', secured' : ''}` }));
    status(nets.size ? `${nets.size} network(s) found; pick one in the Network box.` : 'No networks reported.', nets.size ? 'okText' : 'warnText');
  }));

  $('ivSend').addEventListener('click', () => guarded(async () => {
    const ssid = $('ivSsid').value;
    if (!ssid) return toast('Enter the network name.', true);
    status('Sending credentials; waiting for the device to join (up to 30 s)…');
    const pkts = await rpc(ImprovCommand.SEND_WIFI, [ssid, $('ivPass').value],
      // the device reports "provisioned" and then sends the result that carries its address
      (p) => isError(p) || p.type === ImprovType.RPC_RESULT, 30000);
    $('ivPass').value = '';
    const err = pkts.find(isError);
    if (err) return status('The device reported: ' + errorText(err), 'errText');
    const res = pkts.find((p) => p.type === ImprovType.RPC_RESULT);
    const provisioned = pkts.some((p) => p.type === ImprovType.CURRENT_STATE && p.data[0] === 4);
    if (!res && !provisioned) return status('No confirmation within 30 s.', 'warnText');
    const url = res ? parseRpcResult(res.data).strings[0] : '';
    status(url ? `Connected. Device address: ${url}` : 'Connected.', 'okText');
  }));

  function refresh() {
    const on = port.state === 'console' && !busy;
    for (const id of ['ivCheck', 'ivScan', 'ivSend']) $(id).disabled = !on;
  }
  port.addEventListener('state', refresh);
  refresh();
}
