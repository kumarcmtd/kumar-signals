// MISSED MOVE AUTOPSY on the live MCX candles the page already has. The major-move benchmark (3 one-hour ATRs
// within 12 hours from a swing point) is kept, and smaller regular moves (1.5 ATRs within 6 hours) are counted
// too. Each move is checked against this engine replayed candle by candle on the 15-minute, 30-minute and 1-hour
// candles: seen or not, by which detector, when (candles after the start), before 25 / 50 / 75% of the move, late
// or missed -- with the reasons that can be measured (already extended, an opening gap, missing candles). The
// move's shape is a description of what happened afterwards, never a claim that the move was predictable.

import type { Candle } from "../../types";
import type { Bar } from "../strategy/series";
import { finishedBars } from "../strategy/live";
import { makeSeries, type Series } from "../radar/series";
import { MOVE_LABEL, sessionOpen, type MoveFamily } from "./kit";
import { levelsMemo, usable, type LevelsAt } from "./levels";
import { scanMissedMove, WARM_UP } from "./engine";

const H = 3_600_000;
export const AUTOPSY = { majorAtr: 3, majorBars: 12, regularAtr: 1.5, regularBars: 6, swing: 4, days: 15 } as const;

export interface Move {
  dir: 1 | -1;
  s: number;
  e: number;
  startT: number;
  endT: number;
  startPrice: number;
  size: number;
}

/** Moves of `moveAtr` ATRs within `horizon` candles from a swing point (4 candles each side), one at a time per direction. */
export function movesOn(bars: Bar[], atr: number[], tf: number, moveAtr: number, horizon: number): Move[] {
  const out: Move[] = [];
  const busy = { 1: -1, [-1]: -1 } as Record<1 | -1, number>;
  for (let s = AUTOPSY.swing; s + 1 < bars.length; s++) {
    const a = atr[s];
    if (!(a > 0)) continue;
    for (const dir of [1, -1] as const) {
      if (s <= busy[dir]) continue;
      let extreme = true;
      for (let k = Math.max(0, s - AUTOPSY.swing); k <= Math.min(bars.length - 1, s + AUTOPSY.swing) && extreme; k++) if (k !== s && (dir === 1 ? bars[k].l < bars[s].l : bars[k].h > bars[s].h)) extreme = false;
      if (!extreme) continue;
      const p0 = dir === 1 ? bars[s].l : bars[s].h;
      for (let k = s + 1; k <= Math.min(bars.length - 1, s + horizon); k++) {
        const mv = dir === 1 ? bars[k].h - p0 : p0 - bars[k].l;
        if (mv < moveAtr * a) continue;
        out.push({ dir, s, e: k, startT: bars[s].t, endT: bars[k].t + tf * 60_000, startPrice: p0, size: Math.round((mv / a) * 10) / 10 });
        busy[dir] = k;
        break;
      }
    }
  }
  return out;
}

/** What the move looked like at its start (the forensic categories, judged on the 1-hour candles), and the detector meant for it. */
function shapeOf(s: Series, lv: LevelsAt, e: Move): { shape: string; should: string } {
  const b = s.bars;
  const i = e.s;
  const d = e.dir;
  const a = s.atr[i];
  const role = d === 1 ? "support" : "resistance";
  const dist = (z: { lower: number; upper: number }) => (e.startPrice >= z.lower && e.startPrice <= z.upper ? 0 : Math.min(Math.abs(e.startPrice - z.lower), Math.abs(e.startPrice - z.upper)));
  const atLevel = i > 30 && usable(lv(i - 1), role).some((l) => dist(l.zone) <= a);
  const after = Math.min(b.length - 1, i + 2);
  const falseBreak = i > 37 && usable(lv(i - 7), role).some(({ zone: z }) => (d === 1 ? s.r.l.min(i - 6, i) < z.lower - 0.1 * a && s.r.c.max(i, after) > z.lower : s.r.h.max(i - 6, i) > z.upper + 0.1 * a && s.r.c.min(i, after) < z.upper));
  const tight = i >= 9 && s.atr20[i - 1] > 0 && s.r.h.max(i - 8, i - 1) - s.r.l.min(i - 8, i - 1) <= 2.5 * s.atr20[i - 1];
  let disp = false;
  for (let k = i; k <= Math.min(e.e, i + 2); k++) if (b[k].h - b[k].l >= 1.5 * a && (d * (b[k].c - b[k].o)) / (b[k].h - b[k].l) >= 0.6) disp = true;
  const into = i >= 7 ? (d === 1 ? s.r.h.max(i - 6, i - 1) - e.startPrice : e.startPrice - s.r.l.min(i - 6, i - 1)) : 0;
  const total = d === 1 ? b[e.e].h - e.startPrice : e.startPrice - b[e.e].l;
  let biggest = 0;
  for (let k = i + 1; k <= e.e; k++) biggest = Math.max(biggest, d * (b[k].c - b[k - 1].c));
  const stair = e.e - i >= 4 && biggest <= 0.35 * total;
  const trendWith = i >= 24 && (d * (b[i].c - b[i - 24].c)) / a >= 1;
  if (falseBreak) return d === 1 ? { shape: "Support recovery after a false breakdown", should: MOVE_LABEL.failedBreakdown } : { shape: "Failed resistance breakout", should: MOVE_LABEL.failedBreakout };
  if (tight && disp) return { shape: `${d === 1 ? "Bullish" : "Bearish"} displacement after sideways movement`, should: MOVE_LABEL[d === 1 ? "bullImpulse" : "bearImpulse"] };
  if (atLevel) return d === 1 ? { shape: "Strong support bounce without consolidation", should: MOVE_LABEL.supportReversal } : { shape: "Resistance rejection without a conventional pattern", should: MOVE_LABEL.resistanceRejection };
  if (d === -1 && disp) return { shape: "Sudden bearish breakdown without consolidation", should: `${MOVE_LABEL.fastBreakdown} / ${MOVE_LABEL.bearImpulse}` };
  if (into / a >= 2.5) return { shape: d === 1 ? "V-shaped reversal" : "Inverted V reversal", should: `${MOVE_LABEL[d === 1 ? "supportReversal" : "resistanceRejection"]} / ${MOVE_LABEL[d === 1 ? "bullImpulse" : "bearImpulse"]}` };
  if (stair) return { shape: d === 1 ? "Gradual stair-step rally" : "Gradual stair-step decline", should: MOVE_LABEL[d === 1 ? "stairUp" : "stairDown"] };
  if (trendWith) return { shape: "Momentum continuation without a fresh breakout", should: MOVE_LABEL[d === 1 ? "stairUp" : "stairDown"] };
  return { shape: "No recognisable structure before the move", should: "none — nothing to see beforehand" };
}

interface Seen {
  family: MoveFamily;
  dir: 1 | -1;
  tf: number;
  watch: number | null;
  go: number | null;
  stage: "EARLY" | "CONFIRMED" | null;
  ext: number | null;
}
export type AutopsyStatus = "before 25%" | "before 50%" | "before 75%" | "late" | "missed";
export interface AutopsyRow {
  dir: 1 | -1;
  startT: number;
  endT: number;
  startPrice: number;
  size: number;
  shape: string;
  should: string;
  first: { label: string; tf: number; stage: "EARLY" | "CONFIRMED"; at: number; candles: number } | null;
  status: AutopsyStatus;
  extended: boolean;
  sessionGap: boolean;
  dataGap: boolean;
  entryPossible: boolean;
  why: string | null;
}
export interface MoveTally {
  n: number;
  b25: number;
  b50: number;
  b75: number;
  late: number;
  missed: number;
}
export interface MissedAutopsy {
  days: number;
  /** The recent major moves, newest first. */
  rows: AutopsyRow[];
  major: MoveTally;
  regular: MoveTally;
}

export function missedAutopsy(c5: Candle[], c30: Candle[] | undefined, now: number): MissedAutopsy | null {
  const h1 = finishedBars(c5, c30, 60, now).filter((b) => b.t + H <= now);
  if (h1.length < 120) return null;
  const s60 = makeSeries(h1, 60);
  const lv60 = levelsMemo(s60, 200);
  const from = h1[Math.max(WARM_UP + 20, h1.length - AUTOPSY.days * 15)].t;
  const seen: Seen[] = [];
  for (const tf of [15, 30, 60]) {
    const bars = tf === 60 ? h1 : finishedBars(c5, c30, tf, now).filter((b) => b.t + tf * 60_000 <= now);
    if (bars.length < WARM_UP + 20) continue;
    const s = tf === 60 ? s60 : makeSeries(bars, tf);
    const lv = tf === 60 ? lv60 : levelsMemo(s);
    const last = new Map<string, Seen>();
    for (let t = Math.max(WARM_UP, bars.findIndex((b) => b.t >= from - 12 * H)); t < bars.length; t++)
      for (const x of scanMissedMove(s, t, lv)) last.set(x.key, { family: x.family, dir: x.dir, tf, watch: x.at.WATCH, go: x.at.EARLY ?? x.at.CONFIRMED, stage: x.at.EARLY !== null ? "EARLY" : x.at.CONFIRMED !== null ? "CONFIRMED" : null, ext: x.at.EXTENDED });
    seen.push(...last.values());
  }
  const b5 = finishedBars(c5, undefined, 5, now).filter((b) => b.t + 300_000 <= now);
  const judge = (e: Move, moveAtr: number) => {
    const a = s60.atr[e.s];
    // 25 / 50 / 75% of the move, timed on 5-minute candles where they cover it, else on the 1-hour ones.
    const useFine = b5.length > 0 && b5[0].t <= e.startT;
    const fine = useFine ? b5.filter((b) => b.t >= e.startT && b.t < e.endT) : h1.slice(e.s, e.e + 1);
    const step = useFine ? 300_000 : H;
    const mark = (p: number) => {
      for (const b of fine) if ((e.dir === 1 ? b.h - e.startPrice : e.startPrice - b.l) >= p * moveAtr * a) return b.t + step;
      return e.endT;
    };
    const m = [mark(0.25), mark(0.5), mark(0.75)];
    const mine = seen.filter((x) => x.dir === e.dir && x.go !== null && x.go >= e.startT && x.go <= e.endT).sort((p, q) => p.go! - q.go! || q.tf - p.tf);
    const f = mine[0] ?? null;
    const status: AutopsyStatus = !f ? "missed" : f.go! <= m[0] ? "before 25%" : f.go! <= m[1] ? "before 50%" : f.go! <= m[2] ? "before 75%" : "late";
    const extendedNow = !!f && f.ext !== null && f.ext <= f.go!;
    const extended = !f && seen.some((x) => x.dir === e.dir && x.ext !== null && x.ext >= e.startT && x.ext <= e.endT);
    const sessionGap = sessionOpen(s60, e.s) || (e.s + 1 < h1.length && sessionOpen(s60, e.s + 1));
    let gaps = 0;
    for (let k = 1; k < fine.length && useFine; k++) if (fine[k].t - fine[k - 1].t > 300_000 && fine[k].t - fine[k - 1].t < 2 * H) gaps++;
    const watched = seen.some((x) => x.dir === e.dir && x.watch !== null && x.watch >= e.startT - 6 * H && x.watch <= e.endT);
    const early = status !== "late" && status !== "missed";
    const why = early ? null : sessionGap ? "The move began at a session open (a gap)." : gaps ? "Candles were missing during the move." : extended || extendedNow ? "Seen only when the move was already extended." : status === "late" ? "Seen, but only after three-quarters of the move." : watched ? "Seen as WATCH, but it did not confirm in time." : "No detector's pattern fitted the start of the move.";
    return { f, status, extended: extended || extendedNow, sessionGap, dataGap: gaps > 0, entryPossible: early && !extendedNow, why };
  };
  const tally = (moveAtr: number, horizon: number): { tally: MoveTally; moves: Move[] } => {
    const moves = movesOn(h1, s60.atr, 60, moveAtr, horizon).filter((e) => e.startT >= from);
    const t: MoveTally = { n: moves.length, b25: 0, b50: 0, b75: 0, late: 0, missed: 0 };
    for (const e of moves) {
      const st = judge(e, moveAtr).status;
      if (st === "before 25%") t.b25++;
      if (st === "before 25%" || st === "before 50%") t.b50++;
      if (st !== "late" && st !== "missed") t.b75++;
      if (st === "late") t.late++;
      if (st === "missed") t.missed++;
    }
    return { tally: t, moves };
  };
  const major = tally(AUTOPSY.majorAtr, AUTOPSY.majorBars);
  const rows: AutopsyRow[] = major.moves
    .slice(-6)
    .reverse()
    .map((e) => {
      const j = judge(e, AUTOPSY.majorAtr);
      const f = j.f;
      return { dir: e.dir, startT: e.startT, endT: e.endT, startPrice: e.startPrice, size: e.size, ...shapeOf(s60, lv60, e), first: f ? { label: MOVE_LABEL[f.family], tf: f.tf, stage: f.stage!, at: f.go!, candles: Math.round((f.go! - e.startT) / (f.tf * 60_000)) } : null, status: j.status, extended: j.extended, sessionGap: j.sessionGap, dataGap: j.dataGap, entryPossible: j.entryPossible, why: j.why };
    });
  return { days: Math.round((h1[h1.length - 1].t - from) / 86_400_000), rows, major: major.tally, regular: tally(AUTOPSY.regularAtr, AUTOPSY.regularBars).tally };
}
