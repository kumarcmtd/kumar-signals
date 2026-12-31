import { describe, expect, it } from "vitest";
import type { Candle } from "../types";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import type { McxSession } from "../utils/mcxSession";
import { aiIndusMoveGate, atrBefore, buildAiIndusFrames, detectAiIndusSignal, scanAiIndusTimeframes, postExitVerdict, aiIndusCoach, isEdgeTimeframe, AI_INDUS } from "../utils/aiIndus";
import { aiIndusExit, aiIndusExitReason, aiIndusStop } from "../utils/aiIndusExit";
import { tradePlan } from "../utils/aiBest/target";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import type { OptionCand } from "../utils/aiBest/options";

const pad = (n: number) => String(n).padStart(2, "0");
/** A candle stamped in IST (+05:30), the way Upstox does. */
function istStamp(ms: number): string {
  const t = new Date(ms + 5.5 * 3600_000);
  return t.getUTCFullYear() + "-" + pad(t.getUTCMonth() + 1) + "-" + pad(t.getUTCDate()) + "T" + pad(t.getUTCHours()) + ":" + pad(t.getUTCMinutes()) + ":00+05:30";
}
const IST_OPEN = Date.parse("2026-12-30T09:00:00+05:30");

/** Quiet 1m bars with a chosen half-range, from a given start, in IST. */
function bars(count: number, halfRange: number, startMs: number, tf = 1): Candle[] {
  return Array.from({ length: count }, (_, i) => {
    const base = 100 + Math.sin(i / 3) * 0.05;
    return {
      date: istStamp(startMs + i * tf * 60_000), open: base, high: base + halfRange, low: base - halfRange,
      close: base + 0.01, volume: 100, oi: 0,
    };
  });
}

/** An IGNITION: quiet base, a few wider bars (ATR 5 expands), then one burst candle. */
function ignitionBars(volume: number | null = 400): Candle[] {
  const out = bars(30, 0.25, IST_OPEN);
  for (let i = 24; i <= 28; i++) { out[i].high = out[i].open + 0.5; out[i].low = out[i].open - 0.5; }
  const last = out[29];
  last.open = 100; last.high = 103; last.low = 99.8; last.close = 102.9;
  last.volume = volume === null ? undefined : volume;
  return out;
}

/** ORB: 09:00–09:14 range 99.5–100.5, quiet bars to 09:19, then a close above 100.5. */
function orbBars(): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < 20; i++) {
    const t = IST_OPEN + i * 60_000;
    if (i < 15) out.push({ date: istStamp(t), open: 100, high: 100.5, low: 99.5, close: 100, volume: 100, oi: 0 });
    else out.push({ date: istStamp(t), open: 100, high: 100.3, low: 99.9, close: 100.1, volume: 100, oi: 0 });
  }
  out.push({ date: istStamp(IST_OPEN + 20 * 60_000), open: 100.1, high: 101.05, low: 100.05, close: 101.0, volume: 150, oi: 0 });
  return out;
}

const session = (minutes: number): McxSession => ({ isOpen: true, isPreOpen: false, weekday: 3, minutes, date: "2026-12-30", closeMin: 23 * 60 + 30, closeLabel: "23:30" });

function openEntry(now: number): TradeLogEntry {
  return {
    id: "test-1", strike: 6200, optSide: "CE", entry: 200, targets: [220.84, 233.34, 247.0], stop: 190,
    targetsHit: [false, false, false], status: "running", closed: false, openedAt: now, closedAt: null,
    meta: { label: "AI-INDUS · 5m · CE · IGNITION · 6100 · t", reasons: [], confirmingTimeframes: [] },
  };
}

describe("AI-INDUS ignition detector", () => {
  it("finds an IGNITION candle: range ≥ 1.5 ATR, body ≥ 60%, close in the outer 25%, ATR expanding", () => {
    const found = detectAiIndusSignal("CRUDEOIL", 1, ignitionBars());
    expect(found?.method).toBe("IGNITION");
    expect(found?.side).toBe("CE");
    expect(found?.ageBars).toBe(0);
  });

  it("still fires when the feed carries no volume, and says so", () => {
    const found = detectAiIndusSignal("CRUDEOIL", 1, ignitionBars(null));
    expect(found?.method).toBe("IGNITION");
    expect(found?.volumeKnown).toBe(false);
    expect(found?.relativeVolume).toBeNull();
  });

  it("IGNITION-2 takes a candle the strict IGNITION rejects (body 59%, close in the outer 34%)", () => {
    const bars = ignitionBars();
    const last = bars[bars.length - 1];
    last.open = 100; last.high = 103; last.low = 99.8; last.close = 101.9;
    const found = detectAiIndusSignal("CRUDEOIL", 1, bars);
    expect(found?.method).toBe("IGNITION-2");
    expect(found?.side).toBe("CE");
    expect(found?.reasons[0].startsWith("IGNITION-2:")).toBe(true);
  });

  it("strict IGNITION still wins when both would pass", () => {
    expect(detectAiIndusSignal("CRUDEOIL", 1, ignitionBars())?.method).toBe("IGNITION");
  });

  it("does not fire on quiet bars", () => {
    expect(detectAiIndusSignal("CRUDEOIL", 1, bars(40, 0.25, IST_OPEN))).toBeNull();
  });

  it("needs ATR expansion — a wide bar on a flat ATR is not an ignition", () => {
    const quiet = bars(30, 0.25, Date.parse("2026-12-30T11:00:00+05:30"));
    const last = quiet[29];
    last.open = 100; last.high = 103; last.low = 99.8; last.close = 102.9; last.volume = 400;
    expect(detectAiIndusSignal("CRUDEOIL", 1, quiet)).toBeNull();
  });
});

/** A stair-step uptrend: EMA20 > EMA50, every bar makes a small new high; the last bar breaks out. */
function trendBars(): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < 70; i++) {
    const c = 100 + i * 0.5;
    out.push({ date: istStamp(IST_OPEN + i * 60_000), open: c - 0.2, high: c + 1.5, low: c - 1.5, close: c, volume: 100, oi: 0 });
  }
  const last = out[69];
  last.open = 134.5; last.high = 136.5; last.low = 134.4; last.close = 136;
  return out;
}

describe("AI-INDUS TREND detector (the rally base)", () => {
  it("fires on a 10-bar breakout in an EMA20 > EMA50 uptrend", () => {
    const found = detectAiIndusSignal("CRUDEOIL", 1, trendBars());
    expect(found?.method).toBe("TREND");
    expect(found?.side).toBe("CE");
    expect(found?.reasons[0].startsWith("TREND:")).toBe(true);
  });

  it("does not fire when the EMA stack disagrees with the break", () => {
    const bars = trendBars();
    for (let i = 0; i < 69; i++) { const c = 200 - i * 0.5; bars[i] = { ...bars[i], open: c + 0.2, high: c + 1.5, low: c - 1.5, close: c }; }
    expect(detectAiIndusSignal("CRUDEOIL", 1, bars)?.method ?? null).not.toBe("TREND");
  });

  it("does not fire on a flat market", () => {
    expect(detectAiIndusSignal("CRUDEOIL", 1, bars(80, 0.25, IST_OPEN))?.method ?? null).not.toBe("TREND");
  });
});

describe("AI-INDUS opening range detector", () => {
  it("finds the first close beyond the 09:00–09:15 IST opening range", () => {
    const found = detectAiIndusSignal("CRUDEOIL", 1, orbBars());
    expect(found?.method).toBe("ORB");
    expect(found?.side).toBe("CE");
    expect(found?.level).toBeCloseTo(100.5, 2);
  });

  it("ignores a break after the first 90 minutes", () => {
    const late = orbBars();
    const last = late[late.length - 1];
    last.date = istStamp(IST_OPEN + 200 * 60_000);
    expect(detectAiIndusSignal("CRUDEOIL", 1, late)?.method ?? null).not.toBe("ORB");
  });

  it("scans all seven timeframes and sorts by strength", () => {
    const m1 = ignitionBars(); const c5 = bars(90, 0.25, IST_OPEN, 5); const c30 = bars(24, 0.25, IST_OPEN, 30);
    const now = Date.parse(c30[c30.length - 1].date) + 30 * 60_000 + 1;
    const frames = buildAiIndusFrames(m1, c5, c30, now);
    const list = scanAiIndusTimeframes("CRUDEOIL", frames);
    expect(Object.keys(frames)).toHaveLength(7);
    expect(list.length).toBeGreaterThan(0);
    for (let i = 1; i < list.length; i++) expect(list[i - 1].strength).toBeGreaterThanOrEqual(list[i].strength);
    expect(atrBefore(frames[15], frames[15].length - 1)).not.toBeNull();
  });
});

describe("AI-INDUS plan and gate", () => {
  it("applies the 1.2 x ATR(15m) move gate", () => {
    expect(aiIndusMoveGate(33, 30).ok).toBe(true);
    const blocked = aiIndusMoveGate(60, 30);
    expect(blocked.ok).toBe(false);
    expect(blocked.ratio).toBe(2);
    expect(blocked.reason).toContain("limit 1.2");
    expect(aiIndusMoveGate(33, null).ok).toBe(true);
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

describe("AI-INDUS post-exit verdict", () => {
  const at = (i: number) => IST_OPEN + i * 5 * 60_000;
  function after(bars: { hi: number; lo: number }[], closedAt: number): Candle[] {
    return bars.map((b, i) => ({ date: istStamp(at(i)), open: 100, high: b.hi, low: b.lo, close: (b.hi + b.lo) / 2, volume: 100, oi: 0 }));
  }
  it("says 'missed' when the price ran the call's way after a CE stop-out", () => {
    const closedAt = at(1) + 1000;
    const bars = after([{ hi: 100.2, lo: 99.8 }, { hi: 100.2, lo: 99.8 }, { hi: 112, lo: 100 }, { hi: 118, lo: 111 }, { hi: 120, lo: 116 }], closedAt);
    const v = postExitVerdict("CE", closedAt, bars, 35);
    expect(v?.verdict).toBe("missed");
    expect(v?.text).toContain("Sorry");
  });
  it("says 'saved' when the price kept falling after a CE stop-out", () => {
    const closedAt = at(1) + 1000;
    const bars = after([{ hi: 100.2, lo: 99.8 }, { hi: 100.2, lo: 99.8 }, { hi: 100, lo: 88 }, { hi: 89, lo: 80 }, { hi: 84, lo: 78 }], closedAt);
    const v = postExitVerdict("CE", closedAt, bars, 35);
    expect(v?.verdict).toBe("saved");
    expect(v?.text).toContain("Oh");
  });
  it("is flat when nothing moves, and null without candles or a close time", () => {
    const closedAt = at(1) + 1000;
    const bars = after([{ hi: 100.2, lo: 99.8 }, { hi: 100.2, lo: 99.8 }, { hi: 100.5, lo: 99.5 }], closedAt);
    expect(postExitVerdict("CE", closedAt, bars, 35)?.verdict).toBe("flat");
    expect(postExitVerdict("CE", null, bars, 35)).toBeNull();
    expect(postExitVerdict("CE", closedAt, [], 35)).toBeNull();
  });
});

describe("AI-INDUS entry coach", () => {
  const c15 = (n: number, slope: number): Candle[] => Array.from({ length: n }, (_, i) => {
    const c = 100 + i * slope;
    return { date: istStamp(IST_OPEN + i * 15 * 60_000), open: c - slope, high: c + 1, low: c - 1, close: c, volume: 100, oi: 0 };
  });
  it("says ENTER when the trend is fresh and price is near EMA20", () => {
    const bars = c15(60, 0.2);
    const price = bars[bars.length - 1].close;
    expect(aiIndusCoach(bars, 2, price, null).state).toBe("ENTER");
  });
  it("says WAIT FOR PULLBACK when price is stretched", () => {
    const bars = c15(60, 0.2);
    const price = bars[bars.length - 1].close + 2;
    expect(aiIndusCoach(bars, 2, price, null).state).toBe("WAIT_PULLBACK");
  });
  it("says DON'T CHASE when price is far from EMA20", () => {
    const bars = c15(60, 0.2);
    const price = bars[bars.length - 1].close + 6;
    expect(aiIndusCoach(bars, 2, price, null).state).toBe("DONT_CHASE");
  });
  it("says TREND OVER when price falls back through EMA20", () => {
    const bars = c15(60, 0.2);
    const price = bars[bars.length - 1].close - 4;
    expect(aiIndusCoach(bars, 2, price, null).state).toBe("TREND_OVER");
  });
  it("says NO TREND when the EMA stack is flat", () => {
    const bars = c15(60, 0);
    expect(aiIndusCoach(bars, 2, 100, null).state).toBe("NO_TREND");
  });
  it("has no read without enough candles", () => {
    expect(aiIndusCoach(c15(5, 0.2), 2, 100, null).state).toBe("NO_TREND");
  });
});

describe("AI-INDUS edge timeframes (from the AI Edge report)", () => {
  it("lets Crude Oil open calls on 30m and 1h only, Natural Gas on 1h, 15m and 10m", () => {
    expect(isEdgeTimeframe("CRUDEOIL", 30)).toBe(true);
    expect(isEdgeTimeframe("CRUDEOIL", 60)).toBe(true);
    expect(isEdgeTimeframe("CRUDEOIL", 15)).toBe(false);
    expect(isEdgeTimeframe("CRUDEOIL", 10)).toBe(false);
    expect(isEdgeTimeframe("NATURALGAS", 60)).toBe(true);
    expect(isEdgeTimeframe("NATURALGAS", 15)).toBe(true);
    expect(isEdgeTimeframe("NATURALGAS", 10)).toBe(true);
    expect(isEdgeTimeframe("NATURALGAS", 30)).toBe(false);
    expect(isEdgeTimeframe("NATURALGAS", 5)).toBe(false);
  });
});
