// Safety checks on Ai Happy's inputs, the same on the server (src/happyCron.ts)
// and in the app, through live.ts:
//  * candleHealth -- missing values, impossible prices, duplicate or missing
//    candles and a stale feed; a critical problem disables the signal, with
//    the reason, instead of quietly trading on bad numbers;
//  * premiumVsTested -- what the option costs now against the volatility the
//    backtest priced it at (realized x 1.15, scripts/audit/model.ts);
//  * volatilityShock -- a 5-minute candle wider than 4 ATR just before the
//    signal (the backtest's "volatility shock", scripts/audit/pro.ts).

import type { Candle } from "../../types";
import { atrSeries, type Bar } from "./series";

export type Sym = "CRUDEOIL" | "NATURALGAS";
const FIVE = 5 * 60_000;
const IST_MS = 5.5 * 3600_000;
const istDay = (ms: number) => Math.floor((ms + IST_MS) / 86_400_000);

/** Two hours of 5-minute candles: a problem in here disables signals. */
const RECENT = 24;
const WINDOW = 120;
/** A 5-minute close-to-close move bigger than this is flagged (news can do it -- a warning, not a block). */
const JUMP: Record<Sym, number> = { CRUDEOIL: 0.05, NATURALGAS: 0.08 };
export const MAX_CANDLE_AGE_MIN = 12;
const MAX_RECENT_GAPS = 3;

export interface HealthIssue {
  level: "critical" | "warning";
  text: string;
}

export interface CandleHealth {
  /** No critical integrity problem in the last two hours (freshness is `fresh`). */
  intact: boolean;
  /** The critical integrity problems, worst first. */
  integrity: string[];
  fresh: boolean;
  /** Minutes since the last finished candle closed. */
  ageMin: number | null;
  lastAt: number | null;
  checked: number;
  missing: number;
  invalid: number;
  duplicates: number;
  /** Candles missing inside a session. */
  gaps: number;
  jumps: number;
  issues: HealthIssue[];
}

export function candleHealth(sym: Sym, c5: Candle[], now: number, marketOpen: boolean): CandleHealth {
  const done = c5.filter((c) => Date.parse(c.date) + FIVE <= now);
  const win = done.slice(-WINDOW);
  const n = win.length;
  const all = { missing: 0, invalid: 0, duplicates: 0, gaps: 0 };
  const recent = { missing: 0, invalid: 0, duplicates: 0, gaps: 0 };
  let jumps = 0;
  const seen = new Set<number>();
  let prev: { t: number; close: number } | null = null;
  for (let k = 0; k < n; k++) {
    const c = win[k];
    const isRecent = k >= n - RECENT;
    const bump = (what: keyof typeof all, by = 1) => {
      all[what] += by;
      if (isRecent) recent[what] += by;
    };
    const t = Date.parse(c.date);
    const vals = [c.open, c.high, c.low, c.close];
    if (!Number.isFinite(t) || vals.some((v) => typeof v !== "number" || !Number.isFinite(v) || v <= 0)) {
      bump("missing");
      continue;
    }
    const tol = c.close * 1e-4;
    if (c.high < c.low - tol || Math.max(c.open, c.close) > c.high + tol || Math.min(c.open, c.close) < c.low - tol) bump("invalid");
    if (seen.has(t)) {
      bump("duplicates");
      continue;
    }
    seen.add(t);
    if (prev && istDay(prev.t) === istDay(t)) {
      if (t - prev.t > FIVE) bump("gaps", Math.round((t - prev.t) / FIVE) - 1);
      if (Math.abs(c.close / prev.close - 1) > JUMP[sym]) jumps++;
    }
    prev = { t, close: c.close };
  }
  const last = done[done.length - 1];
  const lastAt = last ? Date.parse(last.date) + FIVE : null;
  const ageMin = lastAt !== null && Number.isFinite(lastAt) ? Math.max(0, Math.round((now - lastAt) / 60_000)) : null;
  const fresh = ageMin !== null && (!marketOpen || ageMin <= MAX_CANDLE_AGE_MIN);

  const issues: HealthIssue[] = [];
  const integrity: string[] = [];
  const crit = (text: string) => issues.push({ level: "critical", text });
  const bad = (text: string) => {
    integrity.push(text);
    crit(text);
  };
  const warn = (text: string) => issues.push({ level: "warning", text });
  if (!last) crit("No finished candles");
  else if (!fresh) crit(`Last candle closed ${ageMin} min ago — the feed looks stale`);
  if (recent.missing) bad(`${recent.missing} candle${recent.missing > 1 ? "s" : ""} with missing prices in the last 2 hours`);
  if (recent.invalid) bad(`${recent.invalid} impossible candle${recent.invalid > 1 ? "s" : ""} (high/low/close don't fit) in the last 2 hours`);
  if (recent.duplicates) bad(`${recent.duplicates} duplicate candle${recent.duplicates > 1 ? "s" : ""} in the last 2 hours`);
  if (recent.gaps > MAX_RECENT_GAPS) bad(`${recent.gaps} candles missing in the last 2 hours`);
  const older = (what: keyof typeof all) => all[what] - recent[what];
  if (older("missing") + older("invalid") + older("duplicates") > 0) warn(`Earlier today/yesterday: ${older("missing")} missing, ${older("invalid")} impossible, ${older("duplicates")} duplicate candles`);
  if (all.gaps > 0 && recent.gaps <= MAX_RECENT_GAPS) warn(`${all.gaps} candle${all.gaps > 1 ? "s" : ""} missing in the last ${Math.round(WINDOW / 12)} hours of trading`);
  if (jumps) warn(`${jumps} unusually big 5-minute jump${jumps > 1 ? "s" : ""} — check the news`);
  return { intact: integrity.length === 0, integrity, fresh, ageMin, lastAt, checked: n, ...all, jumps, issues };
}

// ---- What the option costs against what the backtest assumed ----

/** MCX sessions are 9:00-23:30 (174 five-minute candles); 252 sessions a year. */
const BARS_PER_YEAR = 252 * 174;
const IV_FLOOR: Record<Sym, number> = { CRUDEOIL: 0.22, NATURALGAS: 0.4 };
const IV_CAP: Record<Sym, number> = { CRUDEOIL: 1.0, NATURALGAS: 1.6 };
export const IV_OVER_RV = 1.15;
/** Option volatility this many times the tested level = NO TRADE (the tested edge did not pay that much). */
export const PREMIUM_MAX_RATIO = 1.6;
export const PREMIUM_WARN_RATIO = 1.25;
const RV_CANDLES = 870;
const RV_MIN_CANDLES = 300;

/** Realized volatility (annualized) of the last ~870 finished 5-minute candles (about five sessions) -- the backtest's own measure. */
export function realizedVol(c5: Candle[], now: number): { rv: number; candles: number } | null {
  const done = c5.filter((c) => Date.parse(c.date) + FIVE <= now && c.close > 0).slice(-(RV_CANDLES + 1));
  if (done.length < RV_MIN_CANDLES + 1) return null;
  let s = 0;
  let s2 = 0;
  for (let i = 1; i < done.length; i++) {
    let r = Math.log(done[i].close / done[i - 1].close);
    // Session gaps and roll-overs make the odd huge jump; cap one candle's move at 4% (as tested).
    if (Math.abs(r) > 0.04) r = Math.sign(r) * 0.04;
    s += r;
    s2 += r * r;
  }
  const m = done.length - 1;
  const mean = s / m;
  return { rv: Math.sqrt(Math.max(0, s2 / m - mean * mean) * BARS_PER_YEAR), candles: m };
}

export interface PremiumCheck {
  /** The option's own volatility now (a fraction). */
  iv: number;
  /** The volatility the backtest would have priced it at now. */
  tested: number;
  ratio: number;
  verdict: "cheaper than tested" | "as tested" | "dearer than tested" | "far dearer than tested";
}

export function premiumVsTested(sym: Sym, iv: number | null, c5: Candle[], now: number): PremiumCheck | null {
  const r = realizedVol(c5, now);
  if (iv === null || !(iv > 0) || !r) return null;
  const tested = Math.min(IV_CAP[sym], Math.max(IV_FLOOR[sym], r.rv * IV_OVER_RV));
  const ratio = Math.round((iv / tested) * 100) / 100;
  const verdict = ratio > PREMIUM_MAX_RATIO ? "far dearer than tested" : ratio > PREMIUM_WARN_RATIO ? "dearer than tested" : ratio < 0.85 ? "cheaper than tested" : "as tested";
  return { iv, tested, ratio, verdict };
}

// ---- A volatility shock just before the signal ----

const toBar = (c: Candle): Bar => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 });

/** The widest of the last 3 finished 5-minute candles up to `until`, in 5-minute ATRs (14); a shock above 4. */
export function volatilityShock(c5: Candle[], until: number): { shock: boolean; ratio: number | null } {
  const bars = c5.filter((c) => Date.parse(c.date) + FIVE <= until).slice(-200).map(toBar);
  if (bars.length < 20) return { shock: false, ratio: null };
  const atr = atrSeries(bars, 14);
  let worst = 0;
  for (let k = bars.length - 3; k < bars.length; k++) if (atr[k] > 0) worst = Math.max(worst, (bars[k].h - bars[k].l) / atr[k]);
  return { shock: worst > 4, ratio: Math.round(worst * 10) / 10 };
}
