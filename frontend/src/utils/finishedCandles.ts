// The finished 5-minute candles at a given time, kept as the SAME array while that set is unchanged. The Opportunity
// Radar and the observation engines on Ai Happy read finished candles only, so the still-forming candle -- different
// on every 15-second refresh in market hours -- must not make them all recompute. React Query keeps unchanged candles
// as the same objects between refreshes, so comparing by identity is exact: a corrected candle is a new object and is
// picked up at once.

import type { Candle } from "../types";

export const finishedAt = (c5: Candle[], at: number): Candle[] => c5.filter((c) => Date.parse(c.date) + 5 * 60_000 <= at);

/** `prev` when it holds exactly the candles finished at `at`, otherwise that new set. */
export function keepFinished(prev: Candle[] | undefined, c5: Candle[], at: number): Candle[] {
  const done = finishedAt(c5, at);
  return prev && prev.length === done.length && prev.every((c, i) => c === done[i]) ? prev : done;
}

/** The last half-hour boundary: 30-minute and 1-hour MCX candles only ever finish on one (IST is UTC + 5:30). */
export const halfHourOf = (ms: number) => Math.floor(ms / 1_800_000) * 1_800_000;
