// Ai Happy's own signal audit: every call it recorded (HAPPY-<symbol>), from
// the permanent server ledger first and the live log for what is still
// running -- read-only, nothing here can change or erase a record. Each row
// carries what the signal was (strategy, timeframe, regime, data time, tested
// win rate, futures and premium levels) and how it ended. All Ai Happy calls
// are PAPER calls: recorded and scored, never executed trades.

import type { TradeLogEntry } from "../tradeLogCore";
import type { ArchivedEntry } from "./performance";
import { rupeesFor } from "../aiEdgeEngine";
import { EST_COST_RS } from "../pageReport";
import { verifiedEntryIds } from "../dedupeTradeLog";
import { isPricedExit } from "../strategy/liveMonitor";
import { spreadPct } from "../strategy/quotes";

export type Outcome = "ACTIVE" | "SL HIT" | "T1 → COST" | "T2 → T1 STOP" | "T3 HIT" | "DAY END" | "CLOSED BY HAND" | "DATA INCOMPLETE";
type Sym = "CRUDEOIL" | "NATURALGAS";

export interface SignalRow {
  id: string;
  key: string;
  sym: Sym;
  side: "CE" | "PE";
  kind: "CALL" | "PUT";
  openedAt: number;
  closedAt: number | null;
  strategy: string;
  tf: string;
  regime: string | null;
  testedWinPct: number | null;
  dataAt: number | null;
  strike: number;
  entry: number;
  stop: number;
  targets: [number, number, number];
  targetsHit: [boolean, boolean, boolean];
  underlying: number | null;
  stopU: number | null;
  targetsU: [number, number, number] | null;
  outcome: Outcome;
  /** One lot, after estimated charges; null while running or when the exit had no real price. */
  netRs: number | null;
  exitPrice: number | null;
  /** Closed with no real exit premium (a day-end close with no quote, an expired strike swept): left out of every score. */
  unknownExit: boolean;
  /** Quotes kept with the call: spread at entry (%), and the real entry premium against the backtest model's. */
  spreadIn: number | null;
  modelIn: number | null;
  paper: boolean;
  archived: boolean;
}

const OUTCOME: Record<TradeLogEntry["status"], Outcome> = {
  running: "ACTIVE",
  sl_hit: "SL HIT",
  stopped_breakeven: "T1 → COST",
  stopped_after_t1: "T2 → T1 STOP",
  target3_hit: "T3 HIT",
  closed_eod: "DAY END",
  closed_manual: "CLOSED BY HAND",
  // An excluded candle minute in the call's life: no result (not scored: no exit price, so netRs stays null).
  data_unknown: "DATA INCOMPLETE",
};

const tfLabel = (m: number) => (m >= 60 ? `${m / 60}h` : `${m}m`);

function rowOf(key: string, sym: Sym, e: TradeLogEntry, archived: boolean): SignalRow {
  const s = e.signal;
  const tfMin = s?.tf ?? Number(/^(\d+)m$/.exec(e.meta?.confirmingTimeframes?.[0] ?? "")?.[1] ?? NaN);
  return {
    id: e.id,
    key,
    sym,
    side: e.optSide,
    kind: e.optSide === "CE" ? "CALL" : "PUT",
    openedAt: e.openedAt,
    closedAt: e.closedAt,
    strategy: s?.strategy ?? e.meta?.label?.replace(/^Ai Happy · /, "") ?? "Ai Happy",
    tf: Number.isFinite(tfMin) ? tfLabel(tfMin) : "—",
    regime: s?.regime ?? null,
    testedWinPct: s?.testedWinPct ?? null,
    dataAt: s?.dataAt ?? null,
    strike: e.strike,
    entry: e.entry,
    stop: e.stop,
    targets: e.targets,
    targetsHit: e.targetsHit,
    underlying: s?.underlying ?? null,
    stopU: s?.stopU ?? null,
    targetsU: s?.targetsU ?? null,
    outcome: OUTCOME[e.status] ?? "ACTIVE",
    netRs: e.closed && isPricedExit(e) ? Math.round(rupeesFor(e, sym) - EST_COST_RS[sym]) : null,
    exitPrice: e.exitPrice ?? null,
    unknownExit: e.closed && !isPricedExit(e),
    spreadIn: spreadPct(s?.quoteIn?.bid, s?.quoteIn?.ask),
    modelIn: s?.quoteIn?.modelPremium ?? null,
    paper: e.practice !== false,
    archived,
  };
}

/** Every Ai Happy call entry once: archived rows win over the live log for the same id. */
export function happyEntries(archived: ArchivedEntry[], logs: Record<string, TradeLogEntry[] | undefined>): { key: string; sym: Sym; e: TradeLogEntry; archived: boolean }[] {
  const out: { key: string; sym: Sym; e: TradeLogEntry; archived: boolean }[] = [];
  for (const sym of ["CRUDEOIL", "NATURALGAS"] as const) {
    const key = `HAPPY-${sym}`;
    const m = new Map<string, { e: TradeLogEntry; archived: boolean }>();
    for (const r of archived) if (r.k === key) m.set(r.e.id, { e: r.e, archived: true });
    for (const e of logs[key] ?? []) if (!m.get(e.id)?.archived) m.set(e.id, { e, archived: false });
    const list = [...m.values()];
    const keep = verifiedEntryIds(list.map((x) => x.e));
    for (const x of list) if (keep.has(x.e.id)) out.push({ key, sym, e: x.e, archived: x.archived });
  }
  return out.sort((a, b) => b.e.openedAt - a.e.openedAt);
}

/** Every Ai Happy call once, newest first. */
export function happySignals(archived: ArchivedEntry[], logs: Record<string, TradeLogEntry[] | undefined>): SignalRow[] {
  return happyEntries(archived, logs).map((x) => rowOf(x.key, x.sym, x.e, x.archived));
}

export interface SideScore {
  signals: number;
  closed: number;
  /** Closed with no real exit price: not scored. */
  unknown: number;
  wins: number;
  winPct: number | null;
  netRs: number;
}

/** CALL and PUT scored separately (a win = money made after charges). */
export function sideScores(rows: SignalRow[]): Record<"CALL" | "PUT", SideScore> {
  const score = (kind: "CALL" | "PUT"): SideScore => {
    const all = rows.filter((r) => r.kind === kind);
    const closed = all.filter((r) => r.netRs !== null);
    const wins = closed.filter((r) => r.netRs! > 0).length;
    return { signals: all.length, closed: closed.length, unknown: all.filter((r) => r.unknownExit).length, wins, winPct: closed.length ? Math.round((wins / closed.length) * 100) : null, netRs: closed.reduce((a, r) => a + r.netRs!, 0) };
  };
  return { CALL: score("CALL"), PUT: score("PUT") };
}
