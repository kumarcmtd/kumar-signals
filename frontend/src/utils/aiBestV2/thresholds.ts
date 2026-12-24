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
export const THRESHOLD_SOURCE = "not yet trained";
