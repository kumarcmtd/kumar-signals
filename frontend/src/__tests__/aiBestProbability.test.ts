import { describe, expect, test } from "vitest";
import type { OptionPaperRecord } from "../utils/aiBest/probability";
import { estimateTargetProbability } from "../utils/aiBest/probability";

function entry(side: "CE" | "PE", setupId: string, i: number, status: OptionPaperRecord["status"]): OptionPaperRecord {
  return {
    id: `${side}|${setupId}|${i}`,
    side,
    setupId,
    tf: 1,
    triggerAt: i,
    strike: 6000,
    optionLabel: `6000 ${side}`,
    expiry: "2027-01-21",
    entry: 100,
    stop: 88,
    target: 120,
    t2: 132,
    t3: 145,
    qty: 100,
    lots: 1,
    targetRs: 2000,
    targetMode: "net",
    costKey: "default-costs",
    passedChecks: true,
    openedAt: 1,
    lastBid: status === "target" ? 120 : 90,
    lastBidAt: 2,
    highBid: status === "target" ? 120 : 110,
    status,
    exitBid: status === "running" ? null : status === "target" ? 120 : 88,
    closedAt: status === "running" ? null : 3,
  };
}

describe("AI-BEST empirical option target probability", () => {
  test("withholds a percentage until at least 30 completed outcomes exist", () => {
    const rows = Array.from({ length: 12 }, (_, i) => entry("PE", "rapidContinuation", i, i < 8 ? "target" : "stop"));
    const result = estimateTargetProbability(rows, "PE", "rapidContinuation", 1, { targetRs: 2000, mode: "net", lots: 1, costKey: "default-costs", passedChecks: true });
    expect(result.probabilityPct).toBeNull();
    expect(result.samples).toBe(12);
    expect(result.needed).toBe(18);
    expect(result.unknownSamples).toBe(0);
  });

  test("uses setup-specific outcomes and excludes still-running calls", () => {
    const rows = [
      ...Array.from({ length: 40 }, (_, i) => entry("PE", "rapidContinuation", i, i < 28 ? "target" : "stop")),
      entry("PE", "rapidContinuation", 99, "running"),
      entry("PE", "breakdown", 100, "target"),
    ];
    const result = estimateTargetProbability(rows, "PE", "rapidContinuation", 1, { targetRs: 2000, mode: "net", lots: 1, costKey: "default-costs", passedChecks: true });
    expect(result.scope).toBe("setup");
    expect(result.samples).toBe(40);
    expect(result.unknownSamples).toBe(0);
    expect(result.wins).toBe(28);
    expect(result.probabilityPct).toBe(70);
    expect(result.lower95Pct).toBeLessThan(result.probabilityPct!);
    expect(result.upper95Pct).toBeGreaterThan(result.probabilityPct!);
  });

  test("falls back to same-side outcomes and excludes unknown results", () => {
    const rows = [
      ...Array.from({ length: 30 }, (_, i) => entry("PE", "otherSetup", i, i < 15 ? "target" : "stop")),
      entry("PE", "unknown", 31, "unknown"),
      ...Array.from({ length: 40 }, (_, i) => entry("CE", "rapidContinuation", i, i < 35 ? "target" : "stop")),
    ];
    const result = estimateTargetProbability(rows, "PE", "rapidContinuation", 1, { targetRs: 2000, mode: "net", lots: 1, costKey: "default-costs", passedChecks: true });
    expect(result.scope).toBe("side");
    expect(result.samples).toBe(30);
    expect(result.unknownSamples).toBe(1);
    expect(result.wins).toBe(15);
    expect(result.probabilityPct).toBe(50);
  });

  test("does not mix gross, net or different target amounts in one probability sample", () => {
    const rows = [
      ...Array.from({ length: 30 }, (_, i) => entry("PE", "rapidContinuation", i, "target")),
      ...Array.from({ length: 30 }, (_, i) => ({ ...entry("PE", "other", i + 100, "stop"), targetMode: "gross" as const })),
    ];
    const result = estimateTargetProbability(rows, "PE", "rapidContinuation", 1, { targetRs: 2000, mode: "net", lots: 1, costKey: "default-costs", passedChecks: true });
    expect(result.samples).toBe(30);
    expect(result.wins).toBe(30);
    expect(result.probabilityPct).toBe(100);
  });
});
