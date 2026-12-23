// Structure engine: EARLY WARNINGS on one candle series at bar t (finished candles only). They flag the first
// signs of a turn or a break -- selling or buying exhaustion, quiet accumulation at support or distribution at
// resistance, displacement candles, momentum speeding up or slowing down, compression, liquidity sweeps -- so a
// setup can be WATCHED before it is confirmed. A warning is never an entry. Sizes in ATRs; constants fixed
// before any history was tested.

import type { Series } from "../radar/series";
import type { Zone } from "../radar/zones";
import { lastSwings } from "../radar/series";
import { barStat, isDisplacement } from "../radar/momentum";
import type { ZoneGrade } from "./grade";

export const EARLY = { moveAtr: 2, moveBars: 12, wick: 0.4, nearAtr: 0.6, quiet: 0.85, squeeze: 0.7, squeezeBars: 12, squeezeRange: 3, velBars: 3, vel: 1, accel: 0.5, decelFrom: 1.5, sweepAtr: 0.1 } as const;

export type WarningKind =
  | "SELLING EXHAUSTION"
  | "BUYING EXHAUSTION"
  | "ACCUMULATION NEAR SUPPORT"
  | "DISTRIBUTION NEAR RESISTANCE"
  | "BULLISH DISPLACEMENT"
  | "BEARISH DISPLACEMENT"
  | "MOMENTUM ACCELERATING"
  | "MOMENTUM DECELERATING"
  | "COMPRESSION"
  | "LIQUIDITY SWEEP BELOW"
  | "LIQUIDITY SWEEP ABOVE";

export interface Warning {
  kind: WarningKind;
  /** The direction it points to (1 up, -1 down, 0 none yet: compression away from any level). */
  dir: 1 | -1 | 0;
  idx: number;
  note: string;
}

/** Exhaustion of a move AGAINST `d` (d = 1: a sell-off running out). */
function exhaustion(s: Series, t: number, d: 1 | -1): string | null {
  const a = s.atr[t];
  const start = d === 1 ? s.r.h.max(t - EARLY.moveBars, t - 1) : s.r.l.min(t - EARLY.moveBars, t - 1);
  const ext = d === 1 ? s.r.l.min(t - 1, t) : s.r.h.max(t - 1, t);
  if ((d * (start - ext)) / a < EARLY.moveAtr) return null;
  // The extreme must be at the last two candles (the move is still at its end).
  const winExt = d === 1 ? s.r.l.min(t - EARLY.moveBars, t) : s.r.h.max(t - EARLY.moveBars, t);
  if (ext !== winExt) return null;
  for (const i of [t, t - 1]) {
    const b = s.bars[i];
    const rng = b.h - b.l;
    if (rng <= 0) continue;
    const wick = d === 1 ? (Math.min(b.o, b.c) - b.l) / rng : (b.h - Math.max(b.o, b.c)) / rng;
    const loc = d === 1 ? (b.c - b.l) / rng : (b.h - b.c) / rng;
    if (wick >= EARLY.wick && loc >= 0.5) return `long ${d === 1 ? "lower" : "upper"} wick at the ${d === 1 ? "low" : "high"} after a ${((d * (start - ext)) / a).toFixed(1)} ATR ${d === 1 ? "fall" : "rise"}`;
  }
  const x = [barStat(s, t - 2), barStat(s, t - 1), barStat(s, t)];
  if (x.every((q) => q.dir === -d) && x[0].rangeAtr > x[1].rangeAtr && x[1].rangeAtr > x[2].rangeAtr && x[2].rangeAtr < 0.6) return `${d === 1 ? "selling" : "buying"} candles shrinking at the ${d === 1 ? "low" : "high"}`;
  return null;
}

/** Quiet holding at a support (d = 1) or resistance (d = -1) zone with closes leaning its way. */
function absorption(s: Series, t: number, z: Zone, d: 1 | -1): boolean {
  const a = s.atr[t];
  const c = s.bars[t].c;
  const edge = d === 1 ? z.upper : z.lower;
  if ((d * (c - edge)) / a > EARLY.nearAtr || (d * (c - (d === 1 ? z.lower : z.upper))) / a < -0.25) return false;
  if (!(s.atr20[t] > 0) || s.atr5[t] / s.atr20[t] > EARLY.quiet) return false;
  const held = d === 1 ? s.r.l.min(t - 5, t) >= z.lower - 0.25 * a : s.r.h.max(t - 5, t) <= z.upper + 0.25 * a;
  let lean = 0;
  for (let i = t - 5; i <= t; i++) {
    const loc = barStat(s, i).closeLoc;
    if (d === 1 ? loc >= 0.5 : loc <= 0.5) lean++;
  }
  return held && lean >= 4;
}

export function warningsAt(s: Series, t: number, zones: Zone[], grades: Map<string, ZoneGrade>): Warning[] {
  const a = s.atr[t];
  if (!(a > 0) || t < 30) return [];
  const out: Warning[] = [];
  const c = s.bars[t].c;
  for (const d of [1, -1] as const) {
    const ex = exhaustion(s, t, d);
    if (ex) out.push({ kind: d === 1 ? "SELLING EXHAUSTION" : "BUYING EXHAUSTION", dir: d, idx: t, note: ex });
    const z = zones.find((q) => q.role === (d === 1 ? "support" : "resistance") && grades.get(q.id)?.grade !== "WEAK" && absorption(s, t, q, d));
    if (z) out.push({ kind: d === 1 ? "ACCUMULATION NEAR SUPPORT" : "DISTRIBUTION NEAR RESISTANCE", dir: d, idx: t, note: `quiet candles holding ${d === 1 ? "above support" : "under resistance"} with closes leaning ${d === 1 ? "up" : "down"}` });
    for (const i of [t, t - 1]) {
      if (isDisplacement(s, i, d)) {
        out.push({ kind: d === 1 ? "BULLISH DISPLACEMENT" : "BEARISH DISPLACEMENT", dir: d, idx: i, note: "a wide candle closing near its extreme" });
        break;
      }
    }
  }
  const v = (s.bars[t].c - s.bars[t - EARLY.velBars].c) / a;
  const vPrev = (s.bars[t - EARLY.velBars].c - s.bars[t - 2 * EARLY.velBars].c) / a;
  if (Math.abs(v) >= EARLY.vel && Math.sign(v) * (v - vPrev) >= EARLY.accel) out.push({ kind: "MOMENTUM ACCELERATING", dir: v > 0 ? 1 : -1, idx: t, note: `${Math.abs(v).toFixed(1)} ATR in ${EARLY.velBars} candles, faster than before` });
  if (Math.abs(vPrev) >= EARLY.decelFrom && Math.sign(v) === Math.sign(vPrev) && Math.abs(v) <= 0.5 * Math.abs(vPrev)) out.push({ kind: "MOMENTUM DECELERATING", dir: vPrev > 0 ? -1 : 1, idx: t, note: `the ${vPrev > 0 ? "rise" : "fall"} slowed from ${Math.abs(vPrev).toFixed(1)} to ${Math.abs(v).toFixed(1)} ATR per ${EARLY.velBars} candles` });
  if (s.atr20[t] > 0 && s.atr5[t] / s.atr20[t] <= EARLY.squeeze && s.r.h.max(t - EARLY.squeezeBars + 1, t) - s.r.l.min(t - EARLY.squeezeBars + 1, t) <= EARLY.squeezeRange * s.atr20[t]) {
    const res = zones.find((q) => q.role === "resistance" && q.lower >= c && q.lower - c <= a);
    const sup = zones.find((q) => q.role === "support" && q.upper <= c && c - q.upper <= a);
    const dir = res && !sup ? 1 : sup && !res ? -1 : 0;
    out.push({ kind: "COMPRESSION", dir, idx: t, note: `range squeezed (ATR5/ATR20 ${(s.atr5[t] / s.atr20[t]).toFixed(2)})${dir === 1 ? " just under resistance" : dir === -1 ? " just above support" : ""}` });
  }
  const { highs, lows } = lastSwings(s, t);
  for (const i of [t, t - 1]) {
    const b = s.bars[i];
    const lo = lows[lows.length - 1];
    const hi = highs[highs.length - 1];
    if (lo !== undefined && b.l < lo - EARLY.sweepAtr * a && b.c > lo) {
      out.push({ kind: "LIQUIDITY SWEEP BELOW", dir: 1, idx: i, note: "wick under the last swing low, closed back above it" });
      break;
    }
    if (hi !== undefined && b.h > hi + EARLY.sweepAtr * a && b.c < hi) {
      out.push({ kind: "LIQUIDITY SWEEP ABOVE", dir: -1, idx: i, note: "wick over the last swing high, closed back below it" });
      break;
    }
  }
  return out;
}
