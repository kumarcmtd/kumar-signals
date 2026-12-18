// Ai Happy for one market: every page's running call (weighted by its record),
// the Trade Card, the news and the clock -> one answer (utils/happy). A BUY is
// recorded under HAPPY-<symbol> and then followed to target / stop / day end
// like every page's call -- the server keeps following it when the app is shut.

import { useCallback, useEffect, useMemo } from "react";
import { useOptionsAnalytics } from "../../api/hooks";
import { useAppStore } from "../../store/appStore";
import { useTradeVerdict } from "../useTradeVerdict";
import { advanceTradeLog, liveLtpFor, type TradeLogEntry } from "../../utils/tradeLogCore";
import { scheduledEvents } from "../../utils/timeProfileEngine";
import { newsVsSide } from "../../utils/newsPulse";
import type { PageScore } from "../../utils/callMarks";
import { pageVotes, type Trust } from "../../utils/happy/votes";
import { COOL_OFF_MIN, decideHappy, type CardRead, type HappyDecision } from "../../utils/happy/decide";
import type { OptionsAnalytics } from "../../types";

export type HappySym = "CRUDEOIL" | "NATURALGAS";
export const happyKey = (sym: HappySym) => `HAPPY-${sym}`;

/** What both markets share: the logs, each page's record, Ai-Trust's record, today's stops and the clock. */
export interface HappyShared {
  logs: Record<string, TradeLogEntry[]>;
  recent: Record<HappySym, PageScore[]>;
  allTime: Record<HappySym, PageScore[]>;
  cardTrust: Record<HappySym, Trust>;
  stopsToday: number;
  marketOpen: boolean;
  minutesToClose: number | null;
  /** A minute clock. */
  now: number;
}

/** Opens Ai Happy's call on a BUY, and moves a running one along with the live premium. */
function useHappyLog(sym: HappySym, d: HappyDecision, options: OptionsAnalytics | undefined, history: TradeLogEntry[] | undefined) {
  const setTradeLog = useAppStore((s) => s.setTradeLog);
  useEffect(() => {
    const h = history ?? [];
    const last = h[h.length - 1];
    const open = last && !last.closed ? last : undefined;
    const buy = d.action === "BUY" ? d.plan : null;
    const next = advanceTradeLog(
      h,
      {
        decision: buy ? (buy.side === "CE" ? "STRONG BUY" : "STRONG SELL") : "WAIT",
        insufficient: null,
        optSide: buy?.side ?? null,
        proj: buy ? { strike: buy.strike, optSide: buy.side, entry: Math.round(buy.entry * 100) / 100, targets: buy.targets, stop: buy.stop } : null,
        liveLtpForOpen: open ? liveLtpFor(options, open.strike, open.optSide) : null,
        meta: buy ? { label: `Ai Happy · ${d.stars}/5`, reasons: [d.reason, ...d.why], confirmingTimeframes: d.agree.map((v) => v.page) } : undefined,
      },
      Date.now()
    );
    if (next !== h) setTradeLog(happyKey(sym), next);
  }, [sym, d, options, history, setTradeLog]);
}

export function useHappyMarket(sym: HappySym, shared: HappyShared) {
  const tv = useTradeVerdict(sym);
  const optionsQ = useOptionsAnalytics(sym);
  const options = optionsQ.data && !optionsQ.data.error ? optionsQ.data : undefined;
  const { logs, now, recent, allTime } = shared;

  const { votes, mixed } = useMemo(() => pageVotes(logs, sym, now, recent[sym], allTime[sym]), [logs, sym, now, recent, allTime]);
  const log = logs[happyKey(sym)];
  const running = useMemo(() => {
    const last = log?.[log.length - 1];
    return last && !last.closed ? last : null;
  }, [log]);
  // After Ai Happy's stop-loss here, a rest before the next call on this market.
  const coolOffUntil = useMemo(() => {
    let until: number | null = null;
    for (const e of log ?? []) if (e.closed && e.status === "sl_hit" && e.closedAt) until = Math.max(until ?? 0, e.closedAt + COOL_OFF_MIN * 60_000);
    return until;
  }, [log]);
  const event = useMemo(() => {
    const e = scheduledEvents(now).find((x) => x.affects === sym);
    return e ? { name: e.name, istLabel: e.istLabel, minutesAway: e.minutesAway, minutesSince: e.minutesSince, atIso: e.atIso, moved: e.source.includes("holiday") } : null;
  }, [now, sym]);

  const v = tv.verdict;
  const pick = tv.pick;
  const cardTrust = shared.cardTrust[sym];
  const card = useMemo<CardRead | null>(
    () =>
      v.action === "NO_DATA"
        ? null
        : { action: v.action, side: v.side, reason: v.reason, trust: cardTrust, pick: pick ? { strike: pick.strike, side: pick.side, ltp: pick.ltp, atStop: pick.atStop, atT1: pick.atT1, atT2: pick.atT2 } : null },
    [v, pick, cardTrust]
  );
  const news = useMemo(() => (tv.news ? { CE: newsVsSide(tv.news, "CE"), PE: newsVsSide(tv.news, "PE") } : null), [tv.news]);
  const ltp = useCallback((strike: number, side: "CE" | "PE") => liveLtpFor(options, strike, side), [options]);
  const expiryToday = tv.optionDays !== null && tv.optionDays <= 0;

  const decision = useMemo(
    () => decideHappy({ now, ready: v.action !== "NO_DATA", marketOpen: shared.marketOpen, minutesToClose: shared.minutesToClose, votes, card, news, event, expiryToday, stopsToday: shared.stopsToday, running, coolOffUntil, ltp }),
    [now, v.action, shared.marketOpen, shared.minutesToClose, votes, card, news, event, expiryToday, shared.stopsToday, running, coolOffUntil, ltp]
  );
  useHappyLog(sym, decision, options, log);

  return { decision, running, verdict: v, livePrice: tv.livePrice, options, votes, mixed, event, news: tv.news, loading: tv.loading, error: tv.error, ltp };
}

export type HappyMarket = ReturnType<typeof useHappyMarket>;
