import { describe, expect, test } from "vitest";
import type { Bar } from "../utils/strategy/series";
import { mergeRadar, lifecycleOf } from "../utils/radar/lifecycle";
import type { RadarItem, RadarView } from "../utils/radar/opportunityRadar";
import { optionCheck, NOT_VERIFIED } from "../utils/radar/optionCheck";
import { majorMoves, matchEvents, eventStats, type Detection } from "../utils/radar/eventAudit";
import type { OptionsAnalytics } from "../types";

const NOW = Date.parse("2026-12-22T08:00:00Z");
const item = (over: Partial<RadarItem> = {}): RadarItem => ({
  family: "breakout",
  state: "BREAKOUT CONFIRMED",
  stage: "confirmed",
  bias: "CE",
  tf: 15,
  idx: 99,
  at: NOW - 5 * 60_000,
  price: 6010,
  zone: { id: "R-1", lower: 5990, upper: 6000, centre: 5995, tests: 3, reaction: 1.4, status: "broken" },
  trigger: 6000,
  invalidation: 5985,
  targets: [6030, 6060, 6090],
  extAtr: 0.5,
  atr: 20,
  evidence: { structure: true, zone: true, displacement: true, expansion: false, volume: null, retest: null },
  note: "",
  quality: "Strong",
  mtf: "Partially aligned",
  ageBars: 0,
  ...over,
});
const view = (items: RadarItem[]): RadarView => ({ sym: "CRUDEOIL", contract: "CRUDEOIL26JANFUT", source: "MCX", asOf: NOW, price: 6010, stale: false, note: null, items, all: items, rows: [] });
const bar = (t: number, h: number, l: number): Bar => ({ t, o: (h + l) / 2, h, l, c: (h + l) / 2, v: 1 });

describe("radar lifecycle", () => {
  test("the same setup on the next scans adds nothing: one record, no duplicate alert", () => {
    const a = mergeRadar([], view([item()]), [], NOW, true);
    expect(a.created).toHaveLength(1);
    expect(a.confirmed).toHaveLength(1);
    const b = mergeRadar(a.records, view([item()]), [], NOW + 300_000, true);
    expect(b.records).toHaveLength(1);
    expect(b.created).toHaveLength(0);
    expect(b.confirmed).toHaveLength(0);
    expect(b.changed).toBe(false);
  });
  test("a later candle cannot rewrite the first detection or the levels frozen at confirmation", () => {
    const a = mergeRadar([], view([item()]), [], NOW, true);
    const b = mergeRadar(a.records, view([item({ trigger: 6050, invalidation: 6020, at: NOW + 600_000 })]), [], NOW + 600_000, true);
    expect(b.records[0]).toMatchObject({ firstSeen: NOW, trigger: 6000, invalidation: 5985, confirmedAt: NOW - 5 * 60_000 });
  });
  test("state changes are appended; the confirmed setup ends at T1 or at the invalidation (stop first if both)", () => {
    const w = mergeRadar([], view([item({ state: "RESISTANCE PRESSURE", stage: "watch", trigger: null, invalidation: null, targets: null })]), [], NOW - 900_000, true);
    expect(lifecycleOf(w.records[0])).toBe("WATCH");
    const c = mergeRadar(w.records, view([item()]), [], NOW, true);
    expect(c.records[0].transitions.map((x) => x.state)).toEqual(["RESISTANCE PRESSURE", "BREAKOUT CONFIRMED"]);
    const won = mergeRadar(c.records, view([]), [bar(NOW, 6035, 6005)], NOW + 300_000, true);
    expect(won.records[0].outcome).toBe("TARGET");
    const both = mergeRadar(c.records, view([]), [bar(NOW, 6035, 5980)], NOW + 300_000, true);
    expect(both.records[0].outcome).toBe("STOP");
  });
  test("a watch that fades expires; a close through its zone invalidates it", () => {
    const w = mergeRadar([], view([item({ state: "WATCHING SUPPORT", stage: "watch", family: "supportBase", trigger: null, invalidation: null, targets: null, zone: { id: "S-1", lower: 5990, upper: 6000, centre: 5995, tests: 2, reaction: 1, status: "active" } })]), [], NOW, true);
    expect(mergeRadar(w.records, view([]), [bar(NOW, 6005, 5995)], NOW + 46 * 60_000, true).records[0].outcome).toBe("EXPIRED");
    expect(mergeRadar(w.records, view([]), [bar(NOW, 5992, 5970)], NOW + 5 * 60_000, true).records[0].outcome).toBe("INVALIDATED");
  });
  test("records carry the MCX contract they came from (rollover keeps old and new apart)", () => {
    expect(mergeRadar([], view([item()]), [], NOW, true).records[0].contract).toBe("CRUDEOIL26JANFUT");
  });
});

describe("option execution layer", () => {
  const chain = (over: Partial<OptionsAnalytics["rows"][number]["call"]> = {}, expiry = "2027-01-14"): OptionsAnalytics =>
    ({ symbol: "CRUDEOIL", tradingSymbol: "CRUDEOIL26JANFUT", expiry, spot: 6010, atmStrike: 6000, rows: [{ strike: 6000, call: { ltp: 150, oi: 5000, iv: 32, volume: 3000, change: 0, changePercent: 0, bid: 149.5, ask: 150.5, delta: 0.52, theta: -4, ...over }, put: { ltp: 140, oi: 5000, iv: 32, volume: 3000, change: 0, changePercent: 0, bid: 139.5, ask: 140.5 } }] }) as unknown as OptionsAnalytics;
  test("a watch reading is never priced as an option trade", () => {
    expect(optionCheck("CRUDEOIL", item({ stage: "watch" }), chain(), NOW, NOW, 6010, 20, 300).verified).toBe(false);
  });
  test("no chain, no bid/ask, a wide spread or expiry day: UNDERLYING SETUP CONFIRMED – OPTION EXECUTION NOT VERIFIED", () => {
    expect(optionCheck("CRUDEOIL", item(), undefined, NOW, NOW, 6010, 20, 300).headline).toBe(NOT_VERIFIED);
    expect(optionCheck("CRUDEOIL", item(), chain({ bid: null, ask: null }), NOW, NOW, 6010, 20, 300).reasons.join(" ")).toMatch(/No bid\/ask/);
    expect(optionCheck("CRUDEOIL", item(), chain({ bid: 140, ask: 160 }), NOW, NOW, 6010, 20, 300).reasons.join(" ")).toMatch(/Spread/);
    expect(optionCheck("CRUDEOIL", item(), chain({}, "2026-12-22"), NOW, NOW, 6010, 20, 300).reasons.join(" ")).toMatch(/Expiry day/);
  });
  test("a stale quote or a futures price far from the trigger is not verified", () => {
    expect(optionCheck("CRUDEOIL", item(), chain(), NOW - 10 * 60_000, NOW, 6010, 20, 300).reasons.join(" ")).toMatch(/min old/);
    expect(optionCheck("CRUDEOIL", item(), chain(), NOW, NOW, 6040, 20, 300).reasons.join(" ")).toMatch(/ATR from the trigger/);
  });
  test("premium levels are Black-76 estimates, the reward is after spread and every charge", () => {
    const v = optionCheck("CRUDEOIL", item(), chain(), NOW, NOW, 6010, 20, 300);
    expect(v.estimate).not.toBeNull();
    expect(v.estimate!.t2).toBeGreaterThan(v.estimate!.stop);
    expect(v.quote?.spreadPct).toBeCloseTo(0.7, 1);
  });
});

describe("event audit and the missed-opportunity report", () => {
  const H = 3_600_000;
  const T = Date.parse("2026-11-02T03:30:00Z");
  const bars: Bar[] = [];
  for (let i = 0; i < 40; i++) {
    const c = i < 20 ? 100 + Math.sin(i) * 0.2 : 100 + (i - 19) * 0.9;
    bars.push({ t: T + i * H, o: c - 0.1, h: c + 0.5, l: c - 0.5, c, v: 1 });
  }
  const atr = bars.map(() => 1);
  const ev = majorMoves(bars, atr, 60);
  test("a predeclared major move (3 ATR within 12 candles from a swing low) is found", () => {
    expect(ev.some((e) => e.dir === 1)).toBe(true);
  });
  const up = ev.find((e) => e.dir === 1)!;
  const d = (at: number, stage: Detection["stage"]): Detection => ({ at, dir: 1, family: "breakout", state: "x", stage, tf: 60 });
  test("early, late and missed (with the reason) are kept apart", () => {
    expect(matchEvents([up], [d(up.startT + H, "confirmed")], 60)[0].status).toBe("early");
    expect(matchEvents([up], [d(up.endT, "confirmed")], 60)[0].status).toBe("late");
    expect(matchEvents([up], [d(up.startT + H, "extended")], 60)[0].reason).toBe("Seen only after the move was already extended");
    expect(matchEvents([up], [d(up.startT + H, "watch")], 60)[0].reason).toBe("Seen early, but the confirmation rule was too strict");
    expect(matchEvents([up], [], 60, { zoneNear: () => false })[0].reason).toBe("No support/resistance zone near the start");
    expect(eventStats(matchEvents([up], [], 60)).missed).toBe(1);
  });
});
