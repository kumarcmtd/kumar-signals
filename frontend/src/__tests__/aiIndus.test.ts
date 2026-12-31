import { describe, expect, it } from "vitest";
import type { Candle } from "../types";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import type { McxSession } from "../utils/mcxSession";
import { aiIndusMoveGate, atrBefore, buildAiIndusFrames, detectAiIndusBreakout, AI_INDUS } from "../utils/aiIndus";
import { aiIndusExit, aiIndusExitReason, aiIndusStop } from "../utils/aiIndusExit";
import { tradePlan } from "../utils/aiBest/target";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import type { OptionCand } from "../utils/aiBest/options";

function flatBars(count: number, tf: number, volume: number | undefined = 100): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const base = 100 + Math.sin(i / 3) * 0.05;
    const dateValue = new Date(Date.UTC(2026, 11, 30, 3, 30) + i * tf * 60_000);
    const pad = (n: number) => String(n).padStart(2, "0");
    const date = dateValue.getUTCFullYear() + "-" + pad(dateValue.getUTCMonth() + 1) + "-" + pad(dateValue.getUTCDate()) + "T" + pad(dateValue.getUTCHours()) + ":" + pad(dateValue.getUTCMinutes()) + ":00+00:00";
    return { date, open: base, high: base + 0.25, low: base - 0.25, close: base + 0.01, volume, oi: 0 };
  });
}

function breakdownBars(volume: number | null = 400): Candle[] {
  const bars = flatBars(30, 1, 100);
  bars[bars.length - 2].close = 100;
  const last = bars[bars.length - 1];
  last.open = 99.8; last.high = 99.9; last.low = 98.8; last.close = 98.9;
  last.volume = volume === null ? undefined : volume; // 400 = 4x the base; null = a feed that carries no volume at all
  return bars;
}

const session = (minutes: number): McxSession => ({ isOpen: true, isPreOpen: false, weekday: 3, minutes, date: "2026-12-30", closeMin: 23 * 60 + 30, closeLabel: "23:30" });

function openEntry(now: number): TradeLogEntry {
  return {
    id: "test-1", strike: 6200, optSide: "CE", entry: 200, targets: [220.84, 233.34, 247.0], stop: 190,
    targetsHit: [false, false, false], status: "running", closed: false, openedAt: now, closedAt: null,
    meta: { label: "AI-INDUS · 5m · CE · DIRECT BREAK · 6100 · t", reasons: [], confirmingTimeframes: [] },
  };
}

describe("AI-INDUS engine", () => {
  it("detects a confirmed PE support breakdown on a completed candle", () => {
    const found = detectAiIndusBreakout("NATURALGAS", 1, breakdownBars());
    expect(found?.side).toBe("PE");
    expect(found?.stage).toBe("CONFIRMED");
    expect(found?.ageBars).toBe(0);
  });

  it("still confirms when the feed carries no volume, and says so", () => {
    const found = detectAiIndusBreakout("NATURALGAS", 1, breakdownBars(null));
    expect(found?.stage).toBe("CONFIRMED");
    expect(found?.volumeKnown).toBe(false);
    expect(found?.relativeVolume).toBeNull();
    expect(found?.reasons.some((r) => r.includes("volume unavailable"))).toBe(true);
  });

  it("keeps a low-volume break at WATCH when volume IS available", () => {
    expect(detectAiIndusBreakout("CRUDEOIL", 5, breakdownBars(100))?.stage).toBe("WATCH");
  });

  it("looks back over the last three completed candles", () => {
    const bars = breakdownBars();
    // Move the breakout candle two bars back and add two quiet candles after it.
    const breakout = bars.pop()!;
    const pad = bars[bars.length - 1];
    bars.push(breakout);
    for (let i = 0; i < 2; i++) {
      const t = Date.parse(bars[bars.length - 1].date) + 60_000;
      bars.push({ date: new Date(t).toISOString(), open: pad.close, high: pad.close + 0.05, low: pad.close - 0.05, close: pad.close, volume: 100, oi: 0 });
    }
    const found = detectAiIndusBreakout("NATURALGAS", 1, bars);
    expect(found).not.toBeNull();
    expect(found?.ageBars).toBe(2);
  });

  it("applies the 1.2 x ATR(15m) move gate", () => {
    expect(aiIndusMoveGate(33, 30).ok).toBe(true);
    const blocked = aiIndusMoveGate(60, 30);
    expect(blocked.ok).toBe(false);
    expect(blocked.ratio).toBe(2);
    expect(blocked.reason).toContain("limit 1.2");
    expect(aiIndusMoveGate(33, null).ok).toBe(true);
  });

  it("builds all seven frames from finished candles", () => {
    const m1 = flatBars(180, 1); const c5 = flatBars(60, 5); const c30 = flatBars(24, 30);
    const now = Date.parse(c30[c30.length - 1].date) + 30 * 60_000 + 1;
    const frames = buildAiIndusFrames(m1, c5, c30, now);
    expect(Object.keys(frames)).toHaveLength(7);
    expect(atrBefore(frames[15], frames[15].length - 1)).not.toBeNull();
  });

  it("turns Rs 2,000 NET into the option premium that delivers it", () => {
    const opt: OptionCand = {
      strike: 6200, side: "CE", moneyness: "ATM", label: "CRUDEOIL 6200 CE · 19 Jan 2027",
      ltp: 200, bid: 199, ask: 200, spreadPct: 0.5, volume: 1000, oi: 1000,
      ivPct: 30, delta: 0.6, gamma: 0.001, thetaSession: -10, ok: true, reasons: [],
    };
    const plan = tradePlan({
      side: "CE", opt, futures: 6200, F: 6200, T: 0.01, invalidation: 6100, atr5: 10, pace: 1,
      lot: 100, tick: 0.1, minutesToClose: 300, costs: DEFAULT_COSTS, s: { targetRs: AI_INDUS.targetRs, mode: "net", lots: 1 },
    });
    expect(plan).not.toBeNull();
    expect(Math.abs((plan?.netRs ?? 0) - 2000)).toBeLessThanOrEqual(1);
    expect(plan!.target).toBeGreaterThan(plan!.buy);
    expect(plan!.target - plan!.buy).toBeGreaterThan(20); // costs push the premium target past 20 points
  });
});

describe("AI-INDUS exits", () => {
  it("takes the nearer of the invalidation premium and entry - 10 points", () => {
    expect(aiIndusStop(185, 200)).toBe(190);
    expect(aiIndusStop(195, 200)).toBe(195);
  });

  it("closes at the time stop after 45 minutes without T1", () => {
    const now = 1_000_000_000;
    const result = aiIndusExit(openEntry(now - 46 * 60_000), 205, now, session(600));
    expect(result?.reason).toBe("time_stop");
    expect(result?.entry.closed).toBe(true);
    expect(result?.entry.exitPrice).toBe(205);
    expect(aiIndusExitReason(result!.entry)).toBe("time_stop");
  });

  it("does not time-stop a call that already touched T1", () => {
    const now = 1_000_000_000;
    const entry = { ...openEntry(now - 46 * 60_000), targetsHit: [true, false, false] as [boolean, boolean, boolean] };
    expect(aiIndusExit(entry, 220, now, session(600))).toBeNull();
  });

  it("closes 15 minutes before the MCX bell", () => {
    const now = 1_000_000_000;
    const result = aiIndusExit(openEntry(now - 5 * 60_000), 205, now, session(23 * 60 + 30 - 10));
    expect(result?.reason).toBe("pre_close");
    expect(result?.entry.status).toBe("closed_eod");
  });

  it("never invents a close without a live premium", () => {
    const now = 1_000_000_000;
    expect(aiIndusExit(openEntry(now - 60 * 60_000), null, now, session(23 * 60 + 30 - 5))).toBeNull();
  });
});
