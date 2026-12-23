// Rupee prices without the yearly USDINR step (forensic audit; audit only -- the app never uses this).
// The harness scales every candle by its calendar year's average USDINR (scripts/lab-data.ts usdinrAt), so each
// 1 January the rupee price jumps by the change in the yearly average (up to +6.8%, in 2022): a move no MCX
// contract made, which the indicators read as a sudden rally. smoothFx rescales each candle to a rate that moves
// in straight lines between the yearly averages placed on 1 July -- the same averages, without the step.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { usdinrAt } from "../lab-data";

const mid = (y: number) => Date.UTC(y, 6, 1);
const avg = (y: number) => usdinrAt(mid(y));

/** USDINR at `ms`, interpolated between the yearly averages (flat beyond the table). */
export function smoothUsdinr(ms: number): number {
  const y = new Date(ms).getUTCFullYear();
  const [a, b] = ms < mid(y) ? [y - 1, y] : [y, y + 1];
  const f = (ms - mid(a)) / (mid(b) - mid(a));
  return avg(a) + f * (avg(b) - avg(a));
}

/** The same candles at the smooth rate (each candle keeps its own shape; only the yearly step is removed). */
export function smoothFx(bars: Bar[]): Bar[] {
  return bars.map((b) => {
    const k = smoothUsdinr(b.t) / usdinrAt(b.t);
    return { ...b, o: b.o * k, h: b.h * k, l: b.l * k, c: b.c * k };
  });
}

/** The jump in the harness's rupee prices at each 1 January from y0+1 to y1, in % ([year, step]). */
export function fxSteps(y0: number, y1: number): [number, number][] {
  const out: [number, number][] = [];
  for (let y = y0 + 1; y <= y1; y++) out.push([y, Math.round((avg(y) / avg(y - 1) - 1) * 1000) / 10]);
  return out;
}
