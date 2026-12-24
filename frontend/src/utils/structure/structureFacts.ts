// Historical evidence for the structure engine, copied by hand from the GitHub audit run
// (scripts/audit/structureAudit.ts). Per configuration (detector | market | timeframe): NOT VALIDATED until it
// has passed every predeclared test -- a structural score is never a win rate. Option results in the audit are
// Black-76 MODELLED premiums on global CFD candles (no MCX option history exists), labelled so wherever shown.

export interface CellFacts {
  /** Trades, win rate %, Wilson 95% interval, profit factor, average net Rs per trade, max drawdown Rs (all years, after costs). */
  n: number;
  wr: number | null;
  ci: [number, number] | null;
  pf: number | null;
  avgNet: number | null;
  mdd: number;
  verdict: "NOT VALIDATED" | "PASSED — awaiting approval";
  why: string;
}

/** One engine's detection record on the same history: major moves seen early / late / only watched / missed. */
export interface DetFacts {
  early: number;
  late: number;
  watch: number;
  missed: number;
  recall: number;
  earlyRate: number;
  /** Median share of the move still ahead at the confirmation. */
  left: number | null;
  perSession: number;
  /** Confirmed readings that went 1.5 ATR their way before 1 ATR against (%). */
  hit: number;
}

export interface MarketFacts {
  moves: number;
  newEngine: DetFacts;
  oldRadar: DetFacts;
  /** Move by move: early by both, only the new engine, only the old radar, neither; median minutes new minus old when both were early. */
  cross: { both: number; newOnly: number; oldOnly: number; neither: number; medianDeltaMin: number | null };
  /** A detector that knows nothing, with the new engine's number of readings. */
  random: { recall: number; early: number; hit: number };
  chance: number;
  watchHit: number;
  watchPerSession: number;
  why: [string, number][];
  calls: string;
  puts: string;
  cellsPassed: number;
  cells: number;
  bestAdjP: number | null;
}

// Run 51424489107 (commit f2929fb, 23 Dec 2026): rules frozen at 0d99684 after the sealed 2017-22 run 51422086469; the
// 2023-26 holdout was then opened once. 0 of 72 configurations passed: every cell is NOT VALIDATED.
export const STRUCTURE_AUDIT: { run: number | null; commit: string | null; date: string | null; data: string; headline: string; markets: Partial<Record<"CRUDEOIL" | "NATURALGAS", MarketFacts>>; cells: Record<string, CellFacts> } = {
  run: 51424489107,
  commit: "f2929fb",
  date: "2026-12-23",
  data: "Dukascopy NYMEX CFD 5-minute candles, 2017–2026, MCX hours, smooth USDINR — a study of the logic, not MCX fills",
  headline: "10-year audit (23 Dec 2026): confirmed structures came before half of a major move on 82.6% (Crude) / 82.8% (NG) of moves — a random detector with the same number of readings: 85.9% / 87.2%. They went the right way 38.7% / 38.1% of the time (chance 38.9% / 39.1%). Traded as options after every cost, 0 of 72 detector × timeframe versions passed. NOT VALIDATED — this panel shows market structure; it does not predict and makes no CALL or PUT signal.",
  markets: {
    CRUDEOIL: {"moves": 2834, "newEngine": {"early": 2340, "late": 345, "watch": 149, "missed": 0, "recall": 94.7, "earlyRate": 82.6, "left": 0.81, "perSession": 22.3, "hit": 38.7}, "oldRadar": {"early": 2746, "late": 75, "watch": 13, "missed": 0, "recall": 99.5, "earlyRate": 96.9, "left": 0.84, "perSession": 68.1, "hit": 39.1}, "cross": {"both": 2300, "newOnly": 40, "oldOnly": 446, "neither": 48, "medianDeltaMin": 15}, "random": {"recall": 95.7, "early": 85.9, "hit": 38.9}, "chance": 38.9, "watchHit": 39, "watchPerSession": 95.8, "why": [["Confirmation too late", 303], ["Reversal confirmation too strict", 82], ["Session restriction", 51], ["Entry price too extended", 49], ["Data unavailable", 9]], "calls": "20,044 trades · won 27% · PF 0.68 · −₹265/trade", "puts": "19,947 trades · won 25% · PF 0.69 · −₹236/trade", "cellsPassed": 0, "cells": 36, "bestAdjP": 1},
    NATURALGAS: {"moves": 2768, "newEngine": {"early": 2291, "late": 301, "watch": 176, "missed": 0, "recall": 93.6, "earlyRate": 82.8, "left": 0.82, "perSession": 23.1, "hit": 38.1}, "oldRadar": {"early": 2692, "late": 69, "watch": 7, "missed": 0, "recall": 99.7, "earlyRate": 97.3, "left": 0.84, "perSession": 69.1, "hit": 39.1}, "cross": {"both": 2259, "newOnly": 32, "oldOnly": 433, "neither": 44, "medianDeltaMin": 15}, "random": {"recall": 95.4, "early": 87.2, "hit": 39}, "chance": 39.1, "watchHit": 38.7, "watchPerSession": 98.2, "why": [["Confirmation too late", 269], ["Reversal confirmation too strict", 78], ["Entry price too extended", 63], ["Session restriction", 58], ["Data unavailable", 9]], "calls": "20,204 trades · won 22.7% · PF 0.48 · −₹478/trade", "puts": "20,391 trades · won 22.2% · PF 0.43 · −₹520/trade", "cellsPassed": 0, "cells": 36, "bestAdjP": 1},
  },
  cells: {
    "supportReversal|CRUDEOIL|5": {"n": 3065, "wr": 24.1, "ci": [22.7, 25.7], "pf": 0.63, "avgNet": -240, "mdd": 739208, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|CRUDEOIL|10": {"n": 1562, "wr": 27.3, "ci": [25.1, 29.5], "pf": 0.72, "avgNet": -227, "mdd": 357130, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|CRUDEOIL|15": {"n": 1001, "wr": 30.8, "ci": [28, 33.7], "pf": 0.79, "avgNet": -199, "mdd": 204148, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|CRUDEOIL|30": {"n": 462, "wr": 34.8, "ci": [30.6, 39.3], "pf": 0.82, "avgNet": -206, "mdd": 100459, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "supportReversal|CRUDEOIL|60": {"n": 236, "wr": 39, "ci": [33, 45.3], "pf": 0.87, "avgNet": -191, "mdd": 98200, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 7 more)"},
    "supportReversal|CRUDEOIL|240": {"n": 75, "wr": 38.7, "ci": [28.5, 50], "pf": 0.85, "avgNet": -269, "mdd": 34489, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "resistanceReversal|CRUDEOIL|5": {"n": 2905, "wr": 23.8, "ci": [22.3, 25.4], "pf": 0.65, "avgNet": -207, "mdd": 608813, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|CRUDEOIL|10": {"n": 1395, "wr": 25.7, "ci": [23.5, 28.1], "pf": 0.67, "avgNet": -260, "mdd": 380801, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|CRUDEOIL|15": {"n": 908, "wr": 26.5, "ci": [23.8, 29.5], "pf": 0.66, "avgNet": -309, "mdd": 288224, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|CRUDEOIL|30": {"n": 453, "wr": 26, "ci": [22.2, 30.3], "pf": 0.72, "avgNet": -313, "mdd": 149327, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "resistanceReversal|CRUDEOIL|60": {"n": 222, "wr": 23.9, "ci": [18.7, 29.9], "pf": 0.66, "avgNet": -471, "mdd": 107208, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|CRUDEOIL|240": {"n": 63, "wr": 31.7, "ci": [21.6, 44], "pf": 0.59, "avgNet": -594, "mdd": 44852, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|CRUDEOIL|5": {"n": 3973, "wr": 20.8, "ci": [19.5, 22.1], "pf": 0.59, "avgNet": -235, "mdd": 945815, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|CRUDEOIL|10": {"n": 2066, "wr": 22.9, "ci": [21.2, 24.8], "pf": 0.75, "avgNet": -176, "mdd": 400335, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|CRUDEOIL|15": {"n": 1390, "wr": 27.1, "ci": [24.9, 29.5], "pf": 0.86, "avgNet": -113, "mdd": 175686, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|CRUDEOIL|30": {"n": 707, "wr": 26.6, "ci": [23.5, 30], "pf": 0.82, "avgNet": -177, "mdd": 179537, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|CRUDEOIL|60": {"n": 369, "wr": 28.2, "ci": [23.8, 33], "pf": 0.82, "avgNet": -226, "mdd": 119313, "verdict": "NOT VALIDATED", "why": "fails: validation 2021–22: 15+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "supportBreakdown|CRUDEOIL|240": {"n": 90, "wr": 32.2, "ci": [23.5, 42.4], "pf": 0.44, "avgNet": -986, "mdd": 90139, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|CRUDEOIL|5": {"n": 3518, "wr": 21.6, "ci": [20.2, 23], "pf": 0.56, "avgNet": -271, "mdd": 959271, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|CRUDEOIL|10": {"n": 1880, "wr": 23.2, "ci": [21.3, 25.2], "pf": 0.59, "avgNet": -300, "mdd": 566862, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|CRUDEOIL|15": {"n": 1265, "wr": 24.5, "ci": [22.2, 27], "pf": 0.61, "avgNet": -349, "mdd": 450670, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|CRUDEOIL|30": {"n": 655, "wr": 28.1, "ci": [24.8, 31.7], "pf": 0.7, "avgNet": -329, "mdd": 224344, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|CRUDEOIL|60": {"n": 348, "wr": 33, "ci": [28.3, 38.1], "pf": 0.7, "avgNet": -410, "mdd": 160074, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "resistanceBreakout|CRUDEOIL|240": {"n": 123, "wr": 37.4, "ci": [29.4, 46.2], "pf": 0.77, "avgNet": -330, "mdd": 44780, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "failedBreakdown|CRUDEOIL|5": {"n": 2845, "wr": 28.3, "ci": [26.7, 30], "pf": 0.65, "avgNet": -244, "mdd": 713960, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakdown|CRUDEOIL|10": {"n": 1338, "wr": 31.1, "ci": [28.7, 33.6], "pf": 0.68, "avgNet": -294, "mdd": 416017, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakdown|CRUDEOIL|15": {"n": 878, "wr": 33.4, "ci": [30.3, 36.6], "pf": 0.73, "avgNet": -289, "mdd": 266588, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakdown|CRUDEOIL|30": {"n": 476, "wr": 35.7, "ci": [31.5, 40.1], "pf": 0.91, "avgNet": -125, "mdd": 152855, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "failedBreakdown|CRUDEOIL|60": {"n": 237, "wr": 41.4, "ci": [35.3, 47.7], "pf": 0.85, "avgNet": -236, "mdd": 74420, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakdown|CRUDEOIL|240": {"n": 80, "wr": 37.5, "ci": [27.7, 48.5], "pf": 0.66, "avgNet": -555, "mdd": 46740, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|CRUDEOIL|5": {"n": 2549, "wr": 25.3, "ci": [23.7, 27.1], "pf": 0.66, "avgNet": -224, "mdd": 572577, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|CRUDEOIL|10": {"n": 1282, "wr": 30.1, "ci": [27.7, 32.7], "pf": 0.71, "avgNet": -251, "mdd": 325229, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|CRUDEOIL|15": {"n": 864, "wr": 29.7, "ci": [26.8, 32.9], "pf": 0.73, "avgNet": -265, "mdd": 230034, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|CRUDEOIL|30": {"n": 439, "wr": 28, "ci": [24, 32.4], "pf": 0.52, "avgNet": -639, "mdd": 287975, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|CRUDEOIL|60": {"n": 224, "wr": 36.2, "ci": [30.2, 42.6], "pf": 0.95, "avgNet": -63, "mdd": 60968, "verdict": "NOT VALIDATED", "why": "fails: validation 2021–22: 15+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "failedBreakout|CRUDEOIL|240": {"n": 48, "wr": 41.7, "ci": [28.8, 55.7], "pf": 0.93, "avgNet": -85, "mdd": 26725, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|NATURALGAS|5": {"n": 3134, "wr": 20.5, "ci": [19.1, 21.9], "pf": 0.37, "avgNet": -482, "mdd": 1511339, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|NATURALGAS|10": {"n": 1593, "wr": 24.4, "ci": [22.3, 26.5], "pf": 0.54, "avgNet": -392, "mdd": 626594, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|NATURALGAS|15": {"n": 1071, "wr": 24.8, "ci": [22.3, 27.5], "pf": 0.59, "avgNet": -403, "mdd": 431967, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|NATURALGAS|30": {"n": 448, "wr": 29.9, "ci": [25.9, 34.3], "pf": 0.54, "avgNet": -554, "mdd": 249892, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|NATURALGAS|60": {"n": 252, "wr": 25.8, "ci": [20.8, 31.5], "pf": 0.51, "avgNet": -761, "mdd": 191774, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportReversal|NATURALGAS|240": {"n": 50, "wr": 44, "ci": [31.2, 57.7], "pf": 0.82, "avgNet": -274, "mdd": 33106, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "resistanceReversal|NATURALGAS|5": {"n": 2918, "wr": 19.4, "ci": [18, 20.9], "pf": 0.35, "avgNet": -489, "mdd": 1426920, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|NATURALGAS|10": {"n": 1478, "wr": 22.7, "ci": [20.7, 24.9], "pf": 0.43, "avgNet": -519, "mdd": 773225, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|NATURALGAS|15": {"n": 984, "wr": 24.7, "ci": [22.1, 27.5], "pf": 0.46, "avgNet": -560, "mdd": 552515, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|NATURALGAS|30": {"n": 436, "wr": 24.8, "ci": [21, 29], "pf": 0.35, "avgNet": -861, "mdd": 375364, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|NATURALGAS|60": {"n": 233, "wr": 26.2, "ci": [21, 32.2], "pf": 0.57, "avgNet": -621, "mdd": 145045, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceReversal|NATURALGAS|240": {"n": 48, "wr": 39.6, "ci": [27, 53.7], "pf": 0.78, "avgNet": -241, "mdd": 33116, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "supportBreakdown|NATURALGAS|5": {"n": 3898, "wr": 17.2, "ci": [16, 18.4], "pf": 0.34, "avgNet": -497, "mdd": 1937736, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|NATURALGAS|10": {"n": 2139, "wr": 20.3, "ci": [18.7, 22.1], "pf": 0.42, "avgNet": -488, "mdd": 1044410, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|NATURALGAS|15": {"n": 1495, "wr": 22.3, "ci": [20.3, 24.5], "pf": 0.48, "avgNet": -486, "mdd": 731566, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|NATURALGAS|30": {"n": 770, "wr": 24.5, "ci": [21.6, 27.7], "pf": 0.55, "avgNet": -527, "mdd": 412853, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|NATURALGAS|60": {"n": 407, "wr": 28.5, "ci": [24.3, 33.1], "pf": 0.48, "avgNet": -770, "mdd": 325955, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "supportBreakdown|NATURALGAS|240": {"n": 103, "wr": 31.1, "ci": [22.9, 40.6], "pf": 0.62, "avgNet": -558, "mdd": 63312, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|NATURALGAS|5": {"n": 3533, "wr": 18.1, "ci": [16.8, 19.4], "pf": 0.38, "avgNet": -473, "mdd": 1673728, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|NATURALGAS|10": {"n": 1932, "wr": 19.9, "ci": [18.2, 21.7], "pf": 0.42, "avgNet": -523, "mdd": 1017387, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|NATURALGAS|15": {"n": 1283, "wr": 21.4, "ci": [19.2, 23.7], "pf": 0.46, "avgNet": -559, "mdd": 717819, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|NATURALGAS|30": {"n": 617, "wr": 26.9, "ci": [23.6, 30.5], "pf": 0.68, "avgNet": -349, "mdd": 217840, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|NATURALGAS|60": {"n": 324, "wr": 28.1, "ci": [23.5, 33.2], "pf": 0.54, "avgNet": -645, "mdd": 244529, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "resistanceBreakout|NATURALGAS|240": {"n": 92, "wr": 34.8, "ci": [25.8, 44.9], "pf": 0.6, "avgNet": -825, "mdd": 115467, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 7 more)"},
    "failedBreakdown|NATURALGAS|5": {"n": 2870, "wr": 22.5, "ci": [21, 24], "pf": 0.4, "avgNet": -492, "mdd": 1415756, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakdown|NATURALGAS|10": {"n": 1393, "wr": 24.5, "ci": [22.3, 26.8], "pf": 0.51, "avgNet": -502, "mdd": 708590, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakdown|NATURALGAS|15": {"n": 916, "wr": 28.9, "ci": [26.1, 31.9], "pf": 0.65, "avgNet": -360, "mdd": 330012, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakdown|NATURALGAS|30": {"n": 428, "wr": 33.4, "ci": [29.1, 38], "pf": 0.65, "avgNet": -460, "mdd": 199007, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakdown|NATURALGAS|60": {"n": 220, "wr": 35, "ci": [29, 41.5], "pf": 0.87, "avgNet": -161, "mdd": 71670, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 8 more)"},
    "failedBreakdown|NATURALGAS|240": {"n": 48, "wr": 31.3, "ci": [19.9, 45.3], "pf": 0.33, "avgNet": -1379, "mdd": 70614, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|NATURALGAS|5": {"n": 2612, "wr": 22.6, "ci": [21.1, 24.3], "pf": 0.38, "avgNet": -497, "mdd": 1300087, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|NATURALGAS|10": {"n": 1299, "wr": 27.4, "ci": [25, 29.9], "pf": 0.52, "avgNet": -442, "mdd": 580958, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|NATURALGAS|15": {"n": 860, "wr": 28.7, "ci": [25.8, 31.8], "pf": 0.55, "avgNet": -467, "mdd": 403723, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|NATURALGAS|30": {"n": 438, "wr": 28.8, "ci": [24.7, 33.2], "pf": 0.35, "avgNet": -980, "mdd": 432136, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
    "failedBreakout|NATURALGAS|60": {"n": 225, "wr": 31.6, "ci": [25.8, 37.9], "pf": 0.66, "avgNet": -519, "mdd": 153344, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 7 more)"},
    "failedBreakout|NATURALGAS|240": {"n": 48, "wr": 33.3, "ci": [21.7, 47.5], "pf": 0.72, "avgNet": -339, "mdd": 24881, "verdict": "NOT VALIDATED", "why": "fails: train 2017–20: 30+ trades, PF ≥ 1.1, net > 0 (and 9 more)"},
  },
};

export interface CellEvidence {
  status: "NOT VALIDATED" | "PASSED — awaiting approval";
  facts: CellFacts | null;
  reason: string;
}

export function cellEvidence(key: string): CellEvidence {
  const f = STRUCTURE_AUDIT.cells[key];
  if (!f) return { status: "NOT VALIDATED", facts: null, reason: STRUCTURE_AUDIT.run ? "Too few historical setups to judge." : "Historical audit not run yet." };
  return { status: f.verdict, facts: f, reason: f.why };
}
