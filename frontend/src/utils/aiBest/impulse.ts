// AI-BEST setup D: CATALYST IMPULSE CONTINUATION, on 1-minute candles. A catalyst (a fresh, material news event for
// Crude, a confirmed weather-model revision for Natural Gas, or -- in the backtest -- an EIA report release) never
// triggers anything by itself. Within 30 minutes of it:
//   1. an impulse: a move of 1 five-minute ATR within 5 one-minute candles (its way, when the catalyst has a direction);
//   2. WATCH while it pulls back;
//   3. TRIGGERED when the first controlled pullback (25-65% of the impulse) ends with a close above the highs of the
//      3 candles before it (body >= 50%). A pullback deeper than 65% ends it; no pullback yet = wait, do not chase.

import { atrBefore } from "../radar/series";
import { BEST, candle, closeTime, type FastFrame, type Setup, type Side } from "./kit";

export interface Catalyst {
  /** When it became known (publication time, the forecast run first seen, or the report's release). */
  at: number;
  /** Expected direction for the underlying; 0 = unknown until the price shows it (a scheduled report). */
  dir: 1 | -1 | 0;
  label: string;
  /** 0-100. */
  strength: number;
}

export function impulse(f: FastFrame, side: Side, cat: Catalyst | null, atr5: number): Setup | null {
  const d = side === "CE" ? 1 : -1;
  const { s, t } = f;
  const b = s.bars;
  if (!cat || f.tf !== 1 || t < 30 || !(atr5 > 0)) return null;
  if (cat.dir !== 0 && cat.dir !== d) return null;
  const nowT = closeTime(f, t);
  if (cat.at > nowT || nowT - cat.at > BEST.catalystMin * 60_000) return null;
  let c0 = t;
  while (c0 > 0 && b[c0 - 1].t + 60_000 > cat.at) c0--;
  // 1. The impulse: from the open of candle j, a 1 five-minute-ATR move within 5 candles.
  let start = -1;
  let peak = -1;
  for (let j = c0; j <= Math.min(t, c0 + 5) && start < 0; j++)
    for (let e = j; e <= Math.min(t, j + BEST.impulseBars - 1); e++) {
      const ext = d === 1 ? s.r.h.max(j, e) : s.r.l.min(j, e);
      if (d * (ext - b[j].o) >= BEST.impulseAtr5 * atr5) {
        start = j;
        peak = e;
        break;
      }
    }
  if (start < 0) return null;
  // 2-3. Walk on: the extreme extends until a pullback begins; the trigger ends a 25-65% pullback.
  const S = b[start].o;
  let E = d === 1 ? s.r.h.max(start, peak) : s.r.l.min(start, peak);
  let deep = 0;
  let pullExt = NaN;
  let trig = -1;
  const a1 = atrBefore(s, t);
  for (let k = peak + 1; k <= t; k++) {
    const hiK = d === 1 ? b[k].h : b[k].l;
    const loK = d === 1 ? b[k].l : b[k].h;
    if (deep < BEST.pullMin && d * (hiK - E) > 0) {
      E = hiK;
      continue;
    }
    const depth = (d * (E - loK)) / Math.max(1e-9, d * (E - S));
    if (depth > deep) {
      deep = depth;
      pullExt = loK;
    }
    if (deep > BEST.pullMax) return null;
    const c = candle(f, k, d);
    const lvl = d === 1 ? s.r.h.max(k - 3, k - 1) : s.r.l.min(k - 3, k - 1);
    if (deep >= BEST.pullMin && d * (b[k].c - lvl) > 0 && c.body >= BEST.body && k >= t - BEST.validBars + 1) {
      trig = k;
      break;
    }
  }
  const avgVol = (i: number, j: number) => {
    const v: number[] = [];
    for (let k = i; k <= j; k++) if (s.relVol[k] !== null && s.relVol[k] !== undefined) v.push(s.relVol[k] as number);
    return v.length ? v.reduce((x, y) => x + y, 0) / v.length : null;
  };
  const impVol = avgVol(start, peak);
  const confirm = trig >= 0 ? (d === 1 ? s.r.h.max(trig - 3, trig - 1) : s.r.l.min(trig - 3, trig - 1)) : d === 1 ? s.r.h.max(t - 2, t) : s.r.l.min(t - 2, t);
  return {
    id: "impulse",
    side,
    tf: 1,
    stage: trig >= 0 ? "TRIGGERED" : "WATCH",
    watchAt: closeTime(f, peak),
    triggerAt: trig >= 0 ? closeTime(f, trig) : null,
    trigger: deep >= BEST.pullMin ? `1m close ${d === 1 ? "above" : "below"} ${confirm.toFixed(2)} ending the pullback` : `wait for a 25-65% pullback of the impulse, then a 1m close back ${d === 1 ? "above" : "below"} the pullback`,
    price: b[t].c,
    confirm,
    invalidation: Number.isFinite(pullExt) ? pullExt - d * BEST.pokeAtr * a1 : S,
    level: null,
    atr: a1,
    evidence: [
      { label: `catalyst: ${cat.label}`, ok: true },
      { label: `impulse ${((d * (E - S)) / atr5).toFixed(1)} five-minute ATR`, ok: true },
      { label: "impulse on heavy volume (≥ 2× normal)", ok: impVol === null ? null : impVol >= 2 },
      { label: `controlled pullback (${Math.round(deep * 100)}% of the impulse)`, ok: deep >= BEST.pullMin && deep <= BEST.pullMax },
    ],
    relVol: impVol,
  };
}
