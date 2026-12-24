// AI-BEST V2 audit: the big moves every engine is judged against (audit only). A big move is a zig-zag leg of at
// least 3 five-minute ATRs on 1-minute closes inside one session. For each leg: when it first became detectable
// (0.5 ATR5 off its start), when it reached 25%, 50% and 75% of its size, and what kind of event it was, judged
// only with information known at its start (zones and levels as they stood then).

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { istDay } from "../../frontend/src/utils/aiBest/levels";
import type { Level } from "../../frontend/src/utils/aiBest/kit";

const MIN = 60_000;

export interface Leg {
  dir: 1 | -1;
  i0: number;
  i1: number;
  start: number;
  end: number;
  p0: number;
  p1: number;
  sizeAtr5: number;
  /** First minute closes 0.5 ATR5 off the start; then 25%, 50%, 75% of the move. */
  detectable: number;
  q25: number;
  q50: number;
  q75: number;
  type: string;
}

/** Zig-zag legs on closes (threshold 3 ATR5 known at each bar), one session at a time; bars from `from` on. */
export function legsOf(w1: Bar[], from: number, atr5At: (ms: number) => number, minAtr5 = 3): Leg[] {
  const out: Leg[] = [];
  let dir: 1 | -1 = 1;
  let ext = -1;
  let piv = -1;
  let day = -1;
  const closeAt = (k: number) => w1[k].t + MIN;
  const push = (a: number, b: number, d: 1 | -1) => {
    const p0 = w1[a].c;
    const p1 = w1[b].c;
    const at = atr5At(closeAt(a));
    if (!(at > 0) || Math.abs(p1 - p0) < minAtr5 * at) return;
    const time = (f: number) => {
      for (let k = a; k <= b; k++) if (d * (w1[k].c - p0) >= f * Math.abs(p1 - p0)) return closeAt(k);
      return closeAt(b);
    };
    let det = closeAt(b);
    for (let k = a; k <= b; k++)
      if (d * (w1[k].c - p0) >= 0.5 * at) {
        det = closeAt(k);
        break;
      }
    out.push({ dir: d, i0: a, i1: b, start: closeAt(a), end: closeAt(b), p0, p1, sizeAtr5: Math.abs(p1 - p0) / at, detectable: det, q25: time(0.25), q50: time(0.5), q75: time(0.75), type: "" });
  };
  for (let i = 0; i < w1.length; i++) {
    if (w1[i].t < from) continue;
    const d = istDay(w1[i].t);
    if (d !== day) {
      if (piv >= 0 && ext > piv) push(piv, ext, dir);
      day = d;
      piv = ext = i;
      dir = 1;
      continue;
    }
    const a = atr5At(w1[i].t + MIN);
    if (!(a > 0)) continue;
    if (dir * (w1[i].c - w1[ext].c) > 0) ext = i;
    else if (dir * (w1[ext].c - w1[i].c) >= 3 * a) {
      if (ext > piv) push(piv, ext, dir);
      piv = ext;
      ext = i;
      dir = dir === 1 ? -1 : 1;
    }
  }
  return out;
}

/**
 * The kind of event, from what was known at the leg's start: a reversal from a support / resistance zone, a
 * failed breakdown / breakout (the start pierced the zone and closed back), a breakdown / breakout through a
 * zone in the first half, an EIA-report move, or a plain rally / sell-off.
 */
export function classify(g: Leg, w1: Bar[], levels: Level[], atr5: number, eiaAt: number[]): string {
  if (eiaAt.some((t) => g.start >= t && g.start - t <= 30 * MIN)) return "EIA-report move";
  const d = g.dir;
  const startExt = d === 1 ? Math.min(...w1.slice(Math.max(0, g.i0 - 3), g.i0 + 1).map((b) => b.l)) : Math.max(...w1.slice(Math.max(0, g.i0 - 3), g.i0 + 1).map((b) => b.h));
  const own = levels.filter((l) => (d === 1 ? ["support", "pdl", "dayLow"] : ["resistance", "pdh", "dayHigh"]).includes(l.kind));
  const near = own.find((l) => Math.abs(g.p0 - l.price) <= 0.5 * atr5);
  if (near && d * (l2(near) - startExt) >= 0.1 * atr5) return d === 1 ? "failed breakdown (sweep)" : "failed breakout (sweep)";
  if (near) return d === 1 ? "support reversal" : "resistance rejection";
  const through = levels.filter((l) => (d === 1 ? ["resistance", "pdh"] : ["support", "pdl"]).includes(l.kind));
  const mid = g.p0 + (g.p1 - g.p0) / 2;
  if (through.some((l) => d * (l.price - g.p0) > 0.25 * atr5 && d * (mid - l.price) >= 0)) return d === 1 ? "breakout through resistance" : "breakdown through support";
  return d === 1 ? "rally" : "sell-off";
}
const l2 = (l: Level) => l.price;
