// AI-BEST Radar audit statistics (audit only). Detection and alert quality are kept apart from trading results.
//   quality  per alert: did +1 ATR5 (T1) / +2 ATR5 (T2) come before the stop; the furthest move for (MFE) and
//            against (MAE) in 60 minutes -- next to the matched random minute
//   capture  big moves first flagged before 25 / 50 / 75 % of their size, how many minutes before halfway, and
//            the chance level: a random alert at the same rate (per side) landing in the same window
//   trades   modelled options, after every charge, next to the matched random-timing twin

import type { Leg } from "../aibestV2/legs";
import { pct, pfs, statsV2, yearOf } from "../aibestV2/reportV2";
import type { Book } from "../aibestV2/replayV2";
import type { Alert } from "./replayRadar";

const MIN = 60_000;
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "—");
const share = (xs: boolean[]) => (xs.length ? Math.round((xs.filter(Boolean).length / xs.length) * 1000) / 10 : NaN);
const p1 = (x: number) => (Number.isFinite(x) ? `${x}%` : "—");

export interface Quality {
  n: number;
  t1: number;
  t1r: number;
  t2: number;
  t2r: number;
  mfe: number;
  mfer: number;
  mae: number;
  maer: number;
}
export function quality(alerts: Alert[]): Quality {
  const a = alerts.filter((x) => x.fwd);
  const r = alerts.filter((x) => x.rnd);
  return { n: a.length, t1: share(a.map((x) => x.fwd!.t1)), t1r: share(r.map((x) => x.rnd!.t1)), t2: share(a.map((x) => x.fwd!.t2)), t2r: share(r.map((x) => x.rnd!.t2)), mfe: median(a.map((x) => x.fwd!.mfe60)), mfer: median(r.map((x) => x.rnd!.mfe60)), mae: median(a.map((x) => x.fwd!.mae60)), maer: median(r.map((x) => x.rnd!.mae60)) };
}

export function qualityTable(title: string, rows: [string, Alert[]][]): string[] {
  const out = [`### ${title}`, "", "| Group | Alerts | T1 before stop: radar / random | T2 before stop: radar / random | MFE 60 min (ATR5): radar / random | MAE 60 min (ATR5): radar / random |", "|---|---|---|---|---|---|"];
  for (const [k, xs] of rows) {
    const q = quality(xs);
    if (!q.n) continue;
    out.push(`| ${k} | ${q.n} | ${p1(q.t1)} / ${p1(q.t1r)} | ${p1(q.t2)} / ${p1(q.t2r)} | ${f2(q.mfe)} / ${f2(q.mfer)} | ${f2(q.mae)} / ${f2(q.maer)} |`);
  }
  return [...out, ""];
}

export const groupBy = <K extends string>(xs: Alert[], key: (a: Alert) => K): [string, Alert[]][] => {
  const m = new Map<K, Alert[]>();
  for (const x of xs) m.set(key(x), [...(m.get(key(x)) ?? []), x]);
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, v]) => [k, v]);
};

export const CLASSES: [string, (a: Alert) => boolean][] = [
  ["Any live stage (EARLY, DEVELOPING or CONFIRMED)", (a) => a.status !== "EXTENDED"],
  ["DEVELOPING or CONFIRMED", (a) => a.status === "DEVELOPING" || a.status === "CONFIRMED"],
  ["CONFIRMED", (a) => a.status === "CONFIRMED"],
  ["STRONG headline", (a) => a.headline.startsWith("STRONG")],
];

export interface Capture {
  q25: number;
  q50: number;
  q75: number;
  missed: number;
  lead: number;
  chance: number;
  perSession: number;
}
/** First alert of the move's side from 10 minutes before its start to its end. */
export function capture(legs: Leg[], alerts: Alert[], ok: (a: Alert) => boolean, minutes: number, sessions: number): Capture {
  const times = { CE: [] as number[], PE: [] as number[] };
  for (const a of alerts) if (ok(a)) times[a.side].push(a.t);
  times.CE.sort((x, y) => x - y);
  times.PE.sort((x, y) => x - y);
  const rate = { CE: times.CE.length / Math.max(1, minutes), PE: times.PE.length / Math.max(1, minutes) };
  let q25 = 0;
  let q50 = 0;
  let q75 = 0;
  let missed = 0;
  let chance = 0;
  const leads: number[] = [];
  for (const g of legs) {
    const side = g.dir === 1 ? "CE" : "PE";
    const list = times[side];
    const w0 = g.start - 10 * MIN;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid] < w0) lo = mid + 1;
      else hi = mid;
    }
    const t = lo < list.length && list[lo] <= g.end ? list[lo] : null;
    if (t !== null && t <= g.q25) q25++;
    if (t !== null && t <= g.q50) {
      q50++;
      leads.push((g.q50 - t) / MIN);
    }
    if (t !== null && t <= g.q75) q75++;
    else missed++;
    chance += 1 - Math.exp(-rate[side] * Math.max(1, (g.q50 - w0) / MIN));
  }
  const n = Math.max(1, legs.length);
  return { q25: q25 / n, q50: q50 / n, q75: q75 / n, missed: missed / n, lead: median(leads), chance: chance / n, perSession: (times.CE.length + times.PE.length) / Math.max(1, sessions) };
}

export function captureTable(title: string, legs: Leg[], alerts: Alert[], minutes: number, sessions: number): string[] {
  const out = [`### ${title}`, "", `Big moves (3+ five-minute ATRs): ${legs.length}. Chance = a random alert of that side at the same rate landing between 10 minutes before the move and its halfway point.`, "", "| Radar stage | Alerts / session | Before 25% | Before 50% | Before 75% | Not flagged by 75% | Median minutes before halfway | Chance before 50% |", "|---|---|---|---|---|---|---|---|"];
  for (const [label, ok] of CLASSES) {
    const c = capture(legs, alerts, ok, minutes, sessions);
    out.push(`| ${label} | ${c.perSession.toFixed(1)} | ${pct(c.q25 * 1000, 1000)} | ${pct(c.q50 * 1000, 1000)} | ${pct(c.q75 * 1000, 1000)} | ${pct(c.missed * 1000, 1000)} | ${Number.isFinite(c.lead) ? Math.round(c.lead) : "—"} | ${pct(c.chance * 1000, 1000)} |`);
  }
  return [...out, ""];
}

export function bookRows(books: Book[], years: number[]): string[] {
  const out = ["| Book (modelled options, every charge) | Trades | Win % | PF | Net Rs | Avg Rs | Max drawdown Rs | Random-timing avg Rs |", "|---|---|---|---|---|---|---|---|"];
  for (const bk of books) {
    const ts = bk.trades.filter((t) => years.includes(yearOf(t.at)));
    const s = statsV2(ts.map((t) => t.base));
    const rs = ts.filter((t) => t.random).map((t) => t.random!.netRs);
    out.push(`| ${bk.name} alerts | ${s.n} | ${s.winPct} | ${pfs(s.pf)} | ${s.net} | ${s.avg} | ${s.maxDd} | ${rs.length ? Math.round(rs.reduce((a, b) => a + b, 0) / rs.length) : "—"} |`);
  }
  return [...out, ""];
}
