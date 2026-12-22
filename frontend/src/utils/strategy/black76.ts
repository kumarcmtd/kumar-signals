// Black-76 (options on futures) for Ai Happy's own option numbers, worked out
// from the LIVE underlying price. The shared option-chain API prices its IV and
// Greeks -- and picks its "at-the-money" strike -- from the previous session's
// close (a known limitation of that API, left as it is so no other page is
// disturbed), so they drift as the day moves. Same formulae as the backtest
// (scripts/audit/model.ts): rate 6.5%, time counted in MCX sessions (252 a
// year), so time decay runs during the session only.

import type { OptionRowAnalytics } from "../../types";
import { mcxCloseInstant, mcxOpenInstant } from "../mcxSession";

export const RATE = 0.065;
const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 3600_000;

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, error < 1.5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + (0.3275911 * Math.abs(x)) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

const normPdf = (x: number) => Math.exp(-(x * x) / 2) / Math.sqrt(2 * Math.PI);

/** Price of a call / put on a future. T in (trading) years, sigma a fraction. */
export function b76(F: number, K: number, T: number, sigma: number, call: boolean): number {
  const df = Math.exp(-RATE * Math.max(T, 0));
  if (T <= 1e-6 || sigma <= 0) return df * Math.max(0, call ? F - K : K - F);
  const v = sigma * Math.sqrt(T);
  const d1 = (Math.log(F / K) + (v * v) / 2) / v;
  const d2 = d1 - v;
  return call ? df * (F * normCdf(d1) - K * normCdf(d2)) : df * (K * normCdf(-d2) - F * normCdf(-d1));
}

/** The volatility (a fraction) that prices the option at `price`; null when no volatility can (below intrinsic, no time). */
export function impliedVol(price: number, F: number, K: number, T: number, call: boolean): number | null {
  if (!(price > 0) || !(T > 0) || !(F > 0) || !(K > 0)) return null;
  if (price < b76(F, K, T, 0, call) - 1e-9) return null;
  let lo = 0.005;
  let hi = 5;
  if (b76(F, K, T, hi, call) < price) return null;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (b76(F, K, T, mid, call) > price) hi = mid;
    else lo = mid;
    if (hi - lo < 1e-6) break;
  }
  return (lo + hi) / 2;
}

export interface Greeks76 {
  delta: number;
  gamma: number;
  /** Premium points lost in one MCX session with nothing else changing (negative). */
  thetaSession: number;
  /** Premium points for one volatility point (1%). */
  vega: number;
}

export function greeks76(F: number, K: number, T: number, sigma: number, call: boolean): Greeks76 | null {
  if (!(T > 1e-6) || !(sigma > 0) || !(F > 0) || !(K > 0)) return null;
  const df = Math.exp(-RATE * T);
  const sq = Math.sqrt(T);
  const d1 = (Math.log(F / K) + (sigma * sigma * T) / 2) / (sigma * sq);
  const delta = call ? df * normCdf(d1) : -df * normCdf(-d1);
  const gamma = (df * normPdf(d1)) / (F * sigma * sq);
  const vega = (F * df * normPdf(d1) * sq) / 100;
  const price = b76(F, K, T, sigma, call);
  // dPrice/dT (per trading year), turned into one session's decay.
  const dPdT = (F * df * normPdf(d1) * sigma) / (2 * sq) - RATE * price;
  return { delta, gamma, thetaSession: -dPdT / 252, vega };
}

const istDay = (ms: number) => Math.floor((ms + IST_MS) / DAY_MS);
const weekday = (day: number) => {
  const wd = new Date(day * DAY_MS).getUTCDay();
  return wd !== 0 && wd !== 6;
};

/**
 * Trading years from `now` to the MCX close on the expiry date ("YYYY-MM-DD"):
 * whole weekday sessions after today up to and including expiry day, plus what
 * is left of today's session -- as the backtest's tradingClock counts it.
 * Exchange holidays are not modelled (nor are they there). null = unknown expiry.
 */
export function tradingYears(now: number, expiry: string | undefined | null): number | null {
  const m = expiry ? /^(\d{4})-(\d{2})-(\d{2})/.exec(expiry) : null;
  if (!m) return null;
  const end = mcxCloseInstant(Number(m[1]), Number(m[2]), Number(m[3]));
  if (!Number.isFinite(end)) return null;
  if (now >= end) return 0;
  const today = istDay(now);
  let full = 0;
  for (let d = today + 1; d <= istDay(end); d++) if (weekday(d)) full++;
  let part = 0;
  if (weekday(today)) {
    const p = new Date(now + IST_MS);
    const close = mcxCloseInstant(p.getUTCFullYear(), p.getUTCMonth() + 1, p.getUTCDate());
    const open = mcxOpenInstant(p.getUTCFullYear(), p.getUTCMonth() + 1, p.getUTCDate());
    part = Math.min(1, Math.max(0, (close - Math.max(now, open)) / (close - open)));
  }
  return (full + part) / 252;
}

/**
 * The underlying price the options themselves imply (put-call parity:
 * C - P = df x (F - K)), from the strikes nearest the money where both sides
 * traded today. It is the option's OWN underlying contract (which near expiry
 * can be the next month's future), as fresh as the option prices. null when
 * fewer than two strikes qualify.
 */
export function parityForward(rows: OptionRowAnalytics[], T: number): number | null {
  if (!(T > 0)) return null;
  const grow = Math.exp(RATE * T);
  const ok = rows.filter((r) => (r.call.ltp ?? 0) > 0 && (r.put.ltp ?? 0) > 0 && (r.call.volume ?? 0) > 0 && (r.put.volume ?? 0) > 0);
  const near = ok.sort((a, b) => Math.abs(a.call.ltp! - a.put.ltp!) - Math.abs(b.call.ltp! - b.put.ltp!)).slice(0, 3);
  if (near.length < 2) return null;
  const fs = near.map((r) => r.strike + (r.call.ltp! - r.put.ltp!) * grow).sort((a, b) => a - b);
  return fs.length % 2 ? fs[(fs.length - 1) / 2] : (fs[fs.length / 2 - 1] + fs[fs.length / 2]) / 2;
}
