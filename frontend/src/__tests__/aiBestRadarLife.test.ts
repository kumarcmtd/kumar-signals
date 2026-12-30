import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Candle } from "../types";
import type { Bar } from "../utils/strategy/series";
import { makeSeries } from "../utils/radar/series";
import { resampleCandles } from "../utils/candleResample";
import { DEFAULT_SETTINGS } from "../utils/aiBest/risk";
import type { FastFrame, Setup } from "../utils/aiBest/kit";
import type { Catalyst } from "../utils/aiBest/impulse";
import type { Opp } from "../utils/aiBestV2/kit";
import { dayBeforeFn } from "../utils/aiBestV2/scanV2";
import { completeCandles, duplicateCount, reliability } from "../utils/aiBestV2/reliability";
import { fromV1, fromV2, mergeSignals, sameMove } from "../utils/aiBestRadar/collect";
import { kindLabel, phaseOf, type RadarItem, type RadarSignal } from "../utils/aiBestRadar/kit";
import { opportunityId, trackOpportunities } from "../utils/aiBestRadar/lifecycle";
import { buildRadar } from "../utils/aiBestRadar/radar";
import { radarSignals, type RadarScanCtx } from "../utils/aiBestRadar/scan";
import { isLowEvidence, LOW_EVIDENCE } from "../utils/aiBestRadar/evidence";
import { FEATURES } from "../config/features";
import type { TrackedOpp } from "../utils/aiBestRadar/lifecycle";
import { topConfirmedBySide } from "../utils/aiBestRadar/presentation";

// AI-BEST Radar fixes: independent moves stay separate, lasting IDs and the full lifecycle, phases, catalysts that
// need a price reaction, data quality and the switch. Hand-made signals and candles (never results); ATR5 = 1.
const T = Date.parse("2026-12-22T08:00:00Z"); // 13:30 IST
const M = 60_000;
const L = (price: number, label = "support tested 3×") => ({ price, label, strength: 70 });
const sig = (o: Partial<RadarSignal>): RadarSignal => ({ source: "V2", kind: "momentum", side: "CE", tf: 1, status: "CONFIRMED", detectedAt: T - 2 * M, confirmedAt: T, trigger: "made-up", triggerPrice: 100, price: 100.3, invalidation: 99.2, origin: 99.5, level: null, evidence: [{ label: "volume above normal", ok: true }], risks: ["made-up"], relVol: 1.5, body: 0.7, loc: 0.8, ...o });
const merge = (xs: RadarSignal[], trend = "unknown" as const) => mergeSignals(xs, [], 1, trend);
const pe = (o: Partial<RadarSignal>) => sig({ side: "PE", price: 99.7, invalidation: 100.8, ...o });

describe("independent moves get separate opportunities (the sameMove fix)", () => {
  test("a fresh rally is never hidden inside an older EXTENDED rally (before: one item, 'do not chase')", () => {
    const old = sig({ origin: 95, triggerPrice: 96.5, price: 102.3, status: "EXTENDED", detectedAt: T - 50 * M, confirmedAt: T - 45 * M });
    const fresh = sig({ origin: 101.5, triggerPrice: 102, price: 102.3, tf: 3 });
    const items = merge([old, fresh]);
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.triggerPrice === 102)?.status).toBe("CONFIRMED");
    expect(items[0].headline).not.toBe("EXTENDED — DO NOT CHASE");
    expect(new Set(items.map((i) => i.key)).size).toBe(2);
  });
  test("two independent sell-offs stay separate too", () => {
    const items = merge([pe({ origin: 105, triggerPrice: 103.5, price: 97.7, status: "EXTENDED", detectedAt: T - 60 * M, confirmedAt: T - 55 * M }), pe({ origin: 98.5, triggerPrice: 98, price: 97.7 })]);
    expect(items).toHaveLength(2);
    expect(items.map((i) => i.status).sort()).toEqual(["CONFIRMED", "EXTENDED"]);
  });
  test("one rally seen on 1m, 3m and 5m by V2, V1 and the radar is ONE opportunity", () => {
    const items = merge([sig({ tf: 1 }), sig({ tf: 3, source: "V1", triggerPrice: 100.2, confirmedAt: T - 3 * M }), sig({ tf: 5, source: "RADAR", kind: "volumeThrust", triggerPrice: 99.9, confirmedAt: T - 5 * M })]);
    expect(items).toHaveLength(1);
    expect(items[0].frames).toEqual([1, 3, 5]);
    expect([...items[0].sources].sort()).toEqual(["RADAR", "V1", "V2"]);
  });
  test("bounces at two different supports stay separate; the same support seen by V1 and V2 merges", () => {
    const a = sig({ kind: "supportBounce", level: L(98), origin: 98, triggerPrice: 98.6, price: 98.8 });
    const b = sig({ kind: "supportBounce", source: "V1", tf: 5, level: L(98.1), origin: 98.1, triggerPrice: 98.7, price: 98.8, confirmedAt: T - 5 * M });
    const c = sig({ kind: "supportBounce", level: L(96.5), origin: 96.5, triggerPrice: 97.1, price: 98.8, status: "EXTENDED", confirmedAt: T - 15 * M });
    const items = merge([a, b, c]);
    expect(items).toHaveLength(2);
    expect(items.find((i) => i.level?.price !== 96.5)?.sources.length).toBe(2);
  });
  test("rejections at two different resistances stay separate", () => {
    const items = merge([pe({ kind: "resistanceRejection", level: L(102, "resistance"), origin: 102, triggerPrice: 101.4 }), pe({ kind: "resistanceRejection", level: L(103.4, "resistance"), origin: 103.4, triggerPrice: 102.8, confirmedAt: T - 8 * M })]);
    expect(items).toHaveLength(2);
  });
  test("a breakout and a breakdown never merge; breakouts of different levels stay separate", () => {
    const up = sig({ kind: "rangeBreak", level: L(101, "range high"), origin: 101, triggerPrice: 101.2, price: 101.4 });
    const dn = pe({ kind: "rangeBreak", level: L(99, "range low"), origin: 99, triggerPrice: 98.8, price: 98.7 });
    const pdh = sig({ kind: "prevDayBreak", level: L(103, "previous day's high"), origin: 103, triggerPrice: 103.2, price: 103.4 });
    expect(merge([up, dn, pdh])).toHaveLength(3);
    expect(sameMove(up, dn, 1)).toBe(false);
  });
  test("a failed breakout (sweep) and a breakout at the same level are different setups", () => {
    const brk = sig({ kind: "rangeBreak", level: L(101), origin: 101, triggerPrice: 101.2 });
    const failed = pe({ kind: "sweep", level: L(101), origin: 101, triggerPrice: 100.8 });
    expect(merge([brk, failed])).toHaveLength(2);
  });
  test("the same support bounced twice 45 minutes apart = two opportunities; one setup still waiting = one", () => {
    const first = sig({ kind: "supportBounce", level: L(98), origin: 98, triggerPrice: 98.6, detectedAt: T - 50 * M, confirmedAt: T - 45 * M });
    const second = sig({ kind: "supportBounce", level: L(98), origin: 98, triggerPrice: 98.6, detectedAt: T - 3 * M, confirmedAt: T });
    expect(merge([first, second])).toHaveLength(2);
    const w1 = sig({ kind: "supportBounce", status: "EARLY", confirmedAt: null, detectedAt: T - 40 * M, level: L(98), origin: 98, triggerPrice: 98.6 });
    const w2 = { ...w1, source: "V1" as const, status: "DEVELOPING" as const, detectedAt: T };
    expect(merge([w1, w2])).toHaveLength(1);
  });
  test("a fresh EARLY reading beside an EXTENDED one is kept apart (it is not 'do not chase')", () => {
    const items = merge([sig({ status: "EXTENDED" }), sig({ status: "EARLY", confirmedAt: null, triggerPrice: 100.1, origin: 99.6 })]);
    expect(items.map((i) => i.status).sort()).toEqual(["EARLY", "EXTENDED"]);
  });
  test("pullback continuations far apart stay separate; level-less reversals at different extremes too", () => {
    expect(merge([sig({ kind: "pullback", triggerPrice: 92, origin: 90, status: "EARLY", confirmedAt: null }), sig({ kind: "pullback" })])).toHaveLength(2);
    expect(merge([sig({ kind: "trendReversal", source: "RADAR", origin: 96, triggerPrice: 97, confirmedAt: T - 40 * M }), sig({ kind: "trendReversal", source: "RADAR", origin: 101, triggerPrice: 102 })])).toHaveLength(2);
  });
  test("keys are unique in one scan, and sameMove is symmetric", () => {
    const items = merge([sig({ status: "EXTENDED" }), sig({ status: "EARLY", confirmedAt: null })]);
    expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
    let seed = 7;
    const r = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
    const kinds = ["momentum", "supportBounce", "rangeBreak", "pullback", "news"] as const;
    const pool = Array.from({ length: 40 }, () => sig({ kind: kinds[Math.floor(r() * 5)], side: r() < 0.5 ? "CE" : "PE", triggerPrice: 100 + r() * 2, origin: 99 + r() * 2, detectedAt: T - Math.floor(r() * 60) * M, confirmedAt: r() < 0.3 ? null : T - Math.floor(r() * 40) * M, status: (["EARLY", "DEVELOPING", "CONFIRMED", "EXTENDED"] as const)[Math.floor(r() * 4)] }));
    for (const a of pool) for (const b of pool) expect(sameMove(a, b, 1)).toBe(sameMove(b, a, 1));
  });
});

describe("timeframes are context, never permission; phases", () => {
  test("a 5-minute reversal against the higher-timeframe trend is shown exactly as with it", () => {
    const s = [sig({ kind: "supportBounce", tf: 5, level: L(98), origin: 98, triggerPrice: 98.6 })];
    const shown = (["up", "down", "range", "unknown"] as const).map((tr) => merge(s, tr as never).map((i) => `${i.status}|${i.headline}`));
    for (const x of shown) expect(x).toEqual(shown[0]);
  });
  test("early reversal, confirmed reversal and trend continuation are told apart", () => {
    expect(phaseOf("reversal", "EARLY", "CE", "down")).toBe("EARLY REVERSAL");
    expect(phaseOf("reversal", "DEVELOPING", "PE", "up")).toBe("EARLY REVERSAL");
    expect(phaseOf("reversal", "CONFIRMED", "CE", "down")).toBe("CONFIRMED REVERSAL");
    expect(phaseOf("breakout", "CONFIRMED", "CE", "up")).toBe("TREND CONTINUATION");
    expect(phaseOf("breakout", "CONFIRMED", "CE", "down")).toBe("BREAKOUT");
    expect(phaseOf("momentum", "DEVELOPING", "PE", "up")).toBe("MOMENTUM BURST");
    expect(phaseOf("continuation", "EARLY", "PE", "range")).toBe("TREND CONTINUATION");
    expect(phaseOf("catalyst", "CONFIRMED", "CE", "range")).toBe("CATALYST REACTION");
  });
});

const v1 = (over: Partial<Setup>): Setup => ({ id: "breakout", side: "CE", tf: 3, stage: "TRIGGERED", watchAt: T - 6 * M, triggerAt: T, trigger: "made-up", price: 100.6, confirm: 100.5, invalidation: 99.2, level: { price: 100.4, kind: "resistance", tests: 3, label: "resistance tested 3×" }, atr: 1, evidence: [{ label: "volume", ok: true }], relVol: 1.3, ...over });
const v2 = (over: Partial<Opp>): Opp => ({ engine: "B", id: "rejection", side: "CE", tf: 5, stage: "CONFIRMED", detectedAt: T - 5 * M, confirmedAt: T, trigger: "made-up", triggerPrice: 100.5, price: 100.6, invalidation: 99.5, origin: 99.8, level: { price: 99.9, label: "support", strength: 75 }, evidence: [], risks: ["made-up"], relVol: 1.6, extended: false, body: 0.7, loc: 0.8, ...over });

describe("every requested setup type reaches the radar with its own label", () => {
  test("V1 and V2 setups map to bounces, rejections, breakouts, breakdowns, failed breaks, retests, pullbacks and momentum", () => {
    const seen = [
      fromV1(v1({ id: "supportReversal", level: { price: 99.9, kind: "support", tests: 3, label: "support" } }), 1, null),
      fromV1(v1({ id: "resistanceRejection", side: "PE", price: 99.4, confirm: 99.5, invalidation: 100.8 }), 1, null),
      fromV1(v1({ id: "breakout" }), 1, null),
      fromV1(v1({ id: "breakdown", side: "PE", price: 99.4, confirm: 99.5, invalidation: 100.8 }), 1, null),
      fromV1(v1({ id: "retest" }), 1, null),
      fromV1(v1({ id: "momentum", level: null }), 1, null),
      fromV2(v2({ id: "sweep" })),
      fromV2(v2({ id: "sweep", side: "PE", price: 99.4, triggerPrice: 99.5, invalidation: 100.6 })),
      fromV2(v2({ id: "flag", engine: "A" })),
      fromV2(v2({ id: "ignition", engine: "A" })),
      fromV2(v2({ id: "squeeze", engine: "A" })),
      fromV2(v2({ id: "levelBreak", engine: "A", level: { price: 100.4, label: "previous session's high 100.40", strength: null } })),
    ].map((s) => kindLabel(s.kind, s.side));
    expect(seen).toEqual(["Strong support bounce", "Strong resistance rejection", "Range breakout", "Range breakdown", "Breakout retest holding", "Bullish momentum expansion", "Failed breakdown (sweep & reclaim)", "Failed breakout (sweep & reclaim)", "Shallow-pullback continuation up", "Bullish momentum expansion", "Range breakout", "Previous-day high breakout"]);
  });
});

// ---- Catalysts need a price reaction.
const bar = (i: number, o: number, h: number, l: number, c: number, v = 100): Bar => ({ t: T - 60 * M + i * M, o, h, l, c, v });
function chop(n: number): Bar[] {
  return Array.from({ length: n }, (_, i) => {
    const o = 100 + (i % 2 ? 0.2 : -0.2);
    const c = 100 + (i % 2 ? -0.2 : 0.2);
    return bar(i, o, Math.max(o, c) + 0.1, Math.min(o, c) - 0.1, c);
  });
}
function ctxFor(bars: Bar[], cat: Catalyst): RadarScanCtx {
  return {
    atr5: 1,
    v1: { levels: [], vwapAt: () => NaN, atr5: 1, catalyst: cat },
    v2: { a: { atr5: 1, ranges: [], pdh: null, pdl: null, dayBefore: dayBeforeFn(bars) }, b: { atr5: 1, zones: [] }, c: { atr5: 1, news: cat, weather: null, eiaAt: null } },
    lines: [],
    trend15: "unknown",
    catalystKind: "news",
  };
}
const frame = (bars: Bar[]): FastFrame => ({ tf: 1, s: { ...makeSeries(bars, 1), relVol: bars.map(() => 1.2) }, t: bars.length - 1 });

describe("news and weather never make an opportunity by themselves", () => {
  const flat = chop(60);
  const cat: Catalyst = { at: flat[52].t, dir: 1, label: "strongly bullish news (made-up)", strength: 80 };
  test("a fresh bullish headline on a flat market: no catalyst opportunity", () => {
    const sigs = radarSignals([frame(flat)], ctxFor(flat, cat));
    expect(sigs.filter((s) => s.kind === "news" || s.kind === "weather" || s.kind === "eia")).toHaveLength(0);
  });
  test("the same headline followed by a real move its way: a news-driven opportunity appears", () => {
    const moved = flat.slice(0, 53);
    let p = 100;
    for (let k = 0; k < 7; k++) {
      moved.push(bar(53 + k, p, p + 0.55, p - 0.05, p + 0.5, 300));
      p += 0.5;
    }
    const sigs = radarSignals([frame(moved)], ctxFor(moved, cat));
    expect(sigs.some((s) => s.kind === "news" && s.side === "CE")).toBe(true);
    expect(sigs.some((s) => s.kind === "news" && s.side === "PE")).toBe(false);
  });
});

// ---- Lifecycle: lasting IDs, INVALIDATED, COMPLETED.
const item = (o: Partial<RadarSignal>): RadarItem => merge([sig(o)])[0];
const b1 = (t: number, h: number, l: number, c = (h + l) / 2): Bar => ({ t, o: c, h, l, c, v: 100 });

describe("lifecycle: lasting opportunity IDs and how each one ends", () => {
  test("the ID stays while the detectors re-read the same move; an independent move gets a new ID", () => {
    let tr = trackOpportunities([], [item({ status: "DEVELOPING", confirmedAt: null })], [], T + M, 1, "CRUDEOIL");
    const id = tr[0].id;
    expect(id).toMatch(/^CR-\d{4}-CE-[0-9A-Z]{4}$/);
    tr = trackOpportunities(tr, [item({ triggerPrice: 100.2, origin: 99.6 })], [b1(T + M, 100.4, 100.0)], T + 3 * M, 1, "CRUDEOIL");
    expect(tr).toHaveLength(1);
    expect(tr[0].id).toBe(id);
    expect(tr[0].life).toBe("CONFIRMED");
    tr = trackOpportunities(tr, [item({ triggerPrice: 100.2, origin: 99.6 }), item({ triggerPrice: 103, origin: 102.5, price: 103.2, invalidation: 102.2, detectedAt: T + 2 * M, confirmedAt: T + 3 * M })], [b1(T + 3 * M, 100.6, 100.3)], T + 4 * M, 1, "CRUDEOIL");
    expect(tr).toHaveLength(2);
    expect(new Set(tr.map((x) => x.id)).size).toBe(2);
    expect(opportunityId("NATURALGAS", tr[0].item)).toMatch(/^NG-/);
  });
  test("INVALIDATED when a finished candle trades through the invalidation; the same setup is not re-listed", () => {
    let tr = trackOpportunities([], [item({})], [], T + M, 1, "CRUDEOIL");
    tr = trackOpportunities(tr, [item({})], [b1(T + M, 100.4, 99.1)], T + 2 * M + 5_000, 1, "CRUDEOIL");
    expect(tr[0].life).toBe("INVALIDATED");
    expect(tr[0].note).toMatch(/traded through 99\.20/);
    tr = trackOpportunities(tr, [item({})], [b1(T + M, 100.4, 99.1), b1(T + 2 * M, 99.6, 99.3)], T + 3 * M, 1, "CRUDEOIL");
    expect(tr).toHaveLength(1);
  });
  test("a sweep and reclaim that appears AFTER the invalidation is a new opportunity", () => {
    let tr = trackOpportunities([], [item({ kind: "supportBounce", level: L(99.5), origin: 99.5, triggerPrice: 99.9 })], [], T + M, 1, "CRUDEOIL");
    tr = trackOpportunities(tr, [], [b1(T + M, 100.2, 99.1)], T + 2 * M, 1, "CRUDEOIL");
    expect(tr[0].life).toBe("INVALIDATED");
    tr = trackOpportunities(tr, [item({ kind: "sweep", level: L(99.4), origin: 99.4, triggerPrice: 99.8, detectedAt: T + 3 * M, confirmedAt: T + 4 * M, invalidation: 98.9 })], [b1(T + M, 100.2, 99.1), b1(T + 2 * M, 99.7, 99.2), b1(T + 3 * M, 99.9, 99.3)], T + 5 * M, 1, "CRUDEOIL");
    expect(tr.map((x) => x.life).sort()).toEqual(["CONFIRMED", "INVALIDATED"]);
  });
  test("COMPLETED once T2 (+2 ATR5 from the price at confirmation) is reached; T1 noted on the way", () => {
    let tr = trackOpportunities([], [item({ price: 100.3 })], [], T + M, 1, "CRUDEOIL");
    expect(tr[0].t1).toBeCloseTo(101.3);
    expect(tr[0].t2).toBeCloseTo(102.3);
    tr = trackOpportunities(tr, [item({ price: 101.4 })], [b1(T + M, 101.4, 100.2)], T + 2 * M, 1, "CRUDEOIL");
    expect(tr[0].t1Hit).toBe(true);
    expect(tr[0].life).toBe("CONFIRMED");
    tr = trackOpportunities(tr, [], [b1(T + M, 101.4, 100.2), b1(T + 2 * M, 102.4, 101.3)], T + 3 * M, 1, "CRUDEOIL");
    expect(tr[0].life).toBe("COMPLETED");
  });
  test("a candle that hits both the stop and T2 counts as INVALIDATED; candles before its detection candle ended never count", () => {
    let tr = trackOpportunities([], [item({})], [b1(T - 5 * M, 100.5, 98)], T + M, 1, "CRUDEOIL");
    expect(tr[0].life).toBe("CONFIRMED");
    tr = trackOpportunities(tr, [], [b1(T + M, 103, 99)], T + 2 * M, 1, "CRUDEOIL");
    expect(tr[0].life).toBe("INVALIDATED");
  });
  test("a still-forming candle is ignored; unreported ones fade after 20 min; endings stay 90 min; yesterday is dropped", () => {
    let tr = trackOpportunities([], [item({})], [], T + M, 1, "CRUDEOIL");
    tr = trackOpportunities(tr, [], [b1(T + M, 100.3, 98)], T + M + 30_000, 1, "CRUDEOIL");
    expect(tr[0].life).toBe("CONFIRMED");
    expect(trackOpportunities(tr, [], [], T + 25 * M, 1, "CRUDEOIL")).toHaveLength(0);
    const ended = trackOpportunities(tr, [], [b1(T + M, 100.3, 98)], T + 2 * M, 1, "CRUDEOIL");
    expect(trackOpportunities(ended, [], [], T + 80 * M, 1, "CRUDEOIL")).toHaveLength(1);
    expect(trackOpportunities(ended, [], [], T + 100 * M, 1, "CRUDEOIL")).toHaveLength(0);
    expect(trackOpportunities(ended, [], [], T + 20 * 3600_000, 1, "CRUDEOIL")).toHaveLength(0);
  });
});

// ---- Data quality.
const NOW = Date.parse("2026-12-22T08:30:00Z");
function market(endMs: number): Candle[] {
  let seed = 11;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = [];
  let p = 6000;
  let vel = 0;
  const IST = 5.5 * 3600_000;
  for (let d = 24; d >= 0; d--) {
    const day = Math.floor((endMs + IST) / 86_400_000) - d;
    const wd = new Date(day * 86_400_000).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const open = day * 86_400_000 - IST + 9 * 3600_000;
    for (let m = 0; m < 870; m++) {
      const t = open + m * 60_000;
      if (t + 60_000 > endMs) break;
      const o = p;
      vel = 0.85 * vel + (rnd() - 0.5) * 4;
      p += vel;
      out.push({ date: new Date(t).toISOString(), open: o, high: Math.max(o, p) + rnd(), low: Math.min(o, p) - rnd(), close: p, volume: 100 + Math.round(rnd() * 400) });
    }
  }
  return out;
}
describe("data quality", () => {
  const all = market(NOW);
  const input = (m1: Candle[], now = NOW, withChain = false) => ({ sym: "CRUDEOIL" as const, now, m1: m1.slice(-1800), m1FetchedAt: now, c5: resampleCandles(m1, 5), c5FetchedAt: now, c30: resampleCandles(m1, 30), chain: withChain ? null : null, chainAt: null, news: [], lot: 100, settings: DEFAULT_SETTINGS });
  test("repeated minutes are removed (latest copy kept) and reported", () => {
    const dup = [...all.slice(0, -3), { ...all[all.length - 3], close: all[all.length - 3].close + 0.5 }, ...all.slice(-3)];
    expect(duplicateCount(dup)).toBe(1);
    const clean = completeCandles(dup, 1, NOW, NOW);
    expect(clean).toHaveLength(all.length);
    expect(clean[clean.length - 3].close).toBe(all[all.length - 3].close);
    const rows = reliability({ now: NOW, sessionOpen: true, sessionStart: NOW - 4 * 3600_000, m1: dup, m1FetchedAt: NOW, m1Error: null, last5End: NOW - M, chain: null, chainAt: null, lotFromExchange: true });
    expect(rows.find((r) => r.label === "No repeated 1-minute candles")?.ok).toBe(false);
    expect(JSON.stringify(buildRadar(input(dup)).items.map((i) => i.key))).toBe(JSON.stringify(buildRadar(input(all)).items.map((i) => i.key)));
  });
  test("stale 1-minute candles: nothing is scanned (DATA UNAVAILABLE), never old setups shown as live", () => {
    const v = buildRadar(input(all.slice(0, -6)));
    expect(v.status).toBe("DATA UNAVAILABLE");
    expect(v.items).toHaveLength(0);
    expect(buildRadar(input(all)).status).toBe("LIVE");
  });
  test("a missing option chain never hides an underlying opportunity", () => {
    const a = buildRadar(input(all));
    const b = buildRadar({ ...input(all), chain: undefined, chainAt: null });
    expect(b.items.map((i) => i.key)).toEqual(a.items.map((i) => i.key));
  });
});

describe("evidence list, safety and the switch", () => {
  test("low-evidence families come only from the training replay and are per market", () => {
    for (const m of ["CRUDEOIL", "NATURALGAS"] as const) for (const why of Object.values(LOW_EVIDENCE[m])) expect(why).toMatch(/2023-24 training/);
    expect(isLowEvidence(undefined, "momentum", "CONFIRMED")).toBe(false);
    for (const m of ["CRUDEOIL", "NATURALGAS"] as const) for (const fam of Object.keys(LOW_EVIDENCE[m])) {
      expect(fam).toMatch(/^[a-zA-Z]+\|(forming|confirmed)$/);
      expect(typeof kindLabel(fam.split("|")[0] as RadarSignal["kind"], "CE")).toBe("string");
    }
  });
  test("a low-evidence family is flagged, never STRONG and listed after normal items — but never hidden", () => {
    expect(Object.keys(LOW_EVIDENCE.CRUDEOIL).length).toBeGreaterThan(0);
    const sweep = sig({ kind: "sweep", level: L(99.5, "swept the day low and reclaimed"), origin: 99.5, triggerPrice: 100, relVol: 2.5, evidence: [{ label: "volume above normal", ok: true }, { label: "range expansion", ok: true }, { label: "closed back inside", ok: true }] });
    const thrust = sig({ kind: "momentum", origin: 103, triggerPrice: 104, price: 104.2, invalidation: 103.2 });
    for (const sym of ["CRUDEOIL", "NATURALGAS"] as const) {
      expect(isLowEvidence(sym, "sweep", "CONFIRMED")).toBe(true);
      const items = mergeSignals([sweep, thrust], [], 1, "unknown", sym);
      expect(items).toHaveLength(2);
      const s = items.find((i) => i.kind === "sweep")!;
      expect(s.lowEvidence).toBe(true);
      expect(s.headline.startsWith("STRONG")).toBe(false);
      expect(items[items.length - 1].kind).toBe("sweep");
      expect(items.find((i) => i.kind === "momentum")!.lowEvidence).toBe(false);
    }
    expect(mergeSignals([sweep], [], 1, "unknown").every((i) => !i.lowEvidence)).toBe(true);
  });
  test("the lifecycle and its hook keep everything in memory: no storage, no network, no records", () => {
    for (const f of ["../utils/aiBestRadar/lifecycle.ts", "../utils/aiBestRadar/replay.ts", "../hooks/aiBest/useRadarLifecycle.ts", "../utils/aiBestRadar/evidence.ts"]) {
      const src = readFileSync(join(__dirname, f), "utf8");
      expect(src, f).not.toMatch(/localStorage|sessionStorage|fetch\(|upsert|persist|indexedDB|placeOrder/);
    }
  });
  test("the panel is still behind FEATURES.AI_BEST_RADAR; the whole page still behind FEATURES.AI_BEST", () => {
    expect(typeof FEATURES.AI_BEST_RADAR).toBe("boolean");
    const page = readFileSync(join(__dirname, "../pages/AiBest.tsx"), "utf8");
    expect(page).toMatch(/\{FEATURES\.AI_BEST_RADAR && m\.radar && \(/);
    expect(page).toMatch(/<RadarPanel v=\{m\.radar\} tracked=\{tracked\} expanded=\{showDetails\} \/>/);
    const hook = readFileSync(join(__dirname, "../hooks/aiBest/useAiBest.ts"), "utf8");
    expect(hook).toMatch(/FEATURES\.AI_BEST_RADAR && includeExtras \? buildRadar\(/);
  });
});

describe("AI-BEST simple view: only the top confirmed setup per side", () => {
  const tracked = (
    id: string,
    side: "CE" | "PE",
    life: "EARLY" | "DEVELOPING" | "CONFIRMED" | "EXTENDED" | "INVALIDATED" | "COMPLETED",
    strength: number,
    lowEvidence = false,
    carried = false,
  ) =>
    ({
      id,
      life,
      carried,
      firstSeen: T,
      confirmedAt: T,
      item: { side, strength, lowEvidence },
    }) as unknown as TrackedOpp;

  test("ranks confirmed setups by evidence strength and excludes early, extended, low-evidence and previous-session rows", () => {
    const picks = topConfirmedBySide([
      tracked("ce-early", "CE", "DEVELOPING", 99),
      tracked("ce-low", "CE", "CONFIRMED", 98, true),
      tracked("ce-extended", "CE", "EXTENDED", 97),
      tracked("ce-old", "CE", "CONFIRMED", 96, false, true),
      tracked("ce-best", "CE", "CONFIRMED", 82),
      tracked("ce-second", "CE", "CONFIRMED", 75),
      tracked("pe-best", "PE", "CONFIRMED", 79),
    ]);

    expect(picks.CE?.id).toBe("ce-best");
    expect(picks.PE?.id).toBe("pe-best");
  });

  test("returns no headline setup if a side has no current confirmed candidate", () => {
    const picks = topConfirmedBySide([tracked("pe-early", "PE", "EARLY", 90)]);
    expect(picks.CE).toBeUndefined();
    expect(picks.PE).toBeUndefined();
  });
});
