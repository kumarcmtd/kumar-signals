import { useEffect, useMemo, useState } from "react";
import { useCandles, useOptionsAnalytics, useMarketStatus } from "../api/hooks";
import { analyzeTimeframe } from "../utils/timeframeEngine";
import { computePriceSpeed } from "../utils/priceSpeed";
import { sessionStateNow, evaluateSessionSetup } from "../utils/sessionStrategyEngine";
import { projectPremiumFromUnderlying } from "../utils/optionProjection";
import { useEliteTradeLog } from "./useTradeLog";
import type { Decision6 } from "../utils/timeframeEngine";
import { incompleteOf } from "../utils/candleQuality";
import { contractMismatch, dailyUsable, liveChainOf } from "../utils/dailyUsable";

export type AiOwnSymbol = "CRUDEOIL" | "NATURALGAS";
const TRACKING_KEY: Record<AiOwnSymbol, string> = { CRUDEOIL: "AIOWN-CRUDEOIL", NATURALGAS: "AIOWN-NATURALGAS" };

// Ties the pure session-timing engine to live 15m candles + the option chain,
// and tracks whatever it fires under its own AIOWN-<symbol> line (so the
// server-side Cron advances/closes it exactly like every other engine's calls).
export function useAiOwn(symbol: AiOwnSymbol) {
  const c15 = useCandles(symbol, "15");
  const c1d = useCandles(symbol, "1D");
  const optionsQ = useOptionsAnalytics(symbol);
  const { data: market } = useMarketStatus();
  // The chain only while live (utils/dailyUsable.ts: latest request succeeded, readable). Without it a SELL waits (its
  // OI check cannot be done), and no premium is projected or tracked.
  const { chain } = liveChainOf(optionsQ);
  const liveOptions = chain ?? undefined;

  // A light clock tick so the active-window / countdown updates on their own.
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 15000);
    return () => clearInterval(t);
  }, []);

  const candles = useMemo(() => c15.data?.candles ?? [], [c15.data]);

  // While the daily candles (the previous session's pivot) are not usable (utils/dailyUsable.ts: a failed refresh, still
  // loading, an error or empty reply, too few candles, a mark in force, another contract, the wrong session), or the
  // 15-minute candles are withheld or for another contract, nothing is scored, no setup can fire (so no call is
  // tracked), and the card says DATA INCOMPLETE -- not "not enough candles", and not the session-window message.
  const daily = dailyUsable(c1d, [c15]);
  const dataIncomplete = incompleteOf(c15.data) ?? daily.reason ?? contractMismatch(c15.data, daily);
  const analysis = useMemo(() => {
    const a = analyzeTimeframe({ tf: "15", label: "15 Minutes", candles: dataIncomplete ? [] : candles, dailyCandles: daily.candles ?? undefined, options: liveOptions, chainUnavailable: chain === null });
    return dataIncomplete ? { ...a, insufficient: dataIncomplete } : a;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [candles, daily.candles, liveOptions, dataIncomplete]);

  const atmDelta = liveOptions?.atmStrike != null ? liveOptions.rows.find((r) => r.strike === liveOptions.atmStrike)?.call?.delta ?? null : null;
  const speed = useMemo(() => (candles.length ? computePriceSpeed(candles, atmDelta) : null), [candles, atmDelta]);

  const session = useMemo(() => sessionStateNow(now, market?.isOpen), [now, market?.isOpen]);
  const setup = useMemo(() => {
    const s = evaluateSessionSetup(session, analysis, speed);
    // `analysis.insufficient` already makes it WAIT with no side; only the reason shown changes.
    return dataIncomplete ? { ...s, waitingReason: dataIncomplete } : s;
  }, [session, analysis, speed, dataIncomplete]);

  const proj = useMemo(() => {
    if (!setup.optSide || analysis.underlyingEntry === null || analysis.underlyingStop === null || !analysis.underlyingTargets) return null;
    const p = projectPremiumFromUnderlying(setup.optSide, analysis.underlyingEntry, analysis.underlyingStop, analysis.underlyingTargets, liveOptions);
    return p ? { strike: p.strike, optSide: setup.optSide, entry: p.entry, targets: p.targets, stop: p.stop } : null;
  }, [setup, analysis, liveOptions]);

  const meta = useMemo(
    () => ({ label: `AI Own · ${session.active?.label ?? "Session"}`, reasons: setup.reasons, confirmingTimeframes: [] }),
    [session, setup]
  );

  const tradeLog = useEliteTradeLog(TRACKING_KEY[symbol], setup.decision as Decision6, setup.optSide, proj, liveOptions, meta);

  return {
    session,
    setup,
    analysis,
    speed,
    options: liveOptions,
    candles,
    tradeLog,
    trackingKey: TRACKING_KEY[symbol],
    liveDataUnavailable: (chain === null && optionsQ.status !== "pending") || dataIncomplete !== null,
    dataIncomplete,
  };
}
