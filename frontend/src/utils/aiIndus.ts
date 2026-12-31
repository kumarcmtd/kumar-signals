// AI-INDUS — a momentum engine for the Rs 2,000 NET option-premium target on MCX Crude Oil
// and Natural Gas. This is NOT the AI-BEST 2000 breakout: the signal core is new.
//
// Two detectors, both on completed candles only (never a repaint):
//
//  1. IGNITION — a momentum candle: its range is at least 1.5 x the 14-bar ATR, its body is at
//     least 60% of that range, it closes in the outer 25% of its range, and the fast ATR (5) is
//     at least 1.3 x the slow ATR (20) — i.e. the market has just started to expand, not drifting.
//     CE when the burst closes up, PE when it closes down.
//
//  2. ORB — opening range breakout: the first 15 minutes of the MCX session (09:00-09:15 IST)
//     make the range; the first close beyond it (within the first 90 minutes) is the signal.
//     CE above the opening high, PE below the opening low.
//
// Why these two: Rs 2,000 net on the Crude lot is about 20.8 premium points, which at ~0.6 delta
// is roughly 35 underlying points — a fast expansion move, which is what both detectors look for.
// The move gate (required move <= 1.2 x ATR 15m) is the same owner's rule as before.
//
// Exits (10-point premium stop, 45-minute time stop, 15-minute pre-close exit) live in
// aiIndusExit.ts and are unchanged.

import type { Candle } from "../types";
import { resampleCandles } from "./candleResample";

export const AI_INDUS_TIMEFRAMES = [1, 3, 5, 10, 15, 30, 60] as const;
export type AiIndusTimeframe = (typeof AI_INDUS_TIMEFRAMES)[number];
export type AiIndusSymbol = "CRUDEOIL" | "NATURALGAS";
export type AiIndusSide = "CE" | "PE";
export type AiIndusMethod = "IGNITION" | "IGNITION-2" | "TREND" | "ORB";

/**
 * The AI Edge report (3 months, every engine pooled, rupees at 1 lot) on which TIMEFRAMES made money:
 *   Crude Oil  : 30 min +₹41,930 (34 trades, PF 1.88) · 1 hour +₹2,270 · 15 min −₹1,990 · 10 min −₹17,050
 *   Natural Gas: 1 hour +₹50,378 (53 trades, PF 1.89) · 15 min +₹11,940 · 10 min +₹3,812 · 30 min −₹2,751
 * AI-INDUS therefore only lets a call open on the timeframes that report shows profitable for that
 * symbol; every timeframe is still scanned and shown, they just cannot trigger a call.
 */
export const AI_INDUS_EDGE_TIMEFRAMES: Record<AiIndusSymbol, AiIndusTimeframe[]> = {
  CRUDEOIL: [30, 60],
  NATURALGAS: [60, 15, 10],
};

/** True when the AI Edge report shows this symbol+timeframe making money. */
export function isEdgeTimeframe(symbol: AiIndusSymbol, tf: AiIndusTimeframe): boolean {
  return AI_INDUS_EDGE_TIMEFRAMES[symbol].includes(tf);
}

export const AI_INDUS = {
  /** The underlying move the Rs 2,000 target needs, as a multiple of the 15-minute ATR. */
  moveAtr15Max: 1.2,
  /** Close a call that has not touched T1 after this many minutes. */
  timeStopMin: 45,
  /** No holding inside the last minutes of the MCX session. */
  preCloseMin: 15,
  /** Hard stop on the premium: never risk more than this many premium points. */
  stopPoints: 10,
  /** Rs 2,000 NET per lot is the target. */
  targetRs: 2000,
  /** Calls per session across both commodities. */
  dailyCalls: 3,
  /** Daily paper loss cap, rupees. */
  dailyLossRs: 4000,
  /** Minutes to wait after a stop before a new call. */
  cooldownMin: 10,
  /** Minimum reward:risk on the net plan. */
  minRr: 1.2,
  /** Completed candles examined per scan, newest first. */
  scanBars: 3,
  /** IGNITION: range >= this x ATR(14), body >= this share of the range, close in the outer share. */
  ignitionRangeAtr: 1.5,
  ignitionBody: 0.6,
  ignitionCloseLoc: 0.75,
  /** ATR(5) >= this x ATR(20) — expansion, not a quiet drift. */
  ignitionExpand: 1.3,
  /** Relative volume that confirms when the feed carries volume (never a veto when it does not). */
  ignitionRelVol: 1.3,
  /** TREND: a 10-bar breakout in the direction of the EMA stack — fires many times in a stair-step rally. */
  trendLook: 10,
  trendEmaFast: 20,
  trendEmaSlow: 50,
  trendBufferAtr: 0.05,
  /** Do not chase: a close more than this many ATR beyond the EMA20 is already late. */
  trendMaxExtendAtr: 3,
  /** Invalidation sits this many ATR beyond the breakout level's opposite side. */
  trendStopAtr: 0.3,
  /** IGNITION-2: the softer version of the same shape — looser numbers for quiet sessions. */
  ignition2RangeAtr: 1.2,
  ignition2Body: 0.45,
  ignition2CloseLoc: 0.65,
  ignition2Expand: 1.15,
  ignition2RelVol: 1.2,
  /** ORB: first 15 minutes of the session, break within the first 90 minutes. */
  orbStartMin: 9 * 60,
  orbEndMin: 9 * 60 + 15,
  orbLastEntryMin: 10 * 60 + 30,
  /** A close beyond the level by this much ATR counts as a break. */
  orbBufferAtr: 0.1,
} as const;

export interface AiIndusOpportunity {
  symbol: AiIndusSymbol;
  timeframe: AiIndusTimeframe;
  side: AiIndusSide;
  method: AiIndusMethod;
  stage: "CONFIRMED";
  /** The level the signal broke (ignition candle extreme, or the opening-range edge). */
  level: number;
  triggerPrice: number;
  invalidation: number;
  atr: number;
  relativeVolume: number | null;
  volumeKnown: boolean;
  strength: number;
  triggerAt: number;
  /** How many completed candles ago the trigger candle closed (0 = the newest). */
  ageBars: number;
  eventKey: string;
  reasons: string[];
}
export type AiIndusFrames = Record<AiIndusTimeframe, Candle[]>;

const MINUTE = 60_000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

const finished = (candles: Candle[] | undefined, tf: number, now: number): Candle[] =>
  (candles ?? [])
    .filter((c) => Number.isFinite(Date.parse(c.date)) && Date.parse(c.date) + tf * MINUTE <= now)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

function uniqueByDate(candles: Candle[]): Candle[] {
  const byDate = new Map<string, Candle>();
  for (const candle of candles) byDate.set(candle.date, candle);
  return [...byDate.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

/** The seven frames, all from the same MCX feeds and the same 09:00 IST session anchor. */
export function buildAiIndusFrames(m1: Candle[] | undefined, c5: Candle[] | undefined, history30: Candle[] | undefined, now: number): AiIndusFrames {
  const one = finished(m1, 1, now);
  const five = finished(c5, 5, now);
  const historic30 = finished(history30, 30, now);
  const three = finished(resampleCandles(one, 3), 3, now);
  const ten = finished(resampleCandles(five, 10), 10, now);
  const fifteen = finished(resampleCandles(five, 15), 15, now);
  const current30 = finished(resampleCandles(five, 30), 30, now);
  const thirty = finished(uniqueByDate([...historic30, ...current30]), 30, now);
  const sixty = finished(resampleCandles(thirty, 60), 60, now);
  return { 1: one, 3: three, 5: five, 10: ten, 15: fifteen, 30: thirty, 60: sixty };
}

function trueRange(current: Candle, previous: Candle): number {
  return Math.max(current.high - current.low, Math.abs(current.high - previous.close), Math.abs(current.low - previous.close));
}

/** Mean of the last `period` true ranges strictly before the candidate candle. */
export function atrBefore(candles: Candle[], index: number, period = 14): number | null {
  if (index < period + 1) return null;
  const values: number[] = [];
  for (let i = Math.max(1, index - period); i < index; i++) {
    const value = trueRange(candles[i], candles[i - 1]);
    if (Number.isFinite(value) && value > 0) values.push(value);
  }
  return values.length < period ? null : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values: number[]): number | null {
  const sorted = values.filter((value) => Number.isFinite(value) && value > 0).sort((a, b) => a - b);
  if (!sorted.length) return null;
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function relativeVolume(candles: Candle[], index: number): number | null {
  const base = median(candles.slice(Math.max(0, index - 20), index).map((c) => c.volume ?? 0));
  const current = candles[index]?.volume ?? 0;
  return base && current > 0 ? current / base : null;
}

const round2 = (value: number) => Math.round(value * 100) / 100;
const istMinuteOfDay = (ms: number) => Math.floor((((ms + IST_OFFSET_MS) % DAY_MS) + DAY_MS) % DAY_MS / MINUTE);
const istDayKey = (ms: number) => new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);

function key(tf: AiIndusTimeframe, side: AiIndusSide, method: AiIndusMethod, level: number, triggerAt: number): string {
  return ["AI-INDUS", String(tf) + "m", side, method, String(round2(level)), new Date(triggerAt).toISOString()].join(" · ");
}

/** One set of numbers for the ignition shape. IGNITION is the strict one; IGNITION-2 the softer one. */
interface IgnitionRule { method: "IGNITION" | "IGNITION-2"; rangeAtr: number; body: number; closeLoc: number; expand: number; relVol: number }
const IGNITION_RULES: IgnitionRule[] = [
  { method: "IGNITION", rangeAtr: AI_INDUS.ignitionRangeAtr, body: AI_INDUS.ignitionBody, closeLoc: AI_INDUS.ignitionCloseLoc, expand: AI_INDUS.ignitionExpand, relVol: AI_INDUS.ignitionRelVol },
  { method: "IGNITION-2", rangeAtr: AI_INDUS.ignition2RangeAtr, body: AI_INDUS.ignition2Body, closeLoc: AI_INDUS.ignition2CloseLoc, expand: AI_INDUS.ignition2Expand, relVol: AI_INDUS.ignition2RelVol },
];

/** IGNITION / IGNITION-2: a range/ATR expansion candle that closes at its extreme. */
function ignitionAt(symbol: AiIndusSymbol, tf: AiIndusTimeframe, candles: Candle[], index: number, ageBars: number, rule: IgnitionRule): AiIndusOpportunity | null {
  if (index < 22) return null;
  const current = candles[index];
  if (current.rowCheck || candles[index - 1].rowCheck) return null;
  const atr = atrBefore(candles, index, 14);
  const fast = atrBefore(candles, index, 5);
  const slow = atrBefore(candles, index, 20);
  if (atr === null || fast === null || slow === null || !(atr > 0) || !(slow > 0)) return null;
  const range = current.high - current.low;
  if (!(range > 0)) return null;
  if (range < atr * rule.rangeAtr) return null;
  const body = current.close - current.open;
  if (Math.abs(body) / range < rule.body) return null;
  const up = body > 0;
  const closeLoc = up ? (current.close - current.low) / range : (current.high - current.close) / range;
  if (closeLoc < rule.closeLoc) return null;
  const expansion = fast / slow;
  if (expansion < rule.expand) return null;
  const relVol = relativeVolume(candles, index);
  if (relVol !== null && relVol < rule.relVol) return null;

  const side: AiIndusSide = up ? "CE" : "PE";
  const level = up ? current.high : current.low;
  const invalidation = up ? current.low - atr * 0.2 : current.high + atr * 0.2;
  const triggerAt = Date.parse(current.date) + tf * MINUTE;
  const strength = Math.max(0, Math.min(100, Math.round(
    Math.min(30, (range / atr - rule.rangeAtr) / 1.5 * 30) +
    Math.min(25, (Math.abs(body) / range - rule.body) / 0.4 * 25) +
    Math.min(25, (closeLoc - rule.closeLoc) / 0.25 * 25) +
    Math.min(20, (expansion - rule.expand) / 0.7 * 20),
  )));
  return {
    symbol, timeframe: tf, side, method: rule.method, stage: "CONFIRMED",
    level: round2(level), triggerPrice: round2(current.close), invalidation: round2(invalidation),
    atr: round2(atr), relativeVolume: relVol === null ? null : round2(relVol), volumeKnown: relVol !== null,
    strength, triggerAt, ageBars, eventKey: key(tf, side, rule.method, level, triggerAt),
    reasons: [
      rule.method + ": range " + round2(range) + " = " + round2(range / atr) + " × ATR(14)",
      "Body " + Math.round(Math.abs(body) / range * 100) + "% of the range; close in the outer " + Math.round((1 - closeLoc) * 100) + "%",
      "ATR(5) " + round2(fast) + " vs ATR(20) " + round2(slow) + " → expansion " + round2(expansion) + "×",
      relVol === null ? "Relative volume unavailable — volume is not used as a veto" : "Relative volume " + round2(relVol) + "×",
      "Invalidation at the burst candle's " + (up ? "low" : "high") + " − 0.2 ATR",
      ageBars === 0 ? "Trigger candle: the newest completed bar" : "Trigger candle: " + ageBars + " bars ago",
    ],
  };
}

/** ORB: the first close beyond the 09:00–09:15 IST opening range, inside the first 90 minutes. */
function orbAt(symbol: AiIndusSymbol, tf: AiIndusTimeframe, candles: Candle[], index: number, ageBars: number): AiIndusOpportunity | null {
  if (index < 5) return null;
  const current = candles[index];
  if (current.rowCheck) return null;
  const t = Date.parse(current.date);
  if (!Number.isFinite(t)) return null;
  const minute = istMinuteOfDay(t);
  if (minute < AI_INDUS.orbEndMin || minute > AI_INDUS.orbLastEntryMin) return null;
  const day = istDayKey(t);
  const windowBars: Candle[] = [];
  const between: Candle[] = [];
  for (let i = 0; i <= index - 1; i++) {
    const ms = Date.parse(candles[i].date);
    if (!Number.isFinite(ms) || istDayKey(ms) !== day) continue;
    const m = istMinuteOfDay(ms);
    if (m >= AI_INDUS.orbStartMin && m < AI_INDUS.orbEndMin) windowBars.push(candles[i]);
    else if (m >= AI_INDUS.orbEndMin) between.push(candles[i]);
  }
  if (!windowBars.length) return null;
  const atr = atrBefore(candles, index, 14);
  if (atr === null || !(atr > 0)) return null;
  const orHigh = Math.max(...windowBars.map((c) => c.high));
  const orLow = Math.min(...windowBars.map((c) => c.low));
  const buffer = Math.max(0.01, atr * AI_INDUS.orbBufferAtr);
  const upBreak = current.close > orHigh + buffer;
  const downBreak = current.close < orLow - buffer;
  if (!upBreak && !downBreak) return null;
  // The FIRST close beyond the range: no earlier candle after the window may have closed outside.
  if (between.some((c) => c.close > orHigh + buffer || c.close < orLow - buffer)) return null;
  const side: AiIndusSide = upBreak ? "CE" : "PE";
  const level = upBreak ? orHigh : orLow;
  const invalidation = upBreak ? orLow - atr * 0.1 : orHigh + atr * 0.1;
  const triggerAt = t + tf * MINUTE;
  const range = Math.max(0.01, orHigh - orLow);
  const strength = Math.max(0, Math.min(100, Math.round(
    Math.min(40, Math.abs(current.close - level) / atr / 0.5 * 40) +
    Math.min(30, range / atr / 1.5 * 30) +
    Math.min(30, Math.abs(current.close - current.open) / Math.max(0.01, current.high - current.low) * 30),
  )));
  return {
    symbol, timeframe: tf, side, method: "ORB", stage: "CONFIRMED",
    level: round2(level), triggerPrice: round2(current.close), invalidation: round2(invalidation),
    atr: round2(atr), relativeVolume: relativeVolume(candles, index), volumeKnown: relativeVolume(candles, index) !== null,
    strength, triggerAt, ageBars, eventKey: key(tf, side, "ORB", level, triggerAt),
    reasons: [
      "ORB: opening range (09:00–09:15 IST) " + round2(orLow) + " – " + round2(orHigh),
      "First close beyond the " + (upBreak ? "high" : "low") + ": " + round2(current.close) + " (buffer " + round2(buffer) + ")",
      "Trigger at " + String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0") + " IST, inside the first 90 minutes",
      "Invalidation at the opposite edge of the opening range",
      ageBars === 0 ? "Trigger candle: the newest completed bar" : "Trigger candle: " + ageBars + " bars ago",
    ],
  };
}


/** EMA of the last `period` closes of an array (null until there are enough). */
function emaOf(closes: number[], period: number): number | null {
  if (closes.length < period) return null;
  const k = 2 / (period + 1);
  let e = closes.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < closes.length; i++) e = closes[i] * k + e * (1 - k);
  return e;
}

/**
 * TREND: the base that a rally day needs. A close above the prior 10-bar high while EMA20 > EMA50
 * (CE), or below the prior 10-bar low while EMA20 < EMA50 (PE). Unlike IGNITION this does not need
 * one explosive candle — it fires on each new leg of a stair-step trend, which is how a +5% day
 * is actually built. Not chased: a close more than 3 ATR above EMA20 is already late.
 */
function trendAt(symbol: AiIndusSymbol, tf: AiIndusTimeframe, candles: Candle[], index: number, ageBars: number): AiIndusOpportunity | null {
  if (index < 60) return null;
  const current = candles[index];
  if (current.rowCheck || candles[index - 1].rowCheck) return null;
  const atr = atrBefore(candles, index, 14);
  if (atr === null || !(atr > 0)) return null;
  const closes = candles.slice(0, index + 1).map((c) => c.close);
  const fast = emaOf(closes, AI_INDUS.trendEmaFast);
  const slow = emaOf(closes, AI_INDUS.trendEmaSlow);
  if (fast === null || slow === null) return null;
  const up = fast > slow;
  const down = fast < slow;
  if (!up && !down) return null;
  const look = AI_INDUS.trendLook;
  const window = candles.slice(index - look, index);
  if (window.length !== look) return null;
  const hi = Math.max(...window.map((c) => c.high));
  const lo = Math.min(...window.map((c) => c.low));
  const buffer = Math.max(0.01, atr * AI_INDUS.trendBufferAtr);
  const side: AiIndusSide = up ? "CE" : "PE";
  const level = up ? hi : lo;
  if (up) {
    if (!(current.close > hi + buffer)) return null;
    if (current.close > fast + atr * AI_INDUS.trendMaxExtendAtr) return null;
  } else {
    if (!(current.close < lo - buffer)) return null;
    if (current.close < fast - atr * AI_INDUS.trendMaxExtendAtr) return null;
  }
  const invalidation = up ? lo - atr * AI_INDUS.trendStopAtr : hi + atr * AI_INDUS.trendStopAtr;
  const triggerAt = Date.parse(current.date) + tf * MINUTE;
  const gap = fast - slow;
  const strength = Math.max(0, Math.min(100, Math.round(
    40 +
    Math.min(30, Math.abs(current.close - level) / atr / 0.5 * 30) +
    Math.min(30, Math.abs(gap) / atr / 1.5 * 30),
  )));
  return {
    symbol, timeframe: tf, side, method: "TREND", stage: "CONFIRMED",
    level: round2(level), triggerPrice: round2(current.close), invalidation: round2(invalidation),
    atr: round2(atr), relativeVolume: relativeVolume(candles, index), volumeKnown: relativeVolume(candles, index) !== null,
    strength, triggerAt, ageBars, eventKey: key(tf, side, "TREND", level, triggerAt),
    reasons: [
      "TREND: close " + round2(current.close) + " " + (up ? "above" : "below") + " the prior " + look + "-bar " + (up ? "high " : "low ") + round2(level),
      "EMA" + AI_INDUS.trendEmaFast + " " + round2(fast) + (up ? " > " : " < ") + "EMA" + AI_INDUS.trendEmaSlow + " " + round2(slow) + " → " + (up ? "up" : "down") + " trend",
      "Not chased: close is " + round2(Math.abs(current.close - fast) / atr) + " ATR from EMA20 (limit " + AI_INDUS.trendMaxExtendAtr + ")",
      "Invalidation " + round2(invalidation) + " — beyond the opposite " + look + "-bar side",
      ageBars === 0 ? "Trigger candle: the newest completed bar" : "Trigger candle: " + ageBars + " bars ago",
    ],
  };
}

/** The newest qualifying signal among the last AI_INDUS.scanBars completed candles. */
export function detectAiIndusSignal(symbol: AiIndusSymbol, timeframe: AiIndusTimeframe, candles: Candle[]): AiIndusOpportunity | null {
  for (let ageBars = 0; ageBars < AI_INDUS.scanBars; ageBars++) {
    const index = candles.length - 1 - ageBars;
    if (index < 0) break;
    for (const rule of IGNITION_RULES) {
      const ignition = ignitionAt(symbol, timeframe, candles, index, ageBars, rule);
      if (ignition) return ignition;
    }
    const trend = trendAt(symbol, timeframe, candles, index, ageBars);
    if (trend) return trend;
    const orb = orbAt(symbol, timeframe, candles, index, ageBars);
    if (orb) return orb;
  }
  return null;
}

export function scanAiIndusTimeframes(symbol: AiIndusSymbol, frames: AiIndusFrames): AiIndusOpportunity[] {
  return AI_INDUS_TIMEFRAMES.map((tf) => detectAiIndusSignal(symbol, tf, frames[tf]))
    .filter((item): item is AiIndusOpportunity => item !== null)
    .sort((a, b) => b.strength - a.strength || a.timeframe - b.timeframe);
}

/** The one opportunity a page acts on: the strongest signal across timeframes. */
export function pickAiIndusPrimary(opportunities: AiIndusOpportunity[]): AiIndusOpportunity | null {
  return opportunities[0] ?? null;
}

export interface MoveGate {
  ok: boolean;
  /** The underlying move the Rs 2,000 target needs, in 15-minute ATRs. */
  ratio: number | null;
  reason: string | null;
}

/** The owner's gate: the move the Rs 2,000 target needs must fit inside 1.2 x the 15-minute ATR. */
export function aiIndusMoveGate(requiredMove: number | null, atr15: number | null): MoveGate {
  if (requiredMove === null || atr15 === null || !(atr15 > 0)) return { ok: true, ratio: null, reason: null };
  const ratio = Math.round((requiredMove / atr15) * 10) / 10;
  if (ratio > AI_INDUS.moveAtr15Max) {
    return {
      ok: false, ratio,
      reason: "₹2,000 NET needs " + Math.round(requiredMove) + " underlying points = " + ratio + " × ATR(15m); limit " + AI_INDUS.moveAtr15Max + ".",
    };
  }
  return { ok: true, ratio, reason: null };
}

/** What the underlying did AFTER a call closed — the "was the stop right?" read. */
export interface PostExit {
  verdict: "saved" | "missed" | "flat";
  /** The move in the call's own direction, points. */
  movePts: number;
  text: string;
}

/**
 * After a call is closed, look at the next `minutes` of candles: did the price carry on in the
 * call's direction (we were stopped out too early — "Sorry, we missed") or did it keep going
 * against it (the stop saved us — "Oh, saved")? `neededPts` is the underlying move the T1 target
 * needed (from the entry's own reason list); half of it is the threshold for a verdict.
 */
export function postExitVerdict(optSide: "CE" | "PE", closedAt: number | null, candles: Candle[], neededPts: number | null, minutes = 30): PostExit | null {
  if (closedAt === null || !candles.length) return null;
  const start = candles.findIndex((c) => Date.parse(c.date) >= closedAt);
  if (start < 0) return null;
  const base = candles[Math.max(0, start - 1)].close;
  if (!(base > 0)) return null;
  const end = closedAt + minutes * 60_000;
  let hi = -Infinity;
  let lo = Infinity;
  let n = 0;
  for (let i = start; i < candles.length; i++) {
    const t = Date.parse(candles[i].date);
    if (t > end) break;
    hi = Math.max(hi, candles[i].high);
    lo = Math.min(lo, candles[i].low);
    n++;
  }
  if (!n) return null;
  const up = hi - base;
  const down = base - lo;
  const favourable = optSide === "CE" ? up : down;
  const adverse = optSide === "CE" ? down : up;
  const need = neededPts && neededPts > 0 ? neededPts : Math.max(0.01, base * 0.004);
  const threshold = need * 0.5;
  const dirWord = optSide === "CE" ? "rose" : "fell";
  const againstWord = optSide === "CE" ? "kept falling" : "kept rising";
  if (favourable >= threshold && favourable >= adverse) {
    return {
      verdict: "missed",
      movePts: round2(favourable),
      text: "Sorry… we missed — after the close the price " + dirWord + " " + round2(favourable) + " pts the way the call wanted, enough for T1.",
    };
  }
  if (adverse >= threshold) {
    return {
      verdict: "saved",
      movePts: round2(adverse),
      text: "Oh… saved — after the close the price " + againstWord + " " + round2(adverse) + " pts against the call. The stop was right.",
    };
  }
  return {
    verdict: "flat",
    movePts: round2(Math.max(up, down)),
    text: "After the close the price moved " + round2(Math.max(up, down)) + " pts either way — no clear follow-through.",
  };
}

/** The entry coach: when you open the page after the price has already moved, should you enter now,
 *  wait for a pullback, or leave it alone? Read from the 15-minute trend, not from a signal. */
export type CoachState = "ENTER" | "WAIT_PULLBACK" | "DONT_CHASE" | "TREND_OVER" | "NO_TREND";
export interface EntryCoach {
  state: CoachState;
  side: AiIndusSide | null;
  title: string;
  detail: string;
  /** How far the price is from EMA20, in 15-minute ATRs (signed in the trend's direction). */
  distAtr: number | null;
  /** The level to wait for on a pullback (EMA20). */
  level: number | null;
}

export function aiIndusCoach(c15: Candle[], atr15: number | null, price: number | null, dayOpen: number | null): EntryCoach {
  const none = (state: CoachState, title: string, detail: string): EntryCoach => ({ state, side: null, title, detail, distAtr: null, level: null });
  if (!c15.length || price === null || atr15 === null || !(atr15 > 0)) {
    return none("NO_TREND", "NO READ YET", "Not enough 15-minute candles to judge the trend. Wait for the data.");
  }
  const closes = [...c15.map((c) => c.close), price];
  const fast = emaOf(closes, AI_INDUS.trendEmaFast);
  const slow = emaOf(closes, AI_INDUS.trendEmaSlow);
  if (fast === null || slow === null) {
    return none("NO_TREND", "NO READ YET", "The EMA stack needs 50 fifteen-minute candles. Wait for the data.");
  }
  const gap = fast - slow;
  if (Math.abs(gap) < atr15 * 0.15) {
    return { state: "NO_TREND", side: null, title: "NO TREND — STAY OUT", detail: "EMA20 " + round2(fast) + " and EMA50 " + round2(slow) + " are flat together. A sideways market eats option premium.", distAtr: round2((price - fast) / atr15), level: round2(fast) };
  }
  const up = gap > 0;
  const side: AiIndusSide = up ? "CE" : "PE";
  const dist = (up ? price - fast : fast - price) / atr15;
  const d = Math.round(dist * 10) / 10;

  // Price on the wrong side of EMA20 by more than half an ATR: the leg has lost its momentum.
  if (dist < -0.5) {
    return { state: "TREND_OVER", side, title: "TREND OVER — DON'T ENTER", detail: "Price " + round2(price) + " is " + round2(Math.abs(dist)) + " ATR back through EMA20 " + round2(fast) + ". The " + (up ? "up" : "down") + " leg has stalled — wait for a fresh setup.", distAtr: d, level: round2(fast) };
  }
  // No new extreme in the last 6 bars while already stretched: the push has stopped.
  const recent = c15.slice(-6);
  if (recent.length === 6 && dist > 1.2) {
    const hi = Math.max(...recent.map((c) => c.high));
    const lo = Math.min(...recent.map((c) => c.low));
    const noProgress = up ? hi < Math.max(...c15.slice(-20).map((c) => c.high)) : lo > Math.min(...c15.slice(-20).map((c) => c.low));
    if (noProgress) {
      return { state: "TREND_OVER", side, title: "TREND OVER — DON'T CHASE", detail: "No new " + (up ? "high" : "low") + " in the last 6 fifteen-minute bars and the price is already " + d + " ATR from EMA20 " + round2(fast) + ". The push has stopped.", distAtr: d, level: round2(fast) };
    }
  }
  // Already far from the open of the session: most of the day's move is spent.
  if (dayOpen !== null && dayOpen > 0) {
    const dayMove = (up ? price - dayOpen : dayOpen - price) / atr15;
    if (dayMove > 4) {
      return { state: "DONT_CHASE", side, title: "DON'T CHASE — MOVE MOSTLY DONE", detail: "Price is already " + Math.round(dayMove) + " ATR from the day's open " + round2(dayOpen) + " (" + round2(Math.abs(price - dayOpen)) + " pts). Wait for a pullback to EMA20 " + round2(fast) + ".", distAtr: d, level: round2(fast) };
    }
  }
  if (dist <= 1) {
    return { state: "ENTER", side, title: "ENTER NOW — TREND FRESH", detail: "Price is " + d + " ATR from EMA20 " + round2(fast) + " with EMA20 " + (up ? ">" : "<") + " EMA50 — close to value, room to run. Stop below the last swing; target ₹2,000 net.", distAtr: d, level: round2(fast) };
  }
  if (dist <= 2) {
    return { state: "WAIT_PULLBACK", side, title: "WAIT FOR PULLBACK", detail: "Price is " + d + " ATR above value (EMA20 " + round2(fast) + "). Don't buy the stretch — wait for a pullback to ~" + round2(fast) + " that holds, then enter.", distAtr: d, level: round2(fast) };
  }
  return { state: "DONT_CHASE", side, title: "DON'T CHASE — TOO EXTENDED", detail: "Price is " + d + " ATR from EMA20 " + round2(fast) + ". A pullback to ~" + round2(fast) + " is the next sensible entry, not here.", distAtr: d, level: round2(fast) };
}
