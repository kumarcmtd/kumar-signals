// The strategies that PASSED the strategy audit (scripts/audit, run by the
// "Strategy audit" GitHub workflow on 2017-2026 Crude / NG history with
// modelled option prices and every cost), with the evidence they passed on.
// ONLY these may make a live call. Copied from the audit's output by hand,
// never tuned on live results. An empty list means no strategy qualified:
// every market shows NO TRADE.

import type { StrategyId } from "./strategies";

export interface Evidence {
  calls: number;
  /** Calls that made money after costs, %. */
  winPct: number;
  pf: number;
  /** Net rupees per call, one lot, after costs. */
  avgRs: number;
  netRs: number;
  maxDD: number;
}

export interface ValidatedConfig {
  sym: "CRUDEOIL" | "NATURALGAS";
  id: StrategyId;
  tf: number;
  stopAtr: number;
  targetR: number;
  /** 2017-2021, the years it was chosen on. */
  inSample: Evidence;
  /** 2022-2026, never used to choose -- the confidence shown is this. */
  outOfSample: Evidence;
  /** How the tested trades actually ended, said plainly on the call. */
  exitNote: string;
  // Safety add-ons, each used ONLY after passing its own test on this strategy
  // (scripts/audit/pro.ts, section 3: no worse in 2017-21 AND 2022-26).
  /** No call while the 1-hour regime is sideways (ADX < 18). */
  skipSideways1h?: boolean;
  /** No call after a 5-minute candle wider than 4 ATR just before the signal. */
  skipShock?: boolean;
  /** At this many R in favour (T2) the stop moves up to +1R. Absent: T2 is a progress mark only. */
  lockR?: number;
}

export const AUDITED_ON = "2026-12-21";

export const VALIDATED: ValidatedConfig[] = [
  // Crude only. EMA20 over EMA50 with RSI crossing 55 (45 for PE) on a finished
  // 4-hour candle, the daily trend not against. Passed all six gates; 2 of 9
  // other exit settings also passed and all 9 made money out of sample.
  // Weak spots, stated: most of the profit came in 2020 and 2026 (the other
  // eight years were only slightly positive), the PE side was barely positive
  // after 2021, and 97% of trades simply ran to the day's close.
  {
    sym: "CRUDEOIL",
    id: "ema_momentum",
    tf: 240,
    stopAtr: 2,
    targetR: 3,
    inSample: { calls: 168, winPct: 47, pf: 1.35, avgRs: 321, netRs: 53884, maxDD: 25776 },
    outOfSample: { calls: 152, winPct: 45, pf: 1.38, avgRs: 637, netRs: 96777, maxDD: 59496 },
    exitNote: "Tested exit: close it 15 min before the MCX bell — 97% of these calls ended there. The stop and targets are wide safety levels.",
    // Pro audit add-ons (run 51117240595, 2026-12-22), each tested alone:
    //   T2 lock: 2017-21 and 2022-26 identical (2R is rarely reached before the close) -> adopted, so T2 means something;
    //   shock skip: removed 1 losing call in 2017-21 (net 53,884 -> 55,124), 2022-26 unchanged -> adopted;
    //   NOT adopted -- skip when the 1h regime is sideways: 2017-21 better (PF 1.35 -> 1.99) but 2022-26
    //   net halved (96,777 -> 45,429; those sideways calls made money then). Inconsistent = not used.
    lockR: 2,
    skipShock: true,
  },
];
