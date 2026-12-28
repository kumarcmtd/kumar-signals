// The floor pivot and CPR come from the PREVIOUS session's daily candle (utils/previousSession.ts).
//
// The server's daily candles hold completed sessions only (LIVE, Mon 28 Dec 2026: every daily reply from 09:12 to
// 12:44 IST ended on Thu 24 Dec), so during a session the newest daily candle IS the previous session and
// daily[length - 2] is the session two back. These fixtures have the server's shapes -- daily candles stamped at IST
// midnight, intraday bars in IST with the prior sessions stitched in -- and the MCX calendar around Christmas 2026:
// Fri 25 Dec a holiday, then the weekend, so the session before Mon 28 Dec is Thu 24 Dec. When the previous session
// cannot be confirmed the pivot is withheld and says so: "Pivot/CPR WITHHELD". Contract identity (the pages' and the
// server's part) is tested in pivotContract.test.ts and test/worker/pivotRollover.test.ts. Made-up prices (OFFLINE).
import { describe, expect, test } from "vitest";
import type { Candle } from "../types";
import { PIVOT_WITHHELD, previousSessionDaily } from "../utils/previousSession";
import { analyzeTimeframe } from "../utils/timeframeEngine";
import { evaluatePullbackReversal } from "../utils/pullbackReversalEngine";
import { centralPivotRange, pivotPoints } from "../utils/indicators";

const day = (date: string, open: number, high: number, low: number, close: number): Candle => ({ date: `${date}T00:00:00+05:30`, open, high, low, close, volume: 1000, oi: 0 });

/** Bars of one session from 09:00 IST, `minutes` apart, swinging between `lo` and `hi` and ending at `last`. */
function session(date: string, minutes: number, bars: number, lo: number, hi: number, last: number): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < bars; i++) {
    const m = 9 * 60 + i * minutes;
    const hh = String(Math.floor(m / 60)).padStart(2, "0");
    const mm = String(m % 60).padStart(2, "0");
    const swing = lo + ((hi - lo) * (1 + Math.sin(i / 3))) / 2;
    const close = i === bars - 1 ? last : Number(swing.toFixed(2));
    const open = i === 0 ? close : out[i - 1].close;
    out.push({ date: `${date}T${hh}:${mm}:00+05:30`, open, high: Math.max(open, close) + 0.3, low: Math.min(open, close) - 0.3, close, volume: 500 + (i % 7) * 40, oi: 0 });
  }
  return out;
}

// Daily candles as relayed on Mon 28 Dec during the session: up to Thu 24 Dec.
const DAILY: Candle[] = [
  day("2026-12-18", 98, 101, 96, 100),
  day("2026-12-21", 100, 104, 98, 102),
  day("2026-12-22", 102, 106, 100, 104),
  day("2026-12-23", 104, 112, 103, 110), // two sessions back: pivot 108.33
  day("2026-12-24", 110, 111, 96, 98), // the previous session: pivot 101.67
];
const D23 = DAILY[3];
const D24 = DAILY[4];

// 15-minute bars: 23 Dec and 24 Dec in full (09:00 to 23:45), and Mon 28 Dec so far (09:00 to 12:15, last 105).
const C15: Candle[] = [
  ...session("2026-12-23", 15, 60, 104, 111, 109.5),
  ...session("2026-12-24", 15, 60, 97, 110, 98.2),
  ...session("2026-12-28", 15, 14, 99, 104, 105),
];

describe("which daily candle is the previous session", () => {
  test("during Monday's session it is Thu 24 Dec -- across the 25 Dec holiday and the weekend -- not daily[length - 2]", () => {
    expect(previousSessionDaily(DAILY, C15)).toBe(D24);
    expect(DAILY[DAILY.length - 2]).toBe(D23);
  });

  test("after the close, if Monday's own daily candle is published, the previous session is still Thu 24 Dec", () => {
    const withToday = [...DAILY, day("2026-12-28", 99, 105, 98, 104)];
    expect(previousSessionDaily(withToday, C15)).toBe(D24);
  });

  test("stale daily candles (24 Dec missing): no previous session, not the 23 Dec candle", () => {
    expect(previousSessionDaily(DAILY.slice(0, -1), C15)).toBeNull();
  });

  test("a daily session missing from the middle of the list (Mon 28 Dec published, Thu 24 Dec absent): none, not 23 Dec", () => {
    const gap = [...DAILY.slice(0, -1), day("2026-12-28", 99, 105, 98, 104)];
    expect(previousSessionDaily(gap, C15)).toBeNull();
  });

  test("an older daily session missing (22 Dec absent) does not matter: the previous session is still Thu 24 Dec", () => {
    expect(previousSessionDaily(DAILY.filter((c) => !c.date.startsWith("2026-12-22")), C15)).toBe(D24);
  });

  test("intraday history missing the previous session (a gap, not a holiday): the two lists disagree, so none", () => {
    const gap = C15.filter((c) => !c.date.startsWith("2026-12-24"));
    expect(previousSessionDaily(DAILY, gap)).toBeNull();
  });

  test("only today's candles (the server could not add prior sessions): none rather than a guess", () => {
    expect(previousSessionDaily(DAILY, C15.filter((c) => c.date.startsWith("2026-12-28")))).toBeNull();
  });

  test("missing inputs give none", () => {
    expect(previousSessionDaily(undefined, C15)).toBeNull();
    expect(previousSessionDaily([], C15)).toBeNull();
    expect(previousSessionDaily(DAILY, undefined)).toBeNull();
    expect(previousSessionDaily(DAILY, [])).toBeNull();
  });

  test("the daily timeframe analysed on its own candles keeps daily[length - 2] (its newest bar is 24 Dec)", () => {
    expect(previousSessionDaily(DAILY, DAILY)).toBe(D23);
  });

  test("the candles' order does not matter, and unreadable times are skipped", () => {
    expect(previousSessionDaily([...DAILY].reverse(), [...C15].reverse())).toBe(D24);
    expect(previousSessionDaily(DAILY, [...C15, { ...C15[0], date: "not a time" }])).toBe(D24);
  });

  test("a daily candle stamped in UTC is read by its IST date", () => {
    const utc = { ...D24, date: "2026-12-23T18:30:00.000Z" };
    expect(previousSessionDaily([...DAILY.slice(0, -1), utc], C15)).toBe(utc);
  });

  test("Natural Gas rollover: once the January contract is the reference, its own history gives the previous session", () => {
    // The December contract expires at Monday's close. Monday evening on the January contract (28 Dec not yet in its
    // daily candles), then Tuesday 29 Dec on the January contract (28 Dec now a completed session).
    const janDaily = [day("2026-12-22", 330, 341, 327, 336), day("2026-12-23", 336, 338, 329, 331), day("2026-12-24", 331, 333, 320, 324)];
    const janMon = [...session("2026-12-24", 15, 60, 320, 333, 324.2), ...session("2026-12-28", 15, 60, 305, 320, 306)];
    expect(previousSessionDaily(janDaily, janMon)).toBe(janDaily[2]);
    const jan28 = day("2026-12-28", 319, 320, 304, 306.5);
    const janTue = [...janMon, ...session("2026-12-29", 15, 10, 304, 310, 308)];
    expect(previousSessionDaily([...janDaily, jan28], janTue)).toBe(jan28);
  });
});

describe("timeframe engine: pivot and CPR of the previous session", () => {
  const cprNote = (c: Candle) => {
    const p = pivotPoints(c);
    const cpr = centralPivotRange(c);
    return `CPR ${cpr.bc.toFixed(1)}–${cpr.tc.toFixed(1)}, Pivot ${p.pivot.toFixed(1)}`;
  };
  const sr = (dailyCandles: Candle[] | undefined) => analyzeTimeframe({ tf: "15", label: "15 Minutes", candles: C15, dailyCandles }).categories!.supportResistance;

  test("Monday's 15-minute read uses the 24 Dec pivot: price 105 is above it (+5), where the 23 Dec pivot put it below (-5)", () => {
    const withDaily = sr(DAILY);
    const without = sr(undefined);
    expect(withDaily.notes).toContain(cprNote(D24));
    expect(withDaily.notes).not.toContain(cprNote(D23));
    expect(pivotPoints(D24).pivot).toBeLessThan(105);
    expect(pivotPoints(D23).pivot).toBeGreaterThan(105);
    expect(withDaily.score - without.score).toBe(5);
  });

  test("stale daily candles: no pivot and no CPR -- the same score as no daily candles -- and the FIRST note says Pivot/CPR WITHHELD", () => {
    const stale = sr(DAILY.slice(0, -1));
    const without = sr(undefined);
    expect(stale.notes.some((n) => n.startsWith("CPR "))).toBe(false);
    expect(stale.score).toBe(without.score);
    // First, so the pages that show only the first note of each category (AI-Test Pro) show it too.
    expect(stale.notes).toEqual([PIVOT_WITHHELD, ...without.notes]);
    expect(PIVOT_WITHHELD.startsWith("Pivot/CPR WITHHELD")).toBe(true);
  });

  test("a clean read never carries the withheld note, and no daily candles at all add no note", () => {
    expect(sr(DAILY).notes).not.toContain(PIVOT_WITHHELD);
    expect(sr(undefined).notes).not.toContain(PIVOT_WITHHELD);
  });

  test("the daily timeframe's own read is unchanged: it still uses the candle before its newest bar", () => {
    const long: Candle[] = [];
    let p = 100;
    for (let i = 0, d = Date.UTC(2026, 8, 1); long.length < 80; i++, d += 86_400_000) {
      const wd = new Date(d).getUTCDay();
      if (wd === 0 || wd === 6) continue;
      const close = Number((p + Math.sin(i / 4) * 2).toFixed(2));
      long.push(day(new Date(d).toISOString().slice(0, 10), p, Math.max(p, close) + 1, Math.min(p, close) - 1, close));
      p = close;
    }
    const a = analyzeTimeframe({ tf: "1D", label: "Daily", candles: long, dailyCandles: long });
    expect(a.categories!.supportResistance.notes).toContain(cprNote(long[long.length - 2]));
  });
});

describe("pull-back engine: the daily pivot zone is the previous session's", () => {
  // 23 Dec far away (pivot 150) so its zone could not be confused with the 24 Dec one (pivot 101.67).
  const daily = [...DAILY.slice(0, 3), day("2026-12-23", 148, 152, 147, 151), D24];
  const hourly = [...session("2026-12-23", 60, 15, 104, 111, 109.5), ...session("2026-12-24", 60, 15, 97, 110, 98.2), ...session("2026-12-28", 60, 4, 99, 104, 105)];
  const zonesOf = (dailyCandles: Candle[] | undefined) => {
    const r = evaluatePullbackReversal({ commodity: "CRUDEOIL", timeframes: { "60": hourly }, dailyCandles, currentPrice: 105, now: Date.parse("2026-12-28T12:20:00+05:30") });
    return [...r.supportZones, ...r.resistanceZones].filter((z) => z.sources.includes("Daily pivot"));
  };

  test("the zone named 'Daily pivot' holds the 24 Dec pivot, and none sits at the 23 Dec pivot", () => {
    const zones = zonesOf(daily);
    const p24 = pivotPoints(D24).pivot;
    expect(zones.length).toBe(1);
    expect(zones[0].low).toBeLessThanOrEqual(p24);
    expect(zones[0].high).toBeGreaterThanOrEqual(p24);
    expect(zones.some((z) => z.mid > 130)).toBe(false);
  });

  test("stale daily candles: no daily pivot zone at all", () => {
    expect(zonesOf(daily.slice(0, -1))).toEqual([]);
  });

  const warningsOf = (dailyCandles: Candle[] | undefined) =>
    evaluatePullbackReversal({ commodity: "CRUDEOIL", timeframes: { "60": hourly }, dailyCandles, currentPrice: 105, now: Date.parse("2026-12-28T12:20:00+05:30") }).warnings;

  test("stale daily candles: the page's warnings say Pivot/CPR WITHHELD", () => {
    expect(warningsOf(daily.slice(0, -1))).toContain(`${PIVOT_WITHHELD}, so no daily pivot levels are used.`);
  });

  test("a clean read, or no daily candles at all, carries no such warning", () => {
    expect(warningsOf(daily).some((w) => w.startsWith("Pivot/CPR WITHHELD"))).toBe(false);
    expect(warningsOf(undefined).some((w) => w.startsWith("Pivot/CPR WITHHELD"))).toBe(false);
  });
});
