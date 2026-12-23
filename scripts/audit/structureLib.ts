// Helpers for the structure-engine audit (scripts/audit/structureAudit.ts), audit only. Candle-by-candle replay
// of the NEW structure engine and the OLD Opportunity Radar on the SAME series; the missed-opportunity autopsy
// with the trader's ten reasons; a random detector with the same number of readings (does recall come from
// skill or from volume?); hit rates with a binary search (the readings are many). Finished candles only.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import type { Series } from "../../frontend/src/utils/radar/series";
import { scanSeries, type Mtf } from "../../frontend/src/utils/radar/opportunityRadar";
import { scanStructure } from "../../frontend/src/utils/structure/engine";
import { scoreOf } from "../../frontend/src/utils/structure/score";
import { PRECISION, type MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { rng } from "./forensicLib";

const MIN = 60_000;
export type StageClass = "watch" | "confirmed" | "retest" | "extended";
export interface Reading {
  at: number;
  dir: 1 | -1;
  family: string;
  /** The engine's own stage name, and its class for matching (watch / confirmed / retest / extended). */
  raw: string;
  stage: StageClass;
  tf: number;
  price: number;
  stop: number | null;
  targets: [number, number, number] | null;
  score: number | null;
}

/** NEW engine: the first candle of each stage of each setup (setup = family + zone on its own timeframe). */
export function replayNew(s: Series, mtfAt: (dir: 1 | -1, tf: number, at: number) => Mtf, from = 40): Reading[] {
  const out: Reading[] = [];
  let last = new Map<string, string>();
  const cls = { WATCH: "watch", EARLY: "watch", CANDIDATE: "confirmed", EXTENDED: "extended" } as const;
  for (let t = from; t < s.bars.length; t++) {
    const at = s.bars[t].t + s.tf * MIN;
    const { setups, warns } = scanStructure(s, t);
    const now = new Map<string, string>();
    for (const x of setups) {
      const key = `${x.family}|${x.zone.id}`;
      now.set(key, x.stage);
      if (last.get(key) === x.stage) continue;
      const score = x.stage === "CANDIDATE" ? scoreOf(s, t, x, mtfAt(x.dir, s.tf, at), warns).total : null;
      out.push({ at, dir: x.dir, family: x.family, raw: x.stage, stage: cls[x.stage], tf: s.tf, price: s.bars[t].c, stop: x.stop, targets: x.targets, score });
    }
    last = now;
  }
  return out;
}

/** OLD radar on the same candles (as scripts/audit/radarAudit.ts replays it). */
export function replayOld(s: Series, from = 40): Reading[] {
  const out: Reading[] = [];
  let last = new Map<string, string>();
  for (let t = from; t < s.bars.length; t++) {
    const at = s.bars[t].t + s.tf * MIN;
    const now = new Map<string, string>();
    for (const o of scanSeries(s, t).obs) {
      if (!o.bias) continue;
      const key = `${o.family}|${o.zone?.id ?? o.bias}`;
      now.set(key, o.stage);
      if (last.get(key) === o.stage) continue;
      out.push({ at, dir: o.bias === "CE" ? 1 : -1, family: o.family, raw: o.stage, stage: o.stage, tf: s.tf, price: s.bars[t].c, stop: o.invalidation, targets: o.targets, score: null });
    }
    last = now;
  }
  return out;
}

export const lowerBound = (xs: number[], v: number) => {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};

/**
 * Readings that went PRECISION.win event-ATRs their way before PRECISION.loss against within PRECISION.horizon
 * event candles -- measured on the 5-minute candles AFTER the reading (from the close at the reading), with the
 * one-hour ATR known then. (Scoring a 15-minute reading on the one-hour candle that contains it would credit
 * the very move that triggered it: a look-ahead this version avoids.) Adverse first when both touch.
 */
export function hitRate(rs: { at: number; dir: 1 | -1 }[], bars5: Bar[], ev: Series): { n: number; good: number; rate: number | null } {
  const end5 = bars5.map((b) => b.t + 5 * MIN);
  const evEnds = ev.bars.map((b) => b.t + ev.tf * MIN);
  const span = PRECISION.horizon * (ev.tf / 5);
  let n = 0;
  let good = 0;
  for (const r of rs) {
    const k = lowerBound(end5, r.at + 1) - 1;
    const h = lowerBound(evEnds, r.at + 1) - 1;
    if (k < 0 || h < 0 || k + 1 >= bars5.length) continue;
    const a = ev.atr[h];
    const p0 = bars5[k].c;
    if (!(a > 0)) continue;
    n++;
    for (let i = k + 1, e = Math.min(bars5.length - 1, k + span); i <= e; i++) {
      if ((r.dir === 1 ? p0 - bars5[i].l : bars5[i].h - p0) >= PRECISION.loss * a) break;
      if ((r.dir === 1 ? bars5[i].h - p0 : p0 - bars5[i].l) >= PRECISION.win * a) {
        good++;
        break;
      }
    }
  }
  return { n, good, rate: n ? Math.round((good / n) * 1000) / 10 : null };
}

export type Why = "Support zone not detected" | "Resistance zone not detected" | "Reversal confirmation too strict" | "Confirmation too late" | "Higher timeframe filter blocked" | "Entry price too extended" | "Data unavailable" | "Session restriction" | "Strategy not validated" | "No genuine setup";
export const WHYS: Why[] = ["Support zone not detected", "Resistance zone not detected", "Reversal confirmation too strict", "Confirmation too late", "Higher timeframe filter blocked", "Entry price too extended", "Data unavailable", "Session restriction", "Strategy not validated", "No genuine setup"];

export interface AutopsyRow {
  ev: MoveEvent;
  mfeAtr: number;
  mfePct: number;
  firstWatch: Reading | null;
  firstConf: Reading | null;
  status: "early" | "late" | "watch only" | "missed";
  /** An entry was available: confirmed before half the move, not flagged do-not-chase, and inside entry hours. */
  entry: boolean;
  /** Share of the move (to its 24-candle peak) still ahead at the confirmation. */
  left: number | null;
  why: Why;
}

export interface AutopsyCtx {
  dataGap: (e: MoveEvent) => boolean;
  sessionGap: (e: MoveEvent) => boolean;
  entryOk: (at: number) => boolean;
  zoneNear: (e: MoveEvent) => boolean;
  levelExisted: (e: MoveEvent) => boolean;
}

export function autopsy(events: MoveEvent[], readings: Reading[], ev: Series, ctx: AutopsyCtx): AutopsyRow[] {
  const byDir = { 1: readings.filter((r) => r.dir === 1).sort((a, b) => a.at - b.at), [-1]: readings.filter((r) => r.dir === -1).sort((a, b) => a.at - b.at) } as Record<1 | -1, Reading[]>;
  const times = { 1: byDir[1].map((r) => r.at), [-1]: byDir[-1].map((r) => r.at) } as Record<1 | -1, number[]>;
  return events.map((e) => {
    const rs = byDir[e.dir];
    const w0 = lowerBound(times[e.dir], e.startT - 6 * ev.tf * MIN);
    let firstWatch: Reading | null = null;
    let firstConf: Reading | null = null;
    let ext = false;
    for (let k = w0; k < rs.length && rs[k].at <= e.endT; k++) {
      const r = rs[k];
      if (r.stage === "watch" && !firstWatch) firstWatch = r;
      if (r.at < e.startT) continue;
      if ((r.stage === "confirmed" || r.stage === "retest") && !firstConf) firstConf = r;
      if (r.stage === "extended") ext = true;
    }
    const end = Math.min(ev.bars.length - 1, e.s + 24);
    const peak = e.dir === 1 ? ev.r.h.max(e.s, end) : ev.r.l.min(e.s, end);
    const span = e.dir * (peak - e.startPrice);
    const mfeAtr = Math.round((span / ev.atr[e.s]) * 10) / 10;
    const mfePct = Math.round((span / e.startPrice) * 10000) / 100;
    const status = firstConf ? (firstConf.at <= e.halfT ? "early" : "late") : firstWatch ? "watch only" : "missed";
    const entry = status === "early" && ctx.entryOk(firstConf!.at);
    const left = firstConf && span > 0 ? Math.max(0, Math.min(1, (e.dir * (peak - firstConf.price)) / span)) : null;
    let why: Why;
    if (status === "early") why = entry ? "Strategy not validated" : "Session restriction";
    else if (ctx.dataGap(e)) why = "Data unavailable";
    else if (ctx.sessionGap(e)) why = "Session restriction";
    else if (status === "late") why = "Confirmation too late";
    else if (ext) why = "Entry price too extended";
    else if (status === "watch only") why = "Reversal confirmation too strict";
    else if (ctx.zoneNear(e)) why = "Reversal confirmation too strict";
    else if (ctx.levelExisted(e)) why = e.dir === 1 ? "Support zone not detected" : "Resistance zone not detected";
    else why = "No genuine setup";
    return { ev: e, mfeAtr, mfePct, firstWatch, firstConf, status, entry, left: left === null ? null : Math.round(left * 100) / 100, why };
  });
}

/** A detector that knows nothing: the same number of confirmed readings per direction at random 5-minute closes. */
export function randomLike(readings: Reading[], bars5: Bar[], seed: number): Reading[] {
  const r = rng(seed);
  const conf = readings.filter((x) => x.stage === "confirmed" || x.stage === "retest");
  return conf.map((x) => {
    const b = bars5[Math.floor(r() * bars5.length)];
    return { ...x, at: b.t + 5 * MIN, stage: "confirmed" as const, raw: "random" };
  });
}

export function summary(rows: AutopsyRow[]) {
  const n = rows.length;
  const c = (st: AutopsyRow["status"]) => rows.filter((x) => x.status === st).length;
  const lefts = rows.filter((x) => x.left !== null).map((x) => x.left!).sort((a, b) => a - b);
  const why: Record<string, number> = {};
  for (const x of rows) if (x.status !== "early") why[x.why] = (why[x.why] ?? 0) + 1;
  return { n, early: c("early"), late: c("late"), watch: c("watch only"), missed: c("missed"), entry: rows.filter((x) => x.entry).length, recall: n ? Math.round(((c("early") + c("late")) / n) * 1000) / 10 : null, earlyRate: n ? Math.round((c("early") / n) * 1000) / 10 : null, medianLeft: lefts.length ? lefts[Math.floor(lefts.length / 2)] : null, why };
}
