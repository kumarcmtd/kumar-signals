// AI-INDUS — the AI-BEST 2000 objective, rebuilt with the audit fixes.
//
// Objective: bank Rs 2,000 NET per lot on an MCX Crude Oil / Natural Gas option premium
// (Rs 2,000 on the 100-barrel Crude lot = 20 premium points; on the 1,250-unit Gas lot the
// same Rs 2,000 is about 1.7 points — the page says so instead of calling both "20 points").
//
// What is different from AI-BEST 2000 (all of it from the code audit):
//  1. Every scan looks at the last SCAN_BARS completed candles, not only the newest one, so a
//     missed poll or a closed tab no longer loses the breakout.
//  2. A missing volume field no longer blocks every call: relative volume is used when the feed
//     carries it, and "volume unavailable" is stated on the card when it does not.
//  3. The move gate is the owner's rule: the underlying move needed for the Rs 2,000 target must
//     be at most 1.2 x the 15-minute ATR (AI-BEST 2000 allowed 4 x the trigger-timeframe ATR).
//  4. The stop is the nearer of the invalidation premium and entry - 10 premium points.
//  5. A 45-minute time stop and a 15-minutes-before-close exit (see aiIndusExit.ts).
//
// Same signal core as AI-BEST 2000: a close beyond the prior 20-bar high/low by 0.10 ATR
// (DIRECT BREAK), or a retest of such a break in the last three bars (RETEST BREAK).
// CE = resistance breakout, PE = support breakdown. Completed candles only, never a repaint.

import type { Candle } from "../types";
import { resampleCandles } from "./candleResample";

export const AI_INDUS_TIMEFRAMES = [1, 3, 5, 10, 15, 30, 60] as const;
export type AiIndusTimeframe = (typeof AI_INDUS_TIMEFRAMES)[number];
export type AiIndusSymbol = "CRUDEOIL" | "NATURALGAS";
export type AiIndusSide = "CE" | "PE";

/** The rules that make AI-INDUS different. One place, so the page and the tests read the same numbers. */
export const AI_INDUS = {
  /** The underlying move the Rs 2,000 target needs, as a multiple of the 15-minute ATR. */
  moveAtr15Max: 1.2,
  /** Close a call that has not touched T1 after this many minutes. */
  timeStopMin: 45,
  /** No holding inside the last minutes of the MCX session. */
  preCloseMin: 15,
  /** Hard stop on the premium: never risk more than this many premium points. */
  stopPoints: 10,
  /** Rs 2,000 NET per lot is the target, the same as AI-BEST 2000. */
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
  /** The breakout level is the prior 20-bar high / low. */
  levelBars: 20,
} as const;

export interface AiIndusOpportunity {
  symbol: AiIndusSymbol;
  timeframe: AiIndusTimeframe;
  side: AiIndusSide;
  stage: "WATCH" | "CONFIRMED";
  method: "DIRECT BREAK" | "RETEST BREAK";
  level: number;
  triggerPrice: number;
  invalidation: number;
  atr: number;
  relativeVolume: number | null;
  /** False when the feed carries no volume at all — the volume check is then not a veto. */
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

/** One candidate candle, judged on its own close. `index` is that candle. */
function judgeCandle(symbol: AiIndusSymbol, timeframe: AiIndusTimeframe, candles: Candle[], index: number, ageBars: number): AiIndusOpportunity | null {
  if (index < AI_INDUS.levelBars + 2) return null;
  const current = candles[index];
  const previous = candles[index - 1];
  if (current.rowCheck || previous.rowCheck) return null;
  const atr = atrBefore(candles, index);
  if (atr === null || !(atr > 0)) return null;
  const range = current.high - current.low;
  if (!(range > 0)) return null;
  const relVol = relativeVolume(candles, index);
  const volumeKnown = relVol !== null;
  const candidates: { side: AiIndusSide; level: number; method: "DIRECT BREAK" | "RETEST BREAK" }[] = [];

  for (const side of ["CE", "PE"] as const) {
    const direction = side === "CE" ? 1 : -1;
    const buffer = Math.max(0.01, atr * 0.1);
    const levelAt = (at: number) => {
      const window = candles.slice(at - AI_INDUS.levelBars, at);
      if (window.length !== AI_INDUS.levelBars) return null;
      return side === "CE" ? Math.max(...window.map((c) => c.high)) : Math.min(...window.map((c) => c.low));
    };
    const directLevel = levelAt(index);
    if (directLevel !== null && direction * (current.close - directLevel) > buffer && direction * (previous.close - directLevel) <= buffer) {
      candidates.push({ side, level: directLevel, method: "DIRECT BREAK" });
    }
    if (candidates.some((candidate) => candidate.side === side)) continue;
    for (let j = index - 1; j >= Math.max(AI_INDUS.levelBars, index - 3); j--) {
      const oldLevel = levelAt(j);
      if (oldLevel === null || candles[j].rowCheck || direction * (candles[j].close - oldLevel) <= buffer * 0.5) continue;
      const touched = side === "CE"
        ? current.low <= oldLevel + atr * 0.15 && current.close > oldLevel + buffer * 0.5
        : current.high >= oldLevel - atr * 0.15 && current.close < oldLevel - buffer * 0.5;
      if (touched) { candidates.push({ side, level: oldLevel, method: "RETEST BREAK" }); break; }
    }
  }

  const scored = candidates.map((candidate) => {
    const direction = candidate.side === "CE" ? 1 : -1;
    const directionalBody = direction * (current.close - current.open) / range;
    const closeLocation = candidate.side === "CE" ? (current.close - current.low) / range : (current.high - current.close) / range;
    // Volume confirms when the feed has it; when it does not, the volume test is not a veto and the
    // card says "volume unavailable" instead of silently holding every setup at WATCH.
    const confirmed = directionalBody >= 0.45 && closeLocation >= 0.65 && (relVol === null || relVol >= 1.2);
    const volumePoints = relVol === null ? 12 : relVol >= 1.5 ? 25 : relVol >= 1.2 ? 18 : relVol >= 1 ? 9 : 0;
    const bodyPoints = Math.min(25, Math.round(directionalBody / 0.7 * 25));
    const closePoints = Math.min(25, Math.round(closeLocation / 0.85 * 25));
    const breakPoints = Math.min(25, Math.round(Math.abs(current.close - candidate.level) / atr / 0.5 * 25));
    const strength = Math.max(0, Math.min(100, volumePoints + bodyPoints + closePoints + breakPoints));
    const invalidation = candidate.side === "CE"
      ? Math.min(candidate.level - atr * 0.25, current.low - atr * 0.15)
      : Math.max(candidate.level + atr * 0.25, current.high + atr * 0.15);
    const triggerAt = Date.parse(current.date) + timeframe * MINUTE;
    const eventKey = ["AI-INDUS", String(timeframe) + "m", candidate.side, candidate.method, String(round2(candidate.level)), new Date(triggerAt).toISOString()].join(" · ");
    return {
      symbol, timeframe, side: candidate.side, stage: confirmed ? "CONFIRMED" as const : "WATCH" as const,
      method: candidate.method, level: round2(candidate.level), triggerPrice: round2(current.close),
      invalidation: round2(invalidation), atr: round2(atr), relativeVolume: relVol === null ? null : round2(relVol),
      volumeKnown, strength, triggerAt, ageBars, eventKey,
      reasons: [
        candidate.method + ": prior 20-bar " + (candidate.side === "CE" ? "resistance" : "support") + " at " + round2(candidate.level),
        "Completed candle close " + round2(current.close) + "; breakout buffer " + round2(Math.max(0.01, atr * 0.1)),
        "Body " + Math.round(directionalBody * 100) + "%; close location " + Math.round(closeLocation * 100) + "%",
        relVol === null ? "Relative volume unavailable — volume is not used as a veto" : "Relative volume " + round2(relVol) + "x",
        ageBars === 0 ? "Trigger candle: the newest completed bar" : "Trigger candle: " + ageBars + " bars ago (still inside the scan window)",
      ],
    };
  });
  scored.sort((a, b) => Number(b.stage === "CONFIRMED") - Number(a.stage === "CONFIRMED") || b.strength - a.strength);
  return scored[0] ?? null;
}

/** The newest qualifying breakout among the last AI_INDUS.scanBars completed candles. */
export function detectAiIndusBreakout(symbol: AiIndusSymbol, timeframe: AiIndusTimeframe, candles: Candle[]): AiIndusOpportunity | null {
  for (let ageBars = 0; ageBars < AI_INDUS.scanBars; ageBars++) {
    const index = candles.length - 1 - ageBars;
    if (index < 0) break;
    const found = judgeCandle(symbol, timeframe, candles, index, ageBars);
    if (found) return found;
  }
  return null;
}

export function scanAiIndusTimeframes(symbol: AiIndusSymbol, frames: AiIndusFrames): AiIndusOpportunity[] {
  return AI_INDUS_TIMEFRAMES.map((tf) => detectAiIndusBreakout(symbol, tf, frames[tf]))
    .filter((item): item is AiIndusOpportunity => item !== null)
    .sort((a, b) => Number(b.stage === "CONFIRMED") - Number(a.stage === "CONFIRMED") || b.strength - a.strength || a.timeframe - b.timeframe);
}

/** The one opportunity a page acts on: a CONFIRMED setup first, then the strongest. */
export function pickAiIndusPrimary(opportunities: AiIndusOpportunity[]): AiIndusOpportunity | null {
  return opportunities.find((item) => item.stage === "CONFIRMED") ?? opportunities[0] ?? null;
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
