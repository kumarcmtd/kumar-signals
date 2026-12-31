import { describe, expect, it } from "vitest";
import type { Candle } from "../types";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import { atrBefore, buildAiBest2000Frames, calculateAiBest2000TargetRates, detectAiBest2000Breakout } from "../utils/aiBest2000";
function flatBars(count: number, tf: number): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const base = 100 + Math.sin(i / 3) * 0.05;
    const dateValue = new Date(Date.UTC(2026, 11, 30, 3, 30) + i * tf * 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const date = dateValue.getUTCFullYear() + "-" + pad(dateValue.getUTCMonth() + 1) + "-" + pad(dateValue.getUTCDate()) + "T" + pad(dateValue.getUTCHours()) + ":" + pad(dateValue.getUTCMinutes()) + ":00+00:00";
    return { date, open: base, high: base + 0.25, low: base - 0.25, close: base + 0.01, volume: 100, oi: 0 };
  });
}
describe("AI-BEST 2000 breakout engine", () => {
  it("calculates ATR from bars before the trigger", () => { const bars = flatBars(20, 1); expect(atrBefore(bars, 19)).not.toBeNull(); expect(atrBefore(bars, 10)).toBeNull(); });
  it("detects a confirmed PE support breakdown", () => {
    const bars = flatBars(30, 1); bars[bars.length - 2].close = 100;
    const last = bars[bars.length - 1]; last.open = 99.8; last.high = 99.9; last.low = 98.8; last.close = 98.9; last.volume = 400;
    const found = detectAiBest2000Breakout("NATURALGAS", 1, bars);
    expect(found?.side).toBe("PE"); expect(found?.stage).toBe("CONFIRMED"); expect(found?.method).toBe("DIRECT BREAK");
  });
  it("keeps a low-volume break as WATCH", () => {
    const bars = flatBars(30, 1); bars[bars.length - 2].close = 100;
    const last = bars[bars.length - 1]; last.open = 99.8; last.high = 99.9; last.low = 98.8; last.close = 98.9; last.volume = 100;
    expect(detectAiBest2000Breakout("CRUDEOIL", 5, bars)?.stage).toBe("WATCH");
  });
  it("builds all seven frames from finished MCX candles", () => {
    const m1 = flatBars(180, 1); const c5 = flatBars(60, 5); const c30 = flatBars(24, 30);
    const now = Date.parse(c30[c30.length - 1].date) + 30 * 60_000 + 1;
    const frames = buildAiBest2000Frames(m1, c5, c30, now);
    expect(Object.keys(frames)).toHaveLength(7); expect(frames[1].length).toBeGreaterThan(0); expect(frames[60].length).toBeGreaterThan(0);
  });
  it("does not invent probabilities before comparable calls resolve", () => {
    const records: TradeLogEntry[] = []; const result = calculateAiBest2000TargetRates(records, "PE", 15);
    expect(result.samples).toBe(0); expect(result.rates.every((rate) => rate.percentage === null)).toBe(true);
  });
});
