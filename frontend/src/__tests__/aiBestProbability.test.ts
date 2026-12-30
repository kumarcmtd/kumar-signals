import { describe, expect, test } from "vitest";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import { estimateTargetProbability } from "../utils/aiBest/probability";

function entry(label: string, won: boolean, status: TradeLogEntry["status"] = won ? "target3_hit" : "sl_hit"): TradeLogEntry {
  return {
    id: Math.random().toString(36),
    strike: 6000,
    optSide: label.startsWith("CE|") ? "CE" : "PE",
    entry: 100,
    targets: [120, 132, 145],
    stop: 88,
    targetsHit: [won, false, won],
    status,
    closed: true,
    openedAt: 1,
    closedAt: 2,
    meta: { label, reasons: [], confirmingTimeframes: [] },
  };
}

describe("AI-BEST empirical target probability", () => {
  test("withholds a percentage until the setup has enough real completed outcomes", () => {
    const result = estimateTargetProbability(
      Array.from({ length: 12 }, (_, i) => entry(`PE|rapidContinuation|1m|${i}`, i < 8)),
      "PE",
      "rapidContinuation",
    );
    expect(result.probabilityPct).toBeNull();
    expect(result.samples).toBe(12);
    expect(result.needed).toBe(18);
  });

  test("uses a setup-specific sample once 30 completed outcomes exist", () => {
    const rows = Array.from({ length: 40 }, (_, i) => entry(`PE|rapidContinuation|1m|${i}`, i < 28));
    rows.push(entry("PE|breakdown|3m|other", true));
    const result = estimateTargetProbability(rows, "PE", "rapidContinuation");
    expect(result.scope).toBe("setup");
    expect(result.samples).toBe(40);
    expect(result.wins).toBe(28);
    expect(result.probabilityPct).toBe(69);
    expect(result.lower95Pct).toBeLessThan(result.probabilityPct!);
    expect(result.upper95Pct).toBeGreaterThan(result.probabilityPct!);
  });

  test("falls back to same-side outcomes and excludes unknown/manual closes", () => {
    const rows = [
      ...Array.from({ length: 30 }, (_, i) => entry(`PE|anyOtherSetup|1m|${i}`, i < 15)),
      entry("PE|unknown|1m|x", true, "data_unknown"),
      entry("PE|manual|1m|y", true, "closed_manual"),
      ...Array.from({ length: 40 }, (_, i) => entry(`CE|rapidContinuation|1m|${i}`, i < 35)),
    ];
    const result = estimateTargetProbability(rows, "PE", "rapidContinuation");
    expect(result.scope).toBe("side");
    expect(result.samples).toBe(30);
    expect(result.wins).toBe(15);
    expect(result.probabilityPct).toBe(50);
  });
});
