// Structure engine: OPTION EXECUTION INTELLIGENCE for a CANDIDATE -- the at-the-money strike and one suitable
// in-the-money strike (delta 0.55-0.75, else one strike in) on the LIVE chain: premium, bid/ask spread, volume,
// open interest, delta, gamma, theta, vega and IV (the server works the Greeks out by Black-76 from the live
// premium), the premium expected at the setup's stop and targets (Black-76 ESTIMATES, not traded prices), the
// cost of the round trip, and the reward/risk left after every charge. Stale, missing or thin option data is
// rejected -- never invented. A WATCH reading is never priced; even a passing check is not a validated call.

import type { OptionLeg, OptionsAnalytics } from "../../types";
import { liquidityOf } from "../happy/optionsIntel";
import { tradingYears } from "../strategy/black76";
import { netReward, roundTripRs, TICK_SIZE } from "../strategy/costs";
import { optionLevels } from "../strategy/optionLevels";
import { daysToExpiryOf } from "../strategy/record";
import type { StructItem } from "./engine";

export const OPTX = { maxSpreadPct: 4, maxQuoteAgeMin: 3, maxTriggerAtr: 0.5, minNetRr: 1.2, minDaysToExpiry: 1, itmDelta: [0.55, 0.75] } as const;

export interface StrikeIntel {
  kind: "ATM" | "ITM";
  strike: number;
  side: "CE" | "PE";
  ltp: number | null;
  bid: number | null;
  ask: number | null;
  spreadPct: number | null;
  volume: number | null;
  oi: number | null;
  delta: number | null;
  gamma: number | null;
  theta: number | null;
  vega: number | null;
  iv: number | null;
  /** Black-76 estimates of the premium at the setup's stop, T1 and T2 (not traded prices). */
  atStop: number | null;
  atT1: number | null;
  atT2: number | null;
  /** Expected premium move to T1 from the buy price, the round-trip cost to T1 (spread + charges, Rs per lot), net reward/risk to T1 and T2. */
  moveToT1: number | null;
  costRs: number | null;
  netRrT1: number | null;
  netRrT2: number | null;
  ok: boolean;
  reasons: string[];
}

export interface OptionIntel {
  verified: boolean;
  headline: string;
  expiry: string | null;
  quoteAgeMin: number | null;
  strikes: StrikeIntel[];
  /** Reasons that hold for the whole chain (expiry, stale quote, late versus the trigger). */
  reasons: string[];
}

const num = (v: number | null | undefined) => (typeof v === "number" && Number.isFinite(v) ? v : null);

function strikeIntel(sym: "CRUDEOIL" | "NATURALGAS", kind: "ATM" | "ITM", strike: number, leg: OptionLeg, x: StructItem, chainExpiry: string, now: number, futures: number, minutesToClose: number | null): StrikeIntel {
  const side = x.dir === 1 ? "CE" : "PE";
  const reasons: string[] = [];
  const ltp = num(leg.ltp);
  const bid = num(leg.bid) !== null && leg.bid! > 0 ? leg.bid! : null;
  const ask = num(leg.ask) !== null && leg.ask! > 0 ? leg.ask! : null;
  const spreadPct = bid !== null && ask !== null && ask >= bid ? Math.round(((ask - bid) / ((ask + bid) / 2)) * 1000) / 10 : null;
  const iv = num(leg.iv) !== null && leg.iv! > 0 ? (leg.iv! <= 3 ? leg.iv! * 100 : leg.iv!) : null;
  if (!(ltp !== null && ltp > 0)) reasons.push("no live premium");
  if (liquidityOf(leg) === "poor") reasons.push(`thin: volume ${leg.volume ?? "—"}, OI ${leg.oi ?? "—"}`);
  if (spreadPct === null) reasons.push("no bid/ask — entry cost unknown");
  else if (spreadPct > OPTX.maxSpreadPct) reasons.push(`spread ${spreadPct}% > ${OPTX.maxSpreadPct}%`);
  const T = tradingYears(now, chainExpiry);
  const lv = iv && T && T > 0 && x.stop !== null && x.targets ? optionLevels({ side, strike, ivPct: iv, T, Fopt: futures, Ffut: futures, minutesToExit: Math.max(0, (minutesToClose ?? 0) - 15), levels: { stop: x.stop, t1: x.targets[0], t2: x.targets[1], t3: x.targets[2] }, tick: TICK_SIZE[sym] }) : null;
  if (!lv) reasons.push("no IV or time to expiry for an estimate");
  const buy = ask ?? ltp;
  const r1 = lv && buy ? netReward(sym, buy, lv.stop.base, lv.t1.base) : null;
  const r2 = lv && buy ? netReward(sym, buy, lv.stop.base, lv.t2.base) : null;
  if (lv && (!r2 || r2.rr < OPTX.minNetRr)) reasons.push(`reward after costs to T2 ${r2 ? r2.rr.toFixed(2) : "—"}:1 < ${OPTX.minNetRr}:1`);
  return {
    kind,
    strike,
    side,
    ltp,
    bid,
    ask,
    spreadPct,
    volume: num(leg.volume),
    oi: num(leg.oi),
    delta: num(leg.delta),
    gamma: num(leg.gamma),
    theta: num(leg.theta),
    vega: num(leg.vega),
    iv: iv === null ? null : Math.round(iv * 10) / 10,
    atStop: lv ? lv.stop.base : null,
    atT1: lv ? lv.t1.base : null,
    atT2: lv ? lv.t2.base : null,
    moveToT1: lv && buy ? Math.round((lv.t1.base - buy) * 100) / 100 : null,
    costRs: lv && buy ? roundTripRs(buy, lv.t1.base, sym) : null,
    netRrT1: r1 ? r1.rr : null,
    netRrT2: r2 ? r2.rr : null,
    ok: reasons.length === 0,
    reasons,
  };
}

export function optionIntel(sym: "CRUDEOIL" | "NATURALGAS", x: StructItem, chain: OptionsAnalytics | null | undefined, quoteAt: number | null, now: number, futures: number | null, minutesToClose: number | null): OptionIntel {
  const none = (headline: string, reasons: string[] = []): OptionIntel => ({ verified: false, headline, expiry: chain?.expiry ?? null, quoteAgeMin: null, strikes: [], reasons });
  if (x.stage === "EXTENDED") return none("Do not chase — no option entry after the move ran.");
  if (x.stage !== "CANDIDATE") return none("Option layer waits for a CANDIDATE — a WATCH is never priced.");
  if (!chain || chain.error || !chain.rows?.length || futures === null) return none("CANDIDATE — OPTION EXECUTION NOT VERIFIED", ["Option chain or futures price unavailable (DATA UNAVAILABLE)."]);
  const reasons: string[] = [];
  const days = daysToExpiryOf(chain.expiry, now);
  if (days === null || days < OPTX.minDaysToExpiry) reasons.push(days === null ? "Option expiry unknown." : "Expiry day — no new option trade.");
  const quoteAgeMin = quoteAt === null ? null : Math.round((now - quoteAt) / 60_000);
  if (quoteAgeMin === null || quoteAgeMin > OPTX.maxQuoteAgeMin) reasons.push(quoteAgeMin === null ? "Quote time unknown." : `Option quotes are ${quoteAgeMin} min old (stale).`);
  if (x.trigger !== null && x.atr > 0 && Math.abs(futures - x.trigger) / x.atr > OPTX.maxTriggerAtr) reasons.push(`Futures are ${(Math.abs(futures - x.trigger) / x.atr).toFixed(1)} ATR from the trigger — late.`);
  const rows = [...chain.rows].sort((a, b) => a.strike - b.strike);
  const atm = rows.reduce((p, q) => (Math.abs(q.strike - futures) < Math.abs(p.strike - futures) ? q : p), rows[0]);
  const call = x.dir === 1;
  const inMoney = rows.filter((r) => (call ? r.strike < atm.strike : r.strike > atm.strike)).sort((a, b) => (call ? b.strike - a.strike : a.strike - b.strike));
  const byDelta = inMoney.find((r) => {
    const dl = num((call ? r.call : r.put).delta);
    return dl !== null && Math.abs(dl) >= OPTX.itmDelta[0] && Math.abs(dl) <= OPTX.itmDelta[1];
  });
  const itm = byDelta ?? inMoney[0];
  const strikes = [strikeIntel(sym, "ATM", atm.strike, call ? atm.call : atm.put, x, chain.expiry, now, futures, minutesToClose)];
  if (itm) strikes.push(strikeIntel(sym, "ITM", itm.strike, call ? itm.call : itm.put, x, chain.expiry, now, futures, minutesToClose));
  const verified = reasons.length === 0 && strikes.some((s) => s.ok);
  return { verified, headline: verified ? "OPTION EXECUTION CHECKED — live quote, spread and costs pass (still not a validated call)" : "CANDIDATE — OPTION EXECUTION NOT VERIFIED", expiry: chain.expiry, quoteAgeMin, strikes, reasons };
}
