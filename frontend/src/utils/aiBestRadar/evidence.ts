// AI-BEST Radar: setup families that did measurably WORSE than random minutes on the 2023-24 TRAINING replay
// (scripts/aibestRadar, stage "train"). Rule fixed before that run: a family (setup type x forming / confirmed)
// in one market with 300+ training alerts whose +1 ATR5-before-stop rate is below the matched random minutes by at
// least 2.5 standard errors AND whose median 60-minute favourable move is at least 0.05 ATR5 below random -> LOW
// EVIDENCE in that market. Such items stay
// visible, below the main list, and never get a headline-opportunity label. Validation and out-of-sample years
// were not used to choose them.

import type { BestSym } from "../aiBest/kit";
import type { RadarKind, RadarStatus } from "./kit";

/** Per market: `${kind}|forming` (EARLY or DEVELOPING) or `${kind}|confirmed` -> the training evidence. */
export const LOW_EVIDENCE: Record<BestSym, Record<string, string>> = {
  CRUDEOIL: {
    "rangeBreak|forming": "2023-24 training: +1 ATR5 before the stop 34.2% vs 36.2% at random minutes (z -4.4), median MFE 1.18 vs 1.49 ATR5, 23530 alerts",
    "sweep|confirmed": "2023-24 training: +1 ATR5 before the stop 49.9% vs 53.2% at random minutes (z -6.3), median MFE 1.43 vs 1.58 ATR5, 17852 alerts",
    "pullback|forming": "2023-24 training: +1 ATR5 before the stop 33.4% vs 35% at random minutes (z -3.0), median MFE 1.46 vs 1.53 ATR5, 15245 alerts",
    "resistanceRejection|forming": "2023-24 training: +1 ATR5 before the stop 41.4% vs 45.6% at random minutes (z -6.5), median MFE 1.23 vs 1.46 ATR5, 12181 alerts",
    "supportBounce|forming": "2023-24 training: +1 ATR5 before the stop 41.1% vs 44.9% at random minutes (z -5.7), median MFE 1.27 vs 1.49 ATR5, 10682 alerts",
    "rangeBreak|confirmed": "2023-24 training: +1 ATR5 before the stop 41.6% vs 44.4% at random minutes (z -3.3), median MFE 1.35 vs 1.51 ATR5, 6279 alerts",
    "vwap|confirmed": "2023-24 training: +1 ATR5 before the stop 43.8% vs 46.4% at random minutes (z -3.0), median MFE 1.34 vs 1.52 ATR5, 6223 alerts",
    "volumeThrust|confirmed": "2023-24 training: +1 ATR5 before the stop 36.5% vs 39.2% at random minutes (z -3.0), median MFE 1.38 vs 1.55 ATR5, 5835 alerts",
    "orb|forming": "2023-24 training: +1 ATR5 before the stop 38.7% vs 41.9% at random minutes (z -2.7), median MFE 1.09 vs 1.47 ATR5, 3330 alerts",
    "vwap|forming": "2023-24 training: +1 ATR5 before the stop 35.7% vs 45.9% at random minutes (z -7.3), median MFE 0.88 vs 1.51 ATR5, 2453 alerts",
  },
  NATURALGAS: {
    "rangeBreak|forming": "2023-24 training: +1 ATR5 before the stop 35.4% vs 36.9% at random minutes (z -3.5), median MFE 1.24 vs 1.50 ATR5, 24401 alerts",
    "sweep|confirmed": "2023-24 training: +1 ATR5 before the stop 49.9% vs 53.3% at random minutes (z -6.4), median MFE 1.44 vs 1.55 ATR5, 17553 alerts",
    "pullback|forming": "2023-24 training: +1 ATR5 before the stop 34.2% vs 36% at random minutes (z -3.5), median MFE 1.48 vs 1.57 ATR5, 17485 alerts",
    "supportBounce|forming": "2023-24 training: +1 ATR5 before the stop 41% vs 45.5% at random minutes (z -6.9), median MFE 1.26 vs 1.51 ATR5, 11619 alerts",
    "resistanceRejection|forming": "2023-24 training: +1 ATR5 before the stop 43.7% vs 47.2% at random minutes (z -5.3), median MFE 1.31 vs 1.52 ATR5, 11256 alerts",
    "dayExtremeBreak|forming": "2023-24 training: +1 ATR5 before the stop 36.7% vs 40.9% at random minutes (z -5.9), median MFE 1.59 vs 1.70 ATR5, 9628 alerts",
    "vwap|confirmed": "2023-24 training: +1 ATR5 before the stop 44.7% vs 47.8% at random minutes (z -3.3), median MFE 1.31 vs 1.52 ATR5, 5527 alerts",
    "supportBounce|confirmed": "2023-24 training: +1 ATR5 before the stop 46.1% vs 50.6% at random minutes (z -3.9), median MFE 1.25 vs 1.52 ATR5, 3744 alerts",
    "vwap|forming": "2023-24 training: +1 ATR5 before the stop 32% vs 44.2% at random minutes (z -9.0), median MFE 0.72 vs 1.52 ATR5, 2581 alerts",
    "orb|forming": "2023-24 training: +1 ATR5 before the stop 37.7% vs 42.5% at random minutes (z -3.3), median MFE 1.00 vs 1.49 ATR5, 2234 alerts",
  },
};
export const LOW_EVIDENCE_SOURCE = "2023-24 training replay, GitHub Actions run 51925996291 (commit 2815c63)";

export const familyOf = (kind: RadarKind, status: RadarStatus) => `${kind}|${status === "CONFIRMED" || status === "EXTENDED" ? "confirmed" : "forming"}`;
export const isLowEvidence = (sym: BestSym | undefined, kind: RadarKind, status: RadarStatus) => !!sym && familyOf(kind, status) in LOW_EVIDENCE[sym];
