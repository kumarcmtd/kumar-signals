// What every strategy reads: the finished candles of one timeframe with their
// indicator series, plus the higher timeframe's trend as it stood when each
// candle closed (only higher-timeframe candles that had already closed).

import { adxSeries, atrSeries, donchianSeries, emaSeries, pctRankSeries, rsiSeries, smaSeries, supertrendSeries, vwapSeries, type Bar } from "./series";

export interface StratCtx {
  tf: number;
  bars: Bar[];
  close: number[];
  ema20: number[];
  ema50: number[];
  ema200: number[];
  atr: number[];
  rsi: number[];
  adx: number[];
  pdi: number[];
  mdi: number[];
  vwap: number[];
  stDir: number[];
  stLine: number[];
  dcHi: number[];
  dcLo: number[];
  volAvg: number[];
  /** ATR as a share of price, ranked against the last 200 candles (0 = calmest, 1 = wildest). */
  volRank: number[];
  /** Higher-timeframe trend when this candle closed: 1 up, -1 down, 0 unclear. */
  htf: number[];
}

/** Trend of a set of candles per candle: close and EMA20 above EMA50 = 1, both below = -1, else 0. */
export function trendOf(bars: Bar[]): number[] {
  const c = bars.map((b) => b.c);
  const e20 = emaSeries(c, 20);
  const e50 = emaSeries(c, 50);
  return bars.map((_, i) => (!Number.isFinite(e50[i]) ? 0 : c[i] > e50[i] && e20[i] > e50[i] ? 1 : c[i] < e50[i] && e20[i] < e50[i] ? -1 : 0));
}

/** For each candle, the higher-timeframe value of the last higher candle that had CLOSED by this candle's close. */
export function alignHigher(bars: Bar[], tfMin: number, higher: Bar[], higherTfMin: number, values: number[]): number[] {
  const out = new Array<number>(bars.length).fill(0);
  let j = -1;
  for (let i = 0; i < bars.length; i++) {
    const closeAt = bars[i].t + tfMin * 60_000;
    while (j + 1 < higher.length && higher[j + 1].t + higherTfMin * 60_000 <= closeAt) j++;
    out[i] = j >= 0 ? values[j] : 0;
  }
  return out;
}

export function buildCtx(bars: Bar[], tf: number, higher?: { bars: Bar[]; tf: number }): StratCtx {
  const close = bars.map((b) => b.c);
  const atr = atrSeries(bars, 14);
  const { adx, pdi, mdi } = adxSeries(bars, 14);
  const st = supertrendSeries(bars, 10, 3);
  const dc = donchianSeries(bars, 20);
  const atrPct = atr.map((a, i) => (Number.isFinite(a) ? a / close[i] : NaN));
  return {
    tf,
    bars,
    close,
    ema20: emaSeries(close, 20),
    ema50: emaSeries(close, 50),
    ema200: emaSeries(close, 200),
    atr,
    rsi: rsiSeries(close, 14),
    adx,
    pdi,
    mdi,
    vwap: vwapSeries(bars),
    stDir: st.dir,
    stLine: st.line,
    dcHi: dc.hi,
    dcLo: dc.lo,
    volAvg: smaSeries(bars.map((b) => b.v), 20),
    volRank: pctRankSeries(atrPct, 200),
    htf: higher ? alignHigher(bars, tf, higher.bars, higher.tf, trendOf(higher.bars)) : new Array<number>(bars.length).fill(0),
  };
}
