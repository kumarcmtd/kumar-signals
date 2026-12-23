// The market regime on one timeframe, from finished candles only, read from
// several indicators together -- never one alone: the EMA 20/50/200 stack,
// ADX (trend strength), RSI (momentum), ATR rank (volatility), VWAP, volume
// and price structure (higher highs / lower lows). Shared by Ai Happy and the
// backtest (scripts/audit/pro.ts), so both read the market the same way.

import type { StratCtx } from "./context";

export type TrendRegime = "strong_bull" | "bull" | "sideways" | "bear" | "strong_bear";
export type VolRegime = "high" | "normal" | "low";

export interface Regime {
  trend: TrendRegime;
  vol: VolRegime;
  /** A close beyond the last 20 candles' range on above-average volume. */
  breakout: "up" | "down" | null;
  /** Momentum turning after an extreme: RSI was 70+ (30-) lately, now back through EMA20. */
  reversal: "up" | "down" | null;
  /** A close beyond the 20-candle range in the last 3 candles that has fallen back inside (a failed breakout). */
  falseBreakout: "up" | "down" | null;
  label: string;
  evidence: string[];
  adx: number;
  rsi: number;
  atrPct: number;
  volRank: number;
}

const TREND_LABEL: Record<TrendRegime, string> = {
  strong_bull: "Strong bullish trend",
  bull: "Bullish lean",
  sideways: "Sideways",
  bear: "Bearish lean",
  strong_bear: "Strong bearish trend",
};

/** The regime at candle i, or null while an indicator is still warming up. */
export function regimeAt(x: StratCtx, i: number): Regime | null {
  const b = x.bars;
  if (i < 20) return null;
  const c = x.close[i];
  const vals = [x.ema20[i], x.ema50[i], x.ema200[i], x.adx[i], x.rsi[i], x.atr[i], x.vwap[i], x.volRank[i], x.dcHi[i], x.dcLo[i]];
  if (!vals.every(Number.isFinite)) return null;
  let hi1 = -Infinity, lo1 = Infinity, hi2 = -Infinity, lo2 = Infinity;
  for (let k = i - 9; k <= i; k++) {
    hi1 = Math.max(hi1, b[k].h);
    lo1 = Math.min(lo1, b[k].l);
  }
  for (let k = i - 19; k <= i - 10; k++) {
    hi2 = Math.max(hi2, b[k].h);
    lo2 = Math.min(lo2, b[k].l);
  }
  const higher = hi1 > hi2 && lo1 > lo2;
  const lower = hi1 < hi2 && lo1 < lo2;
  const stackUp = x.ema20[i] > x.ema50[i] && x.ema50[i] > x.ema200[i];
  const stackDn = x.ema20[i] < x.ema50[i] && x.ema50[i] < x.ema200[i];
  const adx = x.adx[i];
  const rsi = x.rsi[i];

  let trend: TrendRegime;
  if (adx >= 25 && stackUp && c > x.ema50[i] && rsi >= 50 && higher) trend = "strong_bull";
  else if (adx >= 25 && stackDn && c < x.ema50[i] && rsi <= 50 && lower) trend = "strong_bear";
  else if (adx < 18) trend = "sideways";
  else if (x.ema20[i] > x.ema50[i] && c > x.ema50[i]) trend = "bull";
  else if (x.ema20[i] < x.ema50[i] && c < x.ema50[i]) trend = "bear";
  else trend = "sideways";

  const vr = x.volRank[i];
  const vol: VolRegime = vr >= 0.8 ? "high" : vr <= 0.2 ? "low" : "normal";
  const volume = x.volAvg[i] > 0 ? b[i].v / x.volAvg[i] : null;
  const busy = volume !== null && volume >= 1.3;
  const breakout = c > x.dcHi[i] && busy ? "up" : c < x.dcLo[i] && busy ? "down" : null;
  let rsiMax = -Infinity, rsiMin = Infinity;
  for (let k = i - 5; k < i; k++) {
    if (!Number.isFinite(x.rsi[k])) continue;
    rsiMax = Math.max(rsiMax, x.rsi[k]);
    rsiMin = Math.min(rsiMin, x.rsi[k]);
  }
  const reversal = rsiMax >= 70 && rsi < 60 && c < x.ema20[i] ? "down" : rsiMin <= 30 && rsi > 40 && c > x.ema20[i] ? "up" : null;

  let falseBreakout: "up" | "down" | null = null;
  if (!breakout) {
    for (let k = i - 3; k < i; k++) {
      if (k < 1 || !Number.isFinite(x.dcHi[k]) || !Number.isFinite(x.dcLo[k])) continue;
      if (x.close[k] > x.dcHi[k] && c < x.dcHi[k]) falseBreakout = "up";
      else if (x.close[k] < x.dcLo[k] && c > x.dcLo[k]) falseBreakout = "down";
    }
  }
  const atrPct = (x.atr[i] / c) * 100;
  const label = breakout ? `Breakout ${breakout}` : falseBreakout ? `False breakout ${falseBreakout}` : reversal ? `Possible reversal ${reversal}` : TREND_LABEL[trend];
  const evidence = [
    stackUp ? "EMA 20 > 50 > 200" : stackDn ? "EMA 20 < 50 < 200" : "EMAs tangled",
    `ADX ${adx.toFixed(0)} (${adx >= 25 ? "trending" : adx < 18 ? "no trend" : "weak trend"})`,
    `RSI ${rsi.toFixed(0)}`,
    `ATR ${atrPct.toFixed(2)}% (${Math.round(vr * 100)}th pct — ${vol} volatility)`,
    c > x.vwap[i] ? "Above VWAP" : "Below VWAP",
    volume === null ? "Volume —" : `Volume ${volume.toFixed(1)}× avg`,
    higher ? "Higher highs & lows" : lower ? "Lower highs & lows" : "No clear structure",
    ...(falseBreakout ? [`Broke ${falseBreakout === "up" ? "above" : "below"} the range, then fell back inside`] : []),
  ];
  return { trend, vol, breakout, reversal, falseBreakout, label, evidence, adx, rsi, atrPct, volRank: vr };
}
