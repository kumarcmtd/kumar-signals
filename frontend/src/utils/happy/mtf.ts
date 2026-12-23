// Ai Happy's multi-timeframe read: for 5m, 10m, 15m, 30m, 1h and 4h candles
// the trend (the trend map's own rule), momentum (RSI 14), strength (ADX 14),
// volatility (ATR as % of price, and its rank), the nearest support and
// resistance (the last 20 candles' low / high) and the regime (regime.ts);
// then how far they agree and where they conflict. Finished candles only, so
// nothing repaints. A READING, never a signal: only a validated strategy
// makes a call, and no single timeframe can make one.

import type { Candle } from "../../types";
import { buildCtx, trendOf } from "../strategy/context";
import { finishedBars } from "../strategy/live";
import { regimeAt, type Regime } from "../strategy/regime";

export const MTF_TFS = [5, 10, 15, 30, 60, 240] as const;
const MIN_BARS = 60;

export interface TfRead {
  tf: number;
  label: string;
  /** 1 up, -1 down, 0 sideways; null = not enough history. */
  trend: 1 | 0 | -1 | null;
  rsi: number | null;
  adx: number | null;
  atrPct: number | null;
  support: number | null;
  resistance: number | null;
  regime: Regime | null;
}

export interface MtfRead {
  tfs: TfRead[];
  up: number;
  down: number;
  flat: number;
  /** 1 = most timeframes up, -1 = most down, 0 = split. */
  bias: 1 | 0 | -1;
  agreement: string;
  /** Conflicts and cautions, plain words. */
  warnings: string[];
  /** The 1-hour regime (the main one) and the 4-hour. */
  regime1h: Regime | null;
  regime4h: Regime | null;
}

const label = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
const fin = (n: number) => (Number.isFinite(n) ? n : null);

export function readTimeframes(c5: Candle[], c30: Candle[] | undefined, now: number): MtfRead {
  const tfs: TfRead[] = MTF_TFS.map((tf) => {
    const bars = finishedBars(c5, c30, tf, now);
    if (bars.length < MIN_BARS) return { tf, label: label(tf), trend: null, rsi: null, adx: null, atrPct: null, support: null, resistance: null, regime: null };
    // The regime does not read the higher-timeframe trend, so none is built.
    const x = buildCtx(bars, tf);
    const i = bars.length - 1;
    return {
      tf,
      label: label(tf),
      trend: trendOf(bars)[i] as 1 | 0 | -1,
      rsi: fin(x.rsi[i]),
      adx: fin(x.adx[i]),
      atrPct: Number.isFinite(x.atr[i]) ? (x.atr[i] / x.close[i]) * 100 : null,
      support: fin(x.dcLo[i]),
      resistance: fin(x.dcHi[i]),
      regime: regimeAt(x, i),
    };
  });
  const known = tfs.filter((t) => t.trend !== null);
  const up = known.filter((t) => t.trend === 1).length;
  const down = known.filter((t) => t.trend === -1).length;
  const flat = known.length - up - down;
  const bias: 1 | 0 | -1 = up - down >= 2 ? 1 : down - up >= 2 ? -1 : 0;
  const agreement = !known.length ? "Not enough history yet" : bias === 0 ? `Split — ${up} up, ${down} down, ${flat} sideways` : `${bias > 0 ? up : down} of ${known.length} timeframes ${bias > 0 ? "up" : "down"}`;

  const by = (tf: number) => tfs.find((t) => t.tf === tf)!;
  const r1 = by(60).regime;
  const r4 = by(240).regime;
  const warnings: string[] = [];
  const fast = [5, 10, 15].map((tf) => by(tf).trend).filter((t) => t !== null) as number[];
  const slow = [60, 240].map((tf) => by(tf).trend).filter((t) => t !== null) as number[];
  const fastDir = Math.sign(fast.reduce((a, b) => a + b, 0));
  const slowDir = slow.length === 2 && slow[0] === slow[1] ? slow[0] : 0;
  if (fastDir !== 0 && slowDir !== 0 && fastDir !== slowDir) warnings.push(`Short timeframes ${fastDir > 0 ? "up" : "down"} against the 1h + 4h ${slowDir > 0 ? "uptrend" : "downtrend"} — counter-trend moves fail more often`);
  if (known.length >= 4 && bias === 0) warnings.push("Timeframes disagree — no clear direction; wait for them to line up");
  if (r1?.trend === "sideways") warnings.push(`1-hour market is sideways (ADX ${Math.round(r1.adx)}) — trend-following entries are weak here`);
  for (const t of tfs) {
    if (t.rsi === null || t.tf < 15) continue;
    if (t.rsi >= 75) warnings.push(`${t.label} RSI ${Math.round(t.rsi)} — stretched up; buying now is a late entry`);
    else if (t.rsi <= 25) warnings.push(`${t.label} RSI ${Math.round(t.rsi)} — stretched down; selling now is a late entry`);
  }
  if (r1?.vol === "high") warnings.push("Volatility in the top 20% of recent 1-hour candles — wider swings; keep size small");
  else if (r1?.vol === "low") warnings.push("Very quiet market (bottom 20% volatility) — breakouts often fail");
  if (r1?.reversal) warnings.push(`1-hour momentum turning ${r1.reversal} after an extreme — a possible reversal`);
  if (r1?.falseBreakout) warnings.push(`1-hour false breakout ${r1.falseBreakout}: price broke the range and fell back — breakout entries failed most on PUTs in the 10-year test`);
  return { tfs, up, down, flat, bias, agreement, warnings, regime1h: r1, regime4h: r4 };
}
