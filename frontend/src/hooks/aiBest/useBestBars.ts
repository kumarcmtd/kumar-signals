// AI-BEST's 1-minute candles: one full load (the previous session + today), then every 15 seconds only the minutes
// since the last one (a reply of a few hundred bytes). That small reply is NOT free on the server: it still reads
// today's minutes through the shared intraday cache (isolate memory 8 s, then the KV copy while under 15 s old), so
// it can still trigger an Upstox call -- typically about one per contract every 15 seconds across all open pages and
// the cron (server copies that miss the shared copy at the same moment can each call) -- and each successful Upstox
// call rewrites the shared KV copy (one KV write). A new day, a new contract or a
// 30-minute-old full load starts over, so the window never mixes contracts or drifts.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { Candle } from "../../types";
import type { BestSym } from "../../utils/aiBest/kit";
import { istDay } from "../../utils/aiBest/levels";

export interface BarsState {
  symbol: string;
  candles: Candle[];
  fullAt: number;
  /** When the newest minutes came from the exchange, as the server reports it (null = not reported). */
  asOf: number | null;
}

const KEEP = 2400;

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
        if (r.error) throw new Error(r.error);
        return { symbol: r.tradingSymbol, candles: r.candles.slice(-KEEP), fullAt: now, asOf: r.asOf ?? null };
      }
      const since = Date.parse(last.date) - 2 * 60_000;
      const r = await api.aiBestBars(sym, since);
      if (r.error) throw new Error(r.error);
      if (r.tradingSymbol !== prev.symbol) {
        const full = await api.aiBestBars(sym);
        if (full.error) throw new Error(full.error);
        return { symbol: full.tradingSymbol, candles: full.candles.slice(-KEEP), fullAt: now, asOf: full.asOf ?? null };
      }
      const keep = prev.candles.filter((c) => Date.parse(c.date) < since);
      // The newest response re-sends the last two minutes, so its data time applies to the merged list.
      return { ...prev, candles: [...keep, ...r.candles].slice(-KEEP), asOf: r.asOf ?? null };
    },
    refetchInterval: 15_000,
    staleTime: 10_000,
  });
}
