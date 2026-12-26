// FROZEN COPY of frontend/src/utils/aiBestRadar at commit d12a69f (the radar before this fix), kept ONLY so the audit can
// replay the old and the new radar on the same minutes. Not used by the app. Do not edit.
// AI-BEST Radar strength: 0-100, a RANKING of the evidence behind one opportunity -- never a probability. Six
// price-based parts (the same weights as the V2 score): price action, momentum, the level, volume, the slower trend
// (context only: a reversal is never marked down for fighting it) and entry quality (how far past the trigger,
// how far the invalidation is). News, weather and the option are shown separately, not mixed in.

import type { Trend } from "../../../frontend/src/utils/aiBest/frames";
import type { FastFrame } from "../../../frontend/src/utils/aiBest/kit";
import { GROUP_OF, type RadarKind, type RadarSignal } from "./kit";

const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));
const c01 = (x: number) => Math.max(0, Math.min(1, x));
const WEIGHTS = { price: 0.2, momentum: 0.15, level: 0.2, volume: 0.15, structure: 0.1, entry: 0.2 } as const;
/** Level part when the setup has no scored zone. */
const LEVEL_BASE: Record<RadarKind, number> = { supportBounce: 50, resistanceRejection: 50, sweep: 50, trendReversal: 30, vwap: 50, prevDayBreak: 65, dayExtremeBreak: 55, orb: 65, rangeBreak: 50, zoneBreak: 55, retest: 60, momentum: 35, volumeThrust: 35, pullback: 40, news: 45, weather: 45, eia: 50 };

export interface Strength {
  value: number;
  parts: { key: string; label: string; value: number; why: string }[];
  /** Volume 1.2x+ normal, or the frame's range expanding (ATR 5/20 at least 1.2). */
  volumeOrExpansion: boolean;
}

export function strengthOf(x: RadarSignal, f: FastFrame | undefined, a5: number, trend15: Trend): Strength {
  const d = x.side === "CE" ? 1 : -1;
  const price = clamp(60 * c01(x.body) + 40 * c01(x.loc));
  let exp = NaN;
  let roc = NaN;
  let run = false;
  if (f && f.t >= 6) {
    const { s, t } = f;
    exp = s.atr20[t] > 0 ? s.atr5[t] / s.atr20[t] : NaN;
    roc = (d * (s.bars[t].c - s.bars[t - 6].c)) / a5;
    run = d * (s.bars[t].c - s.bars[t - 1].c) > 0 && d * (s.bars[t - 1].c - s.bars[t - 2].c) > 0;
  }
  const momentum = clamp((Number.isFinite(exp) ? 40 * c01((exp - 0.8) / 0.6) : 15) + (Number.isFinite(roc) ? 40 * c01(roc) : 15) + (run ? 20 : 0));
  const level = clamp(x.level?.strength ?? LEVEL_BASE[x.kind]);
  const rv = x.relVol;
  const volume = rv === null ? 40 : rv < 0.8 ? 10 : rv < 1.2 ? 40 : rv < 1.5 ? 70 : rv < 2 ? 90 : 100;
  const reversal = GROUP_OF[x.kind] === "reversal";
  const withTrend = trend15 === (d === 1 ? "up" : "down");
  const against = trend15 === (d === 1 ? "down" : "up");
  const structure = reversal ? 55 : withTrend ? 80 : against ? 35 : 55;
  const past = Math.max(0, (d * (x.price - x.triggerPrice)) / a5);
  const stop = (d * (x.price - x.invalidation)) / a5;
  const entry = clamp(50 * (1 - c01(past)) + (stop > 0 ? 50 * (1 - c01((stop - 0.5) / 1.0)) : 0));
  const parts = [
    { key: "price", label: "Price action", value: price, why: `candle body ${Math.round(x.body * 100)}%, close in its outer ${Math.round((1 - x.loc) * 100)}%` },
    { key: "momentum", label: "Momentum", value: momentum, why: [Number.isFinite(exp) ? `range ${exp.toFixed(2)}× normal` : "range unknown", Number.isFinite(roc) ? `6-candle move ${roc.toFixed(1)} ATR5` : "move unknown"].join(", ") },
    { key: "level", label: "Level", value: level, why: x.level ? x.level.label : "no key level" },
    { key: "volume", label: "Volume", value: volume, why: rv === null ? "volume unavailable" : `${rv.toFixed(2)}× normal` },
    { key: "structure", label: "Slower trend (context)", value: structure, why: reversal ? "reversal: slower trend not required" : `15-minute trend ${trend15}` },
    { key: "entry", label: "Entry quality", value: entry, why: `${past.toFixed(2)} ATR5 past the trigger, invalidation ${stop > 0 ? stop.toFixed(2) : "—"} ATR5 away` },
  ];
  const value = clamp(parts.reduce((a, p) => a + WEIGHTS[p.key as keyof typeof WEIGHTS] * p.value, 0));
  return { value, parts, volumeOrExpansion: (rv !== null && rv >= 1.2) || (Number.isFinite(exp) && exp >= 1.2) };
}
