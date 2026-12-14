// Optional firmware catalog: a folder with catalog.json and the binaries it names.
//
// {
//   "name": "My boards",
//   "boards":   [{ "id": "devkit", "name": "ESP32 DevKit", "chips": ["ESP32"], "notes": "Hold BOOT if it does not connect." }],
//   "firmware": [{ "id": "blink", "name": "Blink", "version": "1.0",
//                  "builds": [{ "board": "devkit", "eraseAll": false,
//                               "parts": [{ "path": "blink/bootloader.bin", "offset": "0x1000", "sha256": "<64 hex>" }] }] }]
// }
// Every part needs a SHA-256, and it is checked before anything is written.

const SHA_RE = /^[0-9a-f]{64}$/;

function parseOffset(v) {
  if (typeof v === 'number' && Number.isInteger(v) && v >= 0) return v;
  if (typeof v === 'string' && /^(0x[0-9a-f]+|\d+)$/i.test(v.trim())) return Number(v.trim());
  return null;
}

/** True for a relative path that stays inside the catalog folder. */
export function isSafeRelativePath(p) {
  if (typeof p !== 'string' || !p || p.length > 512) return false;
  if (p.includes('%') || /[?#]/.test(p)) return false; // no encoded dot segments, queries or fragments
  if (/^[a-z][a-z0-9+.-]*:/i.test(p) || p.startsWith('/') || p.startsWith('\\') || p.includes('\\')) return false;
  return p.split('/').every((seg) => seg && seg !== '.' && seg !== '..');
}

/**
 * Validate and normalise a catalog object.
 * @param {unknown} raw parsed catalog.json
 * @returns {{catalog: null | {name:string, boards:Array<object>, firmware:Array<object>}, errors: string[]}}
 */
export function validateCatalog(raw) {
  const errors = [];
  const str = (v, max = 200) => (typeof v === 'string' ? v.slice(0, max) : '');
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { catalog: null, errors: ['catalog.json must be an object.'] };
  const boards = [];
  const ids = new Set();
  for (const [i, b] of (Array.isArray(raw.boards) ? raw.boards : []).entries()) {
    const id = str(b?.id, 64);
    const chips = Array.isArray(b?.chips) ? b.chips.filter((c) => typeof c === 'string') : [];
    if (!id || ids.has(id)) { errors.push(`boards[${i}]: missing or duplicate id.`); continue; }
    if (!chips.length) { errors.push(`boards[${i}] "${id}": "chips" must list at least one chip name.`); continue; }
    ids.add(id);
    boards.push({ id, name: str(b.name) || id, chips, notes: str(b.notes, 1000) });
  }
  const firmware = [];
  for (const [i, f] of (Array.isArray(raw.firmware) ? raw.firmware : []).entries()) {
    const id = str(f?.id, 64);
    if (!id) { errors.push(`firmware[${i}]: missing id.`); continue; }
    const builds = [];
    for (const [j, b] of (Array.isArray(f.builds) ? f.builds : []).entries()) {
      const where = `firmware "${id}" build ${j}`;
      if (!ids.has(b?.board)) { errors.push(`${where}: unknown board "${str(b?.board, 64)}".`); continue; }
      const parts = [];
      let ok = Array.isArray(b.parts) && b.parts.length > 0;
      for (const p of ok ? b.parts : []) {
        const offset = parseOffset(p?.offset);
        const sha256 = str(p?.sha256, 64).toLowerCase();
        if (!isSafeRelativePath(p?.path)) { errors.push(`${where}: unsafe or missing path.`); ok = false; }
        else if (offset === null) { errors.push(`${where}: bad offset for ${p.path}.`); ok = false; }
        else if (!SHA_RE.test(sha256)) { errors.push(`${where}: ${p.path} needs a 64-digit sha256.`); ok = false; }
        else parts.push({ path: p.path, offset, sha256 });
      }
      if (ok) builds.push({ board: b.board, eraseAll: b.eraseAll === true, parts });
      else if (!Array.isArray(b?.parts) || !b.parts.length) errors.push(`${where}: no parts.`);
    }
    if (builds.length) firmware.push({ id, name: str(f.name) || id, version: str(f.version, 64), builds });
  }
  if (!boards.length) errors.push('No valid boards.');
  if (!firmware.length) errors.push('No valid firmware builds.');
  const catalog = boards.length && firmware.length ? { name: str(raw.name) || 'Catalog', boards, firmware } : null;
  return { catalog, errors };
}

/**
 * Hex SHA-256 of a buffer.
 * @param {Uint8Array} data
 * @returns {Promise<string>}
 */
export async function sha256Hex(data) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('');
}
