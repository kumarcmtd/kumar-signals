// AI-Shoot's engine: hit-score calls on every timeframe of both markets,
// logged under SHOOT-<symbol>-<tf>. Shared by the AI-Shoot page and Ai Happy
// (which keeps it running while you watch Ai Happy), so both record the very
// same calls.

import { useMemo } from "react";
import { useHitScoreSuite } from "../useHitScoreSuite";
import { useTradeLog } from "../useTradeLog";
import { scanForHitScoreCalls, scanForNearMisses, type HitScoreCandidate } from "../../utils/hitScoreEngine";
import type { TimeframeAnalysis, Decision6 } from "../../utils/timeframeEngine";
import type { OptionsAnalytics } from "../../types";

export const SHOOT_PREFIX = "SHOOT";

interface ShootPremium {
  strike: number;
  optSide: "CE" | "PE";
  entry: number;
  targets: [number, number, number];
  stop: number;
  rr: number | null;
}

// Same delta~=0.5 ATM premium projection every other page in this app
// already uses, kept as this page's own independent copy.
function projectPremium(analysis: TimeframeAnalysis, options: OptionsAnalytics | undefined): ShootPremium | null {
  if (!options || options.error || !analysis.optSide || analysis.underlyingEntry === null || analysis.underlyingStop === null || !analysis.underlyingTargets) return null;
  const row = options.rows.find((r) => r.strike === options.atmStrike) ?? options.rows[Math.floor(options.rows.length / 2)];
  if (!row) return null;
  const leg = analysis.optSide === "CE" ? row.call : row.put;
  if (leg.ltp === null || leg.ltp <= 0) return null;
  const DELTA = 0.5;
  const favMove = Math.abs(analysis.underlyingTargets[0] - analysis.underlyingEntry);
  const riskMove = Math.abs(analysis.underlyingEntry - analysis.underlyingStop);
  const entry = leg.ltp;
  const targets: [number, number, number] = [
    Number((entry + DELTA * favMove).toFixed(2)),
    Number((entry + DELTA * Math.abs(analysis.underlyingTargets[1] - analysis.underlyingEntry)).toFixed(2)),
    Number((entry + DELTA * Math.abs(analysis.underlyingTargets[2] - analysis.underlyingEntry)).toFixed(2)),
  ];
  const stop = Number(Math.max(entry * 0.35, entry - DELTA * riskMove).toFixed(2));
  const rr = entry - stop !== 0 ? Number(((targets[0] - entry) / (entry - stop)).toFixed(2)) : null;
  return { strike: row.strike, optSide: analysis.optSide, entry, targets, stop, rr };
}

type Suite = ReturnType<typeof useHitScoreSuite>;
type Row = { tf: string; decision: Decision6; insufficient: string | null; optSide: "CE" | "PE" | null };

/** A timeframe trades (STRONG BUY / SELL by its bias) only when it is one of the qualifying hit-score calls. */
function rowsFor(symbol: string, entries: Suite["entries"], calls: HitScoreCandidate[]): Row[] {
  return entries.map((e) => {
    const qualifies = calls.some((c) => c.symbol === symbol && c.analysis.tf === e.tf);
    return {
      tf: e.tf,
      decision: qualifies ? (e.analysis.bias === "bullish" ? "STRONG BUY" : "STRONG SELL") : "WAIT",
      insufficient: e.analysis.insufficient,
      optSide: e.analysis.optSide,
    };
  });
}

export function useShootEngine(journalWinRate: number | null) {
  const crudeOil = useHitScoreSuite("CRUDEOIL", journalWinRate);
  const naturalGas = useHitScoreSuite("NATURALGAS", journalWinRate);

  const scanEntries = useMemo(
    () => [
      ...crudeOil.entries.map((e) => ({ symbol: "CRUDEOIL", analysis: e.analysis, candles: e.candles })),
      ...naturalGas.entries.map((e) => ({ symbol: "NATURALGAS", analysis: e.analysis, candles: e.candles })),
    ],
    [crudeOil.entries, naturalGas.entries]
  );
  const calls = useMemo(() => scanForHitScoreCalls(scanEntries), [scanEntries]);
  const nearMisses = useMemo(() => scanForNearMisses(scanEntries), [scanEntries]);

  const crudeOilAnalyses = useMemo(() => rowsFor("CRUDEOIL", crudeOil.entries, calls), [crudeOil.entries, calls]);
  const naturalGasAnalyses = useMemo(() => rowsFor("NATURALGAS", naturalGas.entries, calls), [naturalGas.entries, calls]);
  const crudeOilProjections = useMemo(() => crudeOil.entries.map((e) => projectPremium(e.analysis, crudeOil.options)), [crudeOil.entries, crudeOil.options]);
  const naturalGasProjections = useMemo(() => naturalGas.entries.map((e) => projectPremium(e.analysis, naturalGas.options)), [naturalGas.entries, naturalGas.options]);

  useTradeLog("CRUDEOIL", crudeOilAnalyses, crudeOilProjections, crudeOil.options, `${SHOOT_PREFIX}-CRUDEOIL`);
  const tradeLogs = useTradeLog("NATURALGAS", naturalGasAnalyses, naturalGasProjections, naturalGas.options, `${SHOOT_PREFIX}-NATURALGAS`);

  return { crudeOil, naturalGas, calls, nearMisses, tradeLogs };
}
