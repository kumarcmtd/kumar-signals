// The tested exits of an Ai Happy paper call (reality audit, 23 Dec 2026, fix 1), replayed on the
// futures' finished 5-minute candles since entry with the backtest's own rules (scripts/audit/sim.ts,
// futures path): the stop; the stop moved to the futures entry price once 1R is reached; the target;
// out 15 minutes before the MCX close. A candle touching the stop and the target counts the stop, and a
// candle that opens through the stop exits there. Stateless: every check replays from the entry, so a
// missed check loses nothing. The live record's exit premium is the first real option price seen after
// the rule fired -- a real fill, not the modelled level.

import type { Bar } from "./series";

export interface FuturesPlan {
  side: "CE" | "PE";
  /** Futures price when the call was made: the stop moves here at 1R. */
  entryU: number;
  stopU: number;
  /** 1R from the signal price. */
  oneRU: number;
  targetU: number;
  openedAt: number;
}

export type FuturesExitKind = "stop" | "breakeven" | "target" | "time";

export interface FuturesState {
  /** The rule that fired (null = still open): its candle's start, or the timed exit. */
  exit: { kind: FuturesExitKind; at: number } | null;
  /** 1R was reached, so the stop now sits at the futures entry price. */
  atCost: boolean;
  /** Furthest the futures went for and against the call so far (points). */
  best: number;
  worst: number;
}

/** The tested day-end exit: this many minutes before the MCX close. */
export const EXIT_BEFORE_CLOSE_MIN = 15;
const FIVE = 5 * 60_000;

export function futuresExit(plan: FuturesPlan, bars5: Bar[], closeAt: number, now: number): FuturesState {
  const dir = plan.side === "CE" ? 1 : -1;
  // The 5-minute candle the call was made in counts as the entry candle (the backtest enters at a candle's open).
  const start = Math.floor(plan.openedAt / FIVE) * FIVE;
  const cut = closeAt - EXIT_BEFORE_CLOSE_MIN * 60_000;
  let atCost = false;
  let best = 0;
  let worst = 0;
  let first = true;
  const done = (kind: FuturesExitKind, at: number): FuturesState => ({ exit: { kind, at }, atCost, best, worst });
  for (const b of bars5) {
    if (b.t < start) continue;
    if (b.t >= cut) return done("time", cut);
    if (b.t + FIVE > now) break;
    const stop = atCost ? plan.entryU : plan.stopU;
    const stopKind: FuturesExitKind = atCost ? "breakeven" : "stop";
    if (!first && dir * (b.o - stop) <= 0) return done(stopKind, b.t);
    first = false;
    const fav = dir > 0 ? b.h : b.l;
    const adv = dir > 0 ? b.l : b.h;
    best = Math.max(best, dir * (fav - plan.entryU));
    worst = Math.max(worst, -dir * (adv - plan.entryU));
    if (dir * (adv - stop) <= 0) return done(stopKind, b.t);
    if (dir * (fav - plan.targetU) >= 0) return done("target", b.t);
    if (!atCost && dir * (fav - plan.oneRU) >= 0) atCost = true;
  }
  return now >= cut ? done("time", cut) : { exit: null, atCost, best, worst };
}
