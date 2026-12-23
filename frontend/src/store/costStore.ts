// The trader's own trading costs (brokerage, exchange fee, spread, slippage),
// saved on this phone. They change the money shown in Ai Happy's trade plan;
// Ai Happy's NO TRADE rules keep using the tested defaults so the server and
// the app always decide alike.

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_COSTS, sanitizeCosts, type CostModel } from "../utils/strategy/costs";

interface CostState {
  costs: CostModel;
  setCosts: (c: Partial<CostModel>) => void;
  reset: () => void;
}

export const useCosts = create<CostState>()(
  persist(
    (set, get) => ({
      costs: DEFAULT_COSTS,
      setCosts: (c) => set({ costs: sanitizeCosts({ ...get().costs, ...c, halfSpreadPct: { ...get().costs.halfSpreadPct, ...(c.halfSpreadPct ?? {}) } }) }),
      reset: () => set({ costs: DEFAULT_COSTS }),
    }),
    {
      name: "ai-happy-costs",
      version: 1,
      merge: (persisted, current) => ({ ...current, costs: sanitizeCosts((persisted as Partial<CostState> | undefined)?.costs) }),
    },
  ),
);
