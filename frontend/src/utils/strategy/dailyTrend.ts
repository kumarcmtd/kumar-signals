// The daily candles the live daily trend is read from (reality audit, 23 Dec 2026, fix 2).
// The tested rule reads the daily trend (close and EMA20 against EMA50) from long history. Live used to
// build it from 90 days of 30-minute candles -- about 62 sessions -- so its EMA50 still leaned on its
// starting average and the trend read differently on 9% of 4-hour closes (11 tested CALL signals missed).
// Now it comes from the server's daily history: up to 270 calendar days, but of ONE futures contract, and
// MCX lists each contract about six months before it expires, so the nearest contract usually has some
// 105-125 sessions. With too few sessions there is no call rather than a different trend.

import type { Candle } from "../../types";
import type { Bar } from "./series";

const IST_MS = 5.5 * 3600_000;
const DAY = 86_400_000;

/**
 * Finished daily candles needed before the daily trend is read. 90 is what the nearest contract can
 * still provide right after a roll; the EMA50's starting average then weighs about 20%, falling as the
 * contract ages. Measured by the live-window replay on 2017-2026 (scripts/audit/fixcheck.ts, section
 * 2, run 51223704632; 7,014 four-hour closes): the old 62-session window changed 25 signals; 90 daily
 * candles change 14, a typical 110 change 5, and 270 days (more than one contract has) none. Asking
 * for 110 would mean about a week of NO TRADE after every monthly roll.
 */
export const MIN_DAILY_FOR_TREND = 90;

/** One bar per IST day before today, keyed at 09:00 IST like the backtest's daily bars; null when no history was given. */
export function dailyBarsFrom(daily: Candle[] | undefined, now: number): Bar[] | null {
  if (!daily) return null;
  const today = Math.floor((now + IST_MS) / DAY);
  const rows = daily
    .map((c) => ({ c, t: Date.parse(c.date) }))
    .filter((x) => Number.isFinite(x.t) && [x.c.open, x.c.high, x.c.low, x.c.close].every((v) => typeof v === "number" && v > 0))
    .sort((a, b) => a.t - b.t);
  const out: Bar[] = [];
  let last = -1;
  for (const { c, t } of rows) {
    const d = Math.floor((t + IST_MS) / DAY);
    if (d >= today || d === last) continue;
    last = d;
    out.push({ t: d * DAY - IST_MS + 9 * 3600_000, o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 });
  }
  return out;
}
