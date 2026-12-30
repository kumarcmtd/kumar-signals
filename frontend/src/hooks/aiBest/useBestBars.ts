// AI-BEST's dedicated 1-minute feed. Keep the exchange data time separate from the browser's fetch time.
// An unavailable refresh keeps the previous candles for context only; the unchanged 3-minute freshness gate
// blocks calls, while the feed diagnostics explain why refresh failed.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type AiBestFeedStatus } from "../../api/client";
import type { Candle } from "../../types";
import type { BestSym } from "../../utils/aiBest/kit";
import { istDay } from "../../utils/aiBest/levels";

export interface BarsState {
  symbol: string;
  candles: Candle[];
  fullAt: number;
  /** When the newest minutes came from the exchange, as the server reports it. */
  asOf: number | null;
  /** Origin and last refresh outcome of the dedicated one-minute feed. */
  feed: AiBestFeedStatus | null;
}

const KEEP = 2400;
const failedFeed = (error: string): AiBestFeedStatus => ({
  source: "UNAVAILABLE",
  contract: null,
  dataAt: null,
  checkedAt: Date.now(),
  lastAttemptAt: Date.now(),
  lastSuccessAt: null,
  lastError: error,
});

export function useBestBars(sym: BestSym) {
  const qc = useQueryClient();
  const key = ["ai-best-bars", sym];
  return useQuery({
    queryKey: key,
    queryFn: async (): Promise<BarsState> => {
      const prev = qc.getQueryData<BarsState>(key);
      const now = Date.now();
      const last = prev?.candles[prev.candles.length - 1];
      const fresh = prev && last && now - prev.fullAt < 30 * 60_000 && istDay(Date.parse(last.date)) === istDay(now);
      if (!fresh) {
        const r = await api.aiBestBars(sym);
        if (r.error) {
          // Do not erase the last known price on a transient refresh failure; it remains historical only.
          return {
            symbol: r.tradingSymbol ?? prev?.symbol ?? sym,
            candles: prev?.candles ?? [],
            fullAt: prev?.fullAt ?? 0,
            asOf: prev?.asOf ?? null,
            feed: r.feed ?? failedFeed(r.error),
          };
        }
        return { symbol: r.tradingSymbol ?? sym, candles: (r.candles ?? []).slice(-KEEP), fullAt: now, asOf: r.asOf ?? null, feed: r.feed ?? null };
      }

      const since = Date.parse(last.date) - 2 * 60_000;
      const r = await api.aiBestBars(sym, since);
      if (r.error) {
        return { ...prev, feed: r.feed ?? failedFeed(r.error) };
      }
      if (r.tradingSymbol && r.tradingSymbol !== prev.symbol) {
        const full = await api.aiBestBars(sym);
        if (full.error) {
          // Contract rollover: never keep showing old-contract candles as though they belonged to the new future.
          return { symbol: full.tradingSymbol ?? r.tradingSymbol, candles: [], fullAt: 0, asOf: null, feed: full.feed ?? failedFeed(full.error) };
        }
        return { symbol: full.tradingSymbol ?? sym, candles: (full.candles ?? []).slice(-KEEP), fullAt: now, asOf: full.asOf ?? null, feed: full.feed ?? null };
      }
      const keep = prev.candles.filter((c) => Date.parse(c.date) < since);
      // The newest response re-sends the last two minutes, so its original exchange time applies to the merged list.
      return { ...prev, candles: [...keep, ...(r.candles ?? [])].slice(-KEEP), asOf: r.asOf ?? null, feed: r.feed ?? null };
    },
    refetchInterval: 20_000,
    staleTime: 10_000,
  });
}
