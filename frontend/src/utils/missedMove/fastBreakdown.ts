// Detector 4: FAST SUPPORT BREAKDOWN (bearish), and its mirror the FAST RESISTANCE BREAKOUT -- a level that gives
// way with no base or compression first (no 8-candle squeeze needed). One episode = one visit to a support known
// before the visit (tested twice, not weak): price came within 1 ATR of it after 3 candles further away.
//   WATCH:     pressure on the support -- a fast approach (2 ATR in the 6 candles into the first touch), or a
//              second touch after a weak bounce (less than 1 ATR off it).
//   EARLY:     a decisive close through its far edge (0.1 ATR through, body >= 50%, close in its outer 30%).
//   CONFIRMED: on that same candle when it is a displacement (1.2 ATR, body >= 55%) and 4 of the 6 checks agree;
//              otherwise follow-through (a close beyond the break candle within 3 candles) or a failed retest
//              (price moved away, came back to the broken edge within 6 candles and closed away from it again).
//   Ends: a close back through the far edge by 0.25 ATR (the failed-break detector takes that visit), no break in
//   24 candles of the visit or before a new visit to the same level, no confirmation in 6 candles of the break, or
//   8 candles after confirming.

import { atrBefore, trendAt, type Series } from "../radar/series";
import { buildSetup, closedThrough, decisive, displacement, extendedAt, MM, roomAhead, shape, volumeUp, type Check, type MoveSetup } from "./kit";
import { nextVisit, visits, zonesOf, type LevelsAt, type Visit } from "./levels";

export function fastBreak(s: Series, t: number, lv: LevelsAt, d: 1 | -1): MoveSetup[] {
  const out: MoveSetup[] = [];
  const family = d === -1 ? "fastBreakdown" : "fastBreakout";
  const w = d === -1 ? { level: "support", thru: "below" } : { level: "resistance", thru: "above" };
  const zonesNow = zonesOf(lv(t));
  const vs = visits(s, t, lv, d === -1 ? "support" : "resistance", d === -1 ? 1 : -1, MM.breakProx, t - MM.episodeBars - MM.retestBars - MM.showBars + 1);
  for (const v of vs) {
    const x = walk(s, t, lv, v, d, nextVisit(vs, v));
    // Nothing to show until there is pressure on the level (WATCH) or a break (EARLY).
    if (!x || (x.watch === null && x.brk === null)) continue;
    const z = v.level.zone;
    const b = s.bars;
    const k = x.conf ?? x.brk ?? t;
    const extreme = x.brk !== null ? (d === 1 ? b[x.brk].h : b[x.brk].l) : null;
    // WATCH: a decisive close through the far edge is next; EARLY: follow-through beyond the break candle.
    const confirm = x.brk === null ? v.far + d * MM.breakAtr * atrBefore(s, t) : x.conf === null || x.how === "follow" ? extreme! : v.far;
    const inval = x.brk === null ? (d === -1 ? s.r.h.max(v.e0, t) : s.r.l.min(v.e0, t)) : v.far - d * MM.holdAtr * atrBefore(s, x.brk);
    const room = roomAhead(zonesNow, b[t].c, d, s.atr[t]);
    const evidence: Check[] = [
      { label: `${v.level.strength.toLowerCase()} ${w.level} tested ${z.tests}×`, ok: true },
      { label: "fast approach (2 ATR in 6 candles)", ok: x.fast },
      { label: `pressure — repeated touches, weak ${d === -1 ? "bounces" : "pullbacks"}`, ok: x.pressure },
      { label: `decisive close ${w.thru} the ${w.level}`, ok: x.brk !== null },
      { label: "displacement candle on the break", ok: x.disp },
      { label: `own timeframe trending ${d === -1 ? "down" : "up"}`, ok: x.trend },
      { label: `room to the next ${w.level}`, ok: room === null || room >= MM.spaceAtr },
      { label: x.how === "retest" ? "failed retest of the broken level" : "follow-through", ok: x.how === "retest" || x.how === "follow" },
      { label: "volume above normal", ok: volumeUp(s, k) },
    ];
    const against: string[] = [];
    if (trendAt(s, k) === (d === -1 ? "up" : "down")) against.push(`Its own timeframe is still trending ${d === -1 ? "up" : "down"}.`);
    if (room !== null && room < MM.spaceAtr) against.push(`Only ${room} ATR to the next ${w.level}.`);
    if (x.brk !== null && x.conf === null) against.push(`Not confirmed yet: it needs a close ${w.thru} ${extreme!.toFixed(2)} or a failed retest of ${v.far.toFixed(2)}.`);
    const note =
      x.ext !== null
        ? "Confirmed, then moved too far — do not chase."
        : x.conf !== null
          ? `Broke ${w.thru} the ${w.level} with ${x.how === "candle" ? "a strong candle" : x.how === "retest" ? "a failed retest" : "follow-through"} — confirmed, an observation, not a signal.`
          : x.brk !== null
            ? `A decisive close ${w.thru} the ${w.level} — early. It can still be a false break until it confirms.`
            : `Pressure on a ${v.level.strength.toLowerCase()} ${w.level}. Watching for a break.`;
    out.push(buildSetup(s, t, { family, key: `${family}|${z.id}|${b[v.e0].t}`, idx: { WATCH: x.watch, EARLY: x.brk, CONFIRMED: x.conf, EXTENDED: x.ext?.idx ?? null }, why: x.ext?.why ?? null, zone: { lower: z.lower, upper: z.upper, tests: z.tests, strength: v.level.strength }, confirm, invalidation: inval, zones: zonesNow, evidence, against, note }));
  }
  return out;
}

/** Walks the visit candle by candle, each judged on candles up to it. null = no break in time, failed, expired or superseded. */
function walk(s: Series, t: number, lv: LevelsAt, v: Visit, d: 1 | -1, next: number) {
  const b = s.bars;
  const g = -d;
  const tow = (k: number) => (g === 1 ? b[k].l : b[k].h);
  const away = (k: number) => (g === 1 ? b[k].h : b[k].l);
  let watch: number | null = null;
  let brk: number | null = null;
  let conf: number | null = null;
  let how: "candle" | "follow" | "retest" | null = null;
  let lastTouch: number | null = null;
  let touches = 0;
  let bounce = 0;
  let fast = false;
  let pressure = false;
  let disp = false;
  let trend = false;
  let wentAway = false;
  for (let k = v.e0; k <= t; k++) {
    const a = atrBefore(s, k);
    if (brk === null) {
      if (k - v.e0 >= MM.episodeBars) return null;
      if (g * (tow(k) - v.near) <= MM.touchAtr * a) {
        if (lastTouch === null || k - lastTouch > 1) {
          touches++;
          if (touches === 1) fast = k >= 6 && d * (b[k].c - b[k - 6].c) >= MM.approachAtr * a;
          else if (bounce < 1.0 * a) pressure = true;
        }
        lastTouch = k;
        if (watch === null && (fast || pressure)) watch = k;
      } else if (touches > 0) bounce = Math.max(bounce, g * (away(k) - v.near));
      if (decisive(s, k, v.far, d)) {
        brk = k;
        disp = displacement(s, k, d);
        trend = trendAt(s, k) === (d === -1 ? "down" : "up");
        const room = roomAhead(zonesOf(lv(k)), b[k].c, d, a);
        const checks = [fast, pressure, disp, trend, room === null || room >= MM.spaceAtr, volumeUp(s, k) === true].filter(Boolean).length;
        if (disp && checks >= 4) {
          conf = k;
          how = "candle";
        }
      }
      if (brk === null && k + 1 >= next) return null;
      continue;
    }
    // Back through the far edge: the break failed.
    if (d * (b[k].c - v.far) <= -MM.holdAtr * a) return null;
    if (conf === null) {
      const near = d * (away(k) - v.far) <= MM.touchAtr * a;
      if (k - brk <= MM.followBars && d * (b[k].c - (d === 1 ? b[brk].h : b[brk].l)) > 0) {
        conf = k;
        how = "follow";
      } else if (near && wentAway && d * (b[k].c - v.far) > 0 && shape(s, k, d).body >= 0.5) {
        conf = k;
        how = "retest";
      } else if (k - brk >= MM.retestBars) return null;
      wentAway ||= !near;
    } else if (t - conf > MM.showBars) return null;
  }
  if (conf !== null && closedThrough(s, conf, t, v.far, d, MM.holdAtr)) return null;
  return { watch, brk, conf, how, fast, pressure, disp, trend, ext: conf !== null ? extendedAt(s, t, conf, v.far, d) : null };
}
