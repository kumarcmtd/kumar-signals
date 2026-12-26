// AI-BEST Radar audit v2 statistics (audit only). Detection, alert quality and trading results are kept apart.
//   quality    per alert: +1 / +2 ATR5 before the stop, stop first, MFE / MAE (60 min), bracket expectancy, PF and
//              max drawdown (every alert taken on its own, overlapping, ATR5, before costs) -- next to random minutes
//   capture    big moves (3+ ATR5) first flagged before 25 / 50 / 75 % of their size; minutes before halfway and
//              after the start; chance = a random alert of that side at the same rate landing in the same window
//   precision  share of alerts inside a same-side big move's early window vs the share of session minutes inside one
//   opps       per opportunity ID: confirmed, completed (T2), invalidated before T1 (false start), faded

import type { Leg } from "../aibestV2/legs";
import { pct, pfs, statsV2, yearOf } from "../aibestV2/reportV2";
import type { Book } from "../aibestV2/replayV2";
import type { Alert2, Eng, Fwd, Opp2, Run2 } from "./replay2";

const MIN = 60_000;
const median = (xs: number[]) => {
  if (!xs.length) return NaN;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor((s.length - 1) / 2)];
};
const f2 = (x: number) => (Number.isFinite(x) ? x.toFixed(2) : "—");
const share = (xs: boolean[]) => (xs.length ? Math.round((xs.filter(Boolean).length / xs.length) * 1000) / 10 : NaN);
const p1 = (x: number) => (Number.isFinite(x) ? `${x}%` : "—");

export interface Bracket {
  exp: number;
  pf: number;
  dd: number;
}
export function bracket(xs: Fwd[]): Bracket {
  let gw = 0;
  let gl = 0;
  let cum = 0;
  let peak = 0;
  let dd = 0;
  for (const f of xs) {
    if (f.res > 0) gw += f.res;
    else gl -= f.res;
    cum += f.res;
    peak = Math.max(peak, cum);
    dd = Math.max(dd, peak - cum);
  }
  return { exp: xs.length ? (gw - gl) / xs.length : NaN, pf: gl > 0 ? gw / gl : gw > 0 ? Infinity : NaN, dd };
}

export interface Q {
  n: number;
  t1: number;
  t1r: number;
  t2: number;
  t2r: number;
  stop: number;
  stopr: number;
  mfe: number;
  mfer: number;
  mae: number;
  maer: number;
  b: Bracket;
  br: Bracket;
}
export function quality(alerts: Alert2[]): Q {
  const a = alerts.filter((x) => x.fwd).sort((p, q) => p.t - q.t);
  const r = alerts.filter((x) => x.rnd).sort((p, q) => p.t - q.t);
  const F = a.map((x) => x.fwd!);
  const R = r.map((x) => x.rnd!);
  return { n: a.length, t1: share(F.map((f) => f.t1)), t1r: share(R.map((f) => f.t1)), t2: share(F.map((f) => f.t2)), t2r: share(R.map((f) => f.t2)), stop: share(F.map((f) => f.stopped && !f.t1)), stopr: share(R.map((f) => f.stopped && !f.t1)), mfe: median(F.map((f) => f.mfe60)), mfer: median(R.map((f) => f.mfe60)), mae: median(F.map((f) => f.mae60)), maer: median(R.map((f) => f.mae60)), b: bracket(F), br: bracket(R) };
}

export function qualityTable(title: string, rows: [string, Alert2[]][]): string[] {
  const out = [`### ${title}`, "", "| Group | Alerts | +1 ATR5 before stop: alert / random | +2 ATR5 before stop | Stop before +1 ATR5 | MFE 60m (ATR5) | MAE 60m (ATR5) | Expectancy ATR5 / alert | PF | Max drawdown (ATR5) |", "|---|---|---|---|---|---|---|---|---|---|"];
  for (const [k, xs] of rows) {
    const q = quality(xs);
    if (!q.n) continue;
    out.push(`| ${k} | ${q.n} | ${p1(q.t1)} / ${p1(q.t1r)} | ${p1(q.t2)} / ${p1(q.t2r)} | ${p1(q.stop)} / ${p1(q.stopr)} | ${f2(q.mfe)} / ${f2(q.mfer)} | ${f2(q.mae)} / ${f2(q.maer)} | ${f2(q.b.exp)} / ${f2(q.br.exp)} | ${pfs(q.b.pf)} / ${pfs(q.br.pf)} | ${Math.round(q.b.dd)} / ${Math.round(q.br.dd)} |`);
  }
  return [...out, ""];
}

export const groupBy = <K extends string>(xs: Alert2[], key: (a: Alert2) => K): [string, Alert2[]][] => {
  const m = new Map<K, Alert2[]>();
  for (const x of xs) {
    const k = key(x);
    const l = m.get(k);
    if (l) l.push(x);
    else m.set(k, [x]);
  }
  return [...m.entries()].sort((a, b) => b[1].length - a[1].length).map(([k, v]) => [k, v]);
};

export interface Cap {
  q25: number;
  q50: number;
  q75: number;
  missed: number;
  lead: number;
  lag: number;
  chance: number;
  perSession: number;
}
/** First alert of the move's side from 10 minutes before its start to its end. */
export function capture(legs: Leg[], alerts: Alert2[], ok: (a: Alert2) => boolean, minutes: number, sessions: number): Cap {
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
  const lags: number[] = [];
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
    if (t !== null && t <= g.q75) {
      q75++;
      lags.push((t - g.start) / MIN);
    } else missed++;
    chance += 1 - Math.exp(-rate[side] * Math.max(1, (g.q50 - w0) / MIN));
  }
  const n = Math.max(1, legs.length);
  return { q25: q25 / n, q50: q50 / n, q75: q75 / n, missed: missed / n, lead: median(leads), lag: median(lags), chance: chance / n, perSession: (times.CE.length + times.PE.length) / Math.max(1, sessions) };
}

/** Share of alerts inside a same-side big move's early window (10 min before its start .. halfway), and the share of
 *  scanned session minutes that lie inside such a window (what random timing would score). */
export function precision(legs: Leg[], alerts: Alert2[], minutes: number): { prec: number; base: number } {
  const win = { CE: [] as [number, number][], PE: [] as [number, number][] };
  for (const g of legs) win[g.dir === 1 ? "CE" : "PE"].push([g.start - 10 * MIN, g.q50]);
  let covered = 0;
  for (const side of ["CE", "PE"] as const) {
    const w = win[side].sort((a, b) => a[0] - b[0]);
    const merged: [number, number][] = [];
    for (const x of w) {
      const last = merged[merged.length - 1];
      if (last && x[0] <= last[1]) last[1] = Math.max(last[1], x[1]);
      else merged.push([x[0], x[1]]);
    }
    win[side] = merged;
    covered += merged.reduce((s, [a, b]) => s + (b - a) / MIN, 0);
  }
  const inside = (side: "CE" | "PE", t: number) => {
    const w = win[side];
    let lo = 0;
    let hi = w.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (w[mid][1] < t) lo = mid + 1;
      else hi = mid;
    }
    return lo < w.length && w[lo][0] <= t;
  };
  return { prec: alerts.length ? alerts.filter((a) => inside(a.side, a.t)).length / alerts.length : NaN, base: covered / Math.max(1, 2 * minutes) };
}

export const CLASSES: [string, (a: Alert2) => boolean][] = [
  ["Any live stage (EARLY, DEVELOPING or CONFIRMED)", (a) => a.status !== "EXTENDED"],
  ["EARLY", (a) => a.status === "EARLY"],
  ["DEVELOPING or CONFIRMED", (a) => a.status === "DEVELOPING" || a.status === "CONFIRMED"],
  ["CONFIRMED", (a) => a.status === "CONFIRMED"],
  ["CONFIRMED, main list (not low-evidence)", (a) => a.status === "CONFIRMED" && !a.low],
  ["STRONG headline", (a) => a.headline.startsWith("STRONG")],
];

export function captureTable(title: string, legs: Leg[], alerts: Alert2[], minutes: number, sessions: number, classes = CLASSES): string[] {
  const out = [`### ${title}`, "", `Big moves (3+ five-minute ATRs): ${legs.length}. Chance = a random alert of that side at the same rate landing between 10 minutes before the move and its halfway point. Precision = share of alerts inside such an early window; base = share of session minutes inside one (random timing).`, "", "| Class | Alerts / session | Before 25% | Before 50% | Before 75% | Not flagged by 75% | Median min before halfway | Median min after start | Chance before 50% | Precision / base |", "|---|---|---|---|---|---|---|---|---|---|"];
  for (const [label, ok] of classes) {
    const al = alerts.filter(ok);
    if (!al.length) continue;
    const c = capture(legs, al, () => true, minutes, sessions);
    const p = precision(legs, al, minutes);
    out.push(`| ${label} | ${c.perSession.toFixed(1)} | ${pct(c.q25 * 1000, 1000)} | ${pct(c.q50 * 1000, 1000)} | ${pct(c.q75 * 1000, 1000)} | ${pct(c.missed * 1000, 1000)} | ${Number.isFinite(c.lead) ? Math.round(c.lead) : "—"} | ${Number.isFinite(c.lag) ? Math.round(c.lag) : "—"} | ${pct(c.chance * 1000, 1000)} | ${pct(p.prec * 1000, 1000)} / ${pct(p.base * 1000, 1000)} |`);
  }
  return [...out, ""];
}

export function oppRows(opps: Opp2[], sessions: number): string[] {
  const out = ["| Engine | Opportunities / session | Reached CONFIRMED | of those: COMPLETED (T2) | INVALIDATED before T1 (false start) | INVALIDATED after T1 | Faded (no longer reported) |", "|---|---|---|---|---|---|---|"];
  for (const eng of ["new", "old"] as Eng[]) {
    const os = opps.filter((o) => o.eng === eng);
    if (!os.length) continue;
    const c = os.filter((o) => o.confAt !== null);
    const sh = (f: (o: Opp2) => boolean) => pct(c.filter(f).length, c.length);
    out.push(`| ${eng === "new" ? "NEW" : "OLD"} | ${(os.length / Math.max(1, sessions)).toFixed(1)} | ${pct(c.length, os.length)} | ${sh((o) => o.end === "COMPLETED")} | ${sh((o) => o.end === "INVALIDATED" && !o.t1Hit)} | ${sh((o) => o.end === "INVALIDATED" && o.t1Hit)} | ${sh((o) => o.end === "faded")} |`);
  }
  return [...out, ""];
}

export function screenRows(run: Run2): string[] {
  const out = ["| Engine | Items on screen (average) | Main list (not extended, not low-evidence) | Near-identical pairs shown together, per session |", "|---|---|---|---|"];
  for (const eng of ["new", "old"] as const) {
    const s = run.screen[eng];
    out.push(`| ${eng === "new" ? "NEW" : "OLD"} | ${(s.live / Math.max(1, s.mins)).toFixed(1)} | ${(s.main / Math.max(1, s.mins)).toFixed(1)} | ${((s.dups / Math.max(1, s.mins)) * 870).toFixed(1)} |`);
  }
  return [...out, ""];
}

/** Big moves: was the move's side CONFIRMED before halfway by the new radar, the old one, both or neither. */
export function beforeAfter(legs: Leg[], alerts: Alert2[]): string[] {
  const first = (eng: Eng) => {
    const t = { CE: [] as number[], PE: [] as number[] };
    for (const a of alerts) if (a.eng === eng && a.status === "CONFIRMED") t[a.side].push(a.t);
    t.CE.sort((x, y) => x - y);
    t.PE.sort((x, y) => x - y);
    return (g: Leg) => {
      const l = t[g.dir === 1 ? "CE" : "PE"];
      const x = l.find((v) => v >= g.start - 10 * MIN);
      return x !== undefined && x <= g.q50;
    };
  };
  const fN = first("new");
  const fO = first("old");
  let both = 0;
  let onlyN = 0;
  let onlyO = 0;
  let none = 0;
  for (const g of legs) {
    const n = fN(g);
    const o = fO(g);
    if (n && o) both++;
    else if (n) onlyN++;
    else if (o) onlyO++;
    else none++;
  }
  return ["| Big moves | CONFIRMED before halfway by both | only NEW | only OLD | neither |", "|---|---|---|---|---|", `| ${legs.length} | ${pct(both, legs.length)} | ${pct(onlyN, legs.length)} | ${pct(onlyO, legs.length)} | ${pct(none, legs.length)} |`, ""];
}

export function bookRows(books: Book[], years: number[]): string[] {
  const out = ["| Book (MODELLED options, every charge) | Trades | Win % | PF | Expectancy Rs / trade | Net Rs | Max drawdown Rs | Random-timing Rs / trade |", "|---|---|---|---|---|---|---|---|"];
  for (const bk of books) {
    const ts = bk.trades.filter((t) => years.includes(yearOf(t.at)));
    const s = statsV2(ts.map((t) => t.base));
    const rs = ts.filter((t) => t.random).map((t) => t.random!.netRs);
    out.push(`| ${bk.name} | ${s.n} | ${s.winPct} | ${pfs(s.pf)} | ${s.avg} | ${s.net} | ${s.maxDd} | ${rs.length ? Math.round(rs.reduce((a, b) => a + b, 0) / rs.length) : "—"} |`);
  }
  return [...out, ""];
}

/** z of (alert rate - random rate) for +1 ATR5 before the stop (pooled two-proportion test). */
export function zT1(xs: Alert2[]): number {
  const a = xs.filter((x) => x.fwd);
  const r = xs.filter((x) => x.rnd);
  const x1 = a.filter((x) => x.fwd!.t1).length;
  const x2 = r.filter((x) => x.rnd!.t1).length;
  if (!a.length || !r.length) return NaN;
  const p = (x1 + x2) / (a.length + r.length);
  const se = Math.sqrt(p * (1 - p) * (1 / a.length + 1 / r.length));
  return se > 0 ? (x1 / a.length - x2 / r.length) / se : NaN;
}
