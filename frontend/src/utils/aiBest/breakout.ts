// AI-BEST setup C: BREAKOUT (CE) / BREAKDOWN (PE) from a tight base, and the BREAKOUT RETEST, on one fast timeframe.
//   WATCH:     the last 12 candles sit inside 2.5 ATR with short-term ATR not expanding, and price presses the top
//              (top 25% of the base) -- compression, before any breakout.
//   TRIGGERED: a close 0.1 ATR beyond the base with range expansion (candle >= 1.2 ATR, body >= 55%); or, within 10
//              candles of such a break, a retest that dips back to within 0.25 ATR of the broken edge and closes beyond it.
//   EXTENDED:  1 ATR beyond the trigger candle's close since, or 2.5 ATR past the broken edge -- do not chase.

import { atrBefore } from "../radar/series";
import { BEST, candle, chased, closeTime, type Check, type FastFrame, type Level, type Setup, type Side } from "./kit";

interface Base {
  top: number;
  bottom: number;
  end: number;
}

/** The 12-candle base ending at candle k - 1, if it is tight enough (compression). */
function baseBefore(f: FastFrame, k: number): Base | null {
  const { s } = f;
  const s0 = k - BEST.baseBars;
  if (s0 < 20) return null;
  const a = atrBefore(s, k);
  const top = s.r.h.max(s0, k - 1);
  const bottom = s.r.l.min(s0, k - 1);
  if (!(a > 0) || top - bottom > BEST.baseAtr * a) return null;
  if (s.atr5[k - 1] > s.atr20[k - 1]) return null;
  return { top, bottom, end: k - 1 };
}

const nearLevel = (levels: Level[], price: number, a: number, d: 1 | -1) => levels.find((l) => (d === 1 ? ["resistance", "pdh", "dayHigh"] : ["support", "pdl", "dayLow"]).includes(l.kind) && Math.abs(l.price - price) <= 0.3 * a) ?? null;

export function breakout(f: FastFrame, side: Side, levels: Level[]): Setup | null {
  const d = side === "CE" ? 1 : -1;
  const { s, t } = f;
  const b = s.bars;
  if (t < 40) return null;
  const a = atrBefore(s, t);
  if (!(a > 0)) return null;
  const edge = (x: Base) => (d === 1 ? x.top : x.bottom);
  // A break within the last 10 candles (the latest one wins), then a retest after it.
  let brk = -1;
  let base: Base | null = null;
  for (let k = t; k >= t - BEST.retestBars && k > 20; k--) {
    const bb = baseBefore(f, k);
    if (!bb) continue;
    const c = candle(f, k, d);
    const ak = atrBefore(s, k);
    if (d * (b[k].c - edge(bb)) >= BEST.breakAtr * ak && c.range >= BEST.expandAtr * ak && c.body >= 0.55) {
      brk = k;
      base = bb;
      break;
    }
  }
  if (brk >= 0 && base) {
    const e = edge(base);
    // Failed: a close back inside the base since the break.
    for (let k = brk + 1; k <= t; k++) if (d * (b[k].c - e) < 0) return null;
    let retest = -1;
    for (let k = brk + 1; k <= t; k++) {
      const touch = d === 1 ? b[k].l - e : e - b[k].h;
      if (touch <= BEST.retestAtr * a && d * (b[k].c - e) > 0 && d * (b[k].c - b[k].o) > 0) {
        retest = k;
        break;
      }
    }
    const fresh = brk >= t - BEST.validBars + 1;
    const trig = retest >= 0 && retest >= t - BEST.validBars + 1 ? retest : fresh ? brk : -1;
    const isRetest = trig === retest && retest >= 0;
    const lvl = nearLevel(levels, e, a, d);
    const evidence: Check[] = [
      { label: `tight base (${BEST.baseBars} candles inside ${BEST.baseAtr} ATR)`, ok: true },
      { label: "range expansion on the break", ok: true },
      { label: "volume above normal on the break", ok: s.relVol[brk] === null ? null : (s.relVol[brk] as number) >= BEST.relVolStrong },
      { label: lvl ? `breaks ${lvl.label}` : "breaks a key level", ok: !!lvl },
      { label: "retest held", ok: retest >= 0 },
    ];
    const stage = chased(f, trig >= 0 ? trig : brk, e, d, a) ? "EXTENDED" : trig >= 0 ? "TRIGGERED" : "WATCH";
    return {
      id: isRetest ? "retest" : d === 1 ? "breakout" : "breakdown",
      side,
      tf: f.tf,
      stage,
      watchAt: closeTime(f, base.end),
      triggerAt: trig >= 0 ? closeTime(f, trig) : null,
      trigger: isRetest ? `${f.tf}m retest of ${e.toFixed(2)} held and closed back ${d === 1 ? "above" : "below"} it` : `${f.tf}m close ${d === 1 ? "above" : "below"} ${(e + d * BEST.breakAtr * a).toFixed(2)} with range expansion`,
      price: b[t].c,
      confirm: e + d * BEST.breakAtr * a,
      invalidation: (base.top + base.bottom) / 2,
      level: lvl,
      atr: a,
      evidence,
      relVol: s.relVol[brk] ?? null,
    };
  }
  // Compression pressing the edge: a WATCH only.
  const bb = baseBefore(f, t + 1);
  if (!bb) return null;
  const pos = (b[t].c - bb.bottom) / Math.max(1e-9, bb.top - bb.bottom);
  if (d === 1 ? pos < 0.75 : pos > 0.25) return null;
  const lvl = nearLevel(levels, edge(bb), a, d);
  return {
    id: d === 1 ? "breakout" : "breakdown",
    side,
    tf: f.tf,
    stage: "WATCH",
    watchAt: closeTime(f, t),
    triggerAt: null,
    trigger: `${f.tf}m close ${d === 1 ? "above" : "below"} ${(edge(bb) + d * BEST.breakAtr * a).toFixed(2)} with range expansion`,
    price: b[t].c,
    confirm: edge(bb) + d * BEST.breakAtr * a,
    invalidation: (bb.top + bb.bottom) / 2,
    level: lvl,
    atr: a,
    evidence: [
      { label: `tight base (${BEST.baseBars} candles inside ${BEST.baseAtr} ATR)`, ok: true },
      { label: `pressing the ${d === 1 ? "top" : "bottom"} of the base`, ok: true },
      { label: lvl ? `at ${lvl.label}` : "at a key level", ok: !!lvl },
      { label: "volume rising", ok: s.relVol[t] === null ? null : (s.relVol[t] as number) >= 1 },
    ],
    relVol: s.relVol[t] ?? null,
  };
}
