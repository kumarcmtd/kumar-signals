// AI-BEST rapid continuation: an early, price-led breakdown / breakout detector.
// It supplements (does not replace) the established V1 patterns. It is deliberately restricted to 1m / 3m
// finished candles and still passes through the normal option-liquidity, ₹2,000-per-lot target and risk gates.
// This is experimental until actual MCX option-quote replay validates it.

import { atrBefore } from "../radar/series";
import { candle, closeTime, type FastFrame, type Setup, type Side } from "./kit";

const WATCH_MOVE_ATR5 = 0.35;
const TRIGGER_MOVE_ATR5 = 0.55;
const EXTENDED_MOVE_ATR5 = 1.5;

export function rapidContinuation(f: FastFrame, side: Side, atr5: number): Setup | null {
  if ((f.tf !== 1 && f.tf !== 3) || !(atr5 > 0)) return null;
  const { s, t } = f;
  const b = s.bars;
  const lookback = f.tf === 1 ? 5 : 3;
  const rangeBars = f.tf === 1 ? 8 : 5;
  if (t < Math.max(25, lookback + rangeBars + 2)) return null;

  const d: 1 | -1 = side === "CE" ? 1 : -1;
  const a = atrBefore(s, t);
  if (!(a > 0)) return null;

  const from = t - lookback;
  const moveAtr5 = (d * (b[t].c - b[from].c)) / atr5;
  if (moveAtr5 < WATCH_MOVE_ATR5) return null;

  const start = t - rangeBars;
  let boundary = d === 1 ? -Infinity : Infinity;
  for (let k = start; k < t; k++) {
    boundary = d === 1 ? Math.max(boundary, b[k].h) : Math.min(boundary, b[k].l);
  }
  const breakDistance = d * (b[t].c - boundary);
  const brokeRange = breakDistance >= 0.05 * a;

  let directionalCloses = 0;
  for (let k = Math.max(1, t - 2); k <= t; k++) {
    if (d * (b[k].c - b[k - 1].c) > 0) directionalCloses++;
  }
  const sequence = directionalCloses >= 2;
  const current = candle(f, t, d);
  const strongClose = current.body >= 0.45 && current.loc >= 0.65;
  const expansion = s.atr20[t] > 0 && s.atr5[t] / s.atr20[t] >= 1.05;
  const rv = s.relVol[t] ?? null;
  const participation = expansion || (rv !== null && rv >= 1.1);

  const confirmed =
    moveAtr5 >= TRIGGER_MOVE_ATR5 &&
    brokeRange &&
    sequence &&
    strongClose &&
    participation;
  if (!confirmed && !sequence) return null;

  const stage = confirmed
    ? moveAtr5 >= EXTENDED_MOVE_ATR5
      ? "EXTENDED"
      : "TRIGGERED"
    : "WATCH";

  // A nearby three-candle swing is used for invalidation; the plan still checks the
  // resulting stop distance and reward:risk before it can become a paper option call.
  let invalidation = d === 1 ? Infinity : -Infinity;
  for (let k = Math.max(0, t - 2); k < t; k++) {
    invalidation = d === 1 ? Math.min(invalidation, b[k].l) : Math.max(invalidation, b[k].h);
  }
  invalidation -= d * 0.15 * a;

  const trigger = `${f.tf}m close ${d === 1 ? "above" : "below"} the prior ${rangeBars}-bar range (${boundary.toFixed(2)}) after a ${lookback}-bar directional push`;
  return {
    id: "rapidContinuation",
    side,
    tf: f.tf,
    stage,
    watchAt: closeTime(f, from),
    triggerAt: confirmed ? closeTime(f, t) : null,
    trigger,
    price: b[t].c,
    confirm: boundary + d * 0.05 * a,
    invalidation,
    level: null,
    atr: a,
    evidence: [
      { label: `directional move ${moveAtr5.toFixed(2)} ATR5 over ${lookback} candles`, ok: true },
      { label: `close beyond prior ${rangeBars}-bar range`, ok: brokeRange },
      { label: `directional sequence: ${directionalCloses} of last 3 closes`, ok: sequence },
      { label: "strong candle body and close near the extreme", ok: strongClose },
      { label: "range expansion or relative volume above normal", ok: participation },
    ],
    relVol: rv,
  };
}
