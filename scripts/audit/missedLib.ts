// Missed-move forensics (scripts/audit/missedForensic.ts and missedAudit.ts), audit only. Every move gets ONE
// category, A-J as the trader listed them (plus the bearish mirrors D-, C- and X = no recognisable structure),
// from facts around the move on the one-hour candles -- a DESCRIPTION of what happened, used to see which
// moves the engines miss, never a claim that the move was predictable. First match wins, in this order:
//   rally:    J restriction > E false breakdown recovered > D sideways then displacement > A at support >
//             B V-shape > C stair-step > I continuation > X
//   sell-off: J > H failed breakout > G at resistance > D- sideways then displacement > F displacement >
//             B inverted V > C- stair-step > I continuation > X
// Every flag is also counted on its own, so overlaps are visible. Constants fixed before any run.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import type { Series } from "../../frontend/src/utils/radar/series";
import { zonesAt } from "../../frontend/src/utils/radar/zones";
import { gradeAll } from "../../frontend/src/utils/structure/grade";
import type { MoveEvent } from "../../frontend/src/utils/radar/eventAudit";

/** Moves of `moveAtr` ATRs within `horizon` candles from a swing point -- the major-move rule, with the sizes as parameters. */
export function movesOf(bars: Bar[], atr: number[], tf: number, moveAtr: number, horizon: number, swing = 4): MoveEvent[] {
  const out: MoveEvent[] = [];
  const busy = { 1: -1, [-1]: -1 } as Record<1 | -1, number>;
  for (let s = swing; s + 1 < bars.length; s++) {
    const a = atr[s];
    if (!(a > 0)) continue;
    for (const dir of [1, -1] as const) {
      if (s <= busy[dir]) continue;
      let extreme = true;
      for (let k = Math.max(0, s - swing); k <= Math.min(bars.length - 1, s + swing); k++) if (k !== s && (dir === 1 ? bars[k].l < bars[s].l : bars[k].h > bars[s].h)) extreme = false;
      if (!extreme) continue;
      const p0 = dir === 1 ? bars[s].l : bars[s].h;
      let half = -1;
      let end = -1;
      for (let k = s + 1; k <= Math.min(bars.length - 1, s + horizon); k++) {
        const mv = dir === 1 ? bars[k].h - p0 : p0 - bars[k].l;
        if (half < 0 && mv >= 0.5 * moveAtr * a) half = k;
        if (mv >= moveAtr * a) {
          end = k;
          break;
        }
      }
      if (end < 0) continue;
      const mv = dir === 1 ? bars[end].h - p0 : p0 - bars[end].l;
      out.push({ dir, startT: bars[s].t, startPrice: p0, halfT: bars[half].t + tf * 60_000, endT: bars[end].t + tf * 60_000, size: Math.round((mv / a) * 10) / 10, s, e: end });
      busy[dir] = end;
    }
  }
  return out;
}

export type Cat = "A" | "B" | "C" | "D" | "E" | "F" | "G" | "H" | "I" | "J" | "D-" | "C-" | "X";
export const CATS: Cat[] = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J", "D-", "C-", "X"];
export const CAT_LABEL: Record<Cat, string> = {
  A: "Strong support bounce without consolidation",
  B: "V-shaped reversal",
  C: "Gradual stair-step bullish rally",
  D: "Bullish displacement after sideways movement",
  E: "Support recovery after a false breakdown",
  F: "Sudden bearish breakdown without consolidation",
  G: "Resistance rejection without a conventional pattern",
  H: "Failed resistance breakout",
  I: "Momentum continuation without a fresh breakout",
  J: "Time, data or session restriction",
  "D-": "Bearish displacement after sideways movement",
  "C-": "Gradual stair-step decline",
  X: "No recognisable structure before the move",
};
/** The new detector meant to see each kind (planned before any result). */
export const SHOULD: Record<Cat, string> = {
  A: "1 Strong support reversal",
  B: "1 Support reversal (at a level) / 2 Early impulse",
  C: "3 Stair-step rally",
  D: "2 Early bullish impulse",
  E: "6 Failed breakdown recovery",
  F: "4 Fast breakdown / 2 bearish impulse",
  G: "5 Strong resistance rejection",
  H: "6 Failed breakout",
  I: "3 Stair-step continuation",
  J: "none — a restriction, not a pattern",
  "D-": "2 Early bearish impulse / 4 Fast breakdown",
  "C-": "3 Stair-step decline",
  X: "none — nothing to see beforehand",
};

export interface MoveFacts {
  cat: Cat;
  atLevel: boolean;
  levelGrade: string | null;
  levelDist: number | null;
  tight: boolean;
  disp: boolean;
  vShape: boolean;
  stair: boolean;
  trendWith: boolean;
  falseBreak: boolean;
  restricted: boolean;
}

/** One move's facts on the event series (one-hour candles); `restricted` = a data gap, a session gap, or a start in the last trading hour. */
export function classify(ev: Series, e: MoveEvent, restricted: boolean): MoveFacts {
  const s = e.s;
  const d = e.dir;
  const b = ev.bars;
  const a = ev.atr[s];
  const role = d === 1 ? "support" : "resistance";
  // The nearest graded level on the move's side, as known the candle before the swing.
  const z0 = s > 30 ? zonesAt(b, ev.r, ev.piv, ev.atr[s - 1], s - 1) : [];
  const g0 = gradeAll(ev, s - 1, z0);
  const near = z0
    .filter((z) => z.role === role && (g0.get(z.id)?.grade ?? "WEAK") !== "WEAK")
    .map((z) => ({ g: g0.get(z.id)!.grade, dist: e.startPrice >= z.lower && e.startPrice <= z.upper ? 0 : Math.min(Math.abs(e.startPrice - z.lower), Math.abs(e.startPrice - z.upper)) / a }))
    .sort((p, q) => p.dist - q.dist)[0];
  const atLevel = !!near && near.dist <= 1;
  // A level known 7 candles earlier, pierced in the 6 candles to the swing, closed back on its side within 2 after.
  const z7 = s > 37 ? zonesAt(b, ev.r, ev.piv, ev.atr[s - 7], s - 7).filter((z) => z.role === role) : [];
  const after = Math.min(b.length - 1, s + 2);
  const falseBreak = z7.some((z) => {
    const far = d === 1 ? z.lower : z.upper;
    const pierced = d === 1 ? ev.r.l.min(s - 6, s) < far - 0.1 * a : ev.r.h.max(s - 6, s) > far + 0.1 * a;
    const back = d === 1 ? ev.r.c.max(s, after) > far : ev.r.c.min(s, after) < far;
    return pierced && back;
  });
  const tight = s >= 9 && ev.atr20[s - 1] > 0 && ev.r.h.max(s - 8, s - 1) - ev.r.l.min(s - 8, s - 1) <= 2.5 * ev.atr20[s - 1];
  let disp = false;
  for (let k = s; k <= Math.min(e.e, s + 2); k++) {
    const rng = b[k].h - b[k].l;
    if (rng >= 1.5 * a && (d * (b[k].c - b[k].o)) / rng >= 0.6) disp = true;
  }
  const into = s >= 7 ? (d === 1 ? ev.r.h.max(s - 6, s - 1) - e.startPrice : e.startPrice - ev.r.l.min(s - 6, s - 1)) : 0;
  const vShape = into / a >= 2.5;
  const n = e.e - s + 1;
  const total = d === 1 ? b[e.e].h - e.startPrice : e.startPrice - b[e.e].l;
  let biggest = 0;
  let stepping = 0;
  for (let k = s + 1; k <= e.e; k++) {
    biggest = Math.max(biggest, d * (b[k].c - b[k - 1].c));
    if (d === 1 ? b[k].l >= b[k - 1].l : b[k].h <= b[k - 1].h) stepping++;
  }
  const stair = n >= 5 && biggest <= 0.35 * total && stepping >= 0.6 * (n - 1);
  const trendWith = s >= 24 && (d * (b[s].c - b[s - 24].c)) / a >= 1;
  let cat: Cat;
  if (restricted) cat = "J";
  else if (d === 1) cat = falseBreak ? "E" : tight && disp ? "D" : atLevel ? "A" : vShape ? "B" : stair ? "C" : trendWith ? "I" : "X";
  else cat = falseBreak ? "H" : atLevel ? "G" : tight && disp ? "D-" : disp ? "F" : vShape ? "B" : stair ? "C-" : trendWith ? "I" : "X";
  return { cat, atLevel, levelGrade: near?.g ?? null, levelDist: near ? Math.round(near.dist * 10) / 10 : null, tight, disp, vShape, stair, trendWith, falseBreak, restricted };
}
