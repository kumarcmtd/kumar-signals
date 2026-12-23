// OPPORTUNITY RADAR -- a market-structure engine kept apart from trade approval. It never reads VALIDATED and
// never makes a call: it finds and tracks setups (support bases, breakouts, retests, breakdowns, failed breaks,
// momentum) on MCX futures candles, 5m to 4h, and rates the EVIDENCE behind each (a setup-quality label, not a
// win probability). The validated-strategy engine (strategy/live.ts) alone decides paper trades. The page, the
// server scan (src/radarCron.ts) and the historical audit (scripts/audit/radarAudit.ts) all use this code.
// Finished candles only; a candle still forming is never used.

import type { Candle } from "../../types";
import { finishedBars } from "../strategy/live";
import { makeSeries, trendAt, type Series } from "./series";
import { zonesAt, type Zone } from "./zones";
import { detectAll, type Evidence, type Observation } from "./detectors";
import { momentumAt, type MomentumState } from "./momentum";

export const RADAR_TFS = [5, 10, 15, 30, 60, 240] as const;
export const TF_ROLE: Record<number, string> = { 5: "early warning", 10: "early warning", 15: "setup confirmation", 30: "base & breakout formation", 60: "primary trend & zones", 240: "major structure" };
const MIN_BARS = 60;
/** A live feed older than this (minutes past the last finished 5-minute candle) pauses the radar. */
export const RADAR_STALE_MIN = 12;

export type Mtf = "Aligned" | "Partially aligned" | "Countertrend" | "Conflicting" | "Unknown";
export type Quality = "Strong" | "Moderate" | "Weak";

export interface RadarItem extends Observation {
  quality: Quality;
  mtf: Mtf;
  /** Candles since the observation's candle, on its own timeframe. */
  ageBars: number;
}
export interface TfRow {
  tf: number;
  role: string;
  trend: "up" | "down" | "range" | "unknown";
  momentum: MomentumState | null;
  zones: number;
  bars: number;
}
export interface RadarView {
  sym: "CRUDEOIL" | "NATURALGAS";
  contract: string | null;
  source: string;
  /** Close time of the last finished 5-minute candle, and its close. */
  asOf: number | null;
  price: number | null;
  stale: boolean;
  note: string | null;
  /** The strongest fresh observations (shown), and every observation (for the server's records). */
  items: RadarItem[];
  all: RadarItem[];
  rows: TfRow[];
}

/** Transparent rating of the evidence -- never a probability of profit. */
export function qualityOf(e: Evidence, mtf: Mtf): Quality {
  const n = [e.structure, e.zone, e.displacement, e.expansion, e.volume === true, mtf === "Aligned" || mtf === "Partially aligned", e.retest === true].filter(Boolean).length;
  if (n >= 4 && e.structure && e.zone) return "Strong";
  if (n >= 3 || (e.structure && e.zone)) return "Moderate";
  return "Weak";
}

/** Higher timeframes (30m, 1h, 4h above the setup's own) agreeing with its direction. Not all need to agree. */
export function mtfFor(dir: 1 | -1, tf: number, trends: Record<number, string>): Mtf {
  const higher = [30, 60, 240].filter((h) => h > tf);
  const directional = higher.map((h) => trends[h]).filter((x) => x === "up" || x === "down");
  if (!directional.length) return "Unknown";
  const withIt = directional.filter((x) => (x === "up") === (dir === 1)).length;
  if (withIt === directional.length) return withIt === higher.length ? "Aligned" : "Partially aligned";
  if (withIt === 0) return "Countertrend";
  return "Conflicting";
}

/** Zones and observations of one series at bar t (the single implementation every caller uses). */
export function scanSeries(s: Series, t: number): { zones: Zone[]; obs: Observation[] } {
  const zones = zonesAt(s.bars, s.r, s.piv, s.atr[t], t);
  return { zones, obs: detectAll(s, t, zones) };
}

const STAGE_RANK = { confirmed: 3, retest: 3, watch: 2, extended: 1 } as const;
const QUALITY_RANK = { Strong: 3, Moderate: 2, Weak: 1 } as const;
const TF_WEIGHT: Record<number, number> = { 5: 0, 10: 0, 15: 1, 30: 1, 60: 1, 240: 0.5 };
export const rankOf = (x: RadarItem) => STAGE_RANK[x.stage] * 10 + QUALITY_RANK[x.quality] * 3 + (x.ageBars <= 3 ? 2 : 0) + TF_WEIGHT[x.tf];

export interface RadarInput {
  sym: "CRUDEOIL" | "NATURALGAS";
  now: number;
  c5: Candle[];
  c30?: Candle[];
  contract?: string | null;
  marketOpen: boolean;
}

export function opportunityRadar(input: RadarInput): RadarView {
  const done5 = input.c5.filter((c) => Date.parse(c.date) + 5 * 60_000 <= input.now);
  const last = done5[done5.length - 1];
  const asOf = last ? Date.parse(last.date) + 5 * 60_000 : null;
  const base = { sym: input.sym, contract: input.contract ?? null, source: "MCX futures candles (Upstox), finished candles only", asOf, price: last ? last.close : null };
  if (!last) return { ...base, stale: true, note: "No MCX candles yet — the radar waits for data.", items: [], all: [], rows: [] };
  const stale = input.marketOpen && input.now - asOf! > RADAR_STALE_MIN * 60_000;
  const rows: TfRow[] = [];
  const trends: Record<number, string> = {};
  const found: (Observation & { ageBars: number })[] = [];
  for (const tf of RADAR_TFS) {
    const bars = finishedBars(input.c5, input.c30, tf, input.now).filter((b) => b.t + tf * 60_000 <= input.now);
    if (bars.length < MIN_BARS) {
      rows.push({ tf, role: TF_ROLE[tf], trend: "unknown", momentum: null, zones: 0, bars: bars.length });
      continue;
    }
    const s = makeSeries(bars, tf);
    const t = bars.length - 1;
    const { zones, obs } = scanSeries(s, t);
    trends[tf] = trendAt(s, t);
    rows.push({ tf, role: TF_ROLE[tf], trend: trendAt(s, t), momentum: momentumAt(s, t).state, zones: zones.length, bars: bars.length });
    for (const o of obs) found.push({ ...o, ageBars: t - o.idx });
  }
  const all: RadarItem[] = found.map((o) => {
    const mtf = o.bias ? mtfFor(o.bias === "CE" ? 1 : -1, o.tf, trends) : "Unknown";
    return { ...o, mtf, quality: qualityOf(o.evidence, mtf) };
  });
  // One item per setup: the same family on the same zone across timeframes keeps its best reading.
  const best = new Map<string, RadarItem>();
  for (const x of all) {
    const k = `${x.family}|${x.zone?.id ?? x.bias}`;
    const y = best.get(k);
    if (!y || rankOf(x) > rankOf(y)) best.set(k, x);
  }
  const items = stale ? [] : [...best.values()].sort((x, y) => rankOf(y) - rankOf(x) || y.at - x.at).slice(0, 4);
  return { ...base, stale, note: stale ? `Live data is ${Math.round((input.now - asOf!) / 60_000)} min old — the radar is paused until fresh candles arrive.` : null, items, all: stale ? [] : all, rows };
}
