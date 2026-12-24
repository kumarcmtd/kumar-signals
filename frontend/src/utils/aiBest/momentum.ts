// AI-BEST setups E and F on one fast timeframe.
// E. VWAP RECLAIM (CE) / VWAP REJECTION (PE): price was at least 1 five-minute ATR on the wrong side of VWAP in the
//    last 30 minutes, then a strong candle closes back across it (body >= 50%, close in its outer 40%). WATCH while
//    price is back within 0.3 ATR of VWAP and rising towards it.
// F. MOMENTUM EXPANSION: ATR(5) / ATR(20) >= 1.3, three candles of higher highs and higher closes (lower for PE),
//    average body >= 55%, a 6-candle move of 1 ATR and volume 1.5x normal. All five = TRIGGERED, three or four = WATCH.
//    More than 2.5 five-minute ATRs from VWAP = EXTENDED (do not chase).

import { atrBefore } from "../radar/series";
import { BEST, candle, closeTime, type Check, type FastFrame, type Setup, type Side } from "./kit";

export function vwapCross(f: FastFrame, side: Side, vwapAt: (ms: number) => number, atr5: number): Setup | null {
  const d = side === "CE" ? 1 : -1;
  const { s, t } = f;
  const b = s.bars;
  const a = atrBefore(s, t);
  if (t < 20 || !(a > 0) || !(atr5 > 0)) return null;
  const look = Math.max(2, Math.round(BEST.vwapLookbackMin / f.tf));
  const vw = (k: number) => vwapAt(closeTime(f, k));
  if (!Number.isFinite(vw(t))) return null;
  let dev = -1;
  for (let k = t - look; k <= t; k++) if (k > 0 && Number.isFinite(vw(k)) && d * (vw(k) - b[k].c) >= BEST.vwapDevAtr5 * atr5) dev = k;
  if (dev < 0) return null;
  let trig = -1;
  for (let k = Math.max(dev + 1, t - BEST.validBars + 1); k <= t; k++) {
    const c = candle(f, k, d);
    if (d * (b[k].c - vw(k)) > 0.05 * a && d * (b[k - 1].c - vw(k - 1)) <= 0 && c.body >= BEST.body && c.loc >= BEST.closeLoc) {
      trig = k;
      break;
    }
  }
  const near = d * (vw(t) - b[t].c) >= 0 && d * (vw(t) - b[t].c) <= 0.3 * a && d * (b[t].c - b[t - 2].c) > 0;
  if (trig < 0 && !near) return null;
  // Failed: back on the wrong side after the reclaim.
  if (trig >= 0) for (let k = trig + 1; k <= t; k++) if (d * (b[k].c - vw(k)) < 0) return null;
  const k = trig >= 0 ? trig : t;
  const swing = d === 1 ? s.r.l.min(k - 2, k) : s.r.h.max(k - 2, k);
  const evidence: Check[] = [
    { label: `was ${(d * (vw(dev) - b[dev].c) / atr5).toFixed(1)} five-minute ATR ${d === 1 ? "below" : "above"} VWAP`, ok: true },
    { label: `closed back ${d === 1 ? "above" : "below"} VWAP`, ok: trig >= 0 },
    { label: "volume above normal", ok: s.relVol[k] === null ? null : (s.relVol[k] as number) >= BEST.relVol },
    { label: `momentum turning ${d === 1 ? "up" : "down"}`, ok: d * (b[t].c - b[t - 3].c) > 0 },
  ];
  return {
    id: d === 1 ? "vwapReclaim" : "vwapRejection",
    side,
    tf: f.tf,
    stage: trig < 0 ? "WATCH" : d * (b[t].c - vw(t)) > BEST.vwapChaseAtr5 * atr5 ? "EXTENDED" : "TRIGGERED",
    watchAt: closeTime(f, dev),
    triggerAt: trig >= 0 ? closeTime(f, trig) : null,
    trigger: `${f.tf}m close ${d === 1 ? "above" : "below"} VWAP ${vw(t).toFixed(2)} with a strong candle`,
    price: b[t].c,
    confirm: vw(t) + d * 0.05 * a,
    invalidation: swing - d * BEST.pokeAtr * a,
    level: { price: vw(t), kind: "vwap", tests: 1, label: "VWAP" },
    atr: a,
    evidence,
    relVol: s.relVol[k] ?? null,
  };
}

export function momentum(f: FastFrame, side: Side, vwapAt: (ms: number) => number, atr5: number): Setup | null {
  const d = side === "CE" ? 1 : -1;
  const { s, t } = f;
  const b = s.bars;
  const a = atrBefore(s, t);
  if (t < 30 || !(a > 0)) return null;
  const run = [t - 2, t - 1, t].every((k) => d * (b[k].c - b[k - 1].c) > 0 && d * ((d === 1 ? b[k].h : b[k].l) - (d === 1 ? b[k - 1].h : b[k - 1].l)) > 0);
  const body = [t - 2, t - 1, t].reduce((x, k) => x + candle(f, k, d).body, 0) / 3;
  const checks: [string, boolean | null][] = [
    [`range expanding (ATR 5/20 ≥ ${BEST.expansion})`, s.atr20[t] > 0 ? s.atr5[t] / s.atr20[t] >= BEST.expansion : null],
    [`three ${d === 1 ? "higher highs and closes" : "lower lows and closes"}`, run],
    ["strong bodies (≥ 55%)", body >= 0.55],
    [`6-candle move ≥ ${BEST.rocAtr} ATR`, (d * (b[t].c - b[t - 6].c)) / a >= BEST.rocAtr],
    [`volume ≥ ${BEST.relVolStrong}× normal`, s.relVol[t] === null ? null : (s.relVol[t] as number) >= BEST.relVolStrong],
  ];
  const met = checks.filter(([, ok]) => ok === true).length;
  if (met < 3 || !run) return null;
  const vw = vwapAt(closeTime(f, t));
  const far = Number.isFinite(vw) && atr5 > 0 && d * (b[t].c - vw) > BEST.vwapChaseAtr5 * atr5;
  return {
    id: "momentum",
    side,
    tf: f.tf,
    stage: far ? "EXTENDED" : met === 5 ? "TRIGGERED" : "WATCH",
    watchAt: closeTime(f, t),
    triggerAt: met === 5 ? closeTime(f, t) : null,
    trigger: `${f.tf}m: all five momentum checks at once (now ${met} of 5)`,
    price: b[t].c,
    confirm: d === 1 ? b[t].h : b[t].l,
    invalidation: (d === 1 ? b[t - 2].l : b[t - 2].h) - d * BEST.pokeAtr * a,
    level: null,
    atr: a,
    evidence: checks.map(([label, ok]) => ({ label, ok })),
    relVol: s.relVol[t] ?? null,
  };
}
