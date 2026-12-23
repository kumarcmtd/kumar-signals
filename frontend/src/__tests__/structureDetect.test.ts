import { describe, expect, test } from "vitest";
import type { Bar } from "../utils/strategy/series";
import { makeSeries } from "../utils/radar/series";
import type { Zone } from "../utils/radar/zones";
import { scanStructure } from "../utils/structure/engine";
import { gradeZone } from "../utils/structure/grade";
import { make, type SetupFamily } from "../utils/structure/kit";

// Structure-engine detectors on hand-made 15-minute candles (made-up prices, never results).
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
const addAll = (bars: Bar[], rows: number[][]) => rows.reduce((b, [o, h, l, c]) => add(b, o, h, l, c), bars);
/** The same candles upside down: every bullish structure becomes its bearish mirror. */
const mirror = (bars: Bar[]) => bars.map((b) => ({ ...b, o: 300 - b.o, h: 300 - b.l, l: 300 - b.h, c: 300 - b.c }));
const scan = (bars: Bar[]) => scanStructure(makeSeries(bars, 15), bars.length - 1);
const find = (bars: Bar[], f: SetupFamily) => scan(bars).setups.find((x) => x.family === f);

// A support near 100 tested three times with strong rebounds, then a sell-off from 106 back into it.
const BASE = path([103, 100, 106, 100.2, 105.8, 100.1, 106, 106, 103, 100.6]);
const HAMMER = add(BASE, 100.6, 100.9, 99.7, 100.8);
const TURN = add(HAMMER, 100.8, 101.6, 100.6, 101.5);
const TOUCH = add(path([103, 100, 106, 100.2, 105.8, 100.1, 106, 106, 103, 100.3]), 100.3, 100.5, 100.0, 100.2);
// A resistance near 108 tested three times with higher lows under it.
const RES = path([100, 108, 102, 108.1, 104, 108, 105.5, 107.6]);
const BREAK = add(RES, 107.6, 109.0, 107.5, 108.9);
const HELD = addAll(BREAK, [[108.9, 109.2, 108.5, 108.8], [108.8, 109.1, 108.4, 108.7], [108.7, 109.0, 108.5, 108.9]]);
const ON = add(HELD, 108.9, 109.6, 108.8, 109.5);
// A support near 100, a sweep to 99.3 that closes back at 100.4, then closes above the minor high.
const SWEEP = add(path([103, 100, 106, 100.2, 105.8, 100.1, 105, 101]), 101, 101.1, 99.3, 100.4);
const RECLAIMED = addAll(SWEEP, [[100.4, 101.0, 100.3, 100.9], [100.9, 101.9, 100.8, 101.8]]);

describe("zone grades: STRONG / MODERATE / WEAK", () => {
  const s = makeSeries(BASE, 15);
  const t = BASE.length - 1;
  const fake = (x: Partial<Zone>): Zone => ({ id: "S-x", lower: 50, upper: 50.2, centre: 50.1, tests: 3, touches: 3, reaction: 1.6, firstReaction: 1.6, lastReaction: 1.6, firstAt: BASE[5].t, lastTestAt: BASE[t - 5].t, lastTestIdx: t - 5, role: "support", prevRole: null, status: "active", brokenIdx: null, brokenAt: null, prevBrokenIdx: null, flips: 0, strength: 1, ...x });
  test("touches alone never make a zone STRONG -- it needs real rejections and more evidence", () => {
    expect(gradeZone(s, t, fake({ tests: 5, reaction: 0.3 })).grade).not.toBe("STRONG");
    expect(gradeZone(s, t, fake({ tests: 3, reaction: 1.6 })).grade).toBe("STRONG");
    expect(gradeZone(s, t, fake({ tests: 2, reaction: 1.6 })).grade).toBe("MODERATE");
    expect(gradeZone(s, t, fake({ tests: 1, reaction: 0.5 })).grade).toBe("WEAK");
  });
  test("weakening and stale levels lose points", () => {
    expect(gradeZone(s, t, fake({ status: "weakened" })).grade).toBe("MODERATE");
    const old = gradeZone(s, t, fake({ lastTestIdx: t - 200 }));
    expect(old.points).toBe(gradeZone(s, t, fake({})).points - 1);
  });
  test("missing volume stays unavailable, never invented", () => {
    const g = gradeZone(makeSeries(BASE.map((b) => ({ ...b, v: 0 })), 15), t, fake({}));
    expect(g.vol).toBeNull();
    expect(g.why).toContain("volume n/a");
  });
  test("the support at 100 grades STRONG; the resistance with weaker rebounds MODERATE", () => {
    const r = scan(BASE);
    const g = (role: string) => r.grades.get(r.zones.find((z) => z.role === role)!.id)!.grade;
    expect(g("support")).toBe("STRONG");
    expect(g("resistance")).toBe("MODERATE");
  });
});

describe("A/B strong support / resistance reversal", () => {
  test("touching support is only a WATCH -- never an entry", () => {
    const x = find(TOUCH, "supportReversal");
    expect(x?.stage).toBe("WATCH");
  });
  test("a rejection candle at the zone is EARLY: trigger at its high, invalidation at its low", () => {
    const x = find(HAMMER, "supportReversal")!;
    expect(x.stage).toBe("EARLY");
    expect(x.trigger).toBe(100.9);
    expect(x.invalidation).toBe(99.7);
    expect(x.stop!).toBeLessThan(x.invalidation!);
  });
  test("a close beyond the minor swing high with the low intact is a CANDIDATE, with the same levels (no repaint)", () => {
    const e = find(HAMMER, "supportReversal")!;
    const x = find(TURN, "supportReversal")!;
    expect(x.stage).toBe("CANDIDATE");
    expect([x.trigger, x.invalidation]).toEqual([e.trigger, e.invalidation]);
    expect(x.targets![0]).toBeGreaterThan(x.trigger!);
    expect(x.rr).toBeGreaterThan(0);
  });
  test("running 1 ATR past the confirming close is EXTENDED -- do not chase", () => {
    expect(find(addAll(TURN, [[101.5, 102.8, 101.4, 102.7], [102.7, 103.6, 102.6, 103.5]]), "supportReversal")?.stage).toBe("EXTENDED");
  });
  test("the resistance reversal is its own PUT detector (the mirror image)", () => {
    const x = find(mirror(TURN), "resistanceReversal")!;
    expect(x.dir).toBe(-1);
    expect(x.stage).toBe("CANDIDATE");
    expect(x.trigger).toBe(199.1);
    expect(x.invalidation).toBe(200.3);
  });
});

describe("C/D support breakdown / resistance breakout", () => {
  test("pressing resistance with signs of pressure is a WATCH, not a break", () => {
    const x = find(RES, "resistanceBreakout")!;
    expect(x.stage).toBe("WATCH");
    expect(x.checks.filter((c) => c.ok).length).toBeGreaterThanOrEqual(4);
  });
  test("a decisive close above is EARLY without waiting for an oversized candle", () => {
    const x = find(BREAK, "resistanceBreakout")!;
    const s = makeSeries(BREAK, 15);
    expect(x.stage).toBe("EARLY");
    expect((BREAK[BREAK.length - 1].h - BREAK[BREAK.length - 1].l) / s.atr[BREAK.length - 2]).toBeLessThan(1.5);
  });
  test("held without a reclaim, then a retest turn is a CANDIDATE that keeps its levels on the next candle", () => {
    const a = find(HELD, "resistanceBreakout")!;
    const b = find(ON, "resistanceBreakout")!;
    expect(a.stage).toBe("CANDIDATE");
    expect([b.at, b.trigger, b.invalidation]).toEqual([a.at, a.trigger, a.invalidation]);
  });
  test("the support breakdown is the PUT mirror", () => {
    const x = find(mirror(ON), "supportBreakdown")!;
    expect(x.dir).toBe(-1);
    expect(x.stage).toBe("CANDIDATE");
  });
  test("touching support never makes a breakdown beyond WATCH", () => {
    const x = find(TOUCH, "supportBreakdown");
    expect(x === undefined || x.stage === "WATCH").toBe(true);
  });
  test("a fresh decisive breakout raises no failed-breakout or breakdown watch on the zone it just broke", () => {
    expect(find(BREAK, "failedBreakout")).toBeUndefined();
    expect(find(BREAK, "supportBreakdown")).toBeUndefined();
  });
});

describe("E/F failed breakdown / failed breakout", () => {
  test("a sweep below support that closes back inside is EARLY; a close beyond the minor high is a CANDIDATE", () => {
    expect(find(SWEEP, "failedBreakdown")?.stage).toBe("EARLY");
    const x = find(RECLAIMED, "failedBreakdown")!;
    expect(x.stage).toBe("CANDIDATE");
    expect(x.invalidation).toBe(99.3);
  });
  test("the failed breakout is the PUT mirror", () => {
    const x = find(mirror(RECLAIMED), "failedBreakout")!;
    expect(x.dir).toBe(-1);
    expect(x.stage).toBe("CANDIDATE");
    expect(x.invalidation).toBe(200.7);
  });
  test("a sweep that was defended raises no breakdown-pressure watch", () => {
    expect(find(SWEEP, "supportBreakdown")).toBeUndefined();
  });
});

describe("causal: no look-ahead, no repaint", () => {
  const LONG = [...ON, ...RECLAIMED.map((b, i) => ({ ...b, t: ON[ON.length - 1].t + (i + 1) * 900_000, o: b.o + 9, h: b.h + 9, l: b.l + 9, c: b.c + 9 }))];
  test("a scan at candle t is identical with or without the candles after t", () => {
    const full = makeSeries(LONG, 15);
    for (const t of [45, 50, 52, 53, 56, 60, 70, 90, LONG.length - 1]) {
      const a = scanStructure(full, t).setups;
      const b = scanStructure(makeSeries(LONG.slice(0, t + 1), 15), t).setups;
      expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    }
  });
  test("a confirmed setup's candle, trigger and invalidation never change while it lasts", () => {
    const s = makeSeries(LONG, 15);
    const seen = new Map<string, string>();
    for (let t = 40; t < LONG.length; t++) {
      for (const x of scanStructure(s, t).setups) {
        if (x.stage !== "CANDIDATE" && x.stage !== "EXTENDED") continue;
        const key = `${x.family}|${x.zone.id}|${x.at}`;
        const lv = `${x.trigger}|${x.invalidation}`;
        if (seen.has(key)) expect(seen.get(key)).toBe(lv);
        seen.set(key, lv);
      }
    }
    expect(seen.size).toBeGreaterThan(0);
  });
});

describe("trade-ready only at a STRONG level (A, B, D, E, F); a weakening support may break (C)", () => {
  const s = makeSeries(BASE, 15);
  const t = BASE.length - 1;
  const r = scan(BASE);
  const z = r.zones.find((q) => q.role === "support")!;
  const moderate = { ...r.grades.get(z.id)!, grade: "MODERATE" as const };
  const at = (family: SetupFamily) => make(s, t, { family, dir: family === "supportBreakdown" ? -1 : 1, stage: "CANDIDATE", idx: t, zone: z, grade: moderate, trigger: 101, invalidation: family === "supportBreakdown" ? 102 : 99.5, zones: r.zones, checks: [], note: "x" });
  test("a pattern at a moderate zone stays a WATCH for the strong-level detectors", () => {
    for (const f of ["supportReversal", "resistanceReversal", "resistanceBreakout", "failedBreakdown", "failedBreakout"] as SetupFamily[]) {
      const x = at(f);
      expect(x.stage).toBe("WATCH");
      expect(x.note).toMatch(/STRONG level/);
    }
  });
  test("the support breakdown may confirm on a moderate (weakening) support", () => {
    expect(at("supportBreakdown").stage).toBe("CANDIDATE");
  });
});
