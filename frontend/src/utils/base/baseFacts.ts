// Historical evidence for the base engine, copied by hand from the GitHub audit run (scripts/audit/baseAudit.ts).
// Per configuration (detector | market | timeframe) on untouched years. NOT VALIDATED until it has passed every
// predeclared test; a hit rate is shown beside the chance rate it must beat, never alone.

import type { ScoreModel } from "./features";

export interface BaseCell {
  /** Readings on untouched years, the share that went the right way first (%), and chance for the same market. */
  n: number;
  hit: number | null;
  chance: number | null;
  /** Average favourable and adverse move after detection (ATRs, 24 candles). */
  mfe: number | null;
  mae: number | null;
}

export const BASE_AUDIT: {
  run: number | null;
  commit: string | null;
  date: string | null;
  verdict: "NOT YET AUDITED" | "NOT VALIDATED" | "PASSED — observation only";
  headline: string;
  /** The fitted score per market, and whether it separated readings on untouched years. */
  model: Partial<Record<"CRUDEOIL" | "NATURALGAS", ScoreModel>>;
  scoreOk: boolean;
  scoreNote: string;
  cells: Record<string, BaseCell>;
} = {
  run: 51489345317,
  commit: "bc922ff",
  date: "2026-12-24",
  verdict: "NOT VALIDATED",
  headline: "10-year audit, judged on untouched 2023–26: caught before half the move — Crude 74.4% vs random 76.4%, right way 38.8% vs chance 38.9%; NG 74.3% vs random 74.6%, right way 38.7% vs chance 39%. Not better than random timing — NOT VALIDATED as a trading signal. Observation only: it shows structure; it does not predict and makes no CALL or PUT signal.",
  model: {},
  scoreOk: false,
  scoreNote: "No score is shown — it did not separate better from worse readings on untouched years (Crude: 2023–26: AUC 0.501 (needs ≥ 0.55), top third 38.3% vs bottom 38.6% (needs +5 points), top-third 95% low 37.3% vs chance 38.9% · NG: 2023–26: AUC 0.515 (needs ≥ 0.55), top third 40.1% vs bottom 37.7% (needs +5 points), top-third 95% low 39.1% vs chance 39.1%).",
  cells: {
    "breakdownRecovery|CRUDEOIL|10": {"n": 1910, "hit": 38.9, "chance": 39.6, "mfe": 2.04, "mae": 2.15},
    "breakdownRecovery|CRUDEOIL|15": {"n": 1228, "hit": 39.1, "chance": 39.6, "mfe": 2.05, "mae": 2.13},
    "breakdownRecovery|CRUDEOIL|240": {"n": 78, "hit": 33.3, "chance": 39.6, "mfe": 1.94, "mae": 1.86},
    "breakdownRecovery|CRUDEOIL|30": {"n": 627, "hit": 42.4, "chance": 39.6, "mfe": 2.07, "mae": 2.13},
    "breakdownRecovery|CRUDEOIL|5": {"n": 4272, "hit": 38.9, "chance": 39.6, "mfe": 2.08, "mae": 2.13},
    "breakdownRecovery|CRUDEOIL|60": {"n": 302, "hit": 43, "chance": 39.6, "mfe": 2.01, "mae": 1.86},
    "breakdownRecovery|NATURALGAS|10": {"n": 1952, "hit": 37.6, "chance": 40.2, "mfe": 2.29, "mae": 2.13},
    "breakdownRecovery|NATURALGAS|15": {"n": 1203, "hit": 37, "chance": 40.2, "mfe": 2.22, "mae": 2.07},
    "breakdownRecovery|NATURALGAS|240": {"n": 65, "hit": 46.2, "chance": 40.2, "mfe": 2.46, "mae": 1.8},
    "breakdownRecovery|NATURALGAS|30": {"n": 585, "hit": 37.8, "chance": 40.2, "mfe": 2.34, "mae": 1.93},
    "breakdownRecovery|NATURALGAS|5": {"n": 4196, "hit": 41.9, "chance": 40.2, "mfe": 2.4, "mae": 2.1},
    "breakdownRecovery|NATURALGAS|60": {"n": 283, "hit": 40.6, "chance": 40.2, "mfe": 2.18, "mae": 1.96},
    "earlyBreakdown|CRUDEOIL|10": {"n": 411, "hit": 38.7, "chance": 38.1, "mfe": 2.09, "mae": 1.96},
    "earlyBreakdown|CRUDEOIL|15": {"n": 225, "hit": 38.7, "chance": 38.1, "mfe": 2.54, "mae": 1.98},
    "earlyBreakdown|CRUDEOIL|240": {"n": 6, "hit": 50, "chance": 38.1, "mfe": 2.34, "mae": 1.05},
    "earlyBreakdown|CRUDEOIL|30": {"n": 159, "hit": 39, "chance": 38.1, "mfe": 2.02, "mae": 1.95},
    "earlyBreakdown|CRUDEOIL|5": {"n": 896, "hit": 37.9, "chance": 38.1, "mfe": 2.15, "mae": 1.96},
    "earlyBreakdown|CRUDEOIL|60": {"n": 64, "hit": 31.3, "chance": 38.1, "mfe": 1.62, "mae": 2.22},
    "earlyBreakdown|NATURALGAS|10": {"n": 441, "hit": 40.1, "chance": 37.7, "mfe": 2.03, "mae": 2.27},
    "earlyBreakdown|NATURALGAS|15": {"n": 296, "hit": 40.2, "chance": 37.7, "mfe": 2.14, "mae": 2.39},
    "earlyBreakdown|NATURALGAS|240": {"n": 19, "hit": 42.1, "chance": 37.7, "mfe": 1.6, "mae": 1.88},
    "earlyBreakdown|NATURALGAS|30": {"n": 175, "hit": 31.4, "chance": 37.7, "mfe": 2, "mae": 2.73},
    "earlyBreakdown|NATURALGAS|5": {"n": 909, "hit": 35.4, "chance": 37.7, "mfe": 1.92, "mae": 2.24},
    "earlyBreakdown|NATURALGAS|60": {"n": 78, "hit": 23.1, "chance": 37.7, "mfe": 1.89, "mae": 2.51},
    "earlyRally|CRUDEOIL|10": {"n": 2463, "hit": 39.2, "chance": 39.6, "mfe": 2.04, "mae": 2.09},
    "earlyRally|CRUDEOIL|15": {"n": 1694, "hit": 39.4, "chance": 39.6, "mfe": 2.14, "mae": 2.13},
    "earlyRally|CRUDEOIL|240": {"n": 129, "hit": 34.9, "chance": 39.6, "mfe": 1.74, "mae": 2.25},
    "earlyRally|CRUDEOIL|30": {"n": 918, "hit": 39.8, "chance": 39.6, "mfe": 2.17, "mae": 2.12},
    "earlyRally|CRUDEOIL|5": {"n": 4725, "hit": 39.9, "chance": 39.6, "mfe": 1.99, "mae": 2.02},
    "earlyRally|CRUDEOIL|60": {"n": 443, "hit": 39.5, "chance": 39.6, "mfe": 1.93, "mae": 2.08},
    "earlyRally|NATURALGAS|10": {"n": 2072, "hit": 40.2, "chance": 40.2, "mfe": 2.3, "mae": 2.13},
    "earlyRally|NATURALGAS|15": {"n": 1473, "hit": 40.5, "chance": 40.2, "mfe": 2.38, "mae": 2.28},
    "earlyRally|NATURALGAS|240": {"n": 73, "hit": 37, "chance": 40.2, "mfe": 1.96, "mae": 2.31},
    "earlyRally|NATURALGAS|30": {"n": 784, "hit": 40.2, "chance": 40.2, "mfe": 2.5, "mae": 2.35},
    "earlyRally|NATURALGAS|5": {"n": 3883, "hit": 39.3, "chance": 40.2, "mfe": 2.23, "mae": 2.03},
    "earlyRally|NATURALGAS|60": {"n": 424, "hit": 40.8, "chance": 40.2, "mfe": 2.43, "mae": 2.28},
    "failedBreakout|CRUDEOIL|10": {"n": 1926, "hit": 36, "chance": 38.1, "mfe": 2.05, "mae": 2.08},
    "failedBreakout|CRUDEOIL|15": {"n": 1223, "hit": 37.7, "chance": 38.1, "mfe": 2.04, "mae": 2.02},
    "failedBreakout|CRUDEOIL|240": {"n": 76, "hit": 39.5, "chance": 38.1, "mfe": 2.06, "mae": 2.19},
    "failedBreakout|CRUDEOIL|30": {"n": 594, "hit": 37.9, "chance": 38.1, "mfe": 1.99, "mae": 2.07},
    "failedBreakout|CRUDEOIL|5": {"n": 4026, "hit": 36.8, "chance": 38.1, "mfe": 2.07, "mae": 2.05},
    "failedBreakout|CRUDEOIL|60": {"n": 280, "hit": 40, "chance": 38.1, "mfe": 2.17, "mae": 1.9},
    "failedBreakout|NATURALGAS|10": {"n": 1995, "hit": 40.1, "chance": 37.7, "mfe": 2.13, "mae": 2.26},
    "failedBreakout|NATURALGAS|15": {"n": 1269, "hit": 41.1, "chance": 37.7, "mfe": 2.12, "mae": 2.26},
    "failedBreakout|NATURALGAS|240": {"n": 71, "hit": 47.9, "chance": 37.7, "mfe": 1.94, "mae": 1.77},
    "failedBreakout|NATURALGAS|30": {"n": 595, "hit": 37, "chance": 37.7, "mfe": 1.92, "mae": 2.34},
    "failedBreakout|NATURALGAS|5": {"n": 4284, "hit": 38.2, "chance": 37.7, "mfe": 2.13, "mae": 2.35},
    "failedBreakout|NATURALGAS|60": {"n": 314, "hit": 38.5, "chance": 37.7, "mfe": 1.85, "mae": 2.22},
    "resistanceRejection|CRUDEOIL|10": {"n": 75, "hit": 33.3, "chance": 38.1, "mfe": 1.88, "mae": 2.16},
    "resistanceRejection|CRUDEOIL|15": {"n": 57, "hit": 28.1, "chance": 38.1, "mfe": 1.85, "mae": 2.35},
    "resistanceRejection|CRUDEOIL|240": {"n": 2, "hit": 50, "chance": 38.1, "mfe": 2.65, "mae": 1.04},
    "resistanceRejection|CRUDEOIL|30": {"n": 27, "hit": 44.4, "chance": 38.1, "mfe": 2.26, "mae": 2.16},
    "resistanceRejection|CRUDEOIL|5": {"n": 173, "hit": 45.7, "chance": 38.1, "mfe": 2.31, "mae": 1.66},
    "resistanceRejection|CRUDEOIL|60": {"n": 8, "hit": 50, "chance": 38.1, "mfe": 3.06, "mae": 1.95},
    "resistanceRejection|NATURALGAS|10": {"n": 90, "hit": 32.2, "chance": 37.7, "mfe": 1.86, "mae": 3.27},
    "resistanceRejection|NATURALGAS|15": {"n": 42, "hit": 28.6, "chance": 37.7, "mfe": 1.82, "mae": 2.83},
    "resistanceRejection|NATURALGAS|240": {"n": 1, "hit": 0, "chance": 37.7, "mfe": 1.77, "mae": 1.42},
    "resistanceRejection|NATURALGAS|30": {"n": 32, "hit": 28.1, "chance": 37.7, "mfe": 2.03, "mae": 2.79},
    "resistanceRejection|NATURALGAS|5": {"n": 155, "hit": 33.5, "chance": 37.7, "mfe": 1.89, "mae": 2.38},
    "resistanceRejection|NATURALGAS|60": {"n": 9, "hit": 22.2, "chance": 37.7, "mfe": 1.54, "mae": 3.2},
    "supportBase|CRUDEOIL|10": {"n": 72, "hit": 34.7, "chance": 39.6, "mfe": 1.85, "mae": 2.64},
    "supportBase|CRUDEOIL|15": {"n": 40, "hit": 52.5, "chance": 39.6, "mfe": 2.26, "mae": 1.96},
    "supportBase|CRUDEOIL|240": {"n": 7, "hit": 14.3, "chance": 39.6, "mfe": 2.2, "mae": 1.85},
    "supportBase|CRUDEOIL|30": {"n": 29, "hit": 20.7, "chance": 39.6, "mfe": 1.9, "mae": 2.16},
    "supportBase|CRUDEOIL|5": {"n": 197, "hit": 37.1, "chance": 39.6, "mfe": 1.86, "mae": 2.31},
    "supportBase|CRUDEOIL|60": {"n": 17, "hit": 29.4, "chance": 39.6, "mfe": 1.84, "mae": 3.06},
    "supportBase|NATURALGAS|10": {"n": 84, "hit": 39.3, "chance": 40.2, "mfe": 2.16, "mae": 1.97},
    "supportBase|NATURALGAS|15": {"n": 59, "hit": 30.5, "chance": 40.2, "mfe": 2.05, "mae": 2.35},
    "supportBase|NATURALGAS|30": {"n": 34, "hit": 29.4, "chance": 40.2, "mfe": 2.04, "mae": 2.64},
    "supportBase|NATURALGAS|5": {"n": 183, "hit": 34.4, "chance": 40.2, "mfe": 2.34, "mae": 2.27},
    "supportBase|NATURALGAS|60": {"n": 6, "hit": 66.7, "chance": 40.2, "mfe": 1.59, "mae": 1.7},
  },
};

export const baseCell = (key: string): BaseCell | null => BASE_AUDIT.cells[key] ?? null;
