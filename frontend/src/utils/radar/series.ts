// Opportunity Radar: everything read once per candle series -- ATR (14, plus 5 and 20 for volatility
// expansion), range tables, confirmed swing points, and volume against the SAME time of day on earlier
// sessions (MCX volume differs hugely between the morning and the US session, so one threshold for all hours
// would be wrong). Volume that is missing stays unavailable (null); it is never invented.

import { atrSeries, type Bar } from "../strategy/series";
import { pivots, rangesOf, type Pivot, type Ranges } from "./pivots";

const IST_MS = 5.5 * 3600_000;

export interface Series {
  tf: number;
  bars: Bar[];
  atr: number[];
  atr5: number[];
  atr20: number[];
  r: Ranges;
  piv: Pivot[];
  /** Volume / median volume of the same time-of-day slot over the previous 10 sessions; null = unavailable. */
  relVol: (number | null)[];
}

export function makeSeries(bars: Bar[], tf: number): Series {
  const slots = new Map<number, number[]>();
  const relVol: (number | null)[] = bars.map((b) => {
    const ist = new Date(b.t + IST_MS);
    const slot = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    const prev = slots.get(slot) ?? [];
    let out: number | null = null;
    if (b.v > 0 && prev.length >= 5) {
      const s = [...prev].sort((x, y) => x - y);
      const med = s[Math.floor(s.length / 2)];
      out = med > 0 ? Math.round((b.v / med) * 100) / 100 : null;
    }
    if (b.v > 0) slots.set(slot, [...prev, b.v].slice(-10));
    return out;
  });
  return { tf, bars, atr: atrSeries(bars, 14), atr5: atrSeries(bars, 5), atr20: atrSeries(bars, 20), r: rangesOf(bars), piv: pivots(bars), relVol };
}

/** The normaliser for bar i: the ATR known before it (so a big candle does not shrink its own size). */
export const atrBefore = (s: Series, i: number) => (i > 0 && Number.isFinite(s.atr[i - 1]) ? s.atr[i - 1] : s.atr[i]);

/** The last two confirmed swing highs and lows known at bar t (newest last). */
export function lastSwings(s: Series, t: number): { highs: number[]; lows: number[] } {
  const highs: number[] = [];
  const lows: number[] = [];
  for (let k = s.piv.length - 1; k >= 0 && (highs.length < 2 || lows.length < 2); k--) {
    const p = s.piv[k];
    if (p.known > t) continue;
    if (p.kind === "high" && highs.length < 2) highs.unshift(p.price);
    if (p.kind === "low" && lows.length < 2) lows.unshift(p.price);
  }
  return { highs, lows };
}

/** Market structure at bar t from the last two confirmed swings: higher highs and lows = up, lower = down. */
export function trendAt(s: Series, t: number): "up" | "down" | "range" | "unknown" {
  const { highs, lows } = lastSwings(s, t);
  if (highs.length < 2 || lows.length < 2) return "unknown";
  const hh = highs[1] > highs[0];
  const hl = lows[1] > lows[0];
  return hh && hl ? "up" : !hh && !hl ? "down" : "range";
}
