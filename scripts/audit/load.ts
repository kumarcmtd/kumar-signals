// The price history and replay market every audit runner uses (as quant.ts and reality.ts load it):
// Dukascopy 5-minute candles cut to MCX hours (or synthetic prices for a harness test), sorted, one per
// time; incomplete or mostly flat sessions take no new trades; EIA report windows block entries.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { mcxCloseMinutes } from "../../frontend/src/utils/mcxSession";
import { dukascopyStrict } from "./data";
import { releaseTimes, toBar } from "./existing";
import { buildMarket, istDay } from "./market";
import type { Market } from "./sim";
import { synthBars } from "./synth";
import type { Sym } from "./model";

const IST_MS = 5.5 * 3600_000;

export interface Loaded {
  bars: Bar[];
  ts: number[];
  m: Market;
  releases: number[];
  /** First signal time used (30 days of warm-up). */
  from: number;
}

export async function loadMarket(sym: Sym, fromIso: string, toIso: string, synth: boolean, log: (s: string) => void): Promise<Loaded> {
  const raw = synth ? synthBars(sym, fromIso, Number(process.env.LAB_SYNTH_DAYS || 160)) : (await dukascopyStrict(sym === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", fromIso, toIso, log)).map(toBar);
  const bars = [...raw].sort((a, b) => a.t - b.t).filter((b, i, a) => i === 0 || b.t !== a[i - 1].t);
  const per = new Map<number, { n: number; flat: number; t: number }>();
  for (const b of bars) {
    const x = per.get(istDay(b.t)) ?? { n: 0, flat: 0, t: b.t };
    x.n++;
    if (b.h === b.l) x.flat++;
    per.set(istDay(b.t), x);
  }
  const bad = new Set<number>();
  for (const [d, x] of per) {
    const ist = new Date(x.t + IST_MS);
    const expected = (mcxCloseMinutes(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 540) / 5;
    if (x.n < 0.7 * expected || x.flat > 0.3 * x.n) bad.add(d);
  }
  const releases = releaseTimes(sym, bars[0].t, bars[bars.length - 1].t).sort((a, b) => a - b);
  const m = buildMarket(sym, bars, releases);
  for (let i = 0; i < bars.length; i++) if (bad.has(m.day[i])) m.eventBlock[i] = 1;
  return { bars, ts: bars.map((b) => b.t), m, releases, from: bars[0].t + 30 * 86_400_000 };
}
