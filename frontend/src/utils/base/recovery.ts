// E. Failed breakdown recovery -> bullish (d = 1) and F. failed resistance breakout -> bearish (d = -1), one
// detector for both. A support (resistance) zone known BEFORE the attempt, tested twice and not weak, is pierced:
// a close beyond its far edge, or a wick 0.25 ATR beyond it. WATCH: a weak attempt (not a decisive break -- that
// is the breakdown detector's) still beyond the zone, within 2 candles and 1 ATR. EARLY: back inside within 4
// candles, closing in the favourable 40% of that candle. CONFIRMED: a close beyond everything since the attempt
// began (the reclaim candle itself can do it) with the sweep extreme intact. A new extreme beyond the sweep after
// the reclaim ends it. "Trapped sellers/buyers" would be an interpretation, not order flow, so it is not claimed.

import { atrBefore, type Series } from "../radar/series";
import type { ZoneGrade } from "../structure/grade";
import { best, low, shape, worst } from "../structure/kit";
import { BASE, backInside, decisive, make, type BaseSetup, type Evidence, type LevelsAt } from "./kit";

const SWEEP = 0.25;
/** Candle k pierces the far edge (a close beyond it, or a wick 0.25 ATR beyond it); the candle before closed on the zone's side. */
const attempt = (s: Series, k: number, far: number, d: 1 | -1) => k > 0 && (d * (far - low(s, k, d)) >= SWEEP * atrBefore(s, k) || d * (s.bars[k].c - far) < 0) && d * (s.bars[k - 1].c - far) >= 0;

export function recovery(s: Series, t: number, lv: LevelsAt, d: 1 | -1): BaseSetup[] {
  const b = s.bars;
  if (t < 20 || !(s.atr[t] > 0)) return [];
  const family = d === 1 ? "breakdownRecovery" : "failedBreakout";
  const role = d === 1 ? "support" : "resistance";
  const word = d === 1 ? "support" : "resistance";
  const zonesNow = lv(t).zones;
  const out: BaseSetup[] = [];
  for (let gi = Math.max(2, t - BASE.window + 1); gi <= t; gi++) {
    const L = lv(gi - 1);
    const ag = atrBefore(s, gi);
    for (const z of L.zones) {
      const g: ZoneGrade | undefined = L.grades.get(z.id);
      if (!g || g.grade === "WEAK" || z.tests < 2 || z.role !== role) continue;
      const far = d === 1 ? z.lower : z.upper;
      if (!attempt(s, gi, far, d)) continue;
      // Each attempt is judged on its own and keyed by its candle; only the first on this zone in 9 candles counts.
      let again = false;
      for (let k = gi - 8; k < gi && !again; k++) again = attempt(s, k, far, d);
      if (again) continue;
      const ev = (reclaimed: boolean, swing: boolean): Evidence[] => [
        { label: `${g.grade.toLowerCase()} ${word} tested ${z.tests}×`, ok: g.grade === "STRONG" },
        { label: d === 1 ? "broke below it" : "broke above it", ok: true },
        { label: "back inside within 4 candles", ok: reclaimed },
        { label: "closed beyond the swing since the break", ok: swing },
      ];
      // The reclaim: a close back inside within 4 candles, in the favourable 40% of that candle.
      let f = -1;
      for (let i = gi; i <= Math.min(t, gi + BASE.reclaimBars); i++) {
        if (d * (b[i].c - far) >= 0 && shape(s, i, d).loc >= 0.6) {
          f = i;
          break;
        }
      }
      if (f < 0) {
        // Not back yet: watch only a weak attempt, while it is fresh and close.
        const c = b[t].c;
        if (decisive(s, gi, far, d === 1 ? -1 : 1, ag) || t - gi > 2 || d * (far - c) <= 0 || d * (far - c) > 1.0 * s.atr[t]) continue;
        out.push(make(s, t, { family, stage: "WATCH", anchor: z.id, idx: t, zone: z, grade: g, confirm: far, invalidation: worst(s, gi, t, d), zones: zonesNow, evidence: ev(false, false), note: `Price is ${d === 1 ? "below" : "above"} a ${word} it just pierced, not back inside yet. A close back inside would make it a failed ${d === 1 ? "breakdown" : "breakout"}; staying out makes the break real.` }));
        continue;
      }
      const sweep = worst(s, gi, f, d);
      // A new extreme beyond the sweep after the reclaim ends it.
      if (f < t && d * (worst(s, f + 1, t, d) - sweep) <= 0) continue;
      let h = -1;
      for (let k = f; k <= t; k++) {
        if (d * (b[k].c - best(s, gi - 1, k - 1, d)) > 0) {
          h = k;
          break;
        }
      }
      const minor = best(s, gi - 1, h > 0 ? h - 1 : t, d);
      // Back below the swing it closed beyond (by 0.25 ATR): the recovery failed.
      if (h > 0 && backInside(s, h, t, minor, d)) continue;
      if (h > 0) out.push(make(s, t, { family, stage: "CONFIRMED", anchor: `${z.id}@${b[gi].t}`, idx: h, zone: z, grade: g, confirm: minor, invalidation: sweep, zones: zonesNow, evidence: ev(true, true), note: `The break ${d === 1 ? "below" : "above"} a ${word} reversed within ${f - gi + 1} candle${f > gi ? "s" : ""} and price closed beyond everything since the break. Confirmed structure — an observation, not a signal.` }));
      else out.push(make(s, t, { family, stage: "EARLY", anchor: `${z.id}@${b[gi].t}`, idx: f, zone: z, grade: g, confirm: minor, invalidation: sweep, zones: zonesNow, evidence: ev(true, false), note: `Back inside the ${word} ${f - gi} candle${f - gi === 1 ? "" : "s"} after piercing it — early. It confirms on a close beyond the swing since the break, with the ${d === 1 ? "low" : "high"} of the break intact.` }));
    }
  }
  return out;
}
