import { describe, expect, test } from "vitest";
import type { Bar } from "../utils/strategy/series";
import { makeSeries } from "../utils/radar/series";
import { reversal } from "../utils/aiBest/reversal";
import { breakout } from "../utils/aiBest/breakout";
import { momentum, vwapCross } from "../utils/aiBest/momentum";
import { impulse } from "../utils/aiBest/impulse";
import { scanFrame } from "../utils/aiBest/scan";
import { sessionVwap } from "../utils/aiBest/levels";
import type { FastFrame, Level } from "../utils/aiBest/kit";

// AI-BEST fast setups on hand-made 1-minute candles (made-up prices, never results).
const T0 = Date.parse("2026-11-02T05:00:00Z");
const bar = (i: number, o: number, h: number, l: number, c: number, v = 100): Bar => ({ t: T0 + i * 60_000, o, h, l, c, v });
function chop(n: number, mid: number, amp: number): Bar[] {
  const out: Bar[] = [];
  for (let i = 0; i < n; i++) {
    const o = mid + (i % 2 ? amp : -amp) / 2;
    const c = mid + (i % 2 ? -amp : amp) / 2;
    out.push(bar(i, o, Math.max(o, c) + amp / 4, Math.min(o, c) - amp / 4, c));
  }
  return out;
}
const push = (bars: Bar[], rows: number[][]) => rows.reduce((b, [o, h, l, c]) => [...b, bar(b.length, o, h, l, c)], bars);
const frame = (bars: Bar[]): FastFrame => ({ tf: 1, s: makeSeries(bars, 1), t: bars.length - 1 });
const SUPPORT: Level[] = [{ price: 100, kind: "support", tests: 3, label: "support tested 3×" }];
const noVwap = () => NaN;

// Chop around 101.5, a slide to the support, a wick through it that closes back above, then a strong close.
const SLIDE = push(chop(40, 101.5, 0.4), [
  [101.5, 101.55, 101.0, 101.05],
  [101.05, 101.1, 100.6, 100.65],
  [100.65, 100.7, 100.3, 100.35],
  [100.35, 100.6, 100.25, 100.5],
  [100.5, 100.55, 100.2, 100.3],
]);
const VISIT = push(SLIDE, [[100.3, 100.45, 99.9, 100.4]]);
const TRIG = push(VISIT, [[100.4, 101.0, 100.35, 100.95]]);

describe("A / B: support reversal and resistance rejection", () => {
  test("WATCH at the support after a rejection wick; TRIGGERED only on the strong close above the last 3 highs", () => {
    const w = reversal(frame(VISIT), "CE", SUPPORT, noVwap)!;
    expect(w.stage).toBe("WATCH");
    expect(w.triggerAt).toBeNull();
    const t = reversal(frame(TRIG), "CE", SUPPORT, noVwap)!;
    expect(t.stage).toBe("TRIGGERED");
    expect(t.id).toBe("supportReversal");
    expect(t.invalidation).toBeLessThan(99.9);
    expect(t.evidence.find((e) => e.label.includes("wick"))?.ok).toBe(true);
  });
  test("touching the support alone is never a trigger, and a close through it kills the setup", () => {
    const touch = push(SLIDE, [[100.3, 100.35, 100.05, 100.1]]);
    expect(reversal(frame(touch), "CE", SUPPORT, noVwap)?.stage ?? "none").not.toBe("TRIGGERED");
    const broken = push(VISIT, [[100.4, 100.45, 99.3, 99.4]]);
    expect(reversal(frame(broken), "CE", SUPPORT, noVwap)).toBeNull();
  });
  test("the mirror image gives a resistance rejection (PE)", () => {
    const m = TRIG.map((b) => ({ ...b, o: 200 - b.o, h: 200 - b.l, l: 200 - b.h, c: 200 - b.c }));
    const r = reversal(frame(m), "PE", [{ price: 100, kind: "resistance", tests: 3, label: "resistance tested 3×" }], noVwap)!;
    expect(r.id).toBe("resistanceRejection");
    expect(r.stage).toBe("TRIGGERED");
  });
});

describe("C: breakout from a tight base", () => {
  // Normal swings, then 20 quiet candles inside 100.0-100.6, then a range-expansion close above the base.
  let wide: Bar[] = [];
  for (let i = 0; i < 40; i++) wide.push(bar(i, 100 + (i % 2 ? 0.4 : -0.4), 100.9, 99.7, 100 + (i % 2 ? -0.4 : 0.4)));
  for (let i = 0; i < 20; i++) wide = push(wide, [[100.3, 100.6, 100.0, 100.3 + (i % 2 ? 0.1 : -0.1)]]);
  const BASE = wide;
  const BRK = push(BASE, [[100.4, 101.9, 100.35, 101.85]]);
  test("compression pressing the top is a WATCH; the expansion close is TRIGGERED", () => {
    const pressed = push(BASE, [[100.4, 100.62, 100.35, 100.58]]);
    expect(breakout(frame(pressed), "CE", [])?.stage).toBe("WATCH");
    const b = breakout(frame(BRK), "CE", [])!;
    expect(b.stage).toBe("TRIGGERED");
    expect(b.id).toBe("breakout");
  });
  test("a close back inside the base fails the breakout", () => {
    const fail = push(BRK, [[101.85, 101.9, 100.2, 100.3]]);
    expect(breakout(frame(fail), "CE", [])).toBeNull();
  });
});

describe("E / F / D: VWAP, momentum and the catalyst impulse", () => {
  test("VWAP reclaim needs a 1 five-minute-ATR dip below VWAP first, then a strong close back above", () => {
    const bars = push(chop(40, 100, 0.3), [
      [100, 100.05, 99.2, 99.25],
      [99.25, 99.3, 98.9, 99.0],
      [99.0, 99.5, 98.95, 99.45],
      [99.45, 100.4, 99.4, 100.35],
    ]);
    const vw = sessionVwap(bars);
    const vwapAt = (ms: number) => vw[Math.min(bars.length - 1, Math.max(0, Math.round((ms - T0) / 60_000) - 1))];
    const x = vwapCross(frame(bars), "CE", vwapAt, 0.8)!;
    expect(x.id).toBe("vwapReclaim");
    expect(x.stage).toBe("TRIGGERED");
  });
  test("momentum expansion: three higher closes on wide bodies after quiet candles", () => {
    const bars = push(chop(40, 100, 0.2), [
      [100, 100.6, 99.95, 100.55],
      [100.55, 101.2, 100.5, 101.15],
      [101.15, 101.9, 101.1, 101.85],
    ]);
    const m = momentum(frame(bars), "CE", noVwap, 1)!;
    expect(m).not.toBeNull();
    expect(["WATCH", "TRIGGERED"]).toContain(m.stage);
  });
  test("catalyst impulse: nothing without a catalyst; with one, an impulse then a controlled pullback and a close above", () => {
    const base = chop(40, 100, 0.2);
    const at = base[base.length - 1].t + 60_000;
    const bars = push(base, [
      [100, 100.6, 99.95, 100.55],
      [100.55, 101.2, 100.5, 101.15],
      [101.15, 101.25, 100.8, 100.85],
      [100.85, 100.9, 100.6, 100.7],
      [100.7, 101.3, 100.65, 101.28],
    ]);
    expect(impulse(frame(bars), "CE", null, 1)).toBeNull();
    const cat = { at, dir: 1 as const, label: "test catalyst", strength: 80 };
    const x = impulse(frame(bars), "CE", cat, 1)!;
    expect(x.stage).toBe("TRIGGERED");
    expect(impulse(frame(bars), "PE", cat, 1)).toBeNull();
  });
});

describe("no look-ahead", () => {
  test("scanning candle t of the full series equals scanning a series that ends at t", () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const bars: Bar[] = [];
    let p = 100;
    for (let i = 0; i < 500; i++) {
      const o = p;
      p = Math.max(50, p + (rnd() - 0.5) * 0.8 + (i % 97 < 6 ? 0.5 : 0));
      bars.push({ t: T0 + i * 60_000, o, h: Math.max(o, p) + rnd() * 0.3, l: Math.min(o, p) - rnd() * 0.3, c: p, v: 50 + Math.round(rnd() * 200) });
    }
    const full = makeSeries(bars, 1);
    const vw = sessionVwap(bars);
    const vwapAt = (ms: number) => vw[Math.min(bars.length - 1, Math.max(0, Math.round((ms - T0) / 60_000) - 1))];
    const levels: Level[] = [
      { price: 98, kind: "support", tests: 2, label: "support" },
      { price: 103, kind: "resistance", tests: 2, label: "resistance" },
    ];
    let compared = 0;
    for (let t = 60; t < 500; t += 11) {
      const ctx = { levels, vwapAt, atr5: 1, catalyst: { at: bars[t - 3].t, dir: 0 as const, label: "event", strength: 60 } };
      const a = scanFrame({ tf: 1, s: full, t }, ctx);
      const b = scanFrame({ tf: 1, s: makeSeries(bars.slice(0, t + 1), 1), t }, ctx);
      expect(a).toEqual(b);
      compared += a.length;
    }
    expect(compared).toBeGreaterThan(0);
  });
});
