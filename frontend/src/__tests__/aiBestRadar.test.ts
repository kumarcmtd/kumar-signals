import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Candle, OptionsAnalytics } from "../types";
import type { Bar } from "../utils/strategy/series";
import { makeSeries } from "../utils/radar/series";
import { resampleCandles } from "../utils/candleResample";
import { b76 } from "../utils/strategy/black76";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import { DEFAULT_SETTINGS } from "../utils/aiBest/risk";
import { pickOption } from "../utils/aiBest/options";
import type { FastFrame, Setup } from "../utils/aiBest/kit";
import type { Opp } from "../utils/aiBestV2/kit";
import { levelRetest, trendReversal, volumeThrust } from "../utils/aiBestRadar/detectors";
import { fromV1, fromV2, mergeSignals } from "../utils/aiBestRadar/collect";
import { headlineOf, type RadarSignal } from "../utils/aiBestRadar/kit";
import { manualTrade } from "../utils/aiBestRadar/manual";
import { buildRadar } from "../utils/aiBestRadar/radar";
import { FEATURES } from "../config/features";

// AI-BEST Opportunity Radar on hand-made candles and a made-up market (never results). ATR5 = 1 in the
// hand-made pictures.
const T0 = Date.parse("2026-12-22T04:00:00Z");
const A5 = 1;
const bar = (tf: number) => (i: number, o: number, h: number, l: number, c: number, v = 100): Bar => ({ t: T0 + i * tf * 60_000, o, h, l, c, v });
function chop(n: number, mid: number, amp: number, tf = 1): Bar[] {
  const b = bar(tf);
  return Array.from({ length: n }, (_, i) => {
    const o = mid + (i % 2 ? amp : -amp) / 2;
    const c = mid + (i % 2 ? -amp : amp) / 2;
    return b(i, o, Math.max(o, c) + amp / 4, Math.min(o, c) - amp / 4, c);
  });
}
const push = (bars: Bar[], rows: number[][], tf = 1) => rows.reduce((acc, [o, h, l, c]) => [...acc, bar(tf)(acc.length, o, h, l, c)], bars);
function frameOf(bars: Bar[], relVol?: number | null, lastRelVol?: number, tf = 1): FastFrame {
  const s = makeSeries(bars, tf);
  if (relVol !== undefined) s.relVol = s.relVol.map(() => relVol);
  if (lastRelVol !== undefined) s.relVol[bars.length - 1] = lastRelVol;
  return { tf, s, t: bars.length - 1 };
}
const flip = (bars: Bar[]) => bars.map((b) => ({ ...b, o: 200 - b.o, h: 200 - b.l, l: 200 - b.h, c: 200 - b.c }));

describe("radar detector: strong volume candle", () => {
  const base = chop(40, 100, 0.6);
  const thrust = push(base, [[100, 101.3, 99.95, 101.25]]);
  test("DEVELOPING when it prints, CONFIRMED when the next candle holds its midpoint, nothing when it fails", () => {
    expect(volumeThrust(frameOf(thrust, 1, 2.5), "CE", A5)?.status).toBe("DEVELOPING");
    const f = frameOf(push(thrust, [[101.25, 101.5, 101.0, 101.4]]), 1);
    f.s.relVol[thrust.length - 1] = 2.5;
    expect(volumeThrust(f, "CE", A5)?.status).toBe("CONFIRMED");
    const g = frameOf(push(thrust, [[101.25, 101.3, 100.2, 100.4]]), 1);
    g.s.relVol[thrust.length - 1] = 2.5;
    expect(volumeThrust(g, "CE", A5)).toBeNull();
  });
  test("no volume data = no volume claim; normal volume = nothing; the PE mirror works", () => {
    expect(volumeThrust(frameOf(thrust, null), "CE", A5)).toBeNull();
    expect(volumeThrust(frameOf(thrust, 1, 1.1), "CE", A5)).toBeNull();
    expect(volumeThrust(frameOf(flip(thrust), 1, 2.5), "PE", A5)?.status).toBe("DEVELOPING");
    expect(volumeThrust(frameOf(thrust, 1, 2.5), "PE", A5)).toBeNull();
  });
});

describe("radar detector: sudden reversal", () => {
  // Chop at 102, a fast 2.4-point drop in 5 candles, then a strong up candle, then a close above half the drop.
  const drop = push(chop(40, 102, 0.4), [
    [102, 102.1, 101.5, 101.55],
    [101.55, 101.6, 101.0, 101.05],
    [101.05, 101.1, 100.5, 100.55],
    [100.55, 100.6, 100.0, 100.05],
    [100.05, 100.1, 99.7, 99.75],
  ]);
  const turn = push(drop, [[99.75, 100.6, 99.7, 100.55]]);
  test("DEVELOPING on the strong turn, CONFIRMED once half the run is won back, mirrored for PE", () => {
    expect(trendReversal(frameOf(turn, 1.5), "CE", A5)?.status).toBe("DEVELOPING");
    const conf = push(turn, [[100.55, 101.1, 100.5, 101.05]]);
    const r = trendReversal(frameOf(conf, 1.5), "CE", A5)!;
    expect(r.status).toBe("CONFIRMED");
    expect(r.invalidation).toBeLessThan(99.7);
    expect(trendReversal(frameOf(flip(conf), 1.5), "PE", A5)?.status).toBe("CONFIRMED");
  });
  test("no fast run = no reversal", () => {
    expect(trendReversal(frameOf(push(chop(40, 102, 0.4), [[102, 102.5, 101.95, 102.45]]), 1.5), "CE", A5)).toBeNull();
  });
});

describe("radar detector: breakout retest", () => {
  const L = [{ price: 101, label: "the previous day's high", dir: 1 as const }];
  const broke = push(chop(40, 100.5, 0.4), [
    [100.6, 101.4, 100.55, 101.35],
    [101.35, 101.6, 101.3, 101.55],
  ]);
  test("EARLY while it pulls back, DEVELOPING at the line, CONFIRMED on a strong close beyond the retest candle", () => {
    expect(levelRetest(frameOf(push(broke, [[101.55, 101.6, 101.35, 101.4]])), "CE", L, A5)?.status).toBe("EARLY");
    const atLine = push(broke, [[101.55, 101.6, 101.1, 101.2]]);
    expect(levelRetest(frameOf(atLine), "CE", L, A5)?.status).toBe("DEVELOPING");
    expect(levelRetest(frameOf(push(atLine, [[101.2, 101.75, 101.15, 101.7]])), "CE", L, A5)?.status).toBe("CONFIRMED");
  });
  test("a close back inside the old range cancels it", () => {
    expect(levelRetest(frameOf(push(broke, [[101.55, 101.6, 100.6, 100.7]])), "CE", L, A5)).toBeNull();
  });
});

const v1 = (over: Partial<Setup>): Setup => ({ id: "breakout", side: "CE", tf: 3, stage: "WATCH", watchAt: T0, triggerAt: null, trigger: "made-up", price: 100, confirm: 100.5, invalidation: 99.2, level: { price: 100.4, kind: "resistance", tests: 3, label: "resistance tested 3×" }, atr: 1, evidence: [{ label: "volume", ok: true }], relVol: 1.3, ...over });
const v2 = (over: Partial<Opp>): Opp => ({ engine: "B", id: "rejection", side: "CE", tf: 5, stage: "WATCH", detectedAt: T0, confirmedAt: null, trigger: "made-up", triggerPrice: 100.5, price: 100.2, invalidation: 99.5, origin: 99.8, level: { price: 99.9, label: "support", strength: 75 }, evidence: [], risks: ["made-up"], relVol: 1.6, extended: false, body: 0.7, loc: 0.8, ...over });

describe("stages: nothing is hidden by a score gate, an option or a VWAP rule", () => {
  test("V1: before the trigger = EARLY, crossed = DEVELOPING, triggered = CONFIRMED, ran far = EXTENDED", () => {
    expect(fromV1(v1({}), A5, null).status).toBe("EARLY");
    expect(fromV1(v1({ price: 100.6 }), A5, null).status).toBe("DEVELOPING");
    expect(fromV1(v1({ stage: "TRIGGERED", triggerAt: T0, price: 100.7 }), A5, null).status).toBe("CONFIRMED");
    expect(fromV1(v1({ stage: "TRIGGERED", triggerAt: T0, price: 101.8 }), A5, null).status).toBe("EXTENDED");
  });
  test("V1 momentum flagged 'far from VWAP' without a trigger is still shown (DEVELOPING), not dropped", () => {
    const s = fromV1(v1({ id: "momentum", stage: "EXTENDED", triggerAt: null, level: null, confirm: 101, price: 100.9 }), A5, null);
    expect(s.status).toBe("DEVELOPING");
    expect(s.kind).toBe("momentum");
  });
  test("V2: a rejection candle without confirmation = DEVELOPING; a zone being pressed = EARLY; confirmed / extended", () => {
    expect(fromV2(v2({})).status).toBe("DEVELOPING");
    expect(fromV2(v2({ id: "zoneBreak", engine: "B", price: 100.3 })).status).toBe("EARLY");
    expect(fromV2(v2({ stage: "CONFIRMED", confirmedAt: T0 })).status).toBe("CONFIRMED");
    expect(fromV2(v2({ stage: "CONFIRMED", confirmedAt: T0, extended: true })).status).toBe("EXTENDED");
    expect(fromV2(v2({ id: "levelBreak", engine: "A", level: { price: 101, label: "previous session's high 101.00", strength: null } })).kind).toBe("prevDayBreak");
  });
});

describe("merging and headlines", () => {
  const sigA: RadarSignal = fromV1(v1({ id: "supportReversal", stage: "TRIGGERED", triggerAt: T0, price: 100.7, level: { price: 99.95, kind: "support", tests: 4, label: "support" } }), A5, null);
  const sigB: RadarSignal = fromV2(v2({ stage: "CONFIRMED", confirmedAt: T0 }));
  test("the same bounce seen by V1 and V2 at the same level is ONE opportunity; the other side stays separate", () => {
    const items = mergeSignals([sigA, sigB, { ...sigB, side: "PE", kind: "resistanceRejection" }], [], A5, "unknown");
    const ce = items.filter((i) => i.side === "CE");
    expect(ce).toHaveLength(1);
    expect(ce[0].sources.sort()).toEqual(["V1", "V2"]);
    expect(ce[0].frames).toEqual([3, 5]);
    expect(items.filter((i) => i.side === "PE")).toHaveLength(1);
  });
  test("headline rules (fixed before testing)", () => {
    expect(headlineOf("EXTENDED", "breakout", "CE", true)).toBe("EXTENDED — DO NOT CHASE");
    expect(headlineOf("CONFIRMED", "reversal", "CE", true)).toBe("STRONG BULLISH OPPORTUNITY");
    expect(headlineOf("CONFIRMED", "reversal", "PE", false)).toBe("BEARISH OPPORTUNITY");
    expect(headlineOf("EARLY", "breakout", "CE", false)).toBe("BREAKOUT FORMING");
    expect(headlineOf("DEVELOPING", "breakout", "PE", false)).toBe("BREAKDOWN FORMING");
    expect(headlineOf("DEVELOPING", "momentum", "PE", false)).toBe("MOMENTUM EXPANSION");
    expect(headlineOf("EARLY", "reversal", "CE", false)).toBe("POSSIBLE REVERSAL");
    expect(headlineOf("EARLY", "catalyst", "PE", false)).toBe("EARLY BEARISH SETUP");
  });
});

// ---- A made-up market for the live builder.
const NOW = Date.parse("2026-12-22T08:30:00Z");
function chain(F: number, step: number): OptionsAnalytics {
  const rows = Array.from({ length: 13 }, (_, i) => {
    const K = Math.round(F / step) * step + (i - 6) * step;
    const leg = (call: boolean) => {
      const p = b76(F, K, 15 / 252, 0.35, call);
      return { ltp: p, oi: 9000, iv: 35, volume: 6000, change: 0, changePercent: 0, bid: p * 0.998, ask: p * 1.002 };
    };
    return { strike: K, call: leg(true), put: leg(false) };
  });
  return { symbol: "CRUDEOIL", tradingSymbol: "CRUDEOIL FUT", expiry: "2027-01-15", spot: F, atmStrike: null, pcr: null, bias: "neutral", support: null, resistance: null, maxPain: null, rows } as unknown as OptionsAnalytics;
}
function market(sessions: number, endMs: number, seed0: number): Candle[] {
  let seed = seed0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = [];
  let p = 6000;
  let vel = 0;
  const IST = 5.5 * 3600_000;
  let day = Math.floor((endMs + IST) / 86_400_000);
  const days: number[] = [];
  while (days.length < sessions) {
    const wd = new Date(day * 86_400_000).getUTCDay();
    if (wd !== 0 && wd !== 6) days.unshift(day);
    day--;
  }
  for (const d of days) {
    const open = d * 86_400_000 - IST + 9 * 3600_000;
    for (let m = 0; m < 870; m++) {
      const t = open + m * 60_000;
      if (t + 60_000 > endMs) break;
      const o = p;
      vel = 0.85 * vel + (rnd() - 0.5) * 4;
      p += vel;
      out.push({ date: new Date(t).toISOString(), open: o, high: Math.max(o, p) + rnd(), low: Math.min(o, p) - rnd(), close: p, volume: 100 + Math.round(rnd() * 400) * (rnd() < 0.03 ? 4 : 1) });
    }
  }
  return out;
}

describe("live radar on a made-up market", () => {
  const all = market(25, NOW + 6 * 3600_000, 3);
  const input = (now: number, withChain = true) => {
    const m1 = all.filter((c) => Date.parse(c.date) + 60_000 <= now);
    return { sym: "CRUDEOIL" as const, now, m1: m1.slice(-1800), m1FetchedAt: now, c5: resampleCandles(m1, 5), c5FetchedAt: now, c30: resampleCandles(m1, 30), chain: withChain ? chain(m1[m1.length - 1].close, 50) : null, chainAt: withChain ? now - 5_000 : null, news: [], lot: 100, settings: DEFAULT_SETTINGS };
  };
  test("closed market and missing candles say so and show nothing", () => {
    expect(buildRadar({ ...input(NOW), now: Date.parse("2026-12-26T08:30:00Z") }).status).toBe("MCX CLOSED");
    expect(buildRadar({ ...input(NOW), m1: [], c5: [], c30: [] }).status).toBe("DATA UNAVAILABLE");
  });
  test("over a session: both sides appear, every stage is used, reasons and strength are always there, no BUY / SELL", () => {
    const seen = { CE: 0, PE: 0 } as Record<string, number>;
    const stages = new Set<string>();
    for (let k = 0; k < 60; k++) {
      const v = buildRadar(input(NOW - 4 * 3600_000 + k * 8 * 60_000));
      for (const it of v.items) {
        seen[it.side]++;
        stages.add(it.status);
        expect(it.why.length).toBeGreaterThan(0);
        expect(it.strength).toBeGreaterThanOrEqual(0);
        expect(it.strength).toBeLessThanOrEqual(100);
        expect(`${it.headline} ${it.label}`).not.toMatch(/\b(BUY|SELL)\b/);
      }
    }
    expect(seen.CE).toBeGreaterThan(0);
    expect(seen.PE).toBeGreaterThan(0);
    for (const s of ["EARLY", "DEVELOPING", "CONFIRMED"]) expect(stages.has(s)).toBe(true);
  }, 60_000);
  test("a missing option chain never removes an opportunity; layer B says what is missing", () => {
    for (let k = 0; k < 20; k++) {
      const now = NOW - 3 * 3600_000 + k * 11 * 60_000;
      const a = buildRadar(input(now, true));
      const b = buildRadar(input(now, false));
      expect(b.items.map((i) => `${i.key}|${i.status}|${i.headline}`)).toEqual(a.items.map((i) => `${i.key}|${i.status}|${i.headline}`));
      for (const m of Object.values(b.manual)) {
        expect(m.optionUsable).toBe(false);
        expect(m.restrictions.join(" ")).toMatch(/Option/);
        expect(Number.isFinite(m.t1.fut) && Number.isFinite(m.t2.fut)).toBe(true);
      }
    }
  }, 60_000);
  test("no look-ahead: candles after `now` change nothing", () => {
    const now = NOW - 2 * 3600_000;
    const x = input(now);
    const extra = all.filter((c) => Date.parse(c.date) + 60_000 > now).slice(0, 30);
    const y = { ...x, m1: [...x.m1, ...extra], c5: resampleCandles([...all.filter((c) => Date.parse(c.date) + 60_000 <= now), ...extra], 5) };
    expect(JSON.stringify(buildRadar(y))).toBe(JSON.stringify(buildRadar(x)));
  });
});

describe("layer B: targets, stop and the rupee target", () => {
  const F = 6000;
  const it = { ...mergeSignals([fromV2(v2({ stage: "CONFIRMED", confirmedAt: T0, price: F, triggerPrice: F - 1, invalidation: F - 4, origin: F - 5, level: null }))], [], 10, "unknown")[0] };
  const env = { price: F, atr5: 10, pick: pickOption("CRUDEOIL", "CE", chain(F, 50), NOW - 5_000, F, NOW), zones: [], lot: 100, tick: 0.1, costs: DEFAULT_COSTS, settings: DEFAULT_SETTINGS, minutesToClose: 300, session: { open: true, lastEntryPassed: false, eiaBlock: false }, rel: [] };
  test("T1 = 1 ATR5, T2 = 2 ATR5, a too-close stop widened to 0.5 ATR5, the Rs target shown with how far it needs", () => {
    const m = manualTrade(it, env);
    expect(m.t1.fut).toBe(F + 10);
    expect(m.t2.fut).toBe(F + 20);
    expect(m.stop.atr5).toBe(0.5);
    expect(m.optionUsable).toBe(true);
    expect(m.maxLoss).toBeGreaterThan(0);
    expect(m.t2.net!).toBeGreaterThan(m.t1.net!);
    if (m.ext.fut !== null) expect(m.ext.net).toBe(DEFAULT_SETTINGS.targetRs);
  });
  test("without a chain the underlying levels stay and the option side is DATA UNAVAILABLE", () => {
    const m = manualTrade(it, { ...env, pick: pickOption("CRUDEOIL", "CE", null, null, F, NOW) });
    expect(m.optionUsable).toBe(false);
    expect(m.t1.net).toBeNull();
    expect(m.t2.fut).toBe(F + 20);
  });
});

describe("independence and the switch", () => {
  test("no radar file imports Ai Happy code, the shared app store, trade logs or any order code", () => {
    const dir = join(__dirname, "../utils/aiBestRadar");
    for (const f of readdirSync(dir))
      for (const l of readFileSync(join(dir, f), "utf8")
        .split("\n")
        .filter((x) => x.startsWith("import")))
        expect(l, f).not.toMatch(/happy|appStore|tradeLog|ledger|costStore|\border\b|placeOrder/i);
  });
  test("the radar is behind FEATURES.AI_BEST_RADAR in the hook and on the page, and records nothing", () => {
    expect(typeof FEATURES.AI_BEST_RADAR).toBe("boolean");
    const hook = readFileSync(join(__dirname, "../hooks/aiBest/useAiBest.ts"), "utf8");
    expect(hook).toMatch(/FEATURES\.AI_BEST_RADAR && includeExtras \? buildRadar\(/);
    expect(hook.match(/buildRadar\(/g)?.length).toBe(1);
    expect(hook).not.toMatch(/radar[^\n]*upsert|upsert[^\n]*radar/i);
    const page = readFileSync(join(__dirname, "../pages/AiBest.tsx"), "utf8");
    expect(page).toMatch(/\{FEATURES\.AI_BEST_RADAR && m\.radar && \(/);
  });
});
