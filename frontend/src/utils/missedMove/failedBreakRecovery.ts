// Detector 6: FAILED BREAKDOWN RECOVERY (bullish) and its mirror, the FAILED BREAKOUT REVERSAL (bearish). One
// episode = one visit to a level known before the visit (tested twice, not weak), in which price went through its
// far edge -- a close through it or a sweep of 0.25 ATR or more -- and then came back.
//   WATCH:     the break attempt (watching whether it holds or fails).
//   EARLY:     a reclaim within 4 candles of the attempt: a close back past the far edge by 0.25 ATR (where the
//              fast-break reading of the same level ends), closing in the upper 40% of its range (lower 40% for
//              the bearish mirror).
//   CONFIRMED: a close beyond everything made since the attempt (body >= 50%), with the attempt's extreme intact.
//   Ends: a new extreme beyond the attempt's (the break resumed), no reclaim in 4 candles, a close back through the
//   far edge by 0.25 ATR, no confirmation within 24 candles of the attempt or before a new visit to the same level,
//   or 8 candles after confirming.
// It reports what price did. It never claims who was trapped, or why.

import { atrBefore, trendAt, type Series } from "../radar/series";
import { best, buildSetup, closedThrough, extendedAt, MM, roomAhead, shape, volumeUp, worst, type Check, type MoveSetup } from "./kit";
import { nextVisit, visits, zonesOf, type LevelsAt, type Visit } from "./levels";

export function failedBreak(s: Series, t: number, lv: LevelsAt, d: 1 | -1): MoveSetup[] {
  const out: MoveSetup[] = [];
  const family = d === 1 ? "failedBreakdown" : "failedBreakout";
  const w = d === 1 ? { level: "support", thru: "below", back: "above", ext: "low" } : { level: "resistance", thru: "above", back: "below", ext: "high" };
  const zonesNow = zonesOf(lv(t));
  const vs = visits(s, t, lv, d === 1 ? "support" : "resistance", d, MM.nearAtr, t - 2 * MM.episodeBars - MM.showBars + 1);
  for (const v of vs) {
    const x = walk(s, t, v, d, nextVisit(vs, v));
    if (!x) continue;
    const z = v.level.zone;
    const b = s.bars;
    const k = x.conf ?? x.early ?? x.attempt;
    const confirm = x.conf !== null ? x.confLevel! : x.early !== null ? best(s, x.attempt, t, d) : v.far + d * MM.holdAtr * atrBefore(s, t);
    const inval = worst(s, x.attempt, t, d);
    const room = roomAhead(zonesNow, b[t].c, d, s.atr[t]);
    const counter = trendAt(s, x.attempt) === (d === 1 ? "down" : "up");
    const depth = (d * (v.far - inval)) / atrBefore(s, x.attempt);
    const evidence: Check[] = [
      { label: `${v.level.strength.toLowerCase()} ${w.level} tested ${z.tests}×`, ok: true },
      { label: `went ${w.thru} it (${x.closed ? "a close" : "a sweep"} ${depth.toFixed(1)} ATR through)`, ok: true },
      { label: `back ${w.back} the ${w.level}`, ok: x.early !== null },
      { label: "quick reclaim (within 2 candles)", ok: x.early !== null && x.early - x.attempt <= 2 },
      { label: `the break's ${w.ext} held`, ok: x.early !== null },
      { label: `closed ${w.back} everything since the break`, ok: x.conf !== null },
      { label: `room to the next ${d === 1 ? "resistance" : "support"}`, ok: room === null || room >= MM.spaceAtr },
      { label: "volume above normal", ok: volumeUp(s, k) },
    ];
    const against: string[] = [];
    if (counter) against.push(`Its own timeframe is trending ${d === 1 ? "down" : "up"} — a failed break inside a trend often resumes.`);
    if (room !== null && room < MM.spaceAtr) against.push(`Only ${room} ATR to the next ${d === 1 ? "resistance" : "support"}.`);
    if (x.early === null) against.push(`Still ${w.thru} the ${w.level}: it needs a close back ${w.back} ${confirm.toFixed(2)} within ${MM.reclaimBars} candles of the break.`);
    const note =
      x.ext !== null
        ? "Confirmed, then moved too far — do not chase."
        : x.conf !== null
          ? `The break ${w.thru} the ${w.level} failed and price closed ${w.back} everything since — confirmed, an observation, not a signal.`
          : x.early !== null
            ? `Back ${w.back} the ${w.level} after a break ${w.thru} it — early. It confirms on a close ${w.back} ${confirm.toFixed(2)}.`
            : `Price broke ${w.thru} a ${v.level.strength.toLowerCase()} ${w.level}. Watching whether the break fails.`;
    out.push(buildSetup(s, t, { family, key: `${family}|${z.id}|${b[v.e0].t}`, idx: { WATCH: x.attempt, EARLY: x.early, CONFIRMED: x.conf, EXTENDED: x.ext?.idx ?? null }, why: x.ext?.why ?? null, zone: { lower: z.lower, upper: z.upper, tests: z.tests, strength: v.level.strength }, confirm, invalidation: inval, zones: zonesNow, evidence, against, note }));
  }
  return out;
}

/** Walks the visit candle by candle, each judged on candles up to it. null = no attempt, resumed, failed, expired or superseded. */
function walk(s: Series, t: number, v: Visit, d: 1 | -1, next: number) {
  const b = s.bars;
  const lo = (k: number) => (d === 1 ? b[k].l : b[k].h);
  let attempt: number | null = null;
  let closed = false;
  let early: number | null = null;
  let conf: number | null = null;
  let confLevel: number | null = null;
  let held = 0;
  for (let k = v.e0; k <= t; k++) {
    const a = atrBefore(s, k);
    if (attempt === null) {
      if (k - v.e0 >= MM.episodeBars || k >= next) return null;
      const through = d * (b[k].c - v.far) < 0;
      if (!through && d * (v.far - lo(k)) < MM.sweepAtr * a) continue;
      attempt = k;
      closed = through;
    }
    const sh = shape(s, k, d);
    if (early === null) {
      if (k - attempt > MM.reclaimBars) return null;
      if (d * (b[k].c - v.far) >= MM.holdAtr * a && sh.loc >= 0.6) {
        early = k;
        held = worst(s, attempt, k, d);
      } else continue;
    } else if (conf === null) {
      // A new extreme beyond the break's, or a close back through the far edge: the recovery failed.
      if (d * (lo(k) - held) < 0 || d * (b[k].c - v.far) <= -MM.holdAtr * a) return null;
    } else {
      if (t - conf > MM.showBars) return null;
      continue;
    }
    if (k > attempt && d * (b[k].c - best(s, attempt, k - 1, d)) > 0 && sh.body >= 0.5) {
      conf = k;
      confLevel = best(s, attempt, k - 1, d);
    } else if (k - attempt >= MM.episodeBars - 1 || k + 1 >= next) return null;
  }
  if (attempt === null) return null;
  if (conf !== null && closedThrough(s, conf, t, confLevel!, d, MM.holdAtr)) return null;
  return { attempt, closed, early, conf, confLevel, ext: conf !== null ? extendedAt(s, t, conf, confLevel!, d) : null };
}
