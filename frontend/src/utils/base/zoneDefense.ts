// A. Strong support base (accumulation) -> bullish (d = 1) and C. strong resistance rejection -> bearish (d = -1),
// one detector for both. A STRONG zone tested at least twice, price holding at it (the base never closes 0.25 ATR
// through it). Signs over the 12 candles of the base: repeated rejection of prices beyond the zone (wicks, failed
// attempts through it), narrowing ranges, higher lows (lower highs), momentum against it fading. WATCH: the base
// is forming (2+ signs) -- BEFORE any breakout. EARLY: a displacement candle away from the base. CONFIRMED: a
// decisive close beyond the base's range with 3+ signs, on that candle. No big move before it is required.
// The zone is taken as it was known just BEFORE the base began: the base's own quiet re-tests would otherwise mark
// it down ("weaker rebounds") and hide every real base. Each stage is judged at the candle that completes it.

import { atrBefore, type Series } from "../radar/series";
import type { Zone } from "../radar/zones";
import type { ZoneGrade } from "../structure/grade";
import { low, shape, worst } from "../structure/kit";
import { BASE, backInside, decisive, edge, make, type BaseSetup, type Evidence, type Levels, type LevelsAt } from "./kit";

interface Signs {
  rej: number;
  narrowing: boolean;
  structure: boolean;
  fading: boolean;
  n: number;
}

/** Accumulation (d = 1) or distribution (d = -1) signs over candles [i0, i1] at zone z. */
export function signsAt(s: Series, i0: number, i1: number, z: Zone, d: 1 | -1, a: number): Signs {
  const nearEdge = d === 1 ? z.upper : z.lower;
  const farEdge = d === 1 ? z.lower : z.upper;
  let rej = 0;
  for (let i = i0; i <= i1; i++) {
    const touched = d * (low(s, i, d) - nearEdge) <= BASE.touchAtr * a;
    const failedTry = d * (farEdge - low(s, i, d)) >= 0.1 * a && d * (s.bars[i].c - farEdge) >= 0;
    if ((touched && shape(s, i, d).wick >= BASE.wick) || failedTry) rej++;
  }
  const half = Math.floor((i1 - i0 + 1) / 2);
  const avgRange = (i: number, j: number) => {
    let sum = 0;
    for (let k = i; k <= j; k++) sum += s.bars[k].h - s.bars[k].l;
    return sum / (j - i + 1);
  };
  const narrowing = (s.atr20[i1] > 0 && s.atr5[i1] / s.atr20[i1] <= 0.85) || avgRange(i1 - half + 1, i1) < 0.8 * avgRange(i0, i0 + half - 1);
  const structure = d * (worst(s, i1 - 3, i1, d) - worst(s, i1 - 7, i1 - 4, d)) > 0;
  const against = (i: number, j: number) => {
    let sum = 0;
    let n = 0;
    for (let k = i; k <= j; k++) {
      const b = shape(s, k, d).body;
      if (b < 0) {
        sum -= b;
        n++;
      }
    }
    return n ? sum / n : 0;
  };
  const recent = against(i1 - 5, i1);
  const fading = recent === 0 || recent < against(i1 - 11, i1 - 6);
  return { rej, narrowing, structure, fading, n: [rej >= 2, narrowing, structure, fading].filter(Boolean).length };
}

function evidence(sg: Signs, z: Zone, d: 1 | -1, disp: boolean | null, broke: boolean | null): Evidence[] {
  return [
    { label: `strong ${d === 1 ? "support" : "resistance"} tested ${z.tests}×`, ok: true },
    { label: `repeated rejection (${sg.rej})`, ok: sg.rej >= 2 },
    { label: "ranges narrowing", ok: sg.narrowing },
    { label: d === 1 ? "higher lows" : "lower highs", ok: sg.structure },
    { label: d === 1 ? "selling fading" : "buying fading", ok: sg.fading },
    { label: "displacement", ok: disp },
    { label: "closed beyond the base", ok: broke },
  ];
}

/** STRONG zones on the setup's side at candle i, tested twice, not broken in the last 40 candles. */
function eligible(L: Levels, i: number, d: 1 | -1): { z: Zone; g: ZoneGrade }[] {
  const role = d === 1 ? "support" : "resistance";
  const out: { z: Zone; g: ZoneGrade }[] = [];
  for (const z of L.zones) {
    const g = L.grades.get(z.id);
    if (g && g.grade === "STRONG" && z.tests >= 2 && z.role === role && !(z.brokenIdx !== null && i - z.brokenIdx <= BASE.recentBreak)) out.push({ z, g });
  }
  return out;
}

const nearOf = (z: Zone, d: 1 | -1) => (d === 1 ? z.upper : z.lower);
const farOf = (z: Zone, d: 1 | -1) => (d === 1 ? z.lower : z.upper);
/** The base [i0, i1] is tight (3 ATR) and sits at the zone: its extreme within 1.5 ATR of it, never closing 0.25 ATR through it. */
function atBase(s: Series, i0: number, i1: number, z: Zone, d: 1 | -1, a: number): boolean {
  const closes = d === 1 ? s.r.c.min(i0, i1) : s.r.c.max(i0, i1);
  const tight = s.atr20[i1] > 0 && s.r.h.max(i0, i1) - s.r.l.min(i0, i1) <= BASE.baseRange * s.atr20[i1];
  return tight && d * (worst(s, i0, i1, d) - nearOf(z, d)) <= BASE.nearAtr * a && d * (closes - farOf(z, d)) >= -BASE.holdAtr * a;
}
const invalOf = (s: Series, z: Zone, i0: number, i1: number, d: 1 | -1) => (d === 1 ? Math.min(z.lower, worst(s, i0, i1, d)) : Math.max(z.upper, worst(s, i0, i1, d)));
/** A close beyond the invalidation level in [i, j]: the setup failed. */
const failed = (s: Series, i: number, j: number, inval: number, d: 1 | -1) => i <= j && d * ((d === 1 ? s.r.c.min(i, j) : s.r.c.max(i, j)) - inval) < 0;

/** A decisive close beyond the edge of a tight base sitting at zone z, at candle f (judged on candles to f). */
function rawBreak(s: Series, f: number, z: Zone, d: 1 | -1): boolean {
  const i0 = f - BASE.baseBars;
  const af = atrBefore(s, f);
  return i0 > 0 && atBase(s, i0, f - 1, z, d, af) && decisive(s, f, edge(s, i0, f - 1, d), d, af);
}
/** Any such break in [i, j]: a zone gets at most one trigger per 9 candles, so no window holds two. */
const brokeIn = (s: Series, i: number, j: number, z: Zone, d: 1 | -1) => {
  for (let k = i; k <= j; k++) if (rawBreak(s, k, z, d)) return true;
  return false;
};

export function zoneDefense(s: Series, t: number, lv: LevelsAt, d: 1 | -1): BaseSetup[] {
  const w = BASE.baseBars;
  const b = s.bars;
  if (t < 2 * w + 20 || !(s.atr[t] > 0)) return [];
  const family = d === 1 ? "supportBase" : "resistanceRejection";
  const word = d === 1 ? "support" : "resistance";
  const up = d === 1 ? "above" : "below";
  const zonesNow = lv(t).zones;
  const out: BaseSetup[] = [];
  const seen = new Set<string>();
  // A break of the base in the window decides the zone: CONFIRMED when it is the first in 9 candles and came with
  // 3+ signs; otherwise nothing (a breakout without those signs is the early-rally detector's -- and no stale WATCH).
  // Each break is judged on its own (keyed by its candle), so whether it shows never depends on where the window starts.
  for (let f = t - BASE.window + 1; f <= t; f++) {
    const i0 = f - w;
    for (const { z, g } of eligible(lv(i0 - 1), i0 - 1, d)) {
      if (!rawBreak(s, f, z, d)) continue;
      seen.add(z.id);
      const af = atrBefore(s, f);
      const sg = signsAt(s, i0, f - 1, z, d, af);
      const inval = invalOf(s, z, i0, f, d);
      const top = edge(s, i0, f - 1, d);
      if (sg.n < 3 || brokeIn(s, f - 8, f - 1, z, d) || failed(s, f, t, inval, d) || backInside(s, f, t, top, d)) continue;
      out.push(make(s, t, { family, stage: "CONFIRMED", anchor: `${z.id}@${b[f].t}`, idx: f, zone: z, grade: g, confirm: top, invalidation: inval, zones: zonesNow, evidence: evidence(sg, z, d, null, true), note: `${d === 1 ? "Accumulation" : "Distribution"} at a strong ${word} broke out: a decisive close ${up} the base after ${sg.n} of 4 signs. An observation, not a signal.` }));
    }
  }
  // EARLY: the earliest displacement candle away from a base in the last 3 candles (no break of it in the 8 before).
  for (let k = t - 2; k <= t; k++) {
    const ak = atrBefore(s, k);
    const sh = shape(s, k, d);
    if (!(sh.body >= BASE.dispBody && sh.loc >= BASE.closeLoc && b[k].h - b[k].l >= BASE.dispRange * ak)) continue;
    const i0 = k - w;
    for (const { z, g } of eligible(lv(i0 - 1), i0 - 1, d)) {
      if (seen.has(z.id) || !atBase(s, i0, k - 1, z, d, ak) || d * (low(s, k, d) - nearOf(z, d)) > 1.0 * ak) continue;
      const sg = signsAt(s, i0, k - 1, z, d, ak);
      if (sg.n < 2 || brokeIn(s, k - 8, k, z, d)) continue;
      seen.add(z.id);
      const inval = invalOf(s, z, i0, k, d);
      if (failed(s, k, t, inval, d)) continue;
      out.push(make(s, t, { family, stage: "EARLY", anchor: z.id, idx: k, zone: z, grade: g, confirm: edge(s, i0, k - 1, d), invalidation: inval, zones: zonesNow, evidence: evidence(sg, z, d, true, false), note: `A wide candle ${d === 1 ? "up" : "down"} from a base at a strong ${word} (${sg.n} of 4 signs): early evidence. It confirms on a decisive close ${up} the base.` }));
    }
  }
  // WATCH: a base forming at the zone now, before any breakout (none in the last 8 candles).
  const a = s.atr[t];
  const i0 = t - w + 1;
  for (const { z, g } of eligible(lv(i0 - 1), i0 - 1, d)) {
    if (seen.has(z.id) || !atBase(s, i0, t, z, d, a) || brokeIn(s, t - BASE.window + 1, t, z, d)) continue;
    const sg = signsAt(s, i0, t, z, d, a);
    if (sg.n < 2) continue;
    out.push(make(s, t, { family, stage: "WATCH", anchor: z.id, idx: t, zone: z, grade: g, confirm: edge(s, i0, t, d), invalidation: invalOf(s, z, i0, t, d), zones: zonesNow, evidence: evidence(sg, z, d, false, false), note: `A base is forming at a strong ${word} tested ${z.tests}× — ${sg.n} of 4 ${d === 1 ? "accumulation" : "distribution"} signs, no big prior move needed. Watching for a decisive close ${up} the base.` }));
  }
  return out;
}
