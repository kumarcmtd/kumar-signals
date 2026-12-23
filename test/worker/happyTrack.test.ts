import { expect, test } from "vitest";
import type { Candle } from "../../frontend/src/types";
import { openNewEntry, type TradeLogEntry } from "../../frontend/src/utils/tradeLogCore";
import { legQuote, trackFuturesCall } from "../../src/happyTrack";

const at = (hhmm: string) => Date.parse(`2026-12-22T${hhmm}:00+05:30`);
const MIN = 60_000;
/** A futures-tracked Ai Happy CALL opened at 13:05: futures entry 6000, stop 5950, 1R 6050, target 6075. */
function call(): TradeLogEntry {
  const e = openNewEntry({ strike: 6000, optSide: "CE", entry: 150, targets: [175, 185, 185], stop: 125 }, at("13:05"));
  return {
    ...e,
    practice: true,
    manage: "futures",
    signal: {
      strategy: "EMA momentum",
      tf: 240,
      at: at("13:00"),
      dataAt: at("13:00"),
      regime: null,
      testedWinPct: 51,
      testedCalls: 53,
      underlying: 6005,
      stopU: 5950,
      targetsU: [6050, 6062.5, 6075],
      premiumRatio: 1,
      netRr: 1.3,
      config: "ema_momentum|240|1|1.5",
      entryU: 6000,
      quoteIn: { at: at("13:05"), ltp: 150, bid: 149.5, ask: 150.5, iv: 35, F: 6000, modelIv: 33, modelPremium: 142 },
    },
  };
}
/** 5-minute futures candles from 13:05: [open, high, low, close]. */
const candles = (ohlc: [number, number, number, number][]): Candle[] => ohlc.map(([o, h, l, c], k) => ({ date: new Date(at("13:05") + k * 5 * MIN).toISOString(), open: o, high: h, low: l, close: c, volume: 1 }));
const flat: [number, number, number, number] = [6000, 6010, 5990, 6000];
const quote = (ltp: number | null) => ({ ltp, bid: ltp === null ? null : ltp - 0.5, ask: ltp === null ? null : ltp + 0.5 });

test("the futures stop closes the call at the live premium, with the quote at exit kept", () => {
  const e = trackFuturesCall(call(), candles([flat, [6000, 6004, 5945, 5948]]), quote(118), "2027-01-14", at("13:16"));
  expect(e).toMatchObject({ closed: true, status: "sl_hit", exitPrice: 118, closedAt: at("13:16") });
  expect(e.signal?.exitRuleAt).toBe(at("13:10"));
  expect(e.signal?.quoteOut).toMatchObject({ ltp: 118, bid: 117.5, ask: 118.5 });
  expect(e.signal?.quoteOut?.modelPremium).toBeGreaterThan(0);
  expect(e.signal?.quotes).toMatchObject({ n: 1, withQuote: 1 });
});

test("a fired rule with no live premium waits for the next check; no futures candles decides nothing", () => {
  const c = call();
  const waiting = trackFuturesCall(c, candles([flat, [6000, 6004, 5945, 5948]]), quote(null), "2027-01-14", at("13:16"));
  expect(waiting.closed).toBe(false);
  const blind = trackFuturesCall(c, null, quote(150), "2027-01-14", at("13:16"));
  expect(blind.closed).toBe(false);
  expect(blind.signal?.quotes?.n).toBe(1);
});

test("1R marks the stop at cost; the target and the timed exit close it", () => {
  const up = trackFuturesCall(call(), candles([flat, [6000, 6055, 5998, 6040]]), quote(172), "2027-01-14", at("13:16"));
  expect(up).toMatchObject({ closed: false, targetsHit: [true, false, false] });
  const target = trackFuturesCall(call(), candles([flat, [6000, 6080, 5998, 6070]]), quote(190), "2027-01-14", at("13:16"));
  expect(target).toMatchObject({ closed: true, status: "target3_hit", targetsHit: [true, true, true], exitPrice: 190 });
  // December: MCX closes at 23:55 (US winter time), so the tested exit is 23:40.
  expect(trackFuturesCall(call(), candles([flat, flat]), quote(140), "2027-01-14", at("23:36")).closed).toBe(false);
  const late = trackFuturesCall(call(), candles([flat, flat]), quote(140), "2027-01-14", at("23:41"));
  expect(late).toMatchObject({ closed: true, status: "closed_eod", exitPrice: 140 });
});

test("other entries are left exactly as they were; a chain leg's quote is read by strike", () => {
  const plain = openNewEntry({ strike: 6000, optSide: "CE", entry: 150, targets: [175, 185, 185], stop: 125 }, at("13:05"));
  expect(trackFuturesCall(plain, candles([flat]), quote(90), "2027-01-14", at("13:16"))).toBe(plain);
  const chain = { rows: [{ strike: 6000, call: { ltp: 150, bid: 149.5, ask: 150.5 }, put: { ltp: 140 } }] };
  expect(legQuote(chain, 6000, "CE")).toEqual({ ltp: 150, bid: 149.5, ask: 150.5 });
  expect(legQuote(chain, 6000, "PE")).toEqual({ ltp: 140, bid: null, ask: null });
  expect(legQuote(chain, 6050, "CE")).toBeNull();
});
