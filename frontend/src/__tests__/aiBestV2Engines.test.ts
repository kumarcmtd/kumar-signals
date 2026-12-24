import { describe, expect, test } from "vitest";
import type { Bar } from "../utils/strategy/series";
import { makeSeries } from "../utils/radar/series";
import type { FastFrame, Side } from "../utils/aiBest/kit";
import { engineA, type CtxA } from "../utils/aiBestV2/engineA";
import { engineB } from "../utils/aiBestV2/engineB";
import { engineC } from "../utils/aiBestV2/engineC";
import { scanV2 } from "../utils/aiBestV2/scanV2";
import type { ZoneV2 } from "../utils/aiBestV2/zones";

// AI-BEST V2 engines on hand-made candles (made-up prices, never results). ATR5 = 1 throughout.
const T0 = Date.parse("2026-12-22T04:00:00Z"); // Tuesday 09:30 IST
const A5 = 1;
const at = (tf: number) => (i: number, o: number, h: number, l: number, c: number, v = 100): Bar => ({ t: T0 + i * tf * 60_000, o, h, l, c, v });
function chop(n: number, mid: number, amp: number, tf: number): Bar[] {
  const b = at(tf);
  return Array.from({ length: n }, (_, i) => {
    const o = mid + (i % 2 ? amp : -amp) / 2;
    const c = mid + (i % 2 ? -amp : amp) / 2;
    return b(i, o, Math.max(o, c) + amp / 4, Math.min(o, c) - amp / 4, c);
  });
}
const push = (bars: Bar[], tf: number, rows: number[][]) => rows.reduce((acc, [o, h, l, c]) => [...acc, at(tf)(acc.length, o, h, l, c)], bars);
function frameOf(bars: Bar[], tf: number, relVol?: number | null): FastFrame {
  const s = makeSeries(bars, tf);
  if (relVol !== undefined) s.relVol = s.relVol.map(() => relVol);
  return { tf, s, t: bars.length - 1 };
}
/** Mirror prices around 200 (a CE picture becomes the PE picture). */
const flip = (bars: Bar[]) => bars.map((b) => ({ ...b, o: 200 - b.o, h: 200 - b.l, l: 200 - b.h, c: 200 - b.c }));
const zone = (lower: number, upper: number, role: ZoneV2["role"], strength = 75): ZoneV2 => ({ lower, upper, tests: 4, reactAtr: 1, ageBars: 10, relVol: 1, reclaims: 0, breaks: 0, strength, role, why: [] });
const pick = (o: ReturnType<typeof engineB>, id: string) => o.find((x) => x.id === id);

// ---- Engine B pictures (5-minute frame): chop above a support at 99.8-100.2, a slide into it, a rejection, a strong close.
const SLIDE = push(chop(30, 101.5, 0.6, 5), 5, [
  [101.4, 101.45, 100.95, 101.0],
  [101.0, 101.05, 100.6, 100.65],
  [100.6, 100.65, 100.25, 100.3],
]);
const TOUCH = push(SLIDE, 5, [[100.35, 100.45, 100.1, 100.4]]);
const BOUNCE = push(TOUCH, 5, [[100.4, 101.0, 100.35, 100.95]]);
const SUPPORT = [zone(99.8, 100.2, "support")];

describe("Engine B: strong support / resistance", () => {
  test("support reversal: WATCH on the rejection wick, CONFIRMED on the strong close above the last two highs (CE)", () => {
    const w = pick(engineB(frameOf(TOUCH, 5), "CE", { atr5: A5, zones: SUPPORT }), "rejection")!;
    expect(w.stage).toBe("WATCH");
    const c = pick(engineB(frameOf(BOUNCE, 5), "CE", { atr5: A5, zones: SUPPORT }), "rejection")!;
    expect(c.stage).toBe("CONFIRMED");
    expect(c.extended).toBe(false);
    expect(c.invalidation).toBeLessThan(99.8);
    expect(c.risks.length).toBeGreaterThan(0);
  });
  test("resistance rejection is the exact mirror (PE), found independently of CE", () => {
    const r = pick(engineB(frameOf(flip(BOUNCE), 5), "PE", { atr5: A5, zones: [zone(99.8, 100.2, "resistance")] }), "rejection")!;
    expect(r.side).toBe("PE");
    expect(r.stage).toBe("CONFIRMED");
    expect(r.invalidation).toBeGreaterThan(100.2);
  });
  test("a weak zone (below strength 60) is ignored", () => {
    expect(engineB(frameOf(BOUNCE, 5), "CE", { atr5: A5, zones: [zone(99.8, 100.2, "support", 45)] })).toEqual([]);
  });
  test("failed breakdown: a sweep under the support that closes back inside, then a strong close (CE)", () => {
    const sweep = push(SLIDE, 5, [
      [100.3, 100.35, 99.55, 100.0],
      [100.0, 100.3, 99.95, 100.25],
      [100.25, 100.95, 100.2, 100.9],
    ]);
    const s = pick(engineB(frameOf(sweep, 5), "CE", { atr5: A5, zones: SUPPORT }), "sweep")!;
    expect(s.stage).toBe("CONFIRMED");
    expect(s.invalidation).toBeLessThan(99.55);
  });
  test("false breakout: the mirror sweep above a resistance gives a PE", () => {
    const sweep = flip(
      push(SLIDE, 5, [
        [100.3, 100.35, 99.55, 100.0],
        [100.0, 100.3, 99.95, 100.25],
        [100.25, 100.95, 100.2, 100.9],
      ]),
    );
    const s = pick(engineB(frameOf(sweep, 5), "PE", { atr5: A5, zones: [zone(99.8, 100.2, "resistance")] }), "sweep")!;
    expect(s.stage).toBe("CONFIRMED");
  });
  test("breakdown through support: a strong, wide close 0.15 ATR5 below it on volume is a PE zone break", () => {
    const brk = push(chop(30, 100.6, 0.6, 5), 5, [[100.4, 100.45, 99.2, 99.3]]);
    const z = pick(engineB(frameOf(brk, 5, 1.6), "PE", { atr5: A5, zones: SUPPORT }), "zoneBreak")!;
    expect(z.stage).toBe("CONFIRMED");
    expect(z.side).toBe("PE");
  });
  test("a zone break without volume is not confirmed", () => {
    const brk = push(chop(30, 100.6, 0.6, 5), 5, [[100.4, 100.45, 99.2, 99.3]]);
    expect(pick(engineB(frameOf(brk, 5, 0.7), "PE", { atr5: A5, zones: SUPPORT }), "zoneBreak")?.stage ?? "none").not.toBe("CONFIRMED");
  });
});

// ---- Engine A pictures (1-minute frame).
const ctxA = (over: Partial<CtxA> = {}): CtxA => ({ atr5: A5, ranges: [], pdh: 101.0, pdl: 99.0, dayBefore: () => null, ...over });
const BASE_A = chop(40, 100.5, 0.5, 1);
const BREAK_UP = push(BASE_A, 1, [[100.6, 101.75, 100.55, 101.7]]);

describe("Engine A: early momentum", () => {
  test("breakout above the previous session's high on volume and range expansion: CONFIRMED CE", () => {
    const o = engineA(frameOf(BREAK_UP, 1, 1.8), "CE", ctxA()).find((x) => x.id === "levelBreak")!;
    expect(o.stage).toBe("CONFIRMED");
    expect(o.extended).toBe(false);
  });
  test("low-volume false signal: the same break on thin volume stays a WATCH and says so", () => {
    const o = engineA(frameOf(BREAK_UP, 1, 0.6), "CE", ctxA()).find((x) => x.id === "levelBreak")!;
    expect(o.stage).toBe("WATCH");
    expect(o.risks.join(" ")).toMatch(/LOW VOLUME/);
  });
  test("breakdown below the previous session's low is the mirror (PE)", () => {
    const o = engineA(frameOf(flip(BREAK_UP), 1, 1.8), "PE", ctxA({ pdh: 101, pdl: 99.0 })).find((x) => x.id === "levelBreak")!;
    expect(o.stage).toBe("CONFIRMED");
    expect(o.side).toBe("PE");
  });
  test("fast rally: two power candles from balance (ignition) — and the sell-off mirror", () => {
    const up = push(chop(40, 100, 0.4, 1), 1, [
      [100.0, 100.65, 99.98, 100.6],
      [100.6, 101.35, 100.58, 101.3],
    ]);
    expect(engineA(frameOf(up, 1, 2), "CE", ctxA({ pdh: null, pdl: null })).find((x) => x.id === "ignition")?.stage).toBe("CONFIRMED");
    expect(engineA(frameOf(flip(up), 1, 2), "PE", ctxA({ pdh: null, pdl: null })).find((x) => x.id === "ignition")?.stage).toBe("CONFIRMED");
    expect(engineA(frameOf(up, 1, 2), "PE", ctxA({ pdh: null, pdl: null })).find((x) => x.id === "ignition")).toBeUndefined();
  });
  test("no chasing: a break that has already run 1 ATR5 past its trigger is EXTENDED", () => {
    const ran = push(BASE_A, 1, [
      [100.6, 101.75, 100.55, 101.7],
      [101.7, 102.6, 101.65, 102.55],
    ]);
    const o = engineA(frameOf(ran, 1, 1.8), "CE", ctxA()).find((x) => x.id === "levelBreak");
    expect(o?.extended).toBe(true);
  });
});

// ---- Engine C (1-minute frame).
describe("Engine C: catalyst + market reaction", () => {
  const base = chop(40, 100, 0.3, 1);
  const newsAt = base[base.length - 1].t + 60_000;
  const react = push(base, 1, [
    [100.0, 100.25, 99.95, 100.2],
    [100.2, 100.45, 100.15, 100.4],
    [100.4, 100.7, 100.38, 100.65],
  ]);
  const cat = (dir: 1 | -1) => ({ at: newsAt, dir, label: "made-up supply headline", strength: 70 });
  test("news impulse: CONFIRMED only after the price reacts 0.5 ATR5 its way with a new high", () => {
    const one = push(base, 1, [[100.0, 100.25, 99.95, 100.2]]);
    expect(engineC(frameOf(one, 1), "CE", { atr5: A5, news: cat(1), weather: null, eiaAt: null })[0]?.stage).toBe("WATCH");
    const o = engineC(frameOf(react, 1), "CE", { atr5: A5, news: cat(1), weather: null, eiaAt: null })[0];
    expect(o.stage).toBe("CONFIRMED");
    expect(o.id).toBe("news");
  });
  test("weather impulse works the same way, and a catalyst never trades the other side", () => {
    expect(engineC(frameOf(react, 1), "CE", { atr5: A5, news: null, weather: cat(1), eiaAt: null })[0]?.id).toBe("weather");
    expect(engineC(frameOf(react, 1), "PE", { atr5: A5, news: cat(1), weather: null, eiaAt: null })).toEqual([]);
  });
  test("a headline the market rejects gives nothing", () => {
    const fade = push(base, 1, [
      [100.0, 100.02, 99.6, 99.65],
      [99.65, 99.7, 99.3, 99.35],
    ]);
    expect(engineC(frameOf(fade, 1), "CE", { atr5: A5, news: cat(1), weather: null, eiaAt: null })).toEqual([]);
  });
});

describe("scan: CE and PE are independent; Engine B only on 3m / 5m", () => {
  test("a 1-minute frame never produces Engine B; both sides are scanned on their own", () => {
    const out = scanV2([frameOf(BOUNCE, 1)], { a: ctxA({ pdh: null, pdl: null }), b: { atr5: A5, zones: SUPPORT }, c: { atr5: A5, news: null, weather: null, eiaAt: null } });
    expect(out.some((o) => o.engine === "B")).toBe(false);
    const five = scanV2([frameOf(BOUNCE, 5)], { a: ctxA({ pdh: null, pdl: null }), b: { atr5: A5, zones: SUPPORT }, c: { atr5: A5, news: null, weather: null, eiaAt: null } });
    expect(five.some((o) => o.engine === "B" && o.side === "CE" && o.stage === "CONFIRMED")).toBe(true);
  });
  test("CE and PE never filter each other: adding a resistance changes no CE reading, and each side has its own output", () => {
    const ce = (zones: ZoneV2[]) => JSON.stringify(engineB(frameOf(BOUNCE, 5), "CE", { atr5: A5, zones }));
    expect(ce([...SUPPORT, zone(102.4, 102.8, "resistance")])).toBe(ce(SUPPORT));
    const both = (["CE", "PE"] as Side[]).map((side) => engineB(frameOf(BOUNCE, 5), side, { atr5: A5, zones: [...SUPPORT, zone(102.4, 102.8, "resistance")] }));
    expect(both[0].every((o) => o.side === "CE")).toBe(true);
    expect(both[1].every((o) => o.side === "PE")).toBe(true);
  });
});
