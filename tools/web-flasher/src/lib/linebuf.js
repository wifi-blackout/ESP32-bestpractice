// Console line model: turns a character stream into timestamped lines, keeps a bounded
// history, and is independent of rendering (so capture continues in a background tab).

import { parseAnsiLine, newSgrState } from './ansi.js';

const PLAIN = JSON.stringify(newSgrState());

const IDF_LEVEL = /^([EWIDV]) \(\d+\) /;
const CRASH = /Guru Meditation|abort\(\) was called|Backtrace:|panic'ed|assert failed|Brownout detector|[Ss]tack overflow|Stack canary|Fatal exception|LoadProhibited|StoreProhibited|InstrFetchProhibited|IllegalInstruction|Instruction access fault|Load access fault|Store access fault|rst:0x[0-9a-f]+ \((?:TG\dWDT|RTCWDT|TGWDT|RTC_SW)[A-Z_]*\)|\bMEPC\s*:/;

/**
 * Classify a plain-text line.
 * @param {string} text
 * @returns {'crash'|'e'|'w'|'i'|'d'|'v'|''}
 */
export function classifyLine(text) {
  if (CRASH.test(text)) return 'crash';
  const m = IDF_LEVEL.exec(text);
  return m ? m[1].toLowerCase() : '';
}

export class LineBuffer {
  /**
   * @param {{maxLines?: number, maxLineLength?: number, now?: () => number}} [opts]
   */
  constructor(opts = {}) {
    this.maxLines = opts.maxLines ?? 200000;
    this.maxLineLength = opts.maxLineLength ?? 8192;
    this.now = opts.now ?? (() => Date.now());
    /** @type {Array<object>} */
    this.lines = [];
    this.firstId = 0; // id of lines[0]; ids grow by one per line and never repeat
    this.nextId = 0;
    this.dropped = 0;
    this.errors = 0;
    this.revision = 0; // bumps on every change
    this._open = null; // the unfinished rx line
    this._raw = '';
    this._state = newSgrState();
    this._crPending = false;
  }

  /** @returns {object|null} line with the given id */
  get(id) {
    return this.lines[id - this.firstId] || null;
  }

  clear() {
    this.firstId = this.nextId;
    this.lines = [];
    this.errors = 0;
    this.dropped = 0;
    this._open = null;
    this._raw = '';
    this._crPending = false;
    this.revision++;
  }

  _push(line) {
    line.id = this.nextId++;
    this.lines.push(line);
    if (this.lines.length > this.maxLines) {
      const n = this.lines.length - this.maxLines;
      this.lines.splice(0, n);
      this.firstId += n;
      this.dropped += n;
    }
    this.revision++;
    return line;
  }

  /**
   * Add a complete line that did not come from the device.
   * @param {string} text
   * @param {'sys'|'tx'|'dec'|'hex'} kind
   */
  addLine(text, kind = 'sys') {
    this._closeOpen();
    return this._push({ t: this.now(), kind, text, segs: null, cls: '', open: false });
  }

  _reparseOpen() {
    const line = this._open;
    const r = parseAnsiLine(this._raw, this._state);
    line.text = r.text;
    // a colour set on an earlier line stays in force, so the start state counts too
    line.segs = r.styled || JSON.stringify(this._state) !== PLAIN ? r.segs : null;
    line._end = r.endState;
    line.rev = (line.rev || 0) + 1;
    this.revision++;
  }

  _closeOpen() {
    const line = this._open;
    if (!line) return;
    this._reparseOpen();
    line.open = false;
    line.cls = classifyLine(line.text);
    if (line.cls === 'e' || line.cls === 'crash') this.errors++;
    this._state = line._end;
    delete line._end;
    this._open = null;
    this._raw = '';
  }

  _ensureOpen() {
    if (!this._open) {
      this._open = this._push({ t: this.now(), kind: 'rx', text: '', segs: null, cls: '', open: true });
      this._raw = '';
    }
  }

  /**
   * Feed decoded device text.
   * @param {string} chunk
   */
  feed(chunk) {
    let start = 0;
    const n = chunk.length;
    const take = (end) => {
      if (end > start) {
        this._ensureOpen();
        this._raw += chunk.slice(start, end);
      }
    };
    for (let i = 0; i < n; i++) {
      const c = chunk.charCodeAt(i);
      if (this._crPending) {
        this._crPending = false;
        if (c === 10) { // CR LF
          this._ensureOpen();
          this._closeOpen();
          start = i + 1;
          continue;
        }
        // lone CR: the line is overwritten from its first column
        if (this._open) this._raw = '';
      }
      if (c === 10) {
        take(i);
        this._ensureOpen();
        this._closeOpen();
        start = i + 1;
      } else if (c === 13) {
        take(i);
        this._crPending = true;
        start = i + 1;
      } else if (this._raw.length + (i - start) >= this.maxLineLength) {
        take(i);
        this._closeOpen();
        start = i;
      }
    }
    take(n);
    if (this._open) this._reparseOpen();
  }

  /** Close the unfinished line (e.g. on disconnect). */
  flush() {
    this._crPending = false;
    this._closeOpen();
  }
}
