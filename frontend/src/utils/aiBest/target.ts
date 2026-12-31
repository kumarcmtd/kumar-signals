// AI-BEST profit target and trade plan for one lot (or more). The target is Rs 2,000 per lot -- NET of every cost by
// default (or gross, if chosen in settings) -- turned into the option SELL price that delivers it: bought at the
// live ask (plus slippage), sold at the bid (the live spread is kept at exit), less brokerage, exchange fee, SEBI fee,
// CTT, stamp duty and GST, with the lot quantity from the exchange's instrument master. Then, by Black-76 at the
// live implied volatility: how far the FUTURE must move for that premium, the premium at the setup's invalidation
// (the stop), and a halfway level (T1). Every premium beyond the entry is an ESTIMATE, never a promise.

import { b76 } from "../strategy/black76";
import type { CostModel } from "../strategy/costs";
import type { OptionCand } from "./options";
import type { Side } from "./kit";

export interface TargetSettings {
  targetRs: number;
  mode: "net" | "gross";
  lots: number;
  /** Optional net stop-risk ceiling per lot; only callers that set it are affected. */
  stopRiskCapRs?: number;
}

/** Brokerage (per order), exchange fee, SEBI fee, CTT on the sell, stamp duty on the buy, GST: rupees for `qty` units. */
export function chargesFor(buy: number, sell: number, qty: number, c: CostModel): number {
  const turnover = (buy + sell) * qty;
  const brokerage = 2 * c.brokeragePerOrder;
  const exchange = (c.exchangePct / 100) * turnover;
  const sebi = (c.sebiPerCrore / 1e7) * turnover;
  return brokerage + exchange + sebi + (c.cttSellPct / 100) * sell * qty + (c.stampBuyPct / 100) * buy * qty + (c.gstPct / 100) * (brokerage + exchange + sebi);
}

/** Net rupees for `qty` units bought at fill `buy` and sold at fill `sell`. */
export const netRs = (buy: number, sell: number, qty: number, c: CostModel) => (sell - buy) * qty - chargesFor(buy, sell, qty, c);

/** The sell fill that makes exactly `target` rupees net (closed form: every charge is linear in the prices). */
export function sellForNet(buy: number, qty: number, target: number, c: CostModel): number {
  const g = 1 + c.gstPct / 100;
  const k = (c.exchangePct / 100 + c.sebiPerCrore / 1e7) * g;
  return (target + buy * qty * (1 + k + c.stampBuyPct / 100) + 2 * c.brokeragePerOrder * g) / (qty * (1 - k - c.cttSellPct / 100));
}

/** The futures price at which the option's fair value reaches `mid` on the profit side. */
export function futuresFor(mid: number, side: Side, K: number, T: number, sigma: number, basis: number, from: number): number | null {
  const call = side === "CE";
  const val = (F: number) => b76(F + basis, K, T, sigma, call);
  let lo = from;
  let hi = call ? from * 1.25 : from * 0.75;
  if ((val(hi) - mid) * (val(lo) - mid) > 0) return null;
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;
    if ((val(m) - mid) * (val(lo) - mid) > 0) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}

/** Map a lower option premium to the futures price that would produce it (the stop side). */
export function futuresForStop(mid: number, side: Side, K: number, T: number, sigma: number, basis: number, from: number): number | null {
  if (![mid, K, T, sigma, basis, from].every(Number.isFinite) || mid <= 0 || T <= 0 || sigma <= 0 || from <= 0) return null;
  const call = side === "CE";
  const val = (F: number) => b76(F + basis, K, T, sigma, call);
  let lo = call ? from * 0.75 : from;
  let hi = call ? from : from * 1.25;
  let vLo = val(lo);
  const vHi = val(hi);
  if ((vLo - mid) * (vHi - mid) > 0) return null;
  for (let i = 0; i < 80; i++) {
    const m = (lo + hi) / 2;
    const v = val(m);
    if ((v - mid) * (vLo - mid) > 0) {
      lo = m;
      vLo = v;
    } else {
      hi = m;
    }
  }
  return (lo + hi) / 2;
}

export interface TradePlan {
  qty: number;
  lots: number;
  /** The buy fill (ask + slippage); target, T1 and stop are the bid prices to sell at (slippage comes off them). */
  buy: number;
  target: number;
  t1: number;
  stop: number;
  /** Futures levels: where the target and T1 premiums are reached, and the invalidation (the stop). */
  futTarget: number;
  futT1: number;
  futStop: number;
  /** Futures points needed, and in five-minute ATRs. */
  movePts: number;
  moveAtr5: number;
  grossRs: number;
  netRs: number;
  chargesRs: number;
  slippageRs: number;
  spreadRs: number;
  maxLossRs: number;
  rr: number;
  holdMin: number;
  timeExitMin: number;
  notes: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Choose a wider option-premium stop up to a net rupee-risk ceiling.
 * If the underlying structural invalidation itself would exceed the ceiling,
 * return null so the caller can withhold the setup instead of hiding excess risk.
 */
export function stopAtRiskCap(
  buy: number,
  structuralStop: number,
  qty: number,
  slip: number,
  tick: number,
  riskCapRs: number,
  costs: CostModel
): number | null {
  if (![buy, structuralStop, qty, slip, tick, riskCapRs].every(Number.isFinite) ||
      buy <= 0 || structuralStop <= 0 || qty <= 0 || tick <= 0 || riskCapRs <= 0) return null;

  const structuralLoss = Math.max(0, -netRs(buy, Math.max(0, structuralStop - slip), qty, costs));
  if (structuralLoss > riskCapRs + 0.5) return null;

  const capFill = sellForNet(buy, qty, -riskCapRs, costs);
  const capQuote = Math.ceil((capFill + slip - 1e-9) / tick) * tick;
  if (!Number.isFinite(capQuote) || capQuote <= 0) return null;

  // A lower premium stop gives the trade enough room, but never beyond the
  // structural stop if that stop already uses nearly the full risk allowance.
  return r2(Math.min(structuralStop, capQuote));
}

export interface PlanInput {
  side: Side;
  opt: OptionCand;
  /** Futures now, the option's own underlying now, trading years to expiry, invalidation (futures). */
  futures: number;
  F: number;
  T: number;
  invalidation: number;
  atr5: number;
  /** Futures points per minute the market is moving at now (for the holding-time estimate). */
  pace: number;
  lot: number;
  tick: number;
  minutesToClose: number;
  costs: CostModel;
  s: TargetSettings;
}

export function tradePlan(x: PlanInput): TradePlan | null {
  const { opt, costs: c } = x;
  if (opt.ask === null || opt.bid === null || opt.ivPct === null || !(x.lot > 0) || !(x.T > 0)) return null;
  const lots = Math.max(1, Math.round(x.s.lots));
  const qty = x.lot * lots;
  const slip = c.slipTicks * x.tick;
  const h = (opt.spreadPct ?? 0) / 200;
  const sigma = opt.ivPct / 100;
  const basis = x.F - x.futures;
  const buy = opt.ask + slip;
  const want = x.s.targetRs * lots;
  // The quoted bid to sell at (the fill is that less slippage), then the fair value (mid) behind it.
  const target = x.s.mode === "net" ? sellForNet(buy, qty, want, c) + slip : opt.ask + want / qty;
  const sellFill = target - slip;
  const midNeeded = target / (1 - h);
  const pace = Math.max(x.pace, 1e-9);
  // Holding time: first guess at the current pace, then the exit time it implies feeds the time value back in.
  let hold = 15;
  let futTarget: number | null = null;
  for (let i = 0; i < 3; i++) {
    futTarget = futuresFor(midNeeded, x.side, opt.strike, Math.max(1e-6, x.T - hold / 870 / 252), sigma, basis, x.futures);
    if (futTarget === null) break;
    hold = Math.max(5, Math.min(120, Math.ceil(Math.abs(futTarget - x.futures) / pace)));
  }
  if (futTarget === null) return null;
  const movePts = Math.abs(futTarget - x.futures);
  const futT1 = x.futures + (futTarget - x.futures) / 2;
  const bidAt = (F: number, T: number) => Math.max(x.tick, b76(F + basis, opt.strike, T, sigma, x.side === "CE") * (1 - h));
  const t1 = bidAt(futT1, Math.max(1e-6, x.T - hold / 2 / 870 / 252));
  // Start with the option premium at the underlying structural invalidation.
  const structuralStop = Math.min(bidAt(x.invalidation, x.T), opt.bid);
  let stop = structuralStop;
  let futStop = x.invalidation;
  if (x.s.stopRiskCapRs !== undefined) {
    const capForAllLots = x.s.stopRiskCapRs * lots;
    const cappedStop = stopAtRiskCap(buy, structuralStop, qty, slip, x.tick, capForAllLots, c);
    if (cappedStop === null) return null;
    stop = cappedStop;
    // Keep the underlying stop display consistent with the widened premium stop.
    const mappedStop = futuresForStop(Math.max(x.tick, stop / (1 - h)), x.side, opt.strike, x.T, sigma, basis, x.futures);
    if (mappedStop === null) return null;
    futStop = mappedStop;
  }
  const charges = chargesFor(buy, sellFill, qty, c);
  const net = netRs(buy, sellFill, qty, c);
  const loss = Math.max(0, -netRs(buy, Math.max(0, stop - slip), qty, c));
  const notes: string[] = ["The stop premium is modelled from the underlying structural invalidation; actual fills can be worse."];
  if (x.s.stopRiskCapRs !== undefined) notes.push("Stop uses a maximum modelled net loss of Rs " + x.s.stopRiskCapRs.toLocaleString("en-IN") + " per lot. Setups whose structural stop exceeds this cap are withheld.");
  if (x.s.mode === "gross") notes.push("Target set as GROSS: costs come off it.");
  if (opt.thetaSession !== null) notes.push(`Time decay about Rs ${Math.round(Math.abs(opt.thetaSession) * qty)} per session at this strike (estimate).`);
  const timeExit = Math.min(Math.max(15, 2 * hold), 60, Math.max(0, x.minutesToClose - 15));
  return {
    qty,
    lots,
    buy: r2(buy),
    target: r2(target),
    t1: r2(t1),
    stop: r2(stop),
    futTarget: r2(futTarget),
    futT1: r2(futT1),
    futStop: r2(futStop),
    movePts: r2(movePts),
    moveAtr5: x.atr5 > 0 ? Math.round((movePts / x.atr5) * 10) / 10 : NaN,
    grossRs: Math.round((target - opt.ask) * qty),
    netRs: Math.round(net),
    chargesRs: Math.round(charges),
    slippageRs: Math.round(2 * slip * qty),
    spreadRs: Math.round((opt.ask - opt.bid) * qty),
    maxLossRs: Math.round(loss),
    rr: loss > 0 ? Math.round((net / loss) * 100) / 100 : NaN,
    holdMin: hold,
    timeExitMin: timeExit,
    notes,
  };
}
