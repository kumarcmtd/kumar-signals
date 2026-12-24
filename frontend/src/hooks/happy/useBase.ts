// Base engine on the page (NOT VALIDATED – OBSERVATION ONLY): the same engine the audit replays (utils/base), on the
// MCX candles the Opportunity Radar already loaded (shared queries -- no extra requests). Called INSIDE the guarded
// panel, so an error here pauses only that panel. Never a call or a signal.

import { useMemo } from "react";
import type { RadarMarket } from "./useRadar";
import { baseEngine, type BaseView } from "../../utils/base/engine";

export function useBaseMarket(sym: "CRUDEOIL" | "NATURALGAS", m: RadarMarket, now: number, marketOpen: boolean) {
  const contract = m.view?.contract ?? null;
  const view = useMemo<BaseView | null>(() => (m.c5 ? baseEngine({ sym, now, c5: m.c5, c30: m.c30, contract, marketOpen }) : null), [sym, now, m.c5, m.c30, contract, marketOpen]);
  return { view, loading: m.loading };
}
