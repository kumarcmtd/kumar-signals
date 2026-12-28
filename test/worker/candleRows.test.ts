// The Upstox candle row check (src/candleRows.ts, Decision 2 variant b, revised): a row that cannot be a candle is
// excluded, never repaired; zero and negative prices are kept; the result never depends on the reply's order; every
// excluded row marks its bar; clean data comes out exactly as before.
import { afterEach, expect, test, vi } from "vitest";
import { resampleCandles } from "../../frontend/src/utils/candleResample";
import { candleQuality, gateBars } from "../../frontend/src/utils/candleQuality";
import { markRemovedRows, parseCandleRows, periodOf, removedRows, tagRemoved, upstoxTime } from "../../src/candleRows";
import type { Candle } from "../../src/env";
import { sortByTime } from "../../src/upstox";
import { excludedSpans, resolveSignal, type BestSignal } from "../../frontend/src/utils/aiBest/history";
import { DEFAULT_COSTS } from "../../frontend/src/utils/strategy/costs";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.resetModules();
});

const stamp = (d: string, m: number) => `${d}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00+05:30`;
/** Real-format rows, newest first like Upstox: [time, open, high, low, close, volume, oi]. */
function day(d: string, from: number, count: number, base: number): unknown[][] {
  const rows: unknown[][] = [];
  for (let i = 0; i < count; i++) {
    const o = base + Math.round(Math.sin(i / 3) * 6), c = o + ((i % 3) - 1) * 2;
    rows.push([stamp(d, from + i), o, Math.max(o, c) + 2, Math.min(o, c) - 2, c, 100 + (i % 7) * 10, 9000]);
  }
  return rows.reverse();
}
/** The mapping before the check, for the byte-identical comparison. */
const oldMap = (rows: unknown[][]): Candle[] => rows.map((c: any[]) => ({ date: c[0], open: c[1], high: c[2], low: c[3], close: c[4], volume: c[5] ?? 0, oi: c[6] ?? 0 }));
const at = (r: unknown[][], hhmm: string) => r.findIndex((x) => String(x[0]).includes(`T${hhmm}:00`));
const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => {});
const NOW = Date.parse("2026-12-24T11:00:00+05:30");
/** Parse, then sort as every caller does. */
const parsed = (rows: unknown[], now = NOW) => {
  const p = parseCandleRows(rows, "t", now);
  sortByTime(p.candles);
  return p;
};
const removedKey = (r: { t: number | null; why: string }[]) => r.map((x) => `${x.t}:${x.why}`).sort();
/** A deterministic shuffle. */
const shuffle = <T>(a: T[], seed = 7): T[] => {
  const b = a.slice();
  let s = seed;
  for (let i = b.length - 1; i > 0; i--) {
    s = (s * 9301 + 49297) % 233280;
    const j = Math.floor((s / 233280) * (i + 1));
    [b[i], b[j]] = [b[j], b[i]];
  }
  return b;
};

// ---- Clean data -------------------------------------------------------------------------------------------------

test("clean rows come out exactly as before, in either reply order, with nothing logged", () => {
  const warn = quiet();
  const newestFirst = day("2026-12-24", 540, 90, 5410);
  const before = oldMap(newestFirst);
  sortByTime(before);
  for (const rows of [newestFirst, newestFirst.slice().reverse(), shuffle(newestFirst)]) {
    const { candles, removed } = parsed(rows);
    expect(JSON.stringify(candles)).toBe(JSON.stringify(before));
    expect(removed).toEqual([]);
    expect(candles.some((c) => c.rowCheck)).toBe(false);
  }
  expect(warn).not.toHaveBeenCalled();
  // No mark anywhere, so every bar list built from them is the plain list (the same object).
  const { candles } = parsed(newestFirst);
  const bars = resampleCandles(candles, 5);
  expect(markRemovedRows(bars, [], periodOf.minutes(5))).toBe(bars);
  expect(gateBars(bars, 5)).toBe(bars);
});

test("volume and OI that are missing or null become 0, exactly as before", () => {
  quiet();
  const rows = [
    ["2026-12-24T09:15:00+05:30", 100, 101, 99, 100.5],
    ["2026-12-24T09:16:00+05:30", 100.5, 101, 100, 100.8, null, null],
    ["2026-12-24T09:17:00+05:30", 100.8, 101, 100, 100.9, 12],
  ];
  const { candles, removed } = parsed(rows);
  expect(removed).toEqual([]);
  expect(candles.map((c) => [c.volume, c.oi])).toEqual([[0, 0], [0, 0], [12, 0]]);
});

// ---- Timestamps -------------------------------------------------------------------------------------------------

test("only Upstox's own time form is read; JavaScript's lenient parser never decides", () => {
  const ok = Date.parse("2026-12-24T09:15:00+05:30");
  expect(upstoxTime("2026-12-24T09:15:00+05:30")).toBe(ok);
  expect(upstoxTime("2026-12-24T09:15:00.000+05:30")).toBe(ok);
  expect(upstoxTime("2024-02-29T09:15:00+05:30")).toBe(Date.parse("2024-02-29T09:15:00+05:30")); // a real leap day
  const refused: unknown[] = [
    "2026-12-24T09:15:00", // no offset: JavaScript reads it as UTC, 5 h 30 min wrong
    "2026-12-24", // date only: JavaScript reads UTC midnight
    "2026-02-30T09:15:00+05:30", // JavaScript rolls it to 2 March
    "2026-02-29T09:15:00+05:30", // not a leap year
    "2026-12-24T24:00:00+05:30", // JavaScript rolls it to the next day
    "2026-12-24T09:60:00+05:30",
    "2026-13-01T09:15:00+05:30",
    "2026-12-24T09:15:30+05:30", // not a whole minute
    "2026-12-24T09:15:00.500+05:30",
    "2026-12-24 09:15:00+05:30", // space instead of T: JavaScript accepts it
    "2026-12-24T09:15:00+0530", // offset without the colon: JavaScript accepts it
    "2026-12-24T03:45:00Z", // another offset: not converted
    "2026-12-24T09:15:00-04:00",
    "Dec 24 2026 09:15", // JavaScript accepts it as UTC
    "+002026-12-24T09:15:00+05:30", // JavaScript accepts the extended year
    " 2026-12-24T09:15:00+05:30",
    "24/12/2026 09:15",
    "",
    "1798083900000",
    1798083900000, // a number is not Upstox's form either
    null,
    undefined,
    {},
  ];
  for (const v of refused) expect(upstoxTime(v), JSON.stringify(v)).toBeNull();
});

test("a row with an unreadable time, or more than a minute in the future, is excluded (never moved)", () => {
  quiet();
  const rows = day("2026-12-24", 540, 120, 5410); // 09:00-10:59, newest first
  (rows[at(rows, "10:15")] as unknown[])[0] = "2026-12-24T10:15:00"; // no offset
  (rows[at(rows, "10:20")] as unknown[])[0] = "2026-02-30T10:20:00+05:30"; // impossible date
  const later = [["2026-12-24T11:01:00+05:30", 1, 2, 0.5, 1.5, 1, 1], ["2026-12-24T11:02:00+05:30", 1, 2, 0.5, 1.5, 1, 1]];
  const { candles, removed } = parsed([...later, ...rows]);
  expect(candles).toHaveLength(119); // 09:00-10:59 without 10:15 and 10:20, plus 11:01 (within a minute of now)
  expect(candles.map((c) => c.date)).not.toContain("2026-12-24T10:15:00");
  expect(candles.map((c) => c.date)).toContain("2026-12-24T11:01:00+05:30");
  expect(removed.filter((r) => r.why === "time")).toHaveLength(3);
});

test("an unreadable time is placed at the older of its two neighbours: the same in both reply orders", () => {
  quiet();
  const rows = day("2026-12-24", 540, 30, 5410);
  (rows[at(rows, "09:10")] as unknown[])[0] = "garbled";
  const nine09 = Date.parse("2026-12-24T09:09:00+05:30");
  expect(parsed(rows).removed).toEqual([{ t: nine09, why: "time" }]);
  expect(parsed(rows.slice().reverse()).removed).toEqual([{ t: nine09, why: "time" }]);
  // At an end of the reply: its only neighbour.
  const edge = day("2026-12-24", 540, 5, 5410); // newest first: 09:04 ... 09:00
  (edge[edge.length - 1] as unknown[])[0] = "garbled"; // the oldest row
  expect(parsed(edge).removed).toEqual([{ t: Date.parse("2026-12-24T09:01:00+05:30"), why: "time" }]);
  expect(parsed(edge.slice().reverse()).removed).toEqual([{ t: Date.parse("2026-12-24T09:01:00+05:30"), why: "time" }]);
  // No readable time anywhere: nothing can carry the mark, so the reply is DATA UNAVAILABLE (see below). An
  // unreadable row in a reply that is in neither order gets no position (null: it marks the newest bar) -- tested
  // with the shuffled replies further down.
  expect(() => parsed([["x", 1, 2, 0, 1]])).toThrow(/none of the 1 candle rows could be used \{"time":1\}/);
});

// ---- Prices, ranges and counts ----------------------------------------------------------------------------------

test("a price that is not a number, an impossible range or a bad count is excluded; nothing is repaired", () => {
  quiet();
  const rows = day("2026-12-24", 540, 60, 5410);
  const set = (hhmm: string, i: number, v: unknown) => ((rows[at(rows, hhmm)] as unknown[])[i] = v);
  set("09:01", 4, null); // close missing
  set("09:02", 1, "5409"); // open as text
  set("09:03", 2, Number.NaN);
  set("09:04", 3, Number.POSITIVE_INFINITY);
  const r5 = rows[at(rows, "09:05")] as number[];
  [r5[2], r5[3]] = [r5[3], r5[2]]; // high and low swapped
  const r6 = rows[at(rows, "09:06")] as number[];
  r6[2] = Math.max(r6[1], r6[4]) - 1; // high below the close/open
  set("09:07", 5, "100"); // volume as text
  set("09:08", 6, -5); // negative OI
  (rows as unknown[]).push(["2026-12-24T09:09:00+05:30", 1, 2]); // too short -- and a second copy of 09:09
  (rows as unknown[]).push("not a row");
  const { candles, removed } = parsed(rows);
  const why = Object.fromEntries(["price", "range", "count", "shape", "repeat"].map((w) => [w, removed.filter((r) => r.why === w).length]));
  // 09:09 also came as a malformed row, so its valid-looking copy is not used either (counted as a repeat).
  expect(why).toEqual({ price: 4, range: 2, count: 2, shape: 2, repeat: 1 });
  expect(candles).toHaveLength(51);
  expect(candles.map((c) => c.date)).not.toContain("2026-12-24T09:09:00+05:30");
  // Every kept candle is exactly an Upstox row, unchanged.
  const orig = new Map(oldMap(day("2026-12-24", 540, 60, 5410)).map((c) => [c.date, JSON.stringify(c)]));
  for (const c of candles) expect(JSON.stringify(c)).toBe(orig.get(c.date));
});

test("zero and negative prices are kept unchanged (genuine negative crude prices exist), and counted in the log", () => {
  const warn = quiet();
  const rows = [
    ["2020-04-20T23:00:00+05:30", -10, -5, -40.32, -37.63, 500, 900], // a negative candle with a valid range
    ["2020-04-20T23:01:00+05:30", 0, 1, 0, 0.5, 10, 900], // a zero low
    ["2020-04-20T23:02:00+05:30", 1, 1.5, 0.5, 1.2, 10, 900],
  ];
  const { candles, removed } = parsed(rows, Date.parse("2020-04-21T00:00:00+05:30"));
  expect(removed).toEqual([]);
  expect(JSON.stringify(candles)).toBe(JSON.stringify(oldMap(rows)));
  expect(String(warn.mock.calls[0][0])).toContain("2 kept with a zero or negative price");
  // An impossible negative candle is still impossible.
  const neg = parsed([["2020-04-20T23:01:00+05:30", -37, -36, -40, -38, 1, 1], ["2020-04-20T23:00:00+05:30", -10, -50, -40, -37, 1, 1]], Date.parse("2020-04-21T00:00:00+05:30"));
  expect(neg.removed).toEqual([{ t: Date.parse("2020-04-20T23:00:00+05:30"), why: "range" }]);
  expect(neg.candles.map((c) => c.close)).toEqual([-38]); // the possible negative candle is kept as sent
});

test("a reply that is not a list is DATA UNAVAILABLE, as before", () => {
  expect(() => parseCandleRows({ candles: [] }, "t")).toThrow(/DATA UNAVAILABLE/);
  expect(() => parseCandleRows(null, "t")).toThrow(/DATA UNAVAILABLE/);
});

// ---- Duplicate minutes ------------------------------------------------------------------------------------------

test("a reply with rows but none usable is DATA UNAVAILABLE with the reasons (never an empty list that reads as 'market closed')", () => {
  quiet();
  const r = day("2026-12-24", 540, 3, 5400);
  const noOffset = r.map((x) => [String(x[0]).replace("+05:30", ""), ...x.slice(1)]);
  expect(() => parseCandleRows(noOffset, "1-minute intraday X", NOW)).toThrow('Upstox 1-minute intraday X: none of the 3 candle rows could be used {"time":3} — DATA UNAVAILABLE');
  const pair = [r[0], [r[0][0], 1, 2, 0.5, 1.5, 1, 1]];
  expect(() => parseCandleRows(pair, "1-minute intraday X", NOW)).toThrow('none of the 2 candle rows could be used {"repeat":2}');
  // An empty reply (before 09:00) is still just empty; one usable row is enough.
  expect(parseCandleRows([], "x", NOW).candles).toEqual([]);
  expect(parseCandleRows([r[0], [r[1][0], null, 1, 1, 1, 1, 1]], "x", NOW).candles).toHaveLength(1);
});

test("identical copies of a minute are one candle: used once, logged, not marked -- in either order", () => {
  const warn = quiet();
  const rows = day("2026-12-24", 540, 30, 5410);
  const i = at(rows, "09:12");
  rows.splice(i, 0, [...(rows[i] as unknown[])]);
  for (const r of [rows, rows.slice().reverse()]) {
    const { candles, removed } = parsed(r);
    expect(removed).toEqual([]);
    expect(candles).toHaveLength(30);
    expect(candles.filter((c) => c.date.includes("T09:12")).length).toBe(1);
  }
  expect(String(warn.mock.calls[0][0])).toContain("1 identical repeat used once");
});

test("a minute sent twice with different values: every copy excluded, whichever order Upstox replies in", () => {
  quiet();
  const rows = day("2026-12-24", 540, 30, 5410);
  const i = at(rows, "09:12");
  const other = [...(rows[i] as number[])];
  other[4] = (other[4] as number) + 1; // a different close
  other[2] = Math.max(other[2] as number, other[4] as number);
  const a = [...rows.slice(0, i), other, ...rows.slice(i)]; // the different copy sent first
  const b = [...rows.slice(0, i + 1), other, ...rows.slice(i + 1)]; // ... or second
  const t = Date.parse("2026-12-24T09:12:00+05:30");
  const results = [a, b, a.slice().reverse(), b.slice().reverse(), shuffle(a, 3), shuffle(b, 11)].map((r) => parsed(r));
  for (const { candles, removed } of results) {
    expect(candles.map((c) => c.date)).not.toContain("2026-12-24T09:12:00+05:30");
    expect(candles).toHaveLength(29);
    expect(removed).toEqual([{ t, why: "repeat" }, { t, why: "repeat" }]);
    expect(JSON.stringify(candles)).toBe(JSON.stringify(results[0].candles));
  }
  // Two identical copies and one different: all three excluded.
  const c3 = [...rows.slice(0, i), other, [...(rows[i] as unknown[])], ...rows.slice(i)];
  expect(parsed(c3).removed.filter((r) => r.why === "repeat")).toHaveLength(3);
});

test("the same reply in any order gives the same candles and the same excluded rows", () => {
  quiet();
  const rows = day("2026-12-24", 540, 120, 5410);
  (rows[at(rows, "09:30")] as unknown[])[4] = null;
  (rows[at(rows, "10:05")] as unknown[])[0] = "garbled";
  const r = rows[at(rows, "10:40")] as number[];
  [r[2], r[3]] = [r[3], r[2]];
  const dup = [...(rows[at(rows, "10:50")] as number[])];
  dup[1] = (dup[1] as number) + 0.5;
  dup[2] = Math.max(dup[2] as number, dup[1] as number);
  rows.push(dup);
  const base = parsed(rows);
  // Newest first and oldest first (the orders Upstox uses): the same candles and the same excluded rows.
  const reversed = parsed(rows.slice().reverse());
  expect(JSON.stringify(reversed.candles)).toBe(JSON.stringify(base.candles));
  expect(removedKey(reversed.removed)).toEqual(removedKey(base.removed));
  // Any other order: the same candles; a row with an unreadable time can no longer be placed by its neighbours, so it
  // marks the newest bar (in force) instead of an arbitrary one -- it fails closed.
  for (const order of [shuffle(rows, 5), shuffle(rows, 99)]) {
    const p = parsed(order);
    expect(JSON.stringify(p.candles)).toBe(JSON.stringify(base.candles));
    expect(removedKey(p.removed)).toEqual(removedKey([...base.removed.filter((r) => r.why !== "time"), { t: null, why: "time" }]));
    const bars = markRemovedRows(resampleCandles(p.candles, 5), p.removed, periodOf.minutes(5));
    expect(bars[bars.length - 1].rowCheck?.missing).toBe(1);
    expect(candleQuality(bars, 5).inForce).toBe(true);
    // Its minute could be any: the mark spans the whole list (oldest bar to newest bar).
    expect(bars[bars.length - 1].rowCheck).toMatchObject({ first: Date.parse(bars[0].date), last: Date.parse(bars[bars.length - 1].date) });
  }
});

test("a minute sent twice with one copy malformed: neither copy is used (the valid-looking one is not preferred)", () => {
  quiet();
  const rows = day("2026-12-24", 540, 30, 5410);
  const i = at(rows, "09:12");
  const bad = [...(rows[i] as unknown[])];
  bad[4] = null; // the other copy has no close
  const nine12 = Date.parse("2026-12-24T09:12:00+05:30");
  const clean = parsed(rows).candles.filter((c) => c.date !== "2026-12-24T09:12:00+05:30");
  // The malformed copy before or after the valid one, in a newest-first and an oldest-first reply: always the same.
  for (const order of [[...rows.slice(0, i), bad, ...rows.slice(i)], [...rows.slice(0, i + 1), bad, ...rows.slice(i + 1)]]) {
    for (const reply of [order, order.slice().reverse()]) {
      const p = parsed(reply);
      expect(JSON.stringify(p.candles)).toBe(JSON.stringify(clean));
      expect(removedKey(p.removed)).toEqual(removedKey([{ t: nine12, why: "price" }, { t: nine12, why: "repeat" }]));
      const marked = markRemovedRows(p.candles, p.removed, periodOf.minutes(1)).filter((b) => b.rowCheck);
      expect(marked.map((b) => [b.date, b.rowCheck])).toEqual([["2026-12-24T09:13:00+05:30", { missing: 1, invalid: 0, repeated: 1, first: nine12, last: nine12 }]]);
    }
  }
  // Two copies malformed the same way: both excluded for their own reason (no valid copy to set aside).
  expect(removedKey(parsed([...rows.slice(0, i), bad, bad, ...rows.slice(i + 1)]).removed)).toEqual(removedKey([{ t: nine12, why: "price" }, { t: nine12, why: "price" }]));
});

// ---- Marks ------------------------------------------------------------------------------------------------------

test("each excluded row marks the bar of its own period, with its kind and minute; nothing else changes", () => {
  quiet();
  const rows = day("2026-12-24", 540, 120, 5410);
  (rows[at(rows, "10:41")] as unknown[])[4] = null; // missing price
  const r = rows[at(rows, "10:42")] as number[];
  [r[2], r[3]] = [r[3], r[2]]; // impossible
  const { candles, removed } = parsed(rows);
  const clean = resampleCandles(candles, 5);
  const bars = markRemovedRows(clean, removed, periodOf.minutes(5));
  expect(bars).not.toBe(clean);
  const marked = bars.filter((b) => b.rowCheck);
  expect(marked.map((b) => b.date)).toEqual(["2026-12-24T10:40:00+05:30"]);
  expect(marked[0].rowCheck).toEqual({ missing: 1, invalid: 1, repeated: 0, first: Date.parse("2026-12-24T10:41:00+05:30"), last: Date.parse("2026-12-24T10:42:00+05:30") });
  // The values of every bar are the same as without the marks; the cached list was not changed in place.
  expect(JSON.stringify(bars.map(({ rowCheck: _, ...b }) => b))).toBe(JSON.stringify(clean));
  expect(clean.some((b) => b.rowCheck)).toBe(false);
});

test("a row whose period has no bar marks the next bar of the same day, else the one before, else the next one", () => {
  const bar = (iso: string): Candle => ({ date: iso, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1, oi: 1 });
  const bars = [bar("2026-12-23T23:25:00+05:30"), bar("2026-12-24T09:00:00+05:30"), bar("2026-12-24T09:10:00+05:30")];
  const p5 = periodOf.minutes(5);
  const markedAt = (t: string | null) => markRemovedRows(bars, [{ t: t === null ? null : Date.parse(t), why: "price" }], p5).findIndex((b) => b.rowCheck);
  expect(markedAt("2026-12-24T09:06:00+05:30")).toBe(2); // 09:05 has no bar: the next bar of the same day
  expect(markedAt("2026-12-24T09:13:00+05:30")).toBe(2); // its own bar
  expect(markedAt("2026-12-24T09:20:00+05:30")).toBe(2); // no later bar that day: the one before
  expect(markedAt("2026-12-23T23:28:00+05:30")).toBe(0); // its own bar on the previous day
  expect(markedAt("2026-12-23T23:40:00+05:30")).toBe(0); // after the last bar of that day: the one before, same day
  expect(markedAt("2026-12-23T09:00:00+05:30")).toBe(0); // a day with no bar before it: the next bar
  expect(markedAt(null)).toBe(2); // minute unknown: the newest bar (in force) ...
  // ... with a span over the whole list, since its minute could be any of them.
  expect(markRemovedRows(bars, [{ t: null, why: "time" }], p5)[2].rowCheck).toEqual({ missing: 1, invalid: 0, repeated: 0, first: Date.parse(bars[0].date), last: Date.parse(bars[2].date) });
});

test("a row whose minute is unknown: an AI-BEST paper signal open in that list becomes 'unknown', never decided without it", () => {
  quiet();
  const rows = day("2026-12-24", 540, 30, 5410); // 09:00-09:29
  (rows[at(rows, "09:20")] as unknown[])[0] = "garbled";
  const p = parsed(shuffle(rows, 5)); // neither order: the row's position says nothing about its minute
  expect(p.removed).toEqual([{ t: null, why: "time" }]);
  const minutes = markRemovedRows(p.candles, p.removed, periodOf.minutes(1));
  const bars1 = minutes.map((c) => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume }));
  // A trigger minute whose own high stays below a later high: that later high is the target, reached after it.
  const k = bars1.findIndex((b, i) => i >= 2 && b.h < Math.max(...bars1.slice(i + 1).map((x) => x.h)));
  expect(k).toBeGreaterThanOrEqual(2);
  const T = bars1[k].t;
  const later = Math.max(...bars1.slice(k + 1).map((b) => b.h));
  const sig: BestSignal = { id: "x", sym: "CRUDEOIL", side: "CE", setup: "breakout", tf: 1, at: T, score: 80, option: "", strike: 5400, expiry: "2027-01-15", fut: 5410, futStop: 5300, futT1: later - 1, futTarget: later, buy: 150, target: 172, stop: 140, qty: 100, netTargetRs: 2000, maxLossRs: 1100, timeExitAt: T + 60 * 60_000, sigma: 0.35, T: 15 / 252, basis: 0, half: 0.002, slip: 0, costs: DEFAULT_COSTS, validated: false, status: "open" };
  const now = Date.parse("2026-12-24T09:31:00+05:30");
  expect(resolveSignal(sig, bars1, now).status).toBe("target"); // what it would say without the mark
  expect(resolveSignal(sig, bars1, now, excludedSpans(minutes)).status).toBe("unknown");
});

test("an excluded daily row: the bar before it is marked and the daily history is withheld (no stale close)", () => {
  quiet();
  const rows: unknown[][] = [];
  for (let i = 0; i < 60; i++) {
    const d = new Date(Date.UTC(2026, 9, 1) + i * 86_400_000).toISOString().slice(0, 10);
    rows.push([`${d}T00:00:00+05:30`, 5000 + i, 5010 + i, 4990 + i, 5005 + i, 1000, 9000]);
  }
  (rows[rows.length - 1] as unknown[])[4] = null; // the newest day's close missing
  const now = Date.parse("2026-12-01T10:00:00+05:30");
  const p = parsed(rows.slice().reverse(), now);
  const daily = markRemovedRows(p.candles, p.removed, periodOf.day);
  expect(daily).toHaveLength(59);
  expect(daily[58].rowCheck?.missing).toBe(1);
  expect(gateBars(daily, "1D")).toEqual({ error: expect.stringMatching(/^DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row/) });
});

test("the excluded rows travel with the list object (caches hand out that same object)", () => {
  const list: Candle[] = [];
  expect(removedRows(list)).toEqual([]);
  tagRemoved(list, [{ t: 1, why: "price" }]);
  expect(removedRows(list)).toEqual([{ t: 1, why: "price" }]);
  expect(removedRows([...list])).toEqual([]); // a copy is a different list
  expect(tagRemoved([], [])).toEqual([]);
});

test("marks survive the shared intraday copy: another isolate reading it gets the same excluded rows", async () => {
  quiet();
  vi.useFakeTimers({ now: new Date("2026-12-24T10:00:30+05:30"), toFake: ["Date"] });
  const rows = day("2026-12-24", 540, 60, 5410);
  (rows[at(rows, "09:41")] as unknown[])[4] = null;
  const store = new Map<string, string>();
  const kv = { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => void store.set(k, v) } as unknown as KVNamespace;
  let calls = 0;
  vi.stubGlobal("fetch", vi.fn(async () => {
    calls++;
    return new Response(JSON.stringify({ status: "success", data: { candles: rows } }));
  }));
  const isolate = async () => {
    vi.resetModules();
    const m = await import("../../src/upstox");
    m.bindSharedCache({ COMMODITY_KV: kv } as never);
    return { m, rows: await import("../../src/candleRows") };
  };
  const a = await isolate();
  const first = (await a.m.getIntradayCandles("t", "K"))!;
  expect(a.rows.removedRows(first)).toEqual([{ t: Date.parse("2026-12-24T09:41:00+05:30"), why: "price" }]);
  const b = await isolate();
  const second = (await b.m.getIntradayCandles("t", "K"))!;
  expect(calls).toBe(1); // read from the shared copy
  expect(b.rows.removedRows(second)).toEqual([{ t: Date.parse("2026-12-24T09:41:00+05:30"), why: "price" }]);
  expect(JSON.stringify(second)).toBe(JSON.stringify(first));
});

test("the shared rule: a mark is in force only on the bars of the last 2 hours of trading (counted in bars)", () => {
  const bars = resampleCandles(oldMap(day("2026-12-24", 540, 240, 5410).reverse()), 5); // 48 five-minute bars
  const markAt = (i: number) => bars.map((b, k) => (k === i ? { ...b, rowCheck: { missing: 1, invalid: 0, repeated: 0, first: 1, last: 1 } } : b));
  expect(candleQuality(markAt(bars.length - 25), 5).inForce).toBe(true); // 25 = ceil(120/5) + 1
  expect(candleQuality(markAt(bars.length - 26), 5).inForce).toBe(false);
  expect(candleQuality(markAt(bars.length - 26), 5).bars).toBe(1); // still counted (shown, not withheld)
});
