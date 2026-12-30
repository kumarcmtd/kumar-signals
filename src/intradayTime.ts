// When intraday candles were fetched from Upstox and where a list came from. The WeakMaps keep metadata attached
// to the exact shared array without mutating candle values; statusByInstrument also covers an unavailable feed.

import type { Candle } from "./env";

export type IntradayFeedSource = "UPSTOX" | "SHARED_CACHE" | "STALE_FALLBACK" | "UNAVAILABLE";

export interface IntradayFeedStatus {
  source: IntradayFeedSource;
  /** Timestamp used to decide whether a candle had finished when it arrived from the exchange. */
  dataAt: number | null;
  /** When this Worker most recently checked or reused the feed. */
  checkedAt: number;
  lastAttemptAt: number | null;
  lastSuccessAt: number | null;
  /** The latest refresh failure. Cleared only by a successful Upstox refresh. */
  lastError: string | null;
}

const fetchedAt = new WeakMap<Candle[], number>();
const statusByList = new WeakMap<Candle[], IntradayFeedStatus>();
const statusByInstrument = new Map<string, IntradayFeedStatus>();

/** Records when this list's data came from the exchange; returns the same list. */
export function markIntradayTime(candles: Candle[], at: number, status?: IntradayFeedStatus): Candle[] {
  fetchedAt.set(candles, at);
  if (status) statusByList.set(candles, status);
  return candles;
}

/** When this exact list's data came from the exchange (epoch ms), or null when unknown. */
export const intradayTime = (candles: Candle[] | null | undefined): number | null => (candles ? (fetchedAt.get(candles) ?? null) : null);

/** Diagnostics attached to this exact response array. */
export const intradayListStatus = (candles: Candle[] | null | undefined): IntradayFeedStatus | null =>
  (candles ? statusByList.get(candles) ?? null : null);

/** Remember the latest state for the instrument, including when Upstox returned no usable rows. */
export function setIntradayFeedStatus(instrumentKey: string, status: IntradayFeedStatus): void {
  if (statusByInstrument.size > 32 && !statusByInstrument.has(instrumentKey)) statusByInstrument.clear();
  statusByInstrument.set(instrumentKey, status);
}

/** Latest feed state for an instrument in this Worker isolate. */
export const getIntradayFeedStatus = (instrumentKey: string): IntradayFeedStatus | null =>
  statusByInstrument.get(instrumentKey) ?? null;
