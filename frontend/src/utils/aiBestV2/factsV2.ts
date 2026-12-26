// AI-BEST V2 replay facts shown on the page: copied by hand from the GitHub Actions audit logs
// (scripts/aibestV2/audit.ts; training runs 51542530019 + 51544005490, final run 51544551344, re-check 51925996272 after
// the opening-range replay fix — the 2025-26 lines come from the re-check). Nothing here is
// computed on the phone and nothing is estimated. Options in the replay are MODELLED (Black-76, tested spread);
// news and weather have no usable history, so Engine C was replayed on EIA reports only.

import type { BestSym } from "../aiBest/kit";

export interface V2MarketFacts {
  validated: boolean;
  verdict: string;
  lines: string[];
}
export interface V2Facts {
  audited: boolean;
  period: string;
  runs: string;
  commit: string;
  rounds: string;
  markets: Record<BestSym, V2MarketFacts>;
}

export const AI_BEST_V2_FACTS: V2Facts = {
  audited: true,
  period: "Training 2023-24 · validation 2025 · holdout 2026 (to 24 Dec)",
  runs: "51542530019, 51544005490, 51544551344, re-check 51925996272",
  commit: "cbe3f4c",
  rounds: "Two training rounds (the second only cut noise); thresholds frozen before 2025-26 was replayed. Re-checked after a replay fix (opening ranges had been read from the wrong day, so opening-range setups were missing): same verdict, figures below from the re-check.",
  markets: {
    CRUDEOIL: {
      validated: false,
      verdict: "NOT VALIDATED — DETECTION ONLY",
      lines: [
        "No engine × score threshold made money in training (profit factor 0.33-0.48), so no engine may execute.",
        "Engine entries were no better than a random entry minute on the same day (A −₹230 vs −₹240 random a trade; B −₹280 vs −₹245).",
        "Unfiltered for information: 2025 PF 0.32 (750 trades, −₹239 a trade); 2026 PF 0.34 (748 trades, −₹456 a trade). Existing engine: 2025 PF 0.62, 2026 PF 0.38.",
        "Big moves flagged before half their size: V2 86% in 2025 and 86% in 2026 vs the existing engine's 3%. But V2 is switched on about 25% of the time, and a random switch that often would flag 97% — so this is not a real early edge.",
      ],
    },
    NATURALGAS: {
      validated: false,
      verdict: "NOT VALIDATED — DETECTION ONLY",
      lines: [
        "No engine × score threshold made money in training (profit factor 0.30-0.41), so no engine may execute.",
        "Engine entries were no better than a random entry minute (A −₹383 vs −₹349 random a trade; B −₹326 vs −₹334).",
        "Unfiltered for information: 2025 PF 0.34 (625 trades, −₹448 a trade); 2026 PF 0.35 (580 trades, −₹358 a trade). Existing engine: 2025 PF 0.40, 2026 PF 0.77.",
        "Big moves flagged before half their size: V2 86% in 2025 and 85% in 2026 vs the existing engine's under 1%. But V2 is switched on about 25% of the time, and a random switch that often would flag 97% — so this is not a real early edge.",
      ],
    },
  },
};
