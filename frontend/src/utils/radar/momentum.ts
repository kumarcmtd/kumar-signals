// Opportunity Radar: the momentum engine. It looks for the START of a move (a displacement candle that breaks
// swing structure, or closes building in one direction with expanding volatility) and flags a move that is
// already too far gone to chase. Every size is in ATRs. Constants fixed before any history was tested.

import { atrBefore, lastSwings, type Series } from "./series";

export const MOMO = {
  /** A displacement candle: range >= 1.5 ATR, body >= 60% of the range, close in the top (bottom) 30%. */
  dispRange: 1.5,
  dispBody: 0.6,
  dispClose: 0.7,
  /** Volatility expansion: ATR(5) / ATR(20). */
  expansion: 1.2,
  /** From the move's start (lowest low / highest high of the last 10 candles). */
  exhaustAtr: 3,
  extendedAtr: 4,
} as const;

export type MomentumState = "MOMENTUM BUILDING" | "BULLISH DISPLACEMENT" | "BEARISH DISPLACEMENT" | "BULLISH CONTINUATION" | "BEARISH CONTINUATION" | "MOMENTUM EXHAUSTION" | "MOVE TOO EXTENDED";

export interface BarStat {
  rangeAtr: number;
  body: number;
  closeLoc: number;
  dir: 1 | -1 | 0;
}

export function barStat(s: Series, i: number): BarStat {
  const b = s.bars[i];
  const a = atrBefore(s, i);
  const rng = b.h - b.l;
  return { rangeAtr: a > 0 ? rng / a : 0, body: rng > 0 ? Math.abs(b.c - b.o) / rng : 0, closeLoc: rng > 0 ? (b.c - b.l) / rng : 0.5, dir: b.c > b.o ? 1 : b.c < b.o ? -1 : 0 };
}

/** A strong candle in direction `dir` (1 up, -1 down). */
export function isDisplacement(s: Series, i: number, dir: 1 | -1, minRange: number = MOMO.dispRange): boolean {
  if (i < 1) return false;
  const x = barStat(s, i);
  return x.dir === dir && x.rangeAtr >= minRange && x.body >= MOMO.dispBody && (dir === 1 ? x.closeLoc >= MOMO.dispClose : x.closeLoc <= 1 - MOMO.dispClose);
}

export const expanding = (s: Series, t: number) => s.atr20[t] > 0 && s.atr5[t] / s.atr20[t] >= MOMO.expansion;

export interface Momentum {
  state: MomentumState | null;
  dir: 1 | -1 | 0;
  /** The displacement candle behind it, if any. */
  idx: number | null;
  /** ATRs travelled from the move's start. */
  extAtr: number;
}

export function momentumAt(s: Series, t: number): Momentum {
  const none: Momentum = { state: null, dir: 0, idx: null, extAtr: 0 };
  if (t < 25 || !(s.atr[t] > 0)) return none;
  const a = s.atr[t];
  const b = s.bars;
  const c = b[t].c;
  const lo = s.r.l.min(t - 10, t);
  const hi = s.r.h.max(t - 10, t);
  const upExt = (c - lo) / a;
  const dnExt = (hi - c) / a;
  const dir: 1 | -1 = upExt >= dnExt ? 1 : -1;
  const ext = dir === 1 ? upExt : dnExt;
  const last = barStat(s, t);
  if (ext >= MOMO.extendedAtr) return { state: "MOVE TOO EXTENDED", dir, idx: null, extAtr: ext };
  const wickAgainst = dir === 1 ? 1 - last.closeLoc : last.closeLoc;
  if (ext >= MOMO.exhaustAtr && wickAgainst >= 0.5) return { state: "MOMENTUM EXHAUSTION", dir, idx: null, extAtr: ext };
  const { highs, lows } = lastSwings(s, t);
  for (let i = t; i >= t - 2; i--) {
    for (const d of [1, -1] as const) {
      if (!isDisplacement(s, i, d)) continue;
      const broke = d === 1 ? highs.length > 0 && b[i].c > highs[highs.length - 1] : lows.length > 0 && b[i].c < lows[lows.length - 1];
      if (broke && (d === 1 ? c > (b[i].h + b[i].l) / 2 : c < (b[i].h + b[i].l) / 2)) return { state: d === 1 ? "BULLISH DISPLACEMENT" : "BEARISH DISPLACEMENT", dir: d, idx: i, extAtr: ext };
    }
  }
  for (let i = t - 3; i >= t - 10; i--) {
    for (const d of [1, -1] as const) {
      if (!isDisplacement(s, i, d)) continue;
      const mid = (b[i].h + b[i].l) / 2;
      const held = d === 1 ? s.r.l.min(i + 1, t) > mid : s.r.h.max(i + 1, t) < mid;
      const fresh = d === 1 ? c > s.r.h.max(i, t - 1) : c < s.r.l.min(i, t - 1);
      if (held && fresh) return { state: d === 1 ? "BULLISH CONTINUATION" : "BEARISH CONTINUATION", dir: d, idx: i, extAtr: ext };
    }
  }
  const up3 = b[t].c > b[t - 1].c && b[t - 1].c > b[t - 2].c && b[t - 2].c > b[t - 3].c;
  const dn3 = b[t].c < b[t - 1].c && b[t - 1].c < b[t - 2].c && b[t - 2].c < b[t - 3].c;
  if (expanding(s, t) && up3 && c > s.r.h.max(t - 5, t - 1)) return { state: "MOMENTUM BUILDING", dir: 1, idx: null, extAtr: ext };
  if (expanding(s, t) && dn3 && c < s.r.l.min(t - 5, t - 1)) return { state: "MOMENTUM BUILDING", dir: -1, idx: null, extAtr: ext };
  return { ...none, extAtr: ext };
}
