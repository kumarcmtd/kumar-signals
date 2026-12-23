// What a lot of an MCX option costs to trade. The defaults are the charges
// the backtest uses (scripts/audit/model.ts) and Upstox publishes (checked
// 22 Dec 2026): brokerage Rs 20 an order, exchange transaction charge 0.05%
// of premium turnover (MCX's own rate is 0.0418% since Oct 2024; Upstox lists
// 0.05%), CTT 0.05% of the sell side, stamp duty 0.003% of the buy side,
// SEBI Rs 10 a crore, GST 18% on brokerage + exchange + SEBI; plus half the
// bid-ask spread on entry AND exit (at least one tick) and optional slippage.
// The live chain has no bid/ask, so the spread is the tested estimate.
// Ai Happy's NO TRADE rules always use DEFAULT_COSTS, so the server and the
// app decide alike; a trader's own settings only change the money shown.

export type Sym = "CRUDEOIL" | "NATURALGAS";
export const LOT_SIZE: Record<Sym, number> = { CRUDEOIL: 100, NATURALGAS: 1250 };
export const TICK_SIZE: Record<Sym, number> = { CRUDEOIL: 0.1, NATURALGAS: 0.05 };

export interface CostModel {
  brokeragePerOrder: number;
  /** Percent of premium turnover (buy + sell). */
  exchangePct: number;
  cttSellPct: number;
  stampBuyPct: number;
  sebiPerCrore: number;
  gstPct: number;
  /** Half the bid-ask spread, % of the premium, paid on each side. */
  halfSpreadPct: Record<Sym, number>;
  /** Extra ticks lost on each side (slippage). */
  slipTicks: number;
}

export const DEFAULT_COSTS: CostModel = {
  brokeragePerOrder: 20,
  exchangePct: 0.05,
  cttSellPct: 0.05,
  stampBuyPct: 0.003,
  sebiPerCrore: 10,
  gstPct: 18,
  halfSpreadPct: { CRUDEOIL: 0.4, NATURALGAS: 0.8 },
  slipTicks: 0,
};
/** Kept for older readers: half-spread as a share of the premium. */
export const HALF_SPREAD: Record<Sym, number> = { CRUDEOIL: DEFAULT_COSTS.halfSpreadPct.CRUDEOIL / 100, NATURALGAS: DEFAULT_COSTS.halfSpreadPct.NATURALGAS / 100 };

const clamp = (x: unknown, lo: number, hi: number, d: number) => {
  const n = typeof x === "number" ? x : Number(x);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};

/** A cost model from saved settings, every number kept in a sane range. */
export function sanitizeCosts(x: Partial<CostModel> | null | undefined): CostModel {
  const d = DEFAULT_COSTS;
  return {
    brokeragePerOrder: clamp(x?.brokeragePerOrder, 0, 100, d.brokeragePerOrder),
    exchangePct: clamp(x?.exchangePct, 0, 0.2, d.exchangePct),
    cttSellPct: clamp(x?.cttSellPct, 0, 0.2, d.cttSellPct),
    stampBuyPct: clamp(x?.stampBuyPct, 0, 0.05, d.stampBuyPct),
    sebiPerCrore: clamp(x?.sebiPerCrore, 0, 100, d.sebiPerCrore),
    gstPct: clamp(x?.gstPct, 0, 30, d.gstPct),
    halfSpreadPct: { CRUDEOIL: clamp(x?.halfSpreadPct?.CRUDEOIL, 0, 5, d.halfSpreadPct.CRUDEOIL), NATURALGAS: clamp(x?.halfSpreadPct?.NATURALGAS, 0, 5, d.halfSpreadPct.NATURALGAS) },
    slipTicks: Math.round(clamp(x?.slipTicks, 0, 10, d.slipTicks)),
  };
}

const halfSpread = (premium: number, sym: Sym, c: CostModel) => Math.max(TICK_SIZE[sym], (c.halfSpreadPct[sym] / 100) * premium) + c.slipTicks * TICK_SIZE[sym];

/** MCX charges for one lot bought at `buy` and sold at `sell` (premium points), in rupees. */
export function chargesRs(buy: number, sell: number, sym: Sym, c: CostModel = DEFAULT_COSTS): number {
  const lot = LOT_SIZE[sym];
  const turnover = (buy + sell) * lot;
  const brokerage = 2 * c.brokeragePerOrder;
  const exchange = (c.exchangePct / 100) * turnover;
  const sebi = (c.sebiPerCrore / 1e7) * turnover;
  return brokerage + exchange + sebi + (c.cttSellPct / 100) * sell * lot + (c.stampBuyPct / 100) * buy * lot + (c.gstPct / 100) * (brokerage + exchange + sebi);
}

/** Spread (and slippage) both ways plus charges for one lot, in rupees. */
export function roundTripRs(buy: number, sell: number, sym: Sym, c: CostModel = DEFAULT_COSTS): number {
  return Math.round((halfSpread(buy, sym, c) + halfSpread(sell, sym, c)) * LOT_SIZE[sym] + chargesRs(buy, sell, sym, c));
}

export interface NetReward {
  /** Rupees lost per lot at the stop, costs included. */
  riskRs: number;
  /** Rupees made per lot at the target, costs taken off. */
  rewardRs: number;
  /** Costs of the round trip to the target. */
  costRs: number;
  /** Reward / risk after costs. */
  rr: number;
}

export function netReward(sym: Sym, premium: number, stop: number, target: number, c: CostModel = DEFAULT_COSTS): NetReward | null {
  if (!(premium > 0) || !(stop < premium) || !(target > premium)) return null;
  const lot = LOT_SIZE[sym];
  const riskRs = Math.round((premium - stop) * lot + roundTripRs(premium, stop, sym, c));
  const costRs = roundTripRs(premium, target, sym, c);
  const rewardRs = Math.round((target - premium) * lot - costRs);
  return { riskRs, rewardRs, costRs, rr: Math.round((rewardRs / riskRs) * 100) / 100 };
}
