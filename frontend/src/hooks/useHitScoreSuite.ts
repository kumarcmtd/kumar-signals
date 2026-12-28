import { useMemo } from "react";
import { useCandles, useOptionsAnalytics } from "../api/hooks";
import { analyzeTimeframe, type TimeframeAnalysis } from "../utils/timeframeEngine";
import { TIMEFRAMES } from "./useTimeframeSuite";
import { incompleteOf } from "../utils/candleQuality";
import { CHAIN_UNAVAILABLE, contractMismatch, dailyUsable, liveChainOf } from "../utils/dailyUsable";
import type { InstrumentSymbol, Candle } from "../types";

export interface HitScoreTimeframeEntry {
  tf: string;
  label: string;
  analysis: TimeframeAnalysis;
  candles: Candle[];
}

// Same 4 timeframes (15/30/60/240) and same analyzeTimeframe() engine
// useTimeframeSuite already uses -- duplicated here (rather than extending
// that shared hook) only because AI-Shoot's scorer additionally needs the
// raw candles per timeframe (for the order-block confluence check), which
// useTimeframeSuite doesn't expose.
export function useHitScoreSuite(symbol: InstrumentSymbol, journalWinRate: number | null) {
  const c15 = useCandles(symbol, "15");
  const c30 = useCandles(symbol, "30");
  const c60 = useCandles(symbol, "60");
  const c240 = useCandles(symbol, "240");
  const c1D = useCandles(symbol, "1D");
  const optionsQ = useOptionsAnalytics(symbol);

  const queries = [c15, c30, c60, c240];
  const allQueries = [...queries, c1D, optionsQ];
  // Each input stops only what depends on it (as in useTimeframeSuite):
  //  * the DAILY candles (every timeframe reads the previous session's pivot from them) are used only when usable
  //    (utils/dailyUsable.ts: the latest request succeeded -- the copy kept after a failed refresh is not used -- they
  //    fit, they are for the same contract as the intraday candles and end on the right session). Otherwise NO
  //    timeframe is scored, no call can open, and the page shows the DATA INCOMPLETE reason;
  //  * a timeframe whose own candles are withheld, or are for another contract, is not scored; the others are;
  //  * the OPTION CHAIN is used only while live (latest request succeeded, readable): without it a SELL / STRONG SELL
  //    waits (its OI check cannot be done) and no premium is projected or tracked -- `options` below is that live
  //    chain, so AI-Shoot and Level Cross project and track from it only.
  const daily = dailyUsable(c1D, queries);
  const { chain, issue: chainIssue } = liveChainOf(optionsQ);
  const dailyIncomplete = daily.reason;
  const chainDown = chain === null && optionsQ.status !== "pending";
  const loading = queries.some((q) => q.isLoading);
  const liveDataUnavailable = chainDown || dailyIncomplete !== null;
  const isFetching = allQueries.some((q) => q.isFetching);
  const dataUpdatedAt = Math.max(...allQueries.map((q) => q.dataUpdatedAt));
  const refetchAll = () => Promise.all(allQueries.map((q) => q.refetch()));
  const options = chain ?? undefined;

  const entries = useMemo<HitScoreTimeframeEntry[]>(() => {
    return TIMEFRAMES.map(({ tf, label }, i) => {
      const withheld = dailyIncomplete ?? incompleteOf(queries[i].data) ?? contractMismatch(queries[i].data, daily);
      const candles = withheld ? [] : (queries[i].data?.candles ?? []);
      const a = analyzeTimeframe({ tf, label, candles, dailyCandles: daily.candles ?? undefined, options, chainUnavailable: chain === null, journalWinRate });
      return { tf, label, analysis: withheld ? { ...a, insufficient: withheld } : a, candles };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c15.data, c30.data, c60.data, c240.data, daily.candles, dailyIncomplete, chain, journalWinRate]);

  return { entries, options, loading, liveDataUnavailable, errorMessage: dailyIncomplete ?? (chainDown ? `${CHAIN_UNAVAILABLE} (${chainIssue})` : undefined), dataIncomplete: dailyIncomplete, isFetching, dataUpdatedAt, refetchAll };
}
