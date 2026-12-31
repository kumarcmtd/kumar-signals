import { describe, expect, it } from "vitest";
import type { Candle } from "../types";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import { atrBefore, buildAiBest2000Frames, calculateAiBest2000TargetRates, detectAiBest2000Breakout, isOpenAiBest2000Call } from "../utils/aiBest2000";
import { futuresForStop, netRs, stopAtRiskCap } from "../utils/aiBest/target";
import { b76 } from "../utils/strategy/black76";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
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

describe("AI-BEST 2000 stop-risk buffer", () => {
  it("widens a very tight structural stop to the ₹1,000 net risk ceiling for one crude lot", () => {
    const buy = 313.55;
    const stop = stopAtRiskCap(buy, 312.70, 100, 0.05, 0.05, 1000, DEFAULT_COSTS);
    expect(stop).not.toBeNull();
    expect(stop!).toBeLessThan(312.70);
    expect(-netRs(buy, Math.max(0, stop! - 0.05), 100, DEFAULT_COSTS)).toBeLessThanOrEqual(1000.5);
  });

  it("withholds a setup when the structural invalidation would exceed the ₹1,000 cap", () => {
    expect(stopAtRiskCap(313.55, 300, 100, 0.05, 0.05, 1000, DEFAULT_COSTS)).toBeNull();
  });
});

describe("AI-BEST 2000 stop futures mapping", () => {
  it("maps a lower CE premium to a lower underlying futures price", () => {
    const expectedFuture = 97;
    const premium = b76(expectedFuture, 100, 0.05, 0.30, true);
    const mapped = futuresForStop(premium, "CE", 100, 0.05, 0.30, 0, 100);
    expect(mapped).not.toBeNull();
    expect(mapped!).toBeCloseTo(expectedFuture, 5);
  });

  it("maps a lower PE premium to a higher underlying futures price", () => {
    const expectedFuture = 103;
    const premium = b76(expectedFuture, 100, 0.05, 0.30, false);
    const mapped = futuresForStop(premium, "PE", 100, 0.05, 0.30, 0, 100);
    expect(mapped).not.toBeNull();
    expect(mapped!).toBeCloseTo(expectedFuture, 5);
  });
});

describe("AI-BEST 2000 closed-call visibility", () => {
  it("hides a stop-loss-closed call from the live card area", () => {
    const slClosed = { closed: true } as Pick<TradeLogEntry, "closed">;
    expect(isOpenAiBest2000Call(slClosed)).toBe(false);
  });

  it("keeps a running call visible", () => {
    const running = { closed: false } as Pick<TradeLogEntry, "closed">;
    expect(isOpenAiBest2000Call(running)).toBe(true);
  });
});


describe("AI-BEST 2000 trend-continuation entries", () => {
  function trendBars(direction: "up" | "down", count = 80): Candle[] {
    const bars = flatBars(count, 5);
    for (let i = 0; i < count; i++) {
      const base = direction === "up" ? 100 + i * 0.03 : 120 - i * 0.03;
      bars[i].open = base - (direction === "up" ? 0.04 : -0.04);
      bars[i].close = base;
      bars[i].high = base + 0.12;
      bars[i].low = base - 0.12;
      bars[i].volume = 100;
    }
    const i = count - 1;
    const base = direction === "up" ? 100 + i * 0.03 : 120 - i * 0.03;
    bars[i].open = direction === "up" ? base - 0.04 : base + 0.04;
    bars[i].close = direction === "up" ? base + 0.25 : base - 0.25;
    bars[i].high = direction === "up" ? base + 0.28 : base + 0.05;
    bars[i].low = direction === "up" ? base - 0.08 : base - 0.28;
    bars[i].volume = 180;
    // Keep the current trigger inside the wider 20-bar range: this specifically
    // exercises the new continuation detector rather than the old 20-bar break.
    const priorSwing = count - 12;
    if (direction === "up") bars[priorSwing].high = bars[priorSwing].close + 0.85;
    else bars[priorSwing].low = bars[priorSwing].close - 0.85;
    return bars;
  }

  it("detects a confirmed CE impulse continuation in an aligned uptrend", () => {
    const found = detectAiBest2000Breakout("CRUDEOIL", 5, trendBars("up"));
    expect(found?.side).toBe("CE");
    expect(found?.method).toBe("TREND CONTINUATION");
    expect(found?.stage).toBe("CONFIRMED");
  });

  it("detects a confirmed PE impulse continuation in an aligned downtrend", () => {
    const found = detectAiBest2000Breakout("NATURALGAS", 5, trendBars("down"));
    expect(found?.side).toBe("PE");
    expect(found?.method).toBe("TREND CONTINUATION");
    expect(found?.stage).toBe("CONFIRMED");
  });
});


describe("AI-BEST 2000 feed display states", () => {
  it("shows received only for recent exchange data", async () => {
    const { classifyAiBest2000Feed } = await import("../utils/aiBest2000");
    expect(classifyAiBest2000Feed(true, 95_000, 100_000, 10_000)).toBe("RECEIVED");
  });
  it("marks old data stale", async () => {
    const { classifyAiBest2000Feed } = await import("../utils/aiBest2000");
    expect(classifyAiBest2000Feed(true, 50_000, 100_000, 10_000)).toBe("STALE");
  });
  it("does not show empty data as received", async () => {
    const { classifyAiBest2000Feed } = await import("../utils/aiBest2000");
    expect(classifyAiBest2000Feed(false, 99_000, 100_000, 10_000)).toBe("WAITING");
  });
});
