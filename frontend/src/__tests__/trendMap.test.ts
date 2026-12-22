import { expect, test } from "vitest";
import { readTrend } from "../utils/happy/trendMap";
import { TREND_FACTS } from "../utils/happy/trendFacts";
import type { Candle } from "../types";

const IST = 5.5 * 3600_000;
/** Weekday 5-minute candles 9:00-23:30 IST moving `step` a candle; the very last one has `lastVol` volume. */
function candles(days: number, step: number, lastVol = 1000): Candle[] {
  const out: Candle[] = [];
  let px = 6000;
  for (let d = 0, n = 0; n < days; d++) {
    const day = Date.UTC(2026, 10, 2) + d * 86_400_000;
    const wd = new Date(day).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    n++;
    for (let m = 540; m < 1410; m += 5) {
      const o = px;
      px += step + (m % 15 === 0 ? -step * 0.5 : 0);
      out.push({ date: new Date(day + m * 60_000 - IST).toISOString(), open: o, high: Math.max(o, px) + 1, low: Math.min(o, px) - 1, close: px, volume: 1000 });
    }
  }
  out[out.length - 1].volume = lastVol;
  return out;
}
const after = (cs: Candle[]) => Date.parse(cs[cs.length - 1].date) + 6 * 60_000;

test("a steady rise is UP on every timeframe and reads the measured odds for +6", () => {
  const cs = candles(25, 0.8, 3000);
  const r = readTrend("CRUDEOIL", cs, undefined, after(cs));
  expect(r.cells.map((c) => c.label)).toEqual(["5m", "10m", "15m", "30m", "1h", "4h"]);
  expect(r.cells.every((c) => c.state === 1)).toBe(true);
  expect(r.score).toBe(6);
  expect(r.up).toBe(6);
  expect(r.fact).toEqual(TREND_FACTS.CRUDEOIL.find((f) => f.score === 6));
  expect(r.cells[0].vol).toBe(3); // the last 5-minute candle traded 3x its usual volume
});

test("a steady fall is DOWN everywhere", () => {
  const cs = candles(25, -0.8);
  const r = readTrend("NATURALGAS", cs, undefined, after(cs));
  expect(r.score).toBe(-6);
  expect(r.fact?.score).toBe(-6);
});

test("too little history: no 4-hour trend, so no score and no odds", () => {
  const cs = candles(5, 0.8);
  const r = readTrend("CRUDEOIL", cs, undefined, after(cs));
  expect(r.cells.find((c) => c.tf === 240)?.state).toBeNull();
  expect(r.score).toBeNull();
  expect(r.fact).toBeNull();
});

test("the candle still forming is never read", () => {
  const cs = candles(25, 0.8);
  // A wild last candle that has not finished yet must not change anything.
  const forming = { ...cs[cs.length - 1], date: new Date(Date.parse(cs[cs.length - 1].date) + 5 * 60_000).toISOString(), close: 1, low: 1, volume: 99999 };
  const now = Date.parse(forming.date) + 2 * 60_000;
  const a = readTrend("CRUDEOIL", cs, undefined, now);
  const b = readTrend("CRUDEOIL", [...cs, forming], undefined, now);
  expect(b).toEqual(a);
});
