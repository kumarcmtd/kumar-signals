// D2(b) v3, item 1 -- a paper call whose life reaches a candle minute the server excluded as a malformed Upstox row
// is closed for good with an UNKNOWN result: never later scored as a win, a loss, a day-end or a timed close on the
// incomplete candles, and left out of every page's score. All candles and calls here are simulated (OFFLINE); no
// Upstox reply is involved (the server path is covered in test/worker/unknownOutcome.test.ts).
import { expect, test } from "vitest";
import type { Candle, RowCheck } from "../types";
import { advanceCall, cardStats, dayGuard, maybeOpen, type CardCall } from "../utils/tradeCardLog";
import { excludedSpans, firstExcludedFrom, reachesExcluded } from "../utils/candleQuality";
import { passedExcluded } from "../utils/aiBest/history";
import { mergeTradeLogEntryLists, openNewEntry, outcomeUnknown, type TradeLogEntry, type TradeLogStatus } from "../utils/tradeLogCore";
import { computePerformanceStats, exitPriceFor, flattenClosedTrades } from "../utils/tradeLogPnl";
import { rankSignalsByWinRate, summarizeTradeLogsByDay } from "../utils/tradeLogStats";
import { buildPageReport } from "../utils/pageReport";
import { callResult, pageScores, type CallMark } from "../utils/callMarks";
import { collectCalls, statsOf } from "../utils/audit/performance";
import { happySignals, sideScores } from "../utils/audit/signals";
import { autopsyOf } from "../utils/audit/autopsy";
import { happyDay } from "../utils/happy/today";
import { computeEngineEdges, ENGINES, flattenEdgeTrades } from "../utils/aiEdgeEngine";
import { isPricedExit } from "../utils/strategy/liveMonitor";
import { toLogEntry } from "../components/trust/TrustLiveCalls";

// ---- Trade Card calls (utils/tradeCardLog.ts) ----
const at = (m: number) => `2026-10-14T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00+05:30`;
const ms = (m: number) => Date.parse(at(m));
const bar = (m: number, o: number, h: number, l: number, c: number): Candle => ({ date: at(m), open: o, high: h, low: l, close: c });
/** The mark the server puts on a candle for an excluded row (src/candleRows.ts markRemovedRows). */
const marked = (b: Candle, first: number, last = first, why: keyof Omit<RowCheck, "first" | "last"> = "invalid"): Candle => ({
  ...b,
  rowCheck: { missing: 0, invalid: 0, repeated: 0, [why]: 1, first, last },
});
const trade = { action: "TRADE_CE", side: "CE" as const, stop: 98, t1: 106, reason: "all pass" };
/** CE call opened at 10:05 (the close of the 10:00 candle): entry 100, stop 98, target 106. */
const opened = (): CardCall => maybeOpen([], "CRUDEOIL", trade, bar(600, 99.5, 100.2, 99.4, 100))[0];
const quiet = (m: number) => bar(m, 100, 101, 99.5, 100.5);

test("a Trade Card call whose life reaches an excluded minute closes for good as UNKNOWN -- no exit, P&L or R", () => {
  // The 10:10 candle holds an excluded 10:12 row -- and touches the target. The target is NOT taken.
  const u = advanceCall(opened(), [quiet(605), marked(bar(610, 100.5, 107, 100, 106.5), ms(612))], false);
  expect(u).toMatchObject({ closed: true, result: "unknown", exit: null, pnlPts: null, r: null });
  expect(u.unknownAt).toBe(new Date(ms(612)).toISOString());
  expect(u.closedAt).toBe(new Date(ms(615)).toISOString()); // the end of the 5-minute period holding the minute
  expect(u.bestPts).toBe(1); // from the complete 10:05 candle only
  // A stop in that candle is not taken either.
  expect(advanceCall(opened(), [quiet(605), marked(bar(610, 100, 100.5, 97, 97.5), ms(613))], false).result).toBe("unknown");
});

test("an exit on a candle that ended before the excluded minute stands; a mark from before the call is ignored", () => {
  const stopped = advanceCall(opened(), [bar(605, 100, 100.5, 97.5, 98), marked(quiet(610), ms(611))], false);
  expect(stopped).toMatchObject({ result: "stop", exit: 98, pnlPts: -2, r: -1 });
  const won = advanceCall(opened(), [bar(605, 100, 106.5, 99.5, 106), marked(quiet(610), ms(611))], false);
  expect(won).toMatchObject({ result: "target", exit: 106 });
  // The excluded 10:02 row is in the candle before the entry (10:00): not part of this call's life.
  const before = advanceCall(opened(), [marked(bar(600, 99.5, 100.2, 99.4, 100), ms(602)), bar(605, 100, 106.5, 99.5, 106)], false);
  expect(before).toMatchObject({ result: "target", exit: 106 });
});

test("a missing candle: neither the next candle nor the day-end close is used after an excluded minute", () => {
  // The whole 10:10 candle is missing (its row excluded); the server marks the next candle with the 10:10 minute.
  const next = advanceCall(opened(), [quiet(605), marked(bar(615, 100, 107, 99.8, 106.5), ms(610))], false);
  expect(next).toMatchObject({ result: "unknown", unknownAt: new Date(ms(610)).toISOString() });
  // The excluded minute is after the last complete candle (marked on that candle): the day-end close is NOT taken.
  const end = advanceCall(opened(), [marked(quiet(605), ms(610))], true);
  expect(end).toMatchObject({ result: "unknown", exit: null, pnlPts: null });
  // The same call with the row intact closes at the day end as before.
  expect(advanceCall(opened(), [quiet(605)], true)).toMatchObject({ result: "day_end", exit: 100.5 });
});

test("a time exit inside or after the candle holding the excluded minute is not taken", () => {
  const timed = { ...opened(), exitByIso: at(612) };
  expect(advanceCall(timed, [quiet(605), marked(quiet(610), ms(611))], false).result).toBe("unknown");
  // Clean: the time exit is taken at the end of the 10:10 candle, as before.
  expect(advanceCall(timed, [quiet(605), quiet(610)], false)).toMatchObject({ result: "time_exit", exit: 100.5 });
});

test("a row whose time could not be read makes the whole life unknown (its minute may be any of them)", () => {
  // markRemovedRows: an unreadable time marks the newest candle with first = the oldest candle.
  const u = advanceCall(opened(), [bar(605, 100, 106.5, 99.5, 106), marked(quiet(610), ms(560), ms(610))], false);
  expect(u).toMatchObject({ result: "unknown", unknownAt: new Date(ms(605)).toISOString() });
});

test("closed as unknown it stays unknown: later clean candles, the 2-hour rule passing or the day end never re-decide it", () => {
  const u = advanceCall(opened(), [quiet(605), marked(quiet(610), ms(612))], false);
  // A later reply without the bad row (or with the mark aged out of the 2-hour rule) and a target hit:
  expect(advanceCall(u, [quiet(605), quiet(610), bar(615, 100, 108, 99, 107)], false)).toBe(u);
  expect(advanceCall(u, [quiet(605), quiet(610), bar(615, 100, 101, 90, 91)], true)).toBe(u);
  // It does not block or open anything by itself: not a stop for the circuit breaker; a new call may open later.
  expect(dayGuard([u], "CRUDEOIL", ms(620))).toEqual({ blocked: false, reason: null });
  expect(maybeOpen([u], "CRUDEOIL", trade, quiet(700))).toHaveLength(2);
});

test("cardStats: an unknown call is counted on its own -- never in wins, losses, R or points; clean stats are identical", () => {
  const win = advanceCall(opened(), [bar(605, 100, 106.5, 99.5, 106)], false);
  const loss = advanceCall(opened(), [bar(605, 100, 100.5, 97.5, 98)], false);
  const open = opened();
  const u = advanceCall(opened(), [marked(quiet(605), ms(606))], false);
  const base = cardStats([win, loss, open]);
  const withU = cardStats([win, loss, open, u]);
  expect(base).toMatchObject({ calls: 3, closed: 2, wins: 1, losses: 1, open: 1, unknown: 0, winRate: 50 });
  expect(withU).toEqual({ ...base, calls: 4, unknown: 1 });
  // (Before v3 "open" was calls - closed: an unknown call would have shown as running for ever.)
});

test("the shared rule: spans, the first excluded minute of a life, and AI-BEST's one-minute check", () => {
  const spans = excludedSpans([quiet(600), marked(quiet(605), ms(607)), marked(quiet(610), ms(611), ms(613))]);
  expect(spans).toEqual([
    { first: ms(607), last: ms(607) },
    { first: ms(611), last: ms(613) },
  ]);
  expect(firstExcludedFrom(spans, ms(605))).toBe(ms(607));
  expect(firstExcludedFrom(spans, ms(608))).toBe(ms(611));
  expect(firstExcludedFrom(spans, ms(612))).toBe(ms(612)); // inside a span: from the life's start
  expect(firstExcludedFrom(spans, ms(614))).toBeNull();
  expect(reachesExcluded(spans, ms(605), ms(605), 5 * 60_000)).toBe(true); // 10:05-10:10 holds 10:07
  expect(reachesExcluded(spans, ms(600), ms(600), 5 * 60_000)).toBe(false); // 10:00-10:05 ends before 10:07
  expect(reachesExcluded(spans, ms(608), ms(605), 5 * 60_000)).toBe(false); // ends 10:10, before 10:11
  // AI-BEST (1-minute candles) keeps its v2 rule: the candle AT a marked minute counts when present, the next does not.
  expect(passedExcluded(spans, ms(605), ms(606))).toBe(false);
  expect(passedExcluded(spans, ms(605), ms(608))).toBe(true);
});

// ---- Trade-log entries (Ai Happy futures calls, Ai-Trust lines) ----
const T0 = Date.parse("2026-12-24T10:00:00+05:30");
const MIN = 60_000;
function entry(id: string, strike: number, side: "CE" | "PE", status: TradeLogStatus, exitPrice?: number): TradeLogEntry {
  const e = openNewEntry({ strike, optSide: side, entry: 150, targets: [175, 185, 195], stop: 125 }, T0 + strike);
  const closed = status !== "running";
  return {
    ...e,
    id,
    decision: "BUY",
    closed,
    closedAt: closed ? T0 + 40 * MIN : null,
    status,
    ...(exitPrice !== undefined ? { exitPrice } : {}),
    ...(status === "target3_hit" ? { targetsHit: [true, true, true] as [boolean, boolean, boolean] } : {}),
  };
}
const won = entry("w", 6000, "CE", "target3_hit", 195);
const lost = entry("l", 6100, "PE", "sl_hit", 120);
const running = entry("r", 6200, "CE", "running");
const unknown = entry("u", 6300, "CE", "data_unknown"); // no exit price, as trackFuturesCall leaves it
const base = { "HAPPY-CRUDEOIL": [won, lost, running] };
const withU = { "HAPPY-CRUDEOIL": [won, lost, running, unknown] };
const happy = ENGINES.find((e) => e.id === "happy")!;

/** Every number in a result is a real number (an unskipped unknown would put NaN in a total). */
function noNaN(x: unknown, path = "$"): void {
  if (typeof x === "number") expect(Number.isNaN(x), path).toBe(false);
  else if (Array.isArray(x)) x.forEach((v, i) => noNaN(v, `${path}[${i}]`));
  else if (x && typeof x === "object") for (const [k, v] of Object.entries(x)) noNaN(v, `${path}.${k}`);
}

test("data_unknown has no price: exitPriceFor is NaN (never the entry), and it is not a priced exit", () => {
  expect(outcomeUnknown(unknown)).toBe(true);
  expect(outcomeUnknown(won)).toBe(false);
  expect(exitPriceFor(unknown)).toBeNaN();
  expect(isPricedExit(unknown)).toBe(false);
});

test("a data_unknown call changes no score on any page, and no total becomes NaN", () => {
  const now = T0 + 60 * MIN;
  const same = (f: (logs: Record<string, TradeLogEntry[]>) => unknown) => {
    const a = f(base);
    const b = f(withU);
    noNaN(b);
    expect(b).toEqual(a);
  };
  same((l) => flattenClosedTrades(l));
  same((l) => computePerformanceStats(flattenClosedTrades(l)));
  same((l) => summarizeTradeLogsByDay(l));
  same((l) => rankSignalsByWinRate(l["HAPPY-CRUDEOIL"]));
  same((l) => pageScores(l, "CRUDEOIL", null));
  same((l) => flattenEdgeTrades(l));
  same((l) => computeEngineEdges(l));
  same((l) => sideScores(happySignals([], l)).CALL.netRs);
  // The page report says how many it left out, and nothing else changes.
  const report = (l: Record<string, TradeLogEntry[]>) => buildPageReport(l, happy, { period: "all", market: "ALL", now });
  const { unknownSkipped: u1, ...r1 } = report(base);
  const { unknownSkipped: u2, ...r2 } = report(withU);
  expect([u1, u2]).toEqual([0, 1]);
  noNaN(r2);
  expect(r2).toEqual(r1);
  // Ai Happy's own audit: listed as a call, scored nowhere, never under "Day end / cost".
  const s1 = statsOf(collectCalls([], base));
  const s2 = statsOf(collectCalls([], withU));
  noNaN(s2);
  expect(s2).toEqual({ ...s1, calls: s1.calls + 1, unknown: s1.unknown + 1, incomplete: 1 });
  expect(collectCalls([], withU).find((c) => c.id === "u")).toMatchObject({ state: "incomplete", netRs: null });
  // Its signal row says DATA INCOMPLETE, with no rupees.
  const row = happySignals([], withU).find((r) => r.id === "u")!;
  expect(row).toMatchObject({ outcome: "DATA INCOMPLETE", netRs: null });
  expect(sideScores(happySignals([], withU)).CALL).toMatchObject({ ...sideScores(happySignals([], base)).CALL, signals: 3, unknown: 1 });
  // No loss autopsy for it; today's panel lists it but adds no rupees.
  expect(autopsyOf(unknown, "CRUDEOIL")).toBeNull();
  const d1 = happyDay(base, "2026-12-24");
  const d2 = happyDay(withU, "2026-12-24");
  noNaN(d2);
  expect({ ...d2, list: d2.list.length }).toEqual({ ...d1, calls: d1.calls + 1, list: d1.list.length + 1 });
  // A chart mark on it says so, with no rupees.
  const mark = { entry: unknown } as CallMark;
  expect(callResult(mark, "CRUDEOIL")).toEqual({ text: "Data incomplete — result unknown, not counted", rs: null, tone: "flat" });
});

test("a phone copy can neither reopen an unknown result nor replace it with a later close", () => {
  const phoneRunning = { ...unknown, closed: false, closedAt: null, status: "running" as const };
  expect(mergeTradeLogEntryLists([phoneRunning], [unknown])[0]).toMatchObject({ status: "data_unknown", closed: true });
  // The phone's own bell close (closed_eod at 23:30) is later than the unknown close: the first close wins.
  const phoneBell = { ...unknown, status: "closed_eod" as const, closedAt: T0 + 13 * 60 * MIN };
  expect(mergeTradeLogEntryLists([phoneBell], [unknown])[0]).toMatchObject({ status: "data_unknown", closedAt: unknown.closedAt });
});

test("Ai-Trust: a Trade Card call closed as unknown is a data_unknown line -- never a day-end close at cost", () => {
  const card = advanceCall({ ...opened(), opt: { strike: 6000, entry: 150, stop: 120, t1: 190, t2: 210, delta: 0.5 } }, [marked(quiet(605), ms(606))], false);
  const line = toLogEntry(card)!;
  expect(line).toMatchObject({ status: "data_unknown", closed: true });
  expect(line.exitPrice).toBeUndefined();
  const r = buildPageReport({ "TRUST-CRUDEOIL-card": [line] }, happy, { period: "all", market: "ALL", now: Date.now(), scoped: true });
  expect(r).toMatchObject({ closed: 0, unknownSkipped: 1, netRs: 0 });
});
