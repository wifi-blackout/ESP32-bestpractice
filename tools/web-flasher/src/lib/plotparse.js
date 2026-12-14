// Parse a log line as plot data. Accepts the Arduino serial-plotter conventions:
//   "1.5 2 3"   "1.5,2,3"   "1.5\t2"   "temp:21.5,hum:40"   "temp=21.5 hum=40"
// A line is plot data only when every token is a number or a label+number pair,
// so ordinary log text is never plotted.

const NUM = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/;
const LABEL = /^[A-Za-z_][\w.\-\[\]]{0,31}$/;

/**
 * @param {string} line plain text of one line
 * @returns {null | Array<{label: string|null, value: number}>}
 */
export function parsePlotLine(line) {
  const s = line.trim();
  if (!s || s.length > 512) return null;
  const tokens = s.replace(/\s*([:=])\s*/g, '$1').split(/[,;\s]+/).filter(Boolean);
  if (!tokens.length || tokens.length > 32) return null;
  const out = [];
  for (const tok of tokens) {
    if (NUM.test(tok)) {
      out.push({ label: null, value: Number(tok) });
      continue;
    }
    const m = /^([^:=]+)[:=]([^:=]+)$/.exec(tok);
    if (!m || !LABEL.test(m[1]) || !NUM.test(m[2])) return null;
    out.push({ label: m[1], value: Number(m[2]) });
  }
  return out.every((p) => Number.isFinite(p.value)) ? out : null;
}

/** Bounded multi-series store for the plotter. */
export class PlotData {
  /** @param {number} capacity points kept per series */
  constructor(capacity = 2000) {
    this.capacity = capacity;
    this.clear();
  }

  clear() {
    /** @type {Map<string, Float64Array>} */
    this.series = new Map();
    this.count = 0; // samples seen
    this.revision = 0;
  }

  setCapacity(n) {
    this.capacity = n;
    this.clear();
  }

  /**
   * Add one sample row.
   * @param {Array<{label: string|null, value: number}>} points
   */
  push(points) {
    const slot = this.count % this.capacity;
    const seen = new Set();
    points.forEach((p, i) => {
      const name = p.label ?? `#${i + 1}`;
      if (seen.has(name) || (this.series.size >= 16 && !this.series.has(name))) return;
      seen.add(name);
      let arr = this.series.get(name);
      if (!arr) {
        arr = new Float64Array(this.capacity).fill(NaN);
        this.series.set(name, arr);
      }
      arr[slot] = p.value;
    });
    for (const [name, arr] of this.series) if (!seen.has(name)) arr[slot] = NaN;
    this.count++;
    this.revision++;
  }

  /**
   * Values of one series, oldest first.
   * @param {string} name
   * @returns {number[]}
   */
  values(name) {
    const arr = this.series.get(name);
    if (!arr) return [];
    const n = Math.min(this.count, this.capacity);
    const start = this.count > this.capacity ? this.count % this.capacity : 0;
    const out = new Array(n);
    for (let i = 0; i < n; i++) out[i] = arr[(start + i) % this.capacity];
    return out;
  }
}
