// AI-BEST setups A / B: STRONG SUPPORT REVERSAL (CE) and STRONG RESISTANCE REJECTION (PE), on one fast timeframe.
//   WATCH:     price came within 0.5 ATR of a tested support (or the previous day's low) in the last 6 candles,
//              the level still holds, and buyers showed up -- a 40% lower-wick rejection or a failed poke under it.
//   TRIGGERED: a candle then closes above the highs of the 3 candles before it (body >= 50%, close in its top 40%)
//              with the level intact. Touching support alone is never a trigger.
//   EXTENDED:  1 ATR beyond the trigger candle's close since, or 2.5 ATR past the level -- do not chase.

import { atrBefore } from "../radar/series";
import { BEST, candle, chased, closeTime, type Check, type FastFrame, type Level, type Setup, type Side } from "./kit";

export function reversal(f: FastFrame, side: Side, levels: Level[], vwapAt: (ms: number) => number): Setup | null {
  const d = side === "CE" ? 1 : -1;
  const { s, t } = f;
  const b = s.bars;
  if (t < 20) return null;
  const a = atrBefore(s, t);
  if (!(a > 0)) return null;
  const kinds = d === 1 ? ["support", "pdl"] : ["resistance", "pdh"];
  const from = t - 5;
  const ext = (k: number) => (d === 1 ? b[k].l : b[k].h);
  for (const L of levels.filter((l) => kinds.includes(l.kind)).sort((x, y) => d * (y.price - x.price))) {
    // The visit: a candle within 0.5 ATR of the level, and no close through it by 0.25 ATR since.
    let first = -1;
    for (let k = from; k <= t; k++) if (d * (ext(k) - L.price) <= BEST.nearAtr * a && d * (ext(k) - L.price) >= -1.5 * a) {
      first = k;
      break;
    }
    if (first < 0) continue;
    let broken = false;
    for (let k = first; k <= t && !broken; k++) if (d * (b[k].c - L.price) < -0.25 * a) broken = true;
    if (broken) continue;
    // Evidence of buyers defending it.
    let wick = false;
    let poke = false;
    let evidenceAt = -1;
    for (let k = first; k <= t; k++) {
      const c = candle(f, k, d);
      const w = c.wick >= BEST.wick && d * (ext(k) - L.price) <= 0.3 * a && c.loc >= 0.5;
      const p = d * (L.price - ext(k)) >= BEST.pokeAtr * a && d * (b[k].c - L.price) > 0;
      if ((w || p) && evidenceAt < 0) evidenceAt = k;
      wick ||= w;
      poke ||= p;
    }
    if (evidenceAt < 0) continue;
    // The trigger: a decisive close above the 3 candles before it, within the last 2 candles.
    let trig = -1;
    for (let k = Math.max(evidenceAt + 1, t - BEST.validBars + 1); k <= t; k++) {
      const c = candle(f, k, d);
      const lvl = d === 1 ? s.r.h.max(k - 3, k - 1) : s.r.l.min(k - 3, k - 1);
      if (d * (b[k].c - lvl) > 0 && c.body >= BEST.body && c.loc >= BEST.closeLoc) {
        trig = k;
        break;
      }
    }
    const confirm = trig >= 0 ? (d === 1 ? s.r.h.max(trig - 3, trig - 1) : s.r.l.min(trig - 3, trig - 1)) : d === 1 ? s.r.h.max(t - 2, t) : s.r.l.min(t - 2, t);
    const worst = d === 1 ? Math.min(s.r.l.min(first, t), L.price) : Math.max(s.r.h.max(first, t), L.price);
    const vw = vwapAt(closeTime(f, t));
    const k = trig >= 0 ? trig : t;
    const evidence: Check[] = [
      { label: `${L.label} (${d === 1 ? "below" : "above"})`, ok: true },
      { label: `${d === 1 ? "lower" : "upper"}-wick rejection`, ok: wick },
      { label: `failed ${d === 1 ? "breakdown" : "breakout"}`, ok: poke },
      { label: `momentum turning ${d === 1 ? "up" : "down"}`, ok: d * (b[t].c - b[Math.max(0, t - 3)].c) > 0 },
      { label: `${d === 1 ? "above" : "below"} VWAP`, ok: Number.isFinite(vw) ? d * (b[t].c - vw) > 0 : null },
      { label: "volume above normal", ok: s.relVol[k] === null ? null : (s.relVol[k] as number) >= BEST.relVol },
    ];
    const stage = trig < 0 ? "WATCH" : chased(f, trig, confirm, d, a) ? "EXTENDED" : "TRIGGERED";
    return {
      id: d === 1 ? "supportReversal" : "resistanceRejection",
      side,
      tf: f.tf,
      stage,
      watchAt: closeTime(f, evidenceAt),
      triggerAt: trig >= 0 ? closeTime(f, trig) : null,
      trigger: `${f.tf}m close ${d === 1 ? "above" : "below"} ${confirm.toFixed(2)} with a strong candle, while ${L.label} holds`,
      price: b[t].c,
      confirm,
      invalidation: worst - d * BEST.pokeAtr * a,
      level: L,
      atr: a,
      evidence,
      relVol: s.relVol[k] ?? null,
    };
  }
  return null;
}
