// AI-BEST V2 scores, each 0-100 with its reasons. The opportunity score blends six PRICE-BASED parts -- price
// action, momentum, support / resistance strength, volume, market structure, entry quality. The catalyst and the
// option's liquidity are scored separately: the backtest cannot see news or weather history, and liquidity is an
// execution question, not a detection one. A score is never a probability; the threshold that makes a setup
// executable is chosen on training data only (thresholds.ts).

import type { Catalyst } from "../aiBest/impulse";
import type { FastFrame } from "../aiBest/kit";
import { OPT_RULES, type OptionCand } from "../aiBest/options";
import type { Opp } from "./kit";

export interface SubScore {
  key: "price" | "momentum" | "sr" | "volume" | "structure" | "entry" | "catalyst" | "liquidity";
  label: string;
  value: number;
  why: string[];
}
export interface ScoreV2 {
  opportunity: number;
  parts: SubScore[];
  catalyst: SubScore;
  liquidity: SubScore;
}

export const WEIGHTS_V2 = { price: 0.2, momentum: 0.15, sr: 0.2, volume: 0.15, structure: 0.1, entry: 0.2 } as const;
const clamp = (x: number) => Math.max(0, Math.min(100, Math.round(x)));
const c01 = (x: number) => Math.max(0, Math.min(1, x));

export interface ScoreInputV2 {
  opp: Opp;
  frame: FastFrame;
  atr5: number;
  trend15: "up" | "down" | "range" | "unknown";
  catalyst: Catalyst | null;
  backdrop: 1 | -1 | 0;
  opt: OptionCand | null;
  /** The plan's stop distance in five-minute ATRs (NaN when unknown). */
  stopAtr5: number;
}

const SR_BASE: Record<Opp["id"], number> = { orb: 70, levelBreak: 60, squeeze: 50, ignition: 30, flag: 40, sweep: 0, rejection: 0, zoneBreak: 0, news: 40, weather: 40, eia: 45 };

export function scoreV2(x: ScoreInputV2): ScoreV2 {
  const { opp, frame: f, atr5 } = x;
  const d = opp.side === "CE" ? 1 : -1;
  const { s, t } = f;
  const price: SubScore = { key: "price", label: "Price action", value: clamp(60 * c01(opp.body) + 40 * c01(opp.loc)), why: [`candle body ${Math.round(opp.body * 100)}%`, `close in its ${d === 1 ? "top" : "bottom"} ${Math.round((1 - opp.loc) * 100)}%`] };
  const exp = s.atr20[t] > 0 ? s.atr5[t] / s.atr20[t] : NaN;
  const roc = t >= 6 ? (d * (s.bars[t].c - s.bars[t - 6].c)) / atr5 : NaN;
  const run = t >= 2 && d * (s.bars[t].c - s.bars[t - 1].c) > 0 && d * (s.bars[t - 1].c - s.bars[t - 2].c) > 0;
  const momentum: SubScore = { key: "momentum", label: "Momentum", value: clamp((Number.isFinite(exp) ? 40 * c01((exp - 0.8) / 0.6) : 15) + (Number.isFinite(roc) ? 40 * c01(roc) : 15) + (run ? 20 : 0)), why: [Number.isFinite(exp) ? `range ${exp.toFixed(2)}× normal` : "range unknown", Number.isFinite(roc) ? `6-candle move ${roc.toFixed(1)} ATR5` : "move unknown", run ? "two closes its way" : "no two-close run"] };
  const srVal = opp.engine === "B" ? (opp.level?.strength ?? 0) : opp.id === "levelBreak" && /today/.test(opp.level?.label ?? "") ? 50 : SR_BASE[opp.id];
  const sr: SubScore = { key: "sr", label: "Support / resistance", value: clamp(srVal), why: [opp.level ? opp.level.label : "no key level involved"] };
  const rv = opp.relVol;
  const volume: SubScore = { key: "volume", label: "Volume", value: rv === null ? 40 : rv < 0.8 ? 10 : rv < 1.2 ? 40 : rv < 1.5 ? 70 : rv < 2 ? 90 : 100, why: [rv === null ? "volume unavailable" : `${rv.toFixed(2)}× normal for the time of day`] };
  // Reversals are not marked down for fighting the slower trend: a strong level does not need 1h / 4h agreement.
  const reversal = opp.id === "sweep" || opp.id === "rejection";
  const withTrend = x.trend15 === (d === 1 ? "up" : "down");
  const against = x.trend15 === (d === 1 ? "down" : "up");
  const structure: SubScore = { key: "structure", label: "Market structure", value: reversal ? 55 : withTrend ? 80 : against ? 35 : 55, why: [reversal ? "reversal: slower trend not required" : `15-minute structure ${x.trend15}`] };
  const dist = (d * (opp.price - opp.triggerPrice)) / atr5;
  const entry: SubScore = { key: "entry", label: "Entry quality", value: clamp(50 * (1 - c01(dist)) + (Number.isFinite(x.stopAtr5) ? 50 * (1 - c01((x.stopAtr5 - 0.5) / 1.0)) : 20)), why: [`${Math.max(0, dist).toFixed(2)} ATR5 past the trigger`, Number.isFinite(x.stopAtr5) ? `stop ${x.stopAtr5.toFixed(2)} ATR5 away` : "stop unknown"] };
  const parts = [price, momentum, sr, volume, structure, entry];
  const opportunity = clamp(parts.reduce((a, p) => a + WEIGHTS_V2[p.key as keyof typeof WEIGHTS_V2] * p.value, 0));
  const cat = x.catalyst;
  const catalyst: SubScore =
    cat && cat.dir === d
      ? { key: "catalyst", label: "Catalyst", value: clamp(60 + 0.4 * cat.strength), why: [`with it: ${cat.label}`] }
      : cat && cat.dir === -d
        ? { key: "catalyst", label: "Catalyst", value: 0, why: [`AGAINST it: ${cat.label}`] }
        : x.backdrop === d
          ? { key: "catalyst", label: "Catalyst", value: 60, why: ["backdrop agrees"] }
          : x.backdrop === -d
            ? { key: "catalyst", label: "Catalyst", value: 40, why: ["backdrop against"] }
            : { key: "catalyst", label: "Catalyst", value: 50, why: ["no fresh catalyst"] };
  const o = x.opt;
  const liquidity: SubScore = !o
    ? { key: "liquidity", label: "Option liquidity", value: 0, why: ["no tradable option"] }
    : {
        key: "liquidity",
        label: "Option liquidity",
        value: clamp(((o.spreadPct ?? 99) <= 1 ? 40 : (o.spreadPct ?? 99) <= 2 ? 25 : 0) + ((o.volume ?? 0) >= 4 * OPT_RULES.minVolume ? 30 : (o.volume ?? 0) >= OPT_RULES.minVolume ? 15 : 0) + ((o.oi ?? 0) >= 4 * OPT_RULES.minOi ? 30 : (o.oi ?? 0) >= OPT_RULES.minOi ? 15 : 0)),
        why: [`spread ${o.spreadPct ?? "—"}%`, `volume ${o.volume ?? "—"}`, `OI ${o.oi ?? "—"}`],
      };
  return { opportunity, parts, catalyst, liquidity };
}
