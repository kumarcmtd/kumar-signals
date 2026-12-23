// Opportunity Radar: support and resistance ZONES from confirmed market structure -- not the last 20 candles'
// high and low. Confirmed swing points (pivots.ts) within ZONE.lookback bars are clustered by price (nearby
// prices within ZONE.mergeAtr ATRs form one zone). A zone counts DISTINCT tests: price must leave it by
// ZONE.leaveAtr ATRs between two tests. Every role change (a close beyond the zone by ZONE.breakAtr ATRs) is
// walked in time order, so broken resistance becomes support and broken support becomes resistance. Only
// candles up to bar t are read. All constants were fixed before any history was tested.

import type { Bar } from "../strategy/series";
import type { Pivot, Ranges } from "./pivots";

export const ZONE = { lookback: 400, mergeAtr: 0.35, maxWidthAtr: 0.7, leaveAtr: 1.0, breakAtr: 0.25, reactBars: 10, minWidthAtr: 0.2, maxEachSide: 4 } as const;

export type ZoneStatus = "active" | "weakened" | "broken" | "invalidated";
export type Role = "support" | "resistance";

export interface Zone {
  /** Stable while the zone's first swing point stays in it: kind + time of that swing. */
  id: string;
  lower: number;
  upper: number;
  centre: number;
  /** Distinct tests (price left the zone between them), and every swing point in it. */
  tests: number;
  touches: number;
  /** Average move away after a test, in ATRs (the reaction evidence). */
  reaction: number;
  firstReaction: number;
  lastReaction: number;
  firstAt: number;
  lastTestAt: number;
  lastTestIdx: number;
  /** Its role at t (changed only by a close beyond it by ZONE.breakAtr ATRs), and the role before its latest break. */
  role: Role;
  prevRole: Role | null;
  status: ZoneStatus;
  /** Bar index and time of the latest close that broke it (null: never broken). */
  brokenIdx: number | null;
  brokenAt: number | null;
  /** The break before the latest one (a break reversed soon after is a failed break). */
  prevBrokenIdx: number | null;
  flips: number;
  /** For ranking only (tests x reaction x recency) -- not a probability. */
  strength: number;
}

/** First index j in [s, t] whose close is beyond `level` (below when `down`), or -1. */
function firstClose(r: Ranges, s: number, t: number, level: number, down: boolean): number {
  if (s > t) return -1;
  const hit = (j: number) => (down ? r.c.min(s, j) < level : r.c.max(s, j) > level);
  if (!hit(t)) return -1;
  let lo = s;
  let hi = t;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (hit(mid)) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export function zonesAt(bars: Bar[], r: Ranges, piv: Pivot[], a: number, t: number): Zone[] {
  if (!(a > 0) || t < 1 || t >= bars.length) return [];
  const from = Math.max(0, t - ZONE.lookback);
  // Swing points come ordered by bar index: find the window by binary search (the audit replays every candle).
  let lo = 0;
  let hi = piv.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (piv[mid].i < from) lo = mid + 1;
    else hi = mid;
  }
  const use: Pivot[] = [];
  for (let k = lo; k < piv.length && piv[k].i <= t; k++) if (piv[k].known <= t) use.push(piv[k]);
  use.sort((x, y) => x.price - y.price);
  const groups: Pivot[][] = [];
  let cur: Pivot[] = [];
  let sum = 0;
  for (const p of use) {
    // Join only near the cluster's mean AND within ZONE.maxWidthAtr of its lowest price (no chaining into a wide band).
    if (cur.length && (Math.abs(p.price - sum / cur.length) > ZONE.mergeAtr * a || p.price - cur[0].price > ZONE.maxWidthAtr * a)) {
      groups.push(cur);
      cur = [];
      sum = 0;
    }
    cur.push(p);
    sum += p.price;
  }
  if (cur.length) groups.push(cur);

  const c = bars[t].c;
  const out: Zone[] = [];
  for (const g of groups) {
    const m = [...g].sort((x, y) => x.i - y.i);
    let lower = Math.min(...m.map((p) => p.price));
    let upper = Math.max(...m.map((p) => p.price));
    const centre = (lower + upper) / 2;
    if (upper - lower < ZONE.minWidthAtr * a) {
      lower = centre - (ZONE.minWidthAtr * a) / 2;
      upper = centre + (ZONE.minWidthAtr * a) / 2;
    }
    const react = (p: Pivot) => {
      const end = Math.min(p.i + ZONE.reactBars, t);
      if (end <= p.i) return 0;
      const mv = p.kind === "low" ? r.h.max(p.i + 1, end) - p.price : p.price - r.l.min(p.i + 1, end);
      return Math.max(0, Math.min(5, mv / a));
    };
    let tests = 1;
    let last = m[0];
    const testReacts = [react(m[0])];
    for (let k = 1; k < m.length; k++) {
      const p = m[k];
      const away = Math.max(r.h.max(last.i + 1, p.i - 1) - upper, lower - r.l.min(last.i + 1, p.i - 1));
      if (away >= ZONE.leaveAtr * a) {
        tests++;
        last = p;
        testReacts.push(react(p));
      }
    }
    const reaction = testReacts.reduce((s, x) => s + x, 0) / testReacts.length;
    if (tests < 2 && reaction < 2) continue;
    // Walk the role in time: from the first swing point, each close beyond the zone flips it.
    let role: Role = m[0].kind === "low" ? "support" : "resistance";
    let prevRole: Role | null = null;
    let brokenIdx: number | null = null;
    let prevBrokenIdx: number | null = null;
    let flips = 0;
    let s = m[0].i + 1;
    for (;;) {
      const down = role === "support";
      const j = firstClose(r, s, t, down ? lower - ZONE.breakAtr * a : upper + ZONE.breakAtr * a, down);
      if (j < 0) break;
      prevRole = role;
      role = down ? "resistance" : "support";
      prevBrokenIdx = brokenIdx;
      brokenIdx = j;
      flips++;
      s = j + 1;
    }
    if (flips >= 3) continue; // chopped through repeatedly: invalidated as a level
    const firstReaction = testReacts[0];
    const lastReaction = testReacts[testReacts.length - 1];
    const status: ZoneStatus = brokenIdx !== null ? "broken" : tests >= 3 && lastReaction < 0.5 * firstReaction ? "weakened" : "active";
    out.push({
      id: `${m[0].kind === "low" ? "S" : "R"}-${m[0].t}`,
      lower,
      upper,
      centre,
      tests,
      touches: m.length,
      reaction: Math.round(reaction * 100) / 100,
      firstReaction,
      lastReaction,
      firstAt: m[0].t,
      lastTestAt: last.t,
      lastTestIdx: last.i,
      role,
      prevRole,
      status,
      brokenIdx,
      brokenAt: brokenIdx === null ? null : bars[brokenIdx].t,
      prevBrokenIdx,
      flips,
      strength: Math.round(((tests * Math.min(3, reaction)) / (1 + (t - last.i) / 100)) * 100) / 100,
    });
  }
  // Only the nearest zones on each side (plus any the price is inside): no wall of overlapping levels.
  const above = out.filter((z) => z.lower > c).sort((x, y) => x.lower - y.lower).slice(0, ZONE.maxEachSide);
  const below = out.filter((z) => z.upper < c).sort((x, y) => y.upper - x.upper).slice(0, ZONE.maxEachSide);
  const inside = out.filter((z) => z.lower <= c && z.upper >= c);
  return [...below.reverse(), ...inside, ...above];
}
