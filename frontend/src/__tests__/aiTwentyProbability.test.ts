import { describe, expect, it } from "vitest";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import { calculateAiTwentyTargetProbabilities } from "../utils/aiTwentyProbability";

function call(overrides: Partial<TradeLogEntry> = {}): TradeLogEntry {
  return {
    id: "call-1",
    strike: 260,
    optSide: "CE",
    entry: 100,
    targets: [120, 132, 145],
    stop: 88,
    targetsHit: [true, false, false],
    status: "stopped_breakeven",
    closed: true,
    openedAt: 1_000,
    closedAt: 2_000,
    ...overrides,
  };
}

describe("AI20-20 ₹2,000 target probabilities", () => {
  it("counts verified resolved CE calls at the ₹2,000 Crude T1 geometry", () => {
    const entries = [
      call({ id: "one", targetsHit: [true, true, false], status: "stopped_after_t1" }),
      call({ id: "two", targetsHit: [true, false, false], status: "stopped_breakeven" }),
      call({ id: "three", targetsHit: [false, false, false], status: "sl_hit" }),
    ];
    const result = calculateAiTwentyTargetProbabilities(entries, "CRUDEOIL", "CE");
    expect(result.resolvedSignals).toBe(3);
    expect(result.rates.map((rate) => rate.percentage)).toEqual([66.7, 33.3, 0]);
    expect(result.rates.map((rate) => rate.hits)).toEqual([2, 1, 0]);
    expect(result.rates[0].grossRsPerLot).toBe(2_000);
    expect(result.rates[1].grossRsPerLot).toBe(3_200);
    expect(result.rates[2].grossRsPerLot).toBe(4_500);
    expect(result.earlySample).toBe(true);
  });

  it("recognises the Natural Gas 1.60-point T1 move as ₹2,000 per lot", () => {
    const ng = call({
      optSide: "PE",
      entry: 18.55,
      targets: [20.15, 21.11, 22.15],
      stop: 17.59,
      targetsHit: [true, false, false],
    });
    const result = calculateAiTwentyTargetProbabilities([ng], "NATURALGAS", "PE");
    expect(result.resolvedSignals).toBe(1);
    expect(result.rates[0].percentage).toBe(100);
    expect(result.rates[0].grossRsPerLot).toBe(2_000);
  });

  it("excludes open, unknown, wrong-side, practice, hold and non-₹2,000 plans", () => {
    const entries = [
      call({ id: "open", closed: false, closedAt: null, status: "running" }),
      call({ id: "unknown", status: "data_unknown" }),
      call({ id: "wrong-side", optSide: "PE" }),
      call({ id: "practice", practice: true }),
      call({ id: "hold", manage: "hold" }),
      call({ id: "manual", status: "closed_manual", targetsHit: [false, false, false] }),
    ];
    const result = calculateAiTwentyTargetProbabilities(entries, "CRUDEOIL", "CE");
    expect(result.resolvedSignals).toBe(0);
    expect(result.rates.every((rate) => rate.percentage === null)).toBe(true);
    const legacyNg = call({
      id: "legacy-ng-flat-20",
      optSide: "PE",
      entry: 18.55,
      targets: [38.55, 50.55, 63.55],
      stop: 17.59,
    });
    const ngResult = calculateAiTwentyTargetProbabilities([legacyNg], "NATURALGAS", "PE");
    expect(ngResult.resolvedSignals).toBe(0);
  });

  it("returns a 95% Wilson interval containing the observed rate", () => {
    const result = calculateAiTwentyTargetProbabilities([call()], "CRUDEOIL", "CE");
    const t1 = result.rates[0];
    expect(t1.confidenceLow).not.toBeNull();
    expect(t1.confidenceHigh).not.toBeNull();
    expect(t1.confidenceLow).toBeLessThanOrEqual(t1.percentage as number);
    expect(t1.confidenceHigh).toBeGreaterThanOrEqual(t1.percentage as number);
  });
});