// The daily candles the live daily trend is read from (reality audit, 23 Dec 2026, fix 2).
// The tested rule reads the daily trend (close and EMA20 against EMA50) from long history. Live used to
// build it from 90 days of 30-minute candles -- about 62 sessions -- so its EMA50 still leaned on its
// starting average and the trend read differently on 9% of 4-hour closes (11 tested CALL signals missed,
// 3 extra). Now it comes from the server's daily history (about 270 calendar days, one contract), and with
// too few sessions there is no call rather than a different trend.

import type { Candle } from "../../types";
import type { Bar } from "./series";

const IST_MS = 5.5 * 3600_000;
const DAY = 86_400_000;

/**
 * Finished daily candles needed before the daily trend is read. With 130 sessions the EMA50's starting
 * average weighs under 2% (0.96^80); the live-window replay (scripts/audit/reality.ts, section C) measures
 * how often a shorter or longer window still disagrees with full history.
 */
export const MIN_DAILY_FOR_TREND = 130;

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
