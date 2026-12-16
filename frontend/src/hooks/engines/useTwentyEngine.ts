// Ai20-20's engine: one live read per market from fast candles plus the
// option's own premium momentum, logged under TWENTY20-<symbol>-LIVE. Shared by
// the Ai20-20 page and Ai Happy (which keeps it running while you watch Ai
// Happy), so both record the very same calls.

import { useMemo } from "react";
import { useImmediateSuite } from "../useImmediateSuite";
import { useTradeLog } from "../useTradeLog";
import { analyzeImmediate, scanForAiTwenty, projectPremium20, type AiTwentyCandidate } from "../../utils/aiTwentyTwentyEngine";
import type { Decision6 } from "../../utils/timeframeEngine";

export const TWENTY_PREFIX = "TWENTY20";
// A candidate no longer belongs to any one candle timeframe (see
// aiTwentyTwentyEngine.ts's analyzeImmediate) -- this fixed pseudo-tf keeps
// every existing trade-log key ("TWENTY20-<SYMBOL>-<TF>") and its Call
// History/Track Record/detail-modal plumbing working unchanged.
export const TWENTY_LIVE_TF = "LIVE";

type Analysis = ReturnType<typeof analyzeImmediate>;

function liveRow(symbol: string, a: Analysis, candidates: AiTwentyCandidate[]) {
  return [
    {
      tf: TWENTY_LIVE_TF,
      decision: (candidates.some((c) => c.symbol === symbol) ? (a.bias === "bullish" ? "STRONG BUY" : "STRONG SELL") : "WAIT") as Decision6,
      insufficient: a.insufficient,
      optSide: a.optSide,
    },
  ];
}

export function useTwentyEngine() {
  const crudeOil = useImmediateSuite("CRUDEOIL");
  const naturalGas = useImmediateSuite("NATURALGAS");

  // No candle timeframe to bucket by anymore -- one live read per symbol,
  // built straight from fast candles + the option's own live premium
  // momentum (see analyzeImmediate / useImmediateSuite).
  const crudeAnalysis = useMemo(() => analyzeImmediate(crudeOil.candles, crudeOil.ceMomentumPct, crudeOil.peMomentumPct), [crudeOil.candles, crudeOil.ceMomentumPct, crudeOil.peMomentumPct]);
  const gasAnalysis = useMemo(() => analyzeImmediate(naturalGas.candles, naturalGas.ceMomentumPct, naturalGas.peMomentumPct), [naturalGas.candles, naturalGas.ceMomentumPct, naturalGas.peMomentumPct]);

  const candidates = useMemo(
    () =>
      scanForAiTwenty([
        { symbol: "CRUDEOIL", analysis: crudeAnalysis },
        { symbol: "NATURALGAS", analysis: gasAnalysis },
      ]),
    [crudeAnalysis, gasAnalysis]
  );

  const crudeOilAnalyses = useMemo(() => liveRow("CRUDEOIL", crudeAnalysis, candidates), [crudeAnalysis, candidates]);
  const naturalGasAnalyses = useMemo(() => liveRow("NATURALGAS", gasAnalysis, candidates), [gasAnalysis, candidates]);
  const crudeOilProjections = useMemo(() => [projectPremium20(crudeAnalysis, crudeOil.options)], [crudeAnalysis, crudeOil.options]);
  const naturalGasProjections = useMemo(() => [projectPremium20(gasAnalysis, naturalGas.options)], [gasAnalysis, naturalGas.options]);

  useTradeLog("CRUDEOIL", crudeOilAnalyses, crudeOilProjections, crudeOil.options, `${TWENTY_PREFIX}-CRUDEOIL`);
  const tradeLogs = useTradeLog("NATURALGAS", naturalGasAnalyses, naturalGasProjections, naturalGas.options, `${TWENTY_PREFIX}-NATURALGAS`);

  return { crudeOil, naturalGas, crudeAnalysis, gasAnalysis, candidates, tradeLogs };
}
