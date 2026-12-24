// AI-BEST levels, as known at a given candle: session VWAP (from 1-minute candles with volume -- none is invented
// when the feed has no volume), today's high and low, the previous session's high and low, and support /
// resistance zones from the 15-minute chart (the radar's swing-point zones, tested twice or more).

import type { Bar } from "../strategy/series";
import type { Series } from "../radar/series";
import { zonesAt } from "../radar/zones";
import type { Level } from "./kit";

const IST_MS = 5.5 * 3600_000;
export const istDay = (t: number) => Math.floor((t + IST_MS) / 86_400_000);

/** VWAP of each 1-minute candle since its session began; NaN while the session has no volume yet. */
export function sessionVwap(bars: Bar[]): number[] {
  const out = new Array<number>(bars.length).fill(NaN);
  let day = -1;
  let pv = 0;
  let v = 0;
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    const d = istDay(b.t);
    if (d !== day) {
      day = d;
      pv = 0;
      v = 0;
    }
    if (b.v > 0) {
      pv += ((b.h + b.l + b.c) / 3) * b.v;
      v += b.v;
    }
    out[i] = v > 0 ? pv / v : NaN;
  }
  return out;
}

/** Today's high / low up to candle t and the previous session's high / low (null when not in the data). */
export function dayLevels(bars: Bar[], t: number): { dayHigh: number; dayLow: number; pdh: number | null; pdl: number | null; dayStart: number } {
  const d = istDay(bars[t].t);
  let i = t;
  while (i > 0 && istDay(bars[i - 1].t) === d) i--;
  let dayHigh = -Infinity;
  let dayLow = Infinity;
  for (let k = i; k <= t; k++) {
    dayHigh = Math.max(dayHigh, bars[k].h);
    dayLow = Math.min(dayLow, bars[k].l);
  }
  let pdh: number | null = null;
  let pdl: number | null = null;
  if (i > 0) {
    const pd = istDay(bars[i - 1].t);
    let hi = -Infinity;
    let lo = Infinity;
    for (let k = i - 1; k >= 0 && istDay(bars[k].t) === pd; k--) {
      hi = Math.max(hi, bars[k].h);
      lo = Math.min(lo, bars[k].l);
    }
    pdh = hi;
    pdl = lo;
  }
  return { dayHigh, dayLow, pdh, pdl, dayStart: i };
}

/** Support and resistance zones on the 15-minute chart at its candle t15 (tested twice or more, holding their role). */
export function zoneLevels(s15: Series, t15: number): Level[] {
  if (t15 < 30 || !(s15.atr[t15] > 0)) return [];
  return zonesAt(s15.bars, s15.r, s15.piv, s15.atr[t15], t15)
    .filter((z) => z.tests >= 2 && z.status !== "broken")
    .map((z) => (z.role === "support" ? { price: z.upper, kind: "support" as const, tests: z.tests, label: `support tested ${z.tests}×` } : { price: z.lower, kind: "resistance" as const, tests: z.tests, label: `resistance tested ${z.tests}×` }));
}

/** Every level that can act as support / resistance at once, nearest first relative to `price`. */
export function allLevels(zones: Level[], day: ReturnType<typeof dayLevels>, vwap: number): Level[] {
  const out: Level[] = [...zones];
  if (day.pdh !== null) out.push({ price: day.pdh, kind: "pdh", tests: 1, label: "previous day high" });
  if (day.pdl !== null) out.push({ price: day.pdl, kind: "pdl", tests: 1, label: "previous day low" });
  out.push({ price: day.dayHigh, kind: "dayHigh", tests: 1, label: "today's high" }, { price: day.dayLow, kind: "dayLow", tests: 1, label: "today's low" });
  if (Number.isFinite(vwap)) out.push({ price: vwap, kind: "vwap", tests: 1, label: "VWAP" });
  return out;
}

/** Levels below price that can hold as support (and above as resistance), nearest first. */
export function levelsAround(levels: Level[], price: number): { below: Level[]; above: Level[] } {
  return { below: levels.filter((l) => l.price <= price).sort((a, b) => b.price - a.price), above: levels.filter((l) => l.price > price).sort((a, b) => a.price - b.price) };
}
