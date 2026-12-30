// AI-BEST for one market: reads the app's SHARED queries (5-minute candles, 30-minute history, option chain, news
// feed -- the same cache entries other pages use, so nothing is polled twice) plus AI-BEST's own light 1-minute
// feed, weather snapshots and lot sizes; runs the engine; records TRIGGERED signals in AI-BEST's own store and
// replays the open ones on the 1-minute candles. Writes nothing to Ai Happy's trade logs. With FEATURES.AI_BEST_V2
// it also runs the V2 engines on the same data (their own risk book; signals recorded only when executable).
// Both engines use only candles that had FINISHED when they were fetched (a forming candle is never counted).

import { useEffect, useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, type AiBestFeedStatus } from "../../api/client";
import { useCandles, useHistory30m, useNewsFeed, useOptionsAnalytics } from "../../api/hooks";
import { useAiBest as useBestStore } from "../../store/aiBestStore";
import { bestEngine, type BestView } from "../../utils/aiBest/engine";
import { AI_BEST_FACTS } from "../../utils/aiBest/facts";
import { excludedSpans, resolveSignal, signalOf, type BestSignal } from "../../utils/aiBest/history";
import type { BestSym } from "../../utils/aiBest/kit";
import { TICK_SIZE } from "../../utils/strategy/costs";
import type { Bar } from "../../utils/strategy/series";
import { FEATURES } from "../../config/features";
import { bestV2, type V2View } from "../../utils/aiBestV2/engineV2";
import { buildRadar, type RadarView } from "../../utils/aiBestRadar/radar";
import type { RadarFeeds } from "../../utils/aiBestRadar/replay";
import { AI_BEST_V2_FACTS } from "../../utils/aiBestV2/factsV2";
import { dayOf, resolveV2, signalV2Of } from "../../utils/aiBestV2/historyV2";
import { completeCandles, dataTime } from "../../utils/aiBestV2/reliability";
import { mayRecord } from "../../utils/aiBest/freshness";
import { usableNews } from "../../utils/aiBest/news";
import type { OptionsAnalytics } from "../../types";
import { useBestBars } from "./useBestBars";
import { estimateTargetProbability, type OptionPaperRecord, type TargetProbability } from "../../utils/aiBest/probability";

const istDateKey = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);

export interface BestMarket {
  view: BestView;
  /** The V2 engines (null when FEATURES.AI_BEST_V2 is off). */
  v2: V2View | null;
  /** The Opportunity Radar (null when FEATURES.AI_BEST_RADAR is off). Detection only: never recorded. */
  radar: RadarView | null;
  /** The radar's inputs, for its session tracking (aiBestRadar/replay.ts); null when the radar is off. */
  radarFeeds: RadarFeeds | null;
  bars1: Bar[];
  loading: boolean;
  /** The shared option chain (the radar paper log reads its quotes; no extra request). */
  chain: OptionsAnalytics | null;
  chainAt: number | null;
  /** AI-BEST-local forward paper outcomes monitored using selected-option bid quotes. */
  optionPapers: OptionPaperRecord[];
  /** Empirical probability of the ₹2,000-per-lot target being touched before the initial stop. */
  targetProbability: TargetProbability | null;
  lots: Record<string, number | null> | null;
  /** Origin, exchange timestamp and latest refresh failure for the dedicated one-minute feed. */
  feed: AiBestFeedStatus | null;
  /** Manually refresh the dedicated one-minute feed. */
  refresh: () => Promise<unknown>;
  /** Whether the dedicated one-minute feed is currently fetching. */
  refreshing: boolean;
}

export function useBestMarket(sym: BestSym, now: number, record = true, includeExtras = true): BestMarket {
  const bars = useBestBars(sym);
  // Match AI20-20's fast option-premium sampling: refresh the shared quote query
  // every 8s. React Query deduplicates this with other pages using the same key.
  const queryClient = useQueryClient();
  useEffect(() => {
    const timer = setInterval(() => {
      void queryClient.invalidateQueries({ queryKey: ["options-analytics", sym] });
    }, 8_000);
    return () => clearInterval(timer);
  }, [queryClient, sym]);
  // With the excluded-row marks: AI-BEST applies its own, stricter rule (aiBestV2/reliability.ts bestDataQuality).
  const c5 = useCandles(sym, "5", { marked: true });
  const h30 = useHistory30m(sym, true);
  const chain = useOptionsAnalytics(sym);
  const news = useNewsFeed();
  const wx = useQuery({ queryKey: ["ai-best-weather"], queryFn: api.aiBestWeather, enabled: sym === "NATURALGAS", staleTime: 5 * 60_000, refetchInterval: 10 * 60_000 });
  const lots = useQuery({ queryKey: ["ai-best-contracts"], queryFn: api.aiBestContracts, staleTime: 6 * 3600_000, refetchInterval: false });
  const settings = useBestStore((s) => s.settings);
  const costs = useBestStore((s) => s.costs);
  const signals = useBestStore((s) => s.signals);
  const upsert = useBestStore((s) => s.upsert);
  const optionPapers = useBestStore((s) => s.optionPapers);
  const recordOptionPaper = useBestStore((s) => s.recordOptionPaper);
  const updateOptionPaper = useBestStore((s) => s.updateOptionPaper);
  // Each engine has its own day book: their limits never mix.
  const day = useMemo(() => dayOf(signals, now, false), [signals, now]);
  const dayV2 = useMemo(() => dayOf(signals, now, true), [signals, now]);
  const chainData = chain.data ?? null;
  const chainAt = chain.data && !chain.data.error ? chain.dataUpdatedAt || null : null;
  const lot = lots.data?.lots?.[sym] ?? null;
  // When each feed's data came from the exchange: AI-BEST's 1-minute feed reports it; the shared 5-minute feed
  // does not, so its receive time minus the server's cache margin is used.
  const m1At = bars.data ? dataTime(bars.data.asOf, bars.dataUpdatedAt || null) : null;
  const m1TimeKnown = typeof bars.data?.asOf === "number";
  const c5At = c5.data ? dataTime(null, c5.dataUpdatedAt || null) : null;
  const c5Raw = c5.data && "candles" in c5.data ? c5.data.candles : undefined;
  const m1Done = useMemo(() => (bars.data ? completeCandles(bars.data.candles, 1, m1At, now) : undefined), [bars.data, m1At, now]);
  const c5Done = useMemo(() => (c5Raw ? completeCandles(c5Raw, 5, c5At, now) : undefined), [c5Raw, c5At, now]);
  const m1Error = bars.error ? String((bars.error as Error).message ?? bars.error) : null;
  const newsArticles = usableNews(news.data);
  const view = useMemo(
    () =>
      bestEngine({
        sym,
        now,
        m1: m1Done,
        m1Error,
        c5: c5Done,
        c30: h30.data && !h30.data.error ? h30.data.candles : undefined,
        chain: chainData,
        chainAt,
        news: newsArticles,
        wx: wx.data,
        lot,
        costs,
        settings,
        day,
      }),
    [sym, now, m1Done, m1Error, c5Done, h30.data, chainData, chainAt, newsArticles, wx.data, lot, costs, settings, day],
  );
  const v2 = useMemo(
    () => (FEATURES.AI_BEST_V2 && includeExtras ? bestV2({ sym, now, m1: bars.data?.candles, m1FetchedAt: m1At, m1TimeKnown, m1Error, c5: c5Raw, c5FetchedAt: c5At, c30: h30.data && !h30.data.error ? h30.data.candles : undefined, chain: chainData, chainAt, news: newsArticles, wx: wx.data, lot, costs, settings, day: dayV2 }) : null),
    [sym, now, bars.data, m1At, m1TimeKnown, m1Error, c5Raw, c5At, h30.data, chainData, chainAt, newsArticles, wx.data, lot, costs, settings, dayV2, includeExtras],
  );
  const radar = useMemo(
    () => (FEATURES.AI_BEST_RADAR && includeExtras ? buildRadar({ sym, now, m1: bars.data?.candles, m1FetchedAt: m1At, m1TimeKnown, m1Error, c5: c5Raw, c5FetchedAt: c5At, c30: h30.data && !h30.data.error ? h30.data.candles : undefined, chain: chainData, chainAt, news: newsArticles, wx: wx.data, lot, costs, settings }) : null),
    [sym, now, bars.data, m1At, m1TimeKnown, m1Error, c5Raw, c5At, h30.data, chainData, chainAt, newsArticles, wx.data, lot, costs, settings, includeExtras],
  );
  const radarFeeds = useMemo<RadarFeeds | null>(
    () => (FEATURES.AI_BEST_RADAR && includeExtras ? { sym, contract: bars.data?.symbol ?? null, m1: bars.data?.candles, m1At, c5: c5Raw, c5At, c30: h30.data && !h30.data.error ? h30.data.candles : undefined, news: newsArticles, wx: wx.data } : null),
    [sym, bars.data, m1At, c5Raw, c5At, h30.data, newsArticles, wx.data, includeExtras],
  );
  const bars1 = useMemo<Bar[]>(() => (m1Done ?? []).map((c) => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 })), [m1Done]);

  // AI20-20-style premium outcome journal, stored inside AI-BEST's own store.
  // Entries use the selected option's ask + slippage; progress / exits use the
  // selected contract's bid. This deliberately does NOT use the shared app trade log.
  const trackDecision = view.decision;
  const trackSetup = trackDecision?.setup;
  const trackOption = view.option?.chosen;
  const trackPlan = trackDecision?.plan;
  const freshM1 = view.data.find((r) => r.label === "1-minute candles")?.ok === true;
  const freshChain = view.data.find((r) => r.label === "Option chain")?.ok === true;
  const cleanRows = view.data.find((r) => r.label === "Upstox candle rows")?.ok === true;
  const trackable = view.session.open && freshM1 && freshChain && cleanRows &&
    trackSetup?.stage === "TRIGGERED" && !!trackOption && !!trackPlan &&
    trackPlan.target > trackPlan.buy && trackPlan.stop < trackPlan.buy &&
    trackOption.bid !== null && trackOption.bid !== undefined && trackOption.bid > trackPlan.stop;

  const paperRecord = useMemo<OptionPaperRecord | null>(() => {
    if (!trackable || !trackSetup || !trackOption || !trackPlan || trackSetup.triggerAt === null) return null;
    const move = trackPlan.target - trackPlan.buy;
    const nowBid = trackOption.bid !== null && trackOption.bid !== undefined ? trackOption.bid : null;
    return {
      id: `${sym}|${trackSetup.side}|${trackSetup.id}|${trackSetup.tf}|${trackSetup.triggerAt}`,
      side: trackSetup.side,
      setupId: trackSetup.id,
      tf: trackSetup.tf,
      triggerAt: trackSetup.triggerAt,
      strike: trackOption.strike,
      optionLabel: trackOption.label,
      expiry: view.option?.expiry ?? "",
      entry: trackPlan.buy,
      stop: trackPlan.stop,
      target: trackPlan.target,
      t2: Number((trackPlan.buy + move * 1.6).toFixed(2)),
      t3: Number((trackPlan.buy + move * 2.25).toFixed(2)),
      qty: trackPlan.qty,
      lots: trackPlan.lots,
      targetRs: settings.targetRs,
      targetMode: settings.mode,
      costKey: JSON.stringify(costs),
      passedChecks: trackDecision?.pass === true,
      openedAt: now,
      lastBid: nowBid,
      lastBidAt: nowBid !== null ? chainAt : null,
      highBid: nowBid ?? trackPlan.buy,
      status: "running",
      exitBid: null,
      closedAt: null,
    };
  }, [trackable, trackSetup, trackOption, trackPlan, sym, view.option?.expiry, now, chainAt]);

  useEffect(() => {
    if (paperRecord) recordOptionPaper(paperRecord);
  }, [paperRecord, recordOptionPaper]);

  // Advance every open AI-BEST paper entry from fresh executable bid quotes,
  // even when its detector is no longer the current headline. If the session
  // ends with a recent quote and T1 was not reached, mark a timed-out miss.
  useEffect(() => {
    for (const entry of optionPapers) {
      if (entry.status !== "running" || !entry.id.startsWith(`${sym}|`)) continue;
      const sameSessionDay = istDateKey(now) === istDateKey(entry.openedAt);
      if (!sameSessionDay || !view.session.open) {
        // An intraday option candidate cannot silently carry into tomorrow.
        // A recent final bid makes this a time-expired miss; an old quote is unknown.
        const recent = entry.lastBid !== null && entry.lastBidAt !== null && now - entry.lastBidAt <= 5 * 60_000;
        updateOptionPaper(entry.id, {
          status: recent ? "time" : "unknown",
          exitBid: recent ? entry.lastBid : null,
          closedAt: now,
        });
        continue;
      }
      if (chainData && !chainData.error && chainAt !== null && now - chainAt <= 30_000) {
        const row = chainData.rows.find((r) => r.strike === entry.strike);
        const leg = row ? (entry.side === "CE" ? row.call : row.put) : null;
        const bid = typeof leg?.bid === "number" && Number.isFinite(leg.bid) && leg.bid > 0 ? leg.bid : null;
        if (bid !== null) {
          const next: Partial<OptionPaperRecord> = {
            lastBid: bid,
            lastBidAt: chainAt,
            highBid: Math.max(entry.highBid, bid),
            ...(bid >= entry.target
              ? { status: "target" as const, exitBid: bid, closedAt: chainAt }
              : bid <= entry.stop
                ? { status: "stop" as const, exitBid: bid, closedAt: chainAt }
                : {}),
          };
          if (next.lastBid !== entry.lastBid || next.lastBidAt !== entry.lastBidAt ||
              next.highBid !== entry.highBid || next.status !== entry.status) {
            updateOptionPaper(entry.id, next);
          }
        }
      }
    }
  }, [optionPapers, chainData, chainAt, now, view.session.open, sym, updateOptionPaper]);

  const marketOptionPapers = useMemo(() => optionPapers.filter((e) => e.id.startsWith(`${sym}|`)), [optionPapers, sym]);
  const targetProbability = useMemo(
    () => trackSetup ? estimateTargetProbability(marketOptionPapers, trackSetup.side, trackSetup.id, trackSetup.tf, { targetRs: settings.targetRs, mode: settings.mode, lots: settings.lots, costKey: JSON.stringify(costs), passedChecks: trackDecision?.pass === true }) : null,
    [marketOptionPapers, trackSetup, trackDecision?.pass, settings.targetRs, settings.mode, settings.lots, costs],
  );
  // Minutes the server excluded (malformed Upstox rows): an open paper signal that passes one becomes "unknown".
  const excluded = useMemo(() => excludedSpans(bars.data?.candles), [bars.data]);
  // Record a new signal once (existing engine: TRIGGERED; V2: executable); replay the open ones of this market on
  // the finished 1-minute candles, each with its own rules.
  useEffect(() => {
    if (!record) return;
    const updates: BestSignal[] = [];
    const slip = costs.slipTicks * TICK_SIZE[sym];
    // Never from stale candles (the engines block that already; this keeps it so if a rule ever changes).
    const fresh = mayRecord(bars1, now);
    const sig = signalOf(view, AI_BEST_FACTS.markets[sym].validated, costs, slip);
    if (fresh && sig && !signals.some((s) => s.id === sig.id)) updates.push(sig);
    const sig2 = v2 ? signalV2Of(v2, AI_BEST_V2_FACTS.markets[sym].validated, costs, slip) : null;
    if (fresh && sig2 && !signals.some((s) => s.id === sig2.id)) updates.push(sig2);
    for (const s of signals) {
      if (s.sym !== sym || s.status !== "open") continue;
      const r = s.v2 ? resolveV2(s, bars1, now, excluded) : resolveSignal(s, bars1, now, excluded);
      if (r.status !== "open") updates.push(r);
    }
    if (updates.length) upsert(updates);
  }, [view, v2, bars1, excluded, signals, upsert, sym, costs, now, record]);
  return { view, v2, radar, radarFeeds, bars1, loading: bars.isLoading || c5.isLoading, chain: chainData && !chainData.error ? chainData : null, chainAt, optionPapers: marketOptionPapers, targetProbability, lots: lots.data?.lots ?? null, feed: bars.data?.feed ?? null, refresh: () => bars.refetch(), refreshing: bars.isFetching };
}
