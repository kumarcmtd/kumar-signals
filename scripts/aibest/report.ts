// AI-BEST backtest statistics and the PREDECLARED gate (fixed before the first run; audit only). Validation = 2025,
// test = 2026 (to the holdout date). A market is VALIDATED only if every gate line passes. Per-setup, timeframe,
// hour, volatility and event-day tables are descriptive only -- they are never used to pick a winner.

import type { Fill, MarketRun, Trade } from "./replay";

const IST = 5.5 * 3600_000;
export const yearOf = (ms: number) => new Date(ms + IST).getUTCFullYear();
const dayOf = (ms: number) => Math.floor((ms + IST) / 86_400_000);

export interface Stats {
  n: number;
  winPct: number;
  pf: number;
  net: number;
  avg: number;
  avgWin: number;
  avgLoss: number;
  maxDd: number;
  hold: number;
  exits: Record<string, number>;
}

export function stats(fills: Fill[]): Stats {
  const n = fills.length;
  const wins = fills.filter((f) => f.netRs > 0);
  const losses = fills.filter((f) => f.netRs <= 0);
  const gw = wins.reduce((s, f) => s + f.netRs, 0);
  const gl = -losses.reduce((s, f) => s + f.netRs, 0);
  let eq = 0;
  let peak = 0;
  let dd = 0;
  for (const f of fills) {
    eq += f.netRs;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  const exits: Record<string, number> = {};
  for (const f of fills) exits[f.exit] = (exits[f.exit] ?? 0) + 1;
  return {
    n,
    winPct: n ? Math.round((wins.length / n) * 1000) / 10 : 0,
    pf: gl > 0 ? Math.round((gw / gl) * 100) / 100 : gw > 0 ? Infinity : 0,
    net: Math.round(gw - gl),
    avg: n ? Math.round((gw - gl) / n) : 0,
    avgWin: wins.length ? Math.round(gw / wins.length) : 0,
    avgLoss: losses.length ? Math.round(-gl / losses.length) : 0,
    maxDd: Math.round(dd),
    hold: n ? Math.round(fills.reduce((s, f) => s + f.holdMin, 0) / n) : 0,
    exits,
  };
}

/** 95% lower bound of the mean net per trade, resampling whole days (2,000 draws, fixed seed). */
export function bootLow(trades: Trade[]): number {
  const by = new Map<number, number[]>();
  for (const t of trades) by.set(dayOf(t.at), [...(by.get(dayOf(t.at)) ?? []), t.base.netRs]);
  const days = [...by.values()];
  if (days.length < 5) return NaN;
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const means: number[] = [];
  for (let k = 0; k < 2000; k++) {
    let s = 0;
    let n = 0;
    for (let j = 0; j < days.length; j++) {
      const d = days[Math.floor(rnd() * days.length)];
      for (const x of d) s += x;
      n += d.length;
    }
    means.push(n ? s / n : 0);
  }
  means.sort((a, b) => a - b);
  return Math.round(means[Math.floor(0.025 * means.length)]);
}

export interface Gate {
  lines: { label: string; ok: boolean; value: string }[];
  validated: boolean;
}

const pfs = (x: number) => (x === Infinity ? "∞" : x.toFixed(2));

export function gate(trades: Trade[]): Gate {
  const by = (y: number) => trades.filter((t) => yearOf(t.at) === y);
  const val = stats(by(2025).map((t) => t.base));
  const test = stats(by(2026).map((t) => t.base));
  const recent = trades.filter((t) => yearOf(t.at) >= 2025);
  const lb = bootLow(trades);
  const stress = stats(recent.flatMap((t) => (t.stress ? [t.stress] : [])));
  const paired = recent.filter((t) => t.random);
  const eng = paired.length ? paired.reduce((s, t) => s + t.base.netRs, 0) / paired.length : NaN;
  const rnd = paired.length ? paired.reduce((s, t) => s + t.random!.netRs, 0) / paired.length : NaN;
  const years = [2023, 2024, 2025, 2026].map((y) => stats(by(y).map((t) => t.base)).net);
  const lines = [
    { label: "Validation 2025: 30+ trades, PF ≥ 1.10, net > 0", ok: val.n >= 30 && val.pf >= 1.1 && val.net > 0, value: `${val.n} trades, PF ${pfs(val.pf)}, net Rs ${val.net}` },
    { label: "Test 2026: 20+ trades, PF ≥ 1.05, net > 0", ok: test.n >= 20 && test.pf >= 1.05 && test.net > 0, value: `${test.n} trades, PF ${pfs(test.pf)}, net Rs ${test.net}` },
    { label: "2023-26: 95% lower bound of net per trade > 0 (day bootstrap)", ok: lb > 0, value: `Rs ${lb}` },
    { label: "Stress 2025-26 (2× spread, 1 min later, exit IV −10%): PF ≥ 1.0", ok: stress.pf >= 1, value: `PF ${pfs(stress.pf)}, net Rs ${stress.net}` },
    { label: "2025-26: beats matched random timing (net per trade)", ok: eng > rnd, value: `Rs ${Math.round(eng)} vs Rs ${Math.round(rnd)} random` },
    { label: "At least 3 of 4 years with net > 0", ok: years.filter((x) => x > 0).length >= 3, value: years.map((x, i) => `${2023 + i}: Rs ${x}`).join(", ") },
  ];
  return { lines, validated: lines.every((l) => l.ok) };
}

export function detection(run: MarketRun) {
  let early = 0;
  let late = 0;
  let missed = 0;
  const det = [...run.detects].sort((a, b) => a.t - b.t);
  for (const g of run.legs) {
    const side = g.dir === 1 ? "CE" : "PE";
    const first = det.find((d) => d.side === side && d.t >= g.start && d.t <= g.end);
    if (!first) missed++;
    else if (first.t <= g.half) early++;
    else late++;
  }
  const n = run.legs.length;
  const pct = (x: number) => (n ? Math.round((x / n) * 1000) / 10 : 0);
  return { legs: n, early: pct(early), late: pct(late), missed: pct(missed) };
}

export function table(title: string, rows: [string, Trade[]][]): string[] {
  const out = [`### ${title}`, "", "| Group | Trades | Win % | PF | Net Rs | Avg Rs | Avg hold min |", "|---|---|---|---|---|---|---|"];
  for (const [k, ts] of rows) {
    if (!ts.length) continue;
    const s = stats(ts.map((t) => t.base));
    out.push(`| ${k} | ${s.n} | ${s.winPct} | ${pfs(s.pf)} | ${s.net} | ${s.avg} | ${s.hold} |`);
  }
  return [...out, ""];
}

export const groupBy = <K extends string | number>(ts: Trade[], key: (t: Trade) => K): [string, Trade[]][] => {
  const m = new Map<K, Trade[]>();
  for (const t of ts) m.set(key(t), [...(m.get(key(t)) ?? []), t]);
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [String(k), v]);
};
export { pfs };
