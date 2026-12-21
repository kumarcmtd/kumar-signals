// The pass/fail gates and the walk-forward test. A config must earn its
// place on data it was never chosen on; nothing here looks at out-of-sample
// numbers to pick anything.

import { istYear, metrics, type Metrics } from "./metrics";
import type { LabTrade } from "./sim";
import type { Config } from "./candidates";

/** In-sample = before this year (2017-2021); out-of-sample = this year on (2022-2026). */
export const OOS_FROM_YEAR = 2022;

export const GATE = {
  isMinTrades: 40,
  isMinPf: 1.15,
  oosMinTrades: 30,
  oosMinPf: 1.1,
  /** Years with at least this many trades count for the stability check... */
  yearMinTrades: 5,
  /** ...and this share of them must make money. */
  yearsPositive: 0.6,
  /** Of the 9 exit settings of the same strategy and timeframe, at least this many must make money out of sample. */
  neighbours: 5,
} as const;

export interface ConfigResult extends Config {
  trades: LabTrade[];
  is: Metrics;
  oos: Metrics;
  oosStress: Metrics;
  years: [number, Metrics][];
  yearsPositive: number;
  yearsCounted: number;
  neighbours: number;
  gates: { inSample: boolean; outOfSample: boolean; doubleSpread: boolean; stableYears: boolean; neighbours: boolean; drawdown: boolean };
  qualified: boolean;
}

const inYears = (t: LabTrade[], from: number, to: number) => t.filter((x) => istYear(x.openAt) >= from && istYear(x.openAt) <= to);

export function byYear(t: LabTrade[]): [number, Metrics][] {
  const ys = [...new Set(t.map((x) => istYear(x.openAt)))].sort();
  return ys.map((y) => [y, metrics(inYears(t, y, y))]);
}

/** Scores every config; `stress` holds the same configs replayed at twice the spread. */
export function evaluate(configs: Config[], trades: Map<string, LabTrade[]>, stress: Map<string, LabTrade[]>): ConfigResult[] {
  const base = configs.map((c) => {
    const t = trades.get(c.key) ?? [];
    const st = stress.get(c.key) ?? [];
    const is = metrics(t.filter((x) => istYear(x.openAt) < OOS_FROM_YEAR));
    const oos = metrics(t.filter((x) => istYear(x.openAt) >= OOS_FROM_YEAR));
    const oosStress = metrics(st.filter((x) => istYear(x.openAt) >= OOS_FROM_YEAR));
    const years = byYear(t);
    const counted = years.filter(([, m]) => m.n >= GATE.yearMinTrades);
    return { ...c, trades: t, is, oos, oosStress, years, yearsCounted: counted.length, yearsPositive: counted.filter(([, m]) => m.net > 0).length };
  });
  const oosPositive = new Map<string, number>();
  for (const r of base) {
    const k = `${r.id}|${r.tf}`;
    oosPositive.set(k, (oosPositive.get(k) ?? 0) + (r.oos.n >= 10 && r.oos.net > 0 ? 1 : 0));
  }
  return base.map((r) => {
    const neighbours = oosPositive.get(`${r.id}|${r.tf}`) ?? 0;
    const gates = {
      inSample: r.is.n >= GATE.isMinTrades && r.is.net > 0 && (r.is.pf ?? 0) >= GATE.isMinPf,
      outOfSample: r.oos.n >= GATE.oosMinTrades && r.oos.net > 0 && (r.oos.pf ?? 0) >= GATE.oosMinPf,
      doubleSpread: r.oosStress.n > 0 && r.oosStress.net > 0,
      stableYears: r.yearsCounted >= 4 && r.yearsPositive / r.yearsCounted >= GATE.yearsPositive,
      neighbours: neighbours >= GATE.neighbours,
      drawdown: r.oos.net > 0 && r.oos.maxDD <= r.oos.net,
    };
    return { ...r, neighbours, gates, qualified: Object.values(gates).every(Boolean) };
  });
}

export interface WalkForwardRow {
  year: number;
  picked: string[];
  test: Metrics;
}

/**
 * Each year from `first + 2`: choose up to `topK` configs on the two years
 * before it only (at least 25 trades, money made, profit factor 1.2+, best
 * profit factor first), then record what they did in that year.
 */
export function walkForward(results: ConfigResult[], first: number, last: number, topK = 3): { rows: WalkForwardRow[]; total: Metrics; trades: LabTrade[] } {
  const rows: WalkForwardRow[] = [];
  const all: LabTrade[] = [];
  for (let y = first + 2; y <= last; y++) {
    const ranked = results
      .map((r) => ({ r, m: metrics(inYears(r.trades, y - 2, y - 1)) }))
      .filter(({ m }) => m.n >= 25 && m.net > 0 && (m.pf ?? 0) >= 1.2)
      .sort((a, b) => (b.m.pf ?? 0) - (a.m.pf ?? 0) || b.m.net - a.m.net)
      .slice(0, topK);
    const test = ranked.flatMap(({ r }) => inYears(r.trades, y, y));
    all.push(...test);
    rows.push({ year: y, picked: ranked.map(({ r }) => r.key), test: metrics(test) });
  }
  return { rows, total: metrics(all), trades: all };
}
