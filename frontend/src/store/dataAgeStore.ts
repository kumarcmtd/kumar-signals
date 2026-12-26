// The price age of the page on screen, for the header badge (utils/liveBadge). In memory only: never stored on the
// phone, never sent anywhere. Only pages that know their candle age report it (AI-BEST); others leave it empty.

import { create } from "zustand";
import type { DataAgeReport } from "../utils/liveBadge";

interface DataAgeState {
  report: DataAgeReport | null;
  setReport: (r: DataAgeReport | null) => void;
}

export const useDataAge = create<DataAgeState>((set) => ({ report: null, setReport: (report) => set({ report }) }));
