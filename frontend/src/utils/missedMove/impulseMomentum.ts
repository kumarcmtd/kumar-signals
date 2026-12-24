// Detector 2: EARLY IMPULSE (bullish, and its bearish mirror) -- fast moves that start with no base or consolidation.
// One episode = one impulse candle f: a displacement of 1.5 ATR or more (the ATR known before it), body >= 60%,
// close in its outer 25%, closing beyond the extreme of the 3 candles before it (local structure broken), and NOT
// the tail of a move that already ran 2.5 ATR its way in the 10 candles before (a late spike). One per burst: no
// other impulse its way in the 6 candles before.
//   EARLY at f -- seen when it happens; an impulse has no forming (WATCH) stage.
//   CONFIRMED: a close beyond the impulse candle's extreme within 3 candles, with no close back past its midpoint
//   first. A temporary spike gives the move back: a close past the midpoint before follow-through, a close back
//   past the impulse candle's open at any time, or no follow-through in 3 candles ends it.

import { atrBefore, trendAt, type Series } from "../radar/series";
import { best, buildSetup, closedThrough, displacement, extendedAt, MM, roomAhead, shape, volumeUp, worst, type Check, type MoveSetup } from "./kit";
import { zonesOf, type LevelsAt } from "./levels";

export function isImpulse(s: Series, f: number, d: 1 | -1): boolean {
  if (f < 12 || !displacement(s, f, d, MM.impulseRange, MM.impulseBody) || shape(s, f, d).loc < 0.75) return false;
  const c = s.bars[f].c;
  return d * (c - best(s, f - 3, f - 1, d)) > 0 && (d * (s.bars[f - 1].c - worst(s, f - 10, f - 1, d))) / atrBefore(s, f) <= 2.5;
}

export function impulse(s: Series, t: number, lv: LevelsAt, d: 1 | -1): MoveSetup[] {
  const out: MoveSetup[] = [];
  const family = d === 1 ? "bullImpulse" : "bearImpulse";
  const zonesNow = zonesOf(lv(t));
  for (let f = Math.max(13, t - MM.followBars - MM.showBars); f <= t; f++) {
    if (!isImpulse(s, f, d)) continue;
    let burst = false;
    for (let k = f - 6; k < f && !burst; k++) burst = isImpulse(s, k, d);
    if (burst) continue;
    const b = s.bars[f];
    const ext = d === 1 ? b.h : b.l;
    const mid = (b.h + b.l) / 2;
    let conf: number | null = null;
    let dead = false;
    for (let q = f + 1; q <= t && !dead; q++) {
      const c = s.bars[q].c;
      if (d * (c - b.o) < 0) dead = true;
      else if (conf === null) {
        if (d * (c - mid) < 0 || (d * (c - ext) <= 0 && q - f >= MM.followBars)) dead = true;
        else if (d * (c - ext) > 0) conf = q;
      }
    }
    if (dead || (conf !== null && (t - conf > MM.showBars || closedThrough(s, conf, t, ext, d, MM.holdAtr)))) continue;
    const a = atrBefore(s, f);
    const v3 = (d * (b.c - s.bars[f - 3].c)) / a;
    const vPrev = (d * (s.bars[f - 3].c - s.bars[f - 6].c)) / a;
    const cleared = zonesOf(lv(f - 1)).some((z) => (d === 1 ? z.upper > b.o && z.upper < b.c : z.lower < b.o && z.lower > b.c));
    const room = roomAhead(zonesNow, s.bars[t].c, d, s.atr[t]);
    const counter = trendAt(s, f) === (d === 1 ? "down" : "up");
    const evidence: Check[] = [
      { label: `range ${(shape(s, f, d).range / a).toFixed(1)} ATR`, ok: true },
      { label: `closed near its ${d === 1 ? "high" : "low"}`, ok: true },
      { label: "broke the last 3 candles", ok: true },
      { label: "momentum increasing", ok: v3 >= 1 && v3 > vPrev },
      { label: `cleared a ${d === 1 ? "resistance" : "support"}`, ok: cleared },
      { label: `room to the next ${d === 1 ? "resistance" : "support"}`, ok: room === null || room >= MM.spaceAtr },
      { label: "follow-through", ok: conf !== null },
      { label: "volume above normal", ok: volumeUp(s, f) },
    ];
    const against: string[] = [];
    if (conf === null) against.push(`A spike until it follows through: it needs a close ${d === 1 ? "above" : "below"} ${ext.toFixed(2)} within 3 candles.`);
    if (counter) against.push(`Against its own timeframe's ${d === 1 ? "downtrend" : "uptrend"}.`);
    if (room !== null && room < MM.spaceAtr) against.push(`Only ${room} ATR to the next ${d === 1 ? "resistance" : "support"}.`);
    const x = conf !== null ? extendedAt(s, t, conf, ext, d) : null;
    const note = x ? "Confirmed, then moved too far — do not chase." : conf !== null ? `A ${d === 1 ? "bullish" : "bearish"} impulse that followed through — confirmed, an observation, not a signal.` : `A sudden ${d === 1 ? "bullish" : "bearish"} displacement candle — early. A spike unless it follows through.`;
    out.push(buildSetup(s, t, { family, key: `${family}|${b.t}`, idx: { WATCH: null, EARLY: f, CONFIRMED: conf, EXTENDED: x?.idx ?? null }, why: x?.why ?? null, zone: null, confirm: ext, invalidation: b.o, zones: zonesNow, evidence, against, note }));
  }
  return out;
}
