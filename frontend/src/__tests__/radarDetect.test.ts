import { describe, expect, test } from "vitest";
import type { Bar } from "../utils/strategy/series";
import { pivots } from "../utils/radar/pivots";
import { makeSeries } from "../utils/radar/series";
import { scanSeries, opportunityRadar } from "../utils/radar/opportunityRadar";
import type { RadarState } from "../utils/radar/detectors";
import type { Candle } from "../types";

// Opportunity Radar detectors on hand-made 15-minute candles (made-up prices, never results).
const T0 = Date.parse("2026-11-02T03:30:00Z");
function path(points: number[], per = 6, v = 100): Bar[] {
  const out: Bar[] = [];
  let prev = points[0];
  for (let k = 1; k < points.length; k++)
    for (let j = 1; j <= per; j++) {
      const c = points[k - 1] + ((points[k] - points[k - 1]) * j) / per;
      out.push({ t: T0 + out.length * 900_000, o: prev, h: Math.max(prev, c) + 0.3, l: Math.min(prev, c) - 0.3, c, v });
      prev = c;
    }
  return out;
}
const add = (bars: Bar[], o: number, h: number, l: number, c: number, v = 100) => [...bars, { t: bars[bars.length - 1].t + 900_000, o, h, l, c, v }];
const scan = (bars: Bar[]) => scanSeries(makeSeries(bars, 15), bars.length - 1);
const states = (bars: Bar[]) => scan(bars).obs.map((o) => o.state);
const find = (bars: Bar[], st: RadarState) => scan(bars).obs.find((o) => o.state === st);
/** The same candles upside down: every bullish structure becomes its bearish mirror. */
const mirror = (bars: Bar[]) => bars.map((b) => ({ ...b, o: 300 - b.o, h: 300 - b.l, l: 300 - b.h, c: 300 - b.c }));

// A support zone near 100 tested three times, price back at 101.5; a resistance near 108 tested three times below it.
const BASE = path([103, 100, 106, 100.2, 105.8, 100.1, 106, 101.5]);
const RES = path([100, 108, 102, 108.1, 104, 108, 105.5, 107.9, 106.5]);
const BIG = (b: Bar[]) => add(b, 106.6, 111, 106.4, 110.8);

describe("pivots and zones", () => {
  test("a swing point is only known once its right-hand candles have closed (no repaint)", () => {
    const all = pivots(BASE);
    for (const t of [20, 30, 40]) {
      const prefix = pivots(BASE.slice(0, t + 1)).filter((p) => p.known <= t);
      expect(prefix).toEqual(all.filter((p) => p.known <= t));
    }
  });
  test("nearby swing lows form ONE zone, and tests count only after price left it", () => {
    const { zones } = scan(BASE);
    const at100 = zones.filter((z) => z.lower <= 100.2 && z.upper >= 99.8);
    expect(at100).toHaveLength(1);
    expect(at100[0].tests).toBeGreaterThanOrEqual(3);
    expect(zones.length).toBeLessThanOrEqual(9);
    // No zone chains into a wide band: at most 0.7 ATR wide.
    const s = makeSeries(BASE, 15);
    for (const z of zones) expect(z.upper - z.lower).toBeLessThanOrEqual(0.7 * s.atr[BASE.length - 1] + 1e-9);
  });
  test("a broken resistance becomes support (role flip)", () => {
    const z = scan(BIG(RES)).zones.find((x) => x.prevRole === "resistance");
    expect(z?.role).toBe("support");
  });
});

describe("bullish structures", () => {
  test("touching support is only WATCHING SUPPORT, never a confirmed reversal", () => {
    const s = states(add(BASE, 101.5, 101.6, 100.3, 100.4));
    expect(s.some((x) => x === "WATCHING SUPPORT" || x === "SUPPORT DEFENDED")).toBe(true);
    expect(s).not.toContain("BULLISH REVERSAL CONFIRMED");
  });
  test("support defended (wick), then a close above the defence candle's high confirms the reversal", () => {
    const d = add(BASE, 101.5, 101.6, 99.8, 101.2);
    expect(find(d, "SUPPORT DEFENDED")?.stage).toBe("watch");
    const o = find(add(d, 101.2, 102.2, 101.0, 102.0), "BULLISH REVERSAL CONFIRMED")!;
    expect(o.bias).toBe("CE");
    expect(o.trigger).toBe(101.6);
    expect(o.invalidation!).toBeLessThan(99.8);
    expect(o.targets![0]).toBeGreaterThan(o.trigger!);
  });
  test("a dip below support that closes back inside is a failed breakdown", () => {
    expect(find(add(BASE, 101.5, 101.6, 99.2, 100.9), "SUPPORT DEFENDED")?.note).toMatch(/failed breakdown/);
  });
  test("pressure under a tested resistance is RESISTANCE PRESSURE, not a breakout", () => {
    const s = states(RES.slice(0, 42));
    expect(s).toContain("RESISTANCE PRESSURE");
    expect(s).not.toContain("BREAKOUT CONFIRMED");
  });
  test("a strong candle closing above the zone confirms the breakout at the zone top", () => {
    const o = find(BIG(RES), "BREAKOUT CONFIRMED")!;
    expect(o.trigger).toBeCloseTo(108.43, 1);
    expect(o.evidence.displacement).toBe(true);
  });
  test("a weak close above is not confirmed until a second close follows through", () => {
    const weak = add(RES, 107.9, 108.9, 107.8, 108.85);
    expect(states(weak)).not.toContain("BREAKOUT CONFIRMED");
    expect(states(add(weak, 108.85, 109.3, 108.7, 109.2))).toContain("BREAKOUT CONFIRMED");
  });
  test("a breakout without volume is still read, with volume marked unavailable (never invented)", () => {
    const o = find(BIG(RES.map((b) => ({ ...b, v: 0 }))).map((b) => ({ ...b, v: 0 })), "BREAKOUT CONFIRMED")!;
    expect(o.evidence.volume).toBeNull();
  });
  test("back to the broken resistance, it holds, a candle turns up: BREAKOUT RETEST CONFIRMED", () => {
    let b = BIG(RES);
    b = add(b, 110.8, 110.9, 109.6, 109.7);
    b = add(b, 109.7, 109.8, 108.6, 108.8);
    b = add(b, 108.8, 110.2, 108.6, 110.1);
    expect(find(b, "BREAKOUT RETEST CONFIRMED")?.stage).toBe("retest");
  });
  test("a breakout reversed through the zone within 8 candles: FAILED BREAKOUT (bearish)", () => {
    let b = BIG(RES);
    b = add(b, 110.8, 110.9, 108.9, 109.0);
    b = add(b, 109.0, 109.1, 104.6, 104.8);
    const o = find(b, "FAILED BREAKOUT")!;
    expect(o.bias).toBe("PE");
  });
  test("price already 1 ATR past the confirming close: MOVE EXTENDED – DO NOT CHASE", () => {
    let b = BIG(RES);
    b = add(b, 110.8, 113.2, 110.7, 113.1);
    expect(states(b)).toContain("MOVE EXTENDED – DO NOT CHASE");
    expect(states(b)).not.toContain("BREAKOUT CONFIRMED");
  });
});

describe("bearish structures (mirror images)", () => {
  test("a strong close below support: BREAKDOWN CONFIRMED (PE)", () => {
    const o = find(mirror(BIG(RES)), "BREAKDOWN CONFIRMED")!;
    expect(o.bias).toBe("PE");
  });
  test("a weak close below is only SUPPORT WEAKENING", () => {
    const s = states(mirror(add(RES, 107.9, 108.9, 107.8, 108.85)));
    expect(s).toContain("SUPPORT WEAKENING");
    expect(s).not.toContain("BREAKDOWN CONFIRMED");
  });
  test("broken support retested from below and rejected: BREAKDOWN RETEST CONFIRMED", () => {
    let b = BIG(RES);
    b = add(b, 110.8, 110.9, 109.6, 109.7);
    b = add(b, 109.7, 109.8, 108.6, 108.8);
    b = add(b, 108.8, 110.2, 108.6, 110.1);
    expect(find(mirror(b), "BREAKDOWN RETEST CONFIRMED")?.bias).toBe("PE");
  });
  test("a breakdown reversed back up through the zone: FAILED BREAKDOWN (CE)", () => {
    let b = BIG(RES);
    b = add(b, 110.8, 110.9, 108.9, 109.0);
    b = add(b, 109.0, 109.1, 104.6, 104.8);
    expect(find(mirror(b), "FAILED BREAKDOWN")?.bias).toBe("CE");
  });
});

describe("the radar on live candles", () => {
  const c5 = (n: number, end: number): Candle[] => Array.from({ length: n }, (_, i) => {
    const t = end - (n - i) * 300_000;
    const p = 6000 + 30 * Math.sin(i / 25);
    return { date: new Date(t).toISOString(), open: p, high: p + 4, low: p - 4, close: p + 1, volume: 50 };
  });
  test("a candle still forming is never read; the source and contract are labelled MCX", () => {
    const now = Date.parse("2026-12-22T12:02:00Z");
    const list = c5(400, now + 300_000);
    const v = opportunityRadar({ sym: "CRUDEOIL", now, c5: list, contract: "CRUDEOIL26JANFUT", marketOpen: true });
    expect(v.asOf).toBeLessThanOrEqual(now);
    expect(v.source).toMatch(/^MCX futures/);
    expect(v.contract).toBe("CRUDEOIL26JANFUT");
  });
  test("stale data pauses the radar (no live setups shown)", () => {
    const now = Date.parse("2026-12-22T12:02:00Z");
    const v = opportunityRadar({ sym: "NATURALGAS", now, c5: c5(400, now - 30 * 60_000), marketOpen: true });
    expect(v.stale).toBe(true);
    expect(v.items).toEqual([]);
  });
});
