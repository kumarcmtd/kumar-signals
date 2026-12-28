// D2(b) v3, item 4 -- the strict Upstox time rule on GENUINE captured data (not made up): see the fixture's header.
// These are INTRADAY candles (30-minute history and 1-minute). No genuine DAILY Upstox reply has been captured yet, so
// the daily time format is NOT proven by this test; that remains a production-deployment blocker until a genuine daily
// reply is tested the same way.
import { expect, test } from "vitest";
import { parseCandleRows, upstoxTime } from "../../src/candleRows";
import { GENUINE_2026_12_24 } from "../fixtures/upstoxGenuine20261224";

const SAVED_AT = Date.parse("2026-12-26T17:31:00Z");
const lists = Object.entries(GENUINE_2026_12_24);

test("the fixture is what it says: 30 + 30 thirty-minute rows and 120 one-minute rows of 24 Dec 2026", () => {
  expect(lists.map(([k, v]) => [k, v.rows.length])).toEqual([
    ["crude30m", 30],
    ["ng30m", 30],
    ["crude1m", 120],
  ]);
  for (const [, v] of lists) for (const r of v.rows) expect(r[0].startsWith("2026-12-24T")).toBe(true);
});

for (const [name, { tradingSymbol, rows }] of lists) {
  test(`${name} (${tradingSymbol}): every genuine Upstox time string is read, every row is kept, nothing is changed`, () => {
    for (const r of rows) expect(upstoxTime(r[0])).toBe(Date.parse(r[0]));
    for (const order of [rows, [...rows].reverse()]) {
      const { candles, removed } = parseCandleRows(order, `genuine ${name}`, SAVED_AT);
      expect(removed).toEqual([]);
      expect(candles).toHaveLength(rows.length);
      const byTime = new Map(candles.map((c) => [c.date, c]));
      for (const [t, o, h, l, c, v, oi] of rows) expect(byTime.get(t)).toMatchObject({ date: t, open: o, high: h, low: l, close: c, volume: v, oi });
    }
  });
}
