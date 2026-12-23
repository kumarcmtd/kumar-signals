// Colours and labels for the structure-engine cards (StructureBox, StructureCard, StructureOption): green CALL
// candidate, red PUT candidate, blue early confirmation, amber watch, grey do-not-chase. Same palette as the radar.

import type { StructItem } from "../../utils/structure/engine";
import type { ScorePart } from "../../utils/structure/score";
import { LOOK } from "./radarLook";

export function lookOf(x: Pick<StructItem, "stage" | "dir">) {
  if (x.stage === "EXTENDED") return LOOK.grey;
  if (x.stage === "CANDIDATE") return x.dir === 1 ? LOOK.green : LOOK.red;
  if (x.stage === "EARLY") return LOOK.blue;
  return LOOK.amber;
}

export const STEPS = ["WATCH", "EARLY", "CANDIDATE"] as const;
export const STEP_LABEL: Record<string, string> = { WATCH: "Watch", EARLY: "Early confirmation", CANDIDATE: "Trade-ready candidate" };
export const PART_LABEL: Record<ScorePart, string> = { structure: "Structure", zone: "S/R strength", action: "Price action", momentum: "Momentum", volume: "Volume", mtf: "Timeframes", entry: "Entry" };
export const sideWord = (dir: 1 | -1) => (dir === 1 ? "CALL" : "PUT");
