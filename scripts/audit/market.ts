// Builds the replay Market from 5-minute candles, and tags every trade with
// the market state when it was opened (from the last FINISHED 1-hour candle):
// volatility calm / normal / wild and trend trending / mixed / sideways.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { buildCtx } from "../../frontend/src/utils/strategy/context";
import { mcxCloseInstant } from "../../frontend/src/utils/mcxSession";
import { ivSeries, type Sym } from "./model";
import type { Market } from "./sim";
import { tfBars } from "./existing";

const IST_MS = 5.5 * 3600_000;
export const istDay = (ms: number) => Math.floor((ms + IST_MS) / 86_400_000);

/** No new entry from 30 minutes before an EIA report to 15 minutes after it. */
export const EVENT_BEFORE_MIN = 30;
export const EVENT_AFTER_MIN = 15;

export function buildMarket(sym: Sym, base: Bar[], releases: number[]): Market {
  const days = new Set(base.map((b) => istDay(b.t))).size;
  const barsPerYear = (base.length / Math.max(1, days)) * 252;
  const closeAt = base.map((b) => {
    const ist = new Date(b.t + IST_MS);
    return mcxCloseInstant(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate());
  });
  const eventBlock = new Uint8Array(base.length);
  let r = 0;
  for (let i = 0; i < base.length; i++) {
    const t = base[i].t;
    while (r < releases.length && releases[r] + EVENT_AFTER_MIN * 60_000 <= t) r++;
    if (r < releases.length && t >= releases[r] - EVENT_BEFORE_MIN * 60_000) eventBlock[i] = 1;
  }
  return { sym, base, iv: ivSeries(base.map((b) => b.c), barsPerYear, sym), closeAt, day: base.map((b) => istDay(b.t)), eventBlock };
}

export interface MarketState {
  vol: "calm" | "normal" | "wild" | "unknown";
  trend: "trending" | "mixed" | "sideways" | "unknown";
}

/** Market state at any instant, from the last 1-hour candle that had closed by then. */
export function stateLookup(base: Bar[]): (ms: number) => MarketState {
  const h = tfBars(base, 60);
  const x = buildCtx(h, 60);
  const ends = h.map((b) => b.t + 3600_000);
  return (ms) => {
    let lo = 0;
    let hi = ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (ends[mid] <= ms) lo = mid + 1;
      else hi = mid;
    }
    const j = lo - 1;
    if (j < 0) return { vol: "unknown", trend: "unknown" };
    const v = x.volRank[j];
    const a = x.adx[j];
    return {
      vol: !Number.isFinite(v) ? "unknown" : v < 1 / 3 ? "calm" : v < 2 / 3 ? "normal" : "wild",
      trend: !Number.isFinite(a) ? "unknown" : a >= 25 ? "trending" : a < 18 ? "sideways" : "mixed",
    };
  };
}
