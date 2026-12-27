// AI-BEST news intelligence, built on the app's own scored energy feed (no new source, no new polling). For each
// story: the original publication time (the first copy of a recycled story), freshness, source reliability,
// confirmed / unconfirmed wording, supply / demand / geopolitical tags, a 7-level direction, an impact score 0-100,
// how long the effect is expected to last, and -- most important -- what MCX futures actually did since. A headline
// alone never makes a trade: it can only become a catalyst for the price-action setups.

import type { ScoredNewsArticle } from "../newsScoring";
import type { Bar } from "../strategy/series";
import type { Catalyst } from "./impulse";
import type { BestSym } from "./kit";

/** The feed's stories, or undefined when there is no usable feed: the news service answers { available: false }
 *  (with no stories) when every source failed -- that means "nothing was checked", never "no news". */
export const usableNews = (d: { available: boolean; articles: ScoredNewsArticle[] } | undefined): ScoredNewsArticle[] | undefined =>
  d && d.available !== false ? d.articles : undefined;

export type NewsClass = "Extremely bullish" | "Strongly bullish" | "Moderately bullish" | "Neutral" | "Moderately bearish" | "Strongly bearish" | "Extremely bearish";
export interface NewsEvent {
  headline: string;
  source: string;
  url: string;
  /** Publication time of the FIRST copy seen; `known` = the feed gave a real time (else first seen). */
  at: number;
  known: boolean;
  copies: number;
  recycled: boolean;
  ageMin: number;
  tier: 1 | 2 | 3 | 4;
  confirmed: "confirmed" | "unverified" | "unconfirmed";
  tags: string[];
  cls: NewsClass;
  dir: 1 | -1 | 0;
  impact: number;
  duration: string;
  /** MCX move since publication, in five-minute ATRs (signed: + = in the headline's direction). */
  reactionAtr: number | null;
  reaction: string;
}

const UNCONFIRMED = /\b(reportedly|sources? (say|said|told)|unconfirmed|rumou?r|could|may|might|considering|weighs|weighing|plans? to|in talks|mulls)\b/i;
const TAGS: [string, RegExp][] = [
  ["supply", /\b(opec|output|production|cut|quota|pipeline|refinery|outage|sanction|embargo|hormuz|disrupt|shut|lng|feedgas|freeport|inventor|stock(pile)?s?|draw|build|rig)\w*/i],
  ["demand", /\b(demand|consumption|imports?|china|recession|gdp|jobs|economy|growth|heating|cooling|weather|cold|warm|heat)\w*/i],
  ["geopolitical", /\b(iran|israel|russia|ukraine|houthi|red sea|gaza|attack|war|missile|strike|drone|conflict|military|tanker)\w*/i],
  // Finer tags (shown on the news cards; they do not change any decision).
  ["OPEC+", /\bopec\w*/i],
  ["sanctions", /\b(sanction|embargo|price cap)\w*/i],
  ["supply disruption", /\b(outage|disrupt|shut[- ]?in|force majeure|halt|explosion|blast|fire at)\w*/i],
  ["pipeline", /\bpipeline\w*/i],
  ["shipping / Hormuz", /\b(hormuz|red sea|tanker|shipping|strait|houthi|suez|bab el)\w*/i],
  ["refinery", /\brefiner\w*/i],
  ["inventory data", /\b(eia|api|inventor|stockpile|stocks? (draw|build)|storage (report|data))\w*/i],
  ["LNG", /\b(lng|feedgas|freeport|export terminal)\w*/i],
  ["gas storage", /\b(storage|injection|withdrawal)\w*/i],
  ["production", /\b(production|output|rig count|rigs?)\b/i],
  ["freeze-offs", /\b(freeze[- ]?offs?|polar vortex|winter storm|arctic blast)\w*/i],
  ["temperature", /\b(cold|warm|heat ?wave|temperature|forecast|hdd|cdd)\w*/i],
];
const norm = (h: string) => h.toLowerCase().replace(/\s[-–|]\s[^-–|]+$/, "").replace(/[^a-z0-9 ]/g, " ").split(/\s+/).filter((w) => w.length > 2);
const similar = (a: string[], b: string[]) => {
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const w of A) if (B.has(w)) inter++;
  return inter / Math.max(1, A.size + B.size - inter);
};
const classOf = (scale: number): NewsClass => (scale >= 4 ? "Extremely bullish" : scale >= 3 ? "Strongly bullish" : scale >= 1 ? "Moderately bullish" : scale <= -4 ? "Extremely bearish" : scale <= -3 ? "Strongly bearish" : scale <= -1 ? "Moderately bearish" : "Neutral");
const freshness = (ageMin: number) => (ageMin <= 30 ? 1 : ageMin <= 120 ? 0.8 : ageMin <= 360 ? 0.5 : ageMin <= 1440 ? 0.25 : 0.1);
const TIER = { 1: 1, 2: 0.85, 3: 0.6, 4: 0.35 } as const;

/** Minutes of 1-minute candles back to `at`: the move since then, in five-minute ATRs, signed by `dir`. */
export function reactionSince(bars1: Bar[], at: number, dir: 1 | -1 | 0, atr5: number): number | null {
  if (!bars1.length || !(atr5 > 0) || at < bars1[0].t) return null;
  let i = 0;
  while (i < bars1.length - 1 && bars1[i].t + 60_000 <= at) i++;
  const move = bars1[bars1.length - 1].c - bars1[i].o;
  return Math.round(((dir === 0 ? Math.abs(move) : dir * move) / atr5) * 10) / 10;
}

export function newsEvents(articles: ScoredNewsArticle[] | undefined, sym: BestSym, now: number, bars1: Bar[], atr5: number): NewsEvent[] {
  const mine = (articles ?? []).filter((a) => a.affectedMarket === "BOTH" || a.affectedMarket === (sym === "CRUDEOIL" ? "CRUDE" : "NG"));
  const groups: { words: string[]; list: ScoredNewsArticle[] }[] = [];
  for (const a of [...mine].sort((p, q) => Date.parse(p.publishedAt) - Date.parse(q.publishedAt))) {
    const w = norm(a.headline);
    const g = groups.find((x) => similar(x.words, w) >= 0.6);
    if (g) g.list.push(a);
    else groups.push({ words: w, list: [a] });
  }
  return groups
    .map(({ list }) => {
      const first = list[0];
      const best = [...list].sort((p, q) => p.sourceTier - q.sourceTier)[0];
      const at = Date.parse(first.publishedAt);
      const latest = Date.parse(list[list.length - 1].publishedAt);
      const ageMin = Math.max(0, Math.round((now - at) / 60_000));
      const recycled = list.length > 1 && latest - at > 6 * 3600_000;
      const text = `${best.headline} ${best.summary ?? ""}`;
      const confirmed = UNCONFIRMED.test(text) ? "unconfirmed" : best.sourceTier <= 2 ? "confirmed" : "unverified";
      const dir: 1 | -1 | 0 = best.impactScale >= 1 ? 1 : best.impactScale <= -1 ? -1 : 0;
      const impact = Math.round(best.importance * TIER[best.sourceTier] * freshness(ageMin) * (confirmed === "confirmed" ? 1 : confirmed === "unverified" ? 0.8 : 0.6) * (recycled ? 0.3 : 1));
      const r = reactionSince(bars1, at, dir, atr5);
      const reaction = r === null ? "reaction unknown (before today's candles)" : dir === 0 ? `price moved ${r} five-minute ATR since` : r >= 1 ? "market already moved with it" : r <= -0.5 ? "market moving against the headline (priced in or rejected)" : "little reaction yet";
      return { headline: best.headline, source: best.source, url: best.url, at, known: first.dateKnown !== false, copies: list.length, recycled, ageMin, tier: best.sourceTier, confirmed, tags: TAGS.filter(([, re]) => re.test(text)).map(([k]) => k), cls: classOf(best.impactScale), dir, impact, duration: best.timeImpact, reactionAtr: r, reaction } satisfies NewsEvent;
    })
    .sort((p, q) => q.impact - p.impact || q.at - p.at);
}

/** The catalyst the setups may use: a fresh (30 min), material (impact >= 50), directional, not-recycled story. */
export function newsCatalyst(events: NewsEvent[], now: number): Catalyst | null {
  const e = events.find((x) => x.dir !== 0 && !x.recycled && x.known && x.impact >= 50 && now - x.at <= 30 * 60_000);
  return e ? { at: e.at, dir: e.dir, label: `${e.cls.toLowerCase()} news (${e.source})`, strength: e.impact } : null;
}
