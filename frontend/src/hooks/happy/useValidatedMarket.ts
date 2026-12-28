// Ai Happy for one market (v3, after the strategy audit): the live signal
// filter (utils/strategy/live.ts) on finished candles, the live option chain,
// the clock and the report calendar. The SERVER records a SIGNAL as a paper
// call under HAPPY-<symbol> (src/happyCron.ts) -- one writer, so a call is
// never logged twice and is logged with the app closed too. Here it is shown,
// and a running call is moved along with the live premium.

import { useEffect, useMemo } from "react";
import { useCandles, useHistory30m, useOptionsAnalytics } from "../../api/hooks";
import { useAppStore } from "../../store/appStore";
import { advanceTradeLog, liveLtpFor, type TradeLogEntry } from "../../utils/tradeLogCore";
import { atmLegs, daysToExpiryOf, happyKey } from "../../utils/strategy/record";
import { scheduledEvents } from "../../utils/timeProfileEngine";
import { HIGHER_TF, liveDecision, SIGNAL_LIFE_MIN, type LiveDecision } from "../../utils/strategy/live";
import { VALIDATED } from "../../utils/strategy/validated";
import { configTag, liveMonitor, type LiveRecord } from "../../utils/strategy/liveMonitor";
import type { OptionsAnalytics } from "../../types";
import { incompleteOf } from "../../utils/candleQuality";

export type HappySym = "CRUDEOIL" | "NATURALGAS";
export { happyKey };
/** Two stop-losses in a day (both markets) = no new call until tomorrow. */
export const MAX_STOPS_PER_DAY = 2;

export interface HappyShared {
  logs: Record<string, TradeLogEntry[]>;
  stopsToday: number;
  marketOpen: boolean;
  minutesToClose: number | null;
  /** A minute clock. */
  now: number;
}

/** Moves Ai Happy's running call along with the live premium (the server records new calls). */
function useHappyLog(sym: HappySym, options: OptionsAnalytics | undefined, history: TradeLogEntry[] | undefined) {
  const setTradeLog = useAppStore((s) => s.setTradeLog);
  useEffect(() => {
    const h = history ?? [];
    const last = h[h.length - 1];
    if (!last || last.closed) return;
    const next = advanceTradeLog(h, { decision: "WAIT", insufficient: null, optSide: null, proj: null, liveLtpForOpen: liveLtpFor(options, last.strike, last.optSide) }, Date.now());
    if (next !== h) setTradeLog(happyKey(sym), next);
  }, [sym, options, history, setTradeLog]);
}

export function useValidatedMarket(sym: HappySym, shared: HappyShared) {
  const { now, logs } = shared;
  // With the excluded-row marks: AI-Happy's own rule (guards.ts candleHealth) applies them -- 2-hour NO TRADE, the
  // same as the server's happyCron. Its daily bars take the shared rule (no daily trend while withheld, as on the server).
  const c5Q = useCandles(sym, "5", { marked: true });
  const needs30 = VALIDATED.some((c) => c.sym === sym && c.tf >= 60);
  const h30Q = useHistory30m(sym, needs30);
  // The daily trend is read from the long daily history, exactly as the server does (no call until it is in).
  const needsDaily = VALIDATED.some((c) => c.sym === sym && HIGHER_TF[c.tf] === 1440);
  const dailyQ = useCandles(sym, "1D");
  const dailyData = dailyQ.data;
  const dailyLoading = dailyQ.isLoading;
  const daily = useMemo(() => (!needsDaily ? undefined : dailyData && "candles" in dailyData && Array.isArray(dailyData.candles) ? dailyData.candles : dailyLoading ? null : []), [needsDaily, dailyData, dailyLoading]);
  const dailyWithheld = needsDaily ? incompleteOf(dailyData) : null;
  const optionsQ = useOptionsAnalytics(sym);
  const options = optionsQ.data && !optionsQ.data.error ? optionsQ.data : undefined;
  const c5 = c5Q.data?.candles;
  const log = logs[happyKey(sym)];
  const last = log?.[log.length - 1];
  const running = last && !last.closed ? last : null;
  // The call just taken (open or already closed) blocks the same signal from being taken twice.
  const justTaken = !!last && now - last.openedAt < (SIGNAL_LIFE_MIN + 5) * 60_000;

  const event = useMemo(() => {
    const e = scheduledEvents(now).find((x) => x.affects === sym);
    return e ? { name: e.name, istLabel: e.istLabel, minutesAway: e.minutesAway, minutesSince: e.minutesSince, atIso: e.atIso, moved: e.source.includes("holiday") } : null;
  }, [now, sym]);

  // Each approved setting's live paper record -- the same function the server uses, on the same log.
  const records = useMemo(() => {
    const out: Record<string, LiveRecord> = {};
    for (const c of VALIDATED.filter((x) => x.sym === sym)) out[configTag(c)] = liveMonitor(c, log);
    return out;
  }, [sym, log]);

  const decision = useMemo<LiveDecision | null>(() => {
    if (!c5?.length || daily === null) return null;
    const d = liveDecision({
      sym,
      now,
      c5,
      c30: h30Q.data?.candles,
      daily,
      dailyWithheld,
      marketOpen: shared.marketOpen,
      minutesToClose: shared.minutesToClose,
      event: event ? { name: event.name, minutesAway: event.minutesAway, minutesSince: event.minutesSince } : null,
      daysToExpiry: daysToExpiryOf(options?.expiry, now),
      // At the money from the LIVE price, IV and delta worked out there (the chain's own come from the previous close).
      chain: atmLegs(options, { price: c5[c5.length - 1].close, now }),
      running: !!running || justTaken,
      records,
    });
    if (shared.stopsToday < MAX_STOPS_PER_DAY) return d;
    // Capital protection on top of the tested rules: two stop-losses today and the day is over.
    const checks = [...d.checks, { key: "running" as const, label: "Daily loss limit", ok: false, text: `${shared.stopsToday} stop-losses today — no new call until tomorrow` }];
    return { kind: "NO_TRADE", checks, qualified: d.kind === "NO_TRADE" ? d.qualified : 1 };
  }, [c5, sym, now, h30Q.data, daily, dailyWithheld, shared.marketOpen, shared.minutesToClose, shared.stopsToday, event, options, running, justTaken, records]);
  useHappyLog(sym, options, log);

  const lastClose = c5?.length ? c5[c5.length - 1].close : null;
  return {
    decision,
    records,
    running,
    event,
    livePrice: lastClose,
    ltp: (strike: number, side: "CE" | "PE") => liveLtpFor(options, strike, side),
    loading: c5Q.isLoading,
    error: c5Q.data && "error" in c5Q.data ? String((c5Q.data as { error?: string }).error ?? "") : c5Q.error ? String(c5Q.error) : null,
  };
}

export type ValidatedMarket = ReturnType<typeof useValidatedMarket>;
