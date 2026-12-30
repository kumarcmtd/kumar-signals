import type { TrackedOpp } from "./lifecycle";

export type RadarSide = "CE" | "PE";

/**
 * The simple AI-BEST screen surfaces at most one current confirmed setup per side.
 * Early/developing, extended, previous-session and low-evidence rows stay in Full Analysis.
 * Strength is used only as an evidence ranking, never as a probability or validation score.
 */
export function topConfirmedBySide(list: readonly TrackedOpp[]): Record<RadarSide, TrackedOpp | undefined> {
  const best = (side: RadarSide) =>
    list
      .filter((t) => !t.carried && t.life === "CONFIRMED" && !t.item.lowEvidence && t.item.side === side)
      .slice()
      .sort((a, b) => b.item.strength - a.item.strength || (b.confirmedAt ?? b.firstSeen) - (a.confirmedAt ?? a.firstSeen))[0];

  return { CE: best("CE"), PE: best("PE") };
}
