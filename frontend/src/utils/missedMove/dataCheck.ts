// Missed-move engine input check, shared by the page and the server. Duplicate candles are dropped (the last copy
// of a timestamp kept), malformed ones removed, gaps inside a session counted as missing candles, and a session
// open gap measured -- all reported, never filled in or invented. A stale feed pauses the engine (engine.ts).

import type { Candle } from "../../types";

export interface DataHealth {
  duplicates: number;
  malformed: number;
  /** Missing 5-minute candles inside sessions over the last 24 hours. */
  missing: number;
  /** The last finished 5-minute candle's range over the ATR before it (sudden volatility). */
  shock: number | null;
  /** Minutes since the last finished 5-minute candle closed, and whether that is stale while the market is open. */
  ageMin: number | null;
  stale: boolean;
}

export function cleanCandles(cs: Candle[] | undefined): { candles: Candle[]; duplicates: number; malformed: number } {
  if (!cs?.length) return { candles: [], duplicates: 0, malformed: 0 };
  const byT = new Map<number, Candle>();
  let malformed = 0;
  let duplicates = 0;
  for (const c of cs) {
    const t = Date.parse(c.date);
    const px = [c.open, c.high, c.low, c.close];
    if (!Number.isFinite(t) || !px.every((v) => Number.isFinite(v) && v > 0) || c.high < Math.max(c.open, c.close) || c.low > Math.min(c.open, c.close)) {
      malformed++;
      continue;
    }
    if (byT.has(t)) duplicates++;
    byT.set(t, c);
  }
  return { candles: [...byT.entries()].sort((p, q) => p[0] - q[0]).map((e) => e[1]), duplicates, malformed };
}

/** Gaps longer than one candle and shorter than 2 hours in the last 24 hours (a session break is longer). */
export function missingCandles(cs: Candle[], stepMin: number, now: number): number {
  const step = stepMin * 60_000;
  let n = 0;
  for (let i = 1; i < cs.length; i++) {
    const t = Date.parse(cs[i].date);
    if (now - t > 24 * 3600_000) continue;
    const gap = t - Date.parse(cs[i - 1].date);
    if (gap > step && gap < 2 * 3600_000) n += Math.round(gap / step) - 1;
  }
  return n;
}
