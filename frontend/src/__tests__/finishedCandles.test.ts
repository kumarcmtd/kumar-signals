import { describe, expect, test } from "vitest";
import type { Candle } from "../types";
import { finishedAt, halfHourOf, keepFinished } from "../utils/finishedCandles";
import { opportunityRadar } from "../utils/radar/opportunityRadar";
import { structureEngine } from "../utils/structure/engine";
import { baseEngine } from "../utils/base/engine";
import { missedMoveEngine } from "../utils/missedMove/engine";
import { recentMisses } from "../utils/radar/recent";

// Stable finished candles: the observation engines give the SAME answer from them as from the raw feed (forming
// candle included), so Ai Happy can skip recomputing them on every 15-second refresh. Made-up candles, never results.
const DAY0 = Date.parse("2026-11-02T03:30:00Z");
function candles(days: number, seed0: number): Candle[] {
  let seed = seed0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: Candle[] = [];
  let p = 6000;
  let drift = 0;
  for (let d = 0; d < days; d++)
    for (let i = 0; i < 174; i++) {
      if (i % 40 === 0) drift = (rnd() - 0.5) * 2;
      const o = p;
      const c = o + drift + (rnd() - 0.5) * 6;
      out.push({ date: new Date(DAY0 + d * 86_400_000 + i * 300_000).toISOString(), open: o, high: Math.max(o, c) + rnd() * 2, low: Math.min(o, c) - rnd() * 2, close: c, volume: 500 + Math.floor(rnd() * 300) });
      p = c;
    }
  return out;
}
const C5 = candles(30, 9);
const lastT = Date.parse(C5[C5.length - 1].date);
// A candle still forming 2 minutes into the next slot, as the live feed has it during market hours.
const forming: Candle = { date: new Date(lastT + 300_000).toISOString(), open: 6000, high: 6050, low: 5950, close: 6020, volume: 90 };
const RAW = [...C5, forming];
const NOW = lastT + 300_000 + 120_000;

describe("stable finished candles", () => {
  test("the same array while only the forming candle changes; a new one when a candle finishes or is corrected", () => {
    const a = keepFinished(undefined, RAW, NOW);
    expect(a).toHaveLength(C5.length);
    expect(keepFinished(a, [...C5, { ...forming, close: 6031, high: 6060 }], NOW)).toBe(a);
    expect(keepFinished(a, [...C5, { ...forming }], NOW + 60_000)).toBe(a);
    const finished = keepFinished(a, RAW, lastT + 600_000);
    expect(finished).not.toBe(a);
    expect(finished).toHaveLength(C5.length + 1);
    const corrected = [...C5.slice(0, -1), { ...C5[C5.length - 1], close: C5[C5.length - 1].close + 1 }, forming];
    expect(keepFinished(a, corrected, NOW)).not.toBe(a);
  });
  test("half-hour boundaries line up with IST half hours", () => {
    const t = Date.parse("2026-12-22T10:47:00+05:30");
    expect(new Date(halfHourOf(t)).toISOString()).toBe(new Date(Date.parse("2026-12-22T10:30:00+05:30")).toISOString());
    expect(halfHourOf(Date.parse("2026-12-22T11:00:00+05:30"))).toBe(Date.parse("2026-12-22T11:00:00+05:30"));
  });
  test("radar, structure, base and missed-move engines: identical results from the finished candles alone", () => {
    const done = finishedAt(RAW, NOW);
    const run = <T,>(f: (c5: Candle[]) => T) => [JSON.stringify(f(RAW)), JSON.stringify(f(done))];
    const inp = { sym: "CRUDEOIL" as const, now: NOW, contract: null, marketOpen: true };
    for (const [a, b] of [run((c5) => opportunityRadar({ ...inp, c5 })), run((c5) => structureEngine({ ...inp, c5 })), run((c5) => baseEngine({ ...inp, c5 })), run((c5) => missedMoveEngine({ ...inp, c5 }))]) expect(b).toBe(a);
  });
  test("the recent-miss replay: once per half hour gives exactly what every refresh gave", () => {
    for (const minutes of [1, 7, 13, 22, 29]) {
      const now = halfHourOf(NOW) + minutes * 60_000;
      const raw = [...C5.filter((c) => Date.parse(c.date) < now - 300_000), { ...forming, date: new Date(Math.floor(now / 300_000) * 300_000).toISOString() }];
      const at = halfHourOf(now);
      const every = recentMisses(raw, undefined, now);
      expect(every?.stats.n).toBeGreaterThan(0);
      expect(JSON.stringify(recentMisses(finishedAt(raw, at), undefined, at))).toBe(JSON.stringify(every));
    }
  });
});
