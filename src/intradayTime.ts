// When the 1-minute intraday candles in a list were fetched from the exchange. The in-memory and shared (KV)
// caches in upstox.ts hand out the same list object to every caller, so the time is kept by list identity: a
// fresh fetch carries the moment the request was sent, a shared copy carries the time that copy was made (up to
// 15 s old normally, up to 10 minutes when Upstox refused and an older copy was served). Read-only for callers;
// nothing about the candles themselves changes.

import type { Candle } from "./env";

const fetchedAt = new WeakMap<Candle[], number>();

/** Records when this list's data came from the exchange; returns the same list. */
export function markIntradayTime(candles: Candle[], at: number): Candle[] {
  fetchedAt.set(candles, at);
  return candles;
}

/** When this exact list's data came from the exchange (epoch ms), or null when unknown. */
export const intradayTime = (candles: Candle[] | null | undefined): number | null => (candles ? (fetchedAt.get(candles) ?? null) : null);
