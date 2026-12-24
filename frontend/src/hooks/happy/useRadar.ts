// Opportunity Radar on the page: the same radar the server runs (utils/radar), on the same MCX candles the
// rest of Ai Happy already loads (shared queries -- no extra requests), plus the option chain for the option
// layer. Observations only; the validated-strategy engine alone makes paper calls.

import { useMemo } from "react";
import { useCandles, useHistory30m, useOptionsAnalytics } from "../../api/hooks";
import { opportunityRadar, type RadarView } from "../../utils/radar/opportunityRadar";
import { useFinished } from "./useFinished";

export function useRadarMarket(sym: "CRUDEOIL" | "NATURALGAS", now: number, marketOpen: boolean) {
  const c5Q = useCandles(sym, "5");
  const h30Q = useHistory30m(sym, true);
  const optQ = useOptionsAnalytics(sym);
  // Finished candles only, kept as the same array until one more finishes: everything fed from here (the radar and
  // the structure, base and missed-move panels) reads finished candles only, so the forming candle's 15-second
  // updates no longer make them all recompute. Same results, a fraction of the work.
  const c5 = useFinished(c5Q.data && "candles" in c5Q.data && Array.isArray(c5Q.data.candles) ? c5Q.data.candles : undefined, now);
  const contract = c5Q.data?.tradingSymbol ?? null;
  const c30 = h30Q.data?.candles;
  const view = useMemo<RadarView | null>(() => (c5 ? opportunityRadar({ sym, now, c5, c30, contract, marketOpen }) : null), [sym, now, c5, c30, contract, marketOpen]);
  const options = optQ.data && !optQ.data.error ? optQ.data : undefined;
  return { view, c5, c30, options, optionsAt: optQ.dataUpdatedAt || null, loading: c5Q.isLoading, error: c5Q.error ? String(c5Q.error) : null };
}

export type RadarMarket = ReturnType<typeof useRadarMarket>;
