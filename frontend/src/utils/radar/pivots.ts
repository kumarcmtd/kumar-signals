// Opportunity Radar: swing points (pivots) and fast range queries. A swing high at bar i needs PIVOT_K finished
// bars on each side, so it only becomes KNOWN at bar i + PIVOT_K: nothing here is painted from candles that had
// not closed yet. Used by the zone engine (zones.ts) and the detectors.

import type { Bar } from "../strategy/series";

export const PIVOT_K = 3;

export interface Pivot {
  i: number;
  t: number;
  price: number;
  kind: "high" | "low";
  /** The first bar index at which this pivot may be used (its right-hand bars have closed). */
  known: number;
}

/** Strictly above the k bars before, at least as high as the k bars after (mirror for lows). */
export function pivots(bars: Bar[], k = PIVOT_K): Pivot[] {
  const out: Pivot[] = [];
  for (let i = k; i + k < bars.length; i++) {
    let hi = true;
    let lo = true;
    for (let j = 1; j <= k && (hi || lo); j++) {
      if (!(bars[i].h > bars[i - j].h) || bars[i].h < bars[i + j].h) hi = false;
      if (!(bars[i].l < bars[i - j].l) || bars[i].l > bars[i + j].l) lo = false;
    }
    if (hi) out.push({ i, t: bars[i].t, price: bars[i].h, kind: "high", known: i + k });
    if (lo) out.push({ i, t: bars[i].t, price: bars[i].l, kind: "low", known: i + k });
  }
  return out;
}

/** Sparse-table range maximum / minimum over a fixed array (O(1) per query). */
export class Range {
  private mx: Float64Array[] = [];
  private mn: Float64Array[] = [];
  constructor(values: number[]) {
    const n = values.length;
    this.mx.push(Float64Array.from(values));
    this.mn.push(Float64Array.from(values));
    for (let k = 1; 1 << k <= n; k++) {
      const len = n - (1 << k) + 1;
      const pm = this.mx[k - 1];
      const pn = this.mn[k - 1];
      const m = new Float64Array(len);
      const l = new Float64Array(len);
      for (let i = 0; i < len; i++) {
        m[i] = Math.max(pm[i], pm[i + (1 << (k - 1))]);
        l[i] = Math.min(pn[i], pn[i + (1 << (k - 1))]);
      }
      this.mx.push(m);
      this.mn.push(l);
    }
  }
  /** Max over [a, b] inclusive; -Infinity when empty. */
  max(a: number, b: number): number {
    if (b < a) return -Infinity;
    const k = 31 - Math.clz32(b - a + 1);
    return Math.max(this.mx[k][a], this.mx[k][b - (1 << k) + 1]);
  }
  min(a: number, b: number): number {
    if (b < a) return Infinity;
    const k = 31 - Math.clz32(b - a + 1);
    return Math.min(this.mn[k][a], this.mn[k][b - (1 << k) + 1]);
  }
}

/** Range tables for one candle series: highs, lows and closes. */
export interface Ranges {
  h: Range;
  l: Range;
  c: Range;
}
export const rangesOf = (bars: Bar[]): Ranges => ({ h: new Range(bars.map((b) => b.h)), l: new Range(bars.map((b) => b.l)), c: new Range(bars.map((b) => b.c)) });
