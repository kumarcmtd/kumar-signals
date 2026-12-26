// FROZEN COPY of frontend/src/utils/aiBestRadar at commit d12a69f (the radar before this fix), kept ONLY so the audit can
// replay the old and the new radar on the same minutes. Not used by the app. Do not edit.
// AI-BEST Radar's own detectors (the other setups come from the V1 scanner and the V2 engines):
//   volumeThrust   a strong candle on 2x normal volume: DEVELOPING when it prints, CONFIRMED when the next candle
//                  holds beyond its midpoint (a close back through the midpoint = failed, nothing shown)
//   trendReversal  a fast run of 1.5 ATR5, then a strong opposite candle (DEVELOPING); CONFIRMED when a close wins
//                  back half of the run (with volume when it is known)
//   levelRetest    a held break of a previous-day or opening-range line, price back at the line (EARLY while it
//                  pulls back, DEVELOPING at the line), CONFIRMED on a strong close beyond the retest candle
// Finished candles only; distances in five-minute ATRs; both sides independently.

import { candle, closeTime, type FastFrame, type Side } from "../../../frontend/src/utils/aiBest/kit";
import { RADAR, type RadarSignal } from "./kit";

const sig = (f: FastFrame, k: number, d: 1 | -1, x: Omit<RadarSignal, "tf" | "price" | "body" | "loc">): RadarSignal => {
  const c = candle(f, k, d);
  return { ...x, tf: f.tf, price: f.s.bars[f.t].c, body: c.body, loc: c.loc };
};

export function volumeThrust(f: FastFrame, side: Side, a5: number): RadarSignal | null {
  const { s, t } = f;
  const b = s.bars;
  const d = side === "CE" ? 1 : -1;
  if (t < 25 || !(a5 > 0)) return null;
  for (let k = t; k >= Math.max(1, t - RADAR.validBars + 1); k--) {
    const rv = s.relVol[k];
    const c = candle(f, k, d);
    const a = s.atr[k - 1];
    if (rv === null || rv === undefined || rv < RADAR.thrustRelVol || !(a > 0) || c.range < RADAR.thrustRange * a || c.body < RADAR.thrustBody || c.loc < RADAR.thrustLoc) continue;
    const mid = (b[k].h + b[k].l) / 2;
    for (let j = k + 1; j <= t; j++) if (d * (b[j].c - mid) <= 0) return null; // failed: closed back through the midpoint
    const held = k < t;
    const ran = d * (b[t].c - b[k].c) > RADAR.chaseAtr5 * a5 || d * (b[t].c - b[k].o) > RADAR.farAtr5 * a5;
    return sig(f, k, d, {
      source: "RADAR",
      kind: "volumeThrust",
      side,
      status: ran ? "EXTENDED" : held ? "CONFIRMED" : "DEVELOPING",
      detectedAt: closeTime(f, k),
      confirmedAt: held ? closeTime(f, k + 1) : null,
      trigger: `next ${f.tf}m candle holds ${d === 1 ? "above" : "below"} ${mid.toFixed(2)} (the volume candle's midpoint)`,
      triggerPrice: b[k].c,
      invalidation: mid - d * 0.1 * a5,
      origin: b[k].o,
      level: null,
      evidence: [
        { label: `volume ${rv.toFixed(1)}× normal for the time of day`, ok: true },
        { label: `range ${(c.range / a).toFixed(1)}× the ${f.tf}m ATR, body ${Math.round(c.body * 100)}%`, ok: true },
        { label: "follow-through: next candle held the midpoint", ok: held ? true : null },
      ],
      risks: ["one big candle can be the end of a move (exhaustion)", "a close back through its midpoint cancels it"],
      relVol: rv,
    });
  }
  return null;
}

export function trendReversal(f: FastFrame, side: Side, a5: number): RadarSignal | null {
  const { s, t } = f;
  const b = s.bars;
  const d = side === "CE" ? 1 : -1;
  if (t < 30 || !(a5 > 0)) return null;
  // The run's extreme against this side (CE: the lowest low) within the last few candles.
  const ext = (k: number) => (d === 1 ? b[k].l : b[k].h);
  let lo = t;
  for (let k = t; k >= t - RADAR.revRecent; k--) if (d * (ext(k) - ext(lo)) < 0) lo = k;
  let hi = lo;
  for (let k = lo - 1; k >= lo - RADAR.revRunBars; k--) if (d * ((d === 1 ? b[k].h : b[k].l) - (d === 1 ? b[hi].h : b[hi].l)) > 0) hi = k;
  const top = d === 1 ? b[hi].h : b[hi].l;
  const run = d * (top - ext(lo));
  if (hi === lo || run < RADAR.revRunAtr5 * a5) return null;
  // The first strong candle in this side's direction from the extreme on.
  let r = -1;
  for (let k = lo; k <= t; k++) {
    const c = candle(f, k, d);
    if (c.body >= 0.5 && c.loc >= 0.7 && c.range >= (s.atr[k - 1] > 0 ? s.atr[k - 1] : Infinity)) {
      r = k;
      break;
    }
  }
  if (r < 0 || d * (b[t].c - ext(lo)) < 0.25 * run) return null;
  const half = ext(lo) + d * 0.5 * run;
  let conf = -1;
  for (let k = r; k <= t; k++) {
    const rv = s.relVol[k];
    if (d * (b[k].c - half) >= 0 && candle(f, k, d).body >= 0.5 && (rv === null || rv === undefined || rv >= 1.2)) {
      conf = k;
      break;
    }
  }
  const ran = d * (b[t].c - half) > RADAR.chaseAtr5 * a5 || d * (b[t].c - top) > 0;
  const rvR = s.relVol[r] ?? null;
  return sig(f, conf >= 0 ? conf : r, d, {
    source: "RADAR",
    kind: "trendReversal",
    side,
    status: conf >= 0 ? (ran ? "EXTENDED" : "CONFIRMED") : "DEVELOPING",
    detectedAt: closeTime(f, r),
    confirmedAt: conf >= 0 ? closeTime(f, conf) : null,
    trigger: `${f.tf}m close ${d === 1 ? "above" : "below"} ${half.toFixed(2)} (half of the ${(run / a5).toFixed(1)} ATR5 ${d === 1 ? "drop" : "rally"} won back)`,
    triggerPrice: half,
    invalidation: ext(lo) - d * 0.1 * a5,
    origin: ext(lo),
    level: null,
    evidence: [
      { label: `fast ${d === 1 ? "drop" : "rally"} of ${(run / a5).toFixed(1)} ATR5 in ${lo - hi} candles`, ok: true },
      { label: "strong reversal candle from the extreme", ok: true },
      { label: "volume above normal on the turn", ok: rvR === null ? null : rvR >= 1.2 },
      { label: "half of the run won back", ok: conf >= 0 },
    ],
    risks: ["a bounce inside a strong trend often fails at the halfway mark", "a new extreme cancels it"],
    relVol: rvR,
  });
}

export interface RetestLine {
  price: number;
  label: string;
  /** +1 = a line broken upwards (CE retest), -1 = downwards (PE). */
  dir: 1 | -1;
}

export function levelRetest(f: FastFrame, side: Side, lines: RetestLine[], a5: number): RadarSignal | null {
  const { s, t } = f;
  const b = s.bars;
  const d = side === "CE" ? 1 : -1;
  if (t < 25 || !(a5 > 0)) return null;
  for (const L of lines.filter((x) => x.dir === d)) {
    let brk = -1;
    for (let k = Math.max(1, t - RADAR.retestBars); k < t; k++)
      if (d * (b[k].c - L.price) > 0.1 * a5 && d * (b[k - 1].c - L.price) <= 0) {
        brk = k;
        break;
      }
    if (brk < 0) continue;
    let held = true;
    let touch = -1;
    for (let j = brk + 1; j <= t; j++) {
      if (d * (b[j].c - L.price) < -RADAR.retestHoldAtr5 * a5) held = false;
      if (touch < 0 && d * ((d === 1 ? b[j].l : b[j].h) - L.price) <= RADAR.retestTouchAtr5 * a5) touch = j;
    }
    if (!held) continue;
    const near = d * (b[t].c - L.price) <= 0.6 * a5;
    if (touch < 0 && !near) continue;
    let conf = -1;
    if (touch >= 0)
      for (let k = Math.max(touch + 1, t - RADAR.validBars + 1); k <= t; k++) {
        const c = candle(f, k, d);
        if (d * (b[k].c - (d === 1 ? b[touch].h : b[touch].l)) > 0 && c.body >= 0.5) {
          conf = k;
          break;
        }
      }
    const trig = touch >= 0 ? (d === 1 ? b[touch].h : b[touch].l) : L.price + d * RADAR.retestTouchAtr5 * a5;
    const ran = conf >= 0 && d * (b[t].c - trig) > RADAR.chaseAtr5 * a5;
    const k0 = conf >= 0 ? conf : touch >= 0 ? touch : t;
    return sig(f, k0, d, {
      source: "RADAR",
      kind: "retest",
      side,
      status: conf >= 0 ? (ran ? "EXTENDED" : "CONFIRMED") : touch >= 0 ? "DEVELOPING" : "EARLY",
      detectedAt: closeTime(f, touch >= 0 ? touch : t),
      confirmedAt: conf >= 0 ? closeTime(f, conf) : null,
      trigger: `${f.tf}m close ${d === 1 ? "above" : "below"} ${trig.toFixed(2)} after the retest of ${L.label}`,
      triggerPrice: trig,
      invalidation: L.price - d * RADAR.retestStopAtr5 * a5,
      origin: L.price,
      level: { price: L.price, label: L.label, strength: null },
      evidence: [
        { label: `broke ${L.label} and held it`, ok: true },
        { label: `came back to the line (within ${RADAR.retestTouchAtr5} ATR5)`, ok: touch >= 0 },
        { label: "strong close away from the retest", ok: conf >= 0 },
      ],
      risks: ["a retest that closes back inside the old range is a failed breakout", "late-day retests often drift"],
      relVol: s.relVol[k0] ?? null,
    });
  }
  return null;
}
