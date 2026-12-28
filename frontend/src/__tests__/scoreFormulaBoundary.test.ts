// Score-formula boundary tests: compressing volatility must never push a timeframe's score past neutral.
//
// analyzeTimeframe (utils/timeframeEngine.ts) folds five directional categories into a lean, then lets volatility
// amplify or dampen it:
//   W = (trend·0.25 + momentum·0.2 + priceAction·0.2 + volume·0.15 + supportResistance·0.1) / 0.9,   lean = W − 50
//   score = W + sign(lean) · (volatility − 50) · (0.1 / 0.9) · 5,   volatility 80 expanding · 50 steady · 35 compressing
// Compressing volatility subtracts 8.33 points in the direction of the lean, so a lean smaller than 8.33 used to come
// out on the OTHER side of 50: a slightly bullish lean read as SELL (42-44, PE side), a slightly bearish one as up to
// 58. The score now stops at exactly 50 (WAIT) when that happens; every other read keeps the value it had.
//
// These run the real analyzeTimeframe. The inputs of the five categories are fixed through the indicator and
// price-action helpers mocked below, so each case has an exact, hand-checkable lean; with no case set the helpers
// run for real (the last test uses real candles). The weights, the volatility read and the decision bands are untouched.
import { describe, expect, it, vi } from "vitest";
import type { Candle } from "../types";
import { analyzeTimeframe, type TimeframeAnalysis } from "../utils/timeframeEngine";

type Side = -1 | 0 | 1;
type Vol = "compressing" | "steady" | "expanding";
/** Fixed inputs for one read. Each vote moves its category by the stated points. */
interface Levers {
  stack?: Side; // EMA 20/50/200 stacked: trend ±20
  structure?: Side; // higher highs / lower lows: trend ±20
  bos?: Side; // break of structure: trend ±10 and price action ±15
  rsi?: Side; // RSI 70 / 30: momentum ±15
  macd?: Side; // MACD histogram above / below zero: momentum ±15
  pattern?: Side; // engulfing candle: price action ±15
  momentumScore?: number; // momentum ± momentumScore × 0.1 (−100..100)
  obv?: number; // OBV trend strength, signed (−100..100): volume ± |obv| / 100 × 25
}
type Case = Levers & { vol: Vol };

const ctl = vi.hoisted(() => ({ read: null as Case | null, bars: 60 }));

vi.mock("../utils/indicators", async (importOriginal) => {
  const real = await importOriginal<typeof import("../utils/indicators")>();
  const band = (widthPct: number) => ({ upper: 100 + widthPct / 2, middle: 100, lower: 100 - widthPct / 2 });
  return {
    ...real,
    computeIndicatorSnapshot: (...args: Parameters<typeof real.computeIndicatorSnapshot>) => {
      const c = ctl.read;
      if (!c) return real.computeIndicatorSnapshot(...args);
      const stack = c.stack ?? 0;
      // Band width 1% / 2% / 4% now against 2% twenty bars earlier (the engine reads the same candles less the last 20).
      const widthNow = { compressing: 1, steady: 2, expanding: 4 }[c.vol];
      return {
        ema9: null,
        ema20: stack ? 100 + stack : null,
        ema50: stack ? 100 : null,
        ema200: stack ? 100 - stack : null,
        rsi14: c.rsi ? 50 + 20 * c.rsi : null,
        macd: c.macd ? { line: c.macd, signal: 0, histogram: c.macd } : null,
        vwap: null,
        atr14: 1,
        adx14: null,
        superTrend: null,
        bollinger: band(args[0].length === ctl.bars ? widthNow : 2),
        pivots: null,
        trendDirection: "neutral" as const,
        momentumScore: c.momentumScore ?? null,
      };
    },
    stochasticRsi: (...args: Parameters<typeof real.stochasticRsi>) => (ctl.read ? null : real.stochasticRsi(...args)),
    obvTrend: (...args: Parameters<typeof real.obvTrend>) => {
      const c = ctl.read;
      if (!c) return real.obvTrend(...args);
      const o = c.obv ?? 0;
      return { direction: o > 0 ? ("bullish" as const) : o < 0 ? ("bearish" as const) : ("neutral" as const), strength: Math.abs(o) };
    },
  };
});

vi.mock("../utils/priceAction", async (importOriginal) => {
  const real = await importOriginal<typeof import("../utils/priceAction")>();
  const dir = (s: Side | undefined) => (s === 1 ? ("bullish" as const) : s === -1 ? ("bearish" as const) : ("neutral" as const));
  return {
    ...real,
    detectCandlePattern: (...args: Parameters<typeof real.detectCandlePattern>) => {
      const c = ctl.read;
      if (!c) return real.detectCandlePattern(...args);
      if (!c.pattern) return { pattern: "none" as const, direction: "neutral" as const };
      return { pattern: c.pattern > 0 ? ("bullish_engulfing" as const) : ("bearish_engulfing" as const), direction: dir(c.pattern) };
    },
    analyzeStructure: (...args: Parameters<typeof real.analyzeStructure>) => {
      const c = ctl.read;
      if (!c) return real.analyzeStructure(...args);
      const label = c.structure === 1 ? ("HH" as const) : c.structure === -1 ? ("LL" as const) : null;
      return { label, bos: !!c.bos, bosDirection: dir(c.bos), choch: false, trend: "neutral" as const };
    },
    // No swing points: no nearby support / resistance, no liquidity sweep, no premium / discount zone, no divergence.
    findSwingPoints: (...args: Parameters<typeof real.findSwingPoints>) => (ctl.read ? [] : real.findSwingPoints(...args)),
  };
});

const T0 = Date.parse("2026-12-21T09:00:00+05:30");
const FLAT: Candle[] = Array.from({ length: ctl.bars }, (_, i) => ({
  date: new Date(T0 + i * 300_000).toISOString(),
  open: 100,
  high: 100.5,
  low: 99.5,
  close: 100,
  volume: 1000,
}));

function read(c: Case): TimeframeAnalysis {
  ctl.read = c;
  try {
    return analyzeTimeframe({ tf: "60", label: "1h", candles: FLAT });
  } finally {
    ctl.read = null;
  }
}

type Categories = NonNullable<TimeframeAnalysis["categories"]>;
const categoriesOf = (r: TimeframeAnalysis): Categories => {
  if (!r.categories) throw new Error(`no categories: ${r.insufficient}`);
  return r.categories;
};
// The engine's own arithmetic, in the same order, from the category scores the read returned.
const weighted = (c: Categories) =>
  (c.trend.score * 0.25 + c.momentum.score * 0.2 + c.priceAction.score * 0.2 + c.volume.score * 0.15 + c.supportResistance.score * 0.1) / 0.9;
const leanOf = (c: Categories) => weighted(c) - 50;
function unrounded(c: Categories): number {
  const w = weighted(c);
  const lean = w - 50;
  const contribution = lean === 0 ? 0 : Math.sign(lean) * (c.volatility.score - 50);
  return Math.max(0, Math.min(100, w + contribution * (0.1 / 0.9) * 5));
}
/** The score the formula gave before the correction (no stop at 50). */
const scoreBeforeCorrection = (c: Categories) => Math.round(unrounded(c));
/** The volatility adjustment carries the score past 50, against the lean: the only reads the correction changes. */
const crossesNeutral = (c: Categories) => leanOf(c) * (unrounded(c) - 50) < 0;

describe("compressing volatility, lean within 8.33 points of neutral: the score stops at exactly 50 (WAIT)", () => {
  it.each([
    { name: "slightly bullish, lean +1.11", levers: { momentumScore: 50 }, lean: 10 / 9, was: "43 SELL, PE side" },
    { name: "just above 50, lean +0.01", levers: { momentumScore: 0.45 }, lean: 0.01, was: "42 SELL, PE side" },
    { name: "lean +0.5", levers: { momentumScore: 22.5 }, lean: 0.5, was: "42 SELL, PE side" },
    { name: "lean +2.8 (still SELL before)", levers: { obv: 67.2 }, lean: 2.8, was: "44 SELL, PE side" },
    { name: "lean +2.9", levers: { obv: 69.6 }, lean: 2.9, was: "45 WAIT" },
    { name: "lean +5", levers: { rsi: 1, obv: 40 }, lean: 5, was: "47 WAIT" },
    { name: "lean +7.8", levers: { rsi: 1, macd: 1, obv: 27.2 }, lean: 7.8, was: "49 WAIT" },
    { name: "slightly bearish, lean −1.11", levers: { momentumScore: -50 }, lean: -10 / 9, was: "57 WAIT" },
    { name: "just below 50, lean −0.01", levers: { momentumScore: -0.45 }, lean: -0.01, was: "58 WAIT" },
    { name: "lean −0.5", levers: { momentumScore: -22.5 }, lean: -0.5, was: "58 WAIT" },
    { name: "lean −5", levers: { rsi: -1, obv: -40 }, lean: -5, was: "53 WAIT" },
    { name: "lean −7.8", levers: { rsi: -1, macd: -1, obv: -27.2 }, lean: -7.8, was: "51 WAIT" },
  ] satisfies { name: string; levers: Levers; lean: number; was: string }[])("$name: was $was, now 50 WAIT", ({ levers, lean, was }) => {
    const r = read({ ...levers, vol: "compressing" });
    const c = categoriesOf(r);
    expect(c.volatility.score).toBe(35);
    expect(leanOf(c)).toBeCloseTo(lean, 9);
    expect(crossesNeutral(c)).toBe(true);
    expect(scoreBeforeCorrection(c)).toBe(Number(was.split(" ")[0]));
    expect(r.overallScore).toBe(50);
    expect(r.decision).toBe("WAIT");
    expect(r.bias).toBe("neutral");
    expect(r.optSide).toBeNull();
    expect(r.hitProbability).toBeNull();
    expect(r.underlyingStop).toBeNull();
    expect(r.underlyingTargets).toBeNull();
    expect(r.confidenceLabel).toBe("No High-Probability Trade");
    expect(r.signalStrength).toBe("Weak");
  });
});

describe("around the 8.33-point boundary (compressing volatility): the same score as before", () => {
  // At a lean of 25/3 the adjustment lands exactly on 50. Just inside (7.9, 8.3) it falls short of 50 by less than
  // half a point, so the rounded score was already 50; beyond the boundary it never reaches 50 and is unchanged.
  it.each([
    { lean: 7.9, label: "+7.9", levers: { rsi: 1, macd: 1, obv: 29.6 }, score: 50 },
    { lean: 8.3, label: "+8.3", levers: { rsi: 1, macd: 1, obv: 39.2 }, score: 50 },
    { lean: 25 / 3, label: "+25/3 (exactly on it)", levers: { rsi: 1, macd: 1, obv: 40 }, score: 50 },
    { lean: 8.34, label: "+8.34", levers: { rsi: 1, macd: 1, obv: 40.16 }, score: 50 },
    { lean: 9, label: "+9", levers: { rsi: 1, macd: 1, obv: 56 }, score: 51 },
    { lean: 10, label: "+10", levers: { rsi: 1, macd: 1, obv: 80 }, score: 52 },
    { lean: -7.9, label: "−7.9", levers: { rsi: -1, macd: -1, obv: -29.6 }, score: 50 },
    { lean: -8.3, label: "−8.3", levers: { rsi: -1, macd: -1, obv: -39.2 }, score: 50 },
    { lean: -25 / 3, label: "−25/3 (exactly on it)", levers: { rsi: -1, macd: -1, obv: -40 }, score: 50 },
    { lean: -8.34, label: "−8.34", levers: { rsi: -1, macd: -1, obv: -40.16 }, score: 50 },
    { lean: -9, label: "−9", levers: { rsi: -1, macd: -1, obv: -56 }, score: 49 },
    { lean: -10, label: "−10", levers: { rsi: -1, macd: -1, obv: -80 }, score: 48 },
  ] satisfies { lean: number; label: string; levers: Levers; score: number }[])("lean $label → $score WAIT", ({ levers, lean, score }) => {
    const r = read({ ...levers, vol: "compressing" });
    const c = categoriesOf(r);
    expect(leanOf(c)).toBeCloseTo(lean, 9);
    expect(r.overallScore).toBe(score);
    expect(r.overallScore).toBe(scoreBeforeCorrection(c));
    expect(r.decision).toBe("WAIT");
  });
});

describe("lean exactly 0: 50 WAIT at every volatility", () => {
  it.each(["compressing", "steady", "expanding"] satisfies Vol[])("%s volatility", (vol) => {
    // All five categories neutral, and two votes that cancel (price action +15, momentum −15).
    for (const levers of [{}, { pattern: 1, rsi: -1 }] satisfies Levers[]) {
      const r = read({ ...levers, vol });
      expect(leanOf(categoriesOf(r))).toBe(0);
      expect(r.overallScore).toBe(50);
      expect(r.decision).toBe("WAIT");
      expect(r.optSide).toBeNull();
    }
  });
});

const STRONG_BULL: Levers = { stack: 1, structure: 1, bos: 1, rsi: 1, macd: 1, pattern: 1, momentumScore: 100, obv: 100 }; // lean +33.61
const STRONG_BEAR: Levers = { stack: -1, structure: -1, bos: -1, rsi: -1, macd: -1, pattern: -1, momentumScore: -100, obv: -100 }; // −33.61
const BULL_20: Levers = { stack: 1, structure: 1, rsi: 1, macd: 1, momentumScore: 100 }; // lean +20
const BEAR_20: Levers = { stack: -1, structure: -1, rsi: -1, macd: -1, momentumScore: -100 }; // lean −20

describe("outside the affected zone: every read keeps the value it had", () => {
  it.each([
    { name: "strong bullish, compressing", levers: STRONG_BULL, vol: "compressing", score: 75, decision: "WATCH BUY", side: "CE" },
    { name: "strong bullish, steady", levers: STRONG_BULL, vol: "steady", score: 84, decision: "BUY", side: "CE" },
    { name: "strong bullish, expanding", levers: STRONG_BULL, vol: "expanding", score: 100, decision: "STRONG BUY", side: "CE" },
    { name: "strong bearish, compressing", levers: STRONG_BEAR, vol: "compressing", score: 25, decision: "SELL", side: "PE" },
    { name: "strong bearish, steady", levers: STRONG_BEAR, vol: "steady", score: 16, decision: "STRONG SELL", side: "PE" },
    { name: "strong bearish, expanding", levers: STRONG_BEAR, vol: "expanding", score: 0, decision: "STRONG SELL", side: "PE" },
    { name: "lean +20, compressing", levers: BULL_20, vol: "compressing", score: 62, decision: "WAIT", side: null },
    { name: "lean +20, steady", levers: BULL_20, vol: "steady", score: 70, decision: "WATCH BUY", side: "CE" },
    { name: "lean +20, expanding", levers: BULL_20, vol: "expanding", score: 87, decision: "BUY", side: "CE" },
    { name: "lean −20, compressing", levers: BEAR_20, vol: "compressing", score: 38, decision: "SELL", side: "PE" },
    { name: "lean −20, steady", levers: BEAR_20, vol: "steady", score: 30, decision: "SELL", side: "PE" },
    { name: "lean −20, expanding", levers: BEAR_20, vol: "expanding", score: 13, decision: "STRONG SELL", side: "PE" },
    // Steady (neutral) volatility adds nothing: the score is the five categories' weighted value.
    { name: "lean +0.01, steady", levers: { momentumScore: 0.45 }, vol: "steady", score: 50, decision: "WAIT", side: null },
    { name: "lean −0.01, steady", levers: { momentumScore: -0.45 }, vol: "steady", score: 50, decision: "WAIT", side: null },
    { name: "lean +1.11, steady", levers: { momentumScore: 50 }, vol: "steady", score: 51, decision: "WAIT", side: null },
    { name: "lean −1.11, steady", levers: { momentumScore: -50 }, vol: "steady", score: 49, decision: "WAIT", side: null },
    { name: "lean +5, steady", levers: { rsi: 1, obv: 40 }, vol: "steady", score: 55, decision: "WAIT", side: null },
    { name: "lean −5, steady", levers: { rsi: -1, obv: -40 }, vol: "steady", score: 45, decision: "WAIT", side: null },
    { name: "lean +8.34, steady", levers: { rsi: 1, macd: 1, obv: 40.16 }, vol: "steady", score: 58, decision: "WAIT", side: null },
    { name: "lean −8.34, steady", levers: { rsi: -1, macd: -1, obv: -40.16 }, vol: "steady", score: 42, decision: "SELL", side: "PE" },
    // Expanding volatility adds 16.67 points in the lean's direction, so even a 0.01 lean reads 67 (WATCH BUY) or 33
    // (SELL). That is existing behaviour, outside this correction; these pin it so any change to it is a separate decision.
    { name: "lean +0.01, expanding", levers: { momentumScore: 0.45 }, vol: "expanding", score: 67, decision: "WATCH BUY", side: "CE" },
    { name: "lean −0.01, expanding", levers: { momentumScore: -0.45 }, vol: "expanding", score: 33, decision: "SELL", side: "PE" },
    { name: "lean +1.11, expanding", levers: { momentumScore: 50 }, vol: "expanding", score: 68, decision: "WATCH BUY", side: "CE" },
    { name: "lean −1.11, expanding", levers: { momentumScore: -50 }, vol: "expanding", score: 32, decision: "SELL", side: "PE" },
    { name: "lean +5, expanding", levers: { rsi: 1, obv: 40 }, vol: "expanding", score: 72, decision: "WATCH BUY", side: "CE" },
    { name: "lean −5, expanding", levers: { rsi: -1, obv: -40 }, vol: "expanding", score: 28, decision: "SELL", side: "PE" },
  ] satisfies { name: string; levers: Levers; vol: Vol; score: number; decision: TimeframeAnalysis["decision"]; side: "CE" | "PE" | null }[])(
    "$name → $score $decision",
    ({ levers, vol, score, decision, side }) => {
      const r = read({ ...levers, vol });
      const c = categoriesOf(r);
      expect(crossesNeutral(c)).toBe(false);
      expect(r.overallScore).toBe(score);
      expect(r.overallScore).toBe(scoreBeforeCorrection(c));
      expect(r.decision).toBe(decision);
      expect(r.optSide).toBe(side);
      expect(r.hitProbability === null).toBe(decision === "WAIT");
    }
  );
});

// Seeded, so every run checks the same reads.
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Each read's own check: inside the zone exactly 50 / WAIT, outside it the old score, never past 50 against the lean. */
function problemsWith(r: TimeframeAnalysis, what: string): string[] {
  const c = categoriesOf(r);
  const lean = leanOf(c);
  const score = r.overallScore ?? NaN;
  const out: string[] = [];
  if (lean * (score - 50) < 0) out.push(`${what}: lean ${lean.toFixed(3)} but score ${score}`);
  if (crossesNeutral(c)) {
    if (score !== 50 || r.decision !== "WAIT" || r.optSide !== null) out.push(`${what}: zone read gave ${score} ${r.decision} ${r.optSide}`);
  } else if (score !== scoreBeforeCorrection(c)) {
    out.push(`${what}: outside the zone ${score}, before ${scoreBeforeCorrection(c)}`);
  }
  return out;
}

describe("properties over 3,000 seeded reads with fixed inputs", () => {
  const sample: TimeframeAnalysis[] = [];
  const reads = () => {
    if (sample.length) return sample;
    const rnd = mulberry32(20261228);
    const vote = (): Side => (Math.floor(rnd() * 3) - 1) as Side;
    for (let i = 0; i < 1000; i++) {
      const continuous = { momentumScore: (rnd() * 2 - 1) * 100, obv: (rnd() * 2 - 1) * 100 };
      // Half the sample stays within ±6.4 of neutral (continuous inputs only), where the affected zone is.
      const levers: Levers =
        i % 2 === 0 ? continuous : { ...continuous, stack: vote(), structure: vote(), bos: vote(), rsi: vote(), macd: vote(), pattern: vote() };
      for (const vol of ["compressing", "steady", "expanding"] satisfies Vol[]) sample.push(read({ ...levers, vol }));
    }
    return sample;
  };

  it("inside the zone exactly 50 / WAIT, outside it the score the formula gave before, never past 50 against the lean", () => {
    const all = reads();
    expect(all.flatMap((r, i) => problemsWith(r, `read ${i}`))).toEqual([]);
    const zone = all.filter((r) => crossesNeutral(categoriesOf(r)));
    expect(zone.length).toBeGreaterThan(100);
    expect(zone.every((r) => categoriesOf(r).volatility.score === 35 && Math.abs(leanOf(categoriesOf(r))) < 25 / 3)).toBe(true);
    expect(all.length - zone.length).toBeGreaterThan(2000);
  });

  it("at each volatility the score never falls as the lean rises", () => {
    for (const vol of [35, 50, 80]) {
      const points = reads()
        .filter((r) => categoriesOf(r).volatility.score === vol)
        .map((r) => ({ lean: leanOf(categoriesOf(r)), score: r.overallScore ?? NaN }))
        .sort((a, b) => a.lean - b.lean);
      const falls = points.slice(1).filter((p, i) => p.score < points[i].score).map((p) => `volatility ${vol}: lean ${p.lean.toFixed(3)} → ${p.score}`);
      expect(falls).toEqual([]);
    }
  });
});

describe("real candles, no fixed inputs (seeded random walks)", () => {
  function randomWalk(seed: number, bars: number): Candle[] {
    const rnd = mulberry32(seed);
    const split = 30 + Math.floor(rnd() * 40); // a change of volatility part-way, so bands compress and expand
    const sigma = [0.2 + rnd() * 1.5, 0.2 + rnd() * 1.5];
    const drift = (rnd() - 0.5) * 0.3;
    let price = 100 + rnd() * 50;
    return Array.from({ length: bars }, (_, i) => {
      const s = sigma[i < split ? 0 : 1];
      const open = price;
      const close = open + drift + (rnd() * 2 - 1) * s;
      price = close;
      return {
        date: new Date(T0 + i * 300_000).toISOString(),
        open,
        high: Math.max(open, close) + rnd() * s,
        low: Math.min(open, close) - rnd() * s,
        close,
        volume: Math.round(500 + rnd() * 1500),
      };
    });
  }

  it("inside the zone exactly 50 / WAIT, outside it the score the formula gave before, never past 50 against the lean", () => {
    const problems: string[] = [];
    let zone = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const candles = randomWalk(seed, 90);
      for (const n of [45, 60, 75, 90]) {
        const r = analyzeTimeframe({ tf: "15", label: "15m", candles: candles.slice(0, n) });
        if (crossesNeutral(categoriesOf(r))) zone++;
        problems.push(...problemsWith(r, `seed ${seed}, ${n} bars`));
      }
    }
    expect(problems).toEqual([]);
    expect(zone).toBeGreaterThan(0);
  });
});
