// Missed-move engine: the shared pieces of its detectors. OBSERVATION ONLY -- nothing here is a CALL or PUT signal,
// and nothing here reads strategy/validated.ts. Used by the page AND the server recorder (same code, same result).
// Each setup follows ONE episode (a visit to a level, an impulse, a trend leg) from the candle that started it.
// Its stages -- WATCH, EARLY, CONFIRMED, then EXTENDED (do not chase) -- are each fixed at the candle that
// completed them, judged only on candles up to then and on levels known before the episode began, so a stage
// time never moves and never back-dates. Finished candles only; sizes in ATRs; constants fixed before any test.

import { atrBefore, type Series } from "../radar/series";
import type { Zone } from "../radar/zones";

export const MM = {
  /** A displacement candle: range >= 1.2 ATR, body >= 55%, close in its outer 30%. An impulse needs 1.5 ATR and 60%. */
  dispRange: 1.2,
  dispBody: 0.55,
  impulseRange: 1.5,
  impulseBody: 0.6,
  closeLoc: 0.7,
  /** A decisive close: 0.1 ATR past the level, body >= 50%, close in its outer 30%. */
  breakAtr: 0.1,
  body: 0.5,
  /** At a level: within 0.5 ATR of its edge; away: more than that for 3 candles first. A wick test: 0.3 ATR. */
  nearAtr: 0.5,
  awayBars: 3,
  touchAtr: 0.3,
  wick: 0.4,
  /** The level fails on a close 0.25 ATR through its far edge; a sweep is 0.25 ATR through it. */
  holdAtr: 0.25,
  sweepAtr: 0.25,
  /** An episode is followed for 24 candles; a confirmed reading stays visible for 8; follow-through within 3. */
  episodeBars: 24,
  showBars: 8,
  followBars: 3,
  /** DO NOT CHASE: 1.25 ATR past the confirming close, a confirming close 1.5 ATR past its level, a 3 ATR shock. */
  extAfter: 1.25,
  extCandle: 1.5,
  shockAtr: 3,
  /** Room that counts as space to the next opposing level. */
  spaceAtr: 1.5,
  /** A stair-step leg: its first step at least 1 ATR, its higher low at least 0.2 ATR above the low it started from. */
  legAtr: 1.0,
  stepAtr: 0.2,
  /** Fast breaks: a visit starts within 1 ATR; a fast approach is 2 ATR in the 6 candles into the level. */
  breakProx: 1.0,
  approachAtr: 2.0,
  /** Failed breaks: the reclaim must come within 4 candles of the attempt; a retest is looked for over 6. */
  reclaimBars: 4,
  retestBars: 6,
} as const;

export type MoveFamily = "supportReversal" | "resistanceRejection" | "bullImpulse" | "bearImpulse" | "stairUp" | "stairDown" | "fastBreakout" | "fastBreakdown" | "failedBreakdown" | "failedBreakout";
export type MoveStage = "WATCH" | "EARLY" | "CONFIRMED" | "EXTENDED";

export const MOVE_LABEL: Record<MoveFamily, string> = {
  supportReversal: "Strong support reversal",
  resistanceRejection: "Strong resistance rejection",
  bullImpulse: "Early bullish impulse",
  bearImpulse: "Early bearish impulse",
  stairUp: "Stair-step rally",
  stairDown: "Stair-step decline",
  fastBreakout: "Fast resistance breakout",
  fastBreakdown: "Fast support breakdown",
  failedBreakdown: "Failed breakdown recovery",
  failedBreakout: "Failed breakout reversal",
};
export const MOVE_DIR: Record<MoveFamily, 1 | -1> = { supportReversal: 1, bullImpulse: 1, stairUp: 1, fastBreakout: 1, failedBreakdown: 1, resistanceRejection: -1, bearImpulse: -1, stairDown: -1, fastBreakdown: -1, failedBreakout: -1 };
/** Detector number in the trader's brief (1-6); the mirrors share their detector's number. */
export const DETECTOR_NO: Record<MoveFamily, number> = { supportReversal: 1, bullImpulse: 2, bearImpulse: 2, stairUp: 3, stairDown: 3, fastBreakdown: 4, fastBreakout: 4, resistanceRejection: 5, failedBreakdown: 6, failedBreakout: 6 };

export interface Check {
  label: string;
  /** null = no data for it (volume), never guessed. */
  ok: boolean | null;
}

/** Candle index and close time of each stage reached (null = not reached). */
export interface StageTimes {
  WATCH: number | null;
  EARLY: number | null;
  CONFIRMED: number | null;
  EXTENDED: number | null;
}

export interface MoveSetup {
  family: MoveFamily;
  dir: 1 | -1;
  tf: number;
  /** The episode's identity: stays the same through every stage. */
  key: string;
  stage: MoveStage;
  /** Candle index of each stage (for replay), and the close time of each (shown, recorded). */
  idx: StageTimes;
  at: StageTimes;
  price: number;
  atr: number;
  zone: { lower: number; upper: number; tests: number; strength: LevelStrength } | null;
  /** The level that confirms it (or confirmed it), the level where it fails, and reference levels beyond. */
  confirm: number | null;
  invalidation: number | null;
  refs: number[];
  why: "ran" | "gap" | "shock" | null;
  evidence: Check[];
  against: string[];
  note: string;
}

export type LevelStrength = "STRONG" | "MODERATE" | "WEAK";

export const r2 = (n: number) => Math.round(n * 100) / 100;
/** A session open: the gap to the previous candle is far longer than the timeframe. */
export const sessionOpen = (s: Series, i: number) => i > 0 && s.bars[i].t - s.bars[i - 1].t > 1.5 * s.tf * 60_000;
export const closeTime = (s: Series, i: number) => s.bars[i].t + s.tf * 60_000;

/** Shape of candle i for direction d: body share in d, close location in d's favour, wick against d. */
export function shape(s: Series, i: number, d: 1 | -1): { body: number; loc: number; wick: number; range: number } {
  const b = s.bars[i];
  const range = b.h - b.l;
  if (!(range > 0)) return { body: 0, loc: 0.5, wick: 0, range: 0 };
  return { body: (d * (b.c - b.o)) / range, loc: d === 1 ? (b.c - b.l) / range : (b.h - b.c) / range, wick: d === 1 ? (Math.min(b.o, b.c) - b.l) / range : (b.h - Math.max(b.o, b.c)) / range, range };
}
export function displacement(s: Series, i: number, d: 1 | -1, minRange: number = MM.dispRange, minBody: number = MM.dispBody): boolean {
  const x = shape(s, i, d);
  const a = atrBefore(s, i);
  return a > 0 && x.range >= minRange * a && x.body >= minBody && x.loc >= MM.closeLoc;
}
export function decisive(s: Series, i: number, level: number, d: 1 | -1): boolean {
  const x = shape(s, i, d);
  const a = atrBefore(s, i);
  return a > 0 && d * (s.bars[i].c - level) >= MM.breakAtr * a && x.body >= MM.body && x.loc >= MM.closeLoc;
}
/** Extreme in d's favour (high for d = 1) and against it (low for d = 1) over [i, j]. */
export const best = (s: Series, i: number, j: number, d: 1 | -1) => (d === 1 ? s.r.h.max(i, j) : s.r.l.min(i, j));
export const worst = (s: Series, i: number, j: number, d: 1 | -1) => (d === 1 ? s.r.l.min(i, j) : s.r.h.max(i, j));
/** Closes beyond `level` against d anywhere in [i, j] (by `by` ATR of candle i). */
export const closedThrough = (s: Series, i: number, j: number, level: number, d: 1 | -1, by = 0) => i <= j && d * ((d === 1 ? s.r.c.min(i, j) : s.r.c.max(i, j)) - level) < -by * atrBefore(s, i);

/** Room from price p to the nearest zone edge ahead in d, in ATRs (null: none in view). */
export function roomAhead(zones: Zone[], p: number, d: 1 | -1, a: number): number | null {
  const ahead = zones.map((z) => (d === 1 ? z.lower : z.upper)).filter((x) => d * (x - p) > 0.05 * a);
  if (!ahead.length || !(a > 0)) return null;
  return r2((d * ((d === 1 ? Math.min(...ahead) : Math.max(...ahead)) - p)) / a);
}
/** Up to three reference levels beyond the confirmation level: the next zone edges, else steps of the risk. */
export function refsFrom(zones: Zone[], confirm: number, inval: number, d: 1 | -1, a: number): number[] {
  const R = Math.max(Math.abs(confirm - inval), 0.25 * a);
  const levels = zones.map((z) => (d === 1 ? z.lower : z.upper)).filter((x) => d * (x - confirm) >= 0.5 * R).sort((x, y) => d * (x - y));
  const out: number[] = [];
  let prev = confirm;
  for (let k = 0; k < 3; k++) {
    const lv = levels.find((x) => d * (x - prev) >= 0.5 * R);
    prev = lv ?? prev + d * R;
    out.push(r2(prev));
  }
  return out;
}

/** When a confirmed reading became DO NOT CHASE (sticky; sized by the ATR known at the confirming candle). */
export function extendedAt(s: Series, t: number, conf: number, level: number, d: 1 | -1): { idx: number; why: "ran" | "gap" | "shock" } | null {
  const a = atrBefore(s, conf);
  const b = s.bars[conf];
  if (!(a > 0)) return null;
  if (sessionOpen(s, conf) && d * (b.o - level) > 0) return { idx: conf, why: "gap" };
  if (b.h - b.l >= MM.shockAtr * a) return { idx: conf, why: "shock" };
  if (d * (b.c - level) >= MM.extCandle * a) return { idx: conf, why: "ran" };
  for (let q = conf + 1; q <= t; q++) if (d * (s.bars[q].c - b.c) >= MM.extAfter * a) return { idx: q, why: "ran" };
  return null;
}

/** Stage reached and its candle indexes -> the setup the page shows and the server records. */
export function buildSetup(
  s: Series,
  t: number,
  x: { family: MoveFamily; key: string; idx: StageTimes; why: MoveSetup["why"]; zone: MoveSetup["zone"]; confirm: number | null; invalidation: number | null; zones: Zone[]; evidence: Check[]; against: string[]; note: string },
): MoveSetup {
  const d = MOVE_DIR[x.family];
  const a = s.atr[t];
  const stage: MoveStage = x.idx.EXTENDED !== null ? "EXTENDED" : x.idx.CONFIRMED !== null ? "CONFIRMED" : x.idx.EARLY !== null ? "EARLY" : "WATCH";
  const at = (i: number | null) => (i === null ? null : closeTime(s, i));
  const refs = x.confirm !== null && x.invalidation !== null && d * (x.confirm - x.invalidation) > 0 ? refsFrom(x.zones, x.confirm, x.invalidation, d, a) : [];
  return {
    family: x.family,
    dir: d,
    tf: s.tf,
    key: x.key,
    stage,
    idx: x.idx,
    at: { WATCH: at(x.idx.WATCH), EARLY: at(x.idx.EARLY), CONFIRMED: at(x.idx.CONFIRMED), EXTENDED: at(x.idx.EXTENDED) },
    price: s.bars[t].c,
    atr: r2(a),
    zone: x.zone,
    confirm: x.confirm === null ? null : r2(x.confirm),
    invalidation: x.invalidation === null ? null : r2(x.invalidation),
    refs,
    why: x.why,
    evidence: x.evidence,
    against: x.against,
    note: x.note,
  };
}

/** Volume at least 1.3x the same time of day; null when the feed has no volume (never guessed). */
export const volumeUp = (s: Series, i: number): boolean | null => (s.relVol[i] === null || s.relVol[i] === undefined ? null : (s.relVol[i] as number) >= 1.3);
/** Bodies against d shrinking: the average over the last 4 candles to i is below the 4 before. */
export function pressureFading(s: Series, i: number, d: 1 | -1): boolean {
  const avg = (p: number, q: number) => {
    let sum = 0;
    for (let k = p; k <= q; k++) sum += Math.max(0, -shape(s, k, d).body);
    return sum / (q - p + 1);
  };
  return i >= 8 && avg(i - 3, i) < avg(i - 7, i - 4);
}
