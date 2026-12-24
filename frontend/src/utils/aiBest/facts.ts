// AI-BEST audited facts: filled in ONLY from the GitHub Actions backtest (scripts/audit/aiBestAudit.ts), never by
// hand-picked numbers. Until a market passes the predeclared gate, its signals are labelled PAPER — NOT VALIDATED.

import type { BestSym } from "./kit";

export interface MarketFacts {
  validated: boolean;
  verdict: string;
  lines: string[];
}
export interface BestFacts {
  audited: boolean;
  run: string | null;
  commit: string | null;
  period: string;
  markets: Record<BestSym, MarketFacts>;
  caveats: string[];
}

export const AI_BEST_FACTS: BestFacts = {
  audited: false,
  run: null,
  commit: null,
  period: "not yet run",
  markets: {
    CRUDEOIL: { validated: false, verdict: "NOT VALIDATED — backtest pending", lines: [] },
    NATURALGAS: { validated: false, verdict: "NOT VALIDATED — backtest pending", lines: [] },
  },
  caveats: [],
};
