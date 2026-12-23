// D. Resistance breakout -> CALL (d = 1) and C. support breakdown -> PUT (d = -1), one detector for both. A zone
// tested at least twice and graded above WEAK. WATCH: price presses it with at least two signs of pressure
// (higher lows under resistance / lower highs over support, range compression, closes leaning its way, weaker
// reactions from the zone) -- touching is never enough. EARLY: a decisive close beyond it (0.1 ATR, strong body,
// close in its outer 30% -- no need for an oversized candle), or two closes beyond. CANDIDATE: the break holds
// 3 candles (failed reclaim) and continues past the break candle, or a retest of the broken edge turns away.

import type { Series } from "../radar/series";
import type { Zone } from "../radar/zones";
import { lastSwings } from "../radar/series";
import type { ZoneGrade } from "./grade";
import { SETUP, best, decisive, make, roleAt, shape, worst, type Check, type Setup, type SetupFamily } from "./kit";

const RANK = { WATCH: 1, EARLY: 2, CANDIDATE: 3, EXTENDED: 3 } as const;

function one(s: Series, t: number, z: Zone, g: ZoneGrade, zones: Zone[], d: 1 | -1): Setup | null {
  const a = s.atr[t];
  const b = s.bars;
  const c = b[t].c;
  const from = d === 1 ? "resistance" : "support";
  const far = d === 1 ? z.upper : z.lower;
  const near = d === 1 ? z.lower : z.upper;
  const family: SetupFamily = d === 1 ? "resistanceBreakout" : "supportBreakdown";
  const word = d === 1 ? "resistance" : "support";
  const vol = (i: number) => (s.relVol[i] === null || s.relVol[i] === undefined ? null : (s.relVol[i] as number) >= 1.3);
  // The break: the first close beyond the edge (by 0.1 ATR) in the last retestBars candles, after a close inside.
  let k = -1;
  for (let i = Math.max(1, t - SETUP.retestBars); i <= t; i++) {
    if (d * (b[i].c - far) >= SETUP.breakAtr * a && d * (b[i - 1].c - far) < SETUP.breakAtr * a) {
      k = i;
      break;
    }
  }
  // Only a break of a zone that really stood against the move just before it counts.
  if (k >= 0 && roleAt(z, k - 1) !== from) return null;
  if (k >= 0) {
    // A close back inside by 0.25 ATR after the break: it failed (the failed-break detector takes over).
    const back = d === 1 ? s.r.c.min(k, t) : s.r.c.max(k, t);
    if (d * (back - far) < -0.25 * a) return null;
    const strong = decisive(s, k, far, d, a);
    const two = k < t && d * (b[k + 1].c - far) >= SETUP.breakAtr * a;
    const conf = strong ? k : two ? k + 1 : -1;
    const checks: Check[] = [
      { label: `${word} tested ${z.tests}×`, ok: z.tests >= 3 },
      { label: `${g.grade.toLowerCase()} zone`, ok: g.grade === "STRONG" },
      { label: "decisive close beyond", ok: strong },
      { label: "volume expansion", ok: vol(k) },
    ];
    if (conf < 0) {
      if (t - k >= SETUP.window) return null;
      return make(s, t, { family, dir: d, stage: "WATCH", idx: k, zone: z, grade: g, trigger: far + d * SETUP.breakAtr * a, invalidation: near, zones, checks: [...checks, { label: "break held", ok: null }, { label: "continuation or retest", ok: false }], note: `Closed ${d === 1 ? "above" : "below"} the ${word} without a strong candle — waits for a second close or a decisive one.` });
    }
    const held = conf + SETUP.holdBars <= t && d * ((d === 1 ? s.r.c.min(conf, conf + SETUP.holdBars) : s.r.c.max(conf, conf + SETUP.holdBars)) - far) >= 0;
    // Continuation: once the break has held, a close beyond everything since the break candle.
    let fc = -1;
    if (held) {
      for (let f = conf + SETUP.holdBars; f <= Math.min(t, conf + SETUP.window + SETUP.holdBars); f++) {
        if (d * (b[f].c - best(s, k, f - 1, d)) > 0) {
          fc = f;
          break;
        }
      }
    }
    // Retest: the first return to the broken edge, then a candle turning away from it within 6 candles.
    let fr = -1;
    let q0 = -1;
    for (let q = conf + 1; q <= Math.min(t, k + SETUP.retestBars) && q0 < 0; q++) {
      if (!(d === 1 ? b[q].l <= far + SETUP.retestAtr * a : b[q].h >= far - SETUP.retestAtr * a)) continue;
      q0 = q;
      for (let f = q; f <= Math.min(t, q + 6); f++) {
        const x = shape(s, f, d);
        if (d * (b[f].c - (d === 1 ? b[f - 1].h : b[f - 1].l)) > 0 || (x.body > 0 && x.wick >= SETUP.wick && x.loc >= 0.6)) {
          fr = f;
          break;
        }
      }
    }
    // The earliest confirmation wins, so its levels never change on later candles.
    const done = { checks: [...checks, { label: "break held", ok: true }, { label: "continuation or retest", ok: true }], zone: z, grade: g, zones, family, dir: d };
    if (fc >= 0 && (fr < 0 || fc <= fr)) return make(s, t, { ...done, stage: "CANDIDATE", idx: fc, trigger: best(s, k, fc - 1, d), invalidation: far - d * 0.25 * a, note: `${d === 1 ? "Breakout" : "Breakdown"} held ${SETUP.holdBars} candles without a reclaim and continued past the break candle. Trade-ready on the chart — not a validated call.` });
    if (fr >= 0) {
      const inval = worst(s, q0, fr, d);
      if (d * (c - inval) <= 0) return null;
      const prev = d === 1 ? b[fr - 1].h : b[fr - 1].l;
      return make(s, t, { ...done, stage: "CANDIDATE", idx: fr, trigger: d * (b[fr].c - prev) > 0 ? prev : b[fr].c, invalidation: inval, note: `Retest of the broken ${word} held and a candle turned ${d === 1 ? "up" : "down"} from it. Trade-ready on the chart — not a validated call.` });
    }
    return make(s, t, { family, dir: d, stage: "EARLY", idx: conf, zone: z, grade: g, trigger: best(s, k, t, d), invalidation: far - d * 0.25 * a, zones, checks: [...checks, { label: "break held", ok: held ? true : null }, { label: "continuation or retest", ok: false }], note: `${strong ? "Decisive close" : "Two closes"} ${d === 1 ? "above" : "below"} a ${word} tested ${z.tests}× — EARLY. Trade-ready after it holds ${SETUP.holdBars} candles and continues, or retests and turns.` });
  }
  // No break yet: pressure on the zone (not on one that only just flipped into this role).
  if (z.role !== from || (z.brokenIdx !== null && t - z.brokenIdx <= SETUP.recentBreak)) return null;
  if ((d * (near - c)) / a > SETUP.nearAtr || d * (c - far) > SETUP.breakAtr * a) return null;
  // Just pierced and closed back inside within the window: the zone defended itself -- no pressure watch.
  if (d * (best(s, Math.max(0, t - SETUP.window + 1), t, d) - far) >= SETUP.sweepAtr * a) return null;
  const { highs, lows } = lastSwings(s, t);
  const squeeze = d === 1 ? lows.length === 2 && lows[1] > lows[0] : highs.length === 2 && highs[1] < highs[0];
  const quiet = s.atr20[t] > 0 && s.atr5[t] / s.atr20[t] <= 0.85;
  let lean = 0;
  for (let i = t - 5; i <= t; i++) if (shape(s, i, d).loc >= 0.5) lean++;
  const weaker = z.tests >= 2 && z.lastReaction < z.firstReaction;
  const signs = [squeeze, quiet, lean >= 4, weaker].filter(Boolean).length;
  if (signs < 2) return null;
  const why = [squeeze ? (d === 1 ? "higher lows" : "lower highs") : "", quiet ? "range compressing" : "", lean >= 4 ? `closes leaning ${d === 1 ? "up" : "down"}` : "", weaker ? "weaker reactions from the zone" : ""].filter(Boolean).join(", ");
  return make(s, t, { family, dir: d, stage: "WATCH", idx: t, zone: z, grade: g, trigger: far + d * SETUP.breakAtr * a, invalidation: worst(s, t - 5, t, d), zones, checks: [{ label: `${word} tested ${z.tests}×`, ok: z.tests >= 3 }, { label: `${g.grade.toLowerCase()} zone`, ok: g.grade === "STRONG" }, { label: d === 1 ? "higher lows" : "lower highs", ok: squeeze }, { label: "compression", ok: quiet }, { label: "closes leaning its way", ok: lean >= 4 }, { label: "weaker reactions", ok: weaker }], note: `Pressing a ${word} tested ${z.tests}× — ${why}. Not broken: no entry.` });
}

export function breakSetup(s: Series, t: number, zones: Zone[], grades: Map<string, ZoneGrade>, d: 1 | -1): Setup | null {
  const from = d === 1 ? "resistance" : "support";
  let pick: Setup | null = null;
  for (const z of zones) {
    const g = grades.get(z.id);
    if (!g || z.tests < 2 || g.grade === "WEAK") continue;
    // The zone stood against the move before the break: still `from`, or flipped from it recently.
    const flipped = z.prevRole === from && z.role !== from && z.brokenIdx !== null && t - z.brokenIdx <= SETUP.retestBars + 1;
    if (z.role !== from && !flipped) continue;
    const x = one(s, t, z, g, zones, d);
    if (x && (!pick || RANK[x.stage] > RANK[pick.stage] || (RANK[x.stage] === RANK[pick.stage] && Math.abs(x.price - (d === 1 ? x.zone.upper : x.zone.lower)) < Math.abs(pick.price - (d === 1 ? pick.zone.upper : pick.zone.lower))))) pick = x;
  }
  return pick;
}
