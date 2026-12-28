// AI-BEST signal history (kept on this device under its own key, never in Ai Happy's trade logs). Every TRIGGERED
// signal is recorded once with its plan. Its PAPER outcome is replayed from the 1-minute futures path: a stop when
// the future touches the invalidation, the target when it touches the target level (both in one candle = stop), else
// the time exit at that candle's close, re-priced by Black-76 at the entry's implied volatility. Paper and modelled
// -- not broker fills. The day's count, loss, open markets and last stops feed the risk manager.

import { b76 } from "../strategy/black76";
import type { CostModel } from "../strategy/costs";
import type { Bar } from "../strategy/series";
import type { BestView } from "./engine";
import type { BestSym, SetupId, Side } from "./kit";
import type { EngineId, OppId } from "../aiBestV2/kit";
import { istDay } from "./levels";
import type { DayState } from "./risk";
import { netRs } from "./target";
import type { Candle } from "../../types";

export type SignalStatus = "open" | "target" | "stop" | "time" | "breakeven" | "unknown";
export interface BestSignal {
  id: string;
  sym: BestSym;
  side: Side;
  setup: SetupId | OppId;
  /** Present on AI-BEST V2 paper signals (their own risk book; stop moves to the entry once T1 is touched). */
  v2?: { engine: EngineId; id: OppId; label: string };
  tf: number;
  at: number;
  score: number;
  option: string;
  strike: number;
  expiry: string;
  fut: number;
  futStop: number;
  futT1: number;
  futTarget: number;
  buy: number;
  target: number;
  stop: number;
  qty: number;
  netTargetRs: number;
  maxLossRs: number;
  timeExitAt: number;
  /** Re-pricing inputs: implied volatility (fraction), trading years at entry, basis, half-spread, slippage. */
  sigma: number;
  T: number;
  basis: number;
  half: number;
  slip: number;
  costs: CostModel;
  validated: boolean;
  status: SignalStatus;
  exitAt?: number;
  exitFut?: number;
  pnlRs?: number;
}

export const signalId = (v: { sym: BestSym; side: Side; setup: SetupId; tf: number; at: number }) => `${v.sym}|${v.setup}|${v.side}|${v.tf}|${v.at}`;

/** The record for a TRIGGERED view (null for anything else). */
export function signalOf(v: BestView, validated: boolean, costs: CostModel, slip: number): BestSignal | null {
  const d = v.decision;
  const o = v.option?.chosen;
  if (v.verdict !== "TRIGGERED" || !d || !d.plan || !o || v.price === null || v.option?.T == null || v.option.F == null || o.ivPct === null || d.setup.triggerAt === null) return null;
  const p = d.plan;
  return {
    id: signalId({ sym: v.sym, side: d.setup.side, setup: d.setup.id, tf: d.setup.tf, at: d.setup.triggerAt }),
    sym: v.sym,
    side: d.setup.side,
    setup: d.setup.id,
    tf: d.setup.tf,
    at: d.setup.triggerAt,
    score: d.score.total,
    option: o.label,
    strike: o.strike,
    expiry: v.option.expiry ?? "",
    fut: v.price,
    futStop: p.futStop,
    futT1: p.futT1,
    futTarget: p.futTarget,
    buy: p.buy,
    target: p.target,
    stop: p.stop,
    qty: p.qty,
    netTargetRs: p.netRs,
    maxLossRs: p.maxLossRs,
    timeExitAt: v.now + p.timeExitMin * 60_000,
    sigma: o.ivPct / 100,
    T: v.option.T,
    basis: v.option.F - v.price,
    half: (o.spreadPct ?? 0) / 200,
    slip,
    costs,
    validated,
    status: "open",
  };
}

/** Minutes the server excluded as malformed Upstox rows (from the candles' marks): a signal whose open life passes
 *  one before any exit could have been stopped or filled there, so its outcome is "unknown" -- never guessed. */
export interface ExcludedSpan {
  first: number;
  last: number;
}
/** The excluded spans of a candle list (Candle.rowCheck). */
export const excludedSpans = (c: readonly Candle[] | undefined): ExcludedSpan[] => (c ?? []).flatMap((x) => (x.rowCheck ? [{ first: x.rowCheck.first, last: x.rowCheck.last }] : []));
/** True when bar `t` comes after an excluded minute inside the signal's open life (from `at`). */
export const passedExcluded = (spans: readonly ExcludedSpan[], at: number, t: number) => spans.some((g) => g.last >= at && t > Math.max(g.first, at));

/** Replays an open signal over 1-minute futures candles (started at or after its trigger). */
export function resolveSignal(s: BestSignal, bars1: Bar[], now: number, excluded: readonly ExcludedSpan[] = []): BestSignal {
  if (s.status !== "open") return s;
  const d = s.side === "CE" ? 1 : -1;
  const price = (F: number, at: number) => {
    const T = Math.max(1e-6, s.T - (at - s.at) / 60_000 / 870 / 252);
    const bid = b76(F + s.basis, s.strike, T, s.sigma, s.side === "CE") * (1 - s.half);
    return Math.round(netRs(s.buy, Math.max(0, bid - s.slip), s.qty, s.costs));
  };
  let seen = false;
  for (const b of bars1) {
    if (b.t < s.at) continue;
    seen = true;
    if (passedExcluded(excluded, s.at, b.t)) return { ...s, status: "unknown" };
    const end = b.t + 60_000;
    if (d * ((d === 1 ? b.l : b.h) - s.futStop) <= 0) return { ...s, status: "stop", exitAt: end, exitFut: s.futStop, pnlRs: -s.maxLossRs };
    if (d * ((d === 1 ? b.h : b.l) - s.futTarget) >= 0) return { ...s, status: "target", exitAt: end, exitFut: s.futTarget, pnlRs: s.netTargetRs };
    if (end >= s.timeExitAt) return { ...s, status: "time", exitAt: end, exitFut: b.c, pnlRs: price(b.c, end) };
  }
  // The candles no longer reach back to it (the feed keeps two sessions): the outcome is unknown, never guessed.
  if (!seen && bars1.length && bars1[0].t > s.at) return { ...s, status: "unknown" };
  if (now > s.timeExitAt + 24 * 3600_000) return { ...s, status: "unknown" };
  return s;
}

/** Today's AI-BEST risk state from the history (both markets). */
export function dayStateOf(list: BestSignal[], now: number): DayState {
  const today = list.filter((s) => istDay(s.at) === istDay(now));
  const pnl = today.reduce((x, s) => x + (s.pnlRs ?? 0), 0);
  const lastStop: DayState["lastStop"] = {};
  for (const s of today) if (s.status === "stop" && s.exitAt !== undefined) lastStop[s.sym] = Math.max(lastStop[s.sym] ?? 0, s.exitAt);
  return { trades: today.length, lossRs: Math.max(0, -pnl), open: [...new Set(list.filter((s) => s.status === "open").map((s) => s.sym))], lastStop };
}

/** Paper totals for the history panel. */
export function historyStats(list: BestSignal[]) {
  const done = list.filter((s) => s.status === "target" || s.status === "stop" || s.status === "time" || s.status === "breakeven");
  const wins = done.filter((s) => (s.pnlRs ?? 0) > 0).length;
  return { n: list.length, done: done.length, wins, pnlRs: done.reduce((x, s) => x + (s.pnlRs ?? 0), 0), open: list.filter((s) => s.status === "open").length, unknown: list.filter((s) => s.status === "unknown").length };
}
