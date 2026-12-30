// AI-BEST -- fast energy opportunity engine (page /ai-best). Shared types and constants. Independent of Ai Happy:
// it imports nothing from strategy/validated.ts or the Ai Happy engines, and only reads the shared candle,
// option-chain, news and weather data the app already loads. Every constant here was fixed before any backtest.

import type { Series } from "../radar/series";

export type BestSym = "CRUDEOIL" | "NATURALGAS";
export type Side = "CE" | "PE";
export type SetupId = "supportReversal" | "resistanceRejection" | "breakout" | "breakdown" | "retest" | "vwapReclaim" | "vwapRejection" | "momentum" | "impulse" | "rapidContinuation";
/** WATCH = developing, entry not confirmed; TRIGGERED = every mandatory price condition passed; EXTENDED = too late to chase. */
export type BestStage = "WATCH" | "TRIGGERED" | "EXTENDED";

export const SETUP_LABEL: Record<SetupId, string> = {
  supportReversal: "Strong support reversal",
  resistanceRejection: "Strong resistance rejection",
  breakout: "Bullish breakout",
  breakdown: "Bearish breakdown",
  retest: "Breakout retest",
  vwapReclaim: "VWAP reclaim",
  vwapRejection: "VWAP rejection",
  momentum: "Momentum expansion",
  impulse: "Catalyst impulse continuation",
  rapidContinuation: "Rapid continuation breakdown / breakout",
};

export const BEST = {
  /** Fast timeframes that can trigger; slower ones are context only and never block a fast setup. */
  fastTfs: [1, 3, 5] as const,
  contextTfs: [15, 30, 60, 240] as const,
  /** At a level: within 0.5 ATR; a wick rejection is 40% of the candle; a failed break pokes 0.1 ATR through. */
  nearAtr: 0.5,
  wick: 0.4,
  pokeAtr: 0.1,
  /** A trigger candle: body at least half its range, close in its outer 40%. */
  body: 0.5,
  closeLoc: 0.6,
  /** Volume that counts as confirmation (same time of day, 10 sessions); stronger for breakouts and momentum. */
  relVol: 1.2,
  relVolStrong: 1.5,
  /** Compression: the last 12 candles inside 2.5 ATR with short-term ATR not expanding. */
  baseBars: 12,
  baseAtr: 2.5,
  /** Breakout: close 0.1 ATR beyond the range, candle range at least 1.2 ATR, body 55%. A retest within 10 candles holds 0.25 ATR. */
  breakAtr: 0.1,
  expandAtr: 1.2,
  retestBars: 10,
  retestAtr: 0.25,
  /** VWAP: a deviation of 1 five-minute ATR within the last 30 minutes, then a close back across. */
  vwapDevAtr5: 1,
  vwapLookbackMin: 30,
  /** Momentum expansion: ATR(5) / ATR(20) at least 1.3 and a 6-candle move of 1 ATR. */
  expansion: 1.3,
  rocAtr: 1,
  /** Catalyst impulse: within 30 min of the catalyst, a 1 five-minute-ATR move in 5 one-minute candles, then a 25-65% pullback. */
  catalystMin: 30,
  impulseAtr5: 1,
  impulseBars: 5,
  pullMin: 0.25,
  pullMax: 0.65,
  /** Do not chase: 1 ATR past the trigger candle's close since it closed, 2.5 ATR past the level, or 2.5
   *  five-minute ATRs from VWAP. A big trigger candle itself is not "late" -- its far stop fails reward : risk. */
  chaseAtr: 1,
  farAtr: 2.5,
  vwapChaseAtr5: 2.5,
  /** A triggered setup stays valid for 2 of its candles. */
  validBars: 2,
  /** Session: no new trigger in the last 30 minutes. */
  lastEntryMin: 30,
} as const;

export interface Level {
  price: number;
  kind: "support" | "resistance" | "pdh" | "pdl" | "dayHigh" | "dayLow" | "vwap";
  /** Tests for a zone; 1 for single reference levels. */
  tests: number;
  label: string;
}

export interface Check {
  label: string;
  ok: boolean | null;
}

/** One fast setup on one timeframe at its latest finished candle. */
export interface Setup {
  id: SetupId;
  side: Side;
  tf: number;
  stage: BestStage;
  /** Candle index and close time of the WATCH and TRIGGERED stages (null = not reached). */
  watchAt: number | null;
  triggerAt: number | null;
  /** The exact price condition that triggers it (or triggered it). */
  trigger: string;
  /** Underlying reference at the trigger, the level that confirms, and where the idea is wrong. */
  price: number;
  confirm: number;
  invalidation: number;
  level: Level | null;
  atr: number;
  evidence: Check[];
  relVol: number | null;
}

export interface FastFrame {
  tf: number;
  s: Series;
  /** Index of the latest finished candle. */
  t: number;
}

export const dirOf = (side: Side): 1 | -1 => (side === "CE" ? 1 : -1);
/** Too late to enter: price ran 1 ATR beyond the trigger candle's close since, or 2.5 ATR beyond the level. */
export const chased = (f: FastFrame, trig: number, level: number, d: 1 | -1, a: number) => {
  const c = f.s.bars[f.t].c;
  return d * (c - f.s.bars[trig].c) > BEST.chaseAtr * a || d * (c - level) > BEST.farAtr * a;
};
export const r2 = (n: number) => Math.round(n * 100) / 100;
export const closeTime = (f: FastFrame, i: number) => f.s.bars[i].t + f.tf * 60_000;

/** Body share in d, close location in d's favour, and the wick against d, of candle i. */
export function candle(f: FastFrame, i: number, d: 1 | -1) {
  const b = f.s.bars[i];
  const range = b.h - b.l;
  if (!(range > 0)) return { body: 0, loc: 0.5, wick: 0, range: 0 };
  return { body: (d * (b.c - b.o)) / range, loc: d === 1 ? (b.c - b.l) / range : (b.h - b.c) / range, wick: d === 1 ? (Math.min(b.o, b.c) - b.l) / range : (b.h - Math.max(b.o, b.c)) / range, range };
}
