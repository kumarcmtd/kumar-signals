// The Strategy Competition Arena: five strategy families compared on the same
// history, with the same costs and the same train / validation / out-of-sample
// split (scripts/audit/pro.ts). Four reuse the audited strategy functions; the
// fifth, Volatility adaptive, switches between them by volatility -- defined
// here before any result was seen, and never tuned on one.

import type { StratCtx } from "./context";
import { breakout, emaMomentum, trendPullback, vwapReversion, type Signal, type StratParams } from "./strategies";

export type ArenaId = "trend_following" | "breakout" | "vwap_reversal" | "momentum" | "volatility_adaptive";

/** Breakouts when volatility is high, VWAP reversal when it is low, trend pullbacks in between. */
export function volatilityAdaptive(x: StratCtx, i: number, p: StratParams): Signal | null {
  const v = x.volRank[i];
  if (!Number.isFinite(v)) return null;
  return v >= 2 / 3 ? breakout(x, i, p) : v <= 1 / 3 ? vwapReversion(x, i, p) : trendPullback(x, i, p);
}

export const ARENA: Record<ArenaId, { name: string; idea: string; fn: (x: StratCtx, i: number, p: StratParams) => Signal | null }> = {
  trend_following: { name: "Trend following", idea: "A pullback to EMA20 in a strong, stacked trend that turns back with it", fn: trendPullback },
  breakout: { name: "Breakout", idea: "A strong close beyond the 20-candle range on high volume", fn: breakout },
  vwap_reversal: { name: "VWAP reversal", idea: "In a quiet, sideways market, a stretch from VWAP with RSI extreme that turns back", fn: vwapReversion },
  momentum: { name: "Momentum", idea: "EMA20 over EMA50 with RSI crossing 55 (45 for PE)", fn: emaMomentum },
  volatility_adaptive: { name: "Volatility adaptive", idea: "Breakouts when volatility is high, VWAP reversal when low, trend pullbacks in between", fn: volatilityAdaptive },
};
