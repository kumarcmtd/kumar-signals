// AI-BEST backtest data (GitHub Actions only): Dukascopy's free 1-MINUTE history for the CFDs that follow the front
// NYMEX contracts (light crude, natural gas), cut to MCX hours and turned into rupees at a USDINR that moves in a
// straight line between yearly averages (no 1 January jump). An empty download stops the run -- it never tests on
// nothing. Prints aggregates only (the logs are public).

import { createRequire } from "node:module";
import type { Bar } from "../../frontend/src/utils/strategy/series";
import { inMcxHours } from "../lab-data";
import { smoothUsdinr } from "../audit/fx";

export async function minuteBars(instrument: "lightcmdusd" | "gascmdusd", fromIso: string, toIso: string, log: (s: string) => void): Promise<Bar[]> {
  const dir = process.env.DUKA_DIR;
  if (!dir) throw new Error("DUKA_DIR is not set");
  const { getHistoricalRates } = createRequire(`${dir}/package.json`)("dukascopy-node");
  const base = {
    instrument,
    timeframe: "m1",
    format: "json",
    priceType: "bid",
    volumes: true,
    batchSize: 10,
    pauseBetweenBatchesMs: 500,
    retryCount: 4,
    pauseBetweenRetriesMs: 2000,
    ...(process.env.DUKA_CACHE ? { useCache: true, cacheFolderPath: process.env.DUKA_CACHE } : {}),
  };
  const out: Bar[] = [];
  const end = new Date(toIso);
  let start = new Date(fromIso);
  let empty = 0;
  while (start < end) {
    const stop = new Date(Math.min(end.getTime(), Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 3, 1)));
    const t0 = Date.now();
    const rows: any[] = await getHistoricalRates({ ...base, dates: { from: start, to: stop }, failAfterRetryCount: false });
    let kept = 0;
    for (const r of rows ?? []) {
      const ms = Number(r.timestamp);
      if (![r.open, r.high, r.low, r.close].every((x) => typeof x === "number" && Number.isFinite(x) && x > 0)) continue;
      if (!inMcxHours(ms)) continue;
      const fx = smoothUsdinr(ms);
      out.push({ t: ms, o: r.open * fx, h: r.high * fx, l: r.low * fx, c: r.close * fx, v: Number(r.volume) || 0 });
      kept++;
    }
    log(`${instrument} ${start.toISOString().slice(0, 10)}..${stop.toISOString().slice(0, 10)}: ${rows?.length ?? 0} rows, ${kept} in MCX hours, ${Math.round((Date.now() - t0) / 1000)}s`);
    if (!rows?.length && ++empty >= 2) throw new Error(`Dukascopy returned no 1-minute data for ${instrument} -- stopping instead of testing on nothing`);
    start = stop;
  }
  out.sort((a, b) => a.t - b.t);
  return out.filter((b, i) => i === 0 || b.t !== out[i - 1].t);
}

/** Synthetic minutes for a harness check without network (random walk with drift bursts; never a result). */
export function synthMinutes(fromIso: string, days: number, start: number, step: number): Bar[] {
  let seed = 17;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Bar[] = [];
  let p = start;
  let t = Date.parse(fromIso);
  for (let d = 0; d < days * 1440; d++, t += 60_000) {
    if (!inMcxHours(t)) continue;
    const o = p;
    p = Math.max(start * 0.3, p + (rnd() - 0.5) * step + (Math.floor(t / 3_600_000) % 7 === 0 ? step * 0.3 : 0));
    out.push({ t, o, h: Math.max(o, p) + rnd() * step * 0.4, l: Math.min(o, p) - rnd() * step * 0.4, c: p, v: 50 + Math.round(rnd() * 300) });
  }
  return out;
}
