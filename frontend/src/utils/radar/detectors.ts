// Opportunity Radar: the six structure detectors plus momentum, on ONE candle series at bar t (finished candles
// only). Each returns an OBSERVATION -- never a trade call. Stages: watch (early, nothing confirmed), confirmed,
// retest, extended (too far past the trigger to chase). Sizes are in ATRs; constants fixed before testing.

import { ZONE, type Zone } from "./zones";
import { lastSwings, type Series } from "./series";
import { expanding, isDisplacement, momentumAt } from "./momentum";

export const DETECT = {
  /** A zone counts as near within 1.5 ATR; "approaching" within 0.6 ATR; pressure under resistance within 1 ATR. */
  nearAtr: 1.5,
  watchAtr: 0.6,
  pressureAtr: 1.0,
  /** A defence or a break stays fresh for 8 candles. */
  window: 8,
  /** A rejection wick is at least 40% of its candle. */
  wick: 0.4,
  /** A retest comes back within 0.3 ATR of the broken edge, within 40 candles; the turn within 6 candles of it. */
  retestAtr: 0.3,
  retestBars: 40,
  turnBars: 6,
  /** A break reversed within 8 candles is a failed break. */
  failBars: 8,
  /** A breakout candle: range >= 1.2 ATR, strong body, close near its extreme. */
  breakRange: 1.2,
  /** MOVE EXTENDED – DO NOT CHASE: price ran 1 ATR past the confirming close, or the confirming candle itself
   *  closed 2.5 ATR past the trigger (entering after a huge candle is chasing). */
  extAfter: 1.0,
  extCandle: 2.5,
  /** A zone broken within this many candles belongs to the retest / failed-break detectors, not to the base or pressure ones. */
  recentBreak: 40,
  /** Relative volume (same time of day) that counts as evidence. */
  relVol: 1.3,
} as const;

export type RadarState =
  | "WATCHING SUPPORT"
  | "SUPPORT DEFENDED"
  | "BULLISH REVERSAL CONFIRMED"
  | "RESISTANCE PRESSURE"
  | "BREAKOUT CONFIRMED"
  | "BREAKOUT RETEST CONFIRMED"
  | "SUPPORT WEAKENING"
  | "BREAKDOWN CONFIRMED"
  | "BREAKDOWN RETEST CONFIRMED"
  | "FAILED BREAKOUT"
  | "FAILED BREAKDOWN"
  | "MOMENTUM ACTIVE"
  | "MOVE EXTENDED – DO NOT CHASE"
  | "INVALIDATED"
  | "NO QUALITY SETUP";
export type Family = "supportBase" | "breakout" | "breakoutRetest" | "breakdown" | "breakdownRetest" | "failedBreak" | "momentum";
export type Stage = "watch" | "confirmed" | "retest" | "extended";

export interface ZoneRef {
  id: string;
  lower: number;
  upper: number;
  centre: number;
  tests: number;
  reaction: number;
  status: string;
}
/** What supports the observation (each is shown with a tick or a cross; volume may be unavailable). */
export interface Evidence {
  structure: boolean;
  zone: boolean;
  displacement: boolean;
  expansion: boolean;
  volume: boolean | null;
  retest: boolean | null;
}
export interface Observation {
  family: Family;
  state: RadarState;
  stage: Stage;
  bias: "CE" | "PE" | null;
  tf: number;
  /** The candle that made it (confirmation candle for confirmed stages), its close time, and the price at t. */
  idx: number;
  at: number;
  price: number;
  zone: ZoneRef | null;
  trigger: number | null;
  invalidation: number | null;
  targets: [number, number, number] | null;
  extAtr: number | null;
  /** ATR(14) of its own timeframe at t (sizes on the card are in these). */
  atr: number;
  evidence: Evidence;
  note: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const ref = (z: Zone): ZoneRef => ({ id: z.id, lower: r2(z.lower), upper: r2(z.upper), centre: r2(z.centre), tests: z.tests, reaction: z.reaction, status: z.status });

/** T1-T3 at the next zones in the trade's direction (at least half a risk apart), else whole risks. */
export function targetsFor(dir: 1 | -1, trigger: number, inval: number, zones: Zone[], a: number): [number, number, number] {
  const R = Math.max(Math.abs(trigger - inval), 0.25 * a);
  const levels = zones.map((z) => (dir === 1 ? z.lower : z.upper)).filter((x) => dir * (x - trigger) >= 0.5 * R).sort((x, y) => dir * (x - y));
  const out: number[] = [];
  let prev = trigger;
  for (let k = 0; k < 3; k++) {
    const lv = levels.find((x) => dir * (x - prev) >= 0.5 * R);
    prev = lv ?? prev + dir * R;
    out.push(r2(prev));
  }
  return out as [number, number, number];
}

function evidenceFor(s: Series, t: number, idx: number, dir: 1 | -1, z: Zone | null, retest: boolean | null): Evidence {
  const { highs, lows } = lastSwings(s, t);
  const c = s.bars[t].c;
  const structure = dir === 1 ? (lows.length === 2 && lows[1] > lows[0]) || (highs.length > 0 && c > highs[highs.length - 1]) : (highs.length === 2 && highs[1] < highs[0]) || (lows.length > 0 && c < lows[lows.length - 1]);
  let displacement = false;
  for (let i = Math.max(1, idx - 2); i <= t; i++) if (isDisplacement(s, i, dir)) displacement = true;
  const rv = s.relVol[idx];
  return { structure, zone: !!z && z.tests >= 2 && z.reaction >= 1, displacement, expansion: expanding(s, t), volume: rv === null || rv === undefined ? null : rv >= DETECT.relVol, retest };
}

function make(s: Series, t: number, idx: number, family: Family, state: RadarState, stage: Stage, bias: "CE" | "PE", z: Zone | null, trigger: number | null, inval: number | null, zones: Zone[], note: string): Observation {
  const a = s.atr[t];
  const dir = bias === "CE" ? 1 : -1;
  const c = s.bars[t].c;
  const extAtr = trigger === null ? null : r2((dir * (c - trigger)) / a);
  const conf = s.bars[idx].c;
  const ran = (dir * (c - conf)) / a;
  const huge = trigger === null ? 0 : (dir * (conf - trigger)) / a;
  let st = state;
  let sg = stage;
  if ((stage === "confirmed" || stage === "retest") && (ran >= DETECT.extAfter || huge >= DETECT.extCandle)) {
    st = "MOVE EXTENDED – DO NOT CHASE";
    sg = "extended";
  }
  return {
    family,
    state: st,
    stage: sg,
    bias,
    tf: s.tf,
    idx,
    at: s.bars[idx].t + s.tf * 60_000,
    price: c,
    zone: z ? ref(z) : null,
    trigger: trigger === null ? null : r2(trigger),
    invalidation: inval === null ? null : r2(inval),
    targets: trigger !== null && inval !== null ? targetsFor(dir, trigger, inval, zones, a) : null,
    extAtr,
    atr: r2(a),
    evidence: evidenceFor(s, t, idx, dir, z, family.endsWith("Retest") ? true : null),
    note,
  };
}

/** 1. Support base / demand defence: test -> rejection or failed breakdown -> higher low -> close above the minor swing high. */
function supportBase(s: Series, t: number, zones: Zone[], a: number): Observation | null {
  const b = s.bars;
  const c = b[t].c;
  const S = zones
    .filter((z) => z.role === "support" && (z.tests >= 2 || z.prevRole === "resistance") && !(z.brokenIdx !== null && t - z.brokenIdx <= DETECT.recentBreak) && c - z.upper <= DETECT.nearAtr * a && c >= z.lower - ZONE.breakAtr * a)
    .sort((x, y) => y.upper - x.upper)[0];
  if (!S) return null;
  let d = -1;
  for (let k = t; k >= Math.max(1, t - DETECT.window + 1); k--) {
    const x = b[k];
    if (x.l > S.upper + 0.1 * a || x.c < S.lower) continue;
    const rng = x.h - x.l;
    const wick = rng > 0 ? (Math.min(x.o, x.c) - x.l) / rng : 0;
    if (wick >= DETECT.wick || x.c >= S.centre) {
      d = k;
      break;
    }
  }
  if (d < 0) return c - S.upper <= DETECT.watchAtr * a ? make(s, t, t, "supportBase", "WATCHING SUPPORT", "watch", "CE", S, null, null, zones, `At a support zone tested ${S.tests}×; no defence candle yet — touching support is not a buy.`) : null;
  if (s.r.c.min(d, t) < S.lower - ZONE.breakAtr * a) return null;
  const failed = b[d].l < S.lower - 0.1 * a;
  for (let f = d + 1; f <= t; f++) {
    const minorHigh = s.r.h.max(d, f - 1);
    if (b[f].c > minorHigh && s.r.l.min(d + 1, f) > b[d].l) {
      const inval = s.r.l.min(d, f) - 0.1 * a;
      if (c <= inval) return null;
      return make(s, t, f, "supportBase", "BULLISH REVERSAL CONFIRMED", "confirmed", "CE", S, minorHigh, inval, zones, `${failed ? "Failed breakdown reclaimed" : "Support defended"}, higher low, closed above the minor swing high.`);
    }
  }
  return make(s, t, d, "supportBase", "SUPPORT DEFENDED", "watch", "CE", S, null, null, zones, failed ? "Dipped below support and closed back inside (failed breakdown) — waiting for a higher low and a break of the minor high." : "Lower-wick rejection at support — waiting for a higher low and a break of the minor high.");
}

/** 2 and 4. Pressure under resistance / over support, then a confirmed break (strong candle or a second close beyond). */
function breakFamily(s: Series, t: number, zones: Zone[], a: number, dir: 1 | -1): Observation | null {
  const b = s.bars;
  const c = b[t].c;
  const from = dir === 1 ? "resistance" : "support";
  const fam = dir === 1 ? "breakout" : "breakdown";
  const bias = dir === 1 ? "CE" : "PE";
  for (const z of zones) {
    if (z.prevRole !== from || z.role === from || z.brokenIdx === null || t - z.brokenIdx >= DETECT.window) continue;
    const edge = dir === 1 ? z.upper : z.lower;
    if (dir * (c - edge) <= 0) continue;
    const f = z.brokenIdx;
    const strong = isDisplacement(s, f, dir, DETECT.breakRange);
    const follow = f < t && dir * (b[f + 1].c - (edge + dir * ZONE.breakAtr * a)) > 0;
    const inval = dir === 1 ? z.lower - ZONE.breakAtr * a : z.upper + ZONE.breakAtr * a;
    if (strong || follow) return make(s, t, strong ? f : f + 1, fam, dir === 1 ? "BREAKOUT CONFIRMED" : "BREAKDOWN CONFIRMED", "confirmed", bias, z, edge, inval, zones, `${strong ? "Strong" : "Two"} close${strong ? "" : "s"} ${dir === 1 ? "above resistance" : "below support"} tested ${z.tests}×.`);
    return make(s, t, f, fam, dir === 1 ? "RESISTANCE PRESSURE" : "SUPPORT WEAKENING", "watch", bias, z, null, null, zones, `Closed ${dir === 1 ? "above" : "below"} the zone without a strong candle — a weak break waits for follow-through.`);
  }
  const near = zones
    .filter((z) => z.role === from && (z.tests >= 2 || z.prevRole !== null) && !(z.brokenIdx !== null && t - z.brokenIdx <= DETECT.recentBreak) && (dir === 1 ? z.lower - c : c - z.upper) <= DETECT.pressureAtr * a)
    .sort((x, y) => (dir === 1 ? x.lower - y.lower : y.upper - x.upper))[0];
  if (!near) return null;
  const { highs, lows } = lastSwings(s, t);
  const squeeze = dir === 1 ? lows.length === 2 && lows[1] > lows[0] : highs.length === 2 && highs[1] < highs[0];
  const narrowing = s.atr20[t] > 0 && s.atr5[t] < 0.9 * s.atr20[t];
  if (dir === -1 && !squeeze && !(near.lastReaction < near.firstReaction)) return null;
  const why = [squeeze ? (dir === 1 ? "higher lows under it" : "lower highs above it") : "", narrowing ? "range narrowing" : "", dir === -1 && near.lastReaction < near.firstReaction ? "weaker rebounds" : ""].filter(Boolean).join(", ");
  return make(s, t, t, fam, dir === 1 ? "RESISTANCE PRESSURE" : "SUPPORT WEAKENING", "watch", bias, near, null, null, zones, `${dir === 1 ? "Pressing a resistance" : "Leaning on a support"} tested ${near.tests}×${why ? ` — ${why}` : ""}. Not confirmed.`);
}

/** 3 and 5. After a break: back to the broken edge, it holds, and a candle turns away from it. */
function retestFamily(s: Series, t: number, zones: Zone[], a: number, dir: 1 | -1): Observation | null {
  const b = s.bars;
  const c = b[t].c;
  const from = dir === 1 ? "resistance" : "support";
  for (const z of zones) {
    if (z.prevRole !== from || z.role === from || z.brokenIdx === null) continue;
    const f = z.brokenIdx;
    if (t - f > DETECT.retestBars || t <= f + 1) continue;
    const edge = dir === 1 ? z.upper : z.lower;
    let q = -1;
    for (let k = f + 1; k <= t; k++) if (dir === 1 ? b[k].l <= edge + DETECT.retestAtr * a : b[k].h >= edge - DETECT.retestAtr * a) {
      q = k;
      break;
    }
    if (q < 0) continue;
    for (let k = q; k <= Math.min(t, q + DETECT.turnBars); k++) {
      const x = b[k];
      const rng = x.h - x.l;
      const wick = rng > 0 ? (dir === 1 ? Math.min(x.o, x.c) - x.l : x.h - Math.max(x.o, x.c)) / rng : 0;
      const loc = rng > 0 ? (x.c - x.l) / rng : 0.5;
      const turn = dir === 1 ? x.c > b[k - 1].h || (x.c > x.o && wick >= DETECT.wick && loc >= 0.6) : x.c < b[k - 1].l || (x.c < x.o && wick >= DETECT.wick && loc <= 0.4);
      if (!turn) continue;
      const inval = dir === 1 ? s.r.l.min(q, k) - 0.1 * a : s.r.h.max(q, k) + 0.1 * a;
      if (dir * (c - inval) <= 0) return null;
      return make(s, t, k, dir === 1 ? "breakoutRetest" : "breakdownRetest", dir === 1 ? "BREAKOUT RETEST CONFIRMED" : "BREAKDOWN RETEST CONFIRMED", "retest", dir === 1 ? "CE" : "PE", z, x.c, inval, zones, `Came back to the broken ${dir === 1 ? "resistance" : "support"}, it held, and a candle turned ${dir === 1 ? "up" : "down"} from it.`);
    }
  }
  return null;
}

/** 6. A close beyond a zone, reversed through the other side within 8 candles, with a fresh confirmation. */
function failedBreak(s: Series, t: number, zones: Zone[], a: number): Observation | null {
  const b = s.bars;
  const c = b[t].c;
  for (const z of zones) {
    if (z.flips < 2 || z.brokenIdx === null || z.prevBrokenIdx === null) continue;
    const g = z.brokenIdx;
    const f = z.prevBrokenIdx;
    if (g - f > DETECT.failBars || t - g >= DETECT.window) continue;
    const down = z.prevRole === "support";
    if (down ? c >= z.lower : c <= z.upper) continue;
    const d: 1 | -1 = down ? -1 : 1;
    const edge = down ? z.lower : z.upper;
    const strong = isDisplacement(s, g, d, DETECT.breakRange);
    const follow = g < t && d * (b[g + 1].c - (edge + d * ZONE.breakAtr * a)) > 0;
    if (!strong && !follow) continue;
    const inval = down ? s.r.h.max(f, t) + 0.1 * a : s.r.l.min(f, t) - 0.1 * a;
    return make(s, t, strong ? g : g + 1, "failedBreak", down ? "FAILED BREAKOUT" : "FAILED BREAKDOWN", "confirmed", down ? "PE" : "CE", z, edge, inval, zones, `${down ? "A breakout above" : "A breakdown below"} the zone reversed within ${g - f} candles and closed back through it — possibly trapped ${down ? "buyers" : "sellers"} (an interpretation, not order-flow evidence).`);
  }
  return null;
}

/** Momentum without a zone: a displacement that breaks swing structure, or building closes. */
function momentumObs(s: Series, t: number, zones: Zone[], a: number): Observation | null {
  const m = momentumAt(s, t);
  if (!m.state || m.dir === 0 || m.state === "MOMENTUM EXHAUSTION") return null;
  const bias = m.dir === 1 ? "CE" : "PE";
  if (m.state === "MOVE TOO EXTENDED") return make(s, t, t, "momentum", "MOVE EXTENDED – DO NOT CHASE", "extended", bias, null, null, null, zones, `${m.extAtr.toFixed(1)} ATR from the move's start — too far to chase.`);
  if (m.state === "MOMENTUM BUILDING") return make(s, t, t, "momentum", "MOMENTUM ACTIVE", "watch", bias, null, null, null, zones, "Momentum building: three closes one way with expanding volatility — not yet a displacement.");
  const x = s.bars[m.idx!];
  return make(s, t, m.idx!, "momentum", "MOMENTUM ACTIVE", "confirmed", bias, null, m.dir === 1 ? x.h : x.l, m.dir === 1 ? x.l - 0.1 * a : x.h + 0.1 * a, zones, `${m.state.toLowerCase().replace(/^./, (ch) => ch.toUpperCase())} that broke the last swing ${m.dir === 1 ? "high" : "low"}.`);
}

/** Every observation on this series at bar t (zone-based first; momentum only where no zone setup points the same way). */
export function detectAll(s: Series, t: number, zones: Zone[]): Observation[] {
  const a = s.atr[t];
  if (!(a > 0) || t < 30) return [];
  const out = [supportBase(s, t, zones, a), breakFamily(s, t, zones, a, 1), breakFamily(s, t, zones, a, -1), retestFamily(s, t, zones, a, 1), retestFamily(s, t, zones, a, -1), failedBreak(s, t, zones, a)].filter((o): o is Observation => o !== null);
  const mo = momentumObs(s, t, zones, a);
  if (mo && !out.some((o) => o.bias === mo.bias && o.stage !== "watch")) out.push(mo);
  return out;
}

