// Finished candles with a stable identity (utils/finishedCandles.ts): the array only changes when a candle finishes
// or a finished one is corrected, so the observation engines that depend on it stop recomputing on every refresh.

import { useMemo, useRef } from "react";
import type { Candle } from "../../types";
import { keepFinished } from "../../utils/finishedCandles";

export function useFinished(c5: Candle[] | undefined, at: number): Candle[] | undefined {
  const keep = useRef<Candle[] | undefined>(undefined);
  return useMemo(() => (keep.current = c5 ? keepFinished(keep.current, c5, at) : undefined), [c5, at]);
}
