// Ai Happy's option panel: the strikes around the money, re-read at the LIVE
// underlying (strategy/liveChain.ts), with liquidity, decay and vega in rupees
// a lot, the chain's OI picture, and the option's price against the level the
// backtest paid. What the data feed does not give -- change in OI, bid/ask,
// IV history -- is reported as DATA UNAVAILABLE, never estimated.

import type { Candle, OptionLeg, OptionsAnalytics } from "../../types";
import { liveChain } from "../strategy/liveChain";
import { LOT_SIZE, type Sym } from "../strategy/costs";
import { premiumVsTested, type PremiumCheck } from "../strategy/guards";

export type Liquidity = "good" | "thin" | "poor";

/** Poor = below the live filter's minimum (100 lots traded, 100 OI): no call on it. */
export function liquidityOf(leg: OptionLeg): Liquidity {
  const v = leg.volume ?? 0;
  const oi = leg.oi ?? 0;
  if (leg.ltp == null || v < 100 || oi < 100) return "poor";
  return v < 1000 || oi < 1000 ? "thin" : "good";
}

export interface IntelLeg {
  ltp: number | null;
  /** Premium change vs the previous close, %. */
  changePct: number | null;
  oi: number | null;
  volume: number | null;
  iv: number | null;
  delta: number | null;
  gamma: number | null;
  /** Rupees a lot lost to one session's time decay. */
  thetaRs: number | null;
  /** Rupees a lot for one volatility point. */
  vegaRs: number | null;
  liquidity: Liquidity;
}

export interface OptionsIntel {
  F: number;
  source: "options" | "futures";
  staleSpot: boolean;
  serverSpot: number;
  serverAtm: number | null;
  atm: number;
  expiry: string;
  sessionsLeft: number;
  rows: { strike: number; atm: boolean; ce: IntelLeg; pe: IntelLeg }[];
  pcr: number | null;
  oiSupport: number | null;
  oiResistance: number | null;
  maxPain: number | null;
  premium: { ce: PremiumCheck | null; pe: PremiumCheck | null };
  unavailable: string[];
}

export const NOT_IN_FEED = ["Change in OI", "Bid-ask spread", "IV percentile"];

function intel(leg: OptionLeg, lot: number): IntelLeg {
  const r = (n: number | undefined | null, k: number) => (n == null || !Number.isFinite(n) ? null : Math.round(n * k) / k);
  return {
    ltp: leg.ltp,
    changePct: leg.changePercent,
    oi: leg.oi,
    volume: leg.volume,
    iv: leg.iv,
    delta: r(leg.delta, 100),
    gamma: r(leg.gamma, 10_000),
    thetaRs: leg.theta == null ? null : Math.round(leg.theta * lot),
    vegaRs: leg.vega == null ? null : Math.round(leg.vega * lot),
    liquidity: liquidityOf(leg),
  };
}

export function optionsIntel(sym: Sym, o: OptionsAnalytics | undefined | null, futures: number | null, c5: Candle[] | undefined, now: number): OptionsIntel | null {
  const lc = liveChain(o, futures, now);
  if (!o || !lc) return null;
  const lot = LOT_SIZE[sym];
  const sorted = [...lc.rows].sort((a, b) => a.strike - b.strike);
  const i = sorted.findIndex((r) => r.strike === lc.atmStrike);
  const near = sorted.slice(Math.max(0, i - 2), i + 3);
  const atmRow = sorted[i];
  const pv = (leg: OptionLeg | undefined) => (leg && c5?.length && leg.iv != null ? premiumVsTested(sym, leg.iv / 100, c5, now) : null);
  return {
    F: lc.F,
    source: lc.source,
    staleSpot: lc.staleSpot,
    serverSpot: lc.serverSpot,
    serverAtm: lc.serverAtm,
    atm: lc.atmStrike,
    expiry: o.expiry,
    sessionsLeft: Math.round(lc.T * 252 * 10) / 10,
    rows: near.map((r) => ({ strike: r.strike, atm: r.strike === lc.atmStrike, ce: intel(r.call, lot), pe: intel(r.put, lot) })),
    pcr: o.pcr,
    oiSupport: o.support,
    oiResistance: o.resistance,
    maxPain: o.maxPain,
    premium: { ce: pv(atmRow?.call), pe: pv(atmRow?.put) },
    unavailable: NOT_IN_FEED,
  };
}
