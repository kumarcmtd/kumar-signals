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
  /** Live-record bounds for liveMonitor (reality audit fix 3). Absent: the older profit-factor / drawdown rule. */
  monitor?: LiveBounds;
  /**
   * Withdrawn by a later audit: it makes no call (not even a paper one) and is never swapped for another
   * setting. Its tested record stays for the history; only a reviewed code change can bring it back.
   */
  withdrawn?: { on: string; reason: string };
}

/**
 * Bounds a live paper record is judged against, by closed-call count (linear in between): suspend when
 * the live net falls below `minNet` or the drawdown rises above `maxDD`. Calibrated by bootstrap of the
 * tested 2023-26 calls (scripts/audit/fixcheck.ts, section 3), copied here by hand.
 */
export interface LiveBounds {
  n: number[];
  minNet: number[];
  maxDD: number[];
  /** Chance a strategy exactly as good as its test is wrongly suspended within 200 calls (fresh bootstrap paths). */
  falseAlarm: number;
  /** Chance a no-edge strategy (same spread of results, mean zero) is suspended by 50 and by 100 calls. */
  catchNoEdge50: number;
  catchNoEdge100: number;
  source: string;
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
    note: "Paper forward test, not a real-money signal. Weak spots: thin edge — 2017–2020 made only ₹70 a call; most profit came in 2022 and 2026 and the best 10 of 186 calls made more than all of it; random-timing p = 0.008 is not significant once the 192 versions tried are counted; 2023–2026 had been seen in earlier audits; with MCX's exact expiry dates 2023–2026 falls to profit factor 1.45 (₹38,630). PUT calls did not pass.",
    // Reality audit fix 3 (scripts/audit/fixcheck.ts section 3, run 51222261303, 23 Dec 2026): 20,000 bootstrap
    // paths of the 53 tested 2023-26 CALLs, judged on fresh paths. Old rule, for comparison: 13% wrongly
    // suspended at call 20 and 53% within 100 calls.
    monitor: {
      n: [20, 30, 40, 50, 60, 70, 80, 90, 100, 110, 120, 130, 140, 150, 160, 170, 180, 190, 200],
      minNet: [-37600, -40600, -40000, -39500, -36800, -35300, -31100, -28000, -21200, -16000, -10400, -3800, 600, 3900, 11100, 18800, 24000, 30100, 38100],
      maxDD: [44700, 51300, 56100, 60400, 65200, 68900, 70700, 73000, 74800, 76400, 77300, 78700, 79500, 80400, 80900, 82900, 84300, 84900, 85700],
      falseAlarm: 0.044,
      catchNoEdge50: 0.352,
      catchNoEdge100: 0.592,
      source: "Bootstrap of the 53 tested 2023–2026 CALLs (reality audit, 23 Dec 2026)",
    },
    // Second-level forensic audit (docs/forensic-audit.md; GitHub run 51232007859, 23 Dec 2026). On corrected
    // data -- MCX's real expiry dates and no 1 January USDINR jump -- the SAME gate approves none of the 192
    // Crude cells: this one fails "one year" (its 2023-26 profit is gone without 2026). Its edge is not
    // significant once the search is counted (max-t adjusted p 0.95) and choosing it year by year on past data
    // only did not make money. No look-ahead was found (1,436 of 1,436 decisions identical when truncated).
    withdrawn: {
      on: "2026-12-23",
      reason:
        "failed the independent forensic validation: with MCX's real expiry dates and without the backtest's yearly USDINR jump, the same gate approves no Crude strategy, and this one's edge is not significant once every version tried is counted",
    },
  },
];
