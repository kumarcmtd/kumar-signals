// The second-level forensic audit's results (docs/forensic-audit.md), copied by hand from GitHub run
// 51232007859 (commit 2d76a3d, 23 Dec 2026): scripts/audit/forensic.ts and scripts/audit/quant.ts on corrected
// data. Shown by the quality report (components/happy/QualityReport.tsx). Backtest facts only: every option
// price in them is MODELLED (Black-76) -- no MCX option history exists. Never mixed with live paper results.

export const FORENSIC = {
  date: "2026-12-23",
  run: 51232007859,
  commit: "2d76a3d",
  /** The approved Crude CALL setting under independent checks. */
  passed: false,
  /** Truncation test: decisions recomputed from only the candles known at the time (Crude, Natural Gas). */
  lookAhead: { crude: [1436, 1436], gas: [1409, 1409] },
  /** Corrected data: MCX's expiry rule, no yearly USDINR jump, live timing (entry 5 min late, exits at the next candle's open). */
  corrected: {
    periods: [
      ["2017–20", 86, 1.17, 10439],
      ["2021–22", 46, 1.41, 21157],
      ["2023–26", 58, 1.39, 35682],
    ] as [string, number, number, number][],
    all: { calls: 190, pf: 1.33, pfLo: 0.86, pfHi: 2.03, avgRs: 354, avgLo: -177, avgHi: 940, pNoEdge: 0.1, net: 67278, maxDD: 22377 },
    oos: { pf: 1.39, pfLo: 0.59, pfHi: 2.98, pNoEdge: 0.22 },
    withoutBest5: -9465,
  },
  /** The unchanged gate on corrected data: settings approved of 192 per market. */
  gate: { crude: 0, gas: 0, cells: 192, liveSettingFailed: "one year" },
  /** Max-t (reality check) p for the best setting, 2021–26, as recorded / corrected. */
  searchAdjustedP: { recorded: 0.54, corrected: 0.95 },
  /** Choosing the setting each year on earlier years only, then trading it (CALL, 2023–26, corrected data). */
  selection: { calls: 42, net: -4926, pf: 0.88 },
  /** Exit premium priced 10% lower in IV (an IV fall during the trade): all-years profit factor. */
  ivFall10Pf: 0.41,
} as const;
