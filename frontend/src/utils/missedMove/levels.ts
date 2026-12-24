// Missed-move engine: support and resistance levels as KNOWN AT a given candle, memoised. Built on the radar's
// shared zones (confirmed swing points only, each usable from the candle it became known), graded here by the
// evidence of repeated reactions: STRONG = tested twice or more with an average move away of 1.5 ATR, tested in
// the last 150 candles and not weakening; MODERATE = tested twice with a 0.8 ATR move away, or three times;
// otherwise WEAK. Detectors take levels as known BEFORE their episode starts, never ones found later.

import { atrBefore, type Series } from "../radar/series";
import { zonesAt, type Zone } from "../radar/zones";
import { MM, type LevelStrength } from "./kit";

export interface Level {
  zone: Zone;
  strength: LevelStrength;
}
export type LevelsAt = (i: number) => Level[];

export function strengthOf(z: Zone, i: number): LevelStrength {
  if (z.tests >= 2 && z.reaction >= 1.5 && i - z.lastTestIdx <= 150 && z.status !== "weakened") return "STRONG";
  if ((z.tests >= 2 && z.reaction >= 0.8) || z.tests >= 3) return "MODERATE";
  return "WEAK";
}

/** Levels known at the close of candle i (memoised; the audit replays every candle, the page a few). */
export function levelsMemo(s: Series, keep = 80): LevelsAt {
  const memo = new Map<number, Level[]>();
  return (i) => {
    let x = memo.get(i);
    if (!x) {
      const a = s.atr[i];
      const zones = i >= 30 && a > 0 ? zonesAt(s.bars, s.r, s.piv, a, i) : [];
      x = zones.map((zone) => ({ zone, strength: strengthOf(zone, i) }));
      memo.set(i, x);
      if (memo.size > keep) memo.delete(memo.keys().next().value as number);
    }
    return x;
  };
}

/** Levels on one side that count: not weak, tested at least twice, holding that role at candle i. */
export const usable = (levels: Level[], role: "support" | "resistance") => levels.filter((l) => l.zone.role === role && l.strength !== "WEAK" && l.zone.tests >= 2);
export const zonesOf = (levels: Level[]) => levels.map((l) => l.zone);

/** One visit to a level: candle e0 came within `prox` ATR of the level's near edge after 3 candles beyond that distance. */
export interface Visit {
  e0: number;
  level: Level;
  /** The edge price meets first, and the far edge (through it, the level has broken). */
  near: number;
  far: number;
}

/**
 * Visits starting in [from, t] to levels with `role`, approached from above (g = 1: a support) or below (g = -1:
 * a resistance), using each level as known at e0 - 1. One visit = one episode, keyed by its first candle.
 */
export function visits(s: Series, t: number, lv: LevelsAt, role: "support" | "resistance", g: 1 | -1, prox: number, from: number): Visit[] {
  const out: Visit[] = [];
  const ext = (k: number) => (g === 1 ? s.bars[k].l : s.bars[k].h);
  for (let e0 = Math.max(from, 40); e0 <= t; e0++) {
    const a = atrBefore(s, e0);
    if (!(a > 0)) continue;
    for (const level of usable(lv(e0 - 1), role)) {
      const near = g === 1 ? level.zone.upper : level.zone.lower;
      if (g * (ext(e0) - near) > prox * a) continue;
      let away = true;
      for (let k = e0 - MM.awayBars; k < e0 && away; k++) if (g * (ext(k) - near) <= prox * a) away = false;
      if (away) out.push({ e0, level, near, far: g === 1 ? level.zone.lower : level.zone.upper });
    }
  }
  return out;
}

/** The candle where a later visit to the same level begins (the older episode ends there unless it has confirmed). */
export function nextVisit(vs: Visit[], v: Visit): number {
  let next = Infinity;
  for (const w of vs) if (w.level.zone.id === v.level.zone.id && w.e0 > v.e0 && w.e0 < next) next = w.e0;
  return next;
}
