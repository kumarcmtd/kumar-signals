// The candle feeds the page-wide notice of excluded Upstox rows reads (components/DataQualityBanner.tsx), and
// which of them the pages withhold while a mark is in force (utils/candleQuality.ts gateReply).
import type { Query } from "@tanstack/react-query";
import type { Candle } from "../types";
import { candleQuality, type CandleQuality, ruleSpan } from "./candleQuality";

export const FEEDS: Record<string, { tf: (key: readonly unknown[]) => string | number; name: (key: readonly unknown[]) => string; withheld: boolean }> = {
  candles: { tf: (k) => String(k[2]), name: (k) => `${k[1]} ${k[2] === "1D" ? "daily" : `${k[2]}-minute`} candles`, withheld: true },
  "candles-depth-context": { tf: () => 15, name: (k) => `${k[1]} 15-minute candles`, withheld: true },
  "history-5m": { tf: () => 5, name: (k) => `${k[1]} 20-day 5-minute history`, withheld: true },
  "history-30m": { tf: () => 30, name: (k) => `${k[1]} 90-day 30-minute history`, withheld: false },
  "ai-best-bars": { tf: () => 1, name: (k) => `${k[1]} AI-BEST 1-minute candles`, withheld: false },
};

export interface FeedNote {
  feed: string;
  q: CandleQuality;
  red: boolean;
  /** What is withheld while red, in the rule's words for the feed's timeframe (ruleSpan). */
  span: string;
}

/** The marked feeds among cached replies (exported for tests). */
export function feedNotes(queries: readonly Pick<Query, "queryKey" | "state">[]): FeedNote[] {
  const seen = new Map<string, FeedNote>();
  for (const query of queries) {
    const key = query.queryKey;
    const f = FEEDS[String(key[0])];
    const candles = (query.state.data as { candles?: unknown } | undefined)?.candles;
    if (!f || !Array.isArray(candles) || !candles.length) continue;
    const tf = f.tf(key);
    const q = candleQuality(candles as Candle[], tf);
    if (!q.bars) continue;
    const feed = f.name(key);
    // The same feed under two keys (15-minute candles) is listed once.
    if (!seen.has(feed)) seen.set(feed, { feed, q, red: f.withheld && q.inForce, span: ruleSpan(tf) });
  }
  return [...seen.values()].sort((a, b) => Number(b.red) - Number(a.red) || a.feed.localeCompare(b.feed));
}
