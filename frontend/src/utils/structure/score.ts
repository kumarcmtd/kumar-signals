// Structure engine: a 0-100 STRUCTURAL SCORE from separately measured evidence, with the design weights the
// trader specified (market structure 20, support/resistance strength 20, price-action confirmation 20,
// momentum 15, volume 10, multi-timeframe agreement 10, entry quality 5). The weights are a design choice, not
// fitted and not a probability: a setup scoring 90 does NOT win 90% of the time. Win rates come only from the
// historical audit (structureFacts.ts), shown separately with their sample size.

import type { Series } from "../radar/series";
import { lastSwings, trendAt } from "../radar/series";
import { momentumAt } from "../radar/momentum";
import type { Mtf } from "../radar/opportunityRadar";
import type { Warning } from "./early";
import { SETUP, best, worst, type Setup } from "./kit";

export const WEIGHTS = { structure: 20, zone: 20, action: 20, momentum: 15, volume: 10, mtf: 10, entry: 5 } as const;
export type ScorePart = keyof typeof WEIGHTS;

export interface Score {
  total: number;
  /** Each part 0..1 before weighting; volume null = no volume data (scores 0, never invented). */
  parts: Record<ScorePart, number | null>;
}

const REVERSAL = new Set(["supportReversal", "resistanceReversal", "failedBreakdown", "failedBreakout"]);

export function scoreOf(s: Series, t: number, x: Setup, mtf: Mtf, warns: Warning[]): Score {
  const a = s.atr[t];
  const d = x.dir;
  const { highs, lows } = lastSwings(s, t);
  const turned = d === 1 ? lows.length === 2 && lows[1] > lows[0] : highs.length === 2 && highs[1] < highs[0];
  let structure: number;
  if (REVERSAL.has(x.family)) {
    const into = (d * (best(s, Math.max(0, t - SETUP.moveBars), t, d) - worst(s, Math.max(0, t - SETUP.moveBars), t, d))) / a;
    structure = (into >= SETUP.moveAtr ? 0.5 : 0) + (turned || x.stage === "CANDIDATE" || x.stage === "EXTENDED" ? 0.5 : 0);
  } else {
    const tr = trendAt(s, t);
    structure = (turned ? 0.5 : 0) + (tr === (d === 1 ? "up" : "down") ? 0.5 : 0);
  }
  const zone = x.grade.grade === "STRONG" ? 1 : x.grade.grade === "MODERATE" ? 0.6 : 0.2;
  const action = { WATCH: 0.25, EARLY: 0.6, CANDIDATE: 1, EXTENDED: 0.3 }[x.stage];
  const m = momentumAt(s, t);
  const withIt = m.dir === d && (m.state === "BULLISH DISPLACEMENT" || m.state === "BEARISH DISPLACEMENT" || m.state === "BULLISH CONTINUATION" || m.state === "BEARISH CONTINUATION" || m.state === "MOMENTUM BUILDING");
  const against = m.dir === -d && (m.state === "BULLISH DISPLACEMENT" || m.state === "BEARISH DISPLACEMENT" || m.state === "BULLISH CONTINUATION" || m.state === "BEARISH CONTINUATION");
  const turning = warns.some((w) => w.dir === d && (w.kind === "MOMENTUM DECELERATING" || w.kind === "SELLING EXHAUSTION" || w.kind === "BUYING EXHAUSTION" || w.kind === "MOMENTUM ACCELERATING"));
  const momentum = withIt ? 1 : against ? 0 : turning ? 0.8 : 0.5;
  const rv = s.relVol[x.idx];
  const volume = rv === null || rv === undefined ? null : rv >= 1.3 ? 1 : rv >= 1 ? 0.6 : 0.3;
  const mtfPart = { Aligned: 1, "Partially aligned": 0.7, Unknown: 0.5, Conflicting: 0.35, Countertrend: 0 }[mtf];
  const away = x.trigger === null ? null : Math.abs(s.bars[t].c - x.trigger) / a;
  const entry = away === null || x.stage === "EXTENDED" ? 0 : away <= 0.25 ? 1 : away <= 0.5 ? 0.6 : away <= 1 ? 0.25 : 0;
  const parts: Record<ScorePart, number | null> = { structure, zone, action, momentum, volume, mtf: mtfPart, entry };
  let total = 0;
  for (const k of Object.keys(WEIGHTS) as ScorePart[]) total += WEIGHTS[k] * (parts[k] ?? 0);
  return { total: Math.round(total), parts };
}
