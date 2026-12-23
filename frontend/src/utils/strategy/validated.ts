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
  /** The years it was chosen on. */
  inSample: Evidence;
  /** Years used only to check the choice (the quant re-audit's 2021-22). */
  validation?: Evidence;
  /** Years never used to choose -- the confidence shown is this. */
  outOfSample: Evidence;
  /** Labels for those periods, as shown on the page. */
  isLabel?: string;
  oosLabel?: string;
  /** Only these sides passed (CALL and PUT are approved separately). Absent = both. */
  sides?: ("CE" | "PE")[];
  /** Weak spots, said plainly wherever the strategy is shown. */
  note?: string;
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

export const AUDITED_ON = "2026-12-23";

export const VALIDATED: ValidatedConfig[] = [
  // Quant re-audit (scripts/audit/quant.ts, run 51203776036, 23 Dec 2026): 8 strategies x 6 timeframes x
  // CALL/PUT x 2 variants per market, setting chosen on 2017-20, checked on 2021-22, judged on 2023-26,
  // plus walk-forward, regimes, five execution-stress tests, a bootstrap bound and a random-timing test.
  // ONE of 192 Crude cells passed; none of 192 Natural Gas cells. The earlier live setting (stop 2 ATR,
  // 3R, both sides) failed it: CALL lost money in 2017-20, PUT failed 2021-22 and the confidence test.
  {
    sym: "CRUDEOIL",
    id: "ema_momentum",
    tf: 240,
    stopAtr: 1,
    targetR: 1.5,
    sides: ["CE"],
    isLabel: "2017–2020",
    oosLabel: "2023–2026",
    inSample: { calls: 85, winPct: 46, pf: 1.09, avgRs: 70, netRs: 5940, maxDD: 13246 },
    validation: { calls: 48, winPct: 50, pf: 1.47, avgRs: 590, netRs: 28301, maxDD: 12239 },
    outOfSample: { calls: 53, winPct: 51, pf: 1.91, avgRs: 1275, netRs: 67572, maxDD: 17712 },
    exitNote: "Tested exits: stop 1 ATR (4-hour ATR) on the futures, stop to cost at 1R, target 1.5R, otherwise closed 15 min before the MCX bell.",
    note: "Weak spots: thin edge — 2017–2020 made only ₹70 a call; most later profit came in 2022 and 2026 (2023 lost); the bootstrap lower bound is just above zero. PUT calls did not pass. Paper calls until it proves itself live.",
  },
];
