// Small DOM helpers. Device- and file-controlled text only ever reaches the page through
// textContent or attribute setters here; nothing in this tool assigns innerHTML.

export const $ = (id) => document.getElementById(id);

/**
 * Create an element.
 * @param {string} tag
 * @param {Record<string, unknown>} [props] `class`, `text`, `on<event>` handlers, or element properties
 * @param {...(Node|string|null|undefined)} children
 */
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el) el[k] = v;
    else el.setAttribute(k, v);
  }
  for (const c of children) if (c !== null && c !== undefined) el.append(c);
  return el;
}

export function clear(el) {
  el.textContent = '';
  return el;
}

export const hex = (n, pad = 0) => '0x' + n.toString(16).padStart(pad, '0');

export function fmtSize(n) {
  if (n >= 1048576 && n % 1048576 === 0) return n / 1048576 + ' MB';
  if (n >= 1024) return (n / 1024).toFixed(n % 1024 ? 1 : 0) + ' KB';
  return n + ' B';
}

/** Parse "0x1000" or "4096"; returns null when invalid. */
export function parseNum(text) {
  const s = String(text).trim();
  if (!/^(0x[0-9a-f]+|\d+)$/i.test(s)) return null;
  const n = Number(s);
  return Number.isSafeInteger(n) ? n : null;
}

/** Offer bytes or text as a file download. */
export function download(name, data, type = 'application/octet-stream') {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = h('a', { href: url, download: name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * Ask where to save a file. Call it straight after a click or key press: the browser only
 * shows the dialog while that gesture is fresh, which it no longer is after a long read.
 * @returns {Promise<FileSystemFileHandle|null>} null when this browser has no save dialog
 * @throws {DOMException} AbortError when the user cancels the dialog
 */
export async function pickSaveFile(name) {
  if (typeof globalThis.showSaveFilePicker !== 'function') return null;
  try {
    return await globalThis.showSaveFilePicker({ suggestedName: name });
  } catch (e) {
    if (e?.name === 'AbortError') throw e;
    return null; // dialog not allowed here: fall back to a download
  }
}

/**
 * Save bytes and find out whether they were saved. With a handle from pickSaveFile() the
 * file is written and checked. Without one the bytes go out as a download, which the page
 * cannot follow, so the user is asked.
 * @param {FileSystemFileHandle|null} handle
 * @returns {Promise<{saved: boolean, name: string}>}
 */
export async function saveConfirmed(handle, name, data) {
  if (handle) {
    const w = await handle.createWritable();
    try {
      await w.write(data);
      await w.close();
    } catch (e) {
      try { await w.abort(); } catch (_) { /* already closed */ }
      throw new Error(`could not save ${handle.name}: ${e.message}`);
    }
    const size = (await handle.getFile()).size;
    if (size !== data.length) throw new Error(`${handle.name} was saved with ${size} bytes instead of ${data.length}`);
    return { saved: true, name: handle.name };
  }
  download(name, data);
  const saved = await confirmDialog({
    title: 'Is the backup saved?',
    text: `${name} was handed to the browser as a download. This page cannot see whether the browser kept it: look in your downloads folder before you continue.`,
    okLabel: 'It is saved',
  });
  return { saved, name };
}

export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

let toastTimer = 0;
export function toast(text, isError = false) {
  const el = $('toast');
  el.textContent = text;
  el.className = 'toast' + (isError ? ' err' : '');
  el.setAttribute('role', isError ? 'alert' : 'status');
  el.setAttribute('aria-live', isError ? 'assertive' : 'polite');
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, isError ? 8000 : 3500);
}

/**
 * Modal confirmation. With `word`, the user must type it.
 * @returns {Promise<boolean>}
 */
export function confirmDialog({ title, text, word = '', okLabel = 'Continue' }) {
  const dlg = $('dlg');
  $('dlgTitle').textContent = title;
  $('dlgText').textContent = text;
  $('dlgTypeWrap').hidden = !word;
  $('dlgWord').textContent = word;
  const input = $('dlgInput');
  const ok = $('dlgOk');
  input.value = '';
  ok.textContent = okLabel;
  ok.disabled = !!word;
  input.oninput = () => { ok.disabled = input.value.trim() !== word; };
  return new Promise((resolve) => {
    dlg.onclose = () => resolve(dlg.returnValue === 'ok');
    dlg.returnValue = 'cancel';
    dlg.showModal();
    // The form's first submit button is Cancel, so Enter would cancel by default. Focus
    // Continue when there is nothing to type; when a word is required, Enter confirms only
    // once the word matches (and never falls through to Cancel).
    if (word) input.focus();
    else ok.focus();
    input.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      if (!ok.disabled) {
        dlg.returnValue = 'ok';
        dlg.close();
      }
    };
  });
}

/** localStorage that never throws. */
export const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem('ewf.' + key);
      return v === null ? fallback : JSON.parse(v);
    } catch (_) {
      return fallback;
    }
  },
  set(key, value) {
    try { localStorage.setItem('ewf.' + key, JSON.stringify(value)); } catch (_) { /* storage unavailable */ }
  },
};

/** Keep the screen awake during a long operation. */
export async function withWakeLock(fn) {
  let lock = null;
  try { lock = await navigator.wakeLock?.request('screen'); } catch (_) { /* not available */ }
  try { return await fn(); } finally { try { await lock?.release(); } catch (_) { /* released */ } }
}
