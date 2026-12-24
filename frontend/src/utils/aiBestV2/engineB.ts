// AI-BEST V2 Engine B -- STRONG SUPPORT / RESISTANCE, on the 3m and 5m frames, both sides independently. Only
// strong zones (zones.ts, strength 60+) and only the nearest one each way: the support under price for a CE
// reversal, the resistance above it for a CE break (mirrored for PE). Distances are in five-minute ATRs. No 1-hour
// or 4-hour confirmation.
//   sweep      price pierces the zone by 0.1 ATR5 (a liquidity sweep / failed breakdown) and closes back inside
//              within 6 candles: WATCH; CONFIRMED when a strong candle closes above the sweep candle and the zone.
//   rejection  price touches the zone (within 0.25 ATR5, no deep sweep), a rejection candle (wick >= 50% or an
//              engulfing body): WATCH; CONFIRMED on a strong close above the previous two candles' highs.
//   zoneBreak  an established zone gives way: a strong close 0.15 ATR5 through it on volume and range expansion:
//              CONFIRMED (support breaks -> PE, resistance breaks -> CE); WATCH while it is being pressed.
// The PE versions are exact mirrors.

import { candle, closeTime, type FastFrame, type Side } from "../aiBest/kit";
import { V2, type Opp } from "./kit";
import type { ZoneV2 } from "./zones";

export interface CtxB {
  atr5: number;
  zones: ZoneV2[];
}

const zoneLabel = (z: ZoneV2, kind: string) => `${kind} ${z.lower.toFixed(2)}–${z.upper.toFixed(2)} (strength ${z.strength}, ${z.tests} tests)`;

export function engineB(f: FastFrame, side: Side, ctx: CtxB): Opp[] {
  const { s, t } = f;
  const b = s.bars;
  const a5 = ctx.atr5;
  if (t < 20 || !(a5 > 0)) return [];
  const d = side === "CE" ? 1 : -1;
  const out: Opp[] = [];
  const price = b[t].c;
  const near = (x: number) => Math.abs(x - price) <= 3 * a5;
  const strong = ctx.zones.filter((z) => z.strength >= V2.zoneMinStrength);
  // Reversal: the nearest strong zone on the side price bounces from (support for CE: its lower edge is the line a
  // sweep pierces and price is back above it).
  const facing = strong.filter((z) => d * (price - (d === 1 ? z.lower : z.upper)) > 0 && (near(z.lower) || near(z.upper))).sort((p, q) => d * ((d === 1 ? q.lower : q.upper) - (d === 1 ? p.lower : p.upper)));
  for (const z of facing.slice(0, 1)) {
    const edgeIn = d === 1 ? z.lower : z.upper; // pierced by a sweep
    const edgeOut = d === 1 ? z.upper : z.lower; // the far edge a reversal closes beyond
    const ext = (k: number) => (d === 1 ? b[k].l : b[k].h);
    const opp = (id: Opp["id"], stage: Opp["stage"], detectedAt: number, confirmedAt: number | null, trigger: string, triggerPrice: number, invalidation: number, origin: number, kind: string, evidence: Opp["evidence"], risks: string[], k: number): Opp => {
      const c = candle(f, k, d);
      return { engine: "B", id, side, tf: f.tf, stage, detectedAt, confirmedAt, trigger, triggerPrice, price, invalidation, origin, level: { price: d === 1 ? z.upper : z.lower, label: zoneLabel(z, kind), strength: z.strength }, evidence, risks, relVol: s.relVol[k] ?? null, extended: stage === "CONFIRMED" && d * (price - triggerPrice) > V2.chaseAtr5 * a5, body: c.body, loc: c.loc };
    };
    // --- sweep & reclaim (failed breakdown below support / failed breakout above resistance)
    let sweep = -1;
    for (let k = Math.max(1, t - V2.reclaimBars); k <= t; k++) if (d * (edgeIn - ext(k)) >= V2.sweepAtr5 * a5 && d * (edgeIn - ext(k)) <= 2 * a5) sweep = k;
    if (sweep >= 0) {
      let reclaim = -1;
      for (let k = sweep; k <= t; k++)
        if (d * (b[k].c - edgeIn) > 0) {
          reclaim = k;
          break;
        }
      const lowest = d === 1 ? s.r.l.min(sweep, t) : s.r.h.max(sweep, t);
      // Confirmation: a close beyond the sweep candle (capped at 0.5 ATR5 past the zone) and the zone itself.
      const lvl = d === 1 ? Math.max(edgeOut, Math.min(b[sweep].h, edgeOut + 0.5 * a5)) : Math.min(edgeOut, Math.max(b[sweep].l, edgeOut - 0.5 * a5));
      let conf = -1;
      if (reclaim >= 0)
        for (let k = Math.max(reclaim, t - V2.validBars + 1); k <= t; k++) {
          const c = candle(f, k, d);
          if (d * (b[k].c - lvl) > 0 && c.body >= 0.4 && c.loc >= 0.6) {
            conf = k;
            break;
          }
        }
      const still = d * (b[t].c - edgeIn) > -0.25 * a5;
      if (reclaim >= 0 && still) {
        const ev = [
          { label: `${z.tests}-test ${d === 1 ? "support" : "resistance"} swept by ${(Math.abs(edgeIn - lowest) / a5).toFixed(2)} ATR5`, ok: true },
          { label: "closed back inside the zone (sweep reclaimed)", ok: true },
          { label: `${d === 1 ? "selling" : "buying"} absorbed: sweep candle closed in its ${d === 1 ? "upper" : "lower"} half`, ok: candle(f, sweep, d).loc >= 0.5 },
          { label: "volume above normal on the confirmation", ok: conf >= 0 ? (s.relVol[conf] === null ? null : (s.relVol[conf] as number) >= V2.relVol) : null },
        ];
        out.push(opp("sweep", conf >= 0 ? "CONFIRMED" : "WATCH", closeTime(f, sweep), conf >= 0 ? closeTime(f, conf) : null, `${f.tf}m close ${d === 1 ? "above" : "below"} ${lvl.toFixed(2)} after the sweep`, lvl, lowest - d * 0.1 * a5, lowest, d === 1 ? "support" : "resistance", ev, ["the sweep can be the first leg of a real breakdown", "a second sweep can take the stop"], conf >= 0 ? conf : t));
        continue;
      }
    }
    // --- rejection at the zone (no deep sweep)
    let touch = -1;
    for (let k = Math.max(1, t - 5); k <= t; k++) if (d * (ext(k) - edgeOut) <= V2.touchAtr5 * a5 && d * (ext(k) - edgeIn) > -V2.sweepAtr5 * a5) touch = touch < 0 ? k : touch;
    if (touch >= 0 && d * (b[t].c - edgeIn) > 0) {
      let rej = -1;
      for (let k = touch; k <= t; k++) {
        const c = candle(f, k, d);
        const engulf = d * (b[k].c - b[k].o) > 0 && d * (b[k].c - (d === 1 ? b[k - 1].h : b[k - 1].l)) > 0;
        if ((c.wick >= V2.rejectWick && c.loc >= 0.5) || engulf) {
          rej = k;
          break;
        }
      }
      if (rej >= 0) {
        let conf = -1;
        for (let k = Math.max(rej, t - V2.validBars + 1); k <= t; k++) {
          const c = candle(f, k, d);
          const lvl = d === 1 ? s.r.h.max(k - 2, k - 1) : s.r.l.min(k - 2, k - 1);
          if (d * (b[k].c - lvl) > 0 && c.body >= 0.5 && c.loc >= 0.6) {
            conf = k;
            break;
          }
        }
        const k0 = conf >= 0 ? conf : t;
        const lvl = d === 1 ? s.r.h.max(k0 - 2, k0 - 1) : s.r.l.min(k0 - 2, k0 - 1);
        const lowest = d === 1 ? s.r.l.min(touch, t) : s.r.h.max(touch, t);
        // Pressure weakening: the approach candles shrank into the zone.
        const shrink = touch >= 4 && b[touch].h - b[touch].l <= ((b[touch - 3].h - b[touch - 3].l + b[touch - 2].h - b[touch - 2].l) / 2) * 1.2;
        const ev = [
          { label: `touched a ${z.tests}-test ${d === 1 ? "support" : "resistance"} (strength ${z.strength})`, ok: true },
          { label: "rejection wick or engulfing candle", ok: true },
          { label: `${d === 1 ? "selling" : "buying"} pressure weakening into the zone`, ok: shrink },
          { label: "volume above normal on the confirmation", ok: conf >= 0 ? (s.relVol[conf] === null ? null : (s.relVol[conf] as number) >= V2.relVol) : null },
        ];
        out.push(opp("rejection", conf >= 0 ? "CONFIRMED" : "WATCH", closeTime(f, rej), conf >= 0 ? closeTime(f, conf) : null, `${f.tf}m close ${d === 1 ? "above" : "below"} ${lvl.toFixed(2)} (the last two candles' ${d === 1 ? "highs" : "lows"})`, lvl, edgeIn - d * 0.1 * a5, lowest, d === 1 ? "support" : "resistance", ev, ["the zone can still break on the next push", "a weak bounce can stall under the next level"], k0));
        continue;
      }
    }
  }
  // --- zone break: support gives way -> PE; resistance gives way -> CE (the side's own direction). The nearest
  //     strong zone whose far edge is within 2 ATR5 of price (just broken, or still ahead).
  const breakable = strong.filter((z) => Math.abs((d === 1 ? z.upper : z.lower) - price) <= 2 * a5).sort((p, q) => Math.abs((d === 1 ? p.upper : p.lower) - price) - Math.abs((d === 1 ? q.upper : q.lower) - price));
  for (const z of breakable.slice(0, 1)) {
    const edge = d === 1 ? z.upper : z.lower;
    let brk = -1;
    for (let k = Math.max(1, t - V2.validBars + 1); k <= t; k++) {
      const c = candle(f, k, d);
      const before = d * (b[k - 1].c - edge) <= 0;
      const strong = c.body >= 0.5 && c.loc >= 0.6;
      const expand = (s.relVol[k] === null || (s.relVol[k] as number) >= V2.relVol) && c.range >= (s.atr[k - 1] > 0 ? s.atr[k - 1] : Infinity);
      if (before && d * (b[k].c - edge) >= V2.breakAtr5 * a5 && strong && expand) {
        brk = k;
        break;
      }
    }
    const kind = d === 1 ? "resistance" : "support";
    if (brk >= 0) {
      const c = candle(f, brk, d);
      out.push({
        engine: "B",
        id: "zoneBreak",
        side,
        tf: f.tf,
        stage: "CONFIRMED",
        detectedAt: closeTime(f, brk),
        confirmedAt: closeTime(f, brk),
        trigger: `${f.tf}m close ${d === 1 ? "above" : "below"} ${(edge + d * V2.breakAtr5 * a5).toFixed(2)} through the ${kind}`,
        triggerPrice: edge + d * V2.breakAtr5 * a5,
        price,
        invalidation: (d === 1 ? z.lower : z.upper) - d * 0.1 * a5,
        origin: edge,
        level: { price: edge, label: zoneLabel(z, kind), strength: z.strength },
        evidence: [
          { label: `an established ${kind} (${z.tests} tests) gave way`, ok: true },
          { label: "strong close through it", ok: true },
          { label: "volume above normal", ok: s.relVol[brk] === null ? null : (s.relVol[brk] as number) >= V2.relVol },
        ],
        risks: ["a close back inside the zone makes it a failed break", "breaks late in a move often snap back"],
        relVol: s.relVol[brk] ?? null,
        extended: d * (price - edge) > V2.chaseAtr5 * a5 + V2.breakAtr5 * a5,
        body: c.body,
        loc: c.loc,
      });
    } else {
      // Pressed twice in the last 10 candles with the bounces fading: WATCH.
      let presses = 0;
      for (let k = Math.max(1, t - 9); k <= t; k++) if (Math.abs((d === 1 ? b[k].h : b[k].l) - edge) <= V2.touchAtr5 * a5) presses++;
      if (presses >= 2 && d * (b[t].c - edge) <= 0 && d * (b[t].c - edge) >= -0.5 * a5) {
        const c = candle(f, t, d);
        out.push({ engine: "B", id: "zoneBreak", side, tf: f.tf, stage: "WATCH", detectedAt: closeTime(f, t), confirmedAt: null, trigger: `${f.tf}m close ${d === 1 ? "above" : "below"} ${(edge + d * V2.breakAtr5 * a5).toFixed(2)} on a strong candle`, triggerPrice: edge + d * V2.breakAtr5 * a5, price, invalidation: (d === 1 ? z.lower : z.upper) - d * 0.1 * a5, origin: edge, level: { price: edge, label: zoneLabel(z, kind), strength: z.strength }, evidence: [{ label: `${kind} pressed ${presses} times in 10 candles`, ok: true }], risks: ["pressing a strong zone often ends in a rejection instead"], relVol: s.relVol[t] ?? null, extended: false, body: c.body, loc: c.loc });
      }
    }
  }
  return out;
}
