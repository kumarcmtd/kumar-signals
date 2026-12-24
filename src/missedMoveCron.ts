// Missed-move engine on the server (FAST tick, every 5 min, right after the Opportunity Radar): the SAME engine the
// page shows (frontend/src/utils/missedMove), run on the very candles the radar scan just fetched -- no extra Upstox
// call. Each market's paper records sit in KV under missed:v1:<SYM> (lifecycle.ts: append-only, idempotent), written
// only when something changed, so they keep growing with the app closed. Observations only: no order, no push, no
// CALL or PUT; the validated-strategy engine (happyCron.ts) alone makes paper trades.

import type { Candle } from "../frontend/src/types";
import type { Bar } from "../frontend/src/utils/strategy/series";
import { missedMoveEngine } from "../frontend/src/utils/missedMove/engine";
import { cleanCandles } from "../frontend/src/utils/missedMove/dataCheck";
import { mergeMissed, type MissedStore } from "../frontend/src/utils/missedMove/lifecycle";
import { getMarketStatus, type Env } from "./env";
import { RADAR_SYMS } from "./radarCron";

export const missedKey = (sym: string) => `missed:v1:${sym}`;
export type MissedSymbol = (typeof RADAR_SYMS)[number];
/** The candles the radar scan fetched this tick, per market (absent: not fetched -- logged out, no contract, error). */
export type MissedFeed = Partial<Record<MissedSymbol, { c5: Candle[]; c30?: Candle[]; contract: string | null }>>;

async function readStore(env: Env, sym: string): Promise<MissedStore | null> {
  const raw = await env.COMMODITY_KV.get(missedKey(sym));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as MissedStore;
  } catch {
    return null;
  }
}

/** Finished 5-minute candles, duplicates dropped, as bars for the outcome check. */
export function finished5(c5: Candle[], now: number): Bar[] {
  return cleanCandles(c5)
    .candles.filter((c) => Date.parse(c.date) + 5 * 60_000 <= now)
    .map((c) => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 }));
}

export async function runMissedMoveScan(env: Env, now: number, feed: MissedFeed): Promise<string[]> {
  const open = getMarketStatus().isOpen;
  const report: string[] = [];
  for (const sym of RADAR_SYMS) {
    try {
      const prev = await readStore(env, sym);
      if (!open) {
        // After the bell: watches that never reached EARLY close once; entries keep their state until candles return.
        if (prev && prev.records.some((r) => r.outcome === null && r.entry === null)) {
          const res = mergeMissed(prev.records, null, [], now, false);
          if (res.changed) await env.COMMODITY_KV.put(missedKey(sym), JSON.stringify({ ...prev, updatedAt: now, records: res.records } satisfies MissedStore));
        }
        continue;
      }
      const x = feed[sym];
      if (!x) continue;
      const view = missedMoveEngine({ sym, now, c5: x.c5, c30: x.c30, contract: x.contract, marketOpen: true });
      const res = mergeMissed(prev?.records ?? [], view, finished5(x.c5, now), now, true);
      if (res.changed || !prev) await env.COMMODITY_KV.put(missedKey(sym), JSON.stringify({ sym, contract: view.contract, updatedAt: now, asOf: view.asOf, records: res.records } satisfies MissedStore));
      report.push(`Missed-move ${sym}: ${view.stale ? "data stale -- paused" : `${view.all.length} readings`}, ${res.created.length} new, ${res.entered.length} new paper entries.`);
    } catch (e: any) {
      report.push(`Missed-move ${sym}: scan failed (${e?.message ?? "error"}).`);
    }
  }
  return report;
}

/** Both markets' missed-move paper records, for GET /api/missed-move. */
export async function readMissedJson(env: Env): Promise<string> {
  const [crude, gas] = await Promise.all(RADAR_SYMS.map((s) => readStore(env, s)));
  return JSON.stringify({ CRUDEOIL: crude, NATURALGAS: gas });
}
