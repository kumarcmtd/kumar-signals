// AI-BEST Radar replay facts shown on the page: copied by hand from the GitHub Actions audit logs
// (scripts/aibestRadar/audit2.ts; training run 51925996291, final run 51926897293, rules at 30c8e46 fixed before the
// final run). Nothing here is computed on the phone and nothing is estimated. Prices: Dukascopy 1-minute data, not
// MCX quotes; options MODELLED; news and weather have no history (EIA only). Earlier audit: run 51919592303.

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
  period: "2021-26: 2021-22 never used before, 2023-24 training, 2025-26 validation",
  run: "51926897293",
  commit: "30c8e46",
  markets: {
    CRUDEOIL: {
      lines: [
        "Big moves (3+ ATR5) flagged CONFIRMED before halfway: 94.4% in untouched 2021-22 and 95.1% in 2025-26, vs 91.5-91.8% for random flags at the same rate (about 130 a session). STRONG: 42.6% vs 46.2% (2021-22).",
        "What follows an alert matches random minutes: main-list CONFIRMED reached +1 ATR5 before its stop 48.9% vs 50.3% at random (2021-22) and 49.0% vs 50.2% (2025-26).",
        "LOW EVIDENCE setups (picked on 2023-24 only) stayed below random in the other years: 44.5% vs 46.9% (2021-22), 44.5% vs 46.2% (2025-26).",
        "Buying the option on the first CONFIRMED alerts (modelled, every charge) lost in every period: PF 0.18 in 2021-22, 0.25 in 2025-26, a little worse than random timing. The radar is for spotting moves; your chart reading decides.",
      ],
    },
    NATURALGAS: {
      lines: [
        "Big moves (3+ ATR5) flagged CONFIRMED before halfway: 93.8% in untouched 2021-22 and 95.0% in 2025-26, vs 93.1-93.3% for random flags at the same rate (about 145 a session). STRONG: 65.0% vs 67.5% (2021-22).",
        "What follows an alert matches random minutes: main-list CONFIRMED reached +1 ATR5 before its stop 46.0% vs 46.8% at random (2021-22) and 46.5% vs 46.8% (2025-26).",
        "LOW EVIDENCE setups (picked on 2023-24 only) stayed below random in the other years: 48.0% vs 50.6% (2021-22), 48.5% vs 51.1% (2025-26).",
        "Buying the option on the first CONFIRMED alerts (modelled, every charge) lost in every period: PF 0.08 in 2021-22, 0.11 in 2025-26, a little worse than random timing. The radar is for spotting moves; your chart reading decides.",
      ],
    },
  },
};
