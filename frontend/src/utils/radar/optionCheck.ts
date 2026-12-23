// Opportunity Radar option layer: only AFTER the underlying futures setup is confirmed does it look at an
// option contract -- the at-the-money CE (bullish) or PE (bearish) of the chain's expiry -- and check it can
// really be traded: live premium, bid and ask from the order book, spread, volume and open interest, quote
// age, expiry, distance from the trigger, and the reward left after every charge. Premium stop and targets are
// Black-76 ESTIMATES (labelled so); the underlying levels stay separate. It never turns an observation into a
// call: when anything is missing it says "UNDERLYING SETUP CONFIRMED – OPTION EXECUTION NOT VERIFIED".

import type { OptionsAnalytics } from "../../types";
import { liquidityOf } from "../happy/optionsIntel";
import { tradingYears } from "../strategy/black76";
import { netReward, TICK_SIZE } from "../strategy/costs";
import { optionLevels } from "../strategy/optionLevels";
import { daysToExpiryOf } from "../strategy/record";
import type { RadarItem } from "./opportunityRadar";

export const OPT = { maxSpreadPct: 4, maxTriggerAtr: 0.5, maxQuoteAgeMin: 3, minNetRr: 1.2, minDaysToExpiry: 1 } as const;
export const NOT_VERIFIED = "UNDERLYING SETUP CONFIRMED – OPTION EXECUTION NOT VERIFIED";

export interface OptionVerdict {
  verified: boolean;
  headline: string;
  reasons: string[];
  strike: number | null;
  side: "CE" | "PE" | null;
  expiry: string | null;
  quote: { ltp: number; bid: number | null; ask: number | null; spreadPct: number | null; oi: number | null; volume: number | null; iv: number | null; delta: number | null; theta: number | null; ageMin: number | null } | null;
  /** Black-76 estimates of the premium at the underlying invalidation and targets -- not traded prices. */
  estimate: { stop: number; t1: number; t2: number; t3: number; netRr: number | null } | null;
}

export function optionCheck(sym: "CRUDEOIL" | "NATURALGAS", x: RadarItem, chain: OptionsAnalytics | undefined | null, quoteAt: number | null, now: number, futures: number, atr: number, minutesToClose: number | null): OptionVerdict {
  const empty: OptionVerdict = { verified: false, headline: NOT_VERIFIED, reasons: [], strike: null, side: x.bias, expiry: chain?.expiry ?? null, quote: null, estimate: null };
  if (!(x.stage === "confirmed" || x.stage === "retest") || !x.bias || x.trigger === null || x.invalidation === null || !x.targets) return { ...empty, headline: "Option layer waits for a confirmed underlying setup", reasons: ["Watch / extended readings are never priced as option trades."] };
  if (!chain || chain.error || !chain.rows?.length) return { ...empty, reasons: ["Option chain unavailable."] };
  const reasons: string[] = [];
  const days = daysToExpiryOf(chain.expiry, now);
  if (days === null || days < OPT.minDaysToExpiry) reasons.push(days === null ? "Option expiry unknown." : "Expiry day — no new option trade.");
  const row = [...chain.rows].sort((a, b) => Math.abs(a.strike - futures) - Math.abs(b.strike - futures))[0];
  const leg = x.bias === "CE" ? row.call : row.put;
  const ltp = leg.ltp ?? 0;
  if (!(ltp > 0)) return { ...empty, strike: row.strike, reasons: [...reasons, "No live premium for the at-the-money strike."] };
  if (liquidityOf(leg) === "poor") reasons.push(`Thin strike: volume ${leg.volume ?? "—"}, open interest ${leg.oi ?? "—"}.`);
  const bid = typeof leg.bid === "number" && leg.bid > 0 ? leg.bid : null;
  const ask = typeof leg.ask === "number" && leg.ask > 0 ? leg.ask : null;
  const spreadPct = bid !== null && ask !== null && ask >= bid ? Math.round(((ask - bid) / ((ask + bid) / 2)) * 1000) / 10 : null;
  if (spreadPct === null) reasons.push("No bid/ask in the feed — the real cost of entry cannot be checked.");
  else if (spreadPct > OPT.maxSpreadPct) reasons.push(`Spread ${spreadPct}% is wider than ${OPT.maxSpreadPct}%.`);
  const ageMin = quoteAt === null ? null : Math.round((now - quoteAt) / 60_000);
  if (ageMin === null || ageMin > OPT.maxQuoteAgeMin) reasons.push(ageMin === null ? "Quote time unknown." : `Quote is ${ageMin} min old.`);
  const away = atr > 0 ? Math.abs(futures - x.trigger) / atr : 0;
  if (away > OPT.maxTriggerAtr) reasons.push(`Futures are ${away.toFixed(1)} ATR from the trigger — late.`);
  const ivPct = leg.iv && leg.iv > 0 ? (leg.iv <= 3 ? leg.iv * 100 : leg.iv) : null;
  const T = tradingYears(now, chain.expiry);
  const lv = ivPct && T && T > 0 ? optionLevels({ side: x.bias, strike: row.strike, ivPct, T, Fopt: futures, Ffut: futures, minutesToExit: Math.max(0, (minutesToClose ?? 0) - 15), levels: { stop: x.invalidation, t1: x.targets[0], t2: x.targets[1], t3: x.targets[2] }, tick: TICK_SIZE[sym] }) : null;
  const buy = ask ?? ltp;
  const rw = lv ? netReward(sym, buy, lv.stop.base, lv.t2.base) : null;
  if (!lv) reasons.push("No IV or time to expiry for a premium estimate.");
  else if (!rw || rw.rr < OPT.minNetRr) reasons.push(`Reward after charges ${rw ? rw.rr.toFixed(2) : "—"}:1 is below ${OPT.minNetRr}:1.`);
  const verified = reasons.length === 0;
  return {
    verified,
    headline: verified ? "OPTION EXECUTION CHECKED — live quote, spread and costs pass" : NOT_VERIFIED,
    reasons,
    strike: row.strike,
    side: x.bias,
    expiry: chain.expiry,
    quote: { ltp, bid, ask, spreadPct, oi: leg.oi, volume: leg.volume, iv: ivPct, delta: leg.delta ?? null, theta: leg.theta ?? null, ageMin },
    estimate: lv ? { stop: lv.stop.base, t1: lv.t1.base, t2: lv.t2.base, t3: lv.t3.base, netRr: rw ? Math.round(rw.rr * 100) / 100 : null } : null,
  };
}
