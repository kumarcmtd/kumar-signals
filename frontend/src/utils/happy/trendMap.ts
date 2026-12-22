// Ai Happy's trend map: the trend on 5m, 10m, 15m, 30m, 1h and 4h candles,
// with each timeframe's volume against its own average, and how often the
// price went on to be higher or lower when the trends lined up like this --
// counted on 2017-2026 history with exactly this rule (scripts/trend-study.ts),
// never estimated. Finished candles only, so nothing repaints.

import type { Candle } from "../../types";
import { sessionBucketStart } from "../candleResample";
import { mcxCloseInstant } from "../mcxSession";
import { trendOf } from "../strategy/context";
import { finishedBars } from "../strategy/live";
import { TREND_FACTS, type TrendFact } from "./trendFacts";

export const TREND_TFS = [5, 10, 15, 30, 60, 240] as const;
export type TrendState = 1 | 0 | -1;
/** A timeframe needs this many finished candles before its trend counts (as in the study). */
export const TREND_MIN_BARS = 60;
/** Too few past moments like this to quote a percentage. */
export const TREND_MIN_MOMENTS = 500;

export interface TrendCell {
  tf: number;
  label: string;
  /** 1 up, -1 down, 0 sideways; null = not enough history yet. */
  state: TrendState | null;
  /** The last finished candle's volume / the 20 before it (null when unknown). */
  vol: number | null;
  /** Average volume of those 20 candles (for the live volume pace). */
  avgVol: number | null;
}

export interface TrendRead {
  cells: TrendCell[];
  /** Timeframes up minus timeframes down, -6..+6; null until every timeframe has a trend. */
  score: number | null;
  up: number;
  down: number;
  sideways: number;
  /** What happened after past moments with this score; null when there were too few. */
  fact: TrendFact | null;
}

const label = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);

export function readTrend(sym: "CRUDEOIL" | "NATURALGAS", c5: Candle[], c30: Candle[] | undefined, now: number): TrendRead {
  const cells: TrendCell[] = TREND_TFS.map((tf) => {
    const bars = finishedBars(c5, c30, tf, now);
    if (bars.length < TREND_MIN_BARS) return { tf, label: label(tf), state: null, vol: null, avgVol: null };
    const i = bars.length - 1;
    const state = trendOf(bars)[i] as TrendState;
    let sum = 0;
    for (let k = i - 20; k < i; k++) sum += bars[k].v;
    const avg = sum / 20;
    return { tf, label: label(tf), state, vol: avg > 0 && bars[i].v > 0 ? Math.round((bars[i].v / avg) * 10) / 10 : null, avgVol: avg > 0 ? avg : null };
  });
  const known = cells.every((c) => c.state !== null);
  const score = known ? cells.reduce((s, c) => s + (c.state ?? 0), 0) : null;
  const row = score === null ? undefined : TREND_FACTS[sym].find((r) => r.score === score);
  return {
    cells,
    score,
    up: cells.filter((c) => c.state === 1).length,
    down: cells.filter((c) => c.state === -1).length,
    sideways: cells.filter((c) => c.state === 0).length,
    fact: row && row.n >= TREND_MIN_MOMENTS ? row : null,
  };
}

export interface FormingCandle {
  /** Price move since this candle opened (live, from the 5-minute feed); null until its first prices arrive. */
  move: number | null;
  /** When it closes: the end of its bucket, or the MCX close if that comes first. */
  endsAt: number;
  /** Volume so far against a normal candle's, scaled to the time gone (null early in the candle). */
  pace: number | null;
}

const IST_MS = 5.5 * 3600_000;

/**
 * The candle of `tf` minutes still forming at `now`: how far price has moved
 * since it opened and how busy it is so far. Shown as "now", next to the
 * trend -- which itself only changes when this candle closes.
 */
export function formingCandle(c5: Candle[], tf: number, now: number, avgVol: number | null): FormingCandle | null {
  const start = sessionBucketStart(now, tf);
  const ist = new Date(now + IST_MS);
  const close = mcxCloseInstant(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate());
  const endsAt = Math.min(start + tf * 60_000, close);
  if (now >= endsAt) return null;
  let first: Candle | null = null;
  let last: Candle | null = null;
  let vol = 0;
  for (const c of c5) {
    const t = Date.parse(c.date);
    if (t < start || t >= endsAt) continue;
    first ??= c;
    last = c;
    vol += c.volume ?? 0;
  }
  if (!first || !last) return { move: null, endsAt, pace: null };
  const done = (now - start) / (endsAt - start);
  return { move: last.close - first.open, endsAt, pace: avgVol && done >= 0.2 ? Math.round((vol / (avgVol * done)) * 10) / 10 : null };
}
