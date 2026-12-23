// Structure engine on the page: the same engine the audit replays (utils/structure), on the MCX candles and
// option chain the Opportunity Radar already loaded (shared queries -- no extra requests). Called INSIDE the
// guarded panel, so an error here pauses only that panel. Observations only; never a call.

import { useMemo } from "react";
import type { RadarMarket } from "./useRadar";
import { structureEngine, type StructView } from "../../utils/structure/engine";

export function useStructureMarket(sym: "CRUDEOIL" | "NATURALGAS", m: RadarMarket, now: number, marketOpen: boolean) {
  const contract = m.view?.contract ?? null;
  const view = useMemo<StructView | null>(() => (m.c5 ? structureEngine({ sym, now, c5: m.c5, c30: m.c30, contract, marketOpen }) : null), [sym, now, m.c5, m.c30, contract, marketOpen]);
  return { view, options: m.options, optionsAt: m.optionsAt, loading: m.loading };
}
