// AI-BEST for one market: reads the app's SHARED queries (5-minute candles, 30-minute history, option chain, news
// feed -- the same cache entries other pages use, so nothing is polled twice) plus AI-BEST's own light 1-minute
// feed, weather snapshots and lot sizes; runs the engine; records TRIGGERED signals in AI-BEST's own store and
// replays the open ones on the 1-minute candles. Writes nothing to Ai Happy's trade logs.

import { useEffect, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import { useCandles, useHistory30m, useNewsFeed, useOptionsAnalytics } from "../../api/hooks";
import { useAiBest as useBestStore } from "../../store/aiBestStore";
import { bestEngine, type BestView } from "../../utils/aiBest/engine";
import { AI_BEST_FACTS } from "../../utils/aiBest/facts";
import { dayStateOf, resolveSignal, signalOf, type BestSignal } from "../../utils/aiBest/history";
import type { BestSym } from "../../utils/aiBest/kit";
import { TICK_SIZE } from "../../utils/strategy/costs";
import type { Bar } from "../../utils/strategy/series";
import { useBestBars } from "./useBestBars";

export interface BestMarket {
  view: BestView;
  bars1: Bar[];
  loading: boolean;
  chainAt: number | null;
  lots: Record<string, number | null> | null;
}

export function useBestMarket(sym: BestSym, now: number): BestMarket {
  const bars = useBestBars(sym);
  const c5 = useCandles(sym, "5");
  const h30 = useHistory30m(sym, true);
  const chain = useOptionsAnalytics(sym);
  const news = useNewsFeed();
  const wx = useQuery({ queryKey: ["ai-best-weather"], queryFn: api.aiBestWeather, enabled: sym === "NATURALGAS", staleTime: 5 * 60_000, refetchInterval: 10 * 60_000 });
  const lots = useQuery({ queryKey: ["ai-best-contracts"], queryFn: api.aiBestContracts, staleTime: 6 * 3600_000, refetchInterval: false });
  const settings = useBestStore((s) => s.settings);
  const costs = useBestStore((s) => s.costs);
  const signals = useBestStore((s) => s.signals);
  const upsert = useBestStore((s) => s.upsert);
  const day = useMemo(() => dayStateOf(signals, now), [signals, now]);
  const chainData = chain.data ?? null;
  const chainAt = chain.data && !chain.data.error ? chain.dataUpdatedAt || null : null;
  const lot = lots.data?.lots?.[sym] ?? null;
  const view = useMemo(
    () =>
      bestEngine({
        sym,
        now,
        m1: bars.data?.candles,
        m1Error: bars.error ? String((bars.error as Error).message ?? bars.error) : null,
        c5: c5.data && "candles" in c5.data ? c5.data.candles : undefined,
        c30: h30.data && !h30.data.error ? h30.data.candles : undefined,
        chain: chainData,
        chainAt,
        news: news.data?.articles,
        wx: wx.data,
        lot,
        costs,
        settings,
        day,
      }),
    [sym, now, bars.data, bars.error, c5.data, h30.data, chainData, chainAt, news.data, wx.data, lot, costs, settings, day],
  );
  const bars1 = useMemo<Bar[]>(() => (bars.data?.candles ?? []).filter((c) => Date.parse(c.date) + 60_000 <= now).map((c) => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 })), [bars.data, now]);
  // Record a new TRIGGERED signal once; replay the open ones of this market on the 1-minute candles.
  useEffect(() => {
    const updates: BestSignal[] = [];
    const sig = signalOf(view, AI_BEST_FACTS.markets[sym].validated, costs, costs.slipTicks * TICK_SIZE[sym]);
    if (sig && !signals.some((s) => s.id === sig.id)) updates.push(sig);
    for (const s of signals) {
      if (s.sym !== sym || s.status !== "open") continue;
      const r = resolveSignal(s, bars1, now);
      if (r.status !== "open") updates.push(r);
    }
    if (updates.length) upsert(updates);
  }, [view, bars1, signals, upsert, sym, costs, now]);
  return { view, bars1, loading: bars.isLoading || c5.isLoading, chainAt, lots: lots.data?.lots ?? null };
}
