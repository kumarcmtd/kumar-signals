// AI-Test V2's engine: the timeframe confluence calls (15m / 30m / 1h / 4h)
// on both markets, logged under the bare "<SYMBOL>-<tf>" keys that AI-Test Pro
// and Trade Report share. Shared by the AI-Test V2 page and Ai Happy (which
// keeps it running while you watch Ai Happy), so both record the same calls.

import { useMemo } from "react";
import { useMarketStatus, usePortfolio } from "../../api/hooks";
import { useTimeframeSuite } from "../useTimeframeSuite";
import { useTradeLog } from "../useTradeLog";
import { projectPremium } from "../../components/aiTest/kit";
import { computePortfolioSummary } from "../../utils/portfolioStats";

/** The trader's journal win rate (fed into hit probabilities); an error answer from the journal API counts as no trades. */
export function useJournalWinRate(): number | null {
  const { data: trades } = usePortfolio();
  return useMemo(() => computePortfolioSummary(Array.isArray(trades) ? trades : []).winRate, [trades]);
}

export function useTestV2Engine(journalWinRate: number | null) {
  const { data: market } = useMarketStatus();
  const crude = useTimeframeSuite("CRUDEOIL", journalWinRate);
  const gas = useTimeframeSuite("NATURALGAS", journalWinRate);

  // Both markets are ticked every render, whichever cell is open -- otherwise
  // the other market's calls would stop advancing while you look elsewhere.
  // New calls open only while MCX is open: a closed market's option prices are
  // the last session's, so an "entry" then could never be bought. Calls
  // already running keep being tracked either way.
  const tradable = market?.isOpen === true;
  // Same keys as AI-Test Pro ("<symbol>-<tf>"), so the same rule: only the LIVE chain (useTimeframeSuite liveOptions)
  // projects a premium, opens a paper call or moves an open one -- never the copy kept after a failed refresh.
  const crudeProj = useMemo(() => crude.analyses.map((a) => (tradable ? projectPremium(a, crude.liveOptions) : null)), [crude.analyses, crude.liveOptions, tradable]);
  const gasProj = useMemo(() => gas.analyses.map((a) => (tradable ? projectPremium(a, gas.liveOptions) : null)), [gas.analyses, gas.liveOptions, tradable]);
  useTradeLog("CRUDEOIL", crude.analyses, crudeProj, crude.liveOptions);
  const tradeLogs = useTradeLog("NATURALGAS", gas.analyses, gasProj, gas.liveOptions);

  return { crude, gas, tradeLogs };
}
