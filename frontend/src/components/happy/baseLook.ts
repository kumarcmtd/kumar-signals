// Colours and labels for the base panel (BaseBox, BaseCard): green / red confirmed structure, blue early evidence,
// amber forming (watch), grey already moved. Same palette as the radar and the structure panel. Observation only:
// no label here may read as a CALL or PUT signal.

import type { BaseStage } from "../../utils/base/kit";
import { LOOK } from "./radarLook";

export { NOT_VALIDATED } from "./structureLook";

export const BASE_STEPS = ["WATCH", "EARLY", "CONFIRMED"] as const;
export const BASE_STEP: Record<BaseStage, string> = { WATCH: "Watch — forming", EARLY: "Early evidence", CONFIRMED: "Confirmed structure", EXTENDED: "Already moved" };
export const SHORT_STEP: Record<BaseStage, string> = { WATCH: "Watch", EARLY: "Early", CONFIRMED: "Confirmed", EXTENDED: "Moved" };
export const WHY_EXT = { ran: "it ran 1.25 ATR past its confirmation", gap: "it gapped through its level at the open", shock: "a sudden shock candle confirmed it" } as const;

export function baseLook(x: { stage: BaseStage; dir: 1 | -1 }) {
  if (x.stage === "EXTENDED") return LOOK.grey;
  if (x.stage === "CONFIRMED") return x.dir === 1 ? LOOK.green : LOOK.red;
  if (x.stage === "EARLY") return LOOK.blue;
  return LOOK.amber;
}
