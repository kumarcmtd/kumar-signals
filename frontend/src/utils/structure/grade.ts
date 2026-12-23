// Structure engine: grades each support/resistance zone STRONG / MODERATE / WEAK. Touches alone can never make a
// zone STRONG: it also needs real rejections (price moving away after the tests) and at least one more piece
// of evidence -- a sweep or failed break that was defended, an old role flip that held on retest, or volume at
// the tests. Old, stale or weakening levels lose points. Reads only candles up to bar t (the radar's causal
// zones and confirmed swing points). Constants fixed before any history was tested.

import type { Series } from "../radar/series";
import { ZONE, type Zone } from "../radar/zones";

export const GRADE = { strongReact: 1.5, okReact: 0.8, staleBars: 150, sweepAtr: 0.1, sweepMaxAtr: 0.6, volRel: 1.3, failBars: 8 } as const;

export type Grade = "STRONG" | "MODERATE" | "WEAK";

export interface ZoneGrade {
  grade: Grade;
  points: number;
  /** Distinct tests and the average move away after them (ATRs). */
  tests: number;
  reaction: number;
  /** Candles since its first swing point, and since its last test. */
  ageBars: number;
  sinceTest: number;
  /** Swing wicks beyond it that closed back on its side (defended sweeps). */
  sweeps: number;
  /** A close through it that was reversed within GRADE.failBars candles. */
  failedBreaks: number;
  /** Tests after a role flip (old resistance holding as support, or the reverse). */
  retestsHeld: number;
  flipped: boolean;
  /** Median same-time-of-day relative volume at its tests; null = no volume data (never invented). */
  vol: number | null;
  /** Distance from the close at t, ATRs (0 when inside). */
  distAtr: number;
  why: string[];
}

function indexAt(s: Series, t: number, at: number): number {
  let lo = 0;
  let hi = t;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (s.bars[mid].t < at) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function gradeZone(s: Series, t: number, z: Zone): ZoneGrade {
  const a = s.atr[t];
  const c = s.bars[t].c;
  const sup = z.role === "support";
  const from = Math.max(0, t - ZONE.lookback);
  const first = indexAt(s, t, z.firstAt);
  let sweeps = 0;
  let retestsHeld = 0;
  let lastHeld = -1;
  const vols: number[] = [];
  // Swing points come ordered by bar index: start at the window by binary search (the audit replays every candle).
  let k0 = 0;
  let k1 = s.piv.length;
  while (k0 < k1) {
    const mid = (k0 + k1) >> 1;
    if (s.piv[mid].i < from) k0 = mid + 1;
    else k1 = mid;
  }
  for (let k = k0; k < s.piv.length && s.piv[k].i <= t; k++) {
    const p = s.piv[k];
    if (p.known > t) continue;
    const inZone = p.price >= z.lower && p.price <= z.upper;
    if (inZone && s.relVol[p.i] !== null && s.relVol[p.i] !== undefined) vols.push(s.relVol[p.i] as number);
    // A sweep: a swing wick beyond the zone's defended edge that closed back on the zone's side.
    if (sup && p.kind === "low" && p.price < z.lower - GRADE.sweepAtr * a && p.price >= z.lower - GRADE.sweepMaxAtr * a && s.bars[p.i].c >= z.lower) sweeps++;
    if (!sup && p.kind === "high" && p.price > z.upper + GRADE.sweepAtr * a && p.price <= z.upper + GRADE.sweepMaxAtr * a && s.bars[p.i].c <= z.upper) sweeps++;
    // Tests after the last role flip, counted only when price left the zone in between (distinct).
    if (z.flips === 1 && z.brokenIdx !== null && p.i > z.brokenIdx && inZone && p.kind === (sup ? "low" : "high")) {
      const away = lastHeld < 0 ? Infinity : Math.max(s.r.h.max(lastHeld + 1, p.i - 1) - z.upper, z.lower - s.r.l.min(lastHeld + 1, p.i - 1));
      if (away >= ZONE.leaveAtr * a) {
        retestsHeld++;
        lastHeld = p.i;
      }
    }
  }
  vols.sort((x, y) => x - y);
  const vol = vols.length ? vols[Math.floor(vols.length / 2)] : null;
  const failedBreaks = z.flips === 2 && z.brokenIdx !== null && z.prevBrokenIdx !== null && z.brokenIdx - z.prevBrokenIdx <= GRADE.failBars ? 1 : 0;
  const flipped = z.flips === 1;
  const sinceTest = t - z.lastTestIdx;
  const testPts = z.tests >= 3 ? 2 : z.tests === 2 ? 1 : 0;
  const reactPts = z.reaction >= GRADE.strongReact ? 2 : z.reaction >= GRADE.okReact ? 1 : 0;
  const defended = sweeps > 0 || failedBreaks > 0 ? 1 : 0;
  const flipPts = flipped && retestsHeld > 0 ? 1 : 0;
  const volPts = vol !== null && vol >= GRADE.volRel ? 1 : 0;
  const stale = sinceTest > GRADE.staleBars ? 1 : 0;
  const weak = z.status === "weakened" ? 1 : 0;
  const points = testPts + reactPts + defended + flipPts + volPts - stale - weak;
  const grade: Grade = points >= 4 && reactPts >= 1 && (z.tests >= 2 || flipPts > 0) ? "STRONG" : points >= 2 ? "MODERATE" : "WEAK";
  const why = [
    `tested ${z.tests}×`,
    `moved away ${z.reaction} ATR after tests`,
    sweeps ? `${sweeps} sweep${sweeps > 1 ? "s" : ""} reclaimed` : "",
    failedBreaks ? "a break through it failed" : "",
    flipPts ? `old ${sup ? "resistance" : "support"} held on retest` : "",
    vol === null ? "volume n/a" : volPts ? `volume ${vol}× at tests` : "",
    stale ? `last test ${sinceTest} candles ago` : "",
    weak ? "weaker rebounds each test" : "",
  ].filter(Boolean);
  const distAtr = a > 0 ? Math.round((c > z.upper ? (c - z.upper) / a : c < z.lower ? (z.lower - c) / a : 0) * 100) / 100 : 0;
  return { grade, points, tests: z.tests, reaction: z.reaction, ageBars: t - first, sinceTest, sweeps, failedBreaks, retestsHeld, flipped, vol, distAtr, why };
}

/** Grades for every zone of a scan, by zone id. */
export const gradeAll = (s: Series, t: number, zones: Zone[]) => new Map(zones.map((z) => [z.id, gradeZone(s, t, z)]));
