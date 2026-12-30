import type { TradeLogEntry } from "../tradeLogCore";

export const MIN_CALIBRATION_SAMPLES = 30;

export interface TargetProbability {
  /** Empirical estimate of T1 being touched before the initial stop. Null until there are enough results. */
  probabilityPct: number | null;
  lower95Pct: number | null;
  upper95Pct: number | null;
  wins: number;
  samples: number;
  needed: number;
  scope: "setup" | "side";
  label: string;
}

function completed(entries: TradeLogEntry[]): TradeLogEntry[] {
  return entries.filter((e) =>
    e.closed &&
    e.status !== "data_unknown" &&
    e.status !== "closed_manual" &&
    e.status !== "running"
  );
}

function wilson95(wins: number, n: number): [number, number] {
  if (n <= 0) return [0, 100];
  const z = 1.959963984540054;
  const p = wins / n;
  const z2 = z * z;
  const den = 1 + z2 / n;
  const center = (p + z2 / (2 * n)) / den;
  const half = (z * Math.sqrt((p * (1 - p) / n) + z2 / (4 * n * n))) / den;
  return [Math.max(0, (center - half) * 100), Math.min(100, (center + half) * 100)];
}

/**
 * Probability for the AI-BEST option's main T1 (the configured per-lot rupee
 * objective) to be touched before its initial stop. Outcomes are captured from
 * the selected contract's live BID, not modelled underlying candles or a score.
 *
 * Prefer the same side + setup family when there are at least 30 completed
 * outcomes; otherwise pool the same market + side. The estimate is deliberately
 * withheld below 30 samples. It is a forward-observed rate, not a guarantee.
 */
export function estimateTargetProbability(
  entries: TradeLogEntry[],
  side: "CE" | "PE",
  setupId: string,
  minSamples = MIN_CALIBRATION_SAMPLES,
): TargetProbability {
  const done = completed(entries);
  const exact = done.filter((e) => e.meta?.label?.startsWith(`${side}|${setupId}|`));
  const sided = done.filter((e) => e.meta?.label?.startsWith(`${side}|`));
  const useExact = exact.length >= minSamples;
  const picked = useExact ? exact : sided;
  const wins = picked.filter((e) => !!e.targetsHit?.[0] || (e.targetTouches?.[0] ?? 0) > 0).length;
  const n = picked.length;
  if (n < minSamples) {
    return {
      probabilityPct: null,
      lower95Pct: null,
      upper95Pct: null,
      wins,
      samples: n,
      needed: minSamples - n,
      scope: useExact ? "setup" : "side",
      label: useExact ? `${side} ${setupId}` : `${side} calls`,
    };
  }
  // Uniform Beta(1,1) smoothing avoids 0% / 100% from finite samples.
  const probabilityPct = Math.round(((wins + 1) / (n + 2)) * 100);
  const [lower95Pct, upper95Pct] = wilson95(wins, n);
  return {
    probabilityPct,
    lower95Pct: Math.round(lower95Pct),
    upper95Pct: Math.round(upper95Pct),
    wins,
    samples: n,
    needed: 0,
    scope: useExact ? "setup" : "side",
    label: useExact ? `${side} ${setupId}` : `${side} calls pooled`,
  };
}
