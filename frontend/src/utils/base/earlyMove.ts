// B. Early bullish rally and D. early bearish breakdown. Neither needs a big move before it.
// B: a short consolidation (8 candles within 2.5 ATR) and a decisive close above its high. CONFIRMED on that very
//    candle when 4 of 5 independent pieces of evidence agree -- support holding under the range or higher lows in
//    it, bullish candles strengthening, momentum improving, volume (only where volume exists) and room to the next
//    resistance; otherwise EARLY, CONFIRMED on a close above the breakout candle's high within 3 candles.
//    WATCH: a tight range, price in its upper third, support holding and bullish candles strengthening.
// D: compression sitting ON a support zone tested at least twice, and a decisive close below it. CONFIRMED on that
//    candle with 4 of 5 (lower highs, repeated pressure on the support, bearish candles strengthening, volume,
//    room to the next support); otherwise EARLY, CONFIRMED on follow-through (a close below the breakdown
//    candle's low within 3 candles) or a failed retest. WATCH: compression on the support with 2 of 3 signs.
// A close back inside the range by 0.25 ATR ends the setup. B: a range holding an upside break that has not failed
// is a pause after a move, not a fresh base, so it cannot trigger again (a slow climb would otherwise trigger every
// few candles). D: a support gets at most one trigger per 9 candles. Each stage is judged at the candle that
// completes it, with the zones known before that candle -- never by where the look-back window happens to start.

import { atrBefore, type Series } from "../radar/series";
import type { Zone } from "../radar/zones";
import { best, shape } from "../structure/kit";
import { BASE, decisive, make, spaceOf, type BaseSetup, type Evidence, type Levels, type LevelsAt } from "./kit";

const N = BASE.consBars;
export const tight = (s: Series, i0: number, i1: number) => i0 >= 0 && s.atr20[i1] > 0 && s.r.h.max(i0, i1) - s.r.l.min(i0, i1) <= BASE.consRange * s.atr20[i1];
/** Candle f closes decisively beyond the tight range of the 8 candles before it, in direction d. */
export const rangeBreak = (s: Series, f: number, d: 1 | -1) => f > N && tight(s, f - N, f - 1) && decisive(s, f, best(s, f - N, f - 1, d), d, atrBefore(s, f));
/** The range break at k is still holding at candle j (no close back inside by 0.25 ATR). */
const held = (s: Series, k: number, j: number, d: 1 | -1) => {
  const lvl = best(s, k - N, k - 1, d) - d * BASE.holdAtr * atrBefore(s, k);
  return d * ((d === 1 ? s.r.c.min(k, j) : s.r.c.max(k, j)) - lvl) >= 0;
};
/** No range break in direction d inside [i0, i1] that was still holding at i1. */
const fresh = (s: Series, i0: number, i1: number, d: 1 | -1) => {
  for (let k = i0; k <= i1; k++) if (rangeBreak(s, k, d) && held(s, k, i1, d)) return false;
  return true;
};
/** Average share of the candle body in direction d over [i, j] (candles against d count 0). */
const strength = (s: Series, i: number, j: number, d: 1 | -1) => {
  let sum = 0;
  for (let k = i; k <= j; k++) sum += Math.max(0, shape(s, k, d).body);
  return sum / (j - i + 1);
};
const count = (s: Series, i: number, j: number, d: 1 | -1) => {
  let n = 0;
  for (let k = i; k <= j; k++) if (d * (s.bars[k].c - s.bars[k].o) > 0) n++;
  return n;
};
const stronger = (s: Series, i0: number, i1: number, d: 1 | -1) => strength(s, i1 - 3, i1, d) > strength(s, i0, i0 + 3, d) || count(s, i1 - 4, i1, d) >= 3;
/** Volume at least 1.3x the same time of day; null when the feed has no volume (never guessed). */
const volume = (s: Series, i: number) => (s.relVol[i] === null || s.relVol[i] === undefined ? null : (s.relVol[i] as number) >= 1.3);
const room = (s: Series, i: number, zones: Zone[], d: 1 | -1) => {
  const sp = spaceOf(s, i, zones, d, s.bars[i].c);
  return sp === null || sp >= BASE.spaceAtr;
};
/** The first candle in (f, min(t, f + 3)] closing beyond the trigger candle's extreme (follow-through), or -1. */
const followThrough = (s: Series, f: number, t: number, d: 1 | -1) => {
  const ext = d === 1 ? s.bars[f].h : s.bars[f].l;
  for (let q = f + 1; q <= Math.min(t, f + 3); q++) if (d * (s.bars[q].c - ext) > 0) return q;
  return -1;
};

function rallyFacts(s: Series, i0: number, i1: number, at: number, L: Levels, a: number) {
  const consLow = s.r.l.min(i0, i1);
  const hl = s.r.l.min(i1 - 3, i1) > s.r.l.min(i0, i0 + 3);
  const below = L.zones.some((z) => z.role === "support" && (L.grades.get(z.id)?.grade ?? "WEAK") !== "WEAK" && z.upper <= consLow + 0.1 * a && consLow - z.upper <= BASE.nearAtr * a);
  const v = (s.bars[at].c - s.bars[at - 3].c) / a;
  const vPrev = (s.bars[at - 3].c - s.bars[at - 6].c) / a;
  return { hl, support: hl || below, stronger: stronger(s, i0, i1, 1), momentum: v >= 0.8 && v - vPrev >= 0.3, volume: volume(s, at), space: room(s, at, L.zones, 1) };
}
type RallyFacts = ReturnType<typeof rallyFacts>;
const rallyEvidence = (f: RallyFacts, broke: boolean): Evidence[] => [
  { label: f.hl ? "higher lows" : "support holding", ok: f.support },
  { label: "bullish candles strengthening", ok: f.stronger },
  { label: "momentum improving", ok: f.momentum },
  { label: f.volume === null ? "volume n/a" : "volume rising", ok: f.volume },
  { label: "room to resistance", ok: f.space },
  { label: "closed above the range", ok: broke },
];

export function earlyRally(s: Series, t: number, lv: LevelsAt): BaseSetup[] {
  const b = s.bars;
  if (t < N + 8 || !(s.atr[t] > 0)) return [];
  const zonesNow = lv(t).zones;
  for (let f = Math.max(N + 8, t - BASE.window + 1); f <= t; f++) {
    const i0 = f - N;
    const i1 = f - 1;
    if (!rangeBreak(s, f, 1) || !fresh(s, i0, i1, 1) || !held(s, f, t, 1)) continue;
    const af = atrBefore(s, f);
    const fx = rallyFacts(s, i0, i1, f, lv(f - 1), af);
    const n = [fx.support, fx.stronger, fx.momentum, fx.volume === true, fx.space].filter(Boolean).length;
    const base = { family: "earlyRally" as const, anchor: `cons-${b[i0].t}`, zone: null, grade: null, confirm: s.r.h.max(i0, i1), invalidation: s.r.l.min(i0, i1), zones: zonesNow, evidence: rallyEvidence(fx, true) };
    if (n >= BASE.evidenceNow) return [make(s, t, { ...base, stage: "CONFIRMED", idx: f, note: `A decisive close above a tight range with ${n} of 5 pieces of evidence — confirmed on the breakout candle. An observation, not a signal.` })];
    const q = followThrough(s, f, t, 1);
    if (q > 0) return [make(s, t, { ...base, stage: "CONFIRMED", idx: q, note: `Broke above a tight range (${n} of 5) and closed above the breakout candle's high ${q - f} candle${q - f > 1 ? "s" : ""} later. An observation, not a signal.` })];
    return [make(s, t, { ...base, stage: "EARLY", idx: f, note: `A decisive close above a tight range with ${n} of 5 pieces of evidence — early. It confirms on a close above the breakout candle's high within 3 candles.` })];
  }
  const i0 = t - N + 1;
  if (!tight(s, i0, t) || !fresh(s, i0, t, 1)) return [];
  const hi = s.r.h.max(i0, t);
  const lo = s.r.l.min(i0, t);
  if (b[t].c < lo + (2 / 3) * (hi - lo)) return [];
  const fx = rallyFacts(s, i0, t, t, lv(t), s.atr[t]);
  if (!(fx.support && fx.stronger)) return [];
  // One forming range at a time: a stable anchor while it lasts (the window slides, the watch does not restart).
  return [make(s, t, { family: "earlyRally", stage: "WATCH", anchor: "range", idx: t, zone: null, grade: null, confirm: hi, invalidation: lo, zones: zonesNow, evidence: rallyEvidence(fx, false), note: "A tight range with support holding and bullish candles strengthening, price in its upper third. Watching for a decisive close above it." })];
}

/** Support zones (tested twice, not weak) that the range [i0, i1] is compressing on, the highest first. */
function supportsUnder(s: Series, L: Levels, i0: number, i1: number, a: number): Zone[] {
  const lo = s.r.l.min(i0, i1);
  return L.zones
    .filter((z) => z.role === "support" && z.tests >= 2 && (L.grades.get(z.id)?.grade ?? "WEAK") !== "WEAK" && lo >= z.lower - 0.1 * a && lo - z.upper <= 0.5 * a)
    .sort((p, q) => q.upper - p.upper);
}

function breakdownFacts(s: Series, z: Zone, i0: number, i1: number, at: number, L: Levels, a: number) {
  let pressure = 0;
  for (let k = i0; k <= i1; k++) if (s.bars[k].l - z.upper <= BASE.touchAtr * a) pressure++;
  return { lowerHighs: s.r.h.max(i1 - 3, i1) < s.r.h.max(i0, i0 + 3), pressure: pressure >= 2, stronger: stronger(s, i0, i1, -1), volume: volume(s, at), space: room(s, at, L.zones.filter((q) => q.id !== z.id), -1) };
}
type DownFacts = ReturnType<typeof breakdownFacts>;
const downEvidence = (z: Zone, f: DownFacts, broke: boolean): Evidence[] => [
  { label: `support tested ${z.tests}×`, ok: true },
  { label: "lower highs", ok: f.lowerHighs },
  { label: "repeated pressure on support", ok: f.pressure },
  { label: "bearish candles strengthening", ok: f.stronger },
  { label: f.volume === null ? "volume n/a" : "volume rising", ok: f.volume },
  { label: "room to the next support", ok: f.space },
  { label: "closed below the support", ok: broke },
];

/** A decisive close below support z (or the low of the tight range above it) out of a tight range, at candle f. */
function rawDown(s: Series, f: number, z: Zone): boolean {
  const i0 = f - N;
  return i0 >= 0 && tight(s, i0, f - 1) && decisive(s, f, Math.min(z.lower, s.r.l.min(i0, f - 1)), -1, atrBefore(s, f));
}
/** Any such break of z in [i, j]: a support gets at most one trigger per 9 candles, so no window holds two. */
const downIn = (s: Series, i: number, j: number, z: Zone) => {
  for (let k = i; k <= j; k++) if (rawDown(s, k, z)) return true;
  return false;
};

export function earlyBreakdown(s: Series, t: number, lv: LevelsAt): BaseSetup[] {
  const b = s.bars;
  if (t < N + 20 || !(s.atr[t] > 0)) return [];
  const zonesNow = lv(t).zones;
  const out: BaseSetup[] = [];
  const seen = new Set<string>();
  for (let f = t - BASE.window + 1; f <= t; f++) {
    const i0 = f - N;
    const i1 = f - 1;
    if (!tight(s, i0, i1)) continue;
    const af = atrBefore(s, f);
    const L = lv(f - 1);
    // One support per breakdown candle (the highest one it broke), judged on its own and keyed by its candle.
    const z = supportsUnder(s, L, i0, i1, af).find((q) => decisive(s, f, Math.min(q.lower, s.r.l.min(i0, i1)), -1, af));
    if (!z) continue;
    seen.add(z.id);
    const level = Math.min(z.lower, s.r.l.min(i0, i1));
    // Only the first break of this support in 9 candles; back above the level by 0.25 ATR means it failed.
    if (downIn(s, f - 8, f - 1, z) || s.r.c.max(f, t) > level + BASE.holdAtr * af) continue;
    const fx = breakdownFacts(s, z, i0, i1, f, L, af);
    const n = [fx.lowerHighs, fx.pressure, fx.stronger, fx.volume === true, fx.space].filter(Boolean).length;
    const base = { family: "earlyBreakdown" as const, anchor: `${z.id}@${b[f].t}`, zone: z, grade: L.grades.get(z.id) ?? null, confirm: level, invalidation: s.r.h.max(i0, i1), zones: zonesNow, evidence: downEvidence(z, fx, true) };
    if (n >= BASE.evidenceNow) {
      out.push(make(s, t, { ...base, stage: "CONFIRMED", idx: f, note: `Compression on a support broke down with ${n} of 5 pieces of evidence — confirmed on the breakdown candle. An observation, not a signal.` }));
      continue;
    }
    let q = followThrough(s, f, t, -1);
    for (let r = f + 1; r <= Math.min(t, f + 6, q > 0 ? q - 1 : t); r++) {
      if (b[r].h >= level - BASE.touchAtr * af && b[r].c < level && b[r].c < b[r].o) {
        q = r;
        break;
      }
    }
    if (q > 0) out.push(make(s, t, { ...base, stage: "CONFIRMED", idx: q, note: "Broke below a support it had been pressing, then followed through or failed a retest from below. An observation, not a signal." }));
    else out.push(make(s, t, { ...base, stage: "EARLY", idx: f, note: `A decisive close below a support it was compressing on (${n} of 5) — early. It confirms on a close below the breakdown candle's low within 3 candles or a failed retest.` }));
  }
  // WATCH: compression on a support, with no break of it in the last 8 candles.
  const i0 = t - N + 1;
  if (!tight(s, i0, t)) return out;
  const L = lv(t);
  for (const z of supportsUnder(s, L, i0, t, s.atr[t])) {
    if (seen.has(z.id) || b[t].c < z.lower || downIn(s, t - BASE.window + 1, t, z)) continue;
    const fx = breakdownFacts(s, z, i0, t, t, L, s.atr[t]);
    if ([fx.lowerHighs, fx.pressure, fx.stronger].filter(Boolean).length < 2) continue;
    out.push(make(s, t, { family: "earlyBreakdown", stage: "WATCH", anchor: z.id, idx: t, zone: z, grade: L.grades.get(z.id) ?? null, confirm: Math.min(z.lower, s.r.l.min(i0, t)), invalidation: s.r.h.max(i0, t), zones: zonesNow, evidence: downEvidence(z, fx, false), note: "Compression sitting on a support with lower highs, repeated pressure or strengthening selling. Watching for a decisive close below it." }));
    break;
  }
  return out;
}
