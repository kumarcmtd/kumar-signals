// AI-BEST Radar replay facts shown on the page: copied by hand from the GitHub Actions audit logs
// (scripts/aibestRadar). Nothing here is computed on the phone and nothing is estimated.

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
  audited: false,
  period: "",
  run: "",
  commit: "",
  markets: { CRUDEOIL: { lines: [] }, NATURALGAS: { lines: [] } },
};
