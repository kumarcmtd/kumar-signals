// AI-BEST Opportunity Radar -- shared types and FIXED rules (set before any radar backtest). The radar is
// detection only: it shows every meaningful developing opportunity, both sides, with its stage, its reasons and a
// strength ranking; it never trades, never records a signal and never says BUY or SELL. It collects the existing
// AI-BEST setups (V1 scanner) and the V2 engines A / B / C, adds three radar detectors (strong volume candle,
// sudden reversal, breakout retest) and merges what describes the same move.

import type { Check, Side } from "../aiBest/kit";

/** EARLY = first sign (price at a key level, compression, catalyst known); DEVELOPING = the trigger has fired but
 *  the confirming evidence is missing; CONFIRMED = trigger + evidence on finished candles; EXTENDED = it already
 *  ran too far to chase. */
export type RadarStatus = "EARLY" | "DEVELOPING" | "CONFIRMED" | "EXTENDED";
/** The full lifecycle on the page (lifecycle.ts): the four detection stages, then INVALIDATED (price traded through
 *  the invalidation level) or COMPLETED (T2 reached after confirmation). Kept in memory only -- never recorded. */
export type RadarLife = RadarStatus | "INVALIDATED" | "COMPLETED";
/** What kind of move it is -- context, never permission: a reversal before / after confirmation, a continuation
 *  (a pullback setup, or a breakout / momentum burst in the direction of the 15-minute trend), a breakout or
 *  momentum burst without (or against) that trend, or a reaction to a catalyst. */
export type RadarPhase = "EARLY REVERSAL" | "CONFIRMED REVERSAL" | "TREND CONTINUATION" | "BREAKOUT" | "MOMENTUM BURST" | "CATALYST REACTION";
export type RadarKind = "supportBounce" | "resistanceRejection" | "sweep" | "trendReversal" | "vwap" | "prevDayBreak" | "dayExtremeBreak" | "orb" | "rangeBreak" | "zoneBreak" | "retest" | "momentum" | "volumeThrust" | "pullback" | "news" | "weather" | "eia";
export type RadarGroup = "reversal" | "breakout" | "momentum" | "continuation" | "catalyst";
export type RadarSource = "V1" | "V2" | "RADAR";
export type RadarHeadline = "STRONG BULLISH OPPORTUNITY" | "STRONG BEARISH OPPORTUNITY" | "BULLISH OPPORTUNITY" | "BEARISH OPPORTUNITY" | "EARLY BULLISH SETUP" | "EARLY BEARISH SETUP" | "BREAKOUT FORMING" | "BREAKDOWN FORMING" | "MOMENTUM EXPANSION" | "POSSIBLE REVERSAL" | "EXTENDED — DO NOT CHASE";

export const GROUP_OF: Record<RadarKind, RadarGroup> = {
  supportBounce: "reversal",
  resistanceRejection: "reversal",
  sweep: "reversal",
  trendReversal: "reversal",
  vwap: "reversal",
  prevDayBreak: "breakout",
  dayExtremeBreak: "breakout",
  orb: "breakout",
  rangeBreak: "breakout",
  zoneBreak: "breakout",
  retest: "breakout",
  momentum: "momentum",
  volumeThrust: "momentum",
  pullback: "continuation",
  news: "catalyst",
  weather: "catalyst",
  eia: "catalyst",
};

const LABELS: Record<RadarKind, [string, string]> = {
  supportBounce: ["Strong support bounce", "Strong support bounce"],
  resistanceRejection: ["Strong resistance rejection", "Strong resistance rejection"],
  sweep: ["Failed breakdown (sweep & reclaim)", "Failed breakout (sweep & reclaim)"],
  trendReversal: ["Sudden reversal up", "Sudden reversal down"],
  vwap: ["VWAP reclaim", "VWAP rejection"],
  prevDayBreak: ["Previous-day high breakout", "Previous-day low breakdown"],
  dayExtremeBreak: ["Day-high breakout", "Day-low breakdown"],
  orb: ["Opening-range breakout", "Opening-range breakdown"],
  rangeBreak: ["Range breakout", "Range breakdown"],
  zoneBreak: ["Resistance zone break", "Support zone break"],
  retest: ["Breakout retest holding", "Breakdown retest holding"],
  momentum: ["Bullish momentum expansion", "Bearish momentum expansion"],
  volumeThrust: ["Strong volume candle up", "Strong volume candle down"],
  pullback: ["Shallow-pullback continuation up", "Shallow-pullback continuation down"],
  news: ["News-driven move up", "News-driven move down"],
  weather: ["Weather-driven move up", "Weather-driven move down"],
  eia: ["EIA-report move up", "EIA-report move down"],
};
export const kindLabel = (k: RadarKind, side: Side) => LABELS[k][side === "CE" ? 0 : 1];

/** One detection from one source on one timeframe, before merging. */
export interface RadarSignal {
  source: RadarSource;
  kind: RadarKind;
  side: Side;
  tf: number;
  status: RadarStatus;
  detectedAt: number;
  confirmedAt: number | null;
  trigger: string;
  triggerPrice: number;
  /** Last close of its frame; where the idea is wrong; where the move began. */
  price: number;
  invalidation: number;
  origin: number;
  level: { price: number; label: string; strength: number | null } | null;
  evidence: Check[];
  risks: string[];
  relVol: number | null;
  /** The confirming (or latest) candle on its frame: body share and close location in the move's favour. */
  body: number;
  loc: number;
}

/** One opportunity on the radar (signals that describe the same move, merged). */
export interface RadarItem extends RadarSignal {
  key: string;
  label: string;
  group: RadarGroup;
  sources: RadarSource[];
  frames: number[];
  headline: RadarHeadline;
  phase: RadarPhase;
  /** Its setup family did measurably WORSE than random minutes on the 2023-24 training replay (factsRadar.ts):
   *  still shown, below the main list, never as a headline opportunity. */
  lowEvidence: boolean;
  /** 0-100 ranking of the evidence -- never a probability. */
  strength: number;
  parts: { key: string; label: string; value: number; why: string }[];
  why: string[];
}

export const RADAR = {
  /** Never chase: 1 five-minute ATR past the trigger, or 2 past where the move began. */
  chaseAtr5: 1,
  farAtr5: 2,
  /** One move, several observations (1m / 3m / 5m / 15m, V1 / V2 / radar): the same side and setup group, anchors
   *  (the level -- else where the move began; the trigger for momentum and continuation) within 0.5 ATR5,
   *  triggers within 0.75 ATR5, latest events within 30 minutes (or both still waiting for their trigger), and not
   *  a fresh EARLY reading beside an EXTENDED one. Anything else is a separate opportunity with its own ID. */
  mergeAtr5: 0.5,
  mergeTriggerAtr5: 0.75,
  mergeMinutes: 30,
  /** Lifecycle: an opportunity no longer reported for 20 minutes fades off the list; INVALIDATED / COMPLETED ones
   *  stay visible for 90 minutes. */
  fadeMinutes: 20,
  keepMinutes: 90,
  /** A support / resistance zone needs at least two genuine tests before a radar reversal or break can use it. */
  minZoneTests: 2,
  /** Strong volume candle: 2x the time-of-day volume, range 1.2x the frame ATR, body 60%, close in its outer 30%. */
  thrustRelVol: 2,
  thrustRange: 1.2,
  thrustBody: 0.6,
  thrustLoc: 0.7,
  /** Sudden reversal: a run of 1.5 ATR5 within 8 candles, its extreme within the last 4, then a strong opposite
   *  candle; CONFIRMED once a close wins back half the run (with volume when it is known). */
  revRunAtr5: 1.5,
  revRunBars: 8,
  revRecent: 4,
  /** Retest: a break of a previous-day or opening-range line within 15 candles that held (no close 0.15 ATR5 back
   *  inside), price back within 0.25 ATR5 of the line, then a strong close beyond the retest candle. */
  retestBars: 15,
  retestHoldAtr5: 0.15,
  retestTouchAtr5: 0.25,
  retestStopAtr5: 0.25,
  /** STRONG = CONFIRMED, strength 70+, volume or range expansion, and at least two pieces of evidence. */
  strongMin: 70,
  validBars: 2,
} as const;

export const STATUS_RANK: Record<RadarStatus, number> = { CONFIRMED: 4, DEVELOPING: 3, EARLY: 2, EXTENDED: 1 };
/** For merging: the most advanced stage wins (an EXTENDED reading means price already ran). */
export const STAGE_ORDER: Record<RadarStatus, number> = { EARLY: 1, DEVELOPING: 2, CONFIRMED: 3, EXTENDED: 4 };

/** The radar headline -- a fixed rule, decided before the backtest. */
export function headlineOf(status: RadarStatus, group: RadarGroup, side: Side, strong: boolean): RadarHeadline {
  const up = side === "CE";
  if (status === "EXTENDED") return "EXTENDED — DO NOT CHASE";
  if (status === "CONFIRMED") return strong ? (up ? "STRONG BULLISH OPPORTUNITY" : "STRONG BEARISH OPPORTUNITY") : up ? "BULLISH OPPORTUNITY" : "BEARISH OPPORTUNITY";
  if (group === "breakout") return up ? "BREAKOUT FORMING" : "BREAKDOWN FORMING";
  if (group === "momentum") return "MOMENTUM EXPANSION";
  if (group === "reversal") return "POSSIBLE REVERSAL";
  return up ? "EARLY BULLISH SETUP" : "EARLY BEARISH SETUP";
}

export function phaseOf(group: RadarGroup, status: RadarStatus, side: Side, trend15: string): RadarPhase {
  if (group === "reversal") return status === "CONFIRMED" || status === "EXTENDED" ? "CONFIRMED REVERSAL" : "EARLY REVERSAL";
  if (group === "continuation") return "TREND CONTINUATION";
  if (group === "catalyst") return "CATALYST REACTION";
  if (trend15 === (side === "CE" ? "up" : "down")) return "TREND CONTINUATION";
  return group === "breakout" ? "BREAKOUT" : "MOMENTUM BURST";
}

/** Where an opportunity sits: its level -- else where its move began; for momentum and continuation, its trigger. */
export function anchorOf(s: Pick<RadarSignal, "kind" | "level" | "origin" | "triggerPrice">): number {
  const g = GROUP_OF[s.kind];
  if (g === "momentum" || g === "continuation") return s.triggerPrice;
  return s.level?.price ?? s.origin;
}
