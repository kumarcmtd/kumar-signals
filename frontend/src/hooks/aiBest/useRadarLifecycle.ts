// AI-BEST Radar lifecycle on the page: follows each opportunity (lasting ID, INVALIDATED / COMPLETED) in memory
// only -- nothing is stored or recorded, and a reload starts afresh. Updated in the same render as the radar (React's
// "information from previous renders" pattern), so the list never lags the scan.

import { useState } from "react";
import type { RadarView } from "../../utils/aiBestRadar/radar";
import { trackOpportunities, type TrackedOpp } from "../../utils/aiBestRadar/lifecycle";
import type { Bar } from "../../utils/strategy/series";

export function useRadarLifecycle(sym: string, radar: RadarView | null, bars1: Bar[]): TrackedOpp[] {
  const [st, setSt] = useState<{ radar: RadarView | null; list: TrackedOpp[] }>({ radar: null, list: [] });
  let list = st.list;
  if (radar !== st.radar) {
    if (radar && radar.status === "LIVE" && radar.atr5) list = trackOpportunities(st.list, radar.items, bars1, radar.now, radar.atr5, sym);
    setSt({ radar, list });
  }
  return radar?.status === "LIVE" ? list : [];
}
