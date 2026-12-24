import { describe, expect, test } from "vitest";
import type { Bar } from "../utils/strategy/series";
import { makeSeries } from "../utils/radar/series";
import { levelsMemo, type BaseFamily } from "../utils/base/kit";
import { scanBase } from "../utils/base/engine";
import { scanStructure } from "../utils/structure/engine";
import { featuresOf } from "../utils/base/features";

// Base-engine detectors on hand-made 15-minute candles (made-up prices, never results).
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
const add = (bars: Bar[], o: number, h: number, l: number, c: number, gapMin = 0) => [...bars, { t: bars[bars.length - 1].t + 900_000 + gapMin * 60_000, o, h, l, c, v: 100 }];
const addAll = (bars: Bar[], rows: number[][]) => rows.reduce((b, [o, h, l, c]) => add(b, o, h, l, c), bars);
/** The same candles upside down: every bullish structure becomes its bearish mirror. */
const mirror = (bars: Bar[]) => bars.map((b) => ({ ...b, o: 300 - b.o, h: 300 - b.l, l: 300 - b.h, c: 300 - b.c }));
const scan = (bars: Bar[]) => {
  const s = makeSeries(bars, 15);
  return scanBase(s, bars.length - 1, levelsMemo(s));
};
const find = (bars: Bar[], f: BaseFamily) => scan(bars).find((x) => x.family === f);

// A support near 100 tested three times with strong rebounds, a slow drift back, then a base on it.
const SUP = path([103, 100, 106, 100.2, 105.8, 100.1, 106, 104.5, 103, 102, 101.2]);
const BASE = addAll(SUP, [[101.2, 101.4, 100.3, 100.6], [100.6, 100.9, 99.95, 100.7], [100.7, 101.0, 100.2, 100.5], [100.5, 100.8, 99.98, 100.7], [100.7, 101.1, 100.4, 100.9], [100.9, 101.0, 100.3, 100.6], [100.6, 100.9, 100.2, 100.8], [100.8, 101.0, 100.45, 100.7], [100.7, 100.95, 100.5, 100.85], [100.85, 101.0, 100.55, 100.75], [100.75, 101.0, 100.6, 100.9], [100.9, 101.05, 100.65, 100.95]]);
const UP = add(BASE, 100.95, 102.0, 100.9, 101.9);
// A base with only 2 of 4 signs (no touches of the zone), then a breakout.
const THIN = addAll(SUP, [[101.2, 101.5, 100.5, 100.8], [100.8, 101.2, 100.4, 101.0], [101.0, 101.3, 100.6, 100.9], [100.9, 101.4, 100.7, 101.2], [101.2, 101.4, 100.7, 101.0], [101.0, 101.5, 100.8, 101.3], [101.3, 101.5, 100.9, 101.1], [101.1, 101.6, 100.95, 101.4], [101.4, 101.6, 101.0, 101.2], [101.2, 101.7, 101.05, 101.5], [101.5, 101.7, 101.1, 101.4], [101.4, 101.75, 101.15, 101.6]]);
// Compression pressing the support (lower highs), then a decisive close below it.
const PRESS = addAll(SUP, [[101.2, 101.4, 100.6, 100.8], [100.8, 101.3, 100.3, 100.5], [100.5, 101.1, 100.0, 100.3], [100.3, 100.9, 99.95, 100.2], [100.2, 100.8, 99.92, 100.1], [100.1, 100.7, 99.95, 100.2], [100.2, 100.6, 99.9, 100.0], [100.0, 100.5, 99.92, 100.1]]);
const DOWN = add(PRESS, 100.1, 100.2, 99.0, 99.1);
// A break below the support, reclaimed the next candle, then a close above everything since the break.
const PIERCE = add(addAll(SUP, [[101.2, 101.4, 100.6, 100.8], [100.8, 101.0, 100.2, 100.4], [100.4, 100.6, 99.95, 100.1]]), 100.1, 100.2, 99.2, 99.5);
const BACK = add(PIERCE, 99.5, 100.3, 99.4, 100.25);
const RECOVERED = add(BACK, 100.25, 100.8, 100.2, 100.7);
// A flat range with weak evidence, then a breakout.
const FLAT = addAll(path([110, 108, 112, 109, 111, 109.5, 110.5, 110.2, 110.0, 110.3, 110.1]), [[110.1, 110.4, 109.8, 110.0], [110.0, 110.3, 109.7, 110.2], [110.2, 110.5, 109.75, 109.9], [109.9, 110.3, 109.6, 110.1], [110.1, 110.4, 109.7, 109.8], [109.8, 110.3, 109.65, 110.0], [110.0, 110.45, 109.7, 109.9], [109.9, 110.35, 109.6, 110.0]]);
const POP = add(FLAT, 110.0, 110.9, 109.95, 110.85);

describe("A / C: strong support base and strong resistance rejection", () => {
  test("a quiet base on a strong support is a WATCH before any breakout -- no 2 ATR fall needed", () => {
    let q = path([103, 100, 106, 100.2, 105.8, 100.1, 105, 103, 101.6, 101.0, 100.9]);
    for (let i = 0; i < 22; i++) q = add(q, 100.6 + (i % 2 ? 0.1 : -0.05), Math.max(100.6 + (i % 2 ? 0.1 : -0.05), 100.65 + (i % 2 ? -0.05 : 0.12)) + 0.2, 100.3 + i * 0.015, 100.65 + (i % 2 ? -0.05 : 0.12));
    const s = makeSeries(q, 15);
    const t = q.length - 1;
    expect((s.r.h.max(t - 20, t) - s.r.l.min(t - 11, t)) / s.atr[t]).toBeLessThan(2);
    expect(find(q, "supportBase")?.stage).toBe("WATCH");
    // The live structure engine needs a 2 ATR move into the zone, so it sees nothing here.
    expect(scanStructure(s, t).setups).toHaveLength(0);
  });
  test("a decisive close above the base with 3+ signs is CONFIRMED on that candle; it fails below the zone", () => {
    expect(find(BASE, "supportBase")?.stage).toBe("WATCH");
    const x = find(UP, "supportBase")!;
    expect(x.stage).toBe("CONFIRMED");
    expect(x.idx).toBe(UP.length - 1);
    expect(x.invalidation).toBe(99.7);
    expect(x.confirm).toBe(101.4);
  });
  test("the mirror image is a strong resistance rejection", () => {
    expect(find(mirror(BASE), "resistanceRejection")?.stage).toBe("WATCH");
    expect(find(mirror(UP), "resistanceRejection")?.stage).toBe("CONFIRMED");
  });
  test("a breakout with fewer than 3 signs ends the base: no stale WATCH (the early-rally detector owns it)", () => {
    expect(find(THIN, "supportBase")?.stage).toBe("WATCH");
    const after = add(THIN, 101.6, 102.9, 101.5, 102.8);
    expect(find(after, "supportBase")).toBeUndefined();
    expect(find(after, "earlyRally")?.stage).toBe("CONFIRMED");
  });
  test("a false resistance break -- back inside the base by 0.25 ATR -- removes the reading", () => {
    const back = add(UP, 101.9, 101.95, 100.6, 100.7);
    expect(find(back, "supportBase")).toBeUndefined();
    expect(find(back, "earlyRally")).toBeUndefined();
  });
});

describe("B: early bullish rally", () => {
  test("4+ of 5 independent pieces of evidence confirm on the breakout candle itself", () => {
    const x = find(UP, "earlyRally")!;
    expect(x.stage).toBe("CONFIRMED");
    expect(x.idx).toBe(UP.length - 1);
  });
  test("with weaker evidence it is EARLY, then CONFIRMED by a close above the breakout candle's high", () => {
    const x = find(POP, "earlyRally")!;
    expect(x.stage).toBe("EARLY");
    const y = find(add(POP, 110.85, 111.2, 110.7, 111.1), "earlyRally")!;
    expect(y.stage).toBe("CONFIRMED");
    expect(y.idx).toBe(POP.length);
  });
  test("a range that holds an earlier break is a pause, not a new rally: one setup per move", () => {
    const pause = addAll(add(POP, 110.85, 111.2, 110.7, 111.1), [[111.1, 111.2, 110.9, 111.0], [111.0, 111.15, 110.9, 111.05]]);
    const again = add(pause, 111.05, 111.9, 111.0, 111.85);
    const rallies = scan(again).filter((x) => x.family === "earlyRally");
    expect(rallies).toHaveLength(1);
    expect(rallies[0].idx).toBe(POP.length);
  });
  test("its twelve score features are known at the reading and scaled to 0..1", () => {
    const s = makeSeries(UP, 15);
    const f = featuresOf(s, UP.length - 1, find(UP, "earlyRally")!, { 30: "up", 60: "range", 240: "down" });
    expect(f).toHaveLength(12);
    for (const v of f) expect(v >= 0 && v <= 1).toBe(true);
  });
  test("missing volume stays unavailable, never counted for or against", () => {
    const x = find(POP.map((b) => ({ ...b, v: 0 })), "earlyRally")!;
    expect(x.evidence.find((e) => e.label.startsWith("volume"))).toEqual({ label: "volume n/a", ok: null });
  });
});

describe("D: early bearish breakdown", () => {
  test("compression on a support is a WATCH; a decisive close below it with 4+ evidence is CONFIRMED on that candle", () => {
    expect(find(PRESS, "earlyBreakdown")?.stage).toBe("WATCH");
    const x = find(DOWN, "earlyBreakdown")!;
    expect(x.stage).toBe("CONFIRMED");
    expect(x.idx).toBe(DOWN.length - 1);
    expect(x.confirm).toBe(99.7);
  });
  test("a false support break -- back above by 0.25 ATR -- removes the breakdown and shows a recovery instead", () => {
    const back = add(DOWN, 99.1, 100.5, 99.0, 100.4);
    expect(find(back, "earlyBreakdown")).toBeUndefined();
    expect(find(back, "breakdownRecovery")?.stage).toBe("EARLY");
  });
});

describe("E / F: failed breakdown recovery and failed resistance breakout", () => {
  test("back inside within 4 candles is EARLY; a close beyond everything since the break CONFIRMS it", () => {
    expect(find(BACK, "breakdownRecovery")?.stage).toBe("EARLY");
    const x = find(RECOVERED, "breakdownRecovery")!;
    expect(x.stage).toBe("CONFIRMED");
    expect(x.invalidation).toBe(99.2);
  });
  test("the mirror image is a failed resistance breakout", () => {
    expect(find(mirror(RECOVERED), "failedBreakout")?.stage).toBe("CONFIRMED");
  });
  test("a new low beyond the sweep after the reclaim ends it", () => {
    expect(find(add(BACK, 100.25, 100.3, 99.0, 99.1), "breakdownRecovery")).toBeUndefined();
  });
});

describe("do not chase: late, extended, gaps and shocks", () => {
  test("an opening gap straight through the confirmation level is EXTENDED (gap)", () => {
    const x = find(add(BASE, 101.9, 102.3, 101.8, 102.2, 16 * 60), "supportBase")!;
    expect([x.stage, x.why]).toEqual(["EXTENDED", "gap"]);
  });
  test("a sudden 3 ATR shock candle is EXTENDED (shock)", () => {
    expect(find(add(BASE, 100.95, 103.3, 100.9, 103.1), "supportBase")?.why).toBe("shock");
  });
  test("a late confirmation -- closing 1.5 ATR past its level -- is EXTENDED at once", () => {
    const x = find(add(BASE, 101.0, 103.05, 100.95, 103.0), "supportBase")!;
    expect([x.stage, x.why]).toEqual(["EXTENDED", "ran"]);
  });
  test("once it ran 1.25 ATR it stays EXTENDED, even after price comes back", () => {
    const ran = addAll(UP, [[101.9, 103.0, 101.8, 102.9]]);
    expect(find(ran, "supportBase")?.stage).toBe("EXTENDED");
    expect(find(add(ran, 102.9, 103.0, 101.9, 102.0), "supportBase")?.stage).toBe("EXTENDED");
  });
});

describe("no look-ahead, no repainting", () => {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const walk: Bar[] = [];
  let p = 6000;
  let drift = 0;
  for (let i = 0; i < 900; i++) {
    if (i % 60 === 0) drift = (rnd() - 0.5) * 3;
    const o = p;
    const c = o + drift + (rnd() - 0.5) * 6;
    walk.push({ t: T0 + i * 900_000, o, h: Math.max(o, c) + rnd() * 2.4, l: Math.min(o, c) - rnd() * 2.4, c, v: 100 + Math.floor(rnd() * 80) });
    p = c;
  }
  const full = makeSeries(walk, 15);
  const lv = levelsMemo(full);
  test("a scan on candles cut at t equals the scan with every later candle present", () => {
    for (let t = 100; t < walk.length; t += 40) {
      const cut = makeSeries(walk.slice(0, t + 1), 15);
      expect(JSON.stringify(scanBase(cut, t, levelsMemo(cut)))).toBe(JSON.stringify(scanBase(full, t, lv)));
    }
  });
  test("every EARLY or CONFIRMED stage was already visible at the close of its own candle (no earlier timestamps)", () => {
    const first = new Map<string, number>();
    let n = 0;
    for (let t = 60; t < walk.length; t++)
      for (const x of scanBase(full, t, lv)) {
        const key = `${x.family}|${x.anchor}|${x.stage}`;
        if (first.has(key)) continue;
        first.set(key, t);
        if (x.stage === "EARLY" || x.stage === "CONFIRMED") {
          n++;
          expect(t).toBe(x.idx);
        }
      }
    expect(n).toBeGreaterThan(20);
  });
});
