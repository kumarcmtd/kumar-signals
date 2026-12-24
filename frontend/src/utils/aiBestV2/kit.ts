// AI-BEST V2 -- shared types and constants, fixed BEFORE any V2 backtest (thresholds come later, from training data
// only). Independent of Ai Happy and of the old AI-BEST engine's decisions: it reuses AI-BEST's frames, levels, news,
// weather, option pick and cost maths, and never changes them. Detection is kept apart from execution: an
// underlying opportunity is always shown, even when its option cannot be traded.

import type { Check, Side } from "../aiBest/kit";

export type EngineId = "A" | "B" | "C";
export type OppId = "orb" | "levelBreak" | "squeeze" | "ignition" | "flag" | "sweep" | "rejection" | "zoneBreak" | "news" | "weather" | "eia";
export type OppStage = "WATCH" | "CONFIRMED";

export const ENGINE_NAME: Record<EngineId, string> = {
  A: "Early momentum & explosive moves",
  B: "Strong support / resistance",
  C: "Catalyst + market reaction",
};
export const OPP_LABEL: Record<OppId, string> = {
  orb: "Opening-range breakout",
  levelBreak: "Previous / day high-low break",
  squeeze: "Tight-range breakout",
  ignition: "Ignition (two power candles)",
  flag: "Shallow-pullback continuation",
  sweep: "Liquidity sweep & reclaim",
  rejection: "Zone rejection",
  zoneBreak: "Zone break",
  news: "News + price reaction",
  weather: "Weather revision + price reaction",
  eia: "EIA report impulse",
};
export const ENGINE_OF: Record<OppId, EngineId> = { orb: "A", levelBreak: "A", squeeze: "A", ignition: "A", flag: "A", sweep: "B", rejection: "B", zoneBreak: "B", news: "C", weather: "C", eia: "C" };

export interface Opp {
  engine: EngineId;
  id: OppId;
  side: Side;
  tf: number;
  stage: OppStage;
  /** Close time of the candle where it first became visible, and of the candle that confirmed it. */
  detectedAt: number;
  confirmedAt: number | null;
  /** The exact price condition, and its level. */
  trigger: string;
  triggerPrice: number;
  /** Last close of its frame; where the idea is wrong; where the move began (chase check). */
  price: number;
  invalidation: number;
  origin: number;
  level: { price: number; label: string; strength: number | null } | null;
  evidence: Check[];
  /** Why it could fail. */
  risks: string[];
  relVol: number | null;
  /** Confirmed but too far past the trigger -- do not chase. */
  extended: boolean;
  /** The confirming (or latest) candle: body share and close location in the trade's favour. */
  body: number;
  loc: number;
}

export const V2 = {
  /** Zones: a touch comes within 0.25 ATR5; a sweep pierces 0.1 ATR5 and closes back within 6 candles. */
  touchAtr5: 0.25,
  sweepAtr5: 0.1,
  reclaimBars: 6,
  rejectWick: 0.5,
  breakAtr5: 0.15,
  /** Round 2 (training data only): Engine B uses only STRONG zones (60+), the nearest one each way, on 3m and 5m.
   *  Round 1 used every 40+ zone within 3 ATR5 on 1m too and was "on" in about half of all session minutes. */
  zoneMinStrength: 60,
  bFrames: [3, 5] as readonly number[],
  /** Engine A. */
  orMinutes: 15,
  orValidMin: 120,
  squeezeBars: 8,
  squeezeAtr5: 1.2,
  igniteAtr5: 1.0,
  igniteBody: 0.6,
  flagImpulseAtr5: 1.5,
  flagMaxRetrace: 0.382,
  flagMinBars: 2,
  flagMaxBars: 6,
  relVol: 1.2,
  relVolStrong: 1.5,
  expansion: 1.2,
  /** Never chase: 1 ATR5 past the trigger level; 2 ATR5 past where the move began (momentum setups). */
  chaseAtr5: 1.0,
  farAtr5: 2.0,
  /** A confirmation stays valid for 2 of its candles. */
  validBars: 2,
  /** Engine C: the market must react 0.5 ATR5 its way within 30 minutes of the catalyst. */
  reactionAtr5: 0.5,
  catalystMin: 30,
  /** Plan: T1 1 ATR5, final at most 2 ATR5 (or the rupee target if nearer); stop 0.5-1.5 ATR5 away. */
  t1Atr5: 1.0,
  t2Atr5: 2.0,
  maxStopAtr5: 1.5,
  /** Round 2: a stop closer than half a five-minute ATR sits inside ordinary noise (round 1 used 0.25). */
  minStopAtr5: 0.5,
  minRr: 1.0,
  timeExitMin: 30,
} as const;

export const ATR5_FLOOR = 1e-9;
export const sideDir = (side: Side): 1 | -1 => (side === "CE" ? 1 : -1);
