// The candidate strategies, one function each. Every function looks only at
// candle i and earlier (finished candles), and returns a call with levels on
// the futures price -- or null. They are kept separate so each can be tested,
// compared and switched on or off on its own evidence (scripts/audit).

import type { StratCtx } from "./context";
import { easternToInstant } from "../timeProfileEngine";

export type StrategyId = "trend_pullback" | "breakout" | "breakout_retest" | "vwap_reversion" | "supertrend_flip" | "ema_momentum" | "us_open_range" | "exhaustion_reversal";

export interface StratParams {
  /** Widest stop, in ATRs (a structural stop is used when tighter). */
  stopAtr: number;
  /** Target as a multiple of the risk. */
  targetR: number;
}

export interface Signal {
  strategy: StrategyId;
  side: "CE" | "PE";
  /** Futures price at the signal candle's close. */
  ref: number;
  stop: number;
  target: number;
  reasons: string[];
}

const ok = (...v: number[]) => v.every((x) => Number.isFinite(x));
const r1 = (n: number) => Math.round(n * 100) / 100;

/** Levels from a raw stop distance: no tighter than half an ATR, no wider than stopAtr ATRs. */
function make(strategy: StrategyId, side: "CE" | "PE", ref: number, rawStop: number, atr: number, p: StratParams, reasons: string[]): Signal {
  const dist = Math.min(p.stopAtr * atr, Math.max(0.5 * atr, rawStop));
  const s = side === "CE" ? 1 : -1;
  return { strategy, side, ref, stop: r1(ref - s * dist), target: r1(ref + s * p.targetR * dist), reasons };
}

/** Strong trend (ADX 22+, EMA 20/50/200 stacked, higher timeframe not against): a pullback to EMA20 that turns back with the trend. */
export function trendPullback(x: StratCtx, i: number, p: StratParams): Signal | null {
  if (i < 3) return null;
  const b = x.bars;
  const bar = b[i];
  const a = x.atr[i];
  if (!ok(a, x.ema20[i], x.ema50[i], x.ema200[i], x.adx[i]) || x.adx[i] < 22) return null;
  const range = bar.h - bar.l;
  if (range <= 0) return null;
  if (x.ema20[i] > x.ema50[i] && x.ema50[i] > x.ema200[i] && x.htf[i] >= 0) {
    const touched = Math.min(b[i - 1].l, bar.l) <= x.ema20[i] + 0.25 * a;
    if (touched && bar.c > bar.o && bar.c > x.ema20[i] && (bar.c - bar.l) / range >= 0.6) {
      const swing = Math.min(bar.l, b[i - 1].l, b[i - 2].l);
      return make("trend_pullback", "CE", bar.c, bar.c - swing + 0.25 * a, a, p, ["Strong uptrend (ADX " + x.adx[i].toFixed(0) + ", EMAs stacked)", "Pullback to EMA20 turned up"]);
    }
  }
  if (x.ema20[i] < x.ema50[i] && x.ema50[i] < x.ema200[i] && x.htf[i] <= 0) {
    const touched = Math.max(b[i - 1].h, bar.h) >= x.ema20[i] - 0.25 * a;
    if (touched && bar.c < bar.o && bar.c < x.ema20[i] && (bar.h - bar.c) / range >= 0.6) {
      const swing = Math.max(bar.h, b[i - 1].h, b[i - 2].h);
      return make("trend_pullback", "PE", bar.c, swing - bar.c + 0.25 * a, a, p, ["Strong downtrend (ADX " + x.adx[i].toFixed(0) + ", EMAs stacked)", "Pullback to EMA20 turned down"]);
    }
  }
  return null;
}

/** Close beyond the 20-candle high / low with a strong body and above-average volume, trend strength 18+, higher timeframe not against. */
export function breakout(x: StratCtx, i: number, p: StratParams): Signal | null {
  const bar = x.bars[i];
  const a = x.atr[i];
  if (!ok(a, x.dcHi[i], x.dcLo[i], x.volAvg[i], x.adx[i]) || x.adx[i] < 18) return null;
  const range = bar.h - bar.l;
  if (range <= 0 || Math.abs(bar.c - bar.o) / range < 0.5) return null;
  if (!(x.volAvg[i] > 0 && bar.v >= 1.3 * x.volAvg[i])) return null;
  if (bar.c > x.dcHi[i] && x.htf[i] >= 0) return make("breakout", "CE", bar.c, p.stopAtr * a, a, p, ["Closed above the 20-candle high", "Volume above average"]);
  if (bar.c < x.dcLo[i] && x.htf[i] <= 0) return make("breakout", "PE", bar.c, p.stopAtr * a, a, p, ["Closed below the 20-candle low", "Volume above average"]);
  return null;
}

/** A breakout in the last 6 candles, a retest of the broken level that held, and a candle turning away from it. */
export function breakoutRetest(x: StratCtx, i: number, p: StratParams): Signal | null {
  const b = x.bars;
  const bar = b[i];
  const a = x.atr[i];
  if (i < 8 || !ok(a)) return null;
  for (let k = i - 6; k < i; k++) {
    if (!ok(x.dcHi[k], x.dcLo[k])) continue;
    if (b[k].c > x.dcHi[k] && x.htf[i] >= 0) {
      const lvl = x.dcHi[k];
      let held = true;
      let retest = false;
      let low = Infinity;
      for (let m = k + 1; m <= i; m++) {
        if (b[m].c < lvl - 0.3 * a) held = false;
        if (b[m].l <= lvl + 0.2 * a) retest = true;
        low = Math.min(low, b[m].l);
      }
      if (held && retest && bar.c > bar.o && bar.c > lvl) return make("breakout_retest", "CE", bar.c, bar.c - low + 0.2 * a, a, p, ["Broke the 20-candle high", "Retested it and held"]);
    }
    if (b[k].c < x.dcLo[k] && x.htf[i] <= 0) {
      const lvl = x.dcLo[k];
      let held = true;
      let retest = false;
      let high = -Infinity;
      for (let m = k + 1; m <= i; m++) {
        if (b[m].c > lvl + 0.3 * a) held = false;
        if (b[m].h >= lvl - 0.2 * a) retest = true;
        high = Math.max(high, b[m].h);
      }
      if (held && retest && bar.c < bar.o && bar.c < lvl) return make("breakout_retest", "PE", bar.c, high - bar.c + 0.2 * a, a, p, ["Broke the 20-candle low", "Retested it and held"]);
    }
  }
  return null;
}

/** Sideways market (ADX under 18, volatility not high): price stretched 1.5 ATR from VWAP with RSI at an extreme, and a candle turning back. */
export function vwapReversion(x: StratCtx, i: number, p: StratParams): Signal | null {
  const bar = x.bars[i];
  const a = x.atr[i];
  if (!ok(a, x.adx[i], x.vwap[i], x.rsi[i], x.volRank[i]) || x.adx[i] >= 18 || x.volRank[i] >= 0.7) return null;
  if (bar.c < x.vwap[i] - 1.5 * a && x.rsi[i] < 32 && bar.c > bar.o) return make("vwap_reversion", "CE", bar.c, bar.c - bar.l + 0.5 * a, a, p, ["Sideways market", "Stretched below VWAP, RSI low, turning up"]);
  if (bar.c > x.vwap[i] + 1.5 * a && x.rsi[i] > 68 && bar.c < bar.o) return make("vwap_reversion", "PE", bar.c, bar.h - bar.c + 0.5 * a, a, p, ["Sideways market", "Stretched above VWAP, RSI high, turning down"]);
  return null;
}

/** Supertrend (10, 3) turns, ADX 20+, higher timeframe not against. A widely used baseline. */
export function supertrendFlip(x: StratCtx, i: number, p: StratParams): Signal | null {
  if (i < 1) return null;
  const bar = x.bars[i];
  const a = x.atr[i];
  if (!ok(a, x.adx[i], x.stLine[i]) || x.adx[i] < 20) return null;
  if (x.stDir[i] === 1 && x.stDir[i - 1] === -1 && x.htf[i] >= 0) return make("supertrend_flip", "CE", bar.c, bar.c - x.stLine[i], a, p, ["Supertrend turned up"]);
  if (x.stDir[i] === -1 && x.stDir[i - 1] === 1 && x.htf[i] <= 0) return make("supertrend_flip", "PE", bar.c, x.stLine[i] - bar.c, a, p, ["Supertrend turned down"]);
  return null;
}

/** EMA 20 over 50 with RSI crossing 55 (45 for PE): close to what the old engines did. A baseline. */
export function emaMomentum(x: StratCtx, i: number, p: StratParams): Signal | null {
  if (i < 1) return null;
  const bar = x.bars[i];
  const a = x.atr[i];
  if (!ok(a, x.ema20[i], x.ema50[i], x.rsi[i], x.rsi[i - 1])) return null;
  if (bar.c > x.ema20[i] && x.ema20[i] > x.ema50[i] && x.rsi[i] > 55 && x.rsi[i - 1] <= 55 && x.htf[i] >= 0) return make("ema_momentum", "CE", bar.c, p.stopAtr * a, a, p, ["EMA20 above EMA50", "RSI crossed 55"]);
  if (bar.c < x.ema20[i] && x.ema20[i] < x.ema50[i] && x.rsi[i] < 45 && x.rsi[i - 1] >= 45 && x.htf[i] <= 0) return make("ema_momentum", "PE", bar.c, p.stopAtr * a, a, p, ["EMA20 below EMA50", "RSI crossed 45"]);
  return null;
}

const usOpenCache = new Map<number, number>();
/** 9:00 AM New York on the day of `ms` (the NYMEX day session opens; MCX crude and gas are busiest after it). */
export function usOpenOf(ms: number): number {
  const day = Math.floor(ms / 86_400_000);
  let v = usOpenCache.get(day);
  if (v === undefined) {
    const d = new Date(day * 86_400_000);
    v = easternToInstant(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 9, 0);
    usOpenCache.set(day, v);
  }
  return v;
}

/** The first 30 minutes after the NYMEX open set a range; the first close beyond it (within 2 hours) is the call. 5- to 15-minute candles. */
export function usOpenRange(x: StratCtx, i: number, p: StratParams): Signal | null {
  if (x.tf > 15) return null;
  const b = x.bars;
  const bar = b[i];
  const a = x.atr[i];
  if (!ok(a)) return null;
  const open = usOpenOf(bar.t);
  const rangeEnd = open + 30 * 60_000;
  if (bar.t < rangeEnd || bar.t >= rangeEnd + 120 * 60_000) return null;
  let hi = -Infinity;
  let lo = Infinity;
  let k = i;
  while (k > 0 && b[k - 1].t >= open) k--;
  if (b[k].t > open + x.tf * 60_000) return null; // the range candles are missing
  for (let m = k; m < i && b[m].t < rangeEnd; m++) {
    hi = Math.max(hi, b[m].h);
    lo = Math.min(lo, b[m].l);
  }
  if (!ok(hi, lo) || hi - lo <= 0) return null;
  // Only the FIRST close outside the range counts.
  for (let m = k; m < i; m++) if (b[m].t >= rangeEnd && (b[m].c > hi || b[m].c < lo)) return null;
  const mid = (hi + lo) / 2;
  if (bar.c > hi) return make("us_open_range", "CE", bar.c, bar.c - mid, a, p, ["Closed above the first 30 minutes after the NYMEX open"]);
  if (bar.c < lo) return make("us_open_range", "PE", bar.c, mid - bar.c, a, p, ["Closed below the first 30 minutes after the NYMEX open"]);
  return null;
}

/** After a stretched run (3 ATR from EMA50 or RSI 75+), a fresh 20-candle extreme rejected by an engulfing candle: a counter-trend call. */
export function exhaustionReversal(x: StratCtx, i: number, p: StratParams): Signal | null {
  if (i < 2) return null;
  const b = x.bars;
  const bar = b[i];
  const prev = b[i - 1];
  const a = x.atr[i];
  if (!ok(a, x.ema50[i], x.rsi[i - 1], x.dcHi[i], x.dcLo[i])) return null;
  const upStretch = bar.h - x.ema50[i] >= 3 * a || x.rsi[i - 1] >= 75;
  const dnStretch = x.ema50[i] - bar.l >= 3 * a || x.rsi[i - 1] <= 25;
  if (upStretch && bar.h >= x.dcHi[i] && prev.c > prev.o && bar.c < bar.o && bar.c < prev.o && bar.o >= prev.c) return make("exhaustion_reversal", "PE", bar.c, bar.h - bar.c + 0.25 * a, a, p, ["Stretched run up", "New high rejected by an engulfing candle"]);
  if (dnStretch && bar.l <= x.dcLo[i] && prev.c < prev.o && bar.c > bar.o && bar.c > prev.o && bar.o <= prev.c) return make("exhaustion_reversal", "CE", bar.c, bar.c - bar.l + 0.25 * a, a, p, ["Stretched run down", "New low rejected by an engulfing candle"]);
  return null;
}

export const STRATEGIES: Record<StrategyId, { name: string; regime: string; fn: (x: StratCtx, i: number, p: StratParams) => Signal | null }> = {
  trend_pullback: { name: "Trend pullback", regime: "Strong trend (up or down)", fn: trendPullback },
  breakout: { name: "Breakout", regime: "Breakout", fn: breakout },
  breakout_retest: { name: "Breakout retest", regime: "Breakout", fn: breakoutRetest },
  vwap_reversion: { name: "VWAP reversion", regime: "Sideways", fn: vwapReversion },
  supertrend_flip: { name: "Supertrend flip", regime: "Trend change (baseline)", fn: supertrendFlip },
  ema_momentum: { name: "EMA momentum", regime: "Trend (baseline, like the old engines)", fn: emaMomentum },
  us_open_range: { name: "US-open range breakout", regime: "Breakout at the NYMEX open", fn: usOpenRange },
  exhaustion_reversal: { name: "Exhaustion reversal", regime: "Reversal", fn: exhaustionReversal },
};
