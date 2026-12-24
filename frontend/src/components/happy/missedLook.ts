// Colours and labels for the missed-move panel (MissedMoveBox, MissedMoveCard): green / red confirmed structure, blue
// early evidence, amber forming (watch), grey extended (do not chase). Same palette as the radar, structure and base
// panels. Observation only: no label here may read as a CALL or PUT signal, and nothing is a probability.

import type { MoveStage } from "../../utils/missedMove/kit";
import { MISSED_AUDIT } from "../../utils/missedMove/facts";
import { LOOK } from "./radarLook";

/** The panel's badge: the audited verdict once there is one, never anything that reads as approval. */
export const verdictLabel = () => (MISSED_AUDIT.verdict === "NOT YET AUDITED" ? "NOT VALIDATED — OBSERVATION ONLY" : MISSED_AUDIT.verdict);

export const MOVE_STEPS = ["WATCH", "EARLY", "CONFIRMED", "EXTENDED"] as const;
export const MOVE_STEP: Record<MoveStage, string> = { WATCH: "Watch — forming", EARLY: "Early evidence", CONFIRMED: "Confirmed structure", EXTENDED: "Extended — do not chase" };
export const SHORT_MOVE: Record<MoveStage, string> = { WATCH: "Watch", EARLY: "Early", CONFIRMED: "Confirmed", EXTENDED: "Extended" };
export const WHY_EXTENDED = { ran: "it ran 1.25 ATR past its confirmation (or confirmed 1.5 ATR past its level)", gap: "it gapped through its level at a session open", shock: "a sudden shock candle (3 ATR) confirmed it" } as const;
export const DETECTORS: [number, string][] = [
  [1, "1 Support reversal"],
  [2, "2 Early impulse"],
  [3, "3 Stair-step"],
  [4, "4 Fast break"],
  [5, "5 Resistance rejection"],
  [6, "6 Failed break"],
];

export function moveLook(x: { stage: MoveStage; dir: 1 | -1 }) {
  if (x.stage === "EXTENDED") return LOOK.grey;
  if (x.stage === "CONFIRMED") return x.dir === 1 ? LOOK.green : LOOK.red;
  if (x.stage === "EARLY") return LOOK.blue;
  return LOOK.amber;
}

const IST_MS = 5.5 * 3600_000;
/** HH:MM IST, with the date when it is not today (a 4-hour reading can be from an earlier session). */
export function stampIst(ms: number, now: number): string {
  const day = (t: number) => Math.floor((t + IST_MS) / 86_400_000);
  const hm = new Date(ms).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
  if (day(ms) === day(now)) return hm;
  return `${new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}, ${hm}`;
}
