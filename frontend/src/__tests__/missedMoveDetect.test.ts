import { describe, expect, test } from "vitest";
import type { Bar } from "../utils/strategy/series";
import { makeSeries } from "../utils/radar/series";
import { levelsMemo } from "../utils/missedMove/levels";
import { scanMissedMove } from "../utils/missedMove/engine";
import { isImpulse } from "../utils/missedMove/impulseMomentum";
import type { MoveFamily, MoveSetup } from "../utils/missedMove/kit";

// Missed-move detectors on hand-made 15-minute candles (made-up prices, never results).
const T0 = Date.parse("2026-11-02T03:30:00Z");
function path(points: number[], per = 6): Bar[] {
  const out: Bar[] = [];
  let prev = points[0];
  for (let k = 1; k < points.length; k++)
    for (let j = 1; j <= per; j++) {
      const c = points[k - 1] + ((points[k] - points[k - 1]) * j) / per;
      out.push({ t: T0 + out.length * 900_000, o: prev, h: Math.max(prev, c) + 0.3, l: Math.min(prev, c) - 0.3, c, v: 100 });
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
  return scanMissedMove(s, bars.length - 1, levelsMemo(s));
};
const find = (bars: Bar[], f: MoveFamily) => scan(bars).filter((x) => x.family === f);
const one = (bars: Bar[], f: MoveFamily): MoveSetup => {
  const xs = find(bars, f);
  expect(xs).toHaveLength(1);
  return xs[0];
};

// A support near 99.7-99.9 tested three times with strong rebounds, then a slow drift back towards it.
const SUP = path([103, 100, 106, 100.2, 105.8, 100.1, 106, 104.5, 103, 102, 101.2]);
const AT = add(SUP, 101.2, 101.3, 100.3, 100.5);
const WICK = add(AT, 100.5, 100.7, 99.95, 100.6);
const CONF = add(WICK, 100.6, 101.9, 100.5, 101.8);
// Pressure on the support (two touches, a weak bounce), a decisive close below, then follow-through or a reclaim.
const T2 = addAll(SUP, [[101.2, 101.3, 100.1, 100.3], [100.3, 100.8, 100.2, 100.7], [100.7, 100.75, 100.0, 100.1]]);
const BRK = add(T2, 100.1, 100.15, 98.9, 99.0);
const FOL = add(BRK, 99.0, 99.05, 98.5, 98.6);
const BACKIN = add(BRK, 99.0, 100.2, 98.95, 100.1);
const UPALL = add(BACKIN, 100.1, 100.9, 100.0, 100.85);
// A quiet stretch, then a sudden displacement candle.
let FLAT = path([110, 108, 112, 109, 111, 109.5, 110.5, 110.2, 110.0, 110.3, 110.1]);
for (let i = 0; i < 10; i++) FLAT = add(FLAT, 110.1, 110.35, 109.85, 110.1 + (i % 2 ? 0.05 : -0.05));
const IMP = add(FLAT, 110.1, 111.6, 110.05, 111.5);
// A gradual rally: a higher low, then a close above the step high, then a second step of the same leg.
const LEAD = path([99, 97.5, 98.8, 97.2, 98.6, 97.0, 98.2, 96.6, 97.4, 96.0]);
const STAIR = addAll(LEAD, [[96.0, 96.6, 95.9, 96.5], [96.5, 97.1, 96.4, 97.0], [97.0, 97.6, 96.9, 97.5], [97.5, 98.1, 97.4, 98.0], [98.0, 98.6, 97.9, 98.4], [98.4, 98.5, 98.0, 98.1], [98.1, 98.2, 97.7, 97.8], [97.8, 97.9, 97.5, 97.7], [97.7, 98.0, 97.6, 97.95], [97.95, 98.2, 97.85, 98.15], [98.15, 98.4, 98.05, 98.35]]);
const HH = add(STAIR, 98.35, 98.8, 98.3, 98.75);
const STEP2 = addAll(HH, [[98.75, 99.3, 98.7, 99.2], [99.2, 99.4, 98.9, 99.0], [99.0, 99.1, 98.6, 98.7], [98.7, 98.8, 98.4, 98.6], [98.6, 99.0, 98.5, 98.95], [98.95, 99.4, 98.9, 99.35], [99.35, 99.8, 99.3, 99.75]]);

describe("1 / 5: strong support reversal and strong resistance rejection", () => {
  test("WATCH back at the support, EARLY on a rejection wick, CONFIRMED on a close above the visit -- no base needed", () => {
    expect(one(AT, "supportReversal").stage).toBe("WATCH");
    expect(one(WICK, "supportReversal").stage).toBe("EARLY");
    const x = one(CONF, "supportReversal");
    expect(x.stage).toBe("CONFIRMED");
    expect(x.idx).toEqual({ WATCH: 60, EARLY: 61, CONFIRMED: 62, EXTENDED: null });
    expect(x.invalidation).toBe(99.7);
    expect(x.confirm).toBe(101.3);
    expect(x.evidence.find((e) => e.label.startsWith("rejection wick"))?.ok).toBe(true);
  });
  test("each stage keeps its own time: the WATCH is never rewritten as the confirmation", () => {
    const keys = [AT, WICK, CONF].map((b) => one(b, "supportReversal"));
    expect(new Set(keys.map((x) => x.key)).size).toBe(1);
    expect(keys.map((x) => x.at.WATCH)).toEqual([keys[0].at.WATCH, keys[0].at.WATCH, keys[0].at.WATCH]);
    expect(keys[2].at.EARLY).toBe(keys[1].at.EARLY);
  });
  test("the mirror image is a strong resistance rejection with the same stage times", () => {
    const x = one(mirror(CONF), "resistanceRejection");
    expect(x.stage).toBe("CONFIRMED");
    expect(x.idx).toEqual({ WATCH: 60, EARLY: 61, CONFIRMED: 62, EXTENDED: null });
    expect(find(mirror(CONF), "supportReversal")).toHaveLength(0);
  });
  test("a confirming candle that opens across a session gap is EXTENDED at once (do not chase)", () => {
    const gap = add(WICK, 101.6, 102.0, 101.5, 101.9, 600);
    const x = one(gap, "supportReversal");
    expect(x.stage).toBe("EXTENDED");
    expect(x.why).toBe("gap");
    expect(x.idx.CONFIRMED).toBe(x.idx.EXTENDED);
  });
});

describe("4 / 6: fast support breakdown, and the failed breakdown that takes over when it fails", () => {
  test("pressure is a WATCH, a decisive close below is EARLY -- no compression needed -- and follow-through confirms", () => {
    expect(one(T2, "fastBreakdown").stage).toBe("WATCH");
    expect(one(BRK, "fastBreakdown").stage).toBe("EARLY");
    const x = one(FOL, "fastBreakdown");
    expect(x.stage).toBe("CONFIRMED");
    expect(x.idx).toEqual({ WATCH: 62, EARLY: 63, CONFIRMED: 64, EXTENDED: null });
    // The bullish side is shown separately and never forced to agree: the break attempt is only a WATCH there.
    expect(one(FOL, "failedBreakdown").stage).toBe("WATCH");
  });
  test("a close back above the support ends the breakdown; the failed-breakdown detector goes EARLY, then CONFIRMED", () => {
    expect(find(BACKIN, "fastBreakdown")).toHaveLength(0);
    expect(one(BACKIN, "failedBreakdown").stage).toBe("EARLY");
    const x = one(UPALL, "failedBreakdown");
    expect(x.stage).toBe("CONFIRMED");
    expect(x.idx).toEqual({ WATCH: 63, EARLY: 64, CONFIRMED: 65, EXTENDED: null });
    expect(x.note).not.toMatch(/trap|institution/i);
  });
  test("the mirror images: fast resistance breakout and failed breakout reversal", () => {
    expect(one(mirror(FOL), "fastBreakout").idx).toEqual({ WATCH: 62, EARLY: 63, CONFIRMED: 64, EXTENDED: null });
    expect(one(mirror(UPALL), "failedBreakout").idx).toEqual({ WATCH: 63, EARLY: 64, CONFIRMED: 65, EXTENDED: null });
  });
});

describe("2: early impulse -- an impulse is not a spike", () => {
  test("a sudden displacement candle is EARLY when it closes (no WATCH), CONFIRMED on follow-through", () => {
    const x = one(IMP, "bullImpulse");
    expect(x.stage).toBe("EARLY");
    expect(x.idx.WATCH).toBeNull();
    expect(one(add(IMP, 111.5, 112.0, 111.3, 111.9), "bullImpulse").stage).toBe("CONFIRMED");
    expect(one(mirror(IMP), "bearImpulse").stage).toBe("EARLY");
  });
  test("a spike that gives back past its midpoint is dropped", () => {
    expect(find(add(IMP, 111.5, 111.55, 110.6, 110.7), "bullImpulse")).toHaveLength(0);
  });
  test("a late spike after a 2.5 ATR run is not an early impulse", () => {
    let run = FLAT;
    for (let i = 0; i < 5; i++) run = add(run, 110.1 + i * 0.6, 110.8 + i * 0.6, 110.0 + i * 0.6, 110.7 + i * 0.6);
    const late = add(run, 113.1, 114.6, 113.05, 114.5);
    const s = makeSeries(late, 15);
    expect(isImpulse(s, late.length - 1, 1)).toBe(false);
    expect(isImpulse(makeSeries(IMP, 15), IMP.length - 1, 1)).toBe(true);
  });
});

describe("3: stair-step rally -- higher lows and highs without a big candle, one reading per leg", () => {
  test("a higher low after a shallow pullback is seen at once; a close above the step high confirms", () => {
    expect(one(STAIR, "stairUp").stage).toBe("EARLY");
    const x = one(HH, "stairUp");
    expect(x.stage).toBe("CONFIRMED");
    expect(x.idx.CONFIRMED).toBe(HH.length - 1);
    expect(x.invalidation).toBe(97.5);
  });
  test("the next step of the same leg makes no second reading", () => {
    const xs = find(STEP2, "stairUp");
    expect(xs).toHaveLength(1);
    expect(xs[0].key).toBe(one(HH, "stairUp").key);
    expect(one(mirror(HH), "stairDown").stage).toBe("CONFIRMED");
  });
});

describe("no trade, and one episode per level", () => {
  test("flat, unchanging candles give nothing", () => {
    const flat = Array.from({ length: 120 }, (_, i) => ({ t: T0 + i * 900_000, o: 100, h: 100, l: 100, c: 100, v: 100 }));
    expect(scan(flat)).toHaveLength(0);
  });
  test("a second visit to the same level ends the first visit's unconfirmed episode (no duplicate readings)", () => {
    const keys = (bars: Bar[]) => scan(bars).filter((x) => x.family === "resistanceRejection").map((x) => x.key);
    const before = keys(STAIR);
    const after = keys(HH);
    expect(before).toHaveLength(1);
    expect(after).toHaveLength(1);
    expect(after[0]).not.toBe(before[0]);
  });
  test("every reading is observation only: no CALL, PUT, strike or approval anywhere in it", () => {
    for (const x of [...scan(CONF), ...scan(FOL), ...scan(UPALL), ...scan(HH)]) {
      expect(JSON.stringify(x)).not.toMatch(/\b(CALL|PUT|strike|approved|BUY NOW)\b/);
      expect(x.note).toMatch(/observation|Watching|early|do not chase/i);
    }
  });
});
