// Live paper-trading validation of each approved strategy: its recorded Ai
// Happy calls (live option prices, costs taken off as the backtest charged
// them) against what the backtest found. Rules, fixed in advance:
//   * a call whose exit has no real price (a day-end close with no quote, an
//     expired strike swept) is left out and counted as "unknown" -- never
//     booked at its entry price (reality audit, 23 Dec 2026, fix 7);
//   * under 20 closed calls -> PROVING (too few to judge);
//   * from 20 calls: SUSPENDED once the live net falls below, or the drawdown
//     rises above, the bounds the setting carries (validated.ts `monitor`),
//     calibrated by bootstrap so a strategy exactly as good as its test is
//     wrongly suspended within 200 calls only about 5% of the time (fix 3). A
//     setting without bounds keeps the older rule (profit factor under 0.8, or
//     drawdown over 1.5x the tested worst);
//   * 30+ closed calls, money made -> HOLDING UP LIVE.
// A suspension holds (no new call is made after it), and a suspended strategy
// is never swapped for another, unvalidated one. The server (src/happyCron.ts)
// and the page use this same function on the same log, so they agree.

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
  /** Closed calls with a real exit price -- the ones judged. */
  closed: number;
  /** Closed calls with no real exit price: left out of every number. */
  unknown: number;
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

/** A closed call whose exit premium was really seen (not a day-end close without a quote, not a manual sweep). */
export function isPricedExit(e: TradeLogEntry): boolean {
  return e.closed && typeof e.exitPrice === "number" && Number.isFinite(e.exitPrice) && e.exitPrice > 0 && e.status !== "closed_manual";
}

/** Net rupees of one closed call, one lot: live premiums, spread and charges as tested. */
export function liveNetRs(e: TradeLogEntry, sym: "CRUDEOIL" | "NATURALGAS"): number {
  const exit = exitPriceFor(e);
  return Math.round((exit - e.entry) * LOT_SIZE[sym] - roundTripRs(e.entry, exit, sym));
}

/** A bound at `k` closed calls: linear between the grid's counts, the first / last value outside them. */
export function boundAt(n: number[], v: number[], k: number): number {
  if (k <= n[0]) return v[0];
  for (let i = 1; i < n.length; i++) if (k <= n[i]) return v[i - 1] + ((k - n[i - 1]) / (n[i] - n[i - 1])) * (v[i] - v[i - 1]);
  return v[v.length - 1];
}

export function liveMonitor(c: ValidatedConfig, log: TradeLogEntry[] | undefined): LiveRecord {
  const tag = configTag(c);
  const mine = (log ?? []).filter((e) => e.signal?.config === tag).sort((a, b) => (a.closedAt ?? a.openedAt) - (b.closedAt ?? b.openedAt));
  const closedAll = mine.filter((e) => e.closed);
  const priced = closedAll.filter(isPricedExit);
  const unknown = closedAll.length - priced.length;
  const nets = priced.map((e) => liveNetRs(e, c.sym));
  const wins = nets.filter((n) => n > 0).length;
  const won = nets.filter((n) => n > 0).reduce((a, n) => a + n, 0);
  const lost = -nets.filter((n) => n < 0).reduce((a, n) => a + n, 0);
  const m = c.monitor;
  let eq = 0;
  let peak = 0;
  let dd = 0;
  let hit: { k: number; what: "net" | "dd"; value: number; bound: number } | null = null;
  nets.forEach((n, i) => {
    eq += n;
    peak = Math.max(peak, eq);
    dd = Math.max(dd, peak - eq);
    const k = i + 1;
    // The first crossing from the 20th call on suspends -- and holds (nothing new is called after it).
    if (m && !hit && k >= MIN_LIVE_FOR_VERDICT) {
      const floor = boundAt(m.n, m.minNet, k);
      const cap = boundAt(m.n, m.maxDD, k);
      if (eq < floor) hit = { k, what: "net", value: eq, bound: floor };
      else if (dd > cap) hit = { k, what: "dd", value: dd, bound: cap };
    }
  });
  const netRs = nets.reduce((a, n) => a + n, 0);
  const pf = lost > 0 ? Math.round((won / lost) * 100) / 100 : null;
  const t = c.outOfSample;
  const rs = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
  const left = unknown ? ` · ${unknown} with no exit price left out` : "";
  const n = priced.length;
  let status: LiveRecord["status"] = "proving";
  let reason = `${n} of ${MIN_LIVE_FOR_VERDICT} closed live calls needed before judging (tested: profit factor ${t.pf}, ${rs(t.avgRs)} a call)${left}`;
  if (n >= MIN_LIVE_FOR_VERDICT) {
    if (m) {
      const h = hit as { k: number; what: "net" | "dd"; value: number; bound: number } | null;
      const fa = Math.round(m.falseAlarm * 100);
      if (h) {
        status = "suspended";
        reason = `${h.what === "net" ? `live net ${rs(h.value)} after ${h.k} calls fell below the ${rs(h.bound)} floor` : `live drawdown ${rs(h.value)} after ${h.k} calls rose above the ${rs(h.bound)} limit`} — a strategy as good as its test crosses it only about ${fa}% of the time in 200 calls${left}`;
      } else if (n >= PROVEN_AFTER && netRs > 0) {
        status = "holding";
        reason = `holding up live: ${n} calls, profit factor ${pf ?? "—"}, ${rs(netRs / n)} a call (tested ${t.pf}, ${rs(t.avgRs)})${left}`;
      } else reason = `${n} closed live calls, net ${rs(netRs)} — inside the range its test allows (floor ${rs(boundAt(m.n, m.minNet, n))} at ${n} calls)${n < PROVEN_AFTER ? `, ${PROVEN_AFTER} needed to call it holding up` : ""}${left}`;
    } else if (pf !== null && pf < SUSPEND_PF) {
      status = "suspended";
      reason = `live profit factor ${pf} after ${n} calls (tested ${t.pf}) — below ${SUSPEND_PF}${left}`;
    } else if (dd > SUSPEND_DD_MULT * t.maxDD) {
      status = "suspended";
      reason = `live drawdown ${rs(dd)} is over ${SUSPEND_DD_MULT}× the tested worst ${rs(t.maxDD)}${left}`;
    } else if (n >= PROVEN_AFTER && netRs > 0) {
      status = "holding";
      reason = `holding up live: ${n} calls, profit factor ${pf ?? "—"}, ${rs(netRs / n)} a call (tested ${t.pf}, ${rs(t.avgRs)})${left}`;
    } else reason = `${n} closed live calls, profit factor ${pf ?? "—"} — still proving (${PROVEN_AFTER} needed)${left}`;
  }
  return { tag, calls: mine.length, closed: n, unknown, wins, winPct: n ? Math.round((wins / n) * 100) : null, netRs, expRs: n ? Math.round(netRs / n) : null, pf, maxDD: Math.round(dd), status, reason };
}
