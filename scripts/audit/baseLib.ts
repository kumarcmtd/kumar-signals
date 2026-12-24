// Helpers for the base-engine audit (scripts/audit/baseAudit.ts), audit only. Candle-by-candle replay of the BASE
// engine (frontend/src/utils/base) with each stage change as a reading; when each major move reached 25 / 50 /
// 75% of its size (on 5-minute candles, so a detection inside the hour that made the move is not credited); the
// favourable and adverse movement after every reading; and a small logistic regression (Newton steps, no
// library) for the evidence score, fitted on training years only. Finished candles only.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import type { Series } from "../../frontend/src/utils/radar/series";
import { EVENTS, PRECISION, type MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { BASE, levelsMemo } from "../../frontend/src/utils/base/kit";
import { scanBase } from "../../frontend/src/utils/base/engine";
import { featuresOf } from "../../frontend/src/utils/base/features";
import { lowerBound, type Reading } from "./structureLib";

const MIN = 60_000;

export interface BaseReading extends Reading {
  anchor: string;
  /** The setup's own stage time (close of the candle that completed it): must equal `at` for EARLY / CONFIRMED. */
  shownAt: number;
  feat: number[] | null;
}

/** The first candle of each stage of each setup (setup = family + anchor on its own timeframe). */
export function replayBase(s: Series, trendsAt: (at: number) => Record<number, string>, from = 60): BaseReading[] {
  const out: BaseReading[] = [];
  const lv = levelsMemo(s, 48);
  let last = new Map<string, string>();
  // 10 warm-up candles: a setup already under way when the replay starts is not counted as new.
  for (let t = Math.max(40, from - 10); t < s.bars.length; t++) {
    const at = s.bars[t].t + s.tf * MIN;
    const now = new Map<string, string>();
    for (const x of scanBase(s, t, lv)) {
      const key = `${x.family}|${x.anchor}`;
      now.set(key, x.stage);
      if (last.get(key) === x.stage || t < from) continue;
      const stop = x.invalidation === null ? null : x.invalidation - x.dir * BASE.buffer * x.atr;
      const feat = x.stage === "EARLY" || x.stage === "CONFIRMED" ? featuresOf(s, t, x, trendsAt(at)) : null;
      out.push({ at, dir: x.dir, family: x.family, raw: x.stage, stage: x.stage === "CONFIRMED" ? "confirmed" : x.stage === "EXTENDED" ? "extended" : "watch", tf: s.tf, price: s.bars[t].c, stop, targets: x.refs, score: null, anchor: x.anchor, shownAt: x.at, feat });
    }
    last = now;
  }
  return out;
}

/** Base readings in the autopsy's classes. strict: only CONFIRMED confirms; early: EARLY counts as a confirmation too. */
export const asClasses = (rs: BaseReading[], early: boolean): Reading[] => rs.map((r) => ({ ...r, stage: r.raw === "CONFIRMED" || (early && r.raw === "EARLY") ? "confirmed" : r.raw === "EXTENDED" ? "extended" : "watch" }));

export interface Outcome {
  /** 1.5 event-ATRs its way before 1 against within 12 event candles (adverse first when both touch). */
  hit: boolean;
  /** Largest favourable / adverse move over the same 12 hours, in event ATRs. */
  mfe: number;
  mae: number;
}

/** Per reading, measured on the 5-minute candles AFTER it with the event ATR known then (null: no data after it). */
export function outcomes(rs: { at: number; dir: 1 | -1 }[], bars5: Bar[], ev: Series): (Outcome | null)[] {
  const end5 = bars5.map((b) => b.t + 5 * MIN);
  const evEnds = ev.bars.map((b) => b.t + ev.tf * MIN);
  const span = PRECISION.horizon * (ev.tf / 5);
  return rs.map((r) => {
    const k = lowerBound(end5, r.at + 1) - 1;
    const h = lowerBound(evEnds, r.at + 1) - 1;
    if (k < 0 || h < 0 || k + 1 >= bars5.length || !(ev.atr[h] > 0)) return null;
    const a = ev.atr[h];
    const p0 = bars5[k].c;
    let hit: boolean | null = null;
    let mfe = 0;
    let mae = 0;
    for (let i = k + 1, e = Math.min(bars5.length - 1, k + span); i <= e; i++) {
      const fav = r.dir === 1 ? bars5[i].h - p0 : p0 - bars5[i].l;
      const adv = r.dir === 1 ? p0 - bars5[i].l : bars5[i].h - p0;
      mfe = Math.max(mfe, fav);
      mae = Math.max(mae, adv);
      if (hit === null && adv >= PRECISION.loss * a) hit = false;
      if (hit === null && fav >= PRECISION.win * a) hit = true;
    }
    return { hit: hit === true, mfe: mfe / a, mae: mae / a };
  });
}

/** When each move reached 25 / 50 / 75% of its defined size: the start of the first 5-minute candle (from the one that made the swing extreme) that touched it. */
export function marks(events: MoveEvent[], bars5: Bar[], ev: Series): [number, number, number][] {
  const t5 = bars5.map((b) => b.t);
  return events.map((e) => {
    const a = ev.atr[e.s];
    let k = lowerBound(t5, e.startT);
    const hourEnd = lowerBound(t5, e.startT + ev.tf * MIN);
    for (let i = k; i < hourEnd; i++) if (e.dir === 1 ? bars5[i].l < bars5[k].l : bars5[i].h > bars5[k].h) k = i;
    const out: number[] = [];
    for (const q of [0.25, 0.5, 0.75]) {
      const lvl = e.startPrice + e.dir * q * EVENTS.moveAtr * a;
      while (k < bars5.length && bars5[k].t < e.endT && !(e.dir === 1 ? bars5[k].h >= lvl : bars5[k].l <= lvl)) k++;
      out.push(k < bars5.length ? bars5[k].t : e.endT);
    }
    return out as [number, number, number];
  });
}

/** The first confirmation in each move's direction between its start and its end, or null. */
export function firstConf(events: MoveEvent[], rs: Reading[]): (Reading | null)[] {
  const by = { 1: rs.filter((r) => r.dir === 1 && r.stage === "confirmed").sort((p, q) => p.at - q.at), [-1]: rs.filter((r) => r.dir === -1 && r.stage === "confirmed").sort((p, q) => p.at - q.at) } as Record<1 | -1, Reading[]>;
  const times = { 1: by[1].map((r) => r.at), [-1]: by[-1].map((r) => r.at) } as Record<1 | -1, number[]>;
  return events.map((e) => {
    const k = lowerBound(times[e.dir], e.startT);
    return k < by[e.dir].length && by[e.dir][k].at <= e.endT ? by[e.dir][k] : null;
  });
}

/** Share of moves confirmed before they reached 25 / 50 / 75% of their size (%), and seen at all before the end. */
export function quarters(events: MoveEvent[], mk: [number, number, number][], first: (Reading | null)[]) {
  const pct = (n: number) => (events.length ? Math.round((n / events.length) * 1000) / 10 : null);
  const c = [0, 0, 0];
  first.forEach((r, i) => {
    for (let q = 0; q < 3; q++) if (r && r.at <= mk[i][q]) c[q]++;
  });
  return { q25: pct(c[0]), q50: pct(c[1]), q75: pct(c[2]), seen: pct(first.filter(Boolean).length) };
}

// ---------- the evidence score: logistic regression, Newton steps with a small ridge ----------
function solve(A: number[][], b: number[]): number[] {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    [M[c], M[p]] = [M[p], M[c]];
    if (Math.abs(M[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let k = c; k <= n; k++) M[r][k] -= f * M[c][k];
    }
  }
  return M.map((row, i) => (Math.abs(row[i]) < 1e-12 ? 0 : row[n] / row[i]));
}

export function fitLogit(X: number[][], y: number[], ridge = 0.01, iters = 40): number[] {
  const p = (X[0]?.length ?? 0) + 1;
  let w = new Array(p).fill(0);
  for (let it = 0; it < iters; it++) {
    const g = new Array(p).fill(0);
    const H = Array.from({ length: p }, () => new Array(p).fill(0));
    for (let i = 0; i < X.length; i++) {
      const xi = [1, ...X[i]];
      const pr = 1 / (1 + Math.exp(-xi.reduce((z, v, j) => z + v * w[j], 0)));
      const r = pr * (1 - pr);
      for (let a = 0; a < p; a++) {
        g[a] += (y[i] - pr) * xi[a];
        for (let b = a; b < p; b++) H[a][b] += r * xi[a] * xi[b];
      }
    }
    for (let a = 0; a < p; a++) {
      for (let b = 0; b < a; b++) H[a][b] = H[b][a];
      if (a > 0) g[a] -= ridge * w[a];
      H[a][a] += ridge;
    }
    const step = solve(H, g);
    w = w.map((v, j) => v + step[j]);
    if (Math.max(...step.map(Math.abs)) < 1e-7) break;
  }
  return w.map((v) => Math.round(v * 10000) / 10000);
}

/** Area under the ROC curve (ties shared): 0.5 = no better than a coin. */
export function auc(score: number[], y: number[]): number | null {
  const idx = score.map((s, i) => [s, y[i]] as const).sort((a, b) => a[0] - b[0]);
  const n1 = y.filter((v) => v === 1).length;
  const n0 = y.length - n1;
  if (!n1 || !n0) return null;
  let rankSum = 0;
  for (let i = 0; i < idx.length; ) {
    let j = i;
    while (j + 1 < idx.length && idx[j + 1][0] === idx[i][0]) j++;
    const r = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) if (idx[k][1] === 1) rankSum += r;
    i = j + 1;
  }
  return Math.round(((rankSum - (n1 * (n1 + 1)) / 2) / (n1 * n0)) * 1000) / 1000;
}

/** 21 points: the 0th, 5th, ..., 100th percentile of the values. */
export const quantiles = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return Array.from({ length: 21 }, (_, i) => Math.round(s[Math.min(s.length - 1, Math.floor((i / 20) * (s.length - 1)))] * 10000) / 10000);
};
