// Live paper-trading validation of each approved strategy: its recorded Ai
// Happy calls (live option prices, costs taken off as the backtest charged
// them) against what the backtest found. Rules, fixed in advance:
//   * under 20 closed calls  -> PROVING (too few to judge);
//   * 20+ closed calls and a live profit factor under 0.8, or a live drawdown
//     over 1.5x the tested worst -> SUSPENDED: no new calls, with the reason;
//   * 30+ closed calls, money made -> HOLDING UP LIVE.
// A suspended strategy is never swapped for another, unvalidated one. The
// server (src/happyCron.ts) and the page use this same function on the same
// log, so they agree.

import type { TradeLogEntry } from "../tradeLogCore";
import { exitPriceFor } from "../tradeLogPnl";
import { LOT_SIZE, roundTripRs } from "./costs";
import type { ValidatedConfig } from "./validated";

export const MIN_LIVE_FOR_VERDICT = 20;
export const PROVEN_AFTER = 30;
export const SUSPEND_PF = 0.8;
export const SUSPEND_DD_MULT = 1.5;

/** The id a call carries for the exact setting it came from. */
export const configTag = (c: Pick<ValidatedConfig, "id" | "tf" | "stopAtr" | "targetR">) => `${c.id}|${c.tf}|${c.stopAtr}|${c.targetR}`;

export interface LiveRecord {
  tag: string;
  calls: number;
  closed: number;
  wins: number;
  winPct: number | null;
  netRs: number;
  /** Net rupees per closed call. */
  expRs: number | null;
  pf: number | null;
  maxDD: number;
  status: "proving" | "holding" | "suspended";
  reason: string;
}

/** Net rupees of one closed call, one lot: live premiums, spread and charges as tested. */
export function liveNetRs(e: TradeLogEntry, sym: "CRUDEOIL" | "NATURALGAS"): number {
  const exit = exitPriceFor(e);
  return Math.round((exit - e.entry) * LOT_SIZE[sym] - roundTripRs(e.entry, exit, sym));
}

export function liveMonitor(c: ValidatedConfig, log: TradeLogEntry[] | undefined): LiveRecord {
  const tag = configTag(c);
  const mine = (log ?? []).filter((e) => e.signal?.config === tag).sort((a, b) => (a.closedAt ?? a.openedAt) - (b.closedAt ?? b.openedAt));
  const closed = mine.filter((e) => e.closed);
  const nets = closed.map((e) => liveNetRs(e, c.sym));
  const wins = nets.filter((n) => n > 0).length;
  const won = nets.filter((n) => n > 0).reduce((a, n) => a + n, 0);
  const lost = -nets.filter((n) => n < 0).reduce((a, n) => a + n, 0);
  let eq = 0;
  let peak = 0;
  let dd = 0;
  for (const n of nets) {
    eq += n;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
  }
  const netRs = nets.reduce((a, n) => a + n, 0);
  const pf = lost > 0 ? Math.round((won / lost) * 100) / 100 : null;
  const t = c.outOfSample;
  const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;
  let status: LiveRecord["status"] = "proving";
  let reason = `${closed.length} of ${MIN_LIVE_FOR_VERDICT} closed live calls needed before judging (tested: profit factor ${t.pf}, ${rs(t.avgRs)} a call)`;
  if (closed.length >= MIN_LIVE_FOR_VERDICT) {
    if (pf !== null && pf < SUSPEND_PF) {
      status = "suspended";
      reason = `live profit factor ${pf} after ${closed.length} calls (tested ${t.pf}) — below ${SUSPEND_PF}`;
    } else if (dd > SUSPEND_DD_MULT * t.maxDD) {
      status = "suspended";
      reason = `live drawdown ${rs(dd)} is over ${SUSPEND_DD_MULT}× the tested worst ${rs(t.maxDD)}`;
    } else if (closed.length >= PROVEN_AFTER && netRs > 0) {
      status = "holding";
      reason = `holding up live: ${closed.length} calls, profit factor ${pf ?? "—"}, ${rs(netRs / closed.length)} a call (tested ${t.pf}, ${rs(t.avgRs)})`;
    } else reason = `${closed.length} closed live calls, profit factor ${pf ?? "—"} — still proving (${PROVEN_AFTER} needed)`;
  }
  return { tag, calls: mine.length, closed: closed.length, wins, winPct: closed.length ? Math.round((wins / closed.length) * 100) : null, netRs, expRs: closed.length ? Math.round(netRs / closed.length) : null, pf, maxDD: Math.round(dd), status, reason };
}
