// E. Failed breakdown -> CALL (d = 1) and F. failed breakout -> PUT (d = -1), one detector for both. A graded
// (not weak) zone is pierced -- a wick 0.15 ATR beyond it (liquidity sweep) or a close beyond it -- and price
// comes back. WATCH: the attempt is beyond the zone but not yet reclaimed (within 0.5 ATR). EARLY: a close back
// inside within 4 candles, with the close in the candle's upper (lower) half: the push has lost momentum.
// CANDIDATE: the sweep extreme holds and a later candle (or a wide displacement candle) closes beyond the minor
// swing high (low) around the attempt. Calling it "trapped sellers/buyers" is an interpretation, not order flow.

import type { Series } from "../radar/series";
import type { Zone } from "../radar/zones";
import { isDisplacement } from "../radar/momentum";
import type { ZoneGrade } from "./grade";
import { SETUP, best, low, make, roleAt, shape, worst, type Check, type Setup } from "./kit";

const RANK = { WATCH: 1, EARLY: 2, CANDIDATE: 3, EXTENDED: 3 } as const;

function one(s: Series, t: number, z: Zone, g: ZoneGrade, zones: Zone[], d: 1 | -1): Setup | null {
  const a = s.atr[t];
  const b = s.bars;
  const c = b[t].c;
  const far = d === 1 ? z.lower : z.upper;
  const family = d === 1 ? "failedBreakdown" : "failedBreakout";
  const word = d === 1 ? "support" : "resistance";
  // The attempt: the first candle in the window to pierce the zone's far edge.
  let gi = -1;
  for (let i = Math.max(1, t - SETUP.window + 1); i <= t; i++) {
    if (d * (far - low(s, i, d)) >= SETUP.sweepAtr * a || d * (b[i].c - far) < 0) {
      gi = i;
      break;
    }
  }
  // The zone must have stood on its side just before the attempt (not a level that only flipped into it).
  if (gi < 0 || z.lastTestIdx >= gi || roleAt(z, gi - 1) !== (d === 1 ? "support" : "resistance")) return null;
  // The reclaim: a close back inside within 4 candles, the close in the candle's favourable half.
  let f = -1;
  for (let i = gi; i <= Math.min(t, gi + SETUP.reclaimBars); i++) {
    if (d * (b[i].c - far) >= 0 && shape(s, i, d).loc >= 0.5) {
      f = i;
      break;
    }
  }
  const checks: Check[] = [
    { label: `${g.grade.toLowerCase()} ${word}`, ok: g.grade === "STRONG" },
    { label: d === 1 ? "swept below it" : "swept above it", ok: d * (far - worst(s, gi, t, d)) >= SETUP.sweepAtr * a },
  ];
  if (f < 0) {
    // Watch only a weak attempt (a wick, or a close in the attempt candle's own weak half): a decisive break is the breakdown detector's.
    const weakTry = d * (b[gi].c - far) >= 0 || shape(s, gi, d === 1 ? -1 : 1).loc < 0.5;
    if (!weakTry || t - gi > 2 || d * (far - c) > 0.5 * a || d * (c - far) >= 0) return null;
    return make(s, t, { family, dir: d, stage: "WATCH", idx: t, zone: z, grade: g, trigger: far, invalidation: worst(s, gi, t, d), zones, checks: [...checks, { label: "reclaimed", ok: false }, { label: "minor swing broken", ok: false }], note: `Price is ${d === 1 ? "below" : "above"} a ${g.grade.toLowerCase()} ${word}, not yet back inside. A close back inside would make it a failed ${d === 1 ? "breakdown" : "breakout"}; staying out makes it a real one.` });
  }
  const sweep = worst(s, gi, f, d);
  // A new extreme beyond the sweep after the reclaim ends it.
  if (f < t && d * (worst(s, f + 1, t, d) - sweep) <= 0) return null;
  // The minor swing high (low) is everything since the attempt began.
  for (let h = f; h <= t; h++) {
    if (h === f && !isDisplacement(s, f, d)) continue;
    const minor = h > gi ? best(s, gi, h - 1, d) : best(s, Math.max(0, gi - 1), gi - 1, d);
    if (d * (b[h].c - minor) > 0) return make(s, t, { family, dir: d, stage: "CANDIDATE", idx: h, zone: z, grade: g, trigger: minor, invalidation: sweep, zones, checks: [...checks, { label: "reclaimed", ok: true }, { label: "minor swing broken", ok: true }], note: `The ${d === 1 ? "break below" : "break above"} a ${g.grade.toLowerCase()} ${word} reversed within ${f - gi + 1} candle${f > gi ? "s" : ""} and price closed beyond the minor swing — possibly trapped ${d === 1 ? "sellers" : "buyers"} (an interpretation). Confirmed structure — an observation, not a signal.` });
  }
  return make(s, t, { family, dir: d, stage: "EARLY", idx: f, zone: z, grade: g, trigger: best(s, gi, t, d), invalidation: sweep, zones, checks: [...checks, { label: "reclaimed", ok: true }, { label: "minor swing broken", ok: false }], note: `Back inside the ${word} ${f - gi} candle${f - gi === 1 ? "" : "s"} after piercing it — EARLY. It confirms on a close beyond the confirmation level with the sweep ${d === 1 ? "low" : "high"} intact.` });
}

export function failedBreak(s: Series, t: number, zones: Zone[], grades: Map<string, ZoneGrade>, d: 1 | -1): Setup | null {
  const role = d === 1 ? "support" : "resistance";
  let pick: Setup | null = null;
  for (const z of zones) {
    const g = grades.get(z.id);
    // Still on its side, or flipped by this very attempt (a close 0.25 ATR beyond it inside the window).
    const flippedNow = z.prevRole === role && z.role !== role && z.brokenIdx !== null && t - z.brokenIdx < SETUP.window;
    if (!g || g.grade === "WEAK" || (z.role !== role && !flippedNow)) continue;
    const x = one(s, t, z, g, zones, d);
    if (x && (!pick || RANK[x.stage] > RANK[pick.stage])) pick = x;
  }
  return pick;
}
