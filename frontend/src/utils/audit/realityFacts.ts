// What the independent reality audit found (scripts/audit/reality.ts and fixcheck.ts, workflow "Ai Happy
// reality audit", runs 51216721192 and 51222261303, 23 Dec 2026). Aggregates only, copied by hand; the
// full report is docs/reality-audit.md.

export const REALITY = {
  date: "2026-12-23",
  /** An independent re-implementation matched the backtest trade for trade. */
  reproduced: { crudeCall: [186, 186], crudePut: [136, 136], versions: [192, 192] },
  /** Random-timing test of the 2023-26 CALLs: 79 of 10,000 random runs did as well. */
  randomTiming: { runs: 10_000, p: 0.008, bonferroni192: 0.00026 },
  /** The best 10 of 186 calls made 123% of the 10-year net; 2022 + 2026 made 85%. */
  best10Share: 1.23,
  bestTwoYearsShare: 0.85,
  /** 2023-26 again, with MCX's exact option expiry dates instead of the approximate ones (robustness only). */
  exactExpiry: { calls: 54, pf: 1.45, netRs: 38_630 },
  /** 2023-26 tracked the way live paper calls now are (futures exits, entry at the server's check). */
  liveTracked: { calls: 53, pf: 1.95, netRs: 70_836 },
} as const;
