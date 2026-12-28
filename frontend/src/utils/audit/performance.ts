// The AI STRATEGY PERFORMANCE AUDIT: every live (paper) call any page made,
// scored one way for all of them. The permanent server ledger comes first
// (closed calls exactly as they closed, never edited); the live trade logs
// add the calls still running and anything closed but not yet archived.
//
// A WIN is a call that made money after estimated charges -- nothing else.
// Day-end and by-hand exits count with whatever they made (the pages' own
// reports leave them out of the win rate, which flatters it).

import { outcomeUnknown, type TradeLogEntry } from "../tradeLogCore";
import { pageOfKey } from "../callMarks";
import { rupeesFor, symbolForKey } from "../aiEdgeEngine";
import { EST_COST_RS } from "../pageReport";
import { isPricedExit } from "../strategy/liveMonitor";
import { verifiedEntryIds } from "../dedupeTradeLog";

export type AuditSym = "CRUDEOIL" | "NATURALGAS";
// "incomplete": closed with an unknown result (data_unknown: an excluded candle minute in its life) -- neither a win,
// a loss nor a day-end close, and never scored.
export type AuditState = "active" | "target" | "stop" | "other" | "incomplete";

export interface AuditCall {
  key: string;
  id: string;
  page: string;
  sym: AuditSym;
  /** Timeframe from the log key ("15m"), or "—" when the page has one fixed timeframe. */
  tf: string;
  side: "CE" | "PE";
  openedAt: number;
  closedAt: number | null;
  state: AuditState;
  /** Rupees for one lot after estimated charges; null while running. */
  netRs: number | null;
  /** Archived in the permanent ledger. */
  archived: boolean;
}

/** A ledger row already turned into a trade-log entry (Trade Card calls via their option plan). */
export interface ArchivedEntry {
  k: string;
  e: TradeLogEntry;
}

const stateOf = (e: TradeLogEntry): AuditState =>
  !e.closed ? "active" : outcomeUnknown(e) ? "incomplete" : e.status === "target3_hit" || e.status === "stopped_after_t1" ? "target" : e.status === "sl_hit" ? "stop" : "other";

function tfOf(key: string): string {
  const last = key.split("-").pop() ?? "";
  if (/^\d+$/.test(last)) return Number(last) >= 60 ? `${Number(last) / 60}h` : `${last}m`;
  if (last === "1D" || last === "D") return "1D";
  return "—";
}

/** Every call once: archived rows win over the live logs for the same key and id. */
export function collectCalls(archived: ArchivedEntry[], logs: Record<string, TradeLogEntry[]>): AuditCall[] {
  const byKey = new Map<string, Map<string, { e: TradeLogEntry; archived: boolean }>>();
  const put = (k: string, e: TradeLogEntry, isArchived: boolean) => {
    let m = byKey.get(k);
    if (!m) byKey.set(k, (m = new Map()));
    const have = m.get(e.id);
    if (!have || (isArchived && !have.archived)) m.set(e.id, { e, archived: isArchived });
  };
  for (const r of archived) put(r.k, r.e, true);
  for (const [k, list] of Object.entries(logs)) for (const e of list ?? []) put(k, e, false);

  const out: AuditCall[] = [];
  for (const [key, m] of byKey) {
    const sym = symbolForKey(key);
    const who = pageOfKey(key);
    if (!sym || !who) continue;
    const list = [...m.values()];
    const keep = verifiedEntryIds(list.map((x) => x.e));
    for (const { e, archived: a } of list) {
      if (!keep.has(e.id)) continue;
      const state = stateOf(e);
      out.push({
        key,
        id: e.id,
        page: who.page,
        sym,
        tf: tfOf(key),
        side: e.optSide,
        openedAt: e.openedAt,
        closedAt: e.closedAt,
        state,
        // Ai Happy calls closed with no real exit price are left out of the scores (reality audit fix 7);
        // other pages keep their own booking. A call of any page closed with an unknown result (data_unknown: an
        // excluded candle minute in its life) has no result at all: left out, never booked at breakeven.
        netRs: state === "active" || outcomeUnknown(e) || (key.startsWith("HAPPY-") && !isPricedExit(e)) ? null : rupeesFor(e, sym) - EST_COST_RS[sym],
        archived: a,
      });
    }
  }
  return out.sort((a, b) => a.openedAt - b.openedAt);
}

export interface AuditStats {
  calls: number;
  active: number;
  target: number;
  stop: number;
  other: number;
  closed: number;
  /** Closed with no real exit price (Ai Happy only): not scored. */
  unknown: number;
  /** Of those, closed with an unknown result (data_unknown): not scored on any page. */
  incomplete: number;
  wins: number;
  /** Wins out of closed calls, % (null with nothing closed). */
  winPct: number | null;
  netRs: number;
  avgRs: number | null;
  /** Average winning / losing call. */
  avgWin: number | null;
  avgLoss: number | null;
  worstRs: number | null;
  maxLossStreak: number;
}

export function statsOf(calls: AuditCall[]): AuditStats {
  const closed = calls.filter((c) => c.netRs !== null).sort((a, b) => (a.closedAt ?? a.openedAt) - (b.closedAt ?? b.openedAt));
  const wins = closed.filter((c) => c.netRs! > 0);
  const losses = closed.filter((c) => c.netRs! <= 0);
  const net = closed.reduce((s, c) => s + c.netRs!, 0);
  let streak = 0;
  let maxStreak = 0;
  for (const c of closed) {
    streak = c.netRs! > 0 ? 0 : streak + 1;
    maxStreak = Math.max(maxStreak, streak);
  }
  const avg = (xs: AuditCall[]) => (xs.length ? Math.round(xs.reduce((s, c) => s + c.netRs!, 0) / xs.length) : null);
  return {
    calls: calls.length,
    active: calls.filter((c) => c.state === "active").length,
    target: calls.filter((c) => c.state === "target").length,
    stop: calls.filter((c) => c.state === "stop").length,
    other: calls.filter((c) => c.state === "other").length,
    closed: closed.length,
    unknown: calls.filter((c) => c.state !== "active" && c.netRs === null).length,
    incomplete: calls.filter((c) => c.state === "incomplete").length,
    wins: wins.length,
    winPct: closed.length ? Math.round((wins.length / closed.length) * 100) : null,
    netRs: Math.round(net),
    avgRs: avg(closed),
    avgWin: avg(wins),
    avgLoss: avg(losses),
    worstRs: closed.length ? Math.min(...closed.map((c) => c.netRs!)) : null,
    maxLossStreak: maxStreak,
  };
}

/** Rows of a breakdown, biggest first. */
export function breakdown(calls: AuditCall[], label: (c: AuditCall) => string): [string, AuditStats][] {
  const m = new Map<string, AuditCall[]>();
  for (const c of calls) {
    const k = label(c);
    const l = m.get(k);
    if (l) l.push(c);
    else m.set(k, [c]);
  }
  return [...m.entries()].map(([k, v]) => [k, statsOf(v)] as [string, AuditStats]).sort((a, b) => b[1].calls - a[1].calls || a[0].localeCompare(b[0]));
}

/** Calls opened within the last `days` days (null = all). */
export const within = (calls: AuditCall[], days: number | null, now: number) => (days === null ? calls : calls.filter((c) => c.openedAt >= now - days * 86_400_000));
