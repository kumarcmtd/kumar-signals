// Search-size and selection checks for the quant re-audit (scripts/audit/quant.ts with LAB_FORENSIC=1;
// audit only -- the app never runs this):
//   * max-t (White's reality check, single-step Westfall-Young): every cell that passed training competes on
//     its daily P&L over the years it was judged on. A stationary bootstrap of the de-meaned days (mean block
//     5 days) gives the chance that the best of them looks at least this good when none has an edge. Unlike
//     Bonferroni it allows for cells being alike (CALL with and without the regime filter, say).
//   * selection walk-forward: the whole choice -- setting on past years, a one-year validation check, the best
//     passing cell -- repeated every year using only data before it, then traded in that year. It asks
//     whether the PROCESS finds an edge, not whether the cell it picked with hindsight had one.

import { rng } from "./forensicLib";

export interface DayCell {
  key: string;
  approved: boolean;
  /** Net rupees by IST day number (entry day). */
  byDay: Map<number, number>;
}
export interface MaxTRow {
  key: string;
  approved: boolean;
  days: number;
  tradeDays: number;
  t: number;
  pSingle: number;
  pAdj: number;
}

export function maxT(cells: DayCell[], dayList: number[], B = 5000, seed = 23, block = 5): MaxTRow[] {
  const n = dayList.length;
  if (!cells.length || n < 30) return [];
  const pos = new Map(dayList.map((d, i) => [d, i]));
  const X = cells.map((c) => {
    const v = new Float64Array(n);
    for (const [d, net] of c.byDay) {
      const i = pos.get(d);
      if (i !== undefined) v[i] += net;
    }
    return v;
  });
  const mean = X.map((v) => v.reduce((a, b) => a + b, 0) / n);
  const sd = X.map((v, c) => Math.sqrt(v.reduce((a, b) => a + (b - mean[c]) ** 2, 0) / (n - 1)));
  const tObs = mean.map((m, c) => (sd[c] > 0 ? m / (sd[c] / Math.sqrt(n)) : 0));
  const Y = X.map((v, c) => v.map((x) => x - mean[c]));
  const r = rng(seed);
  const idx = new Int32Array(n);
  const beatMax = new Array<number>(cells.length).fill(0);
  const beatOwn = new Array<number>(cells.length).fill(0);
  for (let b = 0; b < B; b++) {
    let i = Math.floor(r() * n);
    for (let k = 0; k < n; k++) {
      if (k > 0) i = r() < 1 / block ? Math.floor(r() * n) : (i + 1) % n;
      idx[k] = i;
    }
    let mx = -Infinity;
    const tb = new Array<number>(cells.length);
    for (let c = 0; c < cells.length; c++) {
      let s = 0;
      const y = Y[c];
      for (let k = 0; k < n; k++) s += y[idx[k]];
      tb[c] = sd[c] > 0 ? s / n / (sd[c] / Math.sqrt(n)) : 0;
      mx = Math.max(mx, tb[c]);
    }
    for (let c = 0; c < cells.length; c++) {
      if (mx >= tObs[c]) beatMax[c]++;
      if (tb[c] >= tObs[c]) beatOwn[c]++;
    }
  }
  return cells
    .map((c, k) => ({
      key: c.key,
      approved: c.approved,
      days: n,
      tradeDays: c.byDay.size,
      t: Math.round(tObs[k] * 100) / 100,
      pSingle: Math.round(((beatOwn[k] + 1) / (B + 1)) * 10000) / 10000,
      pAdj: Math.round(((beatMax[k] + 1) / (B + 1)) * 10000) / 10000,
    }))
    .sort((a, b) => b.t - a.t);
}

export interface YearAgg {
  n: number;
  net: number;
  gp: number;
  gl: number;
}
export interface SelYear {
  year: number;
  passing: number;
  pick: string | null;
  pickN: number;
  pickNet: number;
  pickGp: number;
  pickGl: number;
  /** All passing cells, one lot each, averaged per cell. */
  allNet: number;
}

/**
 * Each test year Y: per cell, the setting that made the most money on [first, Y-2] (at least 7.5 trades a
 * year, money made), then a validation check on Y-1 (8+ trades, money made, profit factor 1.1+). The cell
 * with the best validation profit is traded in Y; "all" trades every passing cell (averaged).
 */
export function selectionWalkForward(cells: string[], settings: string[], agg: (cell: string, setting: string, y: number) => YearAgg | undefined, first: number, from: number, last: number): SelYear[] {
  const sum = (cell: string, s: string, y0: number, y1: number) => {
    const o: YearAgg = { n: 0, net: 0, gp: 0, gl: 0 };
    for (let y = y0; y <= y1; y++) {
      const a = agg(cell, s, y);
      if (a) (o.n += a.n), (o.net += a.net), (o.gp += a.gp), (o.gl += a.gl);
    }
    return o;
  };
  const out: SelYear[] = [];
  for (let Y = from; Y <= last; Y++) {
    const pass: { cell: string; s: string; valNet: number }[] = [];
    for (const cell of cells) {
      let best: string | null = null;
      let bestNet = -Infinity;
      for (const s of settings) {
        const tr = sum(cell, s, first, Y - 2);
        if (tr.n >= 7.5 * (Y - 1 - first) && tr.net > 0 && tr.net > bestNet) (best = s), (bestNet = tr.net);
      }
      if (!best) continue;
      const v = sum(cell, best, Y - 1, Y - 1);
      if (v.n >= 8 && v.net > 0 && (v.gl > 0 ? v.gp / v.gl : Infinity) >= 1.1) pass.push({ cell, s: best, valNet: v.net });
    }
    pass.sort((a, b) => b.valNet - a.valNet);
    const top = pass[0];
    const t = top ? sum(top.cell, top.s, Y, Y) : { n: 0, net: 0, gp: 0, gl: 0 };
    const all = pass.map((p) => sum(p.cell, p.s, Y, Y).net);
    out.push({ year: Y, passing: pass.length, pick: top ? `${top.cell} @ ${top.s}` : null, pickN: t.n, pickNet: Math.round(t.net), pickGp: Math.round(t.gp), pickGl: Math.round(t.gl), allNet: all.length ? Math.round(all.reduce((a, b) => a + b, 0) / all.length) : 0 });
  }
  return out;
}
