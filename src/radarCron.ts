// Opportunity Radar on the server (FAST tick, every 5 min): the SAME radar the page shows
// (frontend/src/utils/radar), run on the nearest MCX future's finished candles, so setups are recorded with
// the app closed. Each market's records sit in KV under radar:v1:<SYM> with a stable id, the first detection
// time and every state change (lifecycle.ts) -- written only when something changed, so a scan that sees the
// same setup again adds nothing. Observations only: no call, no push. The validated-strategy engine
// (happyCron.ts) alone makes paper trades.

import { opportunityRadar } from "../frontend/src/utils/radar/opportunityRadar";
import { mergeRadar, type RadarRecord } from "../frontend/src/utils/radar/lifecycle";
import type { Bar } from "../frontend/src/utils/strategy/series";
import type { Candle } from "../frontend/src/types";
import { getMarketStatus, type Env, type Symbol } from "./env";
import { getCandlesForTF } from "./signals";
import { getHistorical30mCandles, GAP_STUDY_DAYS } from "./gapStudy";
import { getNearestFuture } from "./upstox";

export const RADAR_SYMS = ["CRUDEOIL", "NATURALGAS"] as const;
export const radarKey = (sym: string) => `radar:v1:${sym}`;

export interface RadarStore {
  sym: (typeof RADAR_SYMS)[number];
  contract: string | null;
  updatedAt: number;
  asOf: number | null;
  records: RadarRecord[];
}

async function readStore(env: Env, sym: string): Promise<RadarStore | null> {
  const raw = await env.COMMODITY_KV.get(radarKey(sym));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as RadarStore;
  } catch {
    return null;
  }
}

/** `onCandles` (optional): receives the candles fetched for each market, so the missed-move scan reuses them (no extra call). */
export async function runRadarScan(env: Env, now: number = Date.now(), onCandles?: (sym: (typeof RADAR_SYMS)[number], x: { c5: Candle[]; c30?: Candle[]; contract: string | null }) => void): Promise<string[]> {
  const open = getMarketStatus().isOpen;
  const report: string[] = [];
  const token = open ? await env.COMMODITY_KV.get("access_token") : null;
  for (const sym of RADAR_SYMS) {
    try {
      const prev = await readStore(env, sym);
      if (!open) {
        // After the bell: watches still open are closed once as EXPIRED; confirmed ones keep their state.
        if (prev && prev.records.some((r) => r.outcome === null && r.confirmedAt === null)) {
          const res = mergeRadar(prev.records, { sym, contract: prev.contract, source: "", asOf: prev.asOf, price: null, stale: true, note: null, items: [], all: [], rows: [] }, [], now, false);
          if (res.changed) await env.COMMODITY_KV.put(radarKey(sym), JSON.stringify({ ...prev, updatedAt: now, records: res.records }));
        }
        continue;
      }
      if (!token) {
        report.push(`Radar ${sym}: not logged in to Upstox -- no scan.`);
        continue;
      }
      const fut = await getNearestFuture(token, sym as Symbol);
      if (!fut) {
        report.push(`Radar ${sym}: no futures contract found.`);
        continue;
      }
      const c5 = await getCandlesForTF(env, token, fut, "5");
      if ("error" in c5) {
        report.push(`Radar ${sym}: no 5-minute candles (${c5.error}).`);
        continue;
      }
      const c30 = await getHistorical30mCandles(env, token, fut.instrument_key, GAP_STUDY_DAYS).catch(() => undefined);
      onCandles?.(sym, { c5, c30, contract: fut.trading_symbol ?? null });
      const view = opportunityRadar({ sym, now, c5, c30, contract: fut.trading_symbol ?? null, marketOpen: true });
      const bars5: Bar[] = c5.filter((c) => Date.parse(c.date) + 5 * 60_000 <= now).map((c) => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 }));
      const res = mergeRadar(prev?.records ?? [], view, bars5, now, true);
      if (res.changed || !prev) await env.COMMODITY_KV.put(radarKey(sym), JSON.stringify({ sym, contract: view.contract, updatedAt: now, asOf: view.asOf, records: res.records } satisfies RadarStore));
      report.push(`Radar ${sym}: ${view.stale ? "data stale -- paused" : `${view.items.length} shown`}, ${res.created.length} new, ${res.confirmed.length} newly confirmed.`);
    } catch (e: any) {
      report.push(`Radar ${sym}: scan failed (${e?.message ?? "error"}).`);
    }
  }
  return report;
}

/** Both markets' recorded radar setups, for GET /api/radar. */
export async function readRadarJson(env: Env): Promise<string> {
  const [crude, gas] = await Promise.all(RADAR_SYMS.map((s) => readStore(env, s)));
  return JSON.stringify({ CRUDEOIL: crude, NATURALGAS: gas });
}
