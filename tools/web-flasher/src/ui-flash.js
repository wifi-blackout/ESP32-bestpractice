// Flash tab: bootloader session, file rows, plan checks, verified write, backup, erase, catalog.

import { $, h, clear, hex, fmtSize, parseNum, stamp, toast, confirmDialog, withWakeLock, pickSaveFile, saveConfirmed } from './dom.js';
import { DeviceSession } from './device.js';
import { classifyFile, checkPlan, eraseRegionProblem } from './lib/image.js';
import { backupPlan, backupCurrent, writeConfirmation, planChanged, liveSession, backupRecord } from './lib/gates.js';
import { validateCatalog, sha256Hex } from './lib/catalog.js';

// Files are read whole into memory (to classify them, hash them and write them), so put a
// ceiling on what the page will accept rather than letting a dropped file exhaust the tab.
const MAX_FILE_BYTES = 64 * 1048576;
const MAX_TOTAL_BYTES = 128 * 1048576;
const MAX_CATALOG_BYTES = 4 * 1048576;
const MB = 1048576;

/** Read a response with a hard ceiling, so a wrong content length cannot exhaust memory. */
async function readResponseLimited(resp, path, limit) {
  const declared = Number(resp.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > limit) throw new Error(`${path} is larger than ${limit / MB} MB`);
  if (!resp.body?.getReader) {
    const data = new Uint8Array(await resp.arrayBuffer());
    if (data.length > limit) throw new Error(`${path} is larger than ${limit / MB} MB`);
    return data;
  }
  const reader = resp.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      throw new Error(`${path} is larger than ${limit / MB} MB`);
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const chunk of chunks) { out.set(chunk, at); at += chunk.length; }
  return out;
}

/**
 * @param {import('./port.js').PortManager} port
 * @param {{note: (text: string) => void}} con console tab handle
 * @returns the shared flasher state used by the Device tab
 */
export function initFlash(port, con) {
  const state = {
    /** @type {DeviceSession|null} */ session: null,
    working: false,
    backedUp: false,
    backedUpAt: 0,
    listeners: new Set(),
    onChange(fn) { this.listeners.add(fn); },
  };
  /** @type {Array<{id:number,name:string,data:Uint8Array,addrText:string,result:string,resultClass:string}>} */
  let rows = [];
  let rowSeq = 0;
  let catalog = null;
  let catalogFiles = null; // Map<relative path, File> or null when fetched over HTTP

  const logEl = $('flashLog');
  function log(text) {
    logEl.append(text + '\n');
    if (logEl.textContent.length > 200000) logEl.textContent = logEl.textContent.slice(-150000);
    logEl.scrollTop = logEl.scrollHeight;
  }
  state.log = log;

  const emit = () => { for (const fn of state.listeners) fn(); refresh(); };

  // ---------- busy wrapper ----------
  /**
   * Run one operation at a time; report failures in the log and as a toast.
   * @returns {Promise<boolean>} true when fn finished without throwing
   */
  async function run(label, fn) {
    if (state.working) return false;
    state.working = true;
    emit();
    try {
      await withWakeLock(fn);
      return true;
    } catch (e) {
      log(`✖ ${label} failed: ${e.message}`);
      toast(`${label} failed: ${e.message}`, true);
      return false;
    } finally {
      state.working = false;
      progress(null);
      emit();
    }
  }
  state.run = run;

  function progress(done, total, text = '') {
    const bar = $('prog');
    if (done === null) { bar.hidden = true; $('progText').textContent = ''; return; }
    bar.hidden = false;
    bar.max = total || 1;
    bar.value = done;
    $('progText').textContent = `${text} ${total ? Math.floor((done * 100) / total) : 0}%`;
  }
  state.progress = progress;

  // ---------- session ----------
  function showInfo() {
    const dl = clear($('devInfo'));
    const info = state.session?.info;
    if (!info) return;
    const add = (k, v, cls) => dl.append(h('dt', { text: k }), h('dd', { text: v, class: cls }));
    add('Chip', info.description);
    if (info.features.length) add('Features', info.features.join(', '));
    if (info.crystal) add('Crystal', info.crystal + ' MHz');
    if (info.mac) add('MAC', info.mac);
    add('Connection', info.usbMode + (info.stub ? ', stub loader' : ', ROM loader'));
    add('Flash', info.flashSize ? `${info.flashSize} (ID ${hex(info.flashId)})` : 'size not detected');
    add('Bootloader offset', hex(info.bootloaderOffset));
    if (info.securityFlags || info.secureBoot !== null || info.flashEncryption !== null) {
      const tri = (v) => (v == null ? 'unknown' : v ? 'ENABLED' : 'off');
      add('Secure boot', tri(info.secureBoot), info.secureBoot !== false ? 'warnText' : '');
      add('Flash encryption', tri(info.flashEncryption), info.flashEncryption !== false ? 'warnText' : '');
      if (info.secureDownloadMode) add('Download mode', 'SECURE (no reads, no verify)', 'warnText');
    } else {
      add('Security info', 'not reported by this chip’s ROM');
    }
    if (!info.canVerify) add('Verify', 'not possible on this chip', 'warnText');
  }

  async function enter() {
    await run('Entering the bootloader', async () => {
      const mode = $('blMode').value;
      const baud = Number($('blBaud').value);
      log(`— entering bootloader (${mode === 'no_reset' ? 'no reset' : 'auto-reset'}, ${baud} baud)`);
      const p = await port.acquire();
      const session = new DeviceSession(p, { baud, log });
      try {
        await session.connect(mode);
      } catch (e) {
        await session.close();
        await port.release();
        throw new Error(`${e.message}. Hold BOOT, tap RESET, release BOOT, set Entry to “already in bootloader” and try again`);
      }
      state.session = session;
      state.backedUp = false;
      // Web Serial gives no serial number: after a reconnect by USB IDs only the chip can say which board this is
      const mac = session.info.mac;
      if (port.adoptedByIds) {
        // the remembered MAC counts only for the port chosen then, not for a board picked since
        if (state.lastMacChoice !== port.choice) state.lastMac = null;
        if (mac && state.lastMac && mac !== state.lastMac) {
          log(`⚠ this is a DIFFERENT board from the one before the reconnect (MAC ${mac}, was ${state.lastMac})`);
          toast('This is a different board from the one connected before.', true);
        } else if (!mac || !state.lastMac) {
          log('⚠ the port reconnected to a device with the same USB IDs; it could not be checked that it is the same board');
        }
        port.adoptedByIds = false;
      }
      if (mac) { state.lastMac = mac; state.lastMacChoice = port.choice; }
      showInfo();
      try {
        const table = await session.readPartitions();
        log(`partition table: ${session.partitions.length} entries`);
        for (const w of table.warnings) log(`⚠ partition table: ${w}`);
      } catch (e) {
        log(`partition table not read: ${e.message}`);
      }
      suggestOffsets();
    });
  }

  async function leave() {
    await run('Reset', async () => {
      const s = state.session;
      state.session = null;
      let how = 'closed';
      try {
        how = await s.resetToFirmware();
      } finally {
        await s.close();
        showInfo();
        await port.release();
      }
      log(`— ${how}; back to the console`);
      con.note(`left the bootloader (${how})`);
    });
  }
  state.leave = leave;

  port.addEventListener('lost-while-busy', async () => {
    if (!state.session) return;
    const s = state.session;
    state.session = null;
    log('✖ the device disconnected during the bootloader session');
    await s.close();
    await port.release({ lost: true });
    showInfo();
    emit();
  });

  $('blEnter').addEventListener('click', enter);
  $('blLeave').addEventListener('click', leave);
  $('blTouch').addEventListener('click', () => run('1200-baud touch', async () => {
    await port.touch1200();
    log('— 1200-baud touch sent. If the board rebooted into its ROM bootloader it now has a different port: use Choose port, then Enter bootloader with Entry “already in bootloader”.');
    toast('Touch sent. Choose the port again if it changed.');
  }));

  // ---------- rows ----------
  function suggestOffset(row) {
    const info = state.session?.info;
    const { kind, header } = classifyFile(row.data, info?.bootloaderOffset ?? 0);
    if (kind === 'merged') return 0;
    if (kind === 'partition-table') return 0x8000;
    if (/boot_app0/i.test(row.name)) return 0xe000;
    if (kind === 'image' && header.app) {
      const apps = (state.session?.partitions || []).filter((p) => p.type === 0);
      return apps.length ? apps[0].offset : 0x10000;
    }
    if (kind === 'image' && info) return info.bootloaderOffset;
    return null;
  }

  function suggestOffsets() {
    for (const r of rows) {
      if (r.addrText !== '') continue;
      const o = suggestOffset(r);
      if (o !== null) r.addrText = hex(o);
    }
    renderRows();
  }

  function describe(row) {
    const { kind, header } = classifyFile(row.data, state.session?.info?.bootloaderOffset ?? 0);
    const size = fmtSize(row.data.length);
    if (kind === 'empty') return 'empty file';
    if (kind === 'partition-table') return `partition table · ${size}`;
    if (kind === 'data') return `data · ${size}`;
    const chip = header.chipName || `chip ID ${header.chipId}`;
    if (kind === 'merged') return `merged image · ${chip} · ${size}`;
    if (header.app) return `app “${header.app.project}” ${header.app.version} · ${chip} · IDF ${header.app.idf} · ${size}`;
    return `bootloader/image · ${chip} · ${header.flashMode} ${header.flashSize} · ${size}`;
  }

  function renderRows() {
    const tbody = clear($('rows'));
    if (!rows.length) tbody.append(h('tr', {}, h('td', { colSpan: 5, class: 'dim', text: 'No files yet.' })));
    for (const r of rows) {
      const addr = h('input', {
        class: 'mono', value: r.addrText, placeholder: '0x10000', size: 10, disabled: state.working,
        oninput: (e) => { r.addrText = e.target.value; r.result = ''; refresh(); },
      });
      tbody.append(h('tr', {},
        h('td', { class: 'mono', text: r.name }),
        h('td', {}, addr),
        h('td', { class: 'small', text: describe(r) }),
        h('td', { class: 'small ' + r.resultClass, text: r.result }),
        h('td', {}, h('button', {
          text: '✕', title: 'Remove', 'aria-label': `Remove ${r.name}`, disabled: state.working,
          onclick: () => { rows = rows.filter((x) => x !== r); renderRows(); },
        }))));
    }
    refresh();
  }

  async function addFiles(files) {
    let total = rows.reduce((n, r) => n + r.data.length, 0);
    for (const f of files) {
      if (f.size > MAX_FILE_BYTES) {
        toast(`${f.name} is larger than ${MAX_FILE_BYTES / MB} MB; not added.`, true);
        continue;
      }
      if (total + f.size > MAX_TOTAL_BYTES) {
        toast(`The file list would hold more than ${MAX_TOTAL_BYTES / MB} MB; ${f.name} and the rest were not added.`, true);
        break;
      }
      const data = new Uint8Array(await f.arrayBuffer());
      total += data.length;
      const row = { id: rowSeq++, name: f.name, data, addrText: '', result: '', resultClass: '' };
      const o = suggestOffset(row);
      if (o !== null) row.addrText = hex(o);
      rows.push(row);
    }
    renderRows();
  }

  $('addFiles').addEventListener('click', () => $('filePick').click());
  $('filePick').addEventListener('change', async (e) => { await addFiles(e.target.files); e.target.value = ''; });
  $('clearRows').addEventListener('click', () => { rows = []; renderRows(); });
  const zone = $('dropZone');
  zone.addEventListener('dragover', (e) => { e.preventDefault(); zone.classList.add('drag'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag'));
  zone.addEventListener('drop', async (e) => {
    e.preventDefault();
    zone.classList.remove('drag');
    if (state.working) return toast('Wait for the current operation to finish.', true);
    await addFiles(e.dataTransfer.files);
  });

  // ---------- plan ----------
  function plan() {
    const info = state.session?.info;
    if (!info) return { issues: [{ level: 'info', row: null, msg: 'Enter the bootloader to check these files against the chip.' }], ready: false, blocked: false };
    const planRows = rows.map((r) => ({ name: r.name, address: parseNum(r.addrText) ?? NaN, data: r.data }));
    const issues = checkPlan(planRows, { ...info, partitions: state.session.partitions || [], eraseAll: $('optErase').checked });
    const fatal = issues.some((i) => i.level === 'fatal');
    const blocked = issues.some((i) => i.level === 'block');
    return { issues, ready: !fatal, blocked, planRows };
  }

  function refresh() {
    const s = state.session;
    const busy = state.working;
    const hasPort = port.state !== 'none' && port.state !== 'lost';
    $('blEnter').disabled = busy || !!s || !hasPort;
    $('blTouch').disabled = busy || !!s || !hasPort;
    $('blLeave').disabled = busy || !s;
    $('bkFull').disabled = busy || !s?.canRead || !s.info.flashSizeBytes;
    $('erAll').disabled = busy || !s;
    $('erRegion').disabled = busy || !s?.info.stub;
    $('addFiles').disabled = $('clearRows').disabled = busy;
    // the rows are drawn only when the list changes: lock and unlock what is on screen here
    for (const el of $('rows').querySelectorAll('input, button')) el.disabled = busy;

    const p = plan();
    const ul = clear($('issues'));
    for (const i of p.issues) ul.append(h('li', { class: i.level, text: i.msg }));
    if (s && rows.length && !p.issues.length) ul.append(h('li', { class: 'okmsg', text: 'No problems found in this plan.' }));
    $('overrideWrap').hidden = !p.blocked;
    if (!p.blocked) $('override').checked = false;
    $('optBackup').disabled = !s?.canRead || !s.info.flashSizeBytes;
    $('writeBtn').disabled = busy || !s || !rows.length || !p.ready || (p.blocked && !$('override').checked);
  }
  $('override').addEventListener('change', refresh);
  $('optErase').addEventListener('change', refresh); // a full erase changes what the plan is checked against
  port.addEventListener('state', refresh);

  // ---------- operations ----------
  const backupName = () => `${state.session.info.chipName.toLowerCase()}-flash-${stamp()}.bin`;

  /**
   * Read the whole flash and save it. `state.backedUp` is set only once the file is known to
   * be saved: written through the save dialog, or confirmed by the user after a download.
   * @param {FileSystemFileHandle|null} target from pickSaveFile(), asked for before the read
   * @returns {Promise<boolean>} whether the backup is saved
   */
  async function backupFull(target, name) {
    const s = liveSession(state.session); // unplugged while the save dialog was open
    const size = s.info.flashSizeBytes;
    log(`— reading ${fmtSize(size)} of flash`);
    const t0 = performance.now();
    const data = await s.read(0, size, (d, t) => progress(d, t, 'Backing up'));
    log(`backup read and verified in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
    const kept = await saveConfirmed(target, name, data);
    // an attempt that was not confirmed as saved does not undo an earlier backup that was
    const rec = backupRecord({ saved: state.backedUp, at: state.backedUpAt },
      { saved: kept.saved, sameSession: state.session === s, changes: s.flashChanges });
    state.backedUp = rec.saved; state.backedUpAt = rec.at;
    log(kept.saved ? `✔ backup saved → ${kept.name}` : `⚠ backup offered as ${kept.name} but not confirmed as saved`);
    return kept.saved;
  }

  $('bkFull').addEventListener('click', async () => {
    const name = backupName();
    let target;
    try { target = await pickSaveFile(name); } catch (_) { return; } // save dialog cancelled
    await run('Backup', () => backupFull(target, name));
  });

  $('erAll').addEventListener('click', async () => {
    const ok = await confirmDialog({
      title: 'Erase the entire flash?',
      text: 'Everything on the chip is removed: firmware, settings, calibration data and stored credentials. This cannot be undone.',
      word: 'ERASE', okLabel: 'Erase everything',
    });
    if (!ok) return;
    await run('Erase', async () => {
      const s = liveSession(state.session); // unplugged while the confirmation was open
      log('— erasing entire flash');
      await s.eraseAll();
      s.forgetPartitions();
      log('✔ flash erased');
      toast('Flash erased.');
    });
  });

  $('erRegion').addEventListener('click', async () => {
    const off = parseNum($('erOff').value);
    const size = parseNum($('erSize').value);
    if (off === null || size === null) return toast('Enter the offset and size as numbers, e.g. 0x9000 and 0x5000.', true);
    // checked before the confirmation, so what the dialog shows is what the chip is sent
    const problem = eraseRegionProblem(off, size, state.session?.info.flashSizeBytes ?? null);
    if (problem) return toast(problem, true);
    const ok = await confirmDialog({
      title: 'Erase this region?',
      text: `${hex(size)} bytes starting at ${hex(off)} will be erased. This cannot be undone.`,
      word: 'ERASE', okLabel: 'Erase region',
    });
    if (!ok) return;
    await run('Erase region', async () => {
      const s = liveSession(state.session);
      await s.eraseRegion(off, size);
      // the table itself may have been in the region
      try { await s.readPartitions(); } catch (_) { s.forgetPartitions(); }
      log(`✔ erased ${hex(size)} bytes at ${hex(off)}`);
      toast('Region erased.');
    });
  });

  $('writeBtn').addEventListener('click', async () => {
    const s = state.session;
    const p = plan();
    if (!s || !p.ready) return;
    const eraseFirst = $('optErase').checked;
    const checked = { rows, addresses: rows.map((r) => r.addrText), session: s };
    const total = rows.reduce((n, r) => n + r.data.length, 0);
    // decided before the confirmation, so that a backup that cannot be made is part of what is confirmed
    const bk = backupPlan({
      // a backup from before a write or an erase in this session no longer shows what is in flash
      wanted: $('optBackup').checked,
      alreadyBackedUp: backupCurrent({ saved: state.backedUp, at: state.backedUpAt, changes: s.flashChanges }),
      canRead: s.canRead, flashSizeBytes: s.info.flashSizeBytes,
    });
    const ok = await confirmDialog({
      ...writeConfirmation({
        count: rows.length, totalText: fmtSize(total), chipName: s.info.chipName,
        eraseFirst, blocked: p.blocked, noBackupReason: bk.reason,
      }),
      okLabel: 'Write',
    });
    if (!ok) return;
    // the plan that was checked and confirmed is the plan that is written
    if (planChanged(checked, { rows, addresses: rows.map((r) => r.addrText), session: state.session, working: state.working })) {
      return toast('The file list changed while the confirmation was open. Review it and press Write again.', true);
    }
    // Ask where the backup goes now, while the click on Write still counts as a user gesture.
    const wantBackup = bk.backup;
    const bkName = wantBackup ? backupName() : '';
    let bkTarget = null;
    if (wantBackup) {
      try { bkTarget = await pickSaveFile(bkName); } catch (_) { return toast('No file chosen for the backup; nothing was written.', true); }
      // the save dialog is not modal to the page's own state: check again
      if (planChanged(checked, { rows, addresses: rows.map((r) => r.addrText), session: state.session, working: state.working })) {
        return toast('The session or the file list changed while the save dialog was open. Nothing was written.', true);
      }
    }
    for (const r of rows) { r.result = ''; r.resultClass = ''; }
    renderRows();
    const order = rows.map((r) => ({ r, address: parseNum(r.addrText) })).sort((a, b) => a.address - b.address);
    let failed = false;
    const done = await run('Write', async () => {
      if (wantBackup) {
        if (!(await backupFull(bkTarget, bkName))) throw new Error('the backup was not confirmed as saved; nothing was written');
      } else if (bk.reason) {
        log(`⚠ no backup was made (${bk.reason}); this was stated in the confirmation`);
      }
      try {
        if (eraseFirst) {
          log('— erasing entire flash');
          await s.eraseAll();
          s.forgetPartitions();
        }
        let unverifiable = 0;
        for (const { r, address } of order) {
          log(`— writing ${r.name} at ${hex(address)} (${fmtSize(r.data.length)})`);
          r.result = 'writing…';
          renderResultOnly();
          try {
            const res = await s.write(r.data, address, {
              flashSize: $('optFlashSize').value,
              progress: (w, t) => progress(w, t, `Writing ${r.name}`),
            });
            if (res === 'verified') { r.result = '✔ verified'; r.resultClass = 'okText'; }
            else { r.result = 'written, not verifiable'; r.resultClass = 'warnText'; unverifiable++; }
          } catch (e) {
            r.result = '✖ ' + e.message;
            r.resultClass = 'errText';
            failed = true;
            for (const rest of order) if (!rest.r.result) { rest.r.result = 'not written'; rest.r.resultClass = 'dim'; }
            renderResultOnly();
            throw new Error(`${r.name}: ${e.message}. Stopped; later files were not written`);
          }
          renderResultOnly();
        }
        log(unverifiable
          ? `✔ ${order.length} part(s) written; ${unverifiable} could not be verified on this chip`
          : `✔ ${order.length} part(s) written and verified`);
        toast(unverifiable ? 'Written. This chip cannot verify.' : 'Written and verified.');
      } finally {
        // The table may have been replaced, also when the write stopped part-way. Never keep
        // showing the one read before: the Device tab acts on these offsets.
        try { await s.readPartitions(); } catch (_) { s.forgetPartitions(); }
      }
    });
    renderRows();
    if (done && !failed && $('optAutoReset').checked) await leave();
  });

  function renderResultOnly() {
    const trs = $('rows').children;
    rows.forEach((r, i) => {
      const cell = trs[i]?.children[3];
      if (cell) { cell.textContent = r.result; cell.className = 'small ' + r.resultClass; }
    });
  }

  // ---------- catalog ----------
  function showCatalog(name, errors) {
    $('catName').textContent = name;
    const ul = clear($('catErrors'));
    for (const e of errors.slice(0, 12)) ul.append(h('li', { class: 'warn', text: e }));
    $('catSel').hidden = !catalog;
    if (!catalog) return;
    const board = clear($('catBoard'));
    for (const b of catalog.boards) board.append(h('option', { value: b.id, text: `${b.name} (${b.chips.join('/')})` }));
    fillFirmware();
  }

  function fillFirmware() {
    const boardId = $('catBoard').value;
    const board = catalog.boards.find((b) => b.id === boardId);
    $('catNotes').textContent = board?.notes || '';
    const fw = clear($('catFw'));
    for (const f of catalog.firmware) {
      if (f.builds.some((b) => b.board === boardId)) fw.append(h('option', { value: f.id, text: f.version ? `${f.name} ${f.version}` : f.name }));
    }
    $('catLoad').disabled = !fw.options.length;
  }
  $('catBoard').addEventListener('change', fillFirmware);

  $('catPick').addEventListener('click', () => $('catDir').click());
  $('catDir').addEventListener('change', async (e) => {
    const files = [...e.target.files];
    e.target.value = '';
    const map = new Map();
    for (const f of files) map.set(f.webkitRelativePath.split('/').slice(1).join('/'), f);
    const cat = map.get('catalog.json');
    if (!cat) return toast('That folder has no catalog.json at its top level.', true);
    if (cat.size > MAX_CATALOG_BYTES) return toast(`catalog.json is larger than ${MAX_CATALOG_BYTES / MB} MB.`, true);
    let raw;
    try { raw = JSON.parse(await cat.text()); } catch (err) { return toast('catalog.json is not valid JSON: ' + err.message, true); }
    const v = validateCatalog(raw);
    catalog = v.catalog;
    catalogFiles = map;
    showCatalog(catalog ? catalog.name : 'catalog rejected', v.errors);
  });

  async function readCatalogPart(path) {
    if (catalogFiles) {
      const f = catalogFiles.get(path);
      if (!f) throw new Error(`${path} is not in the catalog folder`);
      if (f.size > MAX_FILE_BYTES) throw new Error(`${path} is larger than ${MAX_FILE_BYTES / MB} MB`);
      return new Uint8Array(await f.arrayBuffer());
    }
    const base = new URL('.', location.href);
    const url = new URL(path, base);
    if (url.origin !== base.origin || !url.pathname.startsWith(base.pathname)) throw new Error(`${path} is outside the catalog folder`);
    const resp = await fetch(url, { redirect: 'error' });
    if (!resp.ok) throw new Error(`${path}: HTTP ${resp.status}`);
    return readResponseLimited(resp, path, MAX_FILE_BYTES);
  }

  $('catLoad').addEventListener('click', async () => {
    const board = catalog.boards.find((b) => b.id === $('catBoard').value);
    const fw = catalog.firmware.find((f) => f.id === $('catFw').value);
    const build = fw?.builds.find((b) => b.board === board.id);
    if (!build) return;
    if (state.working) return toast('Wait for the current operation to finish.', true);
    const chip = state.session?.info?.chipName;
    if (chip && !board.chips.includes(chip)) {
      return toast(`${board.name} is for ${board.chips.join('/')}, but the connected chip is ${chip}.`, true);
    }
    try {
      const loaded = [];
      let total = 0;
      for (const part of build.parts) {
        const data = await readCatalogPart(part.path);
        total += data.length;
        if (total > MAX_TOTAL_BYTES) throw new Error(`the catalog build is larger than ${MAX_TOTAL_BYTES / MB} MB`);
        const sum = await sha256Hex(data);
        if (sum !== part.sha256) throw new Error(`${part.path}: SHA-256 does not match the catalog (file is corrupt or was replaced)`);
        loaded.push({ id: rowSeq++, name: part.path.split('/').pop(), data, addrText: hex(part.offset), result: '', resultClass: '' });
      }
      rows = loaded;
      $('optErase').checked = build.eraseAll;
      renderRows();
      log(`— catalog: loaded ${fw.name} for ${board.name}; ${loaded.length} file(s), hashes match`);
      toast('Files loaded and hashes checked. Review, then Write.');
    } catch (e) {
      toast(e.message, true);
      log('✖ catalog: ' + e.message);
    }
  });

  // served over HTTP(S): pick up a catalog.json next to the page without asking
  if (location.protocol === 'http:' || location.protocol === 'https:') {
    fetch(new URL('catalog.json', location.href)).then(async (resp) => {
      if (!resp.ok) return;
      const bytes = await readResponseLimited(resp, 'catalog.json', MAX_CATALOG_BYTES);
      const v = validateCatalog(JSON.parse(new TextDecoder().decode(bytes)));
      catalog = v.catalog;
      catalogFiles = null;
      showCatalog(catalog ? catalog.name : 'catalog.json rejected', v.errors);
    }).catch(() => { /* no catalog next to the page */ });
  }

  renderRows();
  return state;
}
