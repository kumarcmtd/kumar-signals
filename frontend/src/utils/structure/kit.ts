// Structure engine: the shared pieces of the six setup detectors (reversal.ts, breaks.ts, failed.ts). Every
// detector is written ONCE for both directions: d = 1 is the bullish structure, d = -1 its bearish mirror, so a
// resistance rejection is its own detector, not a by-product of the support-breakdown one.
// Stages: WATCH -> EARLY (first price-action confirmation) -> CANDIDATE (the structure is confirmed on the chart --
// an OBSERVATION, never a CALL or PUT signal: this module has no approval path), then EXTENDED (too far past the
// confirmation level to chase). Finished candles only; sizes in ATRs; constants fixed before any test.

import type { Series } from "../radar/series";
import type { Zone } from "../radar/zones";
import { targetsFor } from "../radar/detectors";
import type { ZoneGrade } from "./grade";

export const SETUP = {
  /** Near a zone within 1 ATR; at it within 0.5 ATR. The move into it: 2 ATR within 20 candles. */
  nearAtr: 1.0,
  touchAtr: 0.5,
  moveAtr: 2.0,
  moveBars: 20,
  /** A rejection, break or sweep stays fresh for 8 candles. */
  window: 8,
  wick: 0.4,
  /** A wick beyond the zone by 0.15 ATR is a sweep; a close beyond by 0.1 ATR an early break. */
  sweepAtr: 0.15,
  breakAtr: 0.1,
  /** A decisive break candle: body >= 50% of its range, close in its outer 30%. */
  body: 0.5,
  closeLoc: 0.7,
  /** A break must hold for 3 candles (no reclaim); a retest comes within 0.3 ATR, within 20 candles. */
  holdBars: 3,
  retestAtr: 0.3,
  retestBars: 20,
  /** A failed break is reclaimed within 4 candles. */
  reclaimBars: 4,
  /** A zone broken within 40 candles belongs to the break / failed-break detectors, not the reversal one. */
  recentBreak: 40,
  /** DO NOT CHASE: 1 ATR past the confirming close, or the confirming candle itself 2.5 ATR past the trigger. */
  extAfter: 1.0,
  extCandle: 2.5,
  /** Stop sits 0.1 ATR beyond the invalidation level. */
  buffer: 0.1,
} as const;

export type SetupFamily = "supportReversal" | "resistanceReversal" | "supportBreakdown" | "resistanceBreakout" | "failedBreakdown" | "failedBreakout";
export type Stage = "WATCH" | "EARLY" | "CANDIDATE" | "EXTENDED";

export const FAMILY_LABEL: Record<SetupFamily, string> = {
  supportReversal: "Strong support reversal",
  resistanceReversal: "Strong resistance reversal",
  supportBreakdown: "Support breakdown",
  resistanceBreakout: "Resistance breakout",
  failedBreakdown: "Failed breakdown",
  failedBreakout: "Failed breakout",
};

export interface Check {
  label: string;
  ok: boolean | null;
}

export interface Setup {
  family: SetupFamily;
  /** 1 = CALL setup, -1 = PUT setup. */
  dir: 1 | -1;
  stage: Stage;
  tf: number;
  /** The candle that made the current stage, and its close time. */
  idx: number;
  at: number;
  price: number;
  atr: number;
  zone: Zone;
  grade: ZoneGrade;
  /** WATCH / EARLY: the planned trigger; CANDIDATE: the level that was broken. */
  trigger: number | null;
  invalidation: number | null;
  stop: number | null;
  targets: [number, number, number] | null;
  /** Reward to T1 over risk to the stop, from the trigger. */
  rr: number | null;
  /** ATRs past the trigger now (positive = in the setup's favour). */
  extAtr: number | null;
  checks: Check[];
  note: string;
}

export const r2 = (n: number) => Math.round(n * 100) / 100;
/** Lowest low (d = 1) or highest high (d = -1) over [i, j]: the extreme AGAINST the setup. */
export const worst = (s: Series, i: number, j: number, d: 1 | -1) => (d === 1 ? s.r.l.min(i, j) : s.r.h.max(i, j));
/** Highest high (d = 1) or lowest low (d = -1) over [i, j]: the extreme IN FAVOUR of the setup. */
export const best = (s: Series, i: number, j: number, d: 1 | -1) => (d === 1 ? s.r.h.max(i, j) : s.r.l.min(i, j));
export const low = (s: Series, i: number, d: 1 | -1) => (d === 1 ? s.bars[i].l : s.bars[i].h);
/** The wick against the setup (lower wick for d = 1) and the close location in its favour, as shares of the range. */
export function shape(s: Series, i: number, d: 1 | -1): { wick: number; loc: number; body: number } {
  const b = s.bars[i];
  const rng = b.h - b.l;
  if (!(rng > 0)) return { wick: 0, loc: 0.5, body: 0 };
  return { wick: d === 1 ? (Math.min(b.o, b.c) - b.l) / rng : (b.h - Math.max(b.o, b.c)) / rng, loc: d === 1 ? (b.c - b.l) / rng : (b.h - b.c) / rng, body: (d * (b.c - b.o)) / rng };
}
/** The zone's role just after candle i, replayed from its breaks (zones keep at most two, and those with 3+ flips are dropped, so this is exact). */
export function roleAt(z: Zone, i: number): "support" | "resistance" {
  const other = (r: "support" | "resistance") => (r === "support" ? "resistance" : "support");
  let r = z.flips % 2 === 0 ? z.role : other(z.role);
  for (const f of [z.prevBrokenIdx, z.brokenIdx]) if (f !== null && f <= i) r = other(r);
  return r;
}
/** A decisive close beyond `level` in direction d. */
export const decisive = (s: Series, i: number, level: number, d: 1 | -1, a: number) => {
  const x = shape(s, i, d);
  return d * (s.bars[i].c - level) >= SETUP.breakAtr * a && x.body >= SETUP.body && x.loc >= SETUP.closeLoc;
};

/** Detectors defined on a STRONG level (A, B, D, E, F) cap a pattern at a weaker zone at WATCH. */
export const NEEDS_STRONG: Record<SetupFamily, boolean> = { supportReversal: true, resistanceReversal: true, resistanceBreakout: true, failedBreakdown: true, failedBreakout: true, supportBreakdown: false };

export function make(s: Series, t: number, x: { family: SetupFamily; dir: 1 | -1; stage: Stage; idx: number; zone: Zone; grade: ZoneGrade; trigger: number | null; invalidation: number | null; zones: Zone[]; checks: Check[]; note: string }): Setup {
  const a = s.atr[t];
  const c = s.bars[t].c;
  const d = x.dir;
  const stop = x.invalidation === null ? null : x.invalidation - d * SETUP.buffer * a;
  let stage = x.stage;
  let note = x.note;
  if (NEEDS_STRONG[x.family] && x.grade.grade !== "STRONG" && (stage === "EARLY" || stage === "CANDIDATE")) {
    stage = "WATCH";
    note = `The pattern formed at a ${x.grade.grade.toLowerCase()} zone — WATCH only: this structure confirms only at a STRONG level.`;
  }
  let targets: [number, number, number] | null = null;
  let rr: number | null = null;
  if (x.trigger !== null && stop !== null && d * (x.trigger - stop) > 0) {
    targets = targetsFor(d, x.trigger, stop, x.zones, a);
    rr = r2((d * (targets[0] - x.trigger)) / (d * (x.trigger - stop)));
  }
  const extAtr = x.trigger === null ? null : r2((d * (c - x.trigger)) / a);
  if (stage === "CANDIDATE" && x.trigger !== null) {
    // The best close since confirmation (not the current one): once it ran 1 ATR, it stays DO NOT CHASE.
    const ran = (d * ((d === 1 ? s.r.c.max(x.idx, t) : s.r.c.min(x.idx, t)) - s.bars[x.idx].c)) / a;
    const huge = (d * (s.bars[x.idx].c - x.trigger)) / a;
    if (ran >= SETUP.extAfter || huge >= SETUP.extCandle) stage = "EXTENDED";
  }
  return { family: x.family, dir: d, stage, tf: s.tf, idx: x.idx, at: s.bars[x.idx].t + s.tf * 60_000, price: c, atr: r2(a), zone: x.zone, grade: x.grade, trigger: x.trigger === null ? null : r2(x.trigger), invalidation: x.invalidation === null ? null : r2(x.invalidation), stop: stop === null ? null : r2(stop), targets, rr, extAtr, checks: x.checks, note };
}
