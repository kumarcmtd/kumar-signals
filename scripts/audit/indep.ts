// An INDEPENDENT re-implementation of the live strategy's backtest, written apart from the harness
// (sim.ts, model.ts, candidates.ts and the app's series/context code), from the documented rules only:
// 4-hour candles from 09:00 IST, EMA 20/50 (SMA seed), Wilder RSI 14 and ATR 14, the daily trend
// (close and EMA20 vs EMA50), the EMA-momentum rule, realized-volatility IV, Black-76 with trading-hours
// decay, the approximate expiry, half-spread both ways and every MCX charge, and the exit rules.
// Shared with the harness on purpose (inputs, not logic): the cleaned 5-minute candles, each day's MCX
// close, and the no-entry windows (EIA reports, incomplete sessions). Audit only -- the app never uses it.

import type { Bar } from "../../frontend/src/utils/strategy/series";

export type Sym = "CRUDEOIL" | "NATURALGAS";
export type Side = "CE" | "PE";
const IST_MS = 5.5 * 3600_000;
const MIN = 60_000;
const DAY = 86_400_000;
export const SPEC: Record<Sym, { lot: number; tick: number; step: number; half: number; ivLo: number; ivHi: number; expDay: number }> = {
  CRUDEOIL: { lot: 100, tick: 0.1, step: 50, half: 0.004, ivLo: 0.22, ivHi: 1.0, expDay: 16 },
  NATURALGAS: { lot: 1250, tick: 0.05, step: 5, half: 0.008, ivLo: 0.4, ivHi: 1.6, expDay: 24 },
};
const dayOf = (ms: number) => Math.floor((ms + IST_MS) / DAY);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** First index with xs[i] >= t (xs sorted). */
export function lowerBound(xs: number[], t: number): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** 4-hour candles anchored at 09:00 IST (09-13, 13-17, 17-21, 21-close). */
export function fourHour(bars: Bar[]): Bar[] {
  const out: Bar[] = [];
  let key = "";
  for (const b of bars) {
    const ist = new Date(b.t + IST_MS);
    const since9 = ist.getUTCHours() * 60 + ist.getUTCMinutes() - 540;
    const k = `${dayOf(b.t)}|${Math.floor(since9 / 240)}`;
    if (k !== key) {
      key = k;
      out.push({ t: b.t - (since9 % 240) * MIN, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
    } else {
      const x = out[out.length - 1];
      x.h = Math.max(x.h, b.h);
      x.l = Math.min(x.l, b.l);
      x.c = b.c;
      x.v += b.v;
    }
  }
  return out;
}

/** One candle per IST day. */
export function daily(bars: Bar[]): Bar[] {
  const out: Bar[] = [];
  let d = NaN;
  for (const b of bars) {
    if (dayOf(b.t) !== d) {
      d = dayOf(b.t);
      out.push({ ...b });
    } else {
      const x = out[out.length - 1];
      x.h = Math.max(x.h, b.h);
      x.l = Math.min(x.l, b.l);
      x.c = b.c;
      x.v += b.v;
    }
  }
  return out;
}

export function ema(v: number[], p: number): number[] {
  const o = new Array<number>(v.length).fill(NaN);
  const k = 2 / (p + 1);
  let e = NaN;
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    if (i < p) {
      s += v[i];
      if (i === p - 1) o[i] = e = s / p;
    } else o[i] = e = v[i] * k + e * (1 - k);
  }
  return o;
}

export function rsi(v: number[], p = 14): number[] {
  const o = new Array<number>(v.length).fill(NaN);
  let up = 0;
  let dn = 0;
  for (let i = 1; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    if (i <= p) {
      up += Math.max(0, d) / p;
      dn += Math.max(0, -d) / p;
    } else {
      up = (up * (p - 1) + Math.max(0, d)) / p;
      dn = (dn * (p - 1) + Math.max(0, -d)) / p;
    }
    if (i >= p) o[i] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
  }
  return o;
}

export function atr(b: Bar[], p = 14): number[] {
  const o = new Array<number>(b.length).fill(NaN);
  let a = NaN;
  let s = 0;
  for (let i = 0; i < b.length; i++) {
    const tr = i === 0 ? b[i].h - b[i].l : Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
    if (i < p) {
      s += tr;
      if (i === p - 1) o[i] = a = s / p;
    } else o[i] = a = (a * (p - 1) + tr) / p;
  }
  return o;
}

export interface OwnSig {
  at: number;
  side: Side;
  ref: number;
  stop: number;
  target: number;
  /** Index of the signal's 4-hour candle. */
  i: number;
}
export interface RuleSeries {
  e20: number[];
  e50: number[];
  rsi: number[];
  atr: number[];
  /** The daily trend known at time t (last IST day that had ended: 1 up, -1 down, 0 flat). */
  htfAt: (t: number) => number;
}

/** EMA momentum on 4-hour candles with the daily trend, as validated.ts and strategies.ts describe it. */
export function emaMomentum(c4: Bar[], days: Bar[], from: number, stopAtr: number, targetR: number): { sigs: OwnSig[]; s: RuleSeries } {
  const c = c4.map((b) => b.c);
  const e20 = ema(c, 20);
  const e50 = ema(c, 50);
  const r = rsi(c);
  const a = atr(c4);
  const dc = days.map((b) => b.c);
  const d20 = ema(dc, 20);
  const d50 = ema(dc, 50);
  const trend = days.map((_, i) => (!Number.isFinite(d50[i]) ? 0 : dc[i] > d50[i] && d20[i] > d50[i] ? 1 : dc[i] < d50[i] && d20[i] < d50[i] ? -1 : 0));
  const ends = days.map((b) => b.t + 1440 * MIN);
  const htfAt = (t: number) => {
    const j = lowerBound(ends, t + 1) - 1;
    return j >= 0 ? trend[j] : 0;
  };
  const sigs: OwnSig[] = [];
  for (let i = 1; i < c4.length; i++) {
    const at = c4[i].t + 240 * MIN;
    if (at < from || ![a[i], e20[i], e50[i], r[i], r[i - 1]].every(Number.isFinite)) continue;
    const h = htfAt(at);
    const dist = stopAtr * a[i];
    if (c[i] > e20[i] && e20[i] > e50[i] && r[i] > 55 && r[i - 1] <= 55 && h >= 0) sigs.push({ at, side: "CE", ref: c[i], stop: r2(c[i] - dist), target: r2(c[i] + targetR * dist), i });
    else if (c[i] < e20[i] && e20[i] < e50[i] && r[i] < 45 && r[i - 1] >= 45 && h <= 0) sigs.push({ at, side: "PE", ref: c[i], stop: r2(c[i] + dist), target: r2(c[i] - targetR * dist), i });
  }
  return { sigs, s: { e20, e50, rsi: r, atr: a, htfAt } };
}

/** Realized volatility of the last 870 five-minute log returns (one move capped at 4%), annualized with the data's own candles a year, x 1.15, floored and capped. Index i uses returns up to candle i. */
export function realizedIv(bars: Bar[], sym: Sym, n = 870): number[] {
  const perYear = (bars.length / new Set(bars.map((b) => dayOf(b.t))).size) * 252;
  const out = new Array<number>(bars.length).fill(NaN);
  const ret = new Array<number>(bars.length).fill(0);
  let s = 0;
  let s2 = 0;
  for (let i = 1; i < bars.length; i++) {
    const r = Math.max(-0.04, Math.min(0.04, Math.log(bars[i].c / bars[i - 1].c)));
    ret[i] = r;
    s += r;
    s2 += r * r;
    if (i > n) {
      s -= ret[i - n];
      s2 -= ret[i - n] ** 2;
    }
    if (i >= n) out[i] = Math.min(SPEC[sym].ivHi, Math.max(SPEC[sym].ivLo, Math.sqrt(Math.max(0, s2 / n - (s / n) ** 2) * perYear) * 1.15));
  }
  return out;
}

/** Standard normal CDF via erfc (Numerical Recipes' erfcc, fractional error under 1.2e-7) -- a different formula from the harness's. */
function ncdf(x: number): number {
  const z = Math.abs(x) / Math.SQRT2;
  const t = 1 / (1 + 0.5 * z);
  const erfc = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? 1 - erfc / 2 : erfc / 2;
}

/** Black-76 (rate 6.5%), T in trading years. */
export function b76(F: number, K: number, T: number, sigma: number, call: boolean): number {
  const df = Math.exp(-0.065 * Math.max(0, T));
  if (T <= 1e-6 || sigma <= 0) return df * Math.max(0, call ? F - K : K - F);
  const sd = sigma * Math.sqrt(T);
  const d1 = Math.log(F / K) / sd + sd / 2;
  const d2 = d1 - sd;
  return call ? df * (F * ncdf(d1) - K * ncdf(d2)) : df * (K * ncdf(-d2) - F * ncdf(-d1));
}

/** Trading years to expiry: the rest of today's session (as a share of it) plus each weekday after today up to and including the expiry day, over 252. */
export function sessionsClock(closeToday: number, expiry: number): (ms: number) => number {
  const today = dayOf(closeToday);
  const len = closeToday - (today * DAY - IST_MS + 9 * 3600_000);
  let full = 0;
  for (let d = today + 1; d <= dayOf(expiry); d++) {
    const wd = new Date(d * DAY).getUTCDay();
    if (wd !== 0 && wd !== 6) full++;
  }
  return (ms) => (full + Math.max(0, closeToday - ms) / len) / 252;
}

/** Approximate monthly option expiry, 23:30 IST: crude the 16th, gas the 24th, moved back off a weekend; optionally shifted (sensitivity). */
export function expiryOf(ms: number, sym: Sym, shiftDays = 0): number {
  const ist = new Date(ms + IST_MS);
  for (let k = 0; k < 3; k++) {
    let d = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + k, SPEC[sym].expDay);
    while ([0, 6].includes(new Date(d).getUTCDay())) d -= DAY;
    const at = d + 23.5 * 3600_000 - IST_MS + shiftDays * DAY;
    if (at > ms) return at;
  }
  return ms + 30 * DAY;
}

/** Every MCX charge for one lot, in rupees. */
export function chargesOf(buy: number, sell: number, sym: Sym): number {
  const lot = SPEC[sym].lot;
  const turnover = (buy + sell) * lot;
  const fees = 40 + 0.0005 * turnover + turnover / 1e6;
  return fees + 0.0005 * sell * lot + 0.00003 * buy * lot + 0.18 * fees;
}

export interface Calendar {
  ts: number[];
  closeAt: number[];
  day: number[];
  eventBlock: Uint8Array;
}
export type Outcome = "stop" | "breakeven" | "target" | "eod";
export interface Own {
  side: Side;
  at: number;
  openAt: number;
  closeAt: number;
  e: number;
  j: number;
  /** The candle where the exit rule fired (j, unless the fill moved to the next candle's open). */
  jRule: number;
  F0: number;
  K: number;
  P0: number;
  exit: number;
  sigma: number;
  exp: number;
  gross: number;
  costs: number;
  net: number;
  outcome: Outcome;
  R: number;
  mfeR: number;
  maeR: number;
  exitF: number;
  sig: OwnSig;
}
export interface ReplayOpt {
  /** Replace the approximate expiry with another rule (scripts/audit/expiry.ts). */
  expiryFn?: (ms: number) => number;
  expShift?: number;
  ivMult?: number;
  ivFlat?: number;
  spreadMult?: number;
  slip?: number;
  entryDelay?: number;
  exitAtBell?: boolean;
  /** Stress: price the exit at this multiple of the entry volatility (IV falling or rising during the trade). */
  exitIvMult?: number;
  /** Live-like fills: a stop, break-even or target exit fills at the NEXT candle's open (the live tracker acts on finished candles). */
  exitNextOpen?: boolean;
}

/**
 * The trade replay: entry at the open of the first 5-minute candle after the signal (same session, within
 * 15 min), never in the last hour, an EIA window or on expiry day; exits on the futures: stop, target, stop to
 * the entry price once 1R is reached, out 15 min before the close (or at the bell, as the live tracker).
 * A candle touching stop and target counts the stop; one opening through the stop fills at that open.
 */
export function replay(bars: Bar[], cal: Calendar, iv: number[], sym: Sym, list: OwnSig[], o: ReplayOpt = {}): Own[] {
  const { lot, tick, step, half } = SPEC[sym];
  const spread = (p: number) => Math.max(tick, half * (o.spreadMult ?? 1) * p);
  const slip = (o.slip ?? 0) * tick;
  const out: Own[] = [];
  let free = -Infinity;
  for (const s of [...list].sort((a, b) => a.at - b.at)) {
    if (s.at < free) continue;
    const e0 = lowerBound(cal.ts, s.at);
    if (e0 <= 0 || e0 >= bars.length || cal.day[e0] !== cal.day[e0 - 1] || bars[e0].t - s.at > 15 * MIN) continue;
    const e = e0 + (o.entryDelay ?? 0);
    if (e >= bars.length || cal.day[e] !== cal.day[e0] || bars[e].t > cal.closeAt[e] - 60 * MIN || cal.eventBlock[e]) continue;
    const exp = o.expiryFn ? o.expiryFn(bars[e].t) : expiryOf(bars[e].t, sym, o.expShift ?? 0);
    if (exp - bars[e].t < DAY) continue;
    const sigma = (o.ivFlat ?? iv[e - 1]) * (o.ivMult ?? 1);
    if (!Number.isFinite(sigma)) continue;
    const call = s.side === "CE";
    const dir = call ? 1 : -1;
    const F0 = bars[e].o;
    const K = Math.round(F0 / step) * step;
    const clock = sessionsClock(cal.closeAt[e], exp);
    const px = (F: number, at: number) => b76(F, K, clock(at), sigma, call);
    const pxOut = (F: number, at: number) => b76(F, K, clock(at), sigma * (o.exitIvMult ?? 1), call);
    const P0 = px(F0, bars[e].t);
    if (P0 < 10 * tick || dir * (F0 - s.stop) <= 0 || dir * (F0 - s.target) >= 0) continue;
    const R = Math.abs(s.ref - s.stop);
    let be = false;
    let mfe = 0;
    let mae = 0;
    let exit = NaN;
    let outcome: Outcome = "eod";
    let dayEnd = e;
    while (dayEnd + 1 < bars.length && cal.day[dayEnd + 1] === cal.day[e]) dayEnd++;
    let j = e;
    for (; j <= dayEnd; j++) {
      const b = bars[j];
      if (!o.exitAtBell && b.t >= cal.closeAt[j] - 15 * MIN) {
        exit = pxOut(b.o, b.t);
        break;
      }
      const stopNow = be ? F0 : s.stop;
      if (j > e && dir * (b.o - stopNow) <= 0) {
        exit = pxOut(b.o, b.t);
        outcome = be ? "breakeven" : "stop";
        break;
      }
      const worst = call ? b.l : b.h;
      const best = call ? b.h : b.l;
      mfe = Math.max(mfe, dir * (best - F0));
      mae = Math.max(mae, -dir * (worst - F0));
      if (dir * (worst - stopNow) <= 0) {
        exit = pxOut(stopNow, b.t);
        outcome = be ? "breakeven" : "stop";
        break;
      }
      if (dir * (best - s.target) >= 0) {
        exit = pxOut(s.target, b.t);
        outcome = "target";
        break;
      }
      if (!be && dir * (best - (s.ref + dir * R)) >= 0) be = true;
    }
    if (j > dayEnd) {
      // The day's data ran out before the exit time (or the bell): out at the last candle's close.
      j = dayEnd;
      exit = pxOut(bars[j].c, o.exitAtBell ? bars[j].t + 5 * MIN : bars[j].t);
    }
    const jRule = j;
    if (o.exitNextOpen && outcome !== "eod" && j < dayEnd) {
      // The rule fired inside candle j; a tracker that reads finished candles fills at the next candle's open.
      j++;
      exit = pxOut(bars[j].o, bars[j].t);
    }
    const buy = P0 + spread(P0) + slip;
    const sell = Math.max(tick, exit - spread(exit) - slip);
    const gross = (exit - P0) * lot;
    const net = (sell - buy) * lot - chargesOf(buy, sell, sym);
    out.push({ side: s.side, at: s.at, openAt: bars[e].t, closeAt: bars[j].t + 5 * MIN, e, j, jRule, F0, K, P0, exit, sigma, exp, gross: Math.round(gross), costs: Math.round(gross - net), net: Math.round(net), outcome, R, mfeR: R > 0 ? r2(mfe / R) : 0, maeR: R > 0 ? r2(mae / R) : 0, exitF: bars[j].c, sig: s });
    free = bars[j].t + 5 * MIN;
  }
  return out;
}
