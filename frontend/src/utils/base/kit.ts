// Base-accumulation engine: the shared pieces of its six detectors (zoneDefense.ts, earlyMove.ts, recovery.ts).
// OBSERVATION ONLY -- nothing here is a CALL or PUT signal. Stages: WATCH (forming) -> EARLY (first independent
// price-action evidence) -> CONFIRMED (the structure confirmed) -> EXTENDED (moved too far, gapped straight
// through its level, or confirmed by a sudden shock candle: do not chase). No detector needs a big move before
// it (no "2 ATR sell-off first"). Finished candles only; sizes in ATRs; constants fixed before any test.

import { atrBefore, type Series } from "../radar/series";
import { zonesAt, type Zone } from "../radar/zones";
import { targetsFor } from "../radar/detectors";
import { gradeAll, type ZoneGrade } from "../structure/grade";
import { best } from "../structure/kit";

/** Zones and their grades as known at the close of one candle. */
export interface Levels {
  zones: Zone[];
  grades: Map<string, ZoneGrade>;
}
export type LevelsAt = (i: number) => Levels;

/**
 * Zones known at the close of candle i, memoised. Every stage is judged at the candle that completes it, with
 * the zones known just BEFORE that candle -- never with zones found later -- so the time shown is the time it
 * could first have been seen.
 */
export function levelsMemo(s: Series, keep = 48): LevelsAt {
  const memo = new Map<number, Levels>();
  return (i) => {
    let x = memo.get(i);
    if (!x) {
      const a = s.atr[i];
      const zones = i >= 30 && a > 0 ? zonesAt(s.bars, s.r, s.piv, a, i) : [];
      x = { zones, grades: gradeAll(s, i, zones) };
      memo.set(i, x);
      if (memo.size > keep) memo.delete(memo.keys().next().value as number);
    }
    return x;
  };
}

export const BASE = {
  /** The base (A/C) and the short consolidation (B/D) windows, in candles. */
  baseBars: 12,
  consBars: 8,
  /** A consolidation (8 candles) spans at most 2.5 ATR(20); a base (12 candles) at most 3 ATR(20). */
  consRange: 2.5,
  baseRange: 3.0,
  /** A/C: price within 1.5 ATR of the zone; the base never closes 0.25 ATR through it. */
  nearAtr: 1.5,
  holdAtr: 0.25,
  /** A test of a zone: the candle's extreme within 0.3 ATR of its edge; a rejection wick is 40% of the candle. */
  touchAtr: 0.3,
  wick: 0.4,
  /** A displacement candle: range >= 1.2 ATR, body >= 55%, close in its outer 30%. */
  dispRange: 1.2,
  dispBody: 0.55,
  /** A decisive close beyond a level: 0.1 ATR past it, body >= 50%, close in its outer 30%. */
  breakAtr: 0.1,
  body: 0.5,
  closeLoc: 0.7,
  /** Room to the next opposing zone that counts as space. */
  spaceAtr: 1.5,
  /** B/D confirm on the breakout candle itself when at least 4 of 5 independent pieces of evidence agree. */
  evidenceNow: 4,
  /** E/F: a break reclaimed within 4 candles. A setup stays fresh for 8 candles. */
  reclaimBars: 4,
  window: 8,
  /** DO NOT CHASE: 1.25 ATR past the confirmation close (best close since), a confirming close 1.5 ATR past its level, a 3 ATR shock candle. */
  extAfter: 1.25,
  extCandle: 1.5,
  shockAtr: 3,
  buffer: 0.1,
  recentBreak: 40,
} as const;

export type BaseFamily = "supportBase" | "earlyRally" | "resistanceRejection" | "earlyBreakdown" | "breakdownRecovery" | "failedBreakout";
export type BaseStage = "WATCH" | "EARLY" | "CONFIRMED" | "EXTENDED";

export const BASE_LABEL: Record<BaseFamily, string> = {
  supportBase: "Strong support base (accumulation)",
  earlyRally: "Early bullish rally",
  resistanceRejection: "Strong resistance rejection",
  earlyBreakdown: "Early bearish breakdown",
  breakdownRecovery: "Failed breakdown recovery",
  failedBreakout: "Failed resistance breakout",
};
export const DIR_OF: Record<BaseFamily, 1 | -1> = { supportBase: 1, earlyRally: 1, breakdownRecovery: 1, resistanceRejection: -1, earlyBreakdown: -1, failedBreakout: -1 };

export interface Evidence {
  label: string;
  /** null = the data for it is unavailable (volume), never guessed. */
  ok: boolean | null;
}

export interface BaseSetup {
  family: BaseFamily;
  dir: 1 | -1;
  stage: BaseStage;
  tf: number;
  /** Identifies the same setup across candles: the zone's id, or the consolidation's first candle. */
  anchor: string;
  /** The candle that completed the current stage, and its close time. */
  idx: number;
  at: number;
  price: number;
  atr: number;
  zone: Zone | null;
  grade: ZoneGrade | null;
  /** The level that confirms it (or confirmed it), the level where it fails, and reference levels beyond. */
  confirm: number | null;
  invalidation: number | null;
  refs: [number, number, number] | null;
  /** ATRs of room to the next opposing zone (null: none within view). */
  spaceAtr: number | null;
  extAtr: number | null;
  /** Why it is EXTENDED: ran too far, gapped through its level at a session open, or a shock candle. */
  why: "ran" | "gap" | "shock" | null;
  evidence: Evidence[];
  note: string;
}

export const r2 = (n: number) => Math.round(n * 100) / 100;
/** A session open: the gap to the previous candle is far longer than the timeframe. */
export const sessionOpen = (s: Series, i: number) => i > 0 && s.bars[i].t - s.bars[i - 1].t > 1.5 * s.tf * 60_000;

/** Room from the close to the nearest zone in the setup's way (support below for d = -1, resistance above for d = 1). */
export function spaceOf(s: Series, t: number, zones: Zone[], d: 1 | -1, from: number): number | null {
  const a = s.atr[t];
  const ahead = zones.map((z) => (d === 1 ? z.lower : z.upper)).filter((x) => d * (x - from) > 0.05 * a);
  if (!ahead.length || !(a > 0)) return null;
  const nearest = d === 1 ? Math.min(...ahead) : Math.max(...ahead);
  return r2((d * (nearest - from)) / a);
}

export function make(s: Series, t: number, x: { family: BaseFamily; stage: BaseStage; anchor: string; idx: number; zone: Zone | null; grade: ZoneGrade | null; confirm: number | null; invalidation: number | null; zones: Zone[]; evidence: Evidence[]; note: string }): BaseSetup {
  const a = s.atr[t];
  const d = DIR_OF[x.family];
  const c = s.bars[t].c;
  let stage = x.stage;
  let why: BaseSetup["why"] = null;
  let refs: [number, number, number] | null = null;
  if (x.confirm !== null && x.invalidation !== null && d * (x.confirm - x.invalidation) > 0) refs = targetsFor(d, x.confirm, x.invalidation - d * BASE.buffer * a, x.zones, a);
  if (stage === "CONFIRMED" && x.confirm !== null) {
    // Sized by the ATR known at the confirming candle, so the flag never flips back as the ATR moves (sticky).
    const k = x.idx;
    const conf = s.bars[k];
    const runC = d === 1 ? s.r.c.max(k, t) : s.r.c.min(k, t);
    const ak = atrBefore(s, k) > 0 ? atrBefore(s, k) : a;
    if (sessionOpen(s, k) && d * (conf.o - x.confirm) > 0) why = "gap";
    else if (conf.h - conf.l >= BASE.shockAtr * ak) why = "shock";
    else if ((d * (runC - conf.c)) / ak >= BASE.extAfter || (d * (conf.c - x.confirm)) / ak >= BASE.extCandle) why = "ran";
    if (why) stage = "EXTENDED";
  }
  const space = spaceOf(s, t, x.zones, d, c);
  return {
    family: x.family,
    dir: d,
    stage,
    tf: s.tf,
    anchor: x.anchor,
    idx: x.idx,
    at: s.bars[x.idx].t + s.tf * 60_000,
    price: c,
    atr: r2(a),
    zone: x.zone,
    grade: x.grade,
    confirm: x.confirm === null ? null : r2(x.confirm),
    invalidation: x.invalidation === null ? null : r2(x.invalidation),
    refs,
    spaceAtr: space,
    extAtr: x.confirm === null ? null : r2((d * (c - x.confirm)) / a),
    why,
    evidence: x.evidence,
    note: x.note,
  };
}

/** The base's range edge in direction d over [i, j] (its high for d = 1): what a breakout must close beyond. */
export const edge = (s: Series, i: number, j: number, d: 1 | -1) => best(s, i, j, d);

/** A decisive close beyond `level` in direction d, sized by the ATR known before the candle. */
export function decisive(s: Series, i: number, level: number, d: 1 | -1, a: number): boolean {
  const b = s.bars[i];
  const rng = b.h - b.l;
  if (!(rng > 0) || !(a > 0)) return false;
  const body = (d * (b.c - b.o)) / rng;
  const loc = d === 1 ? (b.c - b.l) / rng : (b.h - b.c) / rng;
  return d * (b.c - level) >= BASE.breakAtr * a && body >= BASE.body && loc >= BASE.closeLoc;
}

/** A close back beyond the confirmation level by 0.25 ATR since candle k: the breakout failed. */
export const backInside = (s: Series, k: number, t: number, confirm: number, d: 1 | -1) => d * ((d === 1 ? s.r.c.min(k, t) : s.r.c.max(k, t)) - confirm) < -BASE.holdAtr * atrBefore(s, k);

/** Display order: confirmed near its level, then early, then forming, then already moved. */
export const STAGE_RANK: Record<BaseStage, number> = { CONFIRMED: 4, EARLY: 3, WATCH: 2, EXTENDED: 1 };
