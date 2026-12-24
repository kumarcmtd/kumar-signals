// AI-BEST option selection -- from the REAL option chain only; no chain = NO TRADE. For the signal's side it checks
// the at-the-money strike and the first two in-the-money strikes: a live premium, a real bid AND ask from the order
// book (the spread), today's volume, open interest, and the delta worked out from the live premium (Black-76 implied
// volatility at the option's own underlying -- the chain's Greeks are from the previous close). The pick: a liquid
// candidate with delta 0.45-0.75 (it follows the future, with less decay than out-of-the-money), nearest 0.6 --
// usually the first in-the-money strike, so the future needs a shorter move to reach the rupee target;
// ties go to the tighter spread. Mini contracts (CRUDEOILM, NATGASMINI) have no chain in the app: never suggested.

import type { OptionLeg, OptionsAnalytics } from "../../types";
import { greeks76, impliedVol, parityForward, tradingYears } from "../strategy/black76";
import type { BestSym, Side } from "./kit";

export const OPT_RULES = {
  maxSpreadPct: { CRUDEOIL: 2, NATURALGAS: 3 } as Record<BestSym, number>,
  minVolume: 500,
  minOi: 500,
  deltaLo: 0.45,
  deltaHi: 0.75,
  deltaAim: 0.6,
  /** The chain must be this fresh (minutes) and the expiry at least this far away (days). */
  maxAgeMin: 2,
  minDays: 1,
} as const;

export interface OptionCand {
  strike: number;
  side: Side;
  moneyness: "ATM" | "ITM 1" | "ITM 2";
  /** e.g. "CRUDEOIL 6200 CE · 19 Jan 2027". */
  label: string;
  ltp: number | null;
  bid: number | null;
  ask: number | null;
  spreadPct: number | null;
  volume: number | null;
  oi: number | null;
  /** Implied volatility from the live premium, %; delta / gamma / decay at it. */
  ivPct: number | null;
  delta: number | null;
  gamma: number | null;
  thetaSession: number | null;
  ok: boolean;
  reasons: string[];
}

export interface OptionPick {
  chosen: OptionCand | null;
  cands: OptionCand[];
  expiry: string | null;
  /** Trading years to expiry; the option's own underlying price (put-call parity, else the chain's spot). */
  T: number | null;
  F: number | null;
  ageMin: number | null;
  reasons: string[];
}

const real = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
export function expiryLabel(expiry: string | null | undefined): string {
  const m = expiry ? /^(\d{4})-(\d{2})-(\d{2})/.exec(expiry) : null;
  return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "expiry unknown";
}

function candOf(sym: BestSym, side: Side, strike: number, moneyness: OptionCand["moneyness"], leg: OptionLeg, expiry: string, F: number | null, T: number | null): OptionCand {
  const bid = real(leg.bid);
  const ask = real(leg.ask);
  const ltp = real(leg.ltp);
  const spreadPct = bid !== null && ask !== null && ask >= bid ? Math.round(((ask - bid) / ((ask + bid) / 2)) * 1000) / 10 : null;
  const mid = bid !== null && ask !== null ? (bid + ask) / 2 : ltp;
  const iv = mid !== null && F !== null && T !== null && T > 0 ? impliedVol(mid, F, strike, T, side === "CE") : null;
  const g = iv !== null && F !== null && T !== null ? greeks76(F, strike, T, iv, side === "CE") : null;
  const delta = g ? Math.round(Math.abs(g.delta) * 100) / 100 : null;
  const reasons: string[] = [];
  if (ltp === null) reasons.push("no live premium");
  if (bid === null || ask === null) reasons.push("no bid/ask in the order book");
  else if (spreadPct! > OPT_RULES.maxSpreadPct[sym]) reasons.push(`spread ${spreadPct}% wider than ${OPT_RULES.maxSpreadPct[sym]}%`);
  if ((leg.volume ?? 0) < OPT_RULES.minVolume) reasons.push(`volume ${leg.volume ?? "—"} below ${OPT_RULES.minVolume}`);
  if ((leg.oi ?? 0) < OPT_RULES.minOi) reasons.push(`open interest ${leg.oi ?? "—"} below ${OPT_RULES.minOi}`);
  if (delta === null) reasons.push("delta unknown (no implied volatility)");
  else if (delta < OPT_RULES.deltaLo || delta > OPT_RULES.deltaHi) reasons.push(`delta ${delta} outside ${OPT_RULES.deltaLo}-${OPT_RULES.deltaHi}`);
  return {
    strike,
    side,
    moneyness,
    label: `${sym} ${strike} ${side} · ${expiryLabel(expiry)}`,
    ltp,
    bid,
    ask,
    spreadPct,
    volume: leg.volume ?? null,
    oi: leg.oi ?? null,
    ivPct: iv !== null ? Math.round(iv * 1000) / 10 : null,
    delta,
    gamma: g ? g.gamma : null,
    thetaSession: g ? Math.round(g.thetaSession * 100) / 100 : null,
    ok: reasons.length === 0,
    reasons,
  };
}

/** The ATM and first two ITM strikes for `side` around the futures price, checked and ranked. */
export function pickOption(sym: BestSym, side: Side, chain: OptionsAnalytics | null | undefined, chainAt: number | null, futures: number, now: number): OptionPick {
  const none = (reasons: string[]): OptionPick => ({ chosen: null, cands: [], expiry: chain?.expiry ?? null, T: null, F: null, ageMin: null, reasons });
  if (!chain || chain.error || !chain.rows?.length) return none(["Option chain unavailable — NO TRADE (no strike is ever guessed)."]);
  const reasons: string[] = [];
  const ageMin = chainAt === null ? null : Math.max(0, Math.round((now - chainAt) / 60_000));
  if (ageMin === null || ageMin > OPT_RULES.maxAgeMin) reasons.push(ageMin === null ? "Option quote time unknown." : `Option chain is ${ageMin} min old (limit ${OPT_RULES.maxAgeMin}).`);
  const T = tradingYears(now, chain.expiry);
  if (T === null) reasons.push("Option expiry unknown.");
  else if (T * 252 < OPT_RULES.minDays) reasons.push("Less than one session to expiry — no new option trade.");
  const F = (T && T > 0 ? parityForward(chain.rows, T) : null) ?? real(chain.spot) ?? futures;
  const strikes = [...new Set(chain.rows.map((r) => r.strike))].sort((a, b) => a - b);
  const atmIdx = strikes.reduce((best, k, i) => (Math.abs(k - F) < Math.abs(strikes[best] - F) ? i : best), 0);
  // In the money: lower strikes for a CE, higher for a PE.
  const step = side === "CE" ? -1 : 1;
  const picks: [number, OptionCand["moneyness"]][] = [
    [atmIdx, "ATM"],
    [atmIdx + step, "ITM 1"],
    [atmIdx + 2 * step, "ITM 2"],
  ];
  const cands = picks
    .filter(([i]) => i >= 0 && i < strikes.length)
    .map(([i, m]) => {
      const row = chain.rows.find((r) => r.strike === strikes[i])!;
      return candOf(sym, side, row.strike, m, side === "CE" ? row.call : row.put, chain.expiry, F, T);
    });
  const ok = cands.filter((c) => c.ok).sort((p, q) => Math.abs(p.delta! - OPT_RULES.deltaAim) - Math.abs(q.delta! - OPT_RULES.deltaAim) || p.spreadPct! - q.spreadPct!);
  const chosen = reasons.length === 0 ? (ok[0] ?? null) : null;
  if (!ok.length) reasons.push("No ATM / ITM strike passes the liquidity checks.");
  return { chosen, cands, expiry: chain.expiry, T, F: Math.round(F * 100) / 100, ageMin, reasons };
}
