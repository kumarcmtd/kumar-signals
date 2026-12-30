export type OptionPaperStatus = "running" | "target" | "stop" | "time" | "unknown";

export interface OptionPaperRecord {
  id: string;
  side: "CE" | "PE";
  setupId: string;
  tf: number;
  triggerAt: number;
  strike: number;
  optionLabel: string;
  expiry: string;
  /** Option ask plus configured entry slippage. */
  entry: number;
  /** Executable bid level where the structural stop is expected to exit. */
  stop: number;
  /** Executable bid level required to reach the configured per-lot rupee objective. */
  target: number;
  /** Optional extension milestones, in the same premium-distance ratios as AI20-20. */
  t2: number;
  t3: number;
  qty: number;
  lots: number;
  costKey: string;
  targetRs: number;
  targetMode: "net" | "gross";
  /** Whether the signal cleared AI-BEST's strict execution checks at detection time. */
  passedChecks: boolean;
  openedAt: number;
  lastBid: number | null;
  lastBidAt: number | null;
  highBid: number;
  status: OptionPaperStatus;
  exitBid: number | null;
  closedAt: number | null;
}

export const MIN_CALIBRATION_SAMPLES = 30;

export interface TargetProbability {
  /** Empirical estimate of T1 being touched before the initial stop. Null until enough outcomes exist. */
  probabilityPct: number | null;
  lower95Pct: number | null;
  upper95Pct: number | null;
  wins: number;
  samples: number;
  unknownSamples: number;
  needed: number;
  scope: "setup" | "side";
  label: string;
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
 * Observed share of AI-BEST option candidates where the main premium T1 was
 * reached before the initial premium stop. Entries and exits use ask/bid quotes.
 * Unknown outcomes are excluded; end-of-session exits without T1 count as misses.
 * This is a forward-observed rate, not a technical score or a forecast.
 */
export function estimateTargetProbability(
  entries: OptionPaperRecord[],
  side: "CE" | "PE",
  setupId: string,
  tf: number,
  target: { targetRs: number; mode: "net" | "gross"; lots: number; costKey: string; passedChecks: boolean },
  minSamples = MIN_CALIBRATION_SAMPLES,
): TargetProbability {
  const sameTarget = entries.filter((e) =>
    e.targetRs === target.targetRs && e.targetMode === target.mode && e.lots === target.lots && e.costKey === target.costKey && e.passedChecks === target.passedChecks
  );
  const done = sameTarget.filter((e) => e.status === "target" || e.status === "stop" || e.status === "time");
  const exact = done.filter((e) => e.side === side && e.setupId === setupId && e.tf === tf);
  const sided = done.filter((e) => e.side === side);
  const exactUnknown = sameTarget.filter((e) => e.side === side && e.setupId === setupId && e.tf === tf && e.status === "unknown").length;
  const sideUnknown = sameTarget.filter((e) => e.side === side && e.status === "unknown").length;
  const useExact = exact.length >= minSamples;
  const picked = useExact ? exact : sided;
  const unknownSamples = useExact ? exactUnknown : sideUnknown;
  const wins = picked.filter((e) => e.status === "target").length;
  const n = picked.length;
  if (n < minSamples) {
    return {
      probabilityPct: null,
      lower95Pct: null,
      upper95Pct: null,
      wins,
      samples: n,
      unknownSamples,
      needed: minSamples - n,
      scope: useExact ? "setup" : "side",
      label: useExact ? `${side} ${setupId} ${tf}m · ${target.passedChecks ? "passed" : "blocked"} checks` : `${side} calls pooled · ${target.passedChecks ? "passed" : "blocked"} checks`,
    };
  }
  // Raw observed hit rate. The Wilson interval communicates how uncertain a small sample remains.
  const probabilityPct = Math.round((wins / n) * 100);
  const [lower95Pct, upper95Pct] = wilson95(wins, n);
  return {
    probabilityPct,
    lower95Pct: Math.round(lower95Pct),
    upper95Pct: Math.round(upper95Pct),
    wins,
    samples: n,
    unknownSamples,
    needed: 0,
    scope: useExact ? "setup" : "side",
    label: useExact ? `${side} ${setupId}` : `${side} calls pooled`,
  };
}
