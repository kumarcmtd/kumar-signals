// AI-BEST fast scanner: every setup, both sides, on each fast timeframe (1m, 3m, 5m) at its latest finished candle.
// The single implementation the page and the backtest share. Slower timeframes are context only: they never block.

import { reversal } from "./reversal";
import { breakout } from "./breakout";
import { momentum, vwapCross } from "./momentum";
import { impulse, type Catalyst } from "./impulse";
import { rapidContinuation } from "./continuation";
import type { FastFrame, Level, Setup } from "./kit";

export interface ScanCtx {
  levels: Level[];
  vwapAt: (ms: number) => number;
  /** The 5-minute ATR known now (VWAP and impulse thresholds). */
  atr5: number;
  catalyst: Catalyst | null;
}

export function scanFrame(f: FastFrame, ctx: ScanCtx): Setup[] {
  const out: (Setup | null)[] = [];
  for (const side of ["CE", "PE"] as const) {
    out.push(reversal(f, side, ctx.levels, ctx.vwapAt), breakout(f, side, ctx.levels), vwapCross(f, side, ctx.vwapAt, ctx.atr5), momentum(f, side, ctx.vwapAt, ctx.atr5), impulse(f, side, ctx.catalyst, ctx.atr5), rapidContinuation(f, side, ctx.atr5));
  }
  return out.filter((x): x is Setup => x !== null);
}

const RANK = { TRIGGERED: 3, WATCH: 2, EXTENDED: 1 } as const;
const okShare = (x: Setup) => x.evidence.filter((e) => e.ok === true).length / Math.max(1, x.evidence.length);
/** Most advanced first; then the most evidence; then the later trigger; then the slower timeframe (less noise). */
export const bestFirst = (p: Setup, q: Setup) => RANK[q.stage] - RANK[p.stage] || okShare(q) - okShare(p) || (q.triggerAt ?? 0) - (p.triggerAt ?? 0) || q.tf - p.tf;
