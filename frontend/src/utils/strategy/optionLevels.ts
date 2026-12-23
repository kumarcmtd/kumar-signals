// The option premium at a call's futures levels (stop, T1, T2, T3) by
// Black-76 -- not "premium + delta x move", which ignores gamma, time decay
// and volatility. Inputs: the option's own strike, its live IV (worked out at
// the live underlying, liveChain.ts), the time left in MCX sessions, and the
// basis between the option's underlying and the futures the signal reads.
// Base case: IV unchanged, the level reached halfway to the tested exit (15
// min before the close). Range: IV 15% lower to 15% higher, reached now to
// reached at the exit time. Every number is an estimate; the entry premium is
// the real live traded price.

import { b76 } from "./black76";

export const IV_DOWN = 0.85;
export const IV_UP = 1.15;
const SESSION_MIN = 870;

export interface LevelPrice {
  base: number;
  low: number;
  high: number;
}

export interface OptionLevels {
  method: "black76";
  /** Live IV used, %. */
  iv: number;
  sessionsLeft: number;
  /** Option underlying minus the futures price the signal reads. */
  basis: number;
  stop: LevelPrice;
  t1: LevelPrice;
  t2: LevelPrice;
  t3: LevelPrice;
}

export interface LevelInput {
  side: "CE" | "PE";
  strike: number;
  /** IV in percent. */
  ivPct: number;
  /** Trading years to expiry, now. */
  T: number;
  /** The option's underlying now, and the futures price the levels are on. */
  Fopt: number;
  Ffut: number;
  /** Minutes until the tested exit (15 min before the close). */
  minutesToExit: number;
  levels: { stop: number; t1: number; t2: number; t3: number };
  tick: number;
}

export function optionLevels(x: LevelInput): OptionLevels | null {
  if (!(x.ivPct > 0) || !(x.T > 0) || !(x.Fopt > 0) || !(x.Ffut > 0) || !(x.strike > 0)) return null;
  const call = x.side === "CE";
  const sigma = x.ivPct / 100;
  const toExit = Math.max(0, x.minutesToExit) / SESSION_MIN / 252;
  const tNow = x.T;
  const tExit = Math.max(1e-6, x.T - toExit);
  const tMid = Math.max(1e-6, x.T - toExit / 2);
  const basis = x.Fopt - x.Ffut;
  const r = (n: number) => Math.max(x.tick, Math.round(n * 100) / 100);
  const at = (level: number): LevelPrice => {
    const F = level + basis;
    const v = [b76(F, x.strike, tNow, sigma * IV_DOWN, call), b76(F, x.strike, tNow, sigma * IV_UP, call), b76(F, x.strike, tExit, sigma * IV_DOWN, call), b76(F, x.strike, tExit, sigma * IV_UP, call)];
    return { base: r(b76(F, x.strike, tMid, sigma, call)), low: r(Math.min(...v)), high: r(Math.max(...v)) };
  };
  return {
    method: "black76",
    iv: Math.round(x.ivPct * 10) / 10,
    sessionsLeft: Math.round(x.T * 252 * 10) / 10,
    basis: Math.round(basis * 100) / 100,
    stop: at(x.levels.stop),
    t1: at(x.levels.t1),
    t2: at(x.levels.t2),
    t3: at(x.levels.t3),
  };
}
