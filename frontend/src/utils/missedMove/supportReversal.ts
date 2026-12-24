// Detector 1: STRONG SUPPORT REVERSAL (bullish), and the core it shares with detector 5 (resistanceRejection.ts).
// One episode = one visit to a support known before the visit (tested twice, not weak). No base or consolidation
// is required.
//   WATCH:     price is back at the support (the first candle of the visit).
//   EARLY:     the first independent evidence -- a rejection wick at the support, a failed attempt lower (a poke
//              under it that closed back above), or a bullish displacement candle from it.
//   CONFIRMED: a close above everything the visit has made so far (the local structure broken), with the support
//              intact. Against the trend on its own timeframe (lower highs and lows), it must ALSO close above the
//              last swing high -- a bounce inside a downtrend is not a reversal.
//   Ends: a close through the support's far edge or a 0.25 ATR sweep under it (the failed-break detector takes
//   that visit), a close back under the confirmation level, 24 candles without confirming, a new visit to the same
//   level before confirming (one episode per level at a time), or 8 candles after confirming.

import { atrBefore, lastSwings, trendAt, type Series } from "../radar/series";
import { buildSetup, best, closedThrough, displacement, extendedAt, MM, pressureFading, roomAhead, shape, volumeUp, worst, type Check, type MoveFamily, type MoveSetup } from "./kit";
import { nextVisit, visits, zonesOf, type LevelsAt, type Visit } from "./levels";

export function levelReversal(s: Series, t: number, lv: LevelsAt, d: 1 | -1, family: MoveFamily, words: { level: string; up: string; swing: string }): MoveSetup[] {
  const out: MoveSetup[] = [];
  const role = d === 1 ? "support" : "resistance";
  const zonesNow = zonesOf(lv(t));
  const vs = visits(s, t, lv, role, d, MM.nearAtr, t - MM.episodeBars - MM.showBars + 1);
  for (const v of vs) {
    const x = follow(s, t, v, d, nextVisit(vs, v));
    if (!x) continue;
    const z = v.level.zone;
    const counter = x.counter;
    const conf = x.conf;
    const confirm = conf !== null ? x.confLevel! : x.target;
    const inval = d === 1 ? Math.min(v.far, worst(s, v.e0, conf ?? t, d)) : Math.max(v.far, worst(s, v.e0, conf ?? t, d));
    const k = conf ?? x.early ?? t;
    const room = roomAhead(zonesNow, s.bars[t].c, d, s.atr[t]);
    const evidence: Check[] = [
      { label: `${v.level.strength.toLowerCase()} ${words.level} tested ${z.tests}×`, ok: true },
      { label: `rejection wick at the ${words.level}`, ok: x.wick },
      { label: `failed attempt ${d === 1 ? "lower" : "higher"}`, ok: x.poke },
      { label: `${d === 1 ? "selling" : "buying"} pressure fading`, ok: pressureFading(s, k, d) },
      { label: `no new ${d === 1 ? "low" : "high"} for 2 candles`, ok: k - v.e0 >= 2 && d * (worst(s, k - 1, k, d) - worst(s, v.e0, k - 2, d)) > 0 },
      { label: `${d === 1 ? "bullish" : "bearish"} displacement`, ok: x.disp },
      { label: `closed ${words.up} the visit's range`, ok: conf !== null },
      { label: "volume above normal", ok: volumeUp(s, k) },
    ];
    const against: string[] = [];
    if (counter) against.push(`Its own timeframe is trending ${d === 1 ? "down" : "up"}: it confirms only above the last swing ${words.swing}.`);
    if (room !== null && room < MM.spaceAtr) against.push(`Only ${room} ATR to the next ${d === 1 ? "resistance" : "support"}.`);
    if (volumeUp(s, k) === false && (s.relVol[k] ?? 1) < 0.8) against.push("Volume below normal.");
    const note =
      x.ext !== null ? `Confirmed, then moved too far — do not chase.` : conf !== null ? `Rejected the ${words.level} and closed ${words.up} the visit's range — confirmed structure, an observation, not a signal.` : x.early !== null ? `First evidence at the ${words.level} — early. It confirms on a close ${words.up} ${confirm.toFixed(2)}${counter ? " (the last swing, as it is against the trend)" : ""}.` : `Price is back at a ${v.level.strength.toLowerCase()} ${words.level}. Watching for a rejection.`;
    out.push(buildSetup(s, t, { family, key: `${family}|${z.id}|${s.bars[v.e0].t}`, idx: { WATCH: v.e0, EARLY: x.early, CONFIRMED: conf, EXTENDED: x.ext?.idx ?? null }, why: x.ext?.why ?? null, zone: { lower: z.lower, upper: z.upper, tests: z.tests, strength: v.level.strength }, confirm, invalidation: inval, zones: zonesNow, evidence, against, note }));
  }
  return out;
}

/** Walks the visit candle by candle (each judged only on candles up to it). null = broken, failed, expired or superseded. */
function follow(s: Series, t: number, v: Visit, d: 1 | -1, next: number) {
  const b = s.bars;
  const lo = (k: number) => (d === 1 ? b[k].l : b[k].h);
  const counter = trendAt(s, v.e0) === (d === 1 ? "down" : "up");
  let early: number | null = null;
  let conf: number | null = null;
  let confLevel: number | null = null;
  let wick = false;
  let poke = false;
  let disp = false;
  for (let k = v.e0; k <= t; k++) {
    const a = atrBefore(s, k);
    // Through the far edge (any close, or a 0.25 ATR sweep): no longer a defence of the level.
    if (d * (b[k].c - v.far) < 0 || d * (v.far - lo(k)) >= MM.sweepAtr * a) return null;
    if (conf === null) {
      const sh = shape(s, k, d);
      const w = d * (lo(k) - v.near) <= MM.touchAtr * a && sh.wick >= MM.wick && sh.loc >= 0.5;
      const p = d * (v.far - lo(k)) > 0;
      const dsp = displacement(s, k, d) && d * (lo(k) - v.near) <= 1.0 * a;
      if (early === null && (w || p || dsp)) early = k;
      wick ||= w;
      poke ||= p;
      disp ||= dsp;
      if (early !== null && k > v.e0) {
        let level = best(s, v.e0, k - 1, d);
        if (counter) {
          const sw = lastSwings(s, k);
          const last = d === 1 ? sw.highs[sw.highs.length - 1] : sw.lows[sw.lows.length - 1];
          if (last !== undefined) level = d === 1 ? Math.max(level, last) : Math.min(level, last);
        }
        if (d * (b[k].c - level) > 0 && sh.body >= 0.5 && sh.loc >= 0.6) {
          conf = k;
          confLevel = level;
        }
      }
      if (conf === null && (k - v.e0 >= MM.episodeBars - 1 || k + 1 >= next)) return null;
    } else if (t - conf > MM.showBars) return null;
  }
  if (conf !== null && closedThrough(s, conf, t, confLevel!, d, MM.holdAtr)) return null;
  // The level a close must clear to confirm, as of now.
  let target = best(s, v.e0, t, d);
  if (counter) {
    const sw = lastSwings(s, t);
    const last = d === 1 ? sw.highs[sw.highs.length - 1] : sw.lows[sw.lows.length - 1];
    if (last !== undefined) target = d === 1 ? Math.max(target, last) : Math.min(target, last);
  }
  return { early, conf, confLevel, wick, poke, disp, counter, target, ext: conf !== null ? extendedAt(s, t, conf, confLevel!, d) : null };
}

export const supportReversal = (s: Series, t: number, lv: LevelsAt) => levelReversal(s, t, lv, 1, "supportReversal", { level: "support", up: "above", swing: "high" });
