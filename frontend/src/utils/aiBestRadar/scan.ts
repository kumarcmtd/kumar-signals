// AI-BEST Radar scan -- the ONE implementation the page and the backtest share: the V1 scanner and the V2 engines
// A / B / C on every fast frame (1m / 3m / 5m, both sides, before any gate), the radar's own three detectors, then
// the merge. 15-minute to 4-hour trends are context for the strength ranking only; they never block anything.

import type { Trend } from "../aiBest/frames";
import type { BestSym, FastFrame, Side } from "../aiBest/kit";
import { reversal } from "../aiBest/reversal";
import { scanFrame, type ScanCtx } from "../aiBest/scan";
import { engineB } from "../aiBestV2/engineB";
import type { Opp } from "../aiBestV2/kit";
import { scanV2, type V2Ctx } from "../aiBestV2/scanV2";
import { fromV1, fromV2, mergeSignals } from "./collect";
import { levelRetest, trendReversal, volumeThrust, type RetestLine } from "./detectors";
import { RADAR, type RadarItem, type RadarSignal } from "./kit";

export interface RadarScanCtx {
  atr5: number;
  v1: ScanCtx;
  v2: V2Ctx;
  /** Previous-day and opening-range lines a breakout can retest. */
  lines: RetestLine[];
  trend15: Trend;
  /** Which catalyst V1's impulse setup is reacting to (labels it news / weather / EIA). */
  catalystKind: "news" | "weather" | "eia" | null;
  /** The finished 15-minute frame: reversals only (support bounce, resistance rejection, sweeps, sudden reversal)
   *  -- an extra observation, never a filter on the faster frames. */
  f15?: FastFrame | null;
  /** The market (for its own low-evidence list, evidence.ts). */
  sym?: BestSym;
}

/** A headline or forecast revision alone is not an opportunity: V2's news / weather reaction appears on the radar
 *  only once price has moved its way by the reaction threshold (or confirmed). EIA and V1's impulse already need a
 *  move. */
const reacted = (o: Opp) => o.engine !== "C" || o.id === "eia" || o.stage === "CONFIRMED" || (o.side === "CE" ? 1 : -1) * (o.price - o.triggerPrice) >= 0;

export function radarSignals(frames: FastFrame[], ctx: RadarScanCtx): RadarSignal[] {
  const out: RadarSignal[] = [];
  // Strong levels only: a zone needs at least two genuine tests (one swing point is not support / resistance).
  const b = { ...ctx.v2.b, zones: ctx.v2.b.zones.filter((z) => z.tests >= RADAR.minZoneTests) };
  const v2 = { ...ctx.v2, b };
  for (const f of frames) for (const s of scanFrame(f, ctx.v1)) out.push(fromV1(s, ctx.atr5, ctx.catalystKind, f));
  for (const o of scanV2(frames, v2)) if (reacted(o)) out.push(fromV2(o));
  for (const f of frames)
    for (const side of ["CE", "PE"] as Side[])
      for (const s of [volumeThrust(f, side, ctx.atr5), trendReversal(f, side, ctx.atr5), levelRetest(f, side, ctx.lines, ctx.atr5)]) if (s) out.push(s);
  const f15 = ctx.f15;
  if (f15 && f15.t >= 40)
    for (const side of ["CE", "PE"] as Side[]) {
      const r = reversal(f15, side, ctx.v1.levels, ctx.v1.vwapAt);
      if (r) out.push(fromV1(r, ctx.atr5, ctx.catalystKind, f15));
      for (const o of engineB(f15, side, b)) if (o.id !== "zoneBreak") out.push(fromV2(o));
      const tr = trendReversal(f15, side, ctx.atr5);
      if (tr) out.push(tr);
    }
  return out;
}

export function scanRadar(frames: FastFrame[], ctx: RadarScanCtx): RadarItem[] {
  if (!(ctx.atr5 > 0) || !frames.length) return [];
  return mergeSignals(radarSignals(frames, ctx), ctx.f15 ? [...frames, ctx.f15] : frames, ctx.atr5, ctx.trend15, ctx.sym);
}

/** Retest lines from the previous session's high / low and today's completed opening ranges. */
export function retestLines(pdh: number | null, pdl: number | null, ranges: { label: string; hi: number; lo: number }[]): RetestLine[] {
  const out: RetestLine[] = [];
  if (pdh !== null) out.push({ price: pdh, label: "the previous day's high", dir: 1 });
  if (pdl !== null) out.push({ price: pdl, label: "the previous day's low", dir: -1 });
  for (const r of ranges) out.push({ price: r.hi, label: `the ${r.label} high`, dir: 1 }, { price: r.lo, label: `the ${r.label} low`, dir: -1 });
  return out;
}
