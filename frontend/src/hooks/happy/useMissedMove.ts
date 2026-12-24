// Missed-move engine on the page (OBSERVATION ONLY): the same engine the server records with (utils/missedMove), on
// the MCX candles the Opportunity Radar already loaded (shared queries -- no extra candle requests), plus the
// server's paper records for the live-paper status. Called INSIDE the guarded panel, so an error here pauses only
// that panel. Never a call or a signal.

import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../api/client";
import type { RadarMarket } from "./useRadar";
import { missedMoveEngine, type MissedView } from "../../utils/missedMove/engine";

export function useMissedMarket(sym: "CRUDEOIL" | "NATURALGAS", m: RadarMarket, now: number, marketOpen: boolean) {
  const contract = m.view?.contract ?? null;
  const view = useMemo<MissedView | null>(() => (m.c5 ? missedMoveEngine({ sym, now, c5: m.c5, c30: m.c30, contract, marketOpen }) : null), [sym, now, m.c5, m.c30, contract, marketOpen]);
  return { view, loading: m.loading };
}

/** The server's paper records for both markets (refreshed every 5 minutes, like the scan that writes them). */
export function useMissedRecords() {
  return useQuery({ queryKey: ["missed-move"], queryFn: () => api.missedMove(), staleTime: 60_000, refetchInterval: 5 * 60_000 });
}
