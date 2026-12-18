// Ai Happy, step 1: what every page is saying right now on one market.
//
// Each page holding a running call casts ONE vote for its side, weighted by
// how often that page's calls have worked on this market -- the same count as
// its own trade report (won = went on to T2 / T3, stopped = stop before T1).
// A page with too few finished calls gets a modest "unproven" weight. A page
// whose timeframes disagree (a CE and a PE running at once) sits this out.
// Ai Happy's own log never votes, and neither does Ai-Trust: that is the
// Trade Card's log, and the Trade Card votes separately.

import type { TradeLogEntry } from "../tradeLogCore";
import { MIN_SAMPLE, symbolForKey } from "../aiEdgeEngine";
import { verifiedEntryIds } from "../dedupeTradeLog";
import { pageOfKey, type ChartSym, type PageOfKey, type PageScore } from "../callMarks";

/** How a page reads the market. Agreement across different ways of reading counts for more. */
export type Family = "trend" | "momentum" | "levels" | "patterns" | "rules" | "card";

const FAMILY: Record<string, Family> = {
  "Ai20-20": "momentum",
  "Ai-Super Fast": "momentum",
  "Ai Lite": "rules",
  "Level Cross": "levels",
  "Kimi AI": "patterns",
  "AI-Learn": "patterns",
};
export const familyOf = (page: string): Family => FAMILY[page] ?? "trend";

/** Weight for a page with too few finished calls to judge yet. */
export const UNPROVEN = 0.35;
/** Weight for a page whose calls lost money lately, however often they "won". */
export const LOSING = 0.2;

export interface Trust {
  /** 0..1 -- the page's success rate, or UNPROVEN. */
  trust: number;
  proven: boolean;
  winPct: number | null;
  /** Finished calls (won + stopped) behind winPct. */
  sample: number;
  /** Rupees its calls made over the same period, 1 lot, after costs (null = no record). */
  netRs: number | null;
  /** Proven AND made money: the only kind of page whose levels Ai Happy copies. */
  profitable: boolean;
}

/**
 * A page's weight: its success over 30 days (else all time) -- but only if its
 * calls also made money; a page that "wins" often yet loses rupees counts
 * little. Too few finished calls = the unproven weight.
 */
export function trustOf(page: string, recent: PageScore[], allTime: PageScore[]): Trust {
  for (const list of [recent, allTime]) {
    const s = list.find((x) => x.page === page);
    if (s && s.winPct !== null && s.won + s.stopped >= MIN_SAMPLE) {
      const profitable = s.netRs > 0;
      return { trust: profitable ? s.winPct / 100 : LOSING, proven: true, winPct: s.winPct, sample: s.won + s.stopped, netRs: Math.round(s.netRs), profitable };
    }
  }
  const s = allTime.find((x) => x.page === page);
  return { trust: UNPROVEN, proven: false, winPct: s?.winPct ?? null, sample: s ? s.won + s.stopped : 0, netRs: s ? Math.round(s.netRs) : null, profitable: false };
}

export interface PageVote extends Trust, PageOfKey {
  family: Family;
  side: "CE" | "PE";
  key: string;
  /** The page's newest running call. */
  call: TradeLogEntry;
  ageMin: number;
}

const NO_VOTE = new Set(["Ai Happy", "Ai-Trust"]);
const istDay = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);

/** One vote per page with a real (not practice) call running on this market today; pages split CE / PE are listed in `mixed`. */
export function pageVotes(logs: Record<string, TradeLogEntry[]>, sym: ChartSym, now: number, recent: PageScore[], allTime: PageScore[]): { votes: PageVote[]; mixed: string[] } {
  const byPage = new Map<string, { who: PageOfKey; calls: { key: string; e: TradeLogEntry }[] }>();
  for (const [key, entries] of Object.entries(logs)) {
    if (!entries?.length || symbolForKey(key) !== sym) continue;
    const who = pageOfKey(key);
    if (!who || NO_VOTE.has(who.page)) continue;
    const last = entries[entries.length - 1];
    if (last.closed || last.practice || istDay(last.openedAt) !== istDay(now)) continue;
    if (!verifiedEntryIds(entries).has(last.id)) continue;
    const g = byPage.get(who.page) ?? { who, calls: [] };
    g.calls.push({ key, e: last });
    byPage.set(who.page, g);
  }
  const votes: PageVote[] = [];
  const mixed: string[] = [];
  for (const [page, g] of byPage) {
    if (new Set(g.calls.map((c) => c.e.optSide)).size > 1) {
      mixed.push(page);
      continue;
    }
    const newest = g.calls.reduce((a, b) => (b.e.openedAt > a.e.openedAt ? b : a));
    votes.push({ ...g.who, ...trustOf(page, recent, allTime), family: familyOf(page), side: newest.e.optSide, key: newest.key, call: newest.e, ageMin: Math.max(0, Math.round((now - newest.e.openedAt) / 60_000)) });
  }
  return { votes: votes.sort((a, b) => b.trust - a.trust || b.call.openedAt - a.call.openedAt), mixed };
}
