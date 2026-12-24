// AI-BEST V2 Engine C -- CATALYST + MARKET REACTION, on 1-minute candles. A catalyst alone never trades:
//   news     a fresh, material, directional, non-recycled story (Crude mostly; NG storage / LNG news too)
//   weather  an agreed GFS + ECMWF degree-day revision (Natural Gas)
//   eia      the EIA report: the first 5 minutes after the release set the direction (1 ATR5 or nothing)
// CONFIRMED only when price has moved 0.5 ATR5 the catalyst's way since it became known and a strong candle closes
// at a new extreme since then. Moved 2 ATR5 already = "the market has already reacted" (extended, no chase);
// moved 0.5 ATR5 AGAINST a headline = the market is rejecting it (nothing).

import type { Catalyst } from "../aiBest/impulse";
import { candle, closeTime, type FastFrame, type Side } from "../aiBest/kit";
import { V2, type Opp } from "./kit";

export interface CtxC {
  atr5: number;
  news: Catalyst | null;
  weather: Catalyst | null;
  eiaAt: number | null;
}

/** Index of the first 1-minute candle starting at or after `at` (-1 if none yet). */
function firstAfter(f: FastFrame, at: number): number {
  const b = f.s.bars;
  let lo = 0;
  let hi = f.t + 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (b[mid].t < at) lo = mid + 1;
    else hi = mid;
  }
  return lo <= f.t ? lo : -1;
}

function reaction(f: FastFrame, side: Side, cat: Catalyst, id: "news" | "weather", windowMin: number, a5: number): Opp | null {
  const d = side === "CE" ? 1 : -1;
  if (cat.dir !== d) return null;
  const { s, t } = f;
  const b = s.bars;
  const nowT = closeTime(f, t);
  if (nowT < cat.at || nowT - cat.at > windowMin * 60_000) return null;
  const c0 = firstAfter(f, cat.at);
  if (c0 < 0) return null;
  const p0 = b[c0].o;
  const against = d === 1 ? p0 - s.r.l.min(c0, t) : s.r.h.max(c0, t) - p0;
  if (against >= V2.reactionAtr5 * a5 && d * (b[t].c - p0) < V2.reactionAtr5 * a5) return null;
  let conf = -1;
  for (let k = Math.max(c0 + 1, t - V2.validBars + 1); k <= t; k++) {
    const prior = d === 1 ? s.r.h.max(c0, k - 1) : s.r.l.min(c0, k - 1);
    const c = candle(f, k, d);
    if (d * (b[k].c - prior) > 0 && d * (b[k].c - p0) >= V2.reactionAtr5 * a5 && c.body >= 0.5) {
      conf = k;
      break;
    }
  }
  const k = conf >= 0 ? conf : t;
  const c = candle(f, k, d);
  const moved = d * (b[t].c - p0);
  return {
    engine: "C",
    id,
    side,
    tf: 1,
    stage: conf >= 0 ? "CONFIRMED" : "WATCH",
    detectedAt: Math.max(cat.at, closeTime(f, c0)),
    confirmedAt: conf >= 0 ? closeTime(f, conf) : null,
    trigger: `1m close at a new ${d === 1 ? "high" : "low"} since the ${id === "news" ? "headline" : "revision"}, ${V2.reactionAtr5} ATR5 ${d === 1 ? "above" : "below"} ${p0.toFixed(2)}`,
    triggerPrice: p0 + d * V2.reactionAtr5 * a5,
    price: b[t].c,
    invalidation: p0 - d * 0.1 * a5,
    origin: p0,
    level: { price: p0, label: `price when it became known (${p0.toFixed(2)})`, strength: null },
    evidence: [
      { label: `catalyst: ${cat.label}`, ok: true },
      { label: `market reacted ${(moved / a5).toFixed(1)} ATR5 its way`, ok: moved >= V2.reactionAtr5 * a5 },
      { label: "volume above normal on the confirmation", ok: s.relVol[k] === null ? null : (s.relVol[k] as number) >= V2.relVol },
    ],
    risks: [id === "news" ? "headlines get denied, revised or priced in within minutes" : "the next model run can reverse the revision", "a reaction that stalls at a level often fades"],
    relVol: s.relVol[k] ?? null,
    extended: conf >= 0 && moved > V2.farAtr5 * a5,
    body: c.body,
    loc: c.loc,
  };
}

function eia(f: FastFrame, side: Side, at: number, a5: number): Opp | null {
  const d = side === "CE" ? 1 : -1;
  const { s, t } = f;
  const b = s.bars;
  const nowT = closeTime(f, t);
  if (nowT < at + 5 * 60_000 || nowT - at > V2.catalystMin * 60_000) return null;
  const c0 = firstAfter(f, at);
  if (c0 < 0 || c0 + 4 > t) return null;
  const p0 = b[c0].o;
  const first = b[c0 + 4].c - p0;
  if (Math.sign(first) !== d || Math.abs(first) < a5) return null;
  const hi5 = d === 1 ? s.r.h.max(c0, c0 + 4) : s.r.l.min(c0, c0 + 4);
  const lo5 = d === 1 ? s.r.l.min(c0, c0 + 4) : s.r.h.max(c0, c0 + 4);
  let conf = -1;
  for (let k = Math.max(c0 + 5, t - V2.validBars + 1); k <= t; k++) {
    const c = candle(f, k, d);
    if (d * (b[k].c - (d === 1 ? s.r.h.max(c0, k - 1) : s.r.l.min(c0, k - 1))) > 0 && c.body >= 0.5) {
      conf = k;
      break;
    }
  }
  const k = conf >= 0 ? conf : t;
  const c = candle(f, k, d);
  return {
    engine: "C",
    id: "eia",
    side,
    tf: 1,
    stage: conf >= 0 ? "CONFIRMED" : "WATCH",
    detectedAt: closeTime(f, c0 + 4),
    confirmedAt: conf >= 0 ? closeTime(f, conf) : null,
    trigger: `1m close beyond ${hi5.toFixed(2)} (the first five minutes after the report)`,
    triggerPrice: hi5,
    price: b[t].c,
    invalidation: (hi5 + lo5) / 2,
    origin: p0,
    level: { price: hi5, label: "EIA first-five-minute extreme", strength: null },
    evidence: [
      { label: `first 5 minutes after the report: ${(first / a5).toFixed(1)} ATR5`, ok: true },
      { label: "continuation beyond the first push", ok: conf >= 0 },
    ],
    risks: ["report spikes reverse often in the first half hour", "spreads widen around the release"],
    relVol: s.relVol[k] ?? null,
    extended: conf >= 0 && d * (b[t].c - p0) > 2.5 * a5,
    body: c.body,
    loc: c.loc,
  };
}

export function engineC(f: FastFrame, side: Side, ctx: CtxC): Opp[] {
  if (f.tf !== 1 || f.t < 30 || !(ctx.atr5 > 0)) return [];
  const out: (Opp | null)[] = [];
  if (ctx.news) out.push(reaction(f, side, ctx.news, "news", V2.catalystMin, ctx.atr5));
  if (ctx.weather) out.push(reaction(f, side, ctx.weather, "weather", 60, ctx.atr5));
  if (ctx.eiaAt !== null) out.push(eia(f, side, ctx.eiaAt, ctx.atr5));
  return out.filter((x): x is Opp => x !== null);
}
