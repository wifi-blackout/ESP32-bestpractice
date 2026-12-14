// ANSI SGR parser for serial logs. Produces plain-text segments with style state;
// every other escape sequence (cursor moves, OSC, ...) is removed.

const ESC = '\x1b';

/** @returns {{fg:string|null,bg:string|null,bold:boolean,dim:boolean,italic:boolean,underline:boolean,inverse:boolean}} */
export function newSgrState() {
  return { fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, inverse: false };
}

const cube = [0, 95, 135, 175, 215, 255];

function color256(n) {
  if (n < 16) return 'c' + n;
  if (n < 232) {
    n -= 16;
    return `rgb(${cube[Math.floor(n / 36)]},${cube[Math.floor(n / 6) % 6]},${cube[n % 6]})`;
  }
  const g = 8 + (n - 232) * 10;
  return `rgb(${g},${g},${g})`;
}

function applySgr(state, params) {
  if (!params.length) params = [0];
  for (let i = 0; i < params.length; i++) {
    const p = params[i];
    if (p === 0) Object.assign(state, newSgrState());
    else if (p === 1) state.bold = true;
    else if (p === 2) state.dim = true;
    else if (p === 3) state.italic = true;
    else if (p === 4) state.underline = true;
    else if (p === 7) state.inverse = true;
    else if (p === 22) state.bold = state.dim = false;
    else if (p === 23) state.italic = false;
    else if (p === 24) state.underline = false;
    else if (p === 27) state.inverse = false;
    else if (p >= 30 && p <= 37) state.fg = 'c' + (p - 30);
    else if (p >= 90 && p <= 97) state.fg = 'c' + (p - 90 + 8);
    else if (p === 39) state.fg = null;
    else if (p >= 40 && p <= 47) state.bg = 'c' + (p - 40);
    else if (p >= 100 && p <= 107) state.bg = 'c' + (p - 100 + 8);
    else if (p === 49) state.bg = null;
    else if (p === 38 || p === 48) {
      let value = null;
      if (params[i + 1] === 5 && i + 2 < params.length) {
        value = color256(params[i + 2] & 255);
        i += 2;
      } else if (params[i + 1] === 2 && i + 4 < params.length) {
        value = `rgb(${params[i + 2] & 255},${params[i + 3] & 255},${params[i + 4] & 255})`;
        i += 4;
      } else {
        break; // malformed extended colour: ignore the rest
      }
      if (p === 38) state.fg = value;
      else state.bg = value;
    }
  }
}

/**
 * Parse one line of raw text.
 * @param {string} raw text that may contain escape sequences
 * @param {ReturnType<typeof newSgrState>} startState style in force at the start of the line (not modified)
 * @returns {{segs: Array<{text:string, style:ReturnType<typeof newSgrState>}>, text: string,
 *   endState: ReturnType<typeof newSgrState>, styled: boolean}}
 *   `text` is the plain text; an unfinished trailing escape sequence is left out until it completes.
 */
export function parseAnsiLine(raw, startState) {
  const state = { ...startState };
  const segs = [];
  let text = '';
  let styled = false;
  let buf = '';
  const flush = () => {
    if (!buf) return;
    segs.push({ text: buf, style: { ...state } });
    text += buf;
    buf = '';
  };
  let i = 0;
  const n = raw.length;
  while (i < n) {
    const ch = raw[i];
    if (ch !== ESC) {
      const code = raw.charCodeAt(i);
      // keep tab; drop other C0 controls (bell, backspace, ...) so they cannot disturb the layout
      if (code >= 0x20 || code === 0x09) buf += ch;
      i++;
      continue;
    }
    if (i + 1 >= n) break; // incomplete
    const next = raw[i + 1];
    if (next === '[') {
      let j = i + 2;
      while (j < n && raw.charCodeAt(j) >= 0x20 && raw.charCodeAt(j) <= 0x3f) j++;
      if (j >= n) break; // incomplete CSI
      if (raw[j] === 'm') {
        flush();
        const body = raw.slice(i + 2, j);
        applySgr(state, body === '' ? [] : body.split(/[;:]/).map((s) => parseInt(s, 10) || 0));
        styled = true;
      }
      i = j + 1;
    } else if (next === ']') {
      // OSC: ends with BEL or ESC backslash
      let j = i + 2;
      let end = -1;
      for (; j < n; j++) {
        if (raw[j] === '\x07') { end = j + 1; break; }
        if (raw[j] === ESC && raw[j + 1] === '\\') { end = j + 2; break; }
      }
      if (end < 0) break;
      i = end;
    } else {
      i += 2; // two-character escape
    }
  }
  flush();
  return { segs, text, endState: state, styled };
}

/**
 * True when a style is the default one.
 * @param {ReturnType<typeof newSgrState>} s
 */
export function isPlain(s) {
  return !s.fg && !s.bg && !s.bold && !s.dim && !s.italic && !s.underline && !s.inverse;
}
