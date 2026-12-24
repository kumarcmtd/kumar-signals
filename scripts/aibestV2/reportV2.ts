// AI-BEST V2 audit statistics (audit only): trade stats, the PREDECLARED threshold-selection rule and gate, and
// big-move capture. Fixed before the training run.
//
// Threshold selection (training 2023-24 only), per market and engine: among the grid thresholds with at least 40
// training trades, profit factor >= 1.0 AND a net profit in BOTH 2023 and 2024, the one with the highest average
// net per trade (ties -> the higher threshold). None -> the engine is DETECTION ONLY in that market.
//
// Gate for the combined V2 book (validation 2025, holdout 2026): validation 30+ trades, PF >= 1.10, net > 0; holdout
// 20+ trades, PF >= 1.05, net > 0; 2025-26 day-bootstrap 95% lower bound of net per trade > 0; stress PF >= 1.0;
// beats matched random timing; catches more big moves before half their size than the existing engine.

import type { Leg } from "./legs";
import type { FillV2, RunV2, Seen, TradeV2 } from "./replayV2";

const IST = 5.5 * 3600_000;
export const yearOf = (ms: number) => new Date(ms + IST).getUTCFullYear();
const dayOf = (ms: number) => Math.floor((ms + IST) / 86_400_000);
export const pfs = (x: number) => (x === Infinity ? "∞" : Number.isFinite(x) ? x.toFixed(2) : "—");
export const pct = (x: number, n: number) => (n ? `${Math.round((x / n) * 1000) / 10}%` : "—");

export interface StatsV2 {
  n: number;
  winPct: number;
  pf: number;
  net: number;
  avg: number;
  maxDd: number;
  hold: number;
  exits: Record<string, number>;
}
export function statsV2(fills: FillV2[]): StatsV2 {
  const n = fills.length;
  const gw = fills.filter((f) => f.netRs > 0).reduce((s, f) => s + f.netRs, 0);
  const gl = -fills.filter((f) => f.netRs <= 0).reduce((s, f) => s + f.netRs, 0);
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
  return { n, winPct: n ? Math.round((fills.filter((f) => f.netRs > 0).length / n) * 1000) / 10 : 0, pf: gl > 0 ? Math.round((gw / gl) * 100) / 100 : gw > 0 ? Infinity : 0, net: Math.round(gw - gl), avg: n ? Math.round((gw - gl) / n) : 0, maxDd: Math.round(dd), hold: n ? Math.round(fills.reduce((s, f) => s + f.holdMin, 0) / n) : 0, exits };
}

export function bootLowV2(trades: TradeV2[]): number {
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

/** The predeclared training selection for one engine: [threshold or null, the reason]. */
export function selectThreshold(byTh: { th: number; trades: TradeV2[] }[]): [number | null, string] {
  const ok = byTh
    .map(({ th, trades }) => ({ th, s: statsV2(trades.map((t) => t.base)), y23: statsV2(trades.filter((t) => yearOf(t.at) === 2023).map((t) => t.base)).net, y24: statsV2(trades.filter((t) => yearOf(t.at) === 2024).map((t) => t.base)).net }))
    .filter((x) => x.s.n >= 40 && x.s.pf >= 1 && x.y23 > 0 && x.y24 > 0)
    .sort((a, b) => b.s.avg - a.s.avg || b.th - a.th);
  return ok.length ? [ok[0].th, `threshold ${ok[0].th}: ${ok[0].s.n} trades, PF ${pfs(ok[0].s.pf)}, avg Rs ${ok[0].s.avg}, 2023 Rs ${ok[0].y23}, 2024 Rs ${ok[0].y24}`] : [null, "no threshold had 40+ trades, PF >= 1.0 and a profit in both training years -> DETECTION ONLY"];
}

/** First seen time of `kind` for the leg's side inside the leg (or null). */
export function firstSeen(run: RunV2, kind: string, g: Leg): Seen | null {
  const list = run.seen.get(`${kind}:${g.dir === 1 ? "CE" : "PE"}`) ?? [];
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t < g.start) lo = mid + 1;
    else hi = mid;
  }
  return lo < list.length && list[lo].t <= g.end ? list[lo] : null;
}

export function captureRow(run: RunV2, legs: Leg[], kind: string): string {
  let q25 = 0;
  let q50 = 0;
  let q75 = 0;
  let any = 0;
  for (const g of legs) {
    const s = firstSeen(run, kind, g);
    if (!s) continue;
    any++;
    if (s.t <= g.q25) q25++;
    if (s.t <= g.q50) q50++;
    if (s.t <= g.q75) q75++;
  }
  return `${pct(q25, legs.length)} | ${pct(q50, legs.length)} | ${pct(q75, legs.length)} | ${pct(legs.length - any, legs.length)}`;
}

export function capture50(run: RunV2, legs: Leg[], kind: string): number {
  return legs.length ? legs.filter((g) => {
    const s = firstSeen(run, kind, g);
    return !!s && s.t <= g.q50;
  }).length / legs.length : 0;
}

export function tableV2(title: string, rows: [string, TradeV2[]][]): string[] {
  const out = [`### ${title}`, "", "| Group | Trades | Win % | PF | Net Rs | Avg Rs | Avg hold min |", "|---|---|---|---|---|---|---|"];
  for (const [k, ts] of rows) {
    if (!ts.length) continue;
    const s = statsV2(ts.map((t) => t.base));
    out.push(`| ${k} | ${s.n} | ${s.winPct} | ${pfs(s.pf)} | ${s.net} | ${s.avg} | ${s.hold} |`);
  }
  return [...out, ""];
}

export const groupV2 = <K extends string | number>(ts: TradeV2[], key: (t: TradeV2) => K): [string, TradeV2[]][] => {
  const m = new Map<K, TradeV2[]>();
  for (const t of ts) m.set(key(t), [...(m.get(key(t)) ?? []), t]);
  return [...m.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([k, v]) => [String(k), v]);
};

/**
 * Chance level for capture: a random detector that is "on" in the same share of session minutes as `kind` (per
 * side) catches a move before half its size with probability 1 - (1 - coverage)^(minutes from start to half).
 */
export function randomCapture50(run: RunV2, legs: Leg[], kind: string, periodMinutes: number): { coverage: number; chance: number } {
  if (!legs.length || periodMinutes <= 0) return { coverage: 0, chance: 0 };
  const y0 = Math.min(...legs.map((g) => g.start));
  const y1 = Math.max(...legs.map((g) => g.end));
  const n = ["CE", "PE"].reduce((a, side) => a + (run.seen.get(`${kind}:${side}`) ?? []).filter((x) => x.t >= y0 && x.t <= y1).length, 0) / 2;
  const c = Math.min(1, n / periodMinutes);
  const chance = legs.reduce((a, g) => a + 1 - Math.pow(1 - c, Math.max(1, Math.round((g.q50 - g.start) / 60_000))), 0) / legs.length;
  return { coverage: c, chance };
}
