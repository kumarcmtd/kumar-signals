// FROZEN COPY of frontend/src/utils/aiBestRadar at commit d12a69f (the radar before this fix), kept ONLY so the audit can
// replay the old and the new radar on the same minutes. Not used by the app. Do not edit.
// AI-BEST Radar scan -- the ONE implementation the page and the backtest share: the V1 scanner and the V2 engines
// A / B / C on every fast frame (1m / 3m / 5m, both sides, before any gate), the radar's own three detectors, then
// the merge. 15-minute to 4-hour trends are context for the strength ranking only; they never block anything.

import type { Trend } from "../../../frontend/src/utils/aiBest/frames";
import type { FastFrame, Side } from "../../../frontend/src/utils/aiBest/kit";
import { scanFrame, type ScanCtx } from "../../../frontend/src/utils/aiBest/scan";
import { scanV2, type V2Ctx } from "../../../frontend/src/utils/aiBestV2/scanV2";
import { fromV1, fromV2, mergeSignals } from "./collect";
import { levelRetest, trendReversal, volumeThrust, type RetestLine } from "./detectors";
import type { RadarItem, RadarSignal } from "./kit";

export interface RadarScanCtx {
  atr5: number;
  v1: ScanCtx;
  v2: V2Ctx;
  /** Previous-day and opening-range lines a breakout can retest. */
  lines: RetestLine[];
  trend15: Trend;
  /** Which catalyst V1's impulse setup is reacting to (labels it news / weather / EIA). */
  catalystKind: "news" | "weather" | "eia" | null;
}

export function radarSignals(frames: FastFrame[], ctx: RadarScanCtx): RadarSignal[] {
  const out: RadarSignal[] = [];
  for (const f of frames) for (const s of scanFrame(f, ctx.v1)) out.push(fromV1(s, ctx.atr5, ctx.catalystKind, f));
  for (const o of scanV2(frames, ctx.v2)) out.push(fromV2(o));
  for (const f of frames)
    for (const side of ["CE", "PE"] as Side[])
      for (const s of [volumeThrust(f, side, ctx.atr5), trendReversal(f, side, ctx.atr5), levelRetest(f, side, ctx.lines, ctx.atr5)]) if (s) out.push(s);
  return out;
}

export function scanRadar(frames: FastFrame[], ctx: RadarScanCtx): RadarItem[] {
  if (!(ctx.atr5 > 0) || !frames.length) return [];
  return mergeSignals(radarSignals(frames, ctx), frames, ctx.atr5, ctx.trend15);
}

/** Retest lines from the previous session's high / low and today's completed opening ranges. */
export function retestLines(pdh: number | null, pdl: number | null, ranges: { label: string; hi: number; lo: number }[]): RetestLine[] {
  const out: RetestLine[] = [];
  if (pdh !== null) out.push({ price: pdh, label: "the previous day's high", dir: 1 });
  if (pdl !== null) out.push({ price: pdl, label: "the previous day's low", dir: -1 });
  for (const r of ranges) out.push({ price: r.hi, label: `the ${r.label} high`, dir: 1 }, { price: r.lo, label: `the ${r.label} low`, dir: -1 });
  return out;
}
