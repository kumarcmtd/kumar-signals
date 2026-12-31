import type { Candle } from "../types";
import type { TradeLogEntry } from "./tradeLogCore";
import { resampleCandles } from "./candleResample";

export const AI_BEST_2000_TIMEFRAMES = [1, 3, 5, 10, 15, 30, 60] as const;
export type AiBest2000Timeframe = (typeof AI_BEST_2000_TIMEFRAMES)[number];
export type AiBest2000Symbol = "CRUDEOIL" | "NATURALGAS";
export type AiBest2000Side = "CE" | "PE";

/** Closed paper calls belong in history, never in the live call-card area. */
export function isOpenAiBest2000Call(entry: Pick<TradeLogEntry, "closed"> | null | undefined): boolean {
  return !!entry && !entry.closed;
}

export interface AiBest2000Opportunity {
  symbol: AiBest2000Symbol;
  timeframe: AiBest2000Timeframe;
  side: AiBest2000Side;
  stage: "WATCH" | "CONFIRMED";
  method: "DIRECT BREAK" | "RETEST BREAK" | "TREND CONTINUATION";
  level: number;
  triggerPrice: number;
  invalidation: number;
  atr: number;
  relativeVolume: number | null;
  strength: number;
  triggerAt: number;
  eventKey: string;
  reasons: string[];
}
export type AiBest2000Frames = Record<AiBest2000Timeframe, Candle[]>;
const MINUTE = 60_000;

const finished = (candles: Candle[] | undefined, tf: number, now: number): Candle[] =>
  (candles ?? []).filter((c) => Number.isFinite(Date.parse(c.date)) && Date.parse(c.date) + tf * MINUTE <= now)
    .sort((a, b) => Date.parse(a.date) - Date.parse(b.date));

function uniqueByDate(candles: Candle[]): Candle[] {
  const byDate = new Map<string, Candle>();
  for (const candle of candles) byDate.set(candle.date, candle);
  return [...byDate.values()].sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
}

/** All frames use the same MCX feeds and session-aligned resampling. */
export function buildAiBest2000Frames(m1: Candle[] | undefined, c5: Candle[] | undefined, history30: Candle[] | undefined, now: number): AiBest2000Frames {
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
/** Mean of the last 14 completed true ranges strictly before the candidate candle. */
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

/** Detect a close beyond the prior 20-bar high/low or a retest of a break from the prior three bars. */
function emaSeries(values: number[], period: number): number[] {
  if (!values.length) return [];
  const alpha = 2 / (period + 1);
  const out = [values[0]];
  for (let i = 1; i < values.length; i++) out.push(values[i] * alpha + out[i - 1] * (1 - alpha));
  return out;
}

/**
 * Scan completed candles for the original 20-bar breakout/retest and two
 * additional continuation entries: EMA pullback resumption and strong
 * three-bar range expansion in an aligned 9/21/50 EMA trend.
 */
export function detectAiBest2000Breakout(symbol: AiBest2000Symbol, timeframe: AiBest2000Timeframe, candles: Candle[]): AiBest2000Opportunity | null {
  const index = candles.length - 1;
  if (index < 22) return null;
  const current = candles[index];
  const previous = candles[index - 1];
  if (current.rowCheck || previous.rowCheck) return null;
  const atr = atrBefore(candles, index);
  if (atr === null || !(atr > 0)) return null;
  const range = current.high - current.low;
  if (!(range > 0)) return null;
  const relVol = relativeVolume(candles, index);
  const closes = candles.map((c) => c.close);
  const e9 = emaSeries(closes, 9);
  const e21 = emaSeries(closes, 21);
  const e50 = emaSeries(closes, 50);
  type Method = "DIRECT BREAK" | "RETEST BREAK" | "TREND CONTINUATION";
  type Candidate = { side: AiBest2000Side; level: number; method: Method; invalidation?: number; detail?: string; minRelVol?: number };
  const candidates: Candidate[] = [];

  for (const side of ["CE", "PE"] as const) {
    const direction = side === "CE" ? 1 : -1;
    const buffer = Math.max(0.01, atr * 0.10);
    const levelAt = (at: number) => {
      const window = candles.slice(at - 20, at);
      if (window.length !== 20) return null;
      return side === "CE" ? Math.max(...window.map((c) => c.high)) : Math.min(...window.map((c) => c.low));
    };
    const directLevel = levelAt(index);
    if (directLevel !== null && direction * (current.close - directLevel) > buffer && direction * (previous.close - directLevel) <= buffer) {
      candidates.push({ side, level: directLevel, method: "DIRECT BREAK" });
      continue;
    }

    let retestAdded = false;
    for (let j = index - 1; j >= Math.max(20, index - 3); j--) {
      const oldLevel = levelAt(j);
      if (oldLevel === null || candles[j].rowCheck || direction * (candles[j].close - oldLevel) <= buffer * 0.5) continue;
      const touched = side === "CE"
        ? current.low <= oldLevel + atr * 0.15 && current.close > oldLevel + buffer * 0.5
        : current.high >= oldLevel - atr * 0.15 && current.close < oldLevel - buffer * 0.5;
      if (touched) {
        candidates.push({ side, level: oldLevel, method: "RETEST BREAK" });
        retestAdded = true;
        break;
      }
    }
    if (retestAdded) continue;

    if (index < 52) continue;
    const aligned = side === "CE"
      ? e9[index] > e21[index] && e21[index] > e50[index] && current.close > e21[index]
      : e9[index] < e21[index] && e21[index] < e50[index] && current.close < e21[index];
    if (!aligned) continue;

    const pullbackSeen = candles.slice(Math.max(50, index - 5), index).some((bar, offset) => {
      const j = Math.max(50, index - 5) + offset;
      return side === "CE"
        ? bar.low <= e9[j] + atr * 0.30 && bar.close >= e21[j] - atr * 0.20
        : bar.high >= e9[j] - atr * 0.30 && bar.close <= e21[j] + atr * 0.20;
    });
    const pullbackResume = pullbackSeen && (side === "CE"
      ? current.close > previous.high + atr * 0.02 && current.close > current.open && current.close >= e9[index] - atr * 0.25
      : current.close < previous.low - atr * 0.02 && current.close < current.open && current.close <= e9[index] + atr * 0.25);

    const prev3 = candles.slice(index - 3, index);
    const prev3High = Math.max(...prev3.map((bar) => bar.high));
    const prev3Low = Math.min(...prev3.map((bar) => bar.low));
    const directionalBody = direction * (current.close - current.open) / range;
    const closeLocation = side === "CE" ? (current.close - current.low) / range : (current.high - current.close) / range;
    const extensionAtr = Math.abs(current.close - e9[index]) / atr;
    const impulseResume = (side === "CE"
      ? current.close > prev3High + atr * 0.03
      : current.close < prev3Low - atr * 0.03) &&
      directionalBody >= 0.50 && closeLocation >= 0.72 && extensionAtr <= 1.8;

    const isPullback = pullbackResume && directionalBody >= 0.30 && closeLocation >= 0.60;
    const isImpulse = impulseResume;
    if (isPullback || isImpulse) {
      const swing = candles.slice(Math.max(50, index - 5), index);
      const invalidation = side === "CE"
        ? Math.min(...swing.map((bar) => bar.low)) - atr * 0.15
        : Math.max(...swing.map((bar) => bar.high)) + atr * 0.15;
      candidates.push({
        side,
        level: e21[index],
        method: "TREND CONTINUATION",
        invalidation,
        detail: isPullback
          ? "9/21/50 EMA trend aligned; pullback resumed above/below the fast EMA zone."
          : "9/21/50 EMA trend aligned; strong impulse cleared the previous three-bar range.",
        minRelVol: isPullback ? 0.85 : 1.05,
      });
    }
  }

  const scored = candidates.map((candidate) => {
    const direction = candidate.side === "CE" ? 1 : -1;
    const directionalBody = direction * (current.close - current.open) / range;
    const closeLocation = candidate.side === "CE" ? (current.close - current.low) / range : (current.high - current.close) / range;
    const isTrend = candidate.method === "TREND CONTINUATION";
    const minBody = isTrend && candidate.minRelVol === 0.85 ? 0.30 : isTrend ? 0.50 : 0.45;
    const minClose = isTrend && candidate.minRelVol === 0.85 ? 0.60 : isTrend ? 0.72 : 0.65;
    const minVolume = isTrend ? (candidate.minRelVol ?? 1) : 1.2;
    const confirmed = directionalBody >= minBody && closeLocation >= minClose && relVol !== null && relVol >= minVolume;
    const volumePoints = relVol === null ? 0 : relVol >= 1.5 ? 25 : relVol >= 1.2 ? 18 : relVol >= 1 ? 12 : relVol >= 0.85 ? 8 : 0;
    const bodyPoints = Math.max(0, Math.min(25, Math.round(directionalBody / 0.7 * 25)));
    const closePoints = Math.max(0, Math.min(25, Math.round(closeLocation / 0.85 * 25)));
    const breakPoints = Math.min(25, Math.round(Math.abs(current.close - candidate.level) / atr / 0.5 * 25));
    const strength = Math.max(0, Math.min(100, volumePoints + bodyPoints + closePoints + breakPoints));
    const invalidation = candidate.invalidation ?? (candidate.side === "CE"
      ? Math.min(candidate.level - atr * 0.25, current.low - atr * 0.15)
      : Math.max(candidate.level + atr * 0.25, current.high + atr * 0.15));
    const triggerAt = Date.parse(current.date) + timeframe * MINUTE;
    const eventKey = ["AI-BEST 2000", String(timeframe) + "m", candidate.side, candidate.method, String(round2(candidate.level)), new Date(triggerAt).toISOString()].join(" · ");
    return {
      symbol, timeframe, side: candidate.side, stage: confirmed ? "CONFIRMED" as const : "WATCH" as const,
      method: candidate.method, level: round2(candidate.level), triggerPrice: round2(current.close),
      invalidation: round2(invalidation), atr: round2(atr), relativeVolume: relVol === null ? null : round2(relVol),
      strength, triggerAt, eventKey,
      reasons: [
        candidate.method + ": " + (candidate.detail ?? ("prior 20-bar " + (candidate.side === "CE" ? "resistance" : "support") + " at " + round2(candidate.level))),
        "Completed candle close " + round2(current.close) + "; breakout buffer " + round2(Math.max(0.01, atr * 0.1)),
        "Body " + Math.round(directionalBody * 100) + "%; close location " + Math.round(closeLocation * 100) + "%",
        relVol === null ? "Relative volume unavailable" : "Relative volume " + round2(relVol) + "x",
      ],
    };
  });
  scored.sort((a, b) => Number(b.stage === "CONFIRMED") - Number(a.stage === "CONFIRMED") || b.strength - a.strength);
  return scored[0] ?? null;
}

export function scanAiBest2000Timeframes(symbol: AiBest2000Symbol, frames: AiBest2000Frames): AiBest2000Opportunity[] {
  return AI_BEST_2000_TIMEFRAMES.map((tf) => detectAiBest2000Breakout(symbol, tf, frames[tf]))
    .filter((item): item is AiBest2000Opportunity => item !== null)
    .sort((a, b) => Number(b.stage === "CONFIRMED") - Number(a.stage === "CONFIRMED") || b.strength - a.strength || a.timeframe - b.timeframe);
}
function wilson(hits: number, samples: number): [number, number] | null {
  if (samples <= 0) return null;
  const z = 1.96, p = hits / samples, z2 = z * z, denominator = 1 + z2 / samples;
  const center = (p + z2 / (2 * samples)) / denominator;
  const margin = z * Math.sqrt((p * (1 - p) + z2 / (4 * samples)) / samples) / denominator;
  return [Math.max(0, (center - margin) * 100), Math.min(100, (center + margin) * 100)];
}
export interface AiBest2000TargetRate {
  target: "T1" | "T2" | "T3";
  hits: number;
  samples: number;
  percentage: number | null;
  low: number | null;
  high: number | null;
}
export function calculateAiBest2000TargetRates(entries: readonly TradeLogEntry[], side: AiBest2000Side, timeframe: AiBest2000Timeframe): { samples: number; earlySample: boolean; rates: AiBest2000TargetRate[] } {
  const prefix = "AI-BEST 2000 · " + timeframe + "m · " + side + " ·";
  const resolved = entries.filter((entry) =>
    entry.closed && entry.closedAt !== null && entry.optSide === side &&
    entry.meta?.label.startsWith(prefix) &&
    ["sl_hit", "stopped_breakeven", "stopped_after_t1", "target3_hit"].includes(entry.status)
  );
  const samples = resolved.length;
  const rates = (["T1", "T2", "T3"] as const).map((target, index) => {
    const hits = resolved.filter((entry) => entry.targetsHit[index]).length;
    const interval = wilson(hits, samples);
    return {
      target, hits, samples,
      percentage: samples ? Math.round((hits / samples) * 1000) / 10 : null,
      low: interval ? Math.round(interval[0] * 10) / 10 : null,
      high: interval ? Math.round(interval[1] * 10) / 10 : null,
    };
  });
  return { samples, earlySample: samples < 30, rates };
}


export type AiBest2000FeedState = "RECEIVED" | "STALE" | "WAITING";

/** Exchange-data timestamp based state. A successful HTTP fetch alone is not proof of fresh market data. */
export function classifyAiBest2000Feed(hasData: boolean, exchangeAt: number | null, now: number, maxAgeMs: number): AiBest2000FeedState {
  if (!hasData || exchangeAt === null || !Number.isFinite(exchangeAt)) return "WAITING";
  return exchangeAt <= now && now - exchangeAt <= maxAgeMs ? "RECEIVED" : "STALE";
}
