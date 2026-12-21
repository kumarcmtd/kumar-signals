// Every number the audit reports, from a list of replayed trades (rupees per
// lot). A "win" is a trade that made money AFTER all costs; nothing is
// dropped -- break-evens and day-end exits count as what they made.

import type { LabTrade } from "./sim";

export interface Metrics {
  n: number;
  wins: number;
  losses: number;
  winRate: number | null;
  /** Sum of winning trades / losing trades (net, after costs). */
  grossProfit: number;
  grossLoss: number;
  net: number;
  /** The same trades before costs (mid to mid) and what the costs took. */
  beforeCosts: number;
  costs: number;
  pf: number | null;
  avgWin: number | null;
  avgLoss: number | null;
  /** Net per trade. */
  expectancy: number | null;
  /** Average win / average loss. */
  payoff: number | null;
  maxDD: number;
  maxLossStreak: number;
  months: number;
  winMonths: number;
}

const IST_MS = 5.5 * 3600_000;
export const istYear = (ms: number) => new Date(ms + IST_MS).getUTCFullYear();
const istMonth = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 7);

export function metrics(trades: LabTrade[]): Metrics {
  const t = [...trades].sort((a, b) => a.closeAt - b.closeAt);
  let gp = 0;
  let gl = 0;
  let wins = 0;
  let before = 0;
  let costs = 0;
  let eq = 0;
  let peak = 0;
  let dd = 0;
  let streak = 0;
  let maxStreak = 0;
  const byMonth = new Map<string, number>();
  for (const x of t) {
    if (x.net > 0) {
      wins++;
      gp += x.net;
      streak = 0;
    } else {
      gl += x.net;
      streak++;
      maxStreak = Math.max(maxStreak, streak);
    }
    before += x.gross;
    costs += x.costs;
    eq += x.net;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
    const mo = istMonth(x.openAt);
    byMonth.set(mo, (byMonth.get(mo) ?? 0) + x.net);
  }
  const n = t.length;
  const losses = n - wins;
  return {
    n,
    wins,
    losses,
    winRate: n ? Math.round((wins / n) * 1000) / 10 : null,
    grossProfit: Math.round(gp),
    grossLoss: Math.round(gl),
    net: Math.round(gp + gl),
    beforeCosts: Math.round(before),
    costs: Math.round(costs),
    pf: gl < 0 ? Math.round((gp / -gl) * 100) / 100 : gp > 0 ? 99 : null,
    avgWin: wins ? Math.round(gp / wins) : null,
    avgLoss: losses ? Math.round(gl / losses) : null,
    expectancy: n ? Math.round((gp + gl) / n) : null,
    payoff: wins && losses && gl < 0 ? Math.round((gp / wins / (-gl / losses)) * 100) / 100 : null,
    maxDD: Math.round(dd),
    maxLossStreak: maxStreak,
    months: byMonth.size,
    winMonths: [...byMonth.values()].filter((v) => v > 0).length,
  };
}

export function groupBy(trades: LabTrade[], key: (t: LabTrade) => string): [string, Metrics][] {
  const m = new Map<string, LabTrade[]>();
  for (const t of trades) {
    const k = key(t);
    const list = m.get(k);
    if (list) list.push(t);
    else m.set(k, [t]);
  }
  return [...m.entries()].sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true })).map(([k, v]) => [k, metrics(v)]);
}

const rs = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN")}`);

/** A markdown table, one row per label. */
export function table(rows: [string, Metrics][]): string {
  const head = "| | Calls | Win % | Net ₹ | ₹/call | PF | Avg win | Avg loss | Win/loss size | Max DD | Loss streak | Before costs | Costs | Months + |";
  const sep = "|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|";
  const lines = rows.map(([k, m]) =>
    `| ${k} | ${m.n} | ${m.winRate ?? "—"} | ${rs(m.net)} | ${rs(m.expectancy)} | ${m.pf ?? "—"} | ${rs(m.avgWin)} | ${rs(m.avgLoss)} | ${m.payoff ?? "—"} | ${rs(m.maxDD)} | ${m.maxLossStreak} | ${rs(m.beforeCosts)} | ${rs(m.costs)} | ${m.winMonths}/${m.months} |`,
  );
  return [head, sep, ...lines].join("\n");
}
