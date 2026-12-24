// Helpers for the missed-move audit (scripts/audit/missedAudit.ts), audit only. Candle-by-candle replay of the
// MISSED-MOVE engine (frontend/src/utils/missedMove) with each stage change as a reading; the 25 / 50 / 75% marks
// scaled to each benchmark's own size (the forensic run's regular-move table used the 3 ATR size for 1.5 ATR moves
// -- corrected here); and a three-way outcome per reading (right way first / wrong way first / neither) so false
// positives are counted apart from readings that simply went nowhere. Finished candles only.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import type { Series } from "../../frontend/src/utils/radar/series";
import { PRECISION, type MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { levelsMemo } from "../../frontend/src/utils/missedMove/levels";
import { scanMissedMove } from "../../frontend/src/utils/missedMove/engine";
import { lowerBound, type Reading } from "./structureLib";

const MIN = 60_000;
const IST_MS = 5.5 * 3600_000;

export interface MissedReading extends Reading {
  key: string;
  /** The engine's own time for this stage (close of the candle that completed it): must equal `at`. */
  shownAt: number | null;
}

/** The first candle of each stage of each reading (reading = detector + episode on its own timeframe). */
export function replayMissed(s: Series, from = 60): MissedReading[] {
  const out: MissedReading[] = [];
  const lv = levelsMemo(s, 80);
  let last = new Map<string, string>();
  for (let t = Math.max(40, from - 10); t < s.bars.length; t++) {
    const at = s.bars[t].t + s.tf * MIN;
    const now = new Map<string, string>();
    for (const x of scanMissedMove(s, t, lv)) {
      now.set(x.key, x.stage);
      if (last.get(x.key) === x.stage || t < from) continue;
      const targets: [number, number, number] | null = x.refs.length === 3 ? [x.refs[0], x.refs[1], x.refs[2]] : null;
      out.push({ at, dir: x.dir, family: x.family, raw: x.stage, stage: x.stage === "CONFIRMED" ? "confirmed" : x.stage === "EXTENDED" ? "extended" : "watch", tf: s.tf, price: s.bars[t].c, stop: x.invalidation, targets, score: null, key: x.key, shownAt: x.at[x.stage] });
    }
    last = now;
  }
  return out;
}

/**
 * Missed-move readings in the autopsy's classes. early: the FIRST of EARLY or CONFIRMED of each setup counts as its
 * confirmation (a later CONFIRMED of the same setup is not counted again); strict: CONFIRMED only.
 */
export function missedClasses(rs: MissedReading[], early: boolean): Reading[] {
  const done = new Set<string>();
  const out: Reading[] = [];
  for (const r of rs) {
    const id = `${r.tf}|${r.key}`;
    const go = r.raw === "CONFIRMED" || (early && r.raw === "EARLY");
    if (go && done.has(id)) continue;
    if (go) done.add(id);
    out.push({ ...r, stage: go ? "confirmed" : r.raw === "EXTENDED" ? "extended" : "watch" });
  }
  return out;
}

/** When each move reached 25 / 50 / 75% of ITS OWN size (moveAtr one-hour ATRs), on 5-minute candles. */
export function marksFor(events: MoveEvent[], bars5: Bar[], ev: Series, moveAtr: number): [number, number, number][] {
  const t5 = bars5.map((b) => b.t);
  return events.map((e) => {
    const a = ev.atr[e.s];
    let k = lowerBound(t5, e.startT);
    const hourEnd = lowerBound(t5, e.startT + ev.tf * MIN);
    for (let i = k; i < hourEnd; i++) if (e.dir === 1 ? bars5[i].l < bars5[k].l : bars5[i].h > bars5[k].h) k = i;
    const out: number[] = [];
    for (const q of [0.25, 0.5, 0.75]) {
      const lvl = e.startPrice + e.dir * q * moveAtr * a;
      while (k < bars5.length && bars5[k].t < e.endT && !(e.dir === 1 ? bars5[k].h >= lvl : bars5[k].l <= lvl)) k++;
      out.push(k < bars5.length ? bars5[k].t : e.endT);
    }
    return out as [number, number, number];
  });
}

/** Per reading: 1.5 event-ATRs its way first (1), 1 against first (-1, a false positive), neither within 12 hours (0). */
export function outcome3(rs: { at: number; dir: 1 | -1 }[], bars5: Bar[], ev: Series): (1 | -1 | 0 | null)[] {
  const end5 = bars5.map((b) => b.t + 5 * MIN);
  const evEnds = ev.bars.map((b) => b.t + ev.tf * MIN);
  const span = PRECISION.horizon * (ev.tf / 5);
  return rs.map((r) => {
    const k = lowerBound(end5, r.at + 1) - 1;
    const h = lowerBound(evEnds, r.at + 1) - 1;
    if (k < 0 || h < 0 || k + 1 >= bars5.length || !(ev.atr[h] > 0)) return null;
    const a = ev.atr[h];
    const p0 = bars5[k].c;
    for (let i = k + 1, e = Math.min(bars5.length - 1, k + span); i <= e; i++) {
      const adv = r.dir === 1 ? p0 - bars5[i].l : bars5[i].h - p0;
      const fav = r.dir === 1 ? bars5[i].h - p0 : p0 - bars5[i].l;
      if (adv >= PRECISION.loss * a) return -1;
      if (fav >= PRECISION.win * a) return 1;
    }
    return 0;
  });
}

/** MCX's two halves: the Indian session to 17:00 IST and the US-hours evening after it. */
export const sessionOf = (at: number) => (new Date(at + IST_MS).getUTCHours() < 17 ? "morning" : "evening");

/** Moves the first confirmation came before half of (5-minute precision), and the median minutes from the move's start to it. */
export function earlyAndDelay(events: MoveEvent[], mk: [number, number, number][], first: (Reading | null)[]) {
  const delays = first.flatMap((r, i) => (r ? [Math.round((r.at - events[i].startT) / MIN)] : [])).sort((a, b) => a - b);
  return { b50: first.filter((r, i) => r && r.at <= mk[i][1]).length, delay: delays.length ? delays[Math.floor(delays.length / 2)] : null };
}
