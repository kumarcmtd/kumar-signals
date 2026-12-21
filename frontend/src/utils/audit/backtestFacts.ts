// What the strategy audit found on history (scripts/audit, the "Strategy
// audit" GitHub workflow). BACKTEST results with MODELLED option prices --
// kept apart from the live paper record and never mixed into it. Copied from
// the audit's own output; re-run the workflow to check them.

export interface BacktestRow {
  name: string;
  calls: number;
  /** Calls that made money after costs, %. */
  winPct: number | null;
  /** One lot per call, after spread and charges. */
  netRs: number;
  pf: number | null;
  avgRs: number | null;
  maxDD: number;
}

export type FactSym = "CRUDEOIL" | "NATURALGAS";

export const BACKTEST_FACTS: {
  auditedOn: string;
  period: string;
  markets: Record<FactSym, BacktestRow[]>;
  candidates: { configs: number; passedInSample: Record<FactSym, number>; qualified: Record<FactSym, number> };
} = {
  auditedOn: "2026-12-21",
  period: "Jan 2017 – Dec 2026",
  // "TF engine" = the score AI-Test V2, Ai-Today and AI-Shoot use (every non-WAIT reading = a call).
  markets: {
    CRUDEOIL: [
    { name: "TF engine 5m", calls: 15349, winPct: 30.1, netRs: -3654782, pf: 0.65, avgRs: -238, maxDD: 3661950 },
    { name: "TF engine 10m", calls: 10265, winPct: 31, netRs: -2237010, pf: 0.74, avgRs: -218, maxDD: 2245567 },
    { name: "TF engine 15m", calls: 8040, winPct: 31.8, netRs: -1804546, pf: 0.77, avgRs: -224, maxDD: 1821094 },
    { name: "TF engine 30m", calls: 5076, winPct: 31.7, netRs: -1592778, pf: 0.76, avgRs: -314, maxDD: 1639111 },
    { name: "TF engine 1h", calls: 3358, winPct: 36.4, netRs: -714208, pf: 0.86, avgRs: -213, maxDD: 781148 },
    { name: "TF engine 4h", calls: 1666, winPct: 41, netRs: -385933, pf: 0.88, avgRs: -232, maxDD: 616082 },
    { name: "Trade Card", calls: 746, winPct: 29, netRs: -262567, pf: 0.56, avgRs: -352, maxDD: 265443 },
    { name: "Ai Lite", calls: 6293, winPct: 32.4, netRs: -1535927, pf: 0.63, avgRs: -244, maxDD: 1556168 },
    { name: "Ai20-20 (approx.)", calls: 20126, winPct: 25.7, netRs: -5953613, pf: 0.69, avgRs: -296, maxDD: 5969544 },
    { name: "Proven setups (30m)", calls: 1606, winPct: 38.2, netRs: -571352, pf: 0.68, avgRs: -356, maxDD: 572397 },
    { name: "Coin flip (baseline)", calls: 7739, winPct: 29.5, netRs: -1735618, pf: 0.75, avgRs: -224, maxDD: 1748827 },
    ],
    NATURALGAS: [
    { name: "TF engine 5m", calls: 18949, winPct: 28.8, netRs: -7034842, pf: 0.48, avgRs: -371, maxDD: 7044507 },
    { name: "TF engine 10m", calls: 12821, winPct: 29.8, netRs: -4945907, pf: 0.56, avgRs: -386, maxDD: 4954463 },
    { name: "TF engine 15m", calls: 9487, winPct: 30.8, netRs: -3777675, pf: 0.6, avgRs: -398, maxDD: 3779736 },
    { name: "TF engine 30m", calls: 5330, winPct: 32.1, netRs: -1907881, pf: 0.7, avgRs: -358, maxDD: 1923710 },
    { name: "TF engine 1h", calls: 3532, winPct: 33.7, netRs: -1458310, pf: 0.73, avgRs: -413, maxDD: 1473265 },
    { name: "TF engine 4h", calls: 1719, winPct: 39.1, netRs: -988038, pf: 0.7, avgRs: -575, maxDD: 992719 },
    { name: "Trade Card", calls: 736, winPct: 30.2, netRs: -277063, pf: 0.52, avgRs: -376, maxDD: 279762 },
    { name: "Ai Lite", calls: 5680, winPct: 31.7, netRs: -2369637, pf: 0.45, avgRs: -417, maxDD: 2371505 },
    { name: "Ai20-20 (approx.)", calls: 17901, winPct: 25.8, netRs: -9861959, pf: 0.52, avgRs: -551, maxDD: 9864571 },
    { name: "Proven setups (30m)", calls: 1754, winPct: 38.1, netRs: -698859, pf: 0.57, avgRs: -398, maxDD: 710701 },
    { name: "Coin flip (baseline)", calls: 7552, winPct: 27.3, netRs: -3194110, pf: 0.53, avgRs: -423, maxDD: 3194265 },
    ],
  },
  candidates: { configs: 432, passedInSample: { CRUDEOIL: 21, NATURALGAS: 0 }, qualified: { CRUDEOIL: 3, NATURALGAS: 0 } },
};
