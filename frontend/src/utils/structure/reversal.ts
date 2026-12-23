// A. Strong support reversal -> CALL (d = 1) and B. strong resistance reversal -> PUT (d = -1), one detector
// written for both directions. WATCH: price reaches a graded (not weak) zone after a 2-ATR move into it, at the
// zone or with an early warning. EARLY: a rejection candle at the zone (long wick, sweep-and-reclaim, or a wide
// candle away from it). CANDIDATE: a higher low (lower high) holds and a candle closes beyond the minor swing
// high (low) made since the rejection. Touching the zone is never more than a WATCH.

import type { Series } from "../radar/series";
import type { Zone } from "../radar/zones";
import { isDisplacement } from "../radar/momentum";
import type { ZoneGrade } from "./grade";
import type { Warning } from "./early";
import { SETUP, best, low, make, shape, worst, type Check, type Setup } from "./kit";

const TURN_WARNINGS = ["SELLING EXHAUSTION", "BUYING EXHAUSTION", "MOMENTUM DECELERATING", "ACCUMULATION NEAR SUPPORT", "DISTRIBUTION NEAR RESISTANCE", "LIQUIDITY SWEEP BELOW", "LIQUIDITY SWEEP ABOVE"];

export function reversal(s: Series, t: number, zones: Zone[], grades: Map<string, ZoneGrade>, warns: Warning[], d: 1 | -1): Setup | null {
  const a = s.atr[t];
  const b = s.bars;
  const c = b[t].c;
  const role = d === 1 ? "support" : "resistance";
  const near = (z: Zone) => (d === 1 ? z.upper : z.lower);
  const far = (z: Zone) => (d === 1 ? z.lower : z.upper);
  // The low of the window (high for d = -1; ties: the latest) anchors the setup; the rejection is that candle or
  // one of the next two, touching the zone and turning away from it. Anchoring on the extreme keeps a confirmed
  // setup stable: a later wick cannot replace it, and a lower low replaces it (the swing moved).
  const w0 = Math.max(1, t - SETUP.window + 1);
  let m = w0;
  for (let i = w0; i <= t; i++) if (d * (low(s, i, d) - low(s, m, d)) <= 0) m = i;
  const ext = low(s, m, d);
  // The zone that extreme touched (for a rejection), else the zone price is near now (for a watch).
  const eligible = zones.filter((q) => q.role === role && grades.get(q.id)?.grade !== "WEAK" && !(q.brokenIdx !== null && t - q.brokenIdx <= SETUP.recentBreak));
  const touchedZ = eligible.filter((q) => d * (ext - near(q)) <= 0.1 * a && d * (ext - far(q)) >= -0.6 * a).sort((x, y) => Math.abs(ext - near(x)) - Math.abs(ext - near(y)))[0];
  const nearZ = eligible.filter((q) => (d * (c - near(q))) / a <= SETUP.nearAtr && d * (c - far(q)) >= -0.5 * a).sort((x, y) => d * (near(y) - near(x)))[0];
  const z = touchedZ ?? nearZ;
  if (!z) return null;
  const g = grades.get(z.id)!;
  const family = d === 1 ? "supportReversal" : "resistanceReversal";
  // The move into the swing extreme: from the high (low) of the 20 candles before it.
  const into = (d * (best(s, Math.max(0, m - SETUP.moveBars), m, d) - ext)) / a;
  const dist = (d * (c - near(z))) / a;
  const early = warns.filter((w) => w.dir === d && TURN_WARNINGS.includes(w.kind));
  let k = -1;
  let how = "";
  for (let i = m; i <= Math.min(t, m + 2); i++) {
    const touched = d === 1 ? b[i].l <= z.upper + 0.1 * a : b[i].h >= z.lower - 0.1 * a;
    if (!touched || d * (b[i].c - far(z)) < -0.25 * a) continue;
    const x = shape(s, i, d);
    if (i === m && d * (far(z) - low(s, i, d)) >= SETUP.sweepAtr * a && d * (b[i].c - far(z)) >= 0) how = "swept beyond the zone and closed back inside";
    else if (isDisplacement(s, i, d)) how = `a wide candle ${d === 1 ? "up" : "down"} from the zone`;
    else if (x.wick >= SETUP.wick && x.loc >= 0.5) how = `${d === 1 ? "lower" : "upper"}-wick rejection`;
    else continue;
    k = i;
    break;
  }
  const word = d === 1 ? "support" : "resistance";
  const checks: Check[] = [
    { label: `${g.grade.toLowerCase()} ${word}`, ok: g.grade === "STRONG" },
    { label: `${d === 1 ? "sell-off" : "rally"} into it`, ok: into >= SETUP.moveAtr },
    { label: "early warning", ok: early.length > 0 },
    { label: "rejection candle", ok: k >= 0 },
  ];
  const hl = d === 1 ? "higher low" : "lower high";
  const minorWord = d === 1 ? "minor swing high" : "minor swing low";
  if (k < 0) {
    if (into < SETUP.moveAtr || !(dist <= SETUP.touchAtr || early.length > 0)) return null;
    const plannedInval = d === 1 ? Math.min(z.lower, s.r.l.min(t - 5, t)) : Math.max(z.upper, s.r.h.max(t - 5, t));
    return make(s, t, { family, dir: d, stage: "WATCH", idx: t, zone: z, grade: g, trigger: best(s, t - 3, t, d), invalidation: plannedInval, zones, checks: [...checks, { label: hl, ok: false }, { label: `${minorWord} broken`, ok: false }], note: `At a ${g.grade.toLowerCase()} ${word} after a ${into.toFixed(1)} ATR ${d === 1 ? "fall" : "rise"}${early.length ? ` — ${early[0].kind.toLowerCase()}` : ""}. Watching for a rejection candle; no entry yet.` });
  }
  // After the rejection: a decisive close through the zone ends it (the breakdown / breakout detectors take over).
  const worstClose = d === 1 ? s.r.c.min(k, t) : s.r.c.max(k, t);
  if (d * (worstClose - far(z)) < -0.25 * a) return null;
  // The swing extreme is the invalidation; CANDIDATE = it held (no new extreme) and a close beyond the minor
  // swing high (low) made since it -- a change of character, on finished candles.
  const swing = low(s, m, d);
  for (let f = k + 1; f <= t; f++) {
    const minor = best(s, m, f - 1, d);
    if (d * (b[f].c - minor) > 0 && d * (worst(s, m + 1, f, d) - swing) > 0) {
      if (d * (c - swing) <= 0) return null;
      return make(s, t, { family, dir: d, stage: "CANDIDATE", idx: f, zone: z, grade: g, trigger: minor, invalidation: swing, zones, checks: [...checks, { label: hl, ok: true }, { label: `${minorWord} broken`, ok: true }], note: `${how[0].toUpperCase()}${how.slice(1)} at a ${g.grade.toLowerCase()} ${word}, the ${d === 1 ? "low" : "high"} held (${hl}), then a close beyond the ${minorWord}. Trade-ready on the chart — not a validated call.` });
    }
  }
  if (d * (c - swing) <= 0) return null;
  return make(s, t, { family, dir: d, stage: "EARLY", idx: k, zone: z, grade: g, trigger: best(s, m, t, d), invalidation: swing, zones, checks: [...checks, { label: hl, ok: k < t }, { label: `${minorWord} broken`, ok: false }], note: `${how[0].toUpperCase()}${how.slice(1)} at a ${g.grade.toLowerCase()} ${word}: EARLY confirmation. Trade-ready only after the ${d === 1 ? "low" : "high"} holds and a candle closes beyond the trigger.` });
}
