// AI-BEST V2 trade plan -- volatility-adjusted, never forced to Rs 2,000. On the FUTURE: the stop at the setup's
// invalidation (at least 0.5 ATR5, at most 1.5 ATR5 away -- wider is refused), T1 at 1 ATR5 (the stop then moves
// to the entry), and the final target at 2 ATR5, or earlier at a strong opposing zone, or earlier still where the
// option makes the trader's rupee target (Rs 2,000 net by default). On the OPTION (when the chain allows): the
// Black-76 premium at each level at today's implied volatility, sold at the bid, every charge and the slippage
// taken off. Every premium beyond the entry is an estimate.

import { b76 } from "../strategy/black76";
import type { CostModel } from "../strategy/costs";
import type { OptionPick } from "../aiBest/options";
import { futuresFor, netRs, sellForNet } from "../aiBest/target";
import { V2, type Opp } from "./kit";

export interface PlanV2Opt {
  label: string;
  qty: number;
  buy: number;
  stopPrem: number;
  t1Prem: number;
  targetPrem: number;
  netT1: number;
  netTarget: number;
  grossTarget: number;
  maxLoss: number;
  rr: number;
  /** Five-minute ATRs the future must move for the trader's rupee target (null: out of reach). */
  rupeeAtr5: number | null;
}
export interface PlanV2 {
  entry: number;
  stop: number;
  t1: number;
  target: number;
  stopAtr5: number;
  targetAtr5: number;
  targetKind: "rupee" | "atr" | "zone";
  holdMin: number;
  timeExitMin: number;
  opt: PlanV2Opt | null;
  ok: boolean;
  problems: string[];
  notes: string[];
}

export interface PlanInputV2 {
  opp: Opp;
  entry: number;
  atr5: number;
  /** The nearest strong opposing zone edge the move would run into (null = none within 3 ATR5). */
  opposing: number | null;
  pick: OptionPick | null;
  lot: number;
  tick: number;
  costs: CostModel;
  targetRs: number;
  mode: "net" | "gross";
  lots: number;
  minutesToClose: number;
}

const YEAR_MIN = 870 * 252;
const r2 = (n: number) => Math.round(n * 100) / 100;

export function planV2(x: PlanInputV2): PlanV2 {
  const { opp, entry, atr5: a } = x;
  const d = opp.side === "CE" ? 1 : -1;
  const problems: string[] = [];
  const notes: string[] = [];
  let stop = opp.invalidation;
  let stopDist = d * (entry - stop);
  if (stopDist <= 0) problems.push("Price is already past the invalidation level.");
  else if (stopDist < V2.minStopAtr5 * a) {
    stop = entry - d * V2.minStopAtr5 * a;
    stopDist = V2.minStopAtr5 * a;
    notes.push(`Stop widened to the ${V2.minStopAtr5} ATR5 noise floor.`);
  } else if (stopDist > V2.maxStopAtr5 * a) problems.push(`Stop too wide: ${(stopDist / a).toFixed(2)} ATR5 (limit ${V2.maxStopAtr5}).`);
  const t1 = entry + d * V2.t1Atr5 * a;
  let target = entry + d * V2.t2Atr5 * a;
  let targetKind: PlanV2["targetKind"] = "atr";
  if (x.opposing !== null) {
    const room = d * (x.opposing - entry);
    if (room > 0 && room < V2.t1Atr5 * a) problems.push(`A strong opposing level is only ${(room / a).toFixed(2)} ATR5 away — no room before T1.`);
    else if (room > 0 && room < V2.t2Atr5 * a && room - 0.1 * a > V2.t1Atr5 * a + 0.25 * a) {
      target = x.opposing - d * 0.1 * a;
      targetKind = "zone";
    }
  }
  const holdFor = (dist: number) => Math.max(5, Math.min(V2.timeExitMin, Math.round((12 * dist) / a)));
  let opt: PlanV2Opt | null = null;
  const o = x.pick?.chosen ?? null;
  if (o && o.ask !== null && o.bid !== null && o.ivPct !== null && x.pick?.T && x.pick.F) {
    const qty = x.lot * Math.max(1, Math.round(x.lots));
    const sigma = o.ivPct / 100;
    const T = x.pick.T;
    const basis = x.pick.F - entry;
    const h = (o.spreadPct ?? 0) / 200;
    const slip = x.costs.slipTicks * x.tick;
    const buy = o.ask + slip;
    const call = opp.side === "CE";
    const bidAt = (F: number, mins: number) => Math.max(x.tick, b76(F + basis, o.strike, Math.max(1e-6, T - mins / YEAR_MIN), sigma, call) * (1 - h));
    // Where the trader's rupee target sits on the future (if it is reachable at all).
    const want = x.targetRs * Math.max(1, Math.round(x.lots));
    const bidNeeded = x.mode === "net" ? sellForNet(buy, qty, want, x.costs) + slip : o.ask + want / qty;
    const rupeeLevel = futuresFor(bidNeeded / (1 - h), opp.side, o.strike, Math.max(1e-6, T - holdFor(2 * a) / YEAR_MIN), sigma, basis, entry);
    const rupeeAtr5 = rupeeLevel === null ? null : Math.abs(rupeeLevel - entry) / a;
    if (rupeeLevel !== null && d * (rupeeLevel - target) < 0 && d * (rupeeLevel - t1) > 0.25 * a) {
      target = rupeeLevel;
      targetKind = "rupee";
    } else if (rupeeAtr5 !== null && rupeeAtr5 > V2.t2Atr5) notes.push(`Rs ${x.targetRs.toLocaleString("en-IN")} needs ${rupeeAtr5.toFixed(1)} ATR5 — not realistic for a fast trade; the target is the nearer volatility level.`);
    const hold = holdFor(Math.abs(target - entry));
    const stopPrem = Math.min(bidAt(stop, 0), o.bid);
    const t1Prem = bidAt(t1, hold / 2);
    const targetPrem = bidAt(target, hold);
    const netTarget = netRs(buy, targetPrem - slip, qty, x.costs);
    const maxLoss = Math.max(0, -netRs(buy, Math.max(0, stopPrem - slip), qty, x.costs));
    opt = {
      label: o.label,
      qty,
      buy: r2(buy),
      stopPrem: r2(stopPrem),
      t1Prem: r2(t1Prem),
      targetPrem: r2(targetPrem),
      netT1: Math.round(netRs(buy, t1Prem - slip, qty, x.costs)),
      netTarget: Math.round(netTarget),
      grossTarget: Math.round((targetPrem - o.ask) * qty),
      maxLoss: Math.round(maxLoss),
      rr: maxLoss > 0 ? Math.round((netTarget / maxLoss) * 100) / 100 : NaN,
      rupeeAtr5: rupeeAtr5 === null ? null : Math.round(rupeeAtr5 * 10) / 10,
    };
    if (!(opt.rr >= V2.minRr)) problems.push(`Reward : risk after costs ${Number.isFinite(opt.rr) ? opt.rr : "—"} : 1 (needs ${V2.minRr}).`);
  }
  const targetAtr5 = Math.abs(target - entry) / a;
  return {
    entry: r2(entry),
    stop: r2(stop),
    t1: r2(t1),
    target: r2(target),
    stopAtr5: Math.round((stopDist / a) * 100) / 100,
    targetAtr5: Math.round(targetAtr5 * 100) / 100,
    targetKind,
    holdMin: holdFor(Math.abs(target - entry)),
    timeExitMin: Math.max(0, Math.min(V2.timeExitMin, x.minutesToClose - 15)),
    opt,
    ok: problems.length === 0,
    problems,
    notes,
  };
}
