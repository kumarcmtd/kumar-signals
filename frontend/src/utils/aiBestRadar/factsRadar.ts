// AI-BEST Radar replay facts shown on the page: copied by hand from the GitHub Actions audit logs
// (scripts/aibestRadar, run 51919592303, rules at 110d25c fixed before the run). Nothing here is computed on the
// phone and nothing is estimated. Prices: Dukascopy 1-minute data; options MODELLED; news and weather have no
// history (EIA only).

import type { BestSym } from "../aiBest/kit";

export interface RadarMarketFacts {
  lines: string[];
}
export interface RadarFacts {
  audited: boolean;
  period: string;
  run: string;
  commit: string;
  markets: Record<BestSym, RadarMarketFacts>;
}

export const AI_BEST_RADAR_FACTS: RadarFacts = {
  audited: true,
  period: "2023-26; 2025 and 2026 never used to set anything",
  run: "51919592303",
  commit: "110d25c",
  markets: {
    CRUDEOIL: {
      lines: [
        "Big moves (3+ ATR5) flagged before halfway in 2025-26: 99.8-99.9% at some stage (median 32-35 min before halfway); CONFIRMED 94.5-95.5%, vs 85-86% for random flags at the same rate.",
        "What follows an alert matches random minutes: CONFIRMED reached +1 ATR5 before its stop 45.7-46.1% of the time vs 46.9% at random; STRONG 40-44% vs 44%.",
        "Only sudden reversals did a little better than random (+1 ATR5 first 54-55% vs 52%) — too small to pay option costs.",
        "Buying the option on every CONFIRMED alert (modelled, after charges) lost: PF 0.14 in 2025, 0.24 in 2026. The radar is for spotting moves; your chart reading decides.",
      ],
    },
    NATURALGAS: {
      lines: [
        "Big moves (3+ ATR5) flagged before halfway in 2025-26: 99.9% at some stage (median 31-32 min before halfway); CONFIRMED 95.1-95.8%, vs 88% for random flags at the same rate.",
        "What follows an alert matches random minutes: CONFIRMED reached +1 ATR5 before its stop 46.3% of the time vs 46.6-47.4% at random; STRONG 41-43% vs 42-45%.",
        "Only sudden reversals did a little better than random (+1 ATR5 first 53-56% vs 51%) — too small to pay option costs.",
        "Buying the option on every CONFIRMED alert (modelled, after charges) lost: PF 0.10 in 2025, 0.11 in 2026. The radar is for spotting moves; your chart reading decides.",
      ],
    },
  },
};
