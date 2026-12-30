// AI-BEST's own store on this phone, under its own key ("ai-best-v1"): the trader's target and risk settings, their
// trading costs for AI-BEST, and AI-BEST's signal history (latest 200). Nothing here is shared with Ai Happy.

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { DEFAULT_COSTS, sanitizeCosts, type CostModel } from "../utils/strategy/costs";
import type { BestSignal } from "../utils/aiBest/history";
import type { OptionPaperRecord } from "../utils/aiBest/probability";
import { DEFAULT_SETTINGS, sanitizeSettings, type BestSettings } from "../utils/aiBest/risk";

interface BestState {
  settings: BestSettings;
  costs: CostModel;
  signals: BestSignal[];
  optionPapers: OptionPaperRecord[];
  recordOptionPaper: (entry: OptionPaperRecord) => void;
  updateOptionPaper: (id: string, patch: Partial<OptionPaperRecord>) => void;
  setSettings: (s: Partial<BestSettings>) => void;
  setCosts: (c: Partial<CostModel>) => void;
  /** Adds new signals (by id) and replaces updated ones; keeps the latest 200. */
  upsert: (list: BestSignal[]) => void;
  clear: () => void;
}

const MAX = 200;
const MAX_OPTION_PAPERS = 300;

export const useAiBest = create<BestState>()(
  persist(
    (set, get) => ({
      settings: DEFAULT_SETTINGS,
      costs: DEFAULT_COSTS,
      signals: [],
      optionPapers: [],
      recordOptionPaper: (entry) => {
        const current = get().optionPapers;
        if (current.some((x) => x.id === entry.id)) return;
        set({ optionPapers: [...current, entry].sort((a, b) => b.openedAt - a.openedAt).slice(0, MAX_OPTION_PAPERS) });
      },
      updateOptionPaper: (id, patch) => {
        const current = get().optionPapers;
        const old = current.find((x) => x.id === id);
        if (!old || old.status !== "running") return;
        const changed = Object.entries(patch).some(([key, value]) => old[key as keyof OptionPaperRecord] !== value);
        if (!changed) return;
        set({ optionPapers: current.map((x) => x.id === id ? { ...x, ...patch } : x) });
      },
      setSettings: (s) => set({ settings: sanitizeSettings({ ...get().settings, ...s }) }),
      setCosts: (c) => set({ costs: sanitizeCosts({ ...get().costs, ...c, halfSpreadPct: { ...get().costs.halfSpreadPct, ...(c.halfSpreadPct ?? {}) } }) }),
      upsert: (list) => {
        if (!list.length) return;
        const by = new Map(get().signals.map((s) => [s.id, s]));
        let changed = false;
        for (const s of list) {
          const old = by.get(s.id);
          if (!old || old.status !== s.status) {
            by.set(s.id, old ? { ...old, ...s } : s);
            changed = true;
          }
        }
        if (changed) set({ signals: [...by.values()].sort((a, b) => b.at - a.at).slice(0, MAX) });
      },
      clear: () => set({ signals: [], optionPapers: [] }),
    }),
    {
      name: "ai-best-v1",
      version: 1,
      merge: (persisted, current) => {
        const p = persisted as Partial<BestState> | undefined;
        return { ...current, settings: sanitizeSettings(p?.settings), costs: sanitizeCosts(p?.costs), signals: Array.isArray(p?.signals) ? p!.signals.slice(0, MAX) : [], optionPapers: Array.isArray(p?.optionPapers) ? p!.optionPapers.slice(0, MAX_OPTION_PAPERS) : [] };
      },
    },
  ),
);
