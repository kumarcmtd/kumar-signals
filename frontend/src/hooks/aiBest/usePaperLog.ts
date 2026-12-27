// Feeds the radar paper log (utils/aiBestRadar/paper.ts) from the page's own data: the radar's tracked list, the
// futures price and the option chain the page already polls. Records only on live passes -- radar LIVE, fresh
// candles, the track up to date -- so a reload's rebuild or stale data never writes a quote.

import { useEffect } from "react";
import { useBestPaper } from "../../store/aiBestPaperStore";
import { sessionDayNumber } from "../../utils/mcxSession";
import type { BestSym } from "../../utils/aiBest/kit";
import type { OptionsAnalytics } from "../../types";
import type { RadarView } from "../../utils/aiBestRadar/radar";
import type { RadarLifecycle } from "./useRadarLifecycle";

export function usePaperLog(sym: BestSym, radar: RadarView | null, tracked: RadarLifecycle, contract: string | null, chain: OptionsAnalytics | null, chainAt: number | null, stale: boolean, now: number) {
  const step = useBestPaper((s) => s.step);
  const live = !!radar && radar.status === "LIVE" && !stale && tracked.building === null && tracked.asOf !== null;
  const price = radar?.price ?? null;
  const list = tracked.list;
  useEffect(() => {
    if (!radar) return;
    step({ sym, now, session: sessionDayNumber(now), live, list, price: price !== null && Number.isFinite(price) ? price : null, futContract: contract, chain, chainAt });
  }, [step, sym, now, live, list, price, contract, chain, chainAt, radar]);
}
