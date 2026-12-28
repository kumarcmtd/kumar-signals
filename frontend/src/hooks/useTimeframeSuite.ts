import { useMemo } from "react";
import { useCandles, useOptionsAnalytics, useSignal } from "../api/hooks";
import { analyzeTimeframe, type TimeframeAnalysis } from "../utils/timeframeEngine";
import type { InstrumentSymbol } from "../types";
import { candleQuality, describeWhen, incompleteOf, mergeQuality } from "../utils/candleQuality";
import { CHAIN_UNAVAILABLE, contractMismatch, dailyUsable, liveChainOf } from "../utils/dailyUsable";

// 5-minute and 10-minute timeframes were removed from every call/signal
// engine across the app -- too much noise from short-term price wiggles
// produced confusing, frequently-reversing calls with a high loss rate.
// 15 minutes is now the shortest timeframe scored anywhere.
export const TIMEFRAMES: { tf: string; label: string }[] = [
  { tf: "15", label: "15 Minutes" },
  { tf: "30", label: "30 Minutes" },
  { tf: "60", label: "1 Hour" },
  { tf: "240", label: "4 Hours" },
];

// Fetches all 4 independent timeframes plus the daily reference (for
// pivot/CPR) and the live option chain/signal for one instrument, and scores
// each timeframe independently through the confluence engine.
export function useTimeframeSuite(symbol: InstrumentSymbol, journalWinRate: number | null) {
  const c15 = useCandles(symbol, "15");
  const c30 = useCandles(symbol, "30");
  const c60 = useCandles(symbol, "60");
  const c240 = useCandles(symbol, "240");
  const c1D = useCandles(symbol, "1D");
  const optionsQ = useOptionsAnalytics(symbol);
  const signalQ = useSignal(symbol);
  const { data: options } = optionsQ;
  const { data: signal } = signalQ;

  const queries = [c15, c30, c60, c240];
  const allQueries = [...queries, c1D, optionsQ, signalQ];
  const loading = queries.some((q) => q.isLoading);
  // Each input stops only what depends on it (input-specific):
  //  * the DAILY candles (every timeframe reads the previous session's pivot from them) must be usable
  //    (utils/dailyUsable.ts: latest request succeeded, candles that fit, the same contract, the right session) --
  //    else NO timeframe is scored, and the page says DATA INCOMPLETE;
  //  * a timeframe whose own candles are withheld (utils/candleQuality.ts), or are for another contract than the
  //    daily ones, is not scored -- the other timeframes are;
  //  * the OPTION CHAIN is live data only when its latest request succeeded and it can be read. Without it, no OI
  //    check can be made: a SELL / STRONG SELL waits ("Option chain unavailable — OI check not completed") and no
  //    premium is projected from it -- the earlier copy React Query keeps after a failed refresh is not used. BUY
  //    calls never read the chain and are unchanged;
  //  * the signal card is shown on its own and gates nothing here.
  const daily = dailyUsable(c1D, queries);
  const { chain, issue: chainIssue } = liveChainOf(optionsQ);
  const withheldOf = (i: number) => daily.reason ?? incompleteOf(queries[i].data) ?? contractMismatch(queries[i].data, daily);
  const firstWithheld = queries.map((_, i) => withheldOf(i)).find((r) => r !== null) ?? null;
  // The page's box: not while the chain is still loading the first time (a SELL still waits then -- `chainUnavailable`).
  const chainDown = chain === null && optionsQ.status !== "pending";
  const errorMessage = daily.reason ?? firstWithheld ?? (chainDown ? `${CHAIN_UNAVAILABLE} (${chainIssue}). A SELL waits, and no premium, target or stop is projected from it.` : undefined);
  const liveDataUnavailable = errorMessage !== undefined;
  const isFetching = allQueries.some((q) => q.isFetching);
  const dataUpdatedAt = Math.max(...allQueries.map((q) => q.dataUpdatedAt));
  const refetchAll = () => Promise.all(allQueries.map((q) => q.refetch()));

  const analyses = useMemo<TimeframeAnalysis[]>(() => {
    return TIMEFRAMES.map(({ tf, label }, i) => {
      const withheld = withheldOf(i);
      const a = analyzeTimeframe({
        tf,
        label,
        candles: withheld ? [] : (queries[i].data?.candles ?? []),
        dailyCandles: daily.candles ?? undefined,
        options: chain ?? undefined,
        chainUnavailable: chain === null,
        journalWinRate,
      });
      // Its card gives the real reason (not "not enough bars yet"); `insufficient` also keeps the trade log from
      // opening an entry on this timeframe (utils/tradeLogCore.ts). An open entry still moves on the live premium.
      return withheld ? { ...a, insufficient: withheld } : a;
      // eslint-disable-next-line react-hooks/exhaustive-deps
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c15.data, c30.data, c60.data, c240.data, daily.candles, daily.reason, chain, journalWinRate]);

  // Rows excluded earlier (no longer in force) are used, as everywhere; AI-Test Pro says so beside its results.
  const dataNote = useMemo(() => {
    if (daily.reason || firstWithheld) return null;
    const q = mergeQuality([...TIMEFRAMES.map(({ tf }, i) => candleQuality(queries[i].data?.candles, tf)), candleQuality(c1D.data?.candles, "1D")]);
    return q.rows ? `Some candles used here were built without Upstox rows the server excluded as malformed (${describeWhen(q)}). Nothing was repaired or filled in — read these results with care.` : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c15.data, c30.data, c60.data, c240.data, c1D.data, daily.reason, firstWithheld]);

  return {
    analyses,
    loading,
    liveDataUnavailable,
    /** The chain as the server last sent it (other pages read it as before). */
    options,
    /** The chain only while it is LIVE (latest request succeeded, readable) -- what AI-Test Pro projects and tracks from. */
    liveOptions: chain ?? undefined,
    /** Why there is no live chain (null when there is one). */
    chainIssue,
    /** The DATA INCOMPLETE reason while the daily candles cannot be used (then nothing is scored), else null. */
    dataIncomplete: daily.reason,
    signal,
    errorMessage,
    dataNote,
    isFetching,
    dataUpdatedAt,
    refetchAll,
  };
}
