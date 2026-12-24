// AI-BEST audited facts: copied ONLY from the GitHub Actions backtest (scripts/aibest/audit.ts, workflow "AI-BEST
// backtest", run 51531487016, rules at commit 35d5403), never hand-picked. A market whose rule does not pass the
// predeclared gate is labelled PAPER — NOT VALIDATED, and its signals are paper signals, never "buy".

import type { BestSym } from "./kit";

export interface MarketFacts {
  validated: boolean;
  verdict: string;
  /** One line for the signal card. */
  short: string;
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
  audited: true,
  run: "51531487016",
  commit: "35d5403",
  period: "1 Jan 2023 – 24 Dec 2026 (1,028 sessions, every minute replayed)",
  markets: {
    CRUDEOIL: {
      validated: false,
      verdict: "NOT VALIDATED — the rule lost money in every year of the backtest",
      short: "Backtest 2023-26: 527 paper trades, 33% in profit, net −₹302 a trade (profit factor 0.57) — no better than random timing.",
      lines: [
        "527 trades (0.5 a session): 33.4% in profit, profit factor 0.57, net −₹1,59,382 after every charge; average win ₹1,184, average loss ₹1,048; held 22 min on average.",
        "Exits: stop 247, time exit 203, ₹2,000 target 70, close 7 — the target was reached in 13% of trades.",
        "Every year lost: 2023 −₹19,859 (PF 0.74), 2024 −₹48,672 (0.56), 2025 validation −₹35,198 (0.63), 2026 test −₹55,653 (0.36).",
        "Matched random entry times did slightly better (−₹319 vs −₹363 a trade in 2025-26): the setups add no timing edge.",
        "Big moves (3+ five-minute ATRs): 3.1% caught before half the move, 3.3% after, 93.6% missed. 47% of trades were stopped out.",
        "Every gate line failed (validation, test, bootstrap lower bound −₹395 a trade, stress test, random timing, 3 of 4 years).",
        "Descriptive only: with a 65+ score (the backtest has no news history) — 2,285 trades, profit factor 0.47, also a loss.",
      ],
    },
    NATURALGAS: {
      validated: false,
      verdict: "NOT VALIDATED — net loss in 3 of 4 years",
      short: "Backtest 2023-26: 122 paper trades, 34% in profit, net −₹280 a trade (profit factor 0.61).",
      lines: [
        "122 trades (0.12 a session): 34.4% in profit, profit factor 0.61, net −₹34,101 after every charge; average win ₹1,267, average loss ₹1,092; held 25 min on average.",
        "Exits: stop 52, time exit 51, ₹2,000 target 14, close 5 — the target was reached in 11% of trades.",
        "2023 +₹3,683 (PF 1.21), 2024 −₹16,011 (0.15), 2025 validation −₹18,091 (0.40), 2026 test −₹3,682 (0.83).",
        "It did beat matched random entry times in 2025-26 (−₹330 vs −₹696 a trade) — but still lost money.",
        "Big moves: 0.5% caught before half the move, 0.7% after, 98.8% missed. 43% of trades were stopped out.",
        "Gate: 1 of 6 lines passed (random timing); validation, test, bootstrap (−₹478 a trade), stress and the yearly test failed.",
        "Descriptive only: with a 65+ score (no weather history in the backtest) — 1,583 trades, profit factor 0.41, also a loss.",
      ],
    },
  },
  caveats: [
    "Option premiums are MODELLED (Black-76 at a realized-volatility IV, the tested half-spread, liquidity assumed) — no history of MCX option quotes exists here.",
    "No usable history of headlines or weather-model runs: the catalyst part of the score sat at its neutral 8 of 25 (EIA reports excepted), so live signals with a fresh catalyst were not tested.",
    "Prices: Dukascopy 1-minute CFDs on the front NYMEX contracts, in MCX hours, at a smoothed USDINR — close to, not the same as, MCX futures.",
    "The stress test is harsh (twice the spread, one minute later, implied volatility 10% lower at exit): both markets collapse under it.",
    "Paper signals on this phone build a live forward record; a rule that lost in the backtest should not be traded with real money on hope.",
  ],
};
