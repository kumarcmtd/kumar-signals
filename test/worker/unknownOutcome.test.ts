// D2(b) v3, item 1 -- server-side trackers and ledger. A paper call whose life reaches a candle minute the server
// excluded as a malformed Upstox row is closed for good with an UNKNOWN result: Ai Happy's futures-tracked calls as
// "data_unknown", Trade Card calls as result "unknown". It is never later scored on the incomplete candles -- not
// once the excluded minute leaves the 2-hour rule, not by a later clean reply, not at the day end -- and the ledger
// keeps it as it was closed. All replies here are simulated (OFFLINE): the Upstox rows go through the real candle
// path (src/upstox.ts, src/candleRows.ts, src/signals.ts); only storage, notifications, news, the option chain and
// the contract lookup are stand-ins.
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ key: 0, logs: {} as Record<string, any[]>, pushes: [] as { title: string; body: string }[] }));
vi.mock("../../src/upstox", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/upstox")>()),
  getNearestFuture: async () => ({ instrument_key: `MCX_FO|U${state.key}`, trading_symbol: "CRUDEOIL TEST FUT" }),
}));
vi.mock("../../src/tradeLogStore", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/tradeLogStore")>()),
  migrateTradeLogs: async () => false,
  loadOpenTrades: async () => ({
    logs: Object.fromEntries(Object.entries(state.logs).filter(([, l]) => l.length && !l[l.length - 1].closed).map(([k, l]) => [k, structuredClone(l)])),
    stale: new Map(),
  }),
  saveCronResult: async (_env: unknown, _before: unknown, after: Record<string, any[]>) => void Object.assign(state.logs, structuredClone(after)),
}));
vi.mock("../../src/optionsAnalytics", () => ({
  computeOptionsAnalytics: async () => ({ expiry: "2027-01-14", rows: [{ strike: 6000, call: { ltp: 150, bid: 149.5, ask: 150.5 }, put: { ltp: 140, bid: 139.5, ask: 140.5 } }] }),
}));
vi.mock("../../src/notify", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/notify")>()),
  sendNtfyNotification: async (_topic: string, title: string, body: string) => (state.pushes.push({ title, body }), { ok: true }),
}));
vi.mock("../../src/news", () => ({ fetchEnergyNews: async () => [] }));
vi.mock("../../src/eiaCalendar", () => ({ fetchEiaData: async () => null }));
vi.mock("../../src/gapStudy", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../src/gapStudy")>()), getHistorical30mCandles: async () => [] }));

import type { Candle } from "../../frontend/src/types";
import { mcxCloseInstant } from "../../frontend/src/utils/mcxSession";
import { openNewEntry, type TradeLogEntry } from "../../frontend/src/utils/tradeLogCore";
import type { CardCall } from "../../frontend/src/utils/tradeCardLog";
import { trackFuturesCall } from "../../src/happyTrack";
import { runTradeLogAdvanceCheck } from "../../src/tradeLogCron";
import { runTradeCardTracker, TRADE_CARD_LOG_KEY } from "../../src/tradeCardTracker";
import { readLedgerJson } from "../../src/ledger";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  state.logs = {};
  state.pushes = [];
});

const DAY = "2026-12-22"; // a Tuesday
const ist = (hhmm: string) => Date.parse(`${DAY}T${hhmm}:00+05:30`);
const MIN = 60_000;
const CLOSE = mcxCloseInstant(2026, 12, 22);
const CUT = CLOSE - 15 * MIN; // Ai Happy's tested timed exit

// ---- A. trackFuturesCall on its own (5-minute candles as the server hands them over, marks included) ----

/** A futures-tracked Ai Happy CALL opened at 13:05: futures entry 6000, stop 5950, 1R 6050, target 6075. */
function call(openedAt = ist("13:05")): TradeLogEntry {
  const e = openNewEntry({ strike: 6000, optSide: "CE", entry: 150, targets: [175, 185, 185], stop: 125 }, openedAt);
  return {
    ...e,
    practice: true,
    manage: "futures",
    signal: {
      strategy: "EMA momentum", tf: 240, at: openedAt - 5 * MIN, dataAt: openedAt - 5 * MIN, regime: null, testedWinPct: 51, testedCalls: 53,
      underlying: 6005, stopU: 5950, targetsU: [6050, 6062.5, 6075], premiumRatio: 1, netRr: 1.3, config: "ema_momentum|240|1|1.5", entryU: 6000,
    },
  };
}
type OHLC = [number, number, number, number];
const flat: OHLC = [6000, 6010, 5990, 6000];
/** 5-minute candles from `from`: [open, high, low, close]. */
const candles = (ohlc: OHLC[], from = ist("13:05")): Candle[] =>
  ohlc.map(([o, h, l, c], k) => ({ date: new Date(from + k * 5 * MIN).toISOString(), open: o, high: h, low: l, close: c, volume: 1 }));
/** The server's mark for an excluded row (src/candleRows.ts markRemovedRows). */
const mark = (c: Candle, first: number, last = first): Candle => ({ ...c, rowCheck: { missing: 0, invalid: 1, repeated: 0, first, last } });
const quote = (ltp: number | null) => ({ ltp, bid: ltp === null ? null : ltp - 0.5, ask: ltp === null ? null : ltp + 0.5 });
const X = "2027-01-14";

test("an excluded minute in the call's life with no exit before it: closed for good as data_unknown, no exit price", () => {
  const c5 = candles([flat, flat, flat]);
  c5[1] = mark(c5[1], ist("13:12"));
  const e = trackFuturesCall(call(), c5, quote(150), X, ist("13:21"));
  expect(e).toMatchObject({ closed: true, status: "data_unknown", closedAt: ist("13:21") });
  expect(e.exitPrice).toBeUndefined();
  expect(e.signal?.dataUnknownAt).toBe(ist("13:12"));
  expect(e.signal?.exitRuleAt).toBeUndefined();
  expect(e.signal?.quotes?.n).toBe(1); // the quote seen on this check is still kept
});

test("a stop on a candle that ended before the excluded minute stands, at the live premium", () => {
  const c5 = candles([flat, [6000, 6004, 5945, 5948], flat]);
  c5[2] = mark(c5[2], ist("13:16"));
  expect(trackFuturesCall(call(), c5, quote(118), X, ist("13:21"))).toMatchObject({ closed: true, status: "sl_hit", exitPrice: 118 });
});

test("an excluded minute before the call's entry candle is ignored", () => {
  const c5 = candles([flat, flat, [6000, 6004, 5945, 5948]], ist("13:00"));
  c5[0] = mark(c5[0], ist("13:02"));
  expect(trackFuturesCall(call(), c5, quote(118), X, ist("13:16"))).toMatchObject({ closed: true, status: "sl_hit", exitPrice: 118 });
});

test("a stop or a target in the candle holding the excluded minute is not taken", () => {
  const stopIn = candles([flat, [6000, 6004, 5945, 5948]]);
  stopIn[1] = mark(stopIn[1], ist("13:13"));
  expect(trackFuturesCall(call(), stopIn, quote(118), X, ist("13:16"))).toMatchObject({ status: "data_unknown" });
  const targetIn = candles([flat, [6000, 6080, 5998, 6070]]);
  targetIn[1] = mark(targetIn[1], ist("13:11"));
  expect(trackFuturesCall(call(), targetIn, quote(190), X, ist("13:16"))).toMatchObject({ status: "data_unknown" });
});

test("the timed exit: taken when its time came before the excluded minute, never after it", () => {
  const n = Math.round((CUT - ist("13:05")) / (5 * MIN)); // 5-minute candles from 13:05 up to the timed exit
  const day = candles(Array.from({ length: n + 1 }, () => flat));
  // Excluded minute 10 minutes before the timed exit; now is past it: unknown, not a timed close.
  const early = day.slice();
  early[n - 2] = mark(early[n - 2], CUT - 9 * MIN);
  expect(trackFuturesCall(call(), early, quote(150), X, CUT + 2 * MIN)).toMatchObject({ status: "data_unknown" });
  // A whole missing candle just before the timed exit (its row excluded, the mark on the candle after it -- the
  // one at the exit time): still unknown. (A first draft of v3 took the timed exit here.)
  const missing = [...day.slice(0, n - 1), mark(day[n], CUT - 5 * MIN)];
  expect(trackFuturesCall(call(), missing, quote(150), X, CUT + 2 * MIN)).toMatchObject({ status: "data_unknown" });
  // Excluded minute after the timed exit: the timed exit stands, as before.
  const late = day.slice();
  late[n] = mark(late[n], CUT + 2 * MIN);
  expect(trackFuturesCall(call(), late, quote(150), X, CUT + 3 * MIN)).toMatchObject({ status: "closed_eod", exitPrice: 150 });
  // Clean day: the timed exit, as before.
  expect(trackFuturesCall(call(), day, quote(150), X, CUT + 2 * MIN)).toMatchObject({ status: "closed_eod", exitPrice: 150 });
});

test("a row whose time could not be read (mark spanning the reply) makes the whole life unknown", () => {
  const c5 = candles([[6000, 6080, 5998, 6070], flat], ist("13:05"));
  c5[1] = mark(c5[1], ist("09:00"), ist("13:10"));
  expect(trackFuturesCall(call(), c5, quote(190), X, ist("13:16"))).toMatchObject({ status: "data_unknown", signal: { dataUnknownAt: ist("13:05") } });
});

test("with no live premium it is still closed as unknown (no price is needed); a 1R step before the minute is kept", () => {
  const c5 = candles([[6000, 6055, 5998, 6040], flat]);
  c5[1] = mark(c5[1], ist("13:12"));
  expect(trackFuturesCall(call(), c5, quote(null), X, ist("13:16"))).toMatchObject({ status: "data_unknown", closed: true, targetsHit: [true, false, false] });
});

test("closed as data_unknown it stays so: later clean candles with a target and a live premium change nothing", () => {
  const c5 = candles([flat, flat]);
  c5[1] = mark(c5[1], ist("13:12"));
  const u = trackFuturesCall(call(), c5, quote(150), X, ist("13:16"));
  expect(u.status).toBe("data_unknown");
  const later = candles([flat, flat, [6000, 6080, 5998, 6070], flat]);
  expect(trackFuturesCall(u, later, quote(190), X, ist("15:30"))).toBe(u);
  expect(trackFuturesCall(u, later, quote(190), X, CUT + 5 * MIN)).toBe(u);
});

// ---- B and C. Both trackers end to end, from an Upstox reply with a malformed row ----

const stamp = (hhmm: number) => `${DAY}T${String(Math.floor(hhmm / 60)).padStart(2, "0")}:${String(hhmm % 60).padStart(2, "0")}:00+05:30`;
/** Upstox-format 1-minute rows, newest first, near 6000 (never near any stop or target below). */
function rows(from: number, count: number, low?: { at: number; to: number }): unknown[][] {
  const out: unknown[][] = [];
  for (let i = 0; i < count; i++) {
    const m = from + i;
    const o = 6000 + Math.round(Math.sin(i / 7) * 3);
    const c = o + ((i % 3) - 1);
    out.push([stamp(m), o, Math.max(o, c) + 1, low && low.at === m ? low.to : Math.min(o, c) - 1, c, 100, 9000]);
  }
  return out.reverse();
}
const PRIOR = [-1, -2, -3].map((k) => {
  const d = new Date(Date.parse(`${DAY}T00:00:00Z`) + k * 86_400_000).toISOString().slice(0, 10);
  return rows(540, 870).map((r) => [String(r[0]).replace(DAY, d), ...r.slice(1)]);
}).flat();
const at = (r: unknown[][], hhmm: string) => r.findIndex((x) => String(x[0]).includes(`T${hhmm}:00`));
/** Sends the 12:41 minute twice with different prices: both copies are excluded and the 12:40 candle is marked. */
function differ(r: unknown[][]): unknown[][] {
  const i = at(r, "12:41");
  const other = [...(r[i] as number[])];
  other[4] = (other[4] as number) + 3;
  other[2] = Math.max(other[2] as number, other[4] as number);
  r.splice(i + 1, 0, other);
  return r;
}

function setup(now: number, today: unknown[][], kv: Map<string, string>) {
  vi.useFakeTimers({ now, toFake: ["Date"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    const candles = u.includes("/intraday/") ? today : u.includes("/1minute/") ? PRIOR : [];
    return new Response(JSON.stringify({ status: "success", data: { candles } }));
  }));
  state.key++;
  return { COMMODITY_KV: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) } } as never;
}

test("Ai Happy end to end: a malformed Upstox row inside a futures call's life closes it as data_unknown -- and only that", async () => {
  const NOW = ist("13:02");
  const run = async (today: unknown[][]) => {
    state.logs = { "HAPPY-CRUDEOIL": [call(ist("12:05"))] };
    await runTradeLogAdvanceCheck(setup(NOW, today, new Map([["access_token", "t"]])));
    return state.logs["HAPPY-CRUDEOIL"][0] as TradeLogEntry;
  };
  // Clean reply: nothing reached a stop or a target -- still running.
  expect(await run(rows(540, 243))).toMatchObject({ closed: false, status: "running" });
  // The 12:41 minute sent twice with different prices: unknown, with no exit price.
  const u = await run(differ(rows(540, 243)));
  expect(u).toMatchObject({ closed: true, status: "data_unknown", closedAt: NOW });
  expect(u.exitPrice).toBeUndefined();
  expect(u.signal?.dataUnknownAt).toBe(ist("12:41"));
  // A stop at 12:21, before the bad minute: a normal stop at the live premium.
  const s = await run(differ(rows(540, 243, { at: 12 * 60 + 21, to: 5940 })));
  expect(s).toMatchObject({ closed: true, status: "sl_hit", exitPrice: 150 });
  expect(s.signal?.exitRuleAt).toBe(ist("12:20"));
  // Later checks never touch it again: the cron reads running calls only.
  state.logs = { "HAPPY-CRUDEOIL": [u] };
  await runTradeLogAdvanceCheck(setup(ist("15:30"), rows(540, 391), new Map([["access_token", "t"]])));
  expect(state.logs["HAPPY-CRUDEOIL"][0]).toEqual(u);
});

test("Trade Card end to end: unknown close, an honest push, the ledger row -- and no new call while the mark is in force", async () => {
  const card: CardCall = {
    id: "card-1", symbol: "CRUDEOIL", side: "CE", candleAt: stamp(12 * 60), openedAt: stamp(12 * 60 + 5), entry: 6000, stop: 5980, t1: 6030,
    reason: "test", closed: false, result: null, exit: null, closedAt: null, pnlPts: null, r: null, bestPts: 0, tier: "card",
  };
  const kv = new Map([["access_token", "t"], ["ntfy_topic", "topic"], [TRADE_CARD_LOG_KEY, JSON.stringify({ CRUDEOIL: [card] })]]);
  const NOW = ist("13:12");
  const report = await runTradeCardTracker(setup(NOW, differ(rows(540, 253)), kv));
  const after = JSON.parse(kv.get(TRADE_CARD_LOG_KEY)!).CRUDEOIL[0] as CardCall;
  expect(after).toMatchObject({ closed: true, result: "unknown", exit: null, pnlPts: null, r: null, unknownAt: new Date(ist("12:41")).toISOString(), closedAt: new Date(ist("12:45")).toISOString() });
  expect(report.join(" | ")).toMatch(/CRUDEOIL: no new call: DATA INCOMPLETE/);
  expect(state.pushes.map((p) => p.title)).toEqual(["⚠️ Result unknown: Crude Oil CE -- data incomplete"]);
  expect(state.pushes[0].body).toMatch(/12:41 IST/);
  expect(state.pushes[0].body).not.toMatch(/₹|pts|R\b/);
  const ledger = JSON.parse(await readLedgerJson(setup(NOW, [], kv), 1)) as { rows?: { id: string; e: CardCall }[] } | { id: string; e: CardCall }[];
  const list = Array.isArray(ledger) ? ledger : (ledger.rows ?? []);
  const row = list.find((r) => r.id === "card-1");
  expect(row?.e).toMatchObject({ result: "unknown", exit: null });
  // A later check near the bell with a clean reply: nothing re-decided, nothing pushed, the ledger row unchanged.
  state.pushes = [];
  const before = kv.get(TRADE_CARD_LOG_KEY);
  await runTradeCardTracker(setup(CLOSE - 3 * MIN, rows(540, Math.floor((CLOSE - 3 * MIN - ist("09:00")) / MIN)), kv));
  expect(JSON.parse(kv.get(TRADE_CARD_LOG_KEY)!).CRUDEOIL[0]).toEqual(JSON.parse(before!).CRUDEOIL[0]);
  expect(state.pushes).toEqual([]);
  const again = JSON.parse(await readLedgerJson(setup(CLOSE - 3 * MIN, [], kv), 1));
  expect((Array.isArray(again) ? again : (again.rows ?? [])).filter((r: { id: string }) => r.id === "card-1")).toEqual([row]);
});
