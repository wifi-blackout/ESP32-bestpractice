// Device tab: partition table, partition backup, filesystem browser, NVS editor, app details.

import { $, h, clear, hex, fmtSize, parseNum, download, stamp, toast, confirmDialog, pickSaveFile, saveConfirmed } from './dom.js';
import { parseImageHeader } from './lib/image.js';
import { detectFs, openFs } from './lib/fs.js';
import { parseNvs, generateNvs, nvsTypes, validateEntry } from './lib/nvs.js';
import { nvsWriteBlock, nvsTargetProblem } from './lib/gates.js';

const FS_SUBTYPES = new Set(['fat', 'spiffs', 'littlefs', 'esphttpd', 'undefined']);
const MAX_FS_READ = 64 * 1048576;

/**
 * @param {ReturnType<import('./ui-flash.js').initFlash>} flash shared flasher state
 */
export function initDevice(flash) {
  const panel = $('panel');
  const body = $('panelBody');

  function openPanel(title) {
    $('panelTitle').textContent = title;
    panel.hidden = false;
    return clear(body);
  }

  const readPart = (p, label) => flash.session.read(p.offset, p.size, (d, t) => flash.progress(d, t, label));

  // ---------- partition table ----------
  function renderTable() {
    const s = flash.session;
    // kept with the session, so they stay on screen for as long as the table they describe
    const warnings = s?.tableWarnings || [];
    const tbody = clear($('ptRows'));
    const parts = s?.partitions || [];
    $('ptNote').textContent = s ? `${s.info.chipName}, ${s.info.flashSize || 'flash size unknown'}` : 'Needs a bootloader session (Flash tab).';
    $('ptRead').disabled = flash.working || !s?.canRead;
    if (!parts.length) tbody.append(h('tr', {}, h('td', { colSpan: 7, class: 'dim', text: s ? 'No table read yet.' : '' })));
    for (const p of parts) {
      const act = h('td', { class: 'actions' });
      const btn = (text, fn, title) => act.append(h('button', { text, title, disabled: flash.working, onclick: fn }));
      btn('Backup', () => backup(p), 'Read this partition to a file');
      if (p.type === 0) btn('App info', () => appInfo(p));
      if (p.type === 1 && p.subtypeName === 'nvs') btn('NVS', () => nvsOpen(p), 'View and edit key-value storage');
      if (p.type === 1 && FS_SUBTYPES.has(p.subtypeName)) btn('Files', () => fsOpen(p), 'Browse the filesystem (read-only)');
      const flags = [p.encrypted && 'encrypted', p.readonly && 'read-only'].filter(Boolean).join(', ');
      tbody.append(h('tr', {},
        h('td', { class: 'mono', text: p.name }), h('td', { text: p.typeName }), h('td', { text: p.subtypeName }),
        h('td', { class: 'mono', text: hex(p.offset) }), h('td', { class: 'mono', text: `${hex(p.size)} (${fmtSize(p.size)})` }),
        h('td', { text: flags }), act));
    }
    const ul = clear($('ptWarn'));
    for (const w of warnings) ul.append(h('li', { class: 'warn', text: w }));
  }

  $('ptRead').addEventListener('click', () => {
    const off = parseNum($('ptOff').value);
    if (off === null) return toast('Table offset must be a number, e.g. 0x8000.', true);
    flash.run('Reading the partition table', async () => {
      await flash.session.readPartitions(off); // run() redraws the table and its warnings
    });
  });

  async function backup(p) {
    await flash.run(`Backup of ${p.name}`, async () => {
      const data = await readPart(p, `Reading ${p.name}`);
      const name = `${p.name || 'partition'}-${hex(p.offset)}-${stamp()}.bin`;
      download(name, data);
      flash.log(`✔ ${p.name}: ${fmtSize(p.size)} read and verified → ${name}`);
    });
  }

  // ---------- app details ----------
  async function appInfo(p) {
    await flash.run(`Reading ${p.name}`, async () => {
      const head = await flash.session.read(p.offset, 0x1000);
      const out = openPanel(`Application in “${p.name}”`);
      const hd = parseImageHeader(head);
      if (!hd) {
        out.append(h('p', { class: 'dim', text: head.every((b) => b === 0xff) ? 'This partition is erased.' : 'No valid image header here.' }));
        return;
      }
      const dl = h('dl', { class: 'info' });
      const add = (k, v) => dl.append(h('dt', { text: k }), h('dd', { text: v }));
      if (hd.app) {
        add('Project', hd.app.project);
        add('Version', hd.app.version);
        add('ESP-IDF', hd.app.idf);
        add('Built', `${hd.app.date} ${hd.app.time}`);
      } else {
        add('Descriptor', 'none (not an ESP-IDF application, or a bootloader)');
      }
      add('Built for', hd.chipName || `chip ID ${hd.chipId}`);
      add('Entry point', hex(hd.entry, 8));
      add('Segments', String(hd.segments));
      add('Flash mode / size', `${hd.flashMode} / ${hd.flashSize}`);
      add('SHA-256 appended', hd.hashAppended ? 'yes' : 'no');
      out.append(dl);
    });
  }

  // ---------- filesystem browser ----------
  async function fsOpen(p) {
    if (p.size > MAX_FS_READ) return toast('This partition is larger than 64 MB; back it up and inspect it offline.', true);
    await flash.run(`Reading ${p.name}`, async () => {
      const image = await readPart(p, `Reading ${p.name}`);
      const out = openPanel(`Files in “${p.name}”`);
      if (p.encrypted) out.append(h('p', { class: 'warnText', text: 'This partition is flagged encrypted; its contents will not be readable here.' }));
      const hint = FS_SUBTYPES.has(p.subtypeName) && p.subtypeName !== 'esphttpd' && p.subtypeName !== 'undefined' ? p.subtypeName : undefined;
      const type = detectFs(image) || hint;
      let fs;
      try {
        if (!type) throw new Error('no LittleFS, SPIFFS or FAT structure found');
        fs = openFs(image, type);
      } catch (e) {
        const blank = image.every((b) => b === 0xff);
        out.append(h('p', { class: 'dim', text: blank ? 'This partition is erased (all 0xFF).' : `Could not open a filesystem: ${e.message}.` }));
        return;
      }
      let entries;
      try { entries = fs.list(); } catch (e) { entries = []; out.append(h('p', { class: 'errText', text: 'Listing failed: ' + e.message })); }
      const files = entries.filter((e) => !e.isDir);
      const used = files.reduce((n, f) => n + f.size, 0);
      out.append(h('p', { class: 'small dim', text: `${fs.type.toUpperCase()} · ${files.length} file(s), ${fmtSize(used)} of data · read-only view` }));
      const warn = h('ul', { class: 'issues' });
      for (const w of fs.warnings.slice(0, 10)) warn.append(h('li', { class: 'warn', text: w }));
      const tbody = h('tbody');
      for (const e of entries) {
        const save = e.isDir ? null : h('button', {
          text: 'Save',
          onclick: () => {
            try { download(e.name || 'file', fs.read(e.path)); } catch (err) { toast(`Could not read ${e.path}: ${err.message}`, true); }
          },
        });
        tbody.append(h('tr', {},
          h('td', { class: 'mono', text: e.path + (e.isDir ? '/' : '') }),
          h('td', { class: 'mono', text: e.isDir ? '' : fmtSize(e.size) }),
          h('td', {}, save)));
      }
      if (!entries.length) tbody.append(h('tr', {}, h('td', { colSpan: 3, class: 'dim', text: 'No files.' })));
      out.append(warn, h('table', { class: 'grid' }, h('thead', {}, h('tr', {}, h('th', { text: 'Path' }), h('th', { text: 'Size' }), h('th'))), tbody));
      out.append(h('div', { class: 'toolbar' }, h('button', {
        text: 'Save partition image', onclick: () => download(`${p.name}-${stamp()}.bin`, image),
      })));
    });
  }

  // ---------- NVS editor ----------
  const bytesToHex = (b) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

  function valueToText(e) {
    if (e.type === 'blob') return bytesToHex(e.value);
    return String(e.value);
  }

  /** Convert an editor row back to an entry; throws with a readable message. */
  function rowToEntry(r) {
    const text = r.value;
    let value;
    if (r.type === 'string') value = text;
    else if (r.type === 'blob') {
      const clean = text.replace(/[\s,:]+/g, '');
      if (clean.length % 2 || /[^0-9a-f]/i.test(clean)) throw new Error(`${r.namespace}/${r.key}: blob must be hex byte pairs`);
      value = Uint8Array.from(clean.match(/../g) || [], (b) => parseInt(b, 16));
    } else {
      if (!/^-?(0x[0-9a-f]+|\d+)$/i.test(text.trim())) throw new Error(`${r.namespace}/${r.key}: “${text}” is not an integer`);
      const big = BigInt(text.trim().replace(/^-/, '')) * (text.trim().startsWith('-') ? -1n : 1n);
      value = r.type.endsWith('64') ? big : Number(big);
    }
    const entry = { namespace: r.namespace, key: r.key, type: r.type, value };
    const problem = validateEntry(entry);
    if (problem) throw new Error(`${r.namespace}/${r.key}: ${problem}`);
    return entry;
  }

  async function nvsOpen(p) {
    await flash.run(`Reading ${p.name}`, async () => {
      const image = await readPart(p, `Reading ${p.name}`);
      const parsed = parseNvs(image);
      const out = openPanel(`NVS in “${p.name}”`);
      const rows = parsed.entries.map((e) => ({ namespace: e.namespace, key: e.key, type: e.type, value: valueToText(e) }));
      const pagesUsed = parsed.pages.filter((pg) => pg.state === 'active' || pg.state === 'full').length;
      out.append(h('p', { class: 'small dim', text: `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'} · ${pagesUsed} of ${parsed.pages.length} pages in use · values may include Wi-Fi passwords` }));
      const warn = h('ul', { class: 'issues' });
      for (const w of parsed.warnings.slice(0, 10)) warn.append(h('li', { class: 'warn', text: w }));
      out.append(warn);
      const tbody = h('tbody');
      const draw = () => {
        clear(tbody);
        rows.forEach((r, i) => {
          const sel = h('select', { onchange: (e) => { r.type = e.target.value; } });
          for (const t of nvsTypes) sel.append(h('option', { value: t, text: t, selected: t === r.type }));
          tbody.append(h('tr', {},
            h('td', {}, h('input', { class: 'mono', value: r.namespace, maxLength: 15, oninput: (e) => { r.namespace = e.target.value; } })),
            h('td', {}, h('input', { class: 'mono', value: r.key, maxLength: 15, oninput: (e) => { r.key = e.target.value; } })),
            h('td', {}, sel),
            h('td', {}, h('input', { class: 'mono', value: r.value, oninput: (e) => { r.value = e.target.value; } })),
            h('td', {}, h('button', { text: '✕', title: 'Delete entry', 'aria-label': `Delete entry ${r.key || r.namespace}`, onclick: () => { rows.splice(i, 1); draw(); } }))));
        });
        if (!rows.length) tbody.append(h('tr', {}, h('td', { colSpan: 5, class: 'dim', text: 'No entries.' })));
      };
      draw();
      out.append(h('table', { class: 'grid' },
        h('thead', {}, h('tr', {}, h('th', { text: 'Namespace' }), h('th', { text: 'Key' }), h('th', { text: 'Type' }), h('th', { text: 'Value (blobs as hex)' }), h('th'))),
        tbody));

      const build = () => generateNvs(rows.map(rowToEntry), p.size);
      const guarded = (fn) => () => { try { fn(); } catch (e) { toast(e.message, true); } };
      const writeBack = async () => {
        let fresh;
        try { fresh = build(); } catch (e) { return toast(e.message, true); }
        const ok = await confirmDialog({
          title: `Rewrite NVS partition “${p.name}”?`,
          text: `The partition is replaced with a freshly built image holding these ${rows.length} entries. The current contents are saved to a file first; nothing is written until that file is saved.`,
          word: 'WRITE', okLabel: 'Write NVS',
        });
        if (!ok) return;
        const beforeName = `${p.name}-before-${stamp()}.bin`;
        let target;
        try { target = await pickSaveFile(beforeName); } catch (_) { return toast('No file chosen for the current contents; nothing was written.', true); }
        await flash.run('Writing NVS', async () => {
          const s = flash.session;
          if (!s) throw new Error('the bootloader session has ended; nothing was written');
          // the table and the session may be newer than this editor: decide again on what is true now
          const problem = nvsTargetProblem(p, fresh.length, s.info.flashSizeBytes, s.partitions || [])
            || nvsWriteBlock(p, { flashEncryption: s.info.flashEncryption, tableWarnings: s.tableWarnings }, parsed);
          if (problem) {
            panel.hidden = true;
            throw new Error(problem);
          }
          // the editor may be older than the flash: only replace what was actually read
          const now = await s.read(p.offset, p.size);
          if (now.length !== image.length || now.some((b, i) => b !== image[i])) {
            panel.hidden = true;
            throw new Error('the partition changed on the device since it was read; nothing was written. Open it again');
          }
          const kept = await saveConfirmed(target, beforeName, image);
          if (!kept.saved) throw new Error('the current contents were not confirmed as saved; nothing was written');
          flash.log(`— NVS “${p.name}” as it was → ${kept.name}`);
          const res = await s.write(fresh, p.offset, { progress: (w, t) => flash.progress(w, t, 'Writing NVS') });
          // the device now holds `fresh`, not what this editor was opened on
          panel.hidden = true;
          flash.log(`✔ NVS “${p.name}” rewritten (${res})`);
          toast(res === 'verified' ? 'NVS written and verified.' : 'NVS written; this chip cannot verify.');
        });
      };
      const noWrite = nvsWriteBlock(p, { flashEncryption: flash.session.info.flashEncryption, tableWarnings: flash.session.tableWarnings }, parsed);
      out.append(h('div', { class: 'toolbar wrap' },
        h('button', { text: 'Add entry', onclick: () => { rows.push({ namespace: rows.at(-1)?.namespace || 'storage', key: '', type: 'u8', value: '0' }); draw(); } }),
        h('button', { text: 'Save current image', onclick: () => download(`${p.name}-${stamp()}.bin`, image) }),
        h('button', { text: 'Save edited image', onclick: guarded(() => download(`${p.name}-edited-${stamp()}.bin`, build())) }),
        h('span', { class: 'grow' }),
        h('button', { text: 'Write to device…', class: 'danger', disabled: !!noWrite, title: noWrite, onclick: writeBack })));
    });
  }

  flash.onChange(() => {
    if (!flash.session) panel.hidden = true;
    renderTable();
  });
  renderTable();
}
