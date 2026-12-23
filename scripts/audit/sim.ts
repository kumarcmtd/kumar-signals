// Trade replay for the strategy audit. A signal is known when its candle has
// CLOSED; the trade is entered at the open of the next 5-minute candle, at the
// modelled option premium plus half the spread. One trade at a time per
// strategy run. Exits:
//   * on the futures price (new strategies): stop, target, stop to entry once
//     1R is reached, optional time stop;
//   * or on the option premium (the old pages' ladder): T1 moves the stop to
//     entry, T2 moves it to T1, T3 closes;
//   * always: closed 15 minutes before the MCX close. No overnight holds.
// Conservative fills: when a candle touches the stop AND a target, the stop
// counts; a candle that OPENS through the stop fills at that open.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { atmStrike, black76, chargesRs, expiryAfter, halfSpread, LOT, TICK, tradingClock, yearsTo, type Sym } from "./model";

export interface Market {
  sym: Sym;
  /** 5-minute candles in MCX hours, rupees. */
  base: Bar[];
  /** Option volatility to use for each candle (known before it opens). */
  iv: number[];
  /** Session close (ms) of each candle's day, and the IST day number. */
  closeAt: number[];
  day: number[];
  /** 1 = inside an EIA report's no-entry window. */
  eventBlock: Uint8Array;
}

export interface LabSignal {
  /** When the signal was known: its candle's close (ms). */
  at: number;
  side: "CE" | "PE";
  tag: string;
  tf: number;
  /** Exits on the futures price. */
  ref?: number;
  stop?: number;
  target?: number;
  /** Move the stop to entry once price has gone this many R in favour (default 1). */
  breakevenR?: number;
  /** Optional: once price has gone this many R in favour, move the stop up to +1R (the app's T2 -> stop to T1). */
  lockR?: number;
  /** Close after this many minutes. */
  maxHoldMin?: number;
  /** Or exits on the option premium (the old pages' ladder), from the entry premium. */
  prem?: (entry: number) => { stop: number; targets: [number, number, number] };
  /** Market state at the signal (for grouping): 0..1 volatility rank, trend strength. */
  volRank?: number;
}

export type Outcome = "target" | "stop" | "breakeven" | "time" | "eod" | "t3" | "after_t1";

export interface LabTrade {
  tag: string;
  tf: number;
  side: "CE" | "PE";
  sym: Sym;
  openAt: number;
  closeAt: number;
  F0: number;
  K: number;
  daysToExpiry: number;
  iv: number;
  /** Mid premiums at entry and exit. */
  entry: number;
  exit: number;
  /** Rupees per lot: mid to mid (no costs), the costs (spread both ways + charges), and net. */
  gross: number;
  costs: number;
  net: number;
  outcome: Outcome;
  volRank: number | null;
  /** For the autopsy: futures at the exit candle's close, at the day's last candle, the best move in the trade's favour (points) while open, and candles held. */
  exitF: number;
  dayF: number;
  bestF: number;
  bars: number;
  /** The signal behind the trade: when it was known, and its risk R on the futures (0 for premium-ladder calls). */
  sigAt?: number;
  R?: number;
}

export interface SimOpts {
  /** Multiply the bid-ask spread (2 = stress test). */
  spreadMult?: number;
  /** No entry in the last N minutes of the session (default 60). */
  lastEntryMin?: number;
  /** Exit N minutes before the close (default 15). */
  eodExitMin?: number;
  /** Let time value decay over calendar time instead of trading time (kinder to buyers; a sensitivity check). */
  calendarTime?: boolean;
  /** Execution stress: enter this many 5-minute candles late (same session only). */
  entryDelayBars?: number;
  /** Execution stress: leave this many 5-minute candles after the exit rule fires (never past the session). */
  exitDelayBars?: number;
  /** Execution stress: pay this many ticks of slippage on the buy AND on the sell. */
  slipTicks?: number;
  /** Robustness: another option-expiry rule (scripts/audit/expiry.ts). Default: the documented approximation. */
  expiryFn?: (ms: number) => number;
  /** Stress: option volatility at the EXIT times this (0.9 = IV 10% lower when selling). Default 1 (unchanged). */
  exitIvMult?: number;
}

function firstAtOrAfter(base: Bar[], t: number): number {
  let lo = 0;
  let hi = base.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (base[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function simulate(m: Market, signals: LabSignal[], opts: SimOpts = {}): LabTrade[] {
  const { base, sym } = m;
  const lot = LOT[sym];
  const mult = opts.spreadMult ?? 1;
  const lastEntry = (opts.lastEntryMin ?? 60) * 60_000;
  const eodExit = (opts.eodExitMin ?? 15) * 60_000;
  const out: LabTrade[] = [];
  let busyUntil = -Infinity;
  const sorted = [...signals].sort((a, b) => a.at - b.at);

  for (const s of sorted) {
    if (s.at < busyUntil) continue;
    const e0 = firstAtOrAfter(base, s.at);
    if (e0 <= 0 || e0 >= base.length) continue;
    // The very next candle of the SAME session, not tomorrow's open.
    if (m.day[e0] !== m.day[e0 - 1] || base[e0].t - s.at > 15 * 60_000) continue;
    // A late entry (stress test) still has to be in the same session.
    const e = e0 + (opts.entryDelayBars ?? 0);
    if (e >= base.length || m.day[e] !== m.day[e0]) continue;
    if (base[e].t > m.closeAt[e] - lastEntry) continue;
    if (m.eventBlock[e]) continue;
    const exp = opts.expiryFn ? opts.expiryFn(base[e].t) : expiryAfter(base[e].t, sym);
    if (exp - base[e].t < 86_400_000) continue; // expiry day: no new trade
    const sigma = m.iv[e - 1];
    if (!Number.isFinite(sigma)) continue;
    const call = s.side === "CE";
    const F0 = base[e].o;
    const K = atmStrike(F0, sym);
    const clock = opts.calendarTime ? (t: number) => yearsTo(t, exp) : tradingClock(m.closeAt[e], exp);
    const P = (F: number, j: number) => black76(F, K, clock(base[j].t), sigma, call);
    // Exit prices (futures-level exits): the same model, with the exit-volatility stress when asked.
    const sx = sigma * (opts.exitIvMult ?? 1);
    const Px = (F: number, j: number) => black76(F, K, clock(base[j].t), sx, call);
    const P0 = P(F0, e);
    if (P0 < 10 * TICK[sym]) continue;
    const slip = (opts.slipTicks ?? 0) * TICK[sym];
    const buy = P0 + halfSpread(P0, sym, mult) + slip;
    const dir = call ? 1 : -1;
    const fav = (F: number, lvl: number) => dir * (F - lvl) >= 0; // F at or beyond lvl in the trade's favour
    const adv = (F: number, lvl: number) => dir * (F - lvl) <= 0; // F at or beyond lvl against the trade

    // Underlying levels must still make sense at the entry price.
    if (s.prem === undefined) {
      if (s.stop === undefined || s.target === undefined || s.ref === undefined) continue;
      if (adv(F0, s.stop) || fav(F0, s.target)) continue;
    }
    const lv = s.prem ? s.prem(P0) : null;
    const R = s.ref !== undefined && s.stop !== undefined ? Math.abs(s.ref - s.stop) : 0;
    let stopU = s.stop ?? 0;
    let movedToEntry = false;
    let locked = false;
    let bestPts = 0;
    let hit1 = false;
    let hit2 = false;
    let exitMid = NaN;
    let outcome: Outcome = "eod";
    let j = e;
    for (; j < base.length; j++) {
      const b = base[j];
      const sameDay = m.day[j] === m.day[e];
      if (!sameDay || b.t >= m.closeAt[j] - eodExit) {
        const k = sameDay ? j : j - 1;
        exitMid = Px(sameDay ? b.o : base[k].c, k);
        outcome = "eod";
        if (!sameDay) j = k;
        break;
      }
      if (s.maxHoldMin && b.t - base[e].t >= s.maxHoldMin * 60_000) {
        exitMid = Px(b.o, j);
        outcome = "time";
        break;
      }
      const worst = call ? b.l : b.h;
      const best = call ? b.h : b.l;
      bestPts = Math.max(bestPts, dir * (best - F0));
      if (lv) {
        const stopP = hit2 ? lv.targets[0] : hit1 ? P0 : lv.stop;
        const how: Outcome = hit2 ? "after_t1" : hit1 ? "breakeven" : "stop";
        const pOpen = P(b.o, j);
        if (j > e && pOpen <= stopP) {
          exitMid = pOpen;
          outcome = how;
          break;
        }
        if (P(worst, j) <= stopP) {
          exitMid = stopP;
          outcome = how;
          break;
        }
        const pBest = P(best, j);
        if (pBest >= lv.targets[2]) {
          exitMid = lv.targets[2];
          outcome = "t3";
          break;
        }
        if (pBest >= lv.targets[0]) hit1 = true;
        if (pBest >= lv.targets[1]) hit2 = true;
      } else {
        const stopNow = locked ? F0 + dir * R : movedToEntry ? F0 : stopU;
        if (j > e && adv(b.o, stopNow)) {
          exitMid = Px(b.o, j);
          outcome = locked ? "after_t1" : movedToEntry ? "breakeven" : "stop";
          break;
        }
        if (adv(worst, stopNow)) {
          exitMid = Px(stopNow, j);
          outcome = locked ? "after_t1" : movedToEntry ? "breakeven" : "stop";
          break;
        }
        if (fav(best, s.target!)) {
          exitMid = Px(s.target!, j);
          outcome = "target";
          break;
        }
        if (!movedToEntry && R > 0 && fav(best, s.ref! + dir * R * (s.breakevenR ?? 1))) movedToEntry = true;
        if (s.lockR && !locked && R > 0 && fav(best, s.ref! + dir * R * s.lockR)) locked = true;
      }
    }
    if (j >= base.length) {
      j = base.length - 1;
      exitMid = Px(base[j].c, j);
    }
    let dayEnd = e;
    while (dayEnd + 1 < base.length && m.day[dayEnd + 1] === m.day[e]) dayEnd++;
    // A late exit (stress test): the rule fired at candle j, the order fills at the close of j + n (same session).
    const late = opts.exitDelayBars ?? 0;
    if (late > 0 && j < dayEnd) {
      const jj = Math.min(j + late, dayEnd);
      exitMid = Px(base[jj].c, jj);
      j = jj;
    }
    const sell = Math.max(TICK[sym], exitMid - halfSpread(exitMid, sym, mult) - slip);
    const charges = chargesRs(buy, sell, sym);
    const gross = (exitMid - P0) * lot;
    const net = (sell - buy) * lot - charges;
    out.push({
      tag: s.tag,
      tf: s.tf,
      side: s.side,
      sym,
      openAt: base[e].t,
      closeAt: base[j].t + 5 * 60_000,
      F0,
      K,
      daysToExpiry: Math.round(((exp - base[e].t) / 86_400_000) * 10) / 10,
      iv: Math.round(sigma * 1000) / 1000,
      entry: Math.round(P0 * 100) / 100,
      exit: Math.round(exitMid * 100) / 100,
      gross: Math.round(gross),
      costs: Math.round(gross - net),
      net: Math.round(net),
      outcome,
      volRank: s.volRank ?? null,
      exitF: base[j].c,
      dayF: base[dayEnd].c,
      bestF: Math.round(bestPts * 100) / 100,
      bars: j - e + 1,
      sigAt: s.at,
      R,
    });
    busyUntil = base[j].t + 5 * 60_000;
  }
  return out;
}
