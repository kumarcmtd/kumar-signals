// AI-BEST V2 score thresholds per market and engine, chosen ONLY on the 2023-24 training replay
// (scripts/aibestV2, stage "train") and frozen here before validation (2025) and the holdout (2026) were opened.
// null = no threshold gave a profitable training result: that engine is DETECTION ONLY in that market.

import type { BestSym } from "../aiBest/kit";
import type { EngineId } from "./kit";

export const THRESHOLD_GRID = [0, 50, 55, 60, 65, 70] as const;

export const THRESHOLDS: Record<BestSym, Record<EngineId, number | null>> = {
  CRUDEOIL: { A: null, B: null, C: null },
  NATURALGAS: { A: null, B: null, C: null },
};
/** Frozen after training round 2. Round 1: run 51542530019 (rules 4462ad2); round 2: run 51544005490 (rules
 *  5ebabfa). In both rounds and both markets every engine x threshold book lost money in 2023-24 (PF 0.23-0.48)
 *  and the entries did no better than random timing, so no engine is executable. */
export const THRESHOLD_SOURCE = "Training 2023-24, runs 51542530019 + 51544005490: no threshold passed in either market — every V2 engine is DETECTION ONLY";
