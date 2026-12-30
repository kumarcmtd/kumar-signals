import type { TradeLogEntry } from "./tradeLogCore";
import { LOT_SIZE, PROFIT_PER_LOT } from "./aiTwentyTwentyEngine";

export type AiTwentySymbol = "CRUDEOIL" | "NATURALGAS";
export type AiTwentySide = "CE" | "PE";

export interface AiTwentyTargetRate {
  target: "T1" | "T2" | "T3";
  grossRsPerLot: number;
  hits: number;
  percentage: number | null;
  confidenceLow: number | null;
  confidenceHigh: number | null;
}

export interface AiTwentyTargetProbabilities {
  symbol: AiTwentySymbol;
  side: AiTwentySide;
  lotSize: number;
  objectiveRsPerLot: number;
  resolvedSignals: number;
  earlySample: boolean;
  rates: [AiTwentyTargetRate, AiTwentyTargetRate, AiTwentyTargetRate];
}

const TARGET_RATIOS = [1, 1.6, 2.25] as const;
const WILSON_Z = 1.96;

/**
 * A closed call is comparable only when it used the same ₹2,000 gross T1
 * objective and the same T2/T3 geometry as the current Ai20-20 engine.
 * This deliberately rejects old NG records that used a flat 20-point target,
 * as well as V3/hold, practice, futures-tracked and unresolved records.
 */
function isComparableResolvedCall(
  entry: TradeLogEntry,
  side: AiTwentySide,
  lotSize: number,
): boolean {
  if (!entry.closed || entry.closedAt === null || entry.status === "data_unknown" || entry.status === "closed_manual") return false;
  if (entry.status === "running" || entry.optSide !== side || entry.practice || entry.manage) return false;
  if (!Number.isFinite(entry.entry) || entry.entry <= 0 || !Number.isFinite(entry.stop) || entry.stop <= 0 || entry.stop >= entry.entry) return false;
  if (!Array.isArray(entry.targets) || entry.targets.length !== 3 || !Array.isArray(entry.targetsHit) || entry.targetsHit.length !== 3) return false;
  if (!entry.targets.every((value) => Number.isFinite(value) && value > entry.entry)) return false;

  const t1Move = entry.targets[0] - entry.entry;
  const grossAtT1 = t1Move * lotSize;
  const roundingToleranceRs = Math.max(2, lotSize * 0.01);
  if (Math.abs(grossAtT1 - PROFIT_PER_LOT) > roundingToleranceRs) return false;

  for (let index = 1; index < TARGET_RATIOS.length; index++) {
    const actualMove = entry.targets[index] - entry.entry;
    const expectedMove = t1Move * TARGET_RATIOS[index];
    if (Math.abs(actualMove - expectedMove) > 0.03) return false;
  }
  return true;
}

/** Approximate two-sided 95% Wilson score interval for a binomial hit rate. */
function wilsonInterval(hits: number, samples: number): [number, number] | null {
  if (samples <= 0) return null;
  const p = hits / samples;
  const z2 = WILSON_Z * WILSON_Z;
  const denominator = 1 + z2 / samples;
  const centre = (p + z2 / (2 * samples)) / denominator;
  const margin = (WILSON_Z * Math.sqrt((p * (1 - p) + z2 / (4 * samples)) / samples)) / denominator;
  return [Math.max(0, (centre - margin) * 100), Math.min(100, (centre + margin) * 100)];
}

/**
 * Measures the observed target-touch frequency from verified, resolved
 * Ai20-20 LIVE calls for one market and option side. Open calls are excluded.
 * Each target uses the same resolved-trigger denominator, so T2/T3 are
 * unconditional probabilities from the original trigger, not conditional
 * probabilities after an earlier target.
 */
export function calculateAiTwentyTargetProbabilities(
  entries: readonly TradeLogEntry[],
  symbol: AiTwentySymbol,
  side: AiTwentySide,
): AiTwentyTargetProbabilities {
  const lotSize = LOT_SIZE[symbol];
  const resolved = entries.filter((entry) => isComparableResolvedCall(entry, side, lotSize));
  const samples = resolved.length;
  const grossTargets = TARGET_RATIOS.map((ratio) => Math.round(PROFIT_PER_LOT * ratio));

  const rates = [0, 1, 2].map((index) => {
    const hits = resolved.filter((entry) => entry.targetsHit[index]).length;
    const interval = wilsonInterval(hits, samples);
    return {
      target: (["T1", "T2", "T3"] as const)[index],
      grossRsPerLot: grossTargets[index],
      hits,
      percentage: samples > 0 ? Math.round((hits / samples) * 1000) / 10 : null,
      confidenceLow: interval ? Math.round(interval[0] * 10) / 10 : null,
      confidenceHigh: interval ? Math.round(interval[1] * 10) / 10 : null,
    };
  }) as [AiTwentyTargetRate, AiTwentyTargetRate, AiTwentyTargetRate];

  return {
    symbol,
    side,
    lotSize,
    objectiveRsPerLot: PROFIT_PER_LOT,
    resolvedSignals: samples,
    earlySample: samples < 30,
    rates,
  };
}