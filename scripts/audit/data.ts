// Years of 5-minute Crude / NG candles for the audit (GitHub Actions only):
// Dukascopy's free history (CFDs that follow the front NYMEX contract), cut
// to MCX hours and scaled to rupees at each year's average USDINR -- the same
// treatment as the rules lab. Unlike before, an empty download is an ERROR,
// not a silent "no trades": the last run got zero rows for every period and
// said nothing.

import { createRequire } from "node:module";
import type { Candle } from "../../frontend/src/types";
import { inMcxHours, usdinrAt } from "../lab-data";

export async function dukascopyStrict(instrument: "lightcmdusd" | "gascmdusd", fromIso: string, toIso: string, log: (s: string) => void): Promise<Candle[]> {
  const dir = process.env.DUKA_DIR;
  if (!dir) throw new Error("DUKA_DIR is not set");
  const { getHistoricalRates } = createRequire(`${dir}/package.json`)("dukascopy-node");
  const base = {
    instrument,
    timeframe: "m5",
    format: "json",
    priceType: "bid",
    volumes: true,
    batchSize: 10,
    pauseBetweenBatchesMs: 600,
    retryCount: 4,
    pauseBetweenRetriesMs: 2000,
    ...(process.env.DUKA_CACHE ? { useCache: true, cacheFolderPath: process.env.DUKA_CACHE } : {}),
  };
  const out: Candle[] = [];
  const end = new Date(toIso);
  let start = new Date(fromIso);
  let empty = 0;
  while (start < end) {
    const stop = new Date(Math.min(end.getTime(), Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 6, 1)));
    const t0 = Date.now();
    const rows: any[] = await getHistoricalRates({ ...base, dates: { from: start, to: stop }, failAfterRetryCount: false });
    let kept = 0;
    for (const r of rows ?? []) {
      const ms = Number(r.timestamp);
      if (![r.open, r.high, r.low, r.close].every((x) => typeof x === "number" && Number.isFinite(x) && x > 0)) continue;
      if (!inMcxHours(ms)) continue;
      const fx = usdinrAt(ms);
      out.push({ date: new Date(ms).toISOString(), open: r.open * fx, high: r.high * fx, low: r.low * fx, close: r.close * fx, volume: Number(r.volume) || 0 });
      kept++;
    }
    log(`${instrument} ${start.toISOString().slice(0, 10)}..${stop.toISOString().slice(0, 10)}: ${rows?.length ?? 0} rows, ${kept} in MCX hours, ${Math.round((Date.now() - t0) / 1000)}s`);
    if (!rows?.length) {
      // Ask for one ordinary weekday with errors switched on, so the reason is printed.
      empty++;
      const probeDay = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 10));
      try {
        await getHistoricalRates({ ...base, dates: { from: probeDay, to: new Date(probeDay.getTime() + 86_400_000) }, failAfterRetryCount: true, retryCount: 1 });
      } catch (e) {
        log(`probe ${probeDay.toISOString().slice(0, 10)} failed: ${String((e as Error)?.message ?? e).slice(0, 300)}`);
      }
      if (empty >= 2) throw new Error(`Dukascopy returned no data for ${instrument} -- stopping instead of testing on nothing`);
    }
    start = stop;
  }
  return out;
}
