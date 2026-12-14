// Console tab: log view, send box, reset controls, plotter and crash decoding.

import { $, h, clear, download, stamp, toast, store } from './dom.js';
import { LineBuffer } from './lib/linebuf.js';
import { parsePlotLine, PlotData } from './lib/plotparse.js';
import { ElfDebug } from './lib/elf.js';
import { decodeCrash } from './lib/backtrace.js';

const DOM_MAX = 5000;
const PLOT_COLORS = ['#58a6ff', '#3fb950', '#e3b341', '#ff7b72', '#bc8cff', '#39c5cf', '#ffa657', '#c9d1d9'];
const ENDINGS = { crlf: '\r\n', lf: '\n', cr: '\r', none: '' };

export function initConsole(port) {
  const buf = new LineBuffer();
  const plot = new PlotData(2000);
  const logEl = $('log');
  let decoder = new TextDecoder('utf-8');
  let held = false; // view frozen (Pause or scrolled up)
  let userPaused = false;
  let rendered = 0; // next line id to render
  let openEl = null, openId = -1, openRev = -1;
  let filterFn = null;
  let lastBadFilter = '';
  let viewDirty = true; // full re-render needed
  let raf = 0;
  let hexMode = false, hexOffset = 0;
  let plotOn = false, plotRev = -1, plotFed = 0;
  let elf = null;
  let decodeTimer = 0, decodedTo = -1;
  let garbage = 0, sampled = 0, hinted = false;
  // Kept for this page load only: what is typed to a device can include passwords.
  const history = [];
  try { localStorage.removeItem('ewf.history'); } catch (_) { /* storage unavailable */ }
  let histPos = history.length;

  // ---------- rendering ----------
  const fmtTime = (t) => {
    const d = new Date(t);
    const p = (n, w = 2) => String(n).padStart(w, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)}`;
  };

  function fill(el, line) {
    el.textContent = '';
    el.className = 'l ' + line.kind + (line.cls ? ' ' + line.cls : '');
    el.append(h('span', { class: 'ts', text: fmtTime(line.t) }));
    if (!line.segs) {
      el.append(line.text || (line.open ? '' : '​'));
      return;
    }
    for (const seg of line.segs) {
      const st = seg.style;
      let fg = st.fg, bg = st.bg;
      if (st.inverse) [fg, bg] = [bg || 'c0', fg || 'c7'];
      if (!fg && !bg && !st.bold && !st.dim && !st.italic && !st.underline) {
        el.append(seg.text);
        continue;
      }
      const span = h('span', { text: seg.text });
      const cls = [];
      if (fg) { if (fg[0] === 'c') cls.push('f' + fg.slice(1)); else span.style.color = fg; }
      if (bg) { if (bg[0] === 'c') cls.push('g' + bg.slice(1)); else span.style.backgroundColor = bg; }
      if (st.bold) cls.push('sb');
      if (st.dim) cls.push('sd');
      if (st.italic) cls.push('si');
      if (st.underline) cls.push('su');
      span.className = cls.join(' ');
      el.append(span);
    }
  }

  const matches = (line) => !filterFn || filterFn(line);
  const atBottom = () => logEl.scrollTop + logEl.clientHeight >= logEl.scrollHeight - 24;

  function renderAll() {
    const picked = [];
    for (let i = buf.lines.length - 1; i >= 0 && picked.length < DOM_MAX; i--) {
      const line = buf.lines[i];
      if (line.open && filterFn) continue;
      if (matches(line)) picked.push(line);
    }
    picked.reverse();
    const frag = document.createDocumentFragment();
    openEl = null;
    for (const line of picked) {
      const el = h('div');
      fill(el, line);
      frag.append(el);
      if (line.open) { openEl = el; openId = line.id; openRev = line.rev; }
    }
    clear(logEl).append(frag);
    const last = buf.lines[buf.lines.length - 1];
    rendered = last && last.open && filterFn ? last.id : buf.nextId;
    logEl.scrollTop = logEl.scrollHeight;
    viewDirty = false;
  }

  function renderNew() {
    if (rendered < buf.firstId || buf.nextId - rendered > DOM_MAX) return renderAll();
    if (openEl) {
      const line = buf.get(openId);
      if (!line) openEl = null;
      else if (line.rev !== openRev || !line.open) {
        fill(openEl, line);
        openRev = line.rev;
        if (!line.open) openEl = null;
      }
    }
    const frag = document.createDocumentFragment();
    for (; rendered < buf.nextId; rendered++) {
      const line = buf.get(rendered);
      if (line.open && filterFn) break; // decide when it is complete
      if (!matches(line)) continue;
      const el = h('div');
      fill(el, line);
      frag.append(el);
      if (line.open) { openEl = el; openId = line.id; openRev = line.rev; }
    }
    logEl.append(frag);
    let extra = logEl.childElementCount - DOM_MAX;
    while (extra-- > 0) logEl.firstChild.remove();
    logEl.scrollTop = logEl.scrollHeight;
  }

  function updateStats() {
    const n = buf.nextId - buf.firstId;
    let s = `${n.toLocaleString()} lines`;
    if (buf.dropped) s += ` (${buf.dropped.toLocaleString()} oldest dropped)`;
    if (buf.errors) s += ` · ${buf.errors} error${buf.errors > 1 ? 's' : ''}`;
    $('conStats').textContent = s;
    $('conStats').className = buf.errors ? 'errText' : 'dim';
    const jump = $('jump');
    const behind = buf.nextId - rendered;
    jump.hidden = !held;
    if (held) jump.textContent = behind > 0 ? `${behind.toLocaleString()} new lines · jump to latest` : 'View paused · jump to latest';
  }

  function frame() {
    raf = 0;
    if (viewDirty && (!held || forceView)) renderAll();
    else if (!held) renderNew();
    forceView = false;
    updateStats();
    if (plotOn && plotRev !== plot.revision) drawPlot();
  }

  let forceView = false; // Clear and filter changes redraw even while the view is held
  const schedule = () => { if (!raf) raf = requestAnimationFrame(frame); };

  function setHeld(on) {
    if (held === on) return;
    held = on;
    schedule();
  }

  logEl.addEventListener('scroll', () => {
    if (userPaused) return;
    if (!held && !atBottom()) setHeld(true);
    else if (held && atBottom()) setHeld(false);
  }, { passive: true });

  $('jump').addEventListener('click', () => {
    userPaused = false;
    $('btnPause').classList.remove('on');
    $('btnPause').textContent = 'Pause';
    held = false;
    viewDirty = true;
    schedule();
  });

  $('btnPause').addEventListener('click', () => {
    userPaused = !userPaused;
    $('btnPause').classList.toggle('on', userPaused);
    $('btnPause').textContent = userPaused ? 'Resume' : 'Pause';
    held = userPaused;
    if (!held) viewDirty = true;
    schedule();
  });

  $('btnClear').addEventListener('click', () => {
    buf.clear();
    decodedTo = -1;
    plotFed = buf.nextId;
    viewDirty = true;
    forceView = true;
    schedule();
  });

  // ---------- filter and view options ----------
  function buildFilter() {
    const text = $('filter').value.trim();
    const onlyErr = $('onlyErr').checked;
    const input = $('filter');
    let test = null;
    const m = /^\/(.+)\/([a-z]*)$/.exec(text);
    input.setCustomValidity('');
    input.removeAttribute('aria-invalid');
    input.removeAttribute('title');
    if (m) {
      try {
        const re = new RegExp(m[1], m[2].replace(/[gy]/g, ''));
        test = (s) => re.test(s);
      } catch (e) {
        // Say why the filter is not applied instead of silently showing everything.
        input.setCustomValidity('Invalid regular expression');
        input.setAttribute('aria-invalid', 'true');
        input.title = `Invalid regular expression: ${e.message}`;
        if (text !== lastBadFilter) toast(`Invalid regular expression: ${e.message}`, true);
        lastBadFilter = text;
      }
    } else if (text) {
      const needle = text.toLowerCase();
      test = (s) => s.toLowerCase().includes(needle);
    }
    if (!input.hasAttribute('aria-invalid')) lastBadFilter = '';
    filterFn = !test && !onlyErr ? null
      : (line) => (!onlyErr || line.cls === 'e' || line.cls === 'crash' || line.kind === 'dec') && (!test || test(line.text));
    viewDirty = true;
    forceView = true;
    schedule();
  }
  $('filter').addEventListener('input', buildFilter);
  $('onlyErr').addEventListener('change', buildFilter);

  const optTs = $('optTs');
  optTs.checked = store.get('ts', false);
  logEl.classList.toggle('showts', optTs.checked);
  optTs.addEventListener('change', () => {
    store.set('ts', optTs.checked);
    logEl.classList.toggle('showts', optTs.checked);
  });

  $('optHex').addEventListener('change', (e) => {
    buf.flush();
    hexMode = e.target.checked;
    hexOffset = 0;
    decoder = new TextDecoder('utf-8');
  });

  // ---------- incoming data ----------
  function hexDump(bytes) {
    for (let o = 0; o < bytes.length; o += 16) {
      const row = bytes.subarray(o, o + 16);
      const hx = Array.from(row, (b) => b.toString(16).padStart(2, '0')).join(' ');
      const asc = Array.from(row, (b) => (b >= 0x20 && b < 0x7f ? String.fromCharCode(b) : '.')).join('');
      buf.addLine(`${(hexOffset + o).toString(16).padStart(8, '0')}  ${hx.padEnd(47)}  ${asc}`, 'hex');
    }
    hexOffset += bytes.length;
  }

  function watchGarbage(text) {
    if (hinted) return;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 0xfffd || (c < 0x20 && c !== 10 && c !== 13 && c !== 9 && c !== 27)) garbage++;
    }
    sampled += text.length;
    if (sampled < 200) return;
    if (garbage / sampled > 0.2) {
      hinted = true;
      const hint = $('hint');
      hint.textContent = 'Output looks garbled. Wrong baud rate? Many boards log at 115200; ESP8266 and some ROM boot messages use 74880.';
      hint.hidden = false;
    }
    garbage = sampled = 0;
  }

  function afterLines() {
    // plot and crash detection work on completed lines only
    for (let id = Math.max(plotFed, buf.firstId); id < buf.nextId; id++) {
      const line = buf.get(id);
      if (line.open) break;
      plotFed = id + 1;
      if (line.kind !== 'rx') continue;
      if (plotOn) {
        const pts = parsePlotLine(line.text);
        if (pts) plot.push(pts);
      }
      if (line.cls === 'crash' && elf) {
        clearTimeout(decodeTimer);
        decodeTimer = setTimeout(() => runDecode(false), 600);
      }
    }
  }

  port.addEventListener('data', (e) => {
    const bytes = e.detail;
    if (hexMode) hexDump(bytes);
    else {
      const text = decoder.decode(bytes, { stream: true });
      watchGarbage(text);
      buf.feed(text);
    }
    afterLines();
    schedule();
  });

  port.addEventListener('note', (e) => { buf.addLine(`--- ${e.detail} ---`); schedule(); });

  // rendering stops in a hidden tab; capture does not. Catch up when the tab returns.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) schedule(); });

  // ---------- connection controls ----------
  const baudEl = $('baud');
  baudEl.value = store.get('baud', 115200);
  const readBaud = () => {
    const n = Number(baudEl.value);
    return Number.isInteger(n) && n >= 300 && n <= 5000000 ? n : null;
  };

  async function connect() {
    const baud = readBaud();
    if (!baud) return toast('Baud rate must be a number between 300 and 5,000,000.', true);
    try {
      await port.openConsole(baud);
      store.set('baud', baud);
      resetGarbage();
      buf.addLine(`--- connected at ${baud} baud; press Reset if nothing appears ---`);
    } catch (e) {
      buf.addLine(`--- could not open the port: ${e.message} (is another program using it?) ---`);
    }
    schedule();
  }

  function resetGarbage() {
    garbage = sampled = 0;
    hinted = false;
    $('hint').hidden = true;
  }

  $('conToggle').addEventListener('click', async () => {
    if (port.state === 'console') {
      await port.closeConsole();
      buf.flush();
      buf.addLine('--- disconnected ---');
      schedule();
    } else {
      await connect();
    }
  });

  baudEl.addEventListener('change', async () => {
    const baud = readBaud();
    if (!baud) return toast('Baud rate must be a number between 300 and 5,000,000.', true);
    store.set('baud', baud);
    if (port.state !== 'console') { port.baud = baud; return; }
    try {
      await port.setBaud(baud);
      resetGarbage();
      buf.addLine(`--- baud rate changed to ${baud} ---`);
    } catch (e) {
      buf.addLine(`--- could not change baud rate: ${e.message} ---`);
    }
    schedule();
  });

  const guard = (label, fn) => async () => {
    try { await fn(); } catch (e) { buf.addLine(`--- ${label} failed: ${e.message} ---`); schedule(); }
  };
  $('btnReset').addEventListener('click', guard('reset', async () => {
    await port.resetToRun();
    buf.addLine('--- reset ---');
    schedule();
  }));
  $('btnBoot').addEventListener('click', guard('bootloader entry', async () => {
    await port.resetToBootloader();
    buf.addLine('--- reset into bootloader (expect "waiting for download") ---');
    schedule();
  }));
  $('sigDtr').addEventListener('change', guard('DTR', () => port.setSignals({ dtr: $('sigDtr').checked })));
  $('sigRts').addEventListener('change', guard('RTS', () => port.setSignals({ rts: $('sigRts').checked })));
  port.addEventListener('signals', () => {
    $('sigDtr').checked = port.dtr;
    $('sigRts').checked = port.rts;
  });

  // ---------- sending ----------
  const sendText = $('sendText');
  const ending = $('ending');
  ending.value = store.get('ending', 'crlf');
  ending.addEventListener('change', () => store.set('ending', ending.value));

  function parseHexBytes(text) {
    const clean = text.replace(/0x/gi, '').replace(/[\s,:]+/g, '');
    if (!clean || clean.length % 2 || /[^0-9a-f]/i.test(clean)) return null;
    return Uint8Array.from(clean.match(/../g), (b) => parseInt(b, 16));
  }

  async function send(bytes, shown) {
    try {
      await port.write(bytes);
      if ($('echo').checked) { buf.addLine(shown, 'tx'); schedule(); }
    } catch (e) {
      buf.addLine(`--- send failed: ${e.message} ---`);
      schedule();
    }
  }

  $('sendForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = sendText.value;
    let bytes;
    if ($('sendHex').checked) {
      bytes = parseHexBytes(text);
      if (!bytes) return toast('Hex input must be pairs of hex digits, e.g. 1b 5b 41.', true);
    } else {
      bytes = new TextEncoder().encode(text + ENDINGS[ending.value]);
    }
    if (text && history[history.length - 1] !== text) {
      history.push(text);
      if (history.length > 100) history.shift();
    }
    histPos = history.length;
    sendText.value = '';
    if (bytes.length) await send(bytes, '> ' + text);
  });

  sendText.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    histPos = Math.max(0, Math.min(history.length, histPos + (e.key === 'ArrowUp' ? -1 : 1)));
    sendText.value = history[histPos] ?? '';
  });

  $('sendCtrlC').addEventListener('click', () => send(Uint8Array.of(3), '> ^C'));

  // ---------- export ----------
  function allText(withTime) {
    const out = [];
    for (const l of buf.lines) out.push(withTime ? `${new Date(l.t).toISOString()} ${l.text}` : l.text);
    return out.join('\n') + '\n';
  }
  $('saveTxt').addEventListener('click', () => download(`serial-${stamp()}.txt`, allText($('optTs').checked), 'text/plain'));
  // Spreadsheets evaluate a cell that starts with =, +, -, @, tab or CR as a formula, even
  // when the CSV field is quoted. A leading apostrophe keeps log text as text.
  const csvCell = (s) => (/^[=+\-@\t\r]/.test(s) ? "'" : '') + s;
  const q = (s) => '"' + csvCell(s).replace(/"/g, '""') + '"';
  $('saveCsv').addEventListener('click', () => {
    const rows = ['time,kind,level,text'];
    for (const l of buf.lines) rows.push(`${new Date(l.t).toISOString()},${l.kind},${l.cls},${q(l.text)}`);
    download(`serial-${stamp()}.csv`, rows.join('\r\n') + '\r\n', 'text/csv');
  });

  // ---------- plot ----------
  const canvas = $('plot');
  function drawPlot() {
    plotRev = plot.revision;
    const dpr = window.devicePixelRatio || 1;
    const w = canvas.clientWidth, hgt = canvas.clientHeight;
    if (canvas.width !== w * dpr || canvas.height !== hgt * dpr) { canvas.width = w * dpr; canvas.height = hgt * dpr; }
    const g = canvas.getContext('2d');
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, hgt);
    const names = [...plot.series.keys()];
    const data = names.map((n) => plot.values(n));
    let min = Infinity, max = -Infinity;
    for (const arr of data) for (const v of arr) if (!Number.isNaN(v)) { if (v < min) min = v; if (v > max) max = v; }
    const legend = clear($('plotLegend'));
    if (!Number.isFinite(min)) {
      g.fillStyle = '#8b93a1';
      g.font = '13px sans-serif';
      g.fillText('Waiting for numeric lines such as "21.5 40" or "temp:21.5,hum:40"', 16, 30);
      return;
    }
    if (min === max) { min -= 1; max += 1; }
    const pad = (max - min) * 0.06;
    min -= pad; max += pad;
    const L = 64, R = 10, T = 8, B = 8;
    const n = data[0].length;
    const x = (i) => L + (n > 1 ? (i * (w - L - R)) / (n - 1) : 0);
    const y = (v) => T + ((max - v) * (hgt - T - B)) / (max - min);
    g.strokeStyle = '#2c313a';
    g.fillStyle = '#8b93a1';
    g.font = '11px ui-monospace, monospace';
    g.lineWidth = 1;
    for (let k = 0; k <= 4; k++) {
      const v = min + ((max - min) * k) / 4;
      const yy = Math.round(y(v)) + 0.5;
      g.beginPath(); g.moveTo(L, yy); g.lineTo(w - R, yy); g.stroke();
      g.fillText(Number(v.toPrecision(5)).toString(), 4, yy + 4);
    }
    data.forEach((arr, si) => {
      const color = PLOT_COLORS[si % PLOT_COLORS.length];
      g.strokeStyle = color;
      g.lineWidth = 1.5;
      g.beginPath();
      let pen = false;
      for (let i = 0; i < arr.length; i++) {
        if (Number.isNaN(arr[i])) { pen = false; continue; }
        if (pen) g.lineTo(x(i), y(arr[i])); else { g.moveTo(x(i), y(arr[i])); pen = true; }
      }
      g.stroke();
      let last = NaN;
      for (let i = arr.length - 1; i >= 0 && Number.isNaN(last); i--) last = arr[i];
      const dot = h('i');
      dot.style.background = color;
      legend.append(h('span', {}, dot, `${names[si]} ${Number.isNaN(last) ? '' : Number(last.toPrecision(6))}`));
    });
  }

  $('optPlot').addEventListener('change', (e) => {
    plotOn = e.target.checked;
    $('plotWrap').hidden = !plotOn;
    plotFed = buf.nextId;
    plotRev = -1;
    schedule();
  });
  $('plotPoints').addEventListener('change', (e) => { plot.setCapacity(Number(e.target.value)); plotRev = -1; schedule(); });
  $('plotClear').addEventListener('click', () => { plot.clear(); plotRev = -1; schedule(); });
  $('plotCsv').addEventListener('click', () => {
    const names = [...plot.series.keys()];
    const cols = names.map((n) => plot.values(n));
    const rows = [names.map(q).join(',')];
    for (let i = 0; i < (cols[0]?.length ?? 0); i++) rows.push(cols.map((c) => (Number.isNaN(c[i]) ? '' : c[i])).join(','));
    download(`plot-${stamp()}.csv`, rows.join('\r\n') + '\r\n', 'text/csv');
  });
  new ResizeObserver(() => { plotRev = -1; schedule(); }).observe(canvas);

  // ---------- crash decoding ----------
  function runDecode(manual) {
    if (!elf) return;
    const from = manual ? Math.max(buf.firstId, buf.nextId - 400) : Math.max(buf.firstId, decodedTo + 1, buf.nextId - 400);
    const text = [];
    for (let id = from; id < buf.nextId; id++) {
      const l = buf.get(id);
      if (l.kind === 'rx') text.push(l.text);
    }
    decodedTo = buf.nextId - 1;
    let frames;
    try { frames = decodeCrash(text.join('\n'), elf); } catch (e) { frames = []; buf.addLine(`--- crash decode failed: ${e.message} ---`); }
    if (!frames.length) {
      if (manual) buf.addLine('--- no decodable code addresses in the last 400 lines (does the ELF match the running build?) ---');
    } else {
      buf.addLine('--- decoded with ' + elf.fileName + ' ---', 'dec');
      for (const f of frames) {
        const where = f.file ? ` at ${f.file}${f.line ? ':' + f.line : ''}` : '';
        buf.addLine(`  ${f.label.padEnd(13)} 0x${f.addr.toString(16).padStart(8, '0')}  ${f.fn || '??'}${where}`, 'dec');
      }
    }
    schedule();
  }

  $('elfPick').addEventListener('click', () => $('elfFile').click());
  $('elfFile').addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    try {
      const loaded = ElfDebug.load(new Uint8Array(await file.arrayBuffer()));
      loaded.fileName = file.name;
      elf = loaded;
      const parts = [loaded.arch];
      if (!loaded.hasSymbols) parts.push('no symbols');
      if (!loaded.hasLineInfo) parts.push('no line info');
      $('elfName').textContent = `${file.name} (${parts.join(', ')})`;
      $('elfDecode').disabled = false;
    } catch (err) {
      toast('Could not read that ELF: ' + err.message, true);
    }
  });
  $('elfDecode').addEventListener('click', () => runDecode(true));

  // ---------- state ----------
  port.addEventListener('state', () => {
    const s = port.state;
    const on = s === 'console';
    $('conToggle').disabled = s === 'none' || s === 'busy';
    $('conToggle').textContent = on ? 'Disconnect' : 'Connect';
    for (const id of ['btnReset', 'btnBoot', 'sigDtr', 'sigRts', 'sendText', 'sendBtn', 'sendCtrlC']) $(id).disabled = !on;
    if (s === 'lost') { buf.flush(); schedule(); }
    if (on) { decoder = new TextDecoder('utf-8'); hexOffset = 0; }
  });

  buf.addLine('--- choose a port, then Connect ---');
  schedule();

  return {
    connect,
    note(text) { buf.addLine(`--- ${text} ---`); schedule(); },
  };
}
