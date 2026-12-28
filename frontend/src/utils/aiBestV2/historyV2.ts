// AI-BEST V2 paper signals in AI-BEST's own history (this phone only), in their own risk book. Recorded once per
// opportunity (engine, setup, side, timeframe, confirmation time); replayed on the 1-minute future exactly as the
// backtest manages them: the stop, moved to the entry once T1 is touched; the final target; the time exit. Stop
// and target in the same candle count as the stop. Premiums by Black-76 at the entry's implied volatility.

import { b76 } from "../strategy/black76";
import type { CostModel } from "../strategy/costs";
import type { Bar } from "../strategy/series";
import type { BestSignal } from "../aiBest/history";
import type { DayState } from "../aiBest/risk";
import { dayStateOf, type ExcludedSpan, passedExcluded } from "../aiBest/history";
import { netRs } from "../aiBest/target";
import { OPP_LABEL } from "./kit";
import type { V2View } from "./engineV2";

export const v2Id = (x: { sym: string; engine: string; id: string; side: string; tf: number; at: number }) => `v2|${x.sym}|${x.engine}|${x.id}|${x.side}|${x.tf}|${x.at}`;

/** The record for an EXECUTABLE V2 paper signal (null otherwise). */
export function signalV2Of(v: V2View, validated: boolean, costs: CostModel, slip: number): BestSignal | null {
  const c = v.combined;
  const o = c?.pick?.chosen;
  const p = c?.plan;
  if (!c || !c.exec.executable || !o || !p?.opt || c.opp.confirmedAt === null || !c.pick?.T || !c.pick.F || o.ivPct === null || v.price === null) return null;
  const at = c.opp.confirmedAt;
  return {
    id: v2Id({ sym: v.sym, engine: c.opp.engine, id: c.opp.id, side: c.opp.side, tf: c.opp.tf, at }),
    sym: v.sym,
    side: c.opp.side,
    setup: c.opp.id,
    v2: { engine: c.opp.engine, id: c.opp.id, label: OPP_LABEL[c.opp.id] },
    tf: c.opp.tf,
    at,
    score: c.score.opportunity,
    option: o.label,
    strike: o.strike,
    expiry: c.pick.expiry ?? "",
    fut: p.entry,
    futStop: p.stop,
    futT1: p.t1,
    futTarget: p.target,
    buy: p.opt.buy,
    target: p.opt.targetPrem,
    stop: p.opt.stopPrem,
    qty: p.opt.qty,
    netTargetRs: p.opt.netTarget,
    maxLossRs: p.opt.maxLoss,
    timeExitAt: v.now + p.timeExitMin * 60_000,
    sigma: o.ivPct / 100,
    T: c.pick.T,
    basis: c.pick.F - p.entry,
    half: (o.spreadPct ?? 0) / 200,
    slip,
    costs,
    validated,
    status: "open",
  };
}

/** Replays an open V2 signal on 1-minute futures candles that started at or after it. */
export function resolveV2(s: BestSignal, bars1: Bar[], now: number, excluded: readonly ExcludedSpan[] = []): BestSignal {
  if (s.status !== "open") return s;
  const d = s.side === "CE" ? 1 : -1;
  const pnl = (F: number, at: number) => {
    const T = Math.max(1e-6, s.T - (at - s.at) / 60_000 / 870 / 252);
    const bid = b76(F + s.basis, s.strike, T, s.sigma, s.side === "CE") * (1 - s.half);
    return Math.round(netRs(s.buy, Math.max(0, bid - s.slip), s.qty, s.costs));
  };
  let stop = s.futStop;
  let t1 = false;
  let seen = false;
  for (const b of bars1) {
    if (b.t < s.at) continue;
    seen = true;
    if (passedExcluded(excluded, s.at, b.t)) return { ...s, status: "unknown" };
    const end = b.t + 60_000;
    if (d * ((d === 1 ? b.l : b.h) - stop) <= 0) return { ...s, status: t1 ? "breakeven" : "stop", exitAt: end, exitFut: stop, pnlRs: pnl(stop, end) };
    if (d * ((d === 1 ? b.h : b.l) - s.futTarget) >= 0) return { ...s, status: "target", exitAt: end, exitFut: s.futTarget, pnlRs: pnl(s.futTarget, end) };
    if (!t1 && d * ((d === 1 ? b.h : b.l) - s.futT1) >= 0) {
      t1 = true;
      stop = s.fut;
    }
    if (end >= s.timeExitAt) return { ...s, status: "time", exitAt: end, exitFut: b.c, pnlRs: pnl(b.c, end) };
  }
  if (!seen && bars1.length && bars1[0].t > s.at) return { ...s, status: "unknown" };
  if (now > s.timeExitAt + 24 * 3600_000) return { ...s, status: "unknown" };
  return s;
}

/** Each book's day: the existing engine's signals and V2's never share limits. */
export const dayOf = (list: BestSignal[], now: number, v2: boolean): DayState => dayStateOf(list.filter((s) => !!s.v2 === v2), now);
