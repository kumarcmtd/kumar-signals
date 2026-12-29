// AI CALL PERFORMANCE REPORT: every call the app recorded, scored ONLY on recorded evidence.
//
// READ ONLY. Nothing here writes, re-resolves, re-prices or edits a record. It reads what the pages, the server
// trackers and the permanent ledger already wrote, exactly as they wrote it, and says how far each result can be
// trusted. No strategy, threshold, tracker, resolver or recording rule is changed by this report.
//
// SOURCES
//   * The permanent server ledger (GET /api/ledger): every page's calls exactly as they first closed (never edited
//     afterwards), and the Trade Card's calls.
//   * The trade logs synced to this phone: calls still running, and closed ones the ledger has not copied yet. For
//     the same call the ledger's copy wins, and the app's existing duplicate rule (dedupeTradeLog.ts) drops a second
//     copy of one real signal, so nothing is counted twice -- the same merge the Ai Happy audit uses.
//   * The Trade Card log (GET /api/trade-card/log): Ai-Trust's calls, followed on the futures price.
//   * AI-BEST's own signal list, which AI-BEST keeps on THIS phone only (store/aiBestStore.ts, the latest 200).
//
// TWO KINDS OF EVIDENCE, NEVER MIXED
//   * Option premium. The trade-log pages (Ai Happy included) record the option's live last traded price when a call
//     opens and when it closes. Only a call with BOTH prices recorded gets rupees: one lot at those two prices, less
//     the MCX charges of the app's cost model (utils/strategy/costs.ts). No quantity is recorded with these calls, so
//     every rupee figure is for one lot. The bid-ask spread is not in the charges: these are last traded prices, not
//     broker fills.
//   * Futures (reference) price. The Trade Card and AI-BEST decide target and stop on the futures candles. That shows
//     whether a futures LEVEL was hit; it is not the option's money -- the Trade Card estimates its option exit from
//     delta and AI-BEST models it (Black-76) -- so those calls never get rupees here.
//
// RESULTS (exactly one per call)
//   TARGET HIT      closed at its target (Target 3 on the premium-tracked pages; the futures target on the others)
//   STOP LOSS HIT   closed at its original stop
//   PROFIT / LOSS   closed another way (trailing stop after a target, day end, timed exit) with both option prices
//                   recorded: net rupees above zero = PROFIT, otherwise LOSS
//   AMBIGUOUS       stop and target both touched inside one candle, so which came first is unknown. Only the Trade
//                   Card's record can show this (cardRow). The other futures trackers book such a candle as a stop
//                   and keep no candle data, so their stops carry that warning instead.
//   OPEN            still running
//   UNVERIFIED      closed, but the record cannot show the result: no exit premium was recorded (a day-end close
//                   with no quote, a close by hand), an excluded minute of data, or a futures-decided call that ended
//                   without reaching a level
// OPEN, UNVERIFIED and AMBIGUOUS calls are never wins or losses and never in a rupee total.

import type { LedgerRow } from "../../api/client";
import type { BestSignal } from "../aiBest/history";
import { pageOfKey } from "../callMarks";
import { verifiedEntryIds } from "../dedupeTradeLog";
import { chargesRs as mcxChargesRs, DEFAULT_COSTS, LOT_SIZE, type CostModel } from "../strategy/costs";
import type { CardCall } from "../tradeCardLog";
import { symbolOfTradeLogKey, type TradeLogEntry } from "../tradeLogCore";

export type Sym = "CRUDEOIL" | "NATURALGAS";
export const SYMS: readonly Sym[] = ["CRUDEOIL", "NATURALGAS"];
export const SYM_NAME: Record<Sym, string> = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" };

export type CallResult = "TARGET HIT" | "STOP LOSS HIT" | "PROFIT" | "LOSS" | "AMBIGUOUS" | "OPEN" | "UNVERIFIED";
export const RESULTS: readonly CallResult[] = ["TARGET HIT", "STOP LOSS HIT", "PROFIT", "LOSS", "AMBIGUOUS", "OPEN", "UNVERIFIED"];

/** Whose price a level is: the option's premium, or the futures (reference) price. */
export type PriceKind = "premium" | "futures";

/** A plan exactly as recorded (null = the record has no such level). */
export interface Levels {
  unit: PriceKind;
  entry: number | null;
  stop: number | null;
  t1: number | null;
  t2: number | null;
  t3: number | null;
  /** How the record describes these levels. */
  note: string | null;
}

/** Rupees for ONE lot at the recorded entry and exit premiums. */
export interface Money {
  lotSize: number;
  grossRs: number;
  chargesRs: number;
  netRs: number;
}

export interface CallRow {
  /** Unique across sources: source, key / market, record id. */
  uid: string;
  source: "log" | "card" | "aibest";
  /** The page that made the call ("Ai20-20", "Ai Happy", "AI-BEST", ...). */
  page: string;
  route: string | null;
  /** Which of the page's setups, when the record names one. */
  setup: string | null;
  sym: Sym;
  side: "CE" | "PE";
  strike: number | null;
  /** The option's expiry, only when the record kept it (null = not recorded; never guessed). */
  expiry: string | null;
  tf: string;
  /** When the call was made (epoch ms). */
  at: number;
  /** What decided the target or stop. */
  decidedOn: PriceKind;
  plan: Levels;
  /** The record's second plan on the other price, when it has one. */
  alt: Levels | null;
  /** T1 / T2 / T3 touched while open, when the record keeps that (null = not recorded). */
  reached: [boolean, boolean, boolean] | null;
  result: CallResult;
  /** Why it closed, in plain words. */
  reason: string;
  /** What the result rests on, and what it cannot show. */
  evidence: string;
  exitAt: number | null;
  /** The option's recorded live premium at exit (never estimated). */
  exitPremium: number | null;
  /** Futures price at exit and the move in the call's favour, for futures-decided calls. */
  exitFut: number | null;
  futPts: number | null;
  /** Null unless BOTH option prices were recorded. */
  money: Money | null;
  /** Held in the permanent server ledger. */
  archived: boolean;
  /** A practice (paper) call from a setup that has not proven itself. */
  practice: boolean;
}

const EPS = 1e-6;
const finite = (x: unknown): x is number => typeof x === "number" && Number.isFinite(x);
const positive = (x: unknown): x is number => finite(x) && x > 0;
const orNull = (x: unknown): number | null => (finite(x) ? x : null);
const isSide = (x: unknown): x is "CE" | "PE" => x === "CE" || x === "PE";
const isSym = (x: unknown): x is Sym => x === "CRUDEOIL" || x === "NATURALGAS";
const r2 = (n: number) => Math.round(n * 100) / 100;

/** "15m", "1h", "4h" (minutes in, the same style as the other reports). */
export const tfLabel = (min: number): string => (min >= 60 ? `${min / 60}h` : `${min}m`);

function tfOfKey(key: string): string {
  const last = key.split("-").pop() ?? "";
  if (/^\d+$/.test(last)) return tfLabel(Number(last));
  if (last === "1D" || last === "D") return "1D";
  return "—";
}

/** One lot bought at `entry` and sold at `exit` (option premiums), with the MCX charges of the cost model. */
export function moneyOf(sym: Sym, entry: number, exit: number, costs: CostModel = DEFAULT_COSTS): Money {
  const lotSize = LOT_SIZE[sym];
  const grossRs = Math.round((exit - entry) * lotSize);
  const chargesRs = Math.round(mcxChargesRs(entry, exit, sym, costs));
  return { lotSize, grossRs, chargesRs, netRs: grossRs - chargesRs };
}

const PREMIUM_EVIDENCE = "Option premium: the app's live last traded price at entry and at exit (paper, not a broker fill; the bid-ask spread is not in the charges).";
const TIE_WARNING = "If one candle touched both the stop and the target, the tracker books it as a stop; this record does not keep the candle, so such a tie cannot be shown.";

const LOG_REASON: Record<string, string> = {
  running: "Still running",
  target3_hit: "Target 3 reached",
  sl_hit: "Stop loss hit",
  stopped_breakeven: "Target 1 reached, then back to the entry (trailing stop)",
  stopped_after_t1: "Target 2 reached, then back to Target 1 (trailing stop)",
  closed_eod: "Closed at the end of the MCX session",
  closed_manual: "Closed by hand",
  data_unknown: "Result unknown: a minute of its candle data was excluded as malformed",
};
// Ai Happy's futures-tracked calls (strategy/futuresExit.ts, server side): the same statuses, decided on the futures.
const FUTURES_LOG_REASON: Record<string, string> = {
  target3_hit: "Futures target reached",
  sl_hit: "Futures stop hit",
  stopped_breakeven: "1R reached (stop moved to cost), then the futures came back to the entry",
  closed_eod: "Timed exit before the MCX close",
};

/** A trade-log entry as a report row (null when no page report counts the key). */
export function logRow(key: string, e: TradeLogEntry, archived: boolean): CallRow | null {
  const who = pageOfKey(key);
  const sym = symbolOfTradeLogKey(key);
  if (!who || !sym) return null;
  const onFutures = e.manage === "futures";
  const status = e.status;
  const exitPremium = e.closed && positive(e.exitPrice) && status !== "closed_manual" && status !== "data_unknown" ? e.exitPrice : null;
  const money = exitPremium !== null && positive(e.entry) ? moneyOf(sym, e.entry, exitPremium) : null;

  let result: CallResult;
  let evidence: string;
  if (!e.closed) {
    result = "OPEN";
    evidence = "Still running: no result yet.";
  } else if (status === "data_unknown") {
    result = "UNVERIFIED";
    evidence = "A minute of the call's candle data was excluded as a malformed Upstox row before any exit, so its result cannot be known.";
  } else if (status === "closed_manual") {
    result = "UNVERIFIED";
    evidence = "Closed by hand: no exit premium was recorded. (Older pages book these at the entry price; this report does not.)";
  } else if (status === "target3_hit" || status === "sl_hit") {
    result = status === "target3_hit" ? "TARGET HIT" : "STOP LOSS HIT";
    const decided = onFutures ? "Decided on the futures' 5-minute candles (Ai Happy's tested exits)." : "Decided on the option's live premium.";
    const priced = money ? PREMIUM_EVIDENCE : "No exit premium was recorded, so there are no rupees for this call.";
    evidence = `${decided} ${priced}${onFutures && status === "sl_hit" ? ` ${TIE_WARNING}` : ""}`;
  } else if (status === "stopped_breakeven" || status === "stopped_after_t1" || status === "closed_eod") {
    if (money) {
      result = money.netRs > 0 ? "PROFIT" : "LOSS";
      evidence = PREMIUM_EVIDENCE;
    } else {
      result = "UNVERIFIED";
      evidence = "Closed with no exit premium recorded (no live quote at the close), so the result cannot be shown.";
    }
  } else {
    result = "UNVERIFIED";
    evidence = `Status "${String(status)}" is not one this report knows.`;
  }

  const sig = e.signal;
  const alt: Levels | null =
    onFutures && sig && finite(sig.underlying)
      ? { unit: "futures", entry: orNull(sig.entryU ?? sig.underlying), stop: orNull(sig.stopU), t1: orNull(sig.targetsU?.[0]), t2: orNull(sig.targetsU?.[1]), t3: orNull(sig.targetsU?.[2]), note: "Futures levels the exits were decided on" }
      : null;
  const t = Array.isArray(e.targets) ? e.targets : [];
  return {
    uid: `log:${key}:${e.id}`,
    source: "log",
    page: who.page,
    route: who.route,
    setup: typeof e.meta?.label === "string" ? e.meta.label : null,
    sym,
    side: e.optSide,
    strike: orNull(e.strike),
    expiry: null,
    tf: sig && finite(sig.tf) ? tfLabel(sig.tf) : tfOfKey(key),
    at: e.openedAt,
    decidedOn: onFutures ? "futures" : "premium",
    plan: { unit: "premium", entry: orNull(e.entry), stop: orNull(e.stop), t1: orNull(t[0]), t2: orNull(t[1]), t3: orNull(t[2]), note: onFutures ? "Option premium at entry; stop and targets estimated from the futures levels" : "Option premium: entry seen live; stop and targets projected from it" },
    alt,
    reached: Array.isArray(e.targetsHit) && e.targetsHit.length === 3 ? [!!e.targetsHit[0], !!e.targetsHit[1], !!e.targetsHit[2]] : null,
    result,
    // The futures wording only when the record shows the futures exit rule fired (a stale call swept closed at the
    // session end has no exitRuleAt and keeps the plain wording).
    reason: (onFutures && finite(sig?.exitRuleAt) ? FUTURES_LOG_REASON[status] : undefined) ?? LOG_REASON[status] ?? String(status),
    evidence,
    exitAt: e.closed ? orNull(e.closedAt) : null,
    exitPremium,
    exitFut: null,
    futPts: null,
    money,
    archived,
    practice: !!e.practice,
  };
}

const TIER: Record<string, string> = { card: "Trade Card call", trust: "AI-Trust call", quick: "Quick trade (half size)", proven: "Proven strategy" };

/** A Trade Card / Ai-Trust call as a report row: decided on the futures, so it never has rupees. */
export function cardRow(c: CardCall, archived: boolean): CallRow {
  const up = c.side === "CE";
  const best = finite(c.bestPts) ? c.bestPts : 0;
  // bestPts is updated BEFORE the stop check on every candle (tradeCardLog.ts advanceCall), and a candle that
  // reaches the target without the stop closes the call as a target. So a call closed at its stop whose best move
  // reached the target touched both inside that last candle: which came first is unknown.
  const reachedLevel = (lvl: unknown) => finite(lvl) && (up ? c.entry + best >= lvl - EPS : c.entry - best <= lvl + EPS);
  const tier = c.tier ?? "card";
  const who = pageOfKey(`TRUST-${c.symbol}-${tier}`);
  const futPts = c.closed && finite(c.pnlPts) ? c.pnlPts : null;
  const noOption = "The option's exit premium is not recorded (the Trade Card estimates it from delta), so there are no rupees for this call.";
  let result: CallResult;
  let reason: string;
  let evidence: string;
  if (!c.closed) {
    result = "OPEN";
    reason = "Still running";
    evidence = "Still running: no result yet.";
  } else if (c.result === "target") {
    result = "TARGET HIT";
    reason = "Futures target reached";
    evidence = `Decided on the futures' finished 5-minute candles. ${noOption}`;
  } else if (c.result === "stop") {
    if (reachedLevel(c.t1)) {
      result = "AMBIGUOUS";
      reason = "Stop and target both touched in the same 5-minute candle";
      evidence = "The futures touched the stop and the target inside one 5-minute candle; which came first cannot be known. The tracker booked it as a stop. Not counted as a target or a stop.";
    } else {
      result = "STOP LOSS HIT";
      reason = "Futures stop hit";
      evidence = `Decided on the futures' finished 5-minute candles; the target was not touched. ${noOption}`;
    }
  } else if (c.result === "day_end" || c.result === "time_exit") {
    result = "UNVERIFIED";
    reason = c.result === "day_end" ? "Closed at the end of the MCX session" : "Timed exit";
    evidence = `Ended without reaching its stop or target. The futures move is recorded; ${noOption.charAt(0).toLowerCase()}${noOption.slice(1)}`;
  } else if (c.result === "unknown") {
    result = "UNVERIFIED";
    reason = "Result unknown: a minute of its candle data was excluded as malformed";
    evidence = "A minute of the call's candle data was excluded as a malformed Upstox row before any exit, so its result cannot be known.";
  } else {
    result = "UNVERIFIED";
    reason = "Closed with no recorded result";
    evidence = "The record is closed but has no result.";
  }
  const o = c.opt;
  const closedAt = c.closedAt ? Date.parse(c.closedAt) : Number.NaN;
  return {
    uid: `card:${c.symbol}:${c.id}`,
    source: "card",
    page: who?.page ?? "Ai-Trust",
    route: who?.route ?? null,
    setup: TIER[tier] ?? tier,
    sym: c.symbol,
    side: c.side,
    strike: o ? orNull(o.strike) : null,
    expiry: null,
    tf: "5m",
    at: Date.parse(c.openedAt),
    decidedOn: "futures",
    plan: { unit: "futures", entry: orNull(c.entry), stop: orNull(c.stop), t1: orNull(c.t1), t2: orNull(c.t2), t3: null, note: "Futures levels (entry = close of the candle the call was based on)" },
    alt: o ? { unit: "premium", entry: orNull(o.entry), stop: orNull(o.stop), t1: orNull(o.t1), t2: orNull(o.t2), t3: null, note: "At-the-money option at the call; its stop and targets are delta estimates" } : null,
    reached: [reachedLevel(c.t1), reachedLevel(c.t2), false],
    result,
    reason,
    evidence,
    exitAt: Number.isFinite(closedAt) ? closedAt : null,
    exitPremium: null,
    exitFut: c.closed ? orNull(c.exit) : null,
    futPts,
    money: null,
    archived,
    practice: false,
  };
}

const BEST_REASON: Record<string, string> = {
  open: "Still running",
  target: "Futures target reached",
  stop: "Futures stop hit",
  time: "Timed exit",
  breakeven: "T1 reached, then the futures came back to the entry",
  unknown: "Result unknown (missing or excluded candle data)",
};

/** An AI-BEST (V1 or V2) signal from this phone as a report row: decided on the futures, so it never has rupees. */
export function bestRow(s: BestSignal): CallRow {
  const d = s.side === "CE" ? 1 : -1;
  const modelled = "AI-BEST's own rupee result is modelled (Black-76), not a recorded option price, so this report gives no rupees for it.";
  let result: CallResult;
  let evidence: string;
  switch (s.status) {
    case "open":
      result = "OPEN";
      evidence = "Still running: no result yet. (AI-BEST updates it only while its page is open on this phone.)";
      break;
    case "target":
      result = "TARGET HIT";
      evidence = `Decided on 1-minute futures candles on this phone. ${modelled}`;
      break;
    case "stop":
      result = "STOP LOSS HIT";
      evidence = `Decided on 1-minute futures candles on this phone. ${modelled} ${TIE_WARNING}`;
      break;
    case "time":
    case "breakeven":
      result = "UNVERIFIED";
      evidence = `Ended without its stop or target. The futures exit is recorded; ${modelled.charAt(0).toLowerCase()}${modelled.slice(1)}`;
      break;
    default:
      result = "UNVERIFIED";
      evidence = "The candles needed to follow it were missing or excluded, so its result cannot be known.";
  }
  const exitFut = s.status !== "open" ? orNull(s.exitFut) : null;
  return {
    uid: `best:${s.id}`,
    source: "aibest",
    page: s.v2 ? "AI-BEST V2" : "AI-BEST",
    route: "/ai-best",
    setup: s.v2 ? (typeof s.v2.label === "string" ? s.v2.label : String(s.v2.id)) : String(s.setup),
    sym: s.sym,
    side: s.side,
    strike: orNull(s.strike),
    expiry: typeof s.expiry === "string" && s.expiry ? s.expiry : null,
    tf: finite(s.tf) ? tfLabel(s.tf) : "—",
    at: s.at,
    decidedOn: "futures",
    plan: { unit: "futures", entry: orNull(s.fut), stop: orNull(s.futStop), t1: orNull(s.futT1), t2: orNull(s.futTarget), t3: null, note: s.v2 ? "Futures levels: T1 moves the stop to the entry; T2 is the target" : "Futures levels: T1 is a reference level only; T2 is the target" },
    alt: { unit: "premium", entry: orNull(s.buy), stop: orNull(s.stop), t1: null, t2: orNull(s.target), t3: null, note: `Planned option prices for ${finite(s.qty) ? s.qty.toLocaleString("en-IN") : "?"} units (buy at the ask; sell at the bid)` },
    reached: null,
    result,
    reason: BEST_REASON[s.status] ?? String(s.status),
    evidence,
    exitAt: s.status !== "open" ? orNull(s.exitAt) : null,
    exitPremium: null,
    exitFut,
    futPts: exitFut !== null && finite(s.fut) ? r2(d * (exitFut - s.fut)) : null,
    money: null,
    archived: false,
    practice: false,
  };
}

// ---- Reading the sources (defensive: a malformed record is skipped and counted, never guessed) ----

function readableLog(e: unknown): e is TradeLogEntry {
  const x = e as Partial<TradeLogEntry> | null;
  return !!x && typeof x.id === "string" && isSide(x.optSide) && finite(x.openedAt) && typeof x.closed === "boolean" && typeof x.status === "string" && finite(x.entry);
}

function readableCard(c: unknown): c is CardCall {
  const x = c as Partial<CardCall> | null;
  return !!x && typeof x.id === "string" && isSym(x.symbol) && isSide(x.side) && typeof x.openedAt === "string" && Number.isFinite(Date.parse(x.openedAt)) && finite(x.entry) && finite(x.stop) && finite(x.t1) && typeof x.closed === "boolean";
}

function readableBest(s: unknown): s is BestSignal {
  const x = s as Partial<BestSignal> | null;
  return !!x && typeof x.id === "string" && isSym(x.sym) && isSide(x.side) && finite(x.at) && finite(x.fut) && finite(x.futStop) && finite(x.futTarget) && typeof x.status === "string";
}

export interface ReportInput {
  /** Rows of the permanent ledger (null when it could not be read). */
  ledger: readonly LedgerRow[] | null;
  /** The trade logs on this phone, by key. */
  logs: Readonly<Record<string, readonly TradeLogEntry[] | undefined>>;
  /** The Trade Card log by market (null when it could not be read). */
  cards: Readonly<Partial<Record<Sym, readonly CardCall[]>>> | null;
  /** AI-BEST's signals on this phone. */
  best: readonly BestSignal[];
}

export interface BuiltReport {
  /** Newest first. */
  rows: CallRow[];
  /** Trade-log lines the app's duplicate rule drops: the same real signal recorded twice. */
  duplicates: number;
  /** Trade-log keys that no page report counts (older rule logs), with how many calls each holds. */
  unattributed: { key: string; calls: number }[];
  /** Records too malformed to read. */
  unreadable: number;
}

export function buildReport(input: ReportInput): BuiltReport {
  const rows: CallRow[] = [];
  let duplicates = 0;
  let unreadable = 0;
  const unattributed: { key: string; calls: number }[] = [];

  // Trade logs: the ledger's copy first, then the phone's; for the same key and id the ledger's copy wins.
  const byKey = new Map<string, Map<string, { e: TradeLogEntry; archived: boolean }>>();
  const putLog = (k: string, e: unknown, archived: boolean) => {
    if (!readableLog(e)) {
      unreadable += 1;
      return;
    }
    let m = byKey.get(k);
    if (!m) byKey.set(k, (m = new Map()));
    const have = m.get(e.id);
    if (!have || (archived && !have.archived)) m.set(e.id, { e, archived });
  };
  // Trade Card calls by market and id, the same way.
  const cardsById = new Map<string, { c: CardCall; archived: boolean }>();
  const putCard = (c: unknown, archived: boolean) => {
    if (!readableCard(c)) {
      unreadable += 1;
      return;
    }
    const id = `${c.symbol}:${c.id}`;
    const have = cardsById.get(id);
    if (!have || (archived && !have.archived)) cardsById.set(id, { c, archived });
  };

  for (const r of input.ledger ?? []) {
    if (r && r.kind === "log" && typeof r.k === "string") putLog(r.k, r.e, true);
    else if (r && r.kind === "card") putCard(r.e, true);
    else unreadable += 1;
  }
  for (const [k, list] of Object.entries(input.logs)) for (const e of list ?? []) putLog(k, e, false);
  for (const sym of SYMS) for (const c of input.cards?.[sym] ?? []) putCard(c, false);

  for (const [key, m] of byKey) {
    // Trade Card calls are read from their own record above, never from a converted log line.
    if (key.startsWith("TRUST-")) continue;
    const list = [...m.values()];
    if (!pageOfKey(key) || !symbolOfTradeLogKey(key)) {
      unattributed.push({ key, calls: list.length });
      continue;
    }
    const keep = verifiedEntryIds(list.map((x) => x.e));
    for (const { e, archived } of list) {
      if (!keep.has(e.id)) {
        duplicates += 1;
        continue;
      }
      const row = logRow(key, e, archived);
      if (row) rows.push(row);
    }
  }
  for (const { c, archived } of cardsById.values()) rows.push(cardRow(c, archived));
  for (const s of input.best) {
    if (readableBest(s)) rows.push(bestRow(s));
    else unreadable += 1;
  }

  rows.sort((a, b) => b.at - a.at || a.uid.localeCompare(b.uid));
  unattributed.sort((a, b) => a.key.localeCompare(b.key));
  return { rows, duplicates, unattributed, unreadable };
}

// ---- Filters ----

export const IST_MS = 5.5 * 3600_000;
export const DAY_MS = 86_400_000;

/** Midnight IST of the day holding `ms`. */
export const istDayStart = (ms: number): number => Math.floor((ms + IST_MS) / DAY_MS) * DAY_MS - IST_MS;

export type Period = "today" | "7d" | "30d" | "90d" | "all";
export const PERIOD_DAYS: Record<Exclude<Period, "all">, number> = { today: 1, "7d": 7, "30d": 30, "90d": 90 };

/** [from, to) for a period ending today (IST calendar days; "7d" = today and the six days before it). */
export function periodRange(p: Period, now: number): { from: number | null; to: number | null } {
  if (p === "all") return { from: null, to: null };
  return { from: istDayStart(now) - (PERIOD_DAYS[p] - 1) * DAY_MS, to: null };
}

/** [from, to) for two IST calendar days ("2026-12-29"), both included; an empty or bad day leaves that end open. */
export function dayRange(fromDay: string, toDay: string): { from: number | null; to: number | null } {
  const at = (d: string) => (/^\d{4}-\d{2}-\d{2}$/.test(d) ? Date.parse(`${d}T00:00:00+05:30`) : Number.NaN);
  const f = at(fromDay);
  const t = at(toDay);
  return { from: Number.isFinite(f) ? f : null, to: Number.isFinite(t) ? t + DAY_MS : null };
}

export interface ReportFilter {
  from: number | null;
  to: number | null;
  sym: Sym | "ALL";
  page: string;
}
export const ALL_PAGES = "ALL";

export function filterRows(rows: readonly CallRow[], f: ReportFilter): CallRow[] {
  return rows.filter((r) => (f.from === null || r.at >= f.from) && (f.to === null || r.at < f.to) && (f.sym === "ALL" || r.sym === f.sym) && (f.page === ALL_PAGES || r.page === f.page));
}

// ---- Summaries ----

export interface Summary {
  total: number;
  counts: Record<CallResult, number>;
  /** Target and stop hits, by what decided them. */
  targetPremium: number;
  targetFutures: number;
  stopPremium: number;
  stopFutures: number;
  /** Calls with both option prices recorded: the only ones with rupees. */
  priced: number;
  /** Priced calls that made money after charges / that did not. */
  profitable: number;
  lossMaking: number;
  /** profitable / priced, % to one decimal (null with nothing priced). */
  winPct: number | null;
  /** Of the calls that hit a target or a stop, the share that hit the target, % (levels, not money). */
  targetVsStopPct: number | null;
  /** Sum of the priced calls' gross rupees above zero / below zero, their charges, and net = gross - charges. */
  grossProfitRs: number;
  grossLossRs: number;
  chargesRs: number;
  netRs: number;
}

const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

export function summarize(rows: readonly CallRow[]): Summary {
  const counts = Object.fromEntries(RESULTS.map((r) => [r, 0])) as Record<CallResult, number>;
  let targetPremium = 0;
  let targetFutures = 0;
  let stopPremium = 0;
  let stopFutures = 0;
  let priced = 0;
  let profitable = 0;
  let grossProfitRs = 0;
  let grossLossRs = 0;
  let chargesRs = 0;
  let netRs = 0;
  for (const r of rows) {
    counts[r.result] += 1;
    if (r.result === "TARGET HIT") {
      if (r.decidedOn === "premium") targetPremium += 1;
      else targetFutures += 1;
    } else if (r.result === "STOP LOSS HIT") {
      if (r.decidedOn === "premium") stopPremium += 1;
      else stopFutures += 1;
    }
    // Rupees only for a call with a level or money result AND both recorded prices (never OPEN / UNVERIFIED / AMBIGUOUS).
    const m = r.money;
    if (!m || r.result === "OPEN" || r.result === "UNVERIFIED" || r.result === "AMBIGUOUS") continue;
    priced += 1;
    if (m.netRs > 0) profitable += 1;
    if (m.grossRs > 0) grossProfitRs += m.grossRs;
    else grossLossRs += m.grossRs;
    chargesRs += m.chargesRs;
    netRs += m.netRs;
  }
  const hits = counts["TARGET HIT"] + counts["STOP LOSS HIT"];
  return {
    total: rows.length,
    counts,
    targetPremium,
    targetFutures,
    stopPremium,
    stopFutures,
    priced,
    profitable,
    lossMaking: priced - profitable,
    winPct: pct(profitable, priced),
    targetVsStopPct: pct(counts["TARGET HIT"], hits),
    grossProfitRs,
    grossLossRs,
    chargesRs,
    netRs,
  };
}

/** One summary per group (most calls first, then by name). */
export function groupSummaries(rows: readonly CallRow[], keyOf: (r: CallRow) => string): { key: string; s: Summary }[] {
  const groups = new Map<string, CallRow[]>();
  for (const r of rows) {
    const k = keyOf(r);
    const g = groups.get(k);
    if (g) g.push(r);
    else groups.set(k, [r]);
  }
  return [...groups].map(([key, list]) => ({ key, s: summarize(list) })).sort((a, b) => b.s.total - a.s.total || a.key.localeCompare(b.key));
}

// ---- Formatting ----

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const two = (n: number) => String(n).padStart(2, "0");

/** "29 Dec 2026, 14:05 IST". */
export function istDateTime(ms: number): string {
  const d = new Date(ms + IST_MS);
  return `${d.getUTCDate()} ${MONTH[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${two(d.getUTCHours())}:${two(d.getUTCMinutes())} IST`;
}

/** "2026-12-29" (the IST calendar day, for a date input). */
export const istDay = (ms: number): string => new Date(ms + IST_MS).toISOString().slice(0, 10);

/** "+₹1,250" / "−₹300" / "₹0". */
export const rupees = (n: number): string => `${n > 0 ? "+" : n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
