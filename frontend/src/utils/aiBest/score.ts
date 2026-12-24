// AI-BEST score, 0-100: catalyst 25, price action 25, volume / momentum 20, support-resistance and VWAP 15, option
// liquidity 15. 85+ Strong, 75-84 Good, 65-74 watch only, below 65 no trade. A ranking rule fixed before any
// backtest -- not a probability and never shown as an accuracy. The catalyst is the news for Crude and the
// weather-model revision for Natural Gas; with no fresh catalyst a setup can still score "Good", never "Strong".

import type { Catalyst } from "./impulse";
import type { Setup } from "./kit";
import { OPT_RULES, type OptionCand } from "./options";

export type ScoreClass = "Strong" | "Good" | "Watch only" | "No trade";
export interface ScorePart {
  key: "catalyst" | "price" | "volume" | "levels" | "option";
  label: string;
  got: number;
  max: number;
  why: string[];
}
export interface BestScore {
  total: number;
  cls: ScoreClass;
  parts: ScorePart[];
}

export const WEIGHTS = { catalyst: 25, price: 25, volume: 20, levels: 15, option: 15 } as const;
export const scoreClass = (n: number): ScoreClass => (n >= 85 ? "Strong" : n >= 75 ? "Good" : n >= 65 ? "Watch only" : "No trade");

export interface ScoreInput {
  setup: Setup;
  catalyst: Catalyst | null;
  /** Slower backdrop: recent news (6 h) for Crude, the weather revision (24 h) for Natural Gas. */
  backdrop: 1 | -1 | 0;
  backdropLabel: string;
  /** Other fast timeframes with a same-side setup; slower trends (15m-4h) with and against. */
  agreeTfs: number;
  contextWith: number;
  contextAgainst: number;
  vwapSide: boolean | null;
  /** Room to the next opposing level and the move the target needs, both in five-minute ATRs. */
  roomAtr: number | null;
  needAtr: number | null;
  expansion: number | null;
  rocAtr: number | null;
  opt: OptionCand | null;
  maxSpread: number;
}

export function bestScore(x: ScoreInput): BestScore {
  const d = x.setup.side === "CE" ? 1 : -1;
  // Catalyst.
  const cw: string[] = [];
  let cat = 8;
  if (x.catalyst && x.catalyst.dir === d) {
    cat = 15 + Math.round((10 * Math.min(100, x.catalyst.strength)) / 100);
    cw.push(`fresh catalyst with it: ${x.catalyst.label}`);
  } else if (x.catalyst && x.catalyst.dir === -d) {
    cat = 0;
    cw.push(`fresh catalyst AGAINST it: ${x.catalyst.label}`);
  } else if (x.catalyst && x.setup.id === "impulse") {
    cat = 15;
    cw.push(`scheduled event, price chose the direction: ${x.catalyst.label}`);
  } else if (x.backdrop === d) {
    cat = 14;
    cw.push(`backdrop agrees: ${x.backdropLabel}`);
  } else if (x.backdrop === -d) {
    cat = 4;
    cw.push(`backdrop against: ${x.backdropLabel}`);
  } else cw.push("no fresh catalyst (nothing against the trade either)");
  // Price action.
  const ev = x.setup.evidence;
  const share = ev.reduce((s, e) => s + (e.ok === true ? 1 : e.ok === null ? 0.5 : 0), 0) / Math.max(1, ev.length);
  const stagePts = x.setup.stage === "TRIGGERED" ? 10 : x.setup.stage === "WATCH" ? 4 : 2;
  const price = stagePts + Math.round(share * 10) + (x.agreeTfs >= 1 ? 3 : 0) + (x.contextWith > x.contextAgainst ? 2 : 0);
  const pw = [`${x.setup.stage.toLowerCase()} (${stagePts})`, `${ev.filter((e) => e.ok === true).length} of ${ev.length} pieces of evidence`];
  if (x.agreeTfs >= 1) pw.push(`also on ${x.agreeTfs} other fast timeframe${x.agreeTfs > 1 ? "s" : ""}`);
  pw.push(`slower trends: ${x.contextWith} with, ${x.contextAgainst} against (context only)`);
  // Volume and momentum.
  const rv = x.setup.relVol;
  const volPts = rv === null ? 3 : rv >= 1.5 ? 10 : rv >= 1.2 ? 7 : rv >= 1 ? 4 : 0;
  const expPts = x.expansion === null ? 0 : x.expansion >= 1.3 ? 5 : x.expansion >= 1.1 ? 3 : 0;
  const rocPts = x.rocAtr === null ? 0 : x.rocAtr >= 1 ? 5 : x.rocAtr >= 0.5 ? 3 : 0;
  const vw = [rv === null ? "volume unavailable" : `volume ${rv}× normal`, x.expansion === null ? "range expansion unknown" : `range ${x.expansion.toFixed(2)}× normal`, x.rocAtr === null ? "momentum unknown" : `6-candle move ${x.rocAtr.toFixed(1)} ATR`];
  // Levels and VWAP.
  const vwPts = x.vwapSide === null ? 2 : x.vwapSide ? 5 : 0;
  const roomPts = x.roomAtr === null ? 6 : x.needAtr === null ? 3 : x.roomAtr >= x.needAtr ? 6 : x.roomAtr >= x.needAtr / 2 ? 3 : 0;
  const L = x.setup.level;
  const lvlPts = !L ? 1 : L.tests >= 3 ? 4 : L.tests === 2 ? 3 : 2;
  const lw = [x.vwapSide === null ? "VWAP unavailable" : x.vwapSide ? `${d === 1 ? "above" : "below"} VWAP` : `wrong side of VWAP`, x.roomAtr === null ? "no opposing level in the way" : `room to the next ${d === 1 ? "resistance" : "support"}: ${x.roomAtr.toFixed(1)} ATR${x.needAtr !== null ? ` (target needs ${x.needAtr.toFixed(1)})` : ""}`, L ? `at ${L.label}` : "no key level involved"];
  // Option liquidity.
  const o = x.opt;
  const ow: string[] = [];
  let opt = 0;
  if (!o) ow.push("no tradable option");
  else {
    const sp = o.spreadPct ?? Infinity;
    opt = (sp <= x.maxSpread / 2 ? 6 : sp <= x.maxSpread ? 3 : 0) + ((o.volume ?? 0) >= 4 * OPT_RULES.minVolume ? 3 : (o.volume ?? 0) >= OPT_RULES.minVolume ? 2 : 0) + ((o.oi ?? 0) >= 4 * OPT_RULES.minOi ? 3 : (o.oi ?? 0) >= OPT_RULES.minOi ? 2 : 0) + (o.delta !== null && o.delta >= OPT_RULES.deltaLo && o.delta <= OPT_RULES.deltaHi ? 3 : 0);
    ow.push(`spread ${o.spreadPct ?? "—"}%`, `volume ${o.volume ?? "—"}, OI ${o.oi ?? "—"}`, `delta ${o.delta ?? "—"}`);
  }
  const parts: ScorePart[] = [
    { key: "catalyst", label: "Catalyst", got: cat, max: WEIGHTS.catalyst, why: cw },
    { key: "price", label: "Price action", got: Math.min(WEIGHTS.price, price), max: WEIGHTS.price, why: pw },
    { key: "volume", label: "Volume / momentum", got: volPts + expPts + rocPts, max: WEIGHTS.volume, why: vw },
    { key: "levels", label: "Levels / VWAP", got: vwPts + roomPts + lvlPts, max: WEIGHTS.levels, why: lw },
    { key: "option", label: "Option liquidity", got: Math.min(WEIGHTS.option, opt), max: WEIGHTS.option, why: ow },
  ];
  const total = parts.reduce((s, p) => s + p.got, 0);
  return { total, cls: scoreClass(total), parts };
}
