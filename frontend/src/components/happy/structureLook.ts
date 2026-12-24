// Colours and labels for the structure panel (StructureBox, StructureCard): green bullish and red bearish confirmed
// structure, blue early confirmation, amber watch, grey already moved. Same palette as the radar. Observation only:
// no label here may read as a CALL or PUT signal.

import type { StructItem } from "../../utils/structure/engine";
import type { ScorePart } from "../../utils/structure/score";
import { LOOK } from "./radarLook";

export const NOT_VALIDATED = "NOT VALIDATED – OBSERVATION ONLY";

export function lookOf(x: Pick<StructItem, "stage" | "dir">) {
  if (x.stage === "EXTENDED") return LOOK.grey;
  if (x.stage === "CANDIDATE") return x.dir === 1 ? LOOK.green : LOOK.red;
  if (x.stage === "EARLY") return LOOK.blue;
  return LOOK.amber;
}

export const STEPS = ["WATCH", "EARLY", "CANDIDATE"] as const;
export const STEP_LABEL: Record<string, string> = { WATCH: "Watch", EARLY: "Early confirmation", CANDIDATE: "Structure confirmed", EXTENDED: "Already moved" };
export const PART_LABEL: Record<ScorePart, string> = { structure: "Structure", zone: "S/R strength", action: "Price action", momentum: "Momentum", volume: "Volume", mtf: "Timeframes", entry: "Nearness" };
export const sideLabel = (dir: 1 | -1) => (dir === 1 ? "bullish structure" : "bearish structure");
