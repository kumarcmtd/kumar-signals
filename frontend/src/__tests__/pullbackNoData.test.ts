// The shared Pullback read (main-tab strip, AI Pullback, AI News) with NO candle data on any timeframe: the engine
// still returns a state, a 50/50 split and a confidence, but they are formula defaults -- the UI must say DATA
// UNAVAILABLE instead of showing them. With data, the cards are unchanged. Made-up prices -- never results.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { evaluatePullbackReversal } from "../utils/pullbackReversalEngine";
import { LevelsPanel, NO_LEVELS, PullbackStatusCard, StateBanner, pullbackHasData } from "../components/PullbackKit";
import type { Candle } from "../types";

const NOW = Date.UTC(2026, 11, 22, 8, 30);
// React separates adjacent text parts with <!-- --> markers: drop those first, then tags.
const text = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el).replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

function bars(n: number, stepMs: number): Candle[] {
  let p = 6000;
  return Array.from({ length: n }, (_, i) => {
    const o = p;
    p += (i % 10 < 6 ? 8 : -6) + Math.sin(i) * 2;
    return { date: new Date(NOW - (n - i) * stepMs).toISOString(), open: o, high: Math.max(o, p) + 3, low: Math.min(o, p) - 3, close: p, volume: 1000 };
  });
}

describe("pullback read without any candle data", () => {
  const empty = evaluatePullbackReversal({ commodity: "CRUDEOIL", timeframes: {}, now: NOW });
  test("the engine's defaults are what the old card showed (the defect being fixed)", () => {
    expect(empty.pullbackProbability).toBe(50);
    expect(empty.reversalProbability).toBe(50);
    expect(empty.confidence).toBeGreaterThan(0);
    expect(pullbackHasData(empty)).toBe(false);
  });
  test("strip card, banner and levels say DATA UNAVAILABLE and show no state, confidence or probability", () => {
    const card = text(createElement(PullbackStatusCard, { result: empty }));
    expect(card).toMatch(/Pullback read unavailable — DATA UNAVAILABLE/);
    expect(card).not.toMatch(/model confidence|UNCERTAIN|Wait for confirmation|%/);
    const banner = text(createElement(StateBanner, { result: empty }));
    expect(banner).toMatch(/Pullback read unavailable — DATA UNAVAILABLE/);
    expect(banner).not.toMatch(/Model confidence|Pullback case|Reversal case|%/);
    const levels = text(createElement(LevelsPanel, { result: empty }));
    expect(levels).toContain(NO_LEVELS);
    expect(levels).not.toMatch(/genuinely split/);
  });
});

describe("pullback read with data is unchanged", () => {
  const full = evaluatePullbackReversal({ commodity: "CRUDEOIL", timeframes: { "60": bars(80, 3_600_000), "15": bars(80, 900_000) }, now: NOW });
  test("one timeframe with enough candles is a real read: the state, confidence and probabilities are shown as before", () => {
    expect(pullbackHasData(full)).toBe(true);
    const card = text(createElement(PullbackStatusCard, { result: full }));
    expect(card).toContain(`${full.stateDetail} · ${full.confidence}% model confidence`);
    expect(card).toContain(full.stateLabel);
    expect(card).not.toMatch(/DATA UNAVAILABLE/);
    const banner = text(createElement(StateBanner, { result: full }));
    expect(banner).toContain(`${full.pullbackProbability}%`);
    expect(banner).toContain(`${full.reversalProbability}%`);
    const levels = text(createElement(LevelsPanel, { result: full }));
    expect(levels).toContain("What would prove this wrong");
    expect(levels).not.toContain(NO_LEVELS);
  });
});
