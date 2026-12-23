// Helpers for the forensic audit (scripts/audit/forensic.ts; audit only): statistics with confidence
// intervals, causal volatility and market-regime labels, and the loss categories.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { b76, sessionsClock, type Calendar, type Own } from "./indep";

const IST_MS = 5.5 * 3600_000;
const DAY = 86_400_000;
const MIN = 60_000;
export const dayOf = (ms: number) => Math.floor((ms + IST_MS) / DAY);
export const yearOf = (ms: number) => new Date(ms + IST_MS).getUTCFullYear();
export const istText = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 16).replace("T", " ");

export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Stats {
  n: number;
  wins: number;
  wr: number | null;
  pf: number | null;
  avg: number | null;
  net: number;
  dd: number;
  streak: number;
  avgWin: number | null;
  avgLoss: number | null;
}
/** One-lot results in trade order: win rate, profit factor (null with no loss), average, net, drawdown, longest losing run. */
export function stats(nets: number[]): Stats {
  let eq = 0, peak = 0, dd = 0, run = 0, streak = 0, gp = 0, gl = 0, wins = 0;
  for (const x of nets) {
    eq += x;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
    if (x > 0) (wins++, (gp += x), (run = 0));
    else (gl -= x), (streak = Math.max(streak, ++run));
  }
  const n = nets.length;
  const r = (v: number) => Math.round(v * 100) / 100;
  return { n, wins, wr: n ? Math.round((wins / n) * 1000) / 10 : null, pf: gl > 0 ? r(gp / gl) : null, avg: n ? Math.round(eq / n) : null, net: Math.round(eq), dd: Math.round(dd), streak, avgWin: wins ? Math.round(gp / wins) : null, avgLoss: n - wins ? Math.round(gl / (n - wins)) : null };
}

/** Wilson 95% interval for a win rate (percent). */
export function wilson(k: number, n: number, z = 1.96): [number, number] | null {
  if (!n) return null;
  const p = k / n;
  const d = 1 + (z * z) / n;
  const c = (p + (z * z) / (2 * n)) / d;
  const h = (z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n))) / d;
  return [Math.round((c - h) * 1000) / 10, Math.round((c + h) * 1000) / 10];
}

export interface Boot {
  meanLo: number;
  meanHi: number;
  pfLo: number | null;
  pfHi: number | null;
  /** Share of resamples whose mean is at or below zero (one-sided bootstrap p for "no edge"). */
  pNeg: number;
}
/** Percentile bootstrap (resampling trades) of the mean and the profit factor, 95% two-sided. */
export function boot(nets: number[], B: number, seed: number): Boot | null {
  const n = nets.length;
  if (n < 10) return null;
  const r = rng(seed);
  const means = new Float64Array(B);
  const pfs = new Float64Array(B);
  let neg = 0;
  for (let k = 0; k < B; k++) {
    let s = 0, gp = 0, gl = 0;
    for (let q = 0; q < n; q++) {
      const x = nets[Math.floor(r() * n)];
      s += x;
      if (x > 0) gp += x;
      else gl -= x;
    }
    means[k] = s / n;
    pfs[k] = gl > 0 ? gp / gl : Infinity;
    if (s <= 0) neg++;
  }
  means.sort();
  pfs.sort();
  const q = (a: Float64Array, p: number) => a[Math.min(B - 1, Math.floor(p * B))];
  const fin = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : null);
  return { meanLo: Math.round(q(means, 0.025)), meanHi: Math.round(q(means, 0.975)), pfLo: fin(q(pfs, 0.025)), pfHi: fin(q(pfs, 0.975)), pNeg: Math.round((neg / B) * 10000) / 10000 };
}

/** IV rank of each IST day: the day's first option volatility against the previous 250 sessions (needs 120). Known before the day trades. */
export function ivRankByDay(bars: Bar[], iv: number[]): Map<number, number> {
  const first = new Map<number, number>();
  for (let i = 0; i < bars.length; i++) {
    const d = dayOf(bars[i].t);
    if (!first.has(d) && Number.isFinite(iv[i])) first.set(d, iv[i]);
  }
  const days = [...first.keys()].sort((a, b) => a - b);
  const out = new Map<number, number>();
  days.forEach((d, k) => {
    if (k < 120) return;
    const past = days.slice(Math.max(0, k - 250), k).map((x) => first.get(x)!);
    out.set(d, past.filter((v) => v < first.get(d)!).length / past.length);
  });
  return out;
}

export type Regime = "bull" | "bear" | "sideways" | "unknown";
/**
 * Market regime known before a day trades, from the last 60 completed sessions: the 60-session log return
 * in units of its own daily volatility (z). Bull z >= 1, bear z <= -1, otherwise sideways.
 */
export function regimeByDay(days: Bar[]): Map<number, Regime> {
  const out = new Map<number, Regime>();
  const c = days.map((b) => b.c);
  for (let k = 0; k + 1 < days.length; k++) {
    const next = dayOf(days[k + 1].t);
    if (k < 60) {
      out.set(next, "unknown");
      continue;
    }
    let s = 0, s2 = 0;
    for (let q = k - 59; q <= k; q++) {
      const r = Math.log(c[q] / c[q - 1]);
      s += r;
      s2 += r * r;
    }
    const sd = Math.sqrt(Math.max(0, s2 / 60 - (s / 60) ** 2));
    const z = sd > 0 ? Math.log(c[k] / c[k - 60]) / (sd * Math.sqrt(60)) : 0;
    out.set(next, z >= 1 ? "bull" : z <= -1 ? "bear" : "sideways");
  }
  return out;
}

/** The loss categories, in the order they are tried (the first that fits is the main cause; every fit is a tag). */
export const LOSS_RULES: [string, string][] = [
  ["gap", "Gap: the stop was filled at a candle that opened beyond it"],
  ["volShock", "Volatility shock: realized volatility during the trade at least 2× the volatility the option was priced at"],
  ["expiry", "Expiry: 2 sessions or fewer to the option's expiry at entry"],
  ["reversal", "Trend reversal: went at least 0.5R our way, then lost"],
  ["falseBreakout", "False breakout: never 0.5R our way and stopped, or drifted 0.25R+ against us to the day-end exit"],
  ["timing", "Poor timing: day-end exit with under 3 hours between entry and the forced exit"],
  ["sideways", "Sideways: day-end exit with the futures within 0.25R of the entry"],
  ["theta", "Theta: day-end exit with the futures at or beyond the entry our way, but the premium lost"],
  ["premium", "Excessive premium: IV in the top 20% of its past year at entry"],
  ["spread", "Wide spread / costs: spread and charges at least half of the loss"],
  ["other", "Other"],
];
/** Measured only by re-running with a stress (impossible in the base model, which fills stops at their level, keeps IV fixed and exits at once). */
export const STRESS_ONLY = ["SL slippage (1–3 ticks)", "IV contraction (exit IV −10%)", "Late exit (exit at the next candle's open)"];

export interface LossRow {
  side: "CE" | "PE";
  at: number;
  outcome: string;
  mfeR: number;
  maeR: number;
  moveR: number;
  sessions: number;
  ivRank: number | null;
  net: number;
  thetaRs: number;
  primary: string;
  tags: string[];
}

/** Sessions (weekdays) from the entry day to the expiry day, entry day excluded. */
function sessionsTo(openAt: number, exp: number): number {
  let n = 0;
  for (let d = dayOf(openAt) + 1; d <= dayOf(exp); d++) {
    const wd = new Date(d * DAY).getUTCDay();
    if (wd !== 0 && wd !== 6) n++;
  }
  return n;
}

/** Classifies one losing trade. `perYear` annualizes 5-minute returns as the volatility model does. */
export function classifyLoss(t: Own, bars: Bar[], cal: Calendar, perYear: number, lot: number, ivRank: number | null): LossRow {
  const call = t.side === "CE";
  const dir = call ? 1 : -1;
  const R = t.R > 0 ? t.R : 1;
  const stopLevel = t.outcome === "breakeven" ? t.F0 : t.sig.stop;
  const gap = (t.outcome === "stop" || t.outcome === "breakeven") && t.jRule > t.e && dir * (bars[t.jRule].o - stopLevel) <= 0;
  let s = 0, s2 = 0, k = 0;
  for (let q = Math.max(1, t.e); q <= t.j; q++) {
    const r = Math.log(bars[q].c / bars[q - 1].c);
    s += r;
    s2 += r * r;
    k++;
  }
  const rv = k >= 3 ? Math.sqrt(Math.max(0, s2 / k - (s / k) ** 2) * perYear) : 0;
  const volShock = rv >= 2 * (t.sigma / 1.15);
  const sessions = sessionsTo(t.openAt, t.exp);
  const eod = t.outcome === "eod";
  const moveR = (dir * (t.exitF - t.F0)) / R;
  const cut = cal.closeAt[t.e] - 15 * MIN;
  const clock = sessionsClock(cal.closeAt[t.e], t.exp);
  const exitAt = Math.min(t.closeAt - 5 * MIN, cut);
  const thetaRs = Math.round((b76(t.F0, t.K, clock(exitAt), t.sigma, call) - b76(t.F0, t.K, clock(t.openAt), t.sigma, call)) * lot);
  const fits: Record<string, boolean> = {
    gap,
    volShock,
    expiry: sessions <= 2,
    reversal: t.mfeR >= 0.5,
    falseBreakout: (t.outcome === "stop" && t.mfeR < 0.5) || (eod && moveR <= -0.25),
    timing: eod && cut - t.openAt < 180 * MIN,
    sideways: eod && Math.abs(moveR) < 0.25 && t.mfeR < 0.5,
    theta: eod && moveR >= 0,
    premium: ivRank !== null && ivRank >= 0.8,
    spread: t.costs >= 0.5 * Math.abs(t.net),
  };
  const tags = LOSS_RULES.map(([key]) => key).filter((key) => fits[key]);
  return { side: t.side, at: t.openAt, outcome: t.outcome, mfeR: t.mfeR, maeR: t.maeR, moveR: Math.round(moveR * 100) / 100, sessions, ivRank: ivRank === null ? null : Math.round(ivRank * 100) / 100, net: t.net, thetaRs, primary: tags[0] ?? "other", tags };
}
