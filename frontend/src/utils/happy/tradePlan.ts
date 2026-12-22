// The full trade plan for an Ai Happy signal -- instrument, direction, strike,
// entry range, stop, T1/T2/T3 with what each does, reward : risk before and
// after costs, the most it can lose, the lots YOUR money rules allow
// (twentyV3/riskPlan.ts, the same plan the Ai20-20 page uses) and what
// cancels the idea. Sizing is a fixed share of capital: it never grows to win
// back a loss.

import type { LiveSignal } from "../strategy/live";
import { lotsFor, perTradeRs, type LotAdvice, type MyPlan } from "../twentyV3/riskPlan";
import { LOT_SIZE, roundTripRs, type Sym } from "../strategy/costs";

const NAME: Record<Sym, string> = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" };
const r2 = (n: number) => Math.round(n * 100) / 100;

export interface PlanTarget {
  name: "T1" | "T2" | "T3";
  premium: number;
  futures: number;
  action: string;
}

export interface TradePlan {
  instrument: string;
  direction: string;
  strike: number;
  entryPremium: [number, number];
  entryFutures: [number, number];
  stop: { premium: number; futures: number };
  targets: PlanTarget[];
  /** Reward : risk to T3 before costs (the tested target in R). */
  rrPlanned: number;
  /** After costs. */
  rrNet: number | null;
  /** The tested average win / average loss (most calls end at the day's close, not at T3). */
  testedWinLoss: number | null;
  riskPerLotRs: number;
  budgetRs: number;
  lots: LotAdvice;
  /** Rupees lost at the stop with the advised lots, costs included (one lot's when the plan allows none). */
  maxLossRs: number;
  invalidation: string[];
}

export function tradePlan(sym: Sym, s: LiveSignal, plan: MyPlan): TradePlan | null {
  const o = s.option;
  const lv = s.levels;
  if (!o || !lv) return null;
  const lot = LOT_SIZE[sym];
  const dir = s.side === "CE" ? 1 : -1;
  const prem = (F: number) => r2(Math.max(0.05, o.premium + dir * o.delta * (F - s.underlying)));
  const ep = [prem(s.entryZone[0]), prem(s.entryZone[1])].sort((a, b) => a - b) as [number, number];
  const riskPerLotRs = s.reward?.riskRs ?? Math.round((o.premium - o.stop) * lot + roundTripRs(o.premium, o.stop, sym));
  const lots = lotsFor(plan, riskPerLotRs, o.premium * lot);
  const w = s.config.outOfSample.winPct / 100;
  return {
    instrument: `${NAME[sym]} ${o.strike} ${s.side}`,
    direction: s.side === "CE" ? "CALL — bullish" : "PUT — bearish",
    strike: o.strike,
    entryPremium: ep,
    entryFutures: s.entryZone,
    stop: { premium: o.stop, futures: s.stop },
    targets: [
      { name: "T1", premium: lv.premium[0], futures: lv.futures[0], action: "stop moves to cost (tested)" },
      { name: "T2", premium: lv.premium[1], futures: lv.futures[1], action: lv.t2Locks ? "stop moves up to T1 (tested)" : "progress mark only — the tested plan holds on" },
      { name: "T3", premium: lv.premium[2], futures: lv.futures[2], action: "the tested target — exit" },
    ],
    rrPlanned: s.rr,
    rrNet: s.reward?.rr ?? null,
    testedWinLoss: w > 0 && w < 1 ? Math.round(((s.config.outOfSample.pf * (1 - w)) / w) * 10) / 10 : null,
    riskPerLotRs,
    budgetRs: perTradeRs(plan),
    lots,
    maxLossRs: Math.max(1, lots.lots) * riskPerLotRs,
    invalidation: [
      `Futures ${dir > 0 ? "fall to" : "rise to"} ${s.stop} — the stop: the idea is wrong, exit`,
      "15 min before the MCX bell — the tested time exit (most calls end here)",
      "The live data turns stale or the option stops trading — manage it by hand, no averaging down",
    ],
  };
}
