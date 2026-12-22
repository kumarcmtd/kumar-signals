// The option chain re-read at the LIVE underlying price, for Ai Happy only.
// The shared option-chain API works out its "at-the-money" strike, IV and
// Greeks from the previous session's close; as the day moves they go stale
// (a 2% move in crude is about two strikes). Here the underlying is what the
// options themselves imply (put-call parity, black76.ts) -- or, failing that,
// the live futures price -- and IV, delta, gamma, decay and vega are worked
// out again there. Nothing is invented: a leg with no live premium keeps no IV.

import type { OptionLeg, OptionRowAnalytics, OptionsAnalytics } from "../../types";
import { greeks76, impliedVol, parityForward, tradingYears } from "./black76";

export interface LiveChain {
  /** The underlying price used. */
  F: number;
  /** "options" = implied by the option prices (their own contract), "futures" = the live futures price. */
  source: "options" | "futures";
  /** Trading years to expiry. */
  T: number;
  atmStrike: number;
  /** The shared API's price is off the live one by more than half a strike: its ATM, IV and Greeks are stale. */
  staleSpot: boolean;
  serverSpot: number;
  serverAtm: number | null;
  /** Rows with iv (%), delta, gamma, theta (premium per MCX session) and vega re-worked live. */
  rows: OptionRowAnalytics[];
}

/** Option-implied price further than this from the futures is not trusted. */
const MAX_GAP = 0.06;
const r4 = (n: number) => Math.round(n * 10_000) / 10_000;

function relive(leg: OptionLeg, F: number, K: number, T: number, call: boolean): OptionLeg {
  const iv = leg.ltp ? impliedVol(leg.ltp, F, K, T, call) : null;
  const g = iv ? greeks76(F, K, T, iv, call) : null;
  return { ...leg, iv: iv ? Math.round(iv * 10_000) / 100 : null, delta: g ? r4(g.delta) : undefined, gamma: g ? r4(g.gamma) : undefined, theta: g ? r4(g.thetaSession) : undefined, vega: g ? r4(g.vega) : undefined, rho: undefined };
}

export function liveChain(o: OptionsAnalytics | undefined | null, futures: number | null, now: number): LiveChain | null {
  if (!o || o.error || !o.rows?.length) return null;
  const T = tradingYears(now, o.expiry);
  if (T === null || !(T > 0)) return null;
  const implied = parityForward(o.rows, T);
  const useImplied = implied !== null && (futures === null || Math.abs(implied / futures - 1) <= MAX_GAP);
  const F = useImplied ? implied! : futures;
  if (F === null || !(F > 0)) return null;
  const strikes = o.rows.map((r) => r.strike).sort((a, b) => a - b);
  let step = Infinity;
  for (let i = 1; i < strikes.length; i++) if (strikes[i] > strikes[i - 1]) step = Math.min(step, strikes[i] - strikes[i - 1]);
  if (!Number.isFinite(step)) step = F * 0.01;
  // The live price beyond the strikes we have: the nearest row is not at the money.
  if (F < strikes[0] - step || F > strikes[strikes.length - 1] + step) return null;
  const atm = strikes.reduce((best, k) => (Math.abs(k - F) < Math.abs(best - F) ? k : best), strikes[0]);
  return {
    F: Math.round(F * 100) / 100,
    source: useImplied ? "options" : "futures",
    T,
    atmStrike: atm,
    staleSpot: Math.abs(o.spot - F) > step / 2,
    serverSpot: o.spot,
    serverAtm: o.atmStrike,
    rows: o.rows.map((r) => ({ strike: r.strike, call: relive(r.call, F, r.strike, T, true), put: relive(r.put, F, r.strike, T, false) })),
  };
}
