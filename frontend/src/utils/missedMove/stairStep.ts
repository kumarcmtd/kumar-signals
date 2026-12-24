// Detector 3: STAIR-STEP RALLY (and its mirror, the stair-step decline) -- gradual trends with no big breakout
// candle. Built from CONFIRMED swing points only (each usable 3 candles after it formed). One reading per trend
// leg: the leg is keyed by the swing low where its chain of higher lows began, and its stages come from its first
// step, so later steps of the same leg never make a second reading.
//   WATCH:     a higher low has just been confirmed, after a first step of 1 ATR or more and a shallow pullback
//              (<= 61.8% of that step).
//   EARLY:     a continuation candle off that higher low while price is still within 1.5 ATR of it.
//   CONFIRMED: a close above the high between the two lows -- a higher high, no big candle needed.
//   Ends: a close below the higher low (the structure broke), 24 candles without confirming, or 8 after it.

import { atrBefore, trendAt, type Series } from "../radar/series";
import type { Pivot } from "../radar/pivots";
import { best, buildSetup, closedThrough, extendedAt, MM, roomAhead, shape, volumeUp, type Check, type MoveSetup } from "./kit";
import { zonesOf, type LevelsAt } from "./levels";

/** The last `n` swing points of a kind known at candle t (a pivot at i is known at i + 3), oldest first. */
export function recentPivots(s: Series, t: number, kind: "high" | "low", n: number): Pivot[] {
  let lo = 0;
  let hi = s.piv.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (s.piv[mid].known <= t) lo = mid + 1;
    else hi = mid;
  }
  const out: Pivot[] = [];
  for (let k = lo - 1; k >= 0 && out.length < n; k--) if (s.piv[k].kind === kind) out.unshift(s.piv[k]);
  return out;
}

/** The largest single-candle advance in d over (i, j] as a share of the whole advance from the low at i. */
function biggestStep(s: Series, i: number, j: number, from: number, d: 1 | -1): number {
  const run = d * (best(s, i, j, d) - from);
  if (!(run > 0)) return 1;
  let big = 0;
  for (let q = i + 1; q <= j; q++) big = Math.max(big, d * (s.bars[q].c - s.bars[q - 1].c));
  return big / run;
}

export function stairStep(s: Series, t: number, lv: LevelsAt, d: 1 | -1): MoveSetup[] {
  const family = d === 1 ? "stairUp" : "stairDown";
  const steps = recentPivots(s, t, d === 1 ? "low" : "high", 12);
  if (steps.length < 2) return [];
  // The chain of higher lows (lower highs) ending at the latest one, and the low it began from.
  let o = steps.length - 1;
  while (o > 0 && d * (steps[o].price - steps[o - 1].price) > 0) o--;
  if (o >= steps.length - 1) return [];
  const origin = steps[o];
  const hl = steps[o + 1];
  const watch = hl.known;
  if (watch < t - MM.episodeBars - MM.showBars) return [];
  const a = atrBefore(s, watch);
  // The first step's high (between the two lows) is the level a higher high must close beyond.
  const h1 = best(s, origin.i, hl.i, d);
  const leg = d * (h1 - origin.price);
  if (!(a > 0) || leg < MM.legAtr * a || d * (hl.price - origin.price) < MM.stepAtr * a) return [];
  const depth = (d * (h1 - hl.price)) / leg;
  if (!(depth <= 0.618)) return [];
  const b = s.bars;
  let early: number | null = null;
  let conf: number | null = null;
  for (let k = watch; k <= t; k++) {
    if (d * (b[k].c - hl.price) < 0) return [];
    if (conf !== null) continue;
    const sh = shape(s, k, d);
    if (early === null && sh.body >= 0.5 && sh.loc >= 0.6 && d * (b[k].c - hl.price) <= 1.5 * atrBefore(s, k)) early = k;
    if (d * (b[k].c - h1) > 0) {
      conf = k;
      early ??= k;
    }
    if (conf === null && k - watch >= MM.episodeBars - 1) return [];
  }
  if (conf !== null && (t - conf > MM.showBars || closedThrough(s, conf, t, h1, d, MM.holdAtr))) return [];
  const zonesNow = zonesOf(lv(t));
  const k = conf ?? early ?? t;
  const room = roomAhead(zonesNow, b[t].c, d, s.atr[t]);
  const gradual = biggestStep(s, origin.i, k, origin.price, d) <= 0.35;
  const counter = trendAt(s, watch) === (d === 1 ? "down" : "up");
  const evidence: Check[] = [
    { label: d === 1 ? "higher low" : "lower high", ok: true },
    { label: `shallow pullback (${Math.round(depth * 100)}% of the step)`, ok: depth <= 0.5 },
    { label: `${d === 1 ? "bullish" : "bearish"} continuation candle`, ok: early !== null },
    { label: "momentum sustained (6 candles)", ok: k >= 6 && d * (b[k].c - b[k - 6].c) > 0 },
    { label: "gradual — no single candle did most of it", ok: gradual },
    { label: d === 1 ? "higher high (closed above the last high)" : "lower low (closed below the last low)", ok: conf !== null },
    { label: `room to the next ${d === 1 ? "resistance" : "support"}`, ok: room === null || room >= MM.spaceAtr },
    { label: "volume above normal", ok: volumeUp(s, k) },
  ];
  const against: string[] = [];
  if (depth > 0.5) against.push(`A deep pullback (${Math.round(depth * 100)}% of the first step).`);
  if (counter) against.push(`The last swings still point ${d === 1 ? "down" : "up"} — this may only be a pause in that trend.`);
  if (room !== null && room < MM.spaceAtr) against.push(`Only ${room} ATR to the next ${d === 1 ? "resistance" : "support"}.`);
  const x = conf !== null ? extendedAt(s, t, conf, h1, d) : null;
  const low = d === 1 ? "higher low" : "lower high";
  const note = x
    ? "Confirmed, then moved too far — do not chase."
    : conf !== null
      ? `A ${d === 1 ? "higher high after a higher low" : "lower low after a lower high"} — the stair-step trend is confirmed. An observation, not a signal.`
      : early !== null
        ? `Continuing off a ${low} — early. It confirms on a close ${d === 1 ? "above" : "below"} ${h1.toFixed(2)}.`
        : `A ${low} has formed after a shallow pullback. Watching for the next step.`;
  return [buildSetup(s, t, { family, key: `${family}|${origin.t}`, idx: { WATCH: watch, EARLY: early, CONFIRMED: conf, EXTENDED: x?.idx ?? null }, why: x?.why ?? null, zone: null, confirm: h1, invalidation: hl.price, zones: zonesNow, evidence, against, note })];
}
