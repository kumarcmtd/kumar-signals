import { describe, expect, test } from "vitest";
import type { Bar } from "../utils/strategy/series";
import { makeSeries } from "../utils/radar/series";
import { rapidContinuation } from "../utils/aiBest/continuation";
import type { FastFrame } from "../utils/aiBest/kit";

const T0 = Date.parse("2026-12-28T04:00:00Z");
function frame(bars: Bar[], tf = 1): FastFrame {
  const s = makeSeries(bars, tf);
  return { tf, s, t: bars.length - 1 };
}
function baseBars(): Bar[] {
  return Array.from({ length: 50 }, (_, i) => {
    const o = 100 + (i % 2 ? 0.04 : -0.04);
    const c = 100 + (i % 2 ? -0.04 : 0.04);
    return { t: T0 + i * 60_000, o, h: Math.max(o, c) + 0.08, l: Math.min(o, c) - 0.08, c, v: 100 };
  });
}
function selloff(bars: Bar[], count = 5): Bar[] {
  const out = [...bars];
  let p = out[out.length - 1].c;
  for (let i = 0; i < count; i++) {
    const o = p;
    const c = p - 0.28;
    out.push({ t: T0 + out.length * 60_000, o, h: o + 0.04, l: c - 0.04, c, v: 260 });
    p = c;
  }
  return out;
}
const mirror = (bars: Bar[]) => bars.map((b) => ({ ...b, o: 200 - b.o, h: 200 - b.l, l: 200 - b.h, c: 200 - b.c }));

describe("AI-BEST rapid continuation detector", () => {
  test("detects a fast downside range break as a PE trigger before the run is extended", () => {
    const f = frame(selloff(baseBars()));
    const result = rapidContinuation(f, "PE", 1);
    expect(result?.id).toBe("rapidContinuation");
    expect(result?.stage).toBe("TRIGGERED");
    expect(result?.triggerAt).not.toBeNull();
    expect(result?.invalidation).toBeGreaterThan(f.s.bars[f.t].c);
  });

  test("mirrors the same setup for a CE breakout", () => {
    const bars = mirror(selloff(mirror(baseBars())));
    const result = rapidContinuation(frame(bars), "CE", 1);
    expect(result?.stage).toBe("TRIGGERED");
    expect(result?.side).toBe("CE");
  });

  test("does not create a trigger in sideways candles or on 5-minute frames", () => {
    expect(rapidContinuation(frame(baseBars()), "PE", 1)).toBeNull();
    expect(rapidContinuation(frame(selloff(baseBars()), 5), "PE", 1)).toBeNull();
  });
});
