// What a lot of an MCX option costs to trade, charged exactly as the backtest
// charged it (scripts/audit/model.ts): half the bid-ask spread paid on entry
// AND on exit (at least one tick), plus every MCX charge -- brokerage Rs 20 an
// order, exchange fee 0.05% of premium turnover, CTT 0.05% of the sell side,
// stamp duty 0.003% of the buy side, SEBI Rs 10 a crore, GST 18%.
// The live chain has no bid/ask, so the spread is the tested estimate.

export type Sym = "CRUDEOIL" | "NATURALGAS";
export const LOT_SIZE: Record<Sym, number> = { CRUDEOIL: 100, NATURALGAS: 1250 };
export const TICK_SIZE: Record<Sym, number> = { CRUDEOIL: 0.1, NATURALGAS: 0.05 };
export const HALF_SPREAD: Record<Sym, number> = { CRUDEOIL: 0.004, NATURALGAS: 0.008 };

const halfSpread = (premium: number, sym: Sym) => Math.max(TICK_SIZE[sym], HALF_SPREAD[sym] * premium);

/** MCX charges for one lot bought at `buy` and sold at `sell` (premium points), in rupees. */
export function chargesRs(buy: number, sell: number, sym: Sym): number {
  const lot = LOT_SIZE[sym];
  const turnover = (buy + sell) * lot;
  const brokerage = 40;
  const exchange = 0.0005 * turnover;
  const sebi = (10 / 1e7) * turnover;
  return brokerage + exchange + sebi + 0.0005 * sell * lot + 0.00003 * buy * lot + 0.18 * (brokerage + exchange + sebi);
}

/** Spread both ways plus charges for one lot, in rupees. */
export function roundTripRs(buy: number, sell: number, sym: Sym): number {
  return Math.round((halfSpread(buy, sym) + halfSpread(sell, sym)) * LOT_SIZE[sym] + chargesRs(buy, sell, sym));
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

export function netReward(sym: Sym, premium: number, stop: number, target: number): NetReward | null {
  if (!(premium > 0) || !(stop < premium) || !(target > premium)) return null;
  const lot = LOT_SIZE[sym];
  const riskRs = Math.round((premium - stop) * lot + roundTripRs(premium, stop, sym));
  const costRs = roundTripRs(premium, target, sym);
  const rewardRs = Math.round((target - premium) * lot - costRs);
  return { riskRs, rewardRs, costRs, rr: Math.round((rewardRs / riskRs) * 100) / 100 };
}
