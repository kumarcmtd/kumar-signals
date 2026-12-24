// AI-BEST V2 Engine A -- EARLY MOMENTUM & EXPLOSIVE MOVES, on one fast frame (1m / 3m / 5m), both sides. Built to
// catch a move BEFORE it is extended, without waiting for a deep pullback:
//   orb         a close beyond the morning (9:00-9:15) or US-open opening range
//   levelBreak  a close beyond the previous session's high / low, or today's high / low (after the first hour)
//   squeeze     a close out of 8 quiet candles inside 1.2 ATR5
//   ignition    two strong candles the same way, 1 ATR5 together, on volume, starting from balance
//   flag        a 1.5 ATR5 impulse, a shallow pause (<= 38% back), then a close beyond the pause
// Breaks need volume (1.2x normal) and range expansion -- otherwise they stay a WATCH. Distances are in
// five-minute ATRs; nothing is CONFIRMED more than 1 ATR5 past its trigger (or 2 ATR5 past where the move began).

import { candle, closeTime, type FastFrame, type Side } from "../aiBest/kit";
import { V2, type Opp } from "./kit";

export interface CtxA {
  atr5: number;
  /** Opening ranges formed so far today (high, low, the time the range closed). */
  ranges: { label: string; hi: number; lo: number; end: number }[];
  /** The previous session's high / low (null when unknown). */
  pdh: number | null;
  pdl: number | null;
  /** Today's high / low from candles that ENDED before `ms` (so the candle being judged is not part of it). */
  dayBefore: (ms: number) => { hi: number; lo: number; open: number } | null;
}

const confirmable = (f: FastFrame, k: number) => {
  const rv = f.s.relVol[k];
  const a = f.s.atr[k - 1];
  const c = f.s.bars[k];
  const expansion = a > 0 && c.h - c.l >= a;
  // Round 2: a break needs range expansion AND volume (when volume is known); round 1 accepted either.
  return { volume: rv === null ? null : rv >= V2.relVol, expansion, ok: expansion && (rv === null || rv >= V2.relVol) };
};

/** A fresh, strong close beyond `level` within the last two candles: the first such candle index, or -1. */
function freshBreak(f: FastFrame, d: 1 | -1, level: number, notBefore = -Infinity): number {
  const { s, t } = f;
  for (let k = Math.max(1, t - V2.validBars + 1); k <= t; k++) {
    if (s.bars[k].t < notBefore) continue;
    const c = candle(f, k, d);
    if (d * (s.bars[k].c - level) > 0 && d * (s.bars[k - 1].c - level) <= 0 && c.body >= 0.5 && c.loc >= 0.6) return k;
  }
  return -1;
}

function mk(f: FastFrame, side: Side, id: Opp["id"], k: number, confirmed: boolean, detectedAt: number, trigger: string, triggerPrice: number, invalidation: number, origin: number, level: Opp["level"], evidence: Opp["evidence"], risks: string[], a5: number, far: boolean): Opp {
  const d = side === "CE" ? 1 : -1;
  const c = candle(f, k, d);
  const price = f.s.bars[f.t].c;
  return { engine: "A", id, side, tf: f.tf, stage: confirmed ? "CONFIRMED" : "WATCH", detectedAt, confirmedAt: confirmed ? closeTime(f, k) : null, trigger, triggerPrice, price, invalidation, origin, level, evidence, risks, relVol: f.s.relVol[k] ?? null, extended: confirmed && (d * (price - triggerPrice) > V2.chaseAtr5 * a5 || (far && d * (price - origin) > V2.farAtr5 * a5)), body: c.body, loc: c.loc };
}

export function engineA(f: FastFrame, side: Side, ctx: CtxA): Opp[] {
  const { s, t } = f;
  const b = s.bars;
  const a5 = ctx.atr5;
  if (t < 30 || !(a5 > 0)) return [];
  const d = side === "CE" ? 1 : -1;
  const out: Opp[] = [];
  const nowT = closeTime(f, t);
  const volEv = (k: number) => {
    const x = confirmable(f, k);
    return [
      { label: "volume above normal", ok: x.volume },
      { label: "range expansion", ok: x.expansion },
    ];
  };
  // --- opening ranges and previous / today's high-low breaks
  const lines: { id: Opp["id"]; price: number; label: string; inv: number; after: number }[] = [];
  for (const r of ctx.ranges) {
    if (nowT < r.end || nowT > r.end + V2.orValidMin * 60_000) continue;
    const edge = d === 1 ? r.hi : r.lo;
    const mid = (r.hi + r.lo) / 2;
    lines.push({ id: "orb", price: edge + d * 0.1 * a5, label: `${r.label} ${d === 1 ? "high" : "low"} ${edge.toFixed(2)}`, inv: d === 1 ? Math.max(mid, edge - a5) : Math.min(mid, edge + a5), after: r.end });
  }
  const prev = d === 1 ? ctx.pdh : ctx.pdl;
  if (prev !== null) lines.push({ id: "levelBreak", price: prev + d * 0.1 * a5, label: `previous session's ${d === 1 ? "high" : "low"} ${prev.toFixed(2)}`, inv: prev - d * 0.5 * a5, after: -Infinity });
  const day = ctx.dayBefore(b[Math.max(0, t - V2.validBars + 1)].t);
  if (day && nowT - day.open >= 60 * 60_000 && day.hi - day.lo >= 1.5 * a5) {
    const ext = d === 1 ? day.hi : day.lo;
    lines.push({ id: "levelBreak", price: ext + d * 0.1 * a5, label: `today's ${d === 1 ? "high" : "low"} ${ext.toFixed(2)}`, inv: ext - d * 0.5 * a5, after: -Infinity });
  }
  for (const L of lines) {
    if (Math.abs(L.price - b[t].c) > 2 * a5) continue;
    const k = freshBreak(f, d, L.price, L.after);
    if (k >= 0) {
      const x = confirmable(f, k);
      out.push(mk(f, side, L.id, k, x.ok, closeTime(f, k), `${f.tf}m close ${d === 1 ? "above" : "below"} ${L.price.toFixed(2)} (${L.label})`, L.price, L.inv, L.price, { price: L.price, label: L.label, strength: null }, [{ label: `broke the ${L.label}`, ok: true }, ...volEv(k)], x.ok ? ["breaks of obvious levels often get retested", "a close back inside fails it"] : ["LOW VOLUME and no range expansion: false breaks are common — waiting for volume"], a5, false));
    } else if (d * (b[t].c - L.price) <= 0 && d * (b[t].c - L.price) >= -0.25 * a5 && b[t].t >= L.after) {
      out.push(mk(f, side, L.id, t, false, nowT, `${f.tf}m close ${d === 1 ? "above" : "below"} ${L.price.toFixed(2)} (${L.label}) on volume`, L.price, L.inv, L.price, { price: L.price, label: L.label, strength: null }, [{ label: `pressing the ${L.label}`, ok: true }], ["no break yet"], a5, false));
    }
  }
  // --- squeeze: 8 quiet candles inside 1.2 ATR5, then a close out of them
  for (let k = Math.max(V2.squeezeBars + 1, t - V2.validBars + 1); k <= t + 1; k++) {
    const watch = k === t + 1;
    const lo = k - V2.squeezeBars;
    const hi = k - 1;
    const top = s.r.h.max(lo, hi);
    const bot = s.r.l.min(lo, hi);
    if (top - bot > V2.squeezeAtr5 * a5 || !(s.atr5[hi] <= 0.9 * s.atr20[hi])) continue;
    const edge = d === 1 ? top : bot;
    const trig = edge + d * 0.1 * a5;
    if (watch) {
      const pos = (b[t].c - bot) / Math.max(1e-9, top - bot);
      if (d === 1 ? pos >= 0.75 : pos <= 0.25) out.push(mk(f, side, "squeeze", t, false, nowT, `${f.tf}m close ${d === 1 ? "above" : "below"} ${trig.toFixed(2)} out of the tight range`, trig, (top + bot) / 2, edge, { price: edge, label: `${V2.squeezeBars}-candle tight range`, strength: null }, [{ label: `tight range ${((top - bot) / a5).toFixed(1)} ATR5, volatility contracting`, ok: true }], ["no break yet"], a5, false));
      break;
    }
    const c = candle(f, k, d);
    if (d * (b[k].c - trig) > 0 && c.body >= 0.5 && c.loc >= 0.6) {
      const x = confirmable(f, k);
      out.push(mk(f, side, "squeeze", k, x.ok, closeTime(f, hi), `${f.tf}m close ${d === 1 ? "above" : "below"} ${trig.toFixed(2)} out of the tight range`, trig, (top + bot) / 2, edge, { price: edge, label: `${V2.squeezeBars}-candle tight range`, strength: null }, [{ label: `tight range ${((top - bot) / a5).toFixed(1)} ATR5, volatility contracting`, ok: true }, ...volEv(k)], x.ok ? ["the first break of a squeeze can be a fake-out"] : ["LOW VOLUME break: waiting for volume"], a5, false));
      break;
    }
  }
  // --- ignition: two strong candles the same way, 1 ATR5 together, on volume, from a balance area
  for (let k = Math.max(22, t - V2.validBars + 1); k <= t; k++) {
    const c1 = candle(f, k - 1, d);
    const c2 = candle(f, k, d);
    const move = d * (b[k].c - b[k - 1].o);
    if (!(c1.body >= V2.igniteBody && c2.body >= V2.igniteBody && c1.loc >= 0.6 && c2.loc >= 0.6 && move >= V2.igniteAtr5 * a5)) continue;
    let mean = 0;
    for (let j = k - 21; j <= k - 2; j++) mean += b[j].c;
    mean /= 20;
    const fromBalance = Math.abs(b[k - 1].o - mean) <= a5;
    const rv = [s.relVol[k - 1], s.relVol[k]].filter((x): x is number => x !== null);
    const volOk = rv.length ? Math.max(...rv) >= V2.relVolStrong : s.atr20[k] > 0 && s.atr5[k] / s.atr20[k] >= V2.expansion;
    if (!fromBalance) continue;
    const inv = (d === 1 ? b[k - 1].l : b[k - 1].h) - d * 0.1 * a5;
    out.push(mk(f, side, "ignition", k, volOk, closeTime(f, k - 1), `two strong ${f.tf}m candles ${move.toFixed(2)} ${d === 1 ? "up" : "down"} (≥ ${V2.igniteAtr5} ATR5) on volume`, b[k].c, inv, b[k - 1].o, null, [{ label: `two power candles, ${(move / a5).toFixed(1)} ATR5`, ok: true }, { label: "started from a balance area (not extended)", ok: true }, { label: `volume ≥ ${V2.relVolStrong}× normal`, ok: rv.length ? Math.max(...rv) >= V2.relVolStrong : null }], volOk ? ["ignitions late in the day or into a strong level fade fast"] : ["LOW VOLUME ignition: likely noise — waiting"], a5, true));
    break;
  }
  // --- flag: an impulse of 1.5 ATR5 into a peak, a pause of 2-6 candles that gives back at most 38%, then a close
  //     beyond the peak. The peak must stay the extreme through the pause (a new extreme is a new impulse).
  for (let p = t - V2.flagMinBars; p >= Math.max(10, t - V2.flagMaxBars - 2); p--) {
    const peak = d === 1 ? b[p].h : b[p].l;
    const start = d === 1 ? s.r.l.min(p - 6, p) : s.r.h.max(p - 6, p);
    const imp = d * (peak - start);
    if (imp < V2.flagImpulseAtr5 * a5) continue;
    const extremeOf = (x: number, y: number) => (d === 1 ? s.r.h.max(x, y) : s.r.l.min(x, y));
    const backOf = (x: number, y: number) => (d === 1 ? s.r.l.min(x, y) : s.r.h.max(x, y));
    let conf = -1;
    for (let k = Math.max(p + V2.flagMinBars + 1, t - V2.validBars + 1); k <= Math.min(t, p + V2.flagMaxBars + 1); k++) {
      if (extremeOf(p, k - 1) !== peak || d * (peak - backOf(p + 1, k - 1)) > V2.flagMaxRetrace * imp) break;
      const c = candle(f, k, d);
      if (d * (b[k].c - peak) > 0 && c.body >= 0.5) {
        conf = k;
        break;
      }
    }
    const endPause = conf >= 0 ? conf - 1 : t;
    if (conf < 0 && (endPause - p < V2.flagMinBars || endPause - p > V2.flagMaxBars || extremeOf(p, t) !== peak)) continue;
    const back = backOf(p + 1, endPause);
    if (d * (peak - back) > V2.flagMaxRetrace * imp) continue;
    out.push(mk(f, side, "flag", conf >= 0 ? conf : t, conf >= 0, closeTime(f, Math.min(t, p + V2.flagMinBars)), `${f.tf}m close ${d === 1 ? "above" : "below"} ${peak.toFixed(2)} ending the pause`, peak, back - d * 0.1 * a5, start, null, [{ label: `impulse ${(imp / a5).toFixed(1)} ATR5`, ok: true }, { label: `shallow pause (${Math.round(((d * (peak - back)) / imp) * 100)}% back)`, ok: true }, ...(conf >= 0 ? volEv(conf) : [])], ["continuations late in a long run can be the last push"], a5, false));
    break;
  }
  return out;
}
