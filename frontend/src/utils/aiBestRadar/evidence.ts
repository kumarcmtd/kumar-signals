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
export const LOW_EVIDENCE: Record<BestSym, Record<string, string>> = { CRUDEOIL: {}, NATURALGAS: {} };
export const LOW_EVIDENCE_SOURCE = "not trained yet";

export const familyOf = (kind: RadarKind, status: RadarStatus) => `${kind}|${status === "CONFIRMED" || status === "EXTENDED" ? "confirmed" : "forming"}`;
export const isLowEvidence = (sym: BestSym | undefined, kind: RadarKind, status: RadarStatus) => !!sym && familyOf(kind, status) in LOW_EVIDENCE[sym];
