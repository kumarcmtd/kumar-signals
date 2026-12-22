// Ai Happy's news & events filter, on the app's existing news feed (no new
// source): each story sorted into what moves energy prices (EIA, OPEC, US
// output, geopolitics, weather, LNG, supply, pipelines, the economy), with its
// IST time, source, freshness and lean (from the feed's own -5..+5 impact
// score). Old news is never shown as breaking, a story with no real publish
// time never counts as fresh, and news alone never makes a call.

import type { ScoredNewsArticle } from "../newsScoring";
import type { EconCalendarEvent } from "../../types";

export type NewsCat = "EIA" | "OPEC" | "US production" | "Geopolitics" | "Weather" | "LNG" | "Supply disruption" | "Pipeline" | "Economy" | "Other";

const CATS: [NewsCat, RegExp][] = [
  ["EIA", /\bEIA\b|inventor(y|ies)|stockpiles?|storage (report|injection|withdrawal)|\bAPI\b.{0,20}(crude|stocks)/i],
  ["OPEC", /\bOPEC\+?|saudi|aramco|output (quota|cut)|production cut/i],
  ["US production", /\bU\.?S\.? (crude |oil |gas )?(production|output)|shale|rig count|baker hughes|permian/i],
  ["Geopolitics", /iran|israel|russia|ukraine|houthi|red sea|sanction|\bwar\b|missile|drone attack|hormuz|venezuela|libya|gaza/i],
  ["Weather", /weather|forecast|cold snap|heat ?wave|hurricane|tropical storm|freeze|polar vortex|temperatures?|NOAA|heating demand/i],
  ["LNG", /\bLNG\b|liquefied natural gas|freeport|sabine pass|export terminal/i],
  ["Supply disruption", /outage|disrupt|force majeure|shut ?(down|in)|halt(ed|s)?|refinery (fire|blast)|explosion|strike at/i],
  ["Pipeline", /pipeline|keystone|transco|nord stream|druzhba/i],
  ["Economy", /\bfed\b|federal reserve|interest rate|inflation|\bCPI\b|payrolls|jobs report|\bGDP\b|recession|china.{0,15}(demand|economy|imports)|dollar index|\bPMI\b|tariff/i],
];

export type Freshness = "BREAKING" | "RECENT" | "TODAY" | "OLD" | "TIME UNKNOWN";
export type Lean = "bullish" | "bearish" | "neutral";

export interface NewsItem {
  headline: string;
  source: string;
  url: string;
  cats: NewsCat[];
  market: "Crude" | "NG" | "Both";
  lean: Lean;
  impact: number;
  freshness: Freshness;
  /** Minutes since publication (null when the feed gave no real time). */
  ageMin: number | null;
  istTime: string;
}

const ist = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function categorize(text: string): NewsCat[] {
  const hits = CATS.filter(([, re]) => re.test(text)).map(([c]) => c);
  return hits.length ? hits : ["Other"];
}

export function freshnessOf(ageMin: number | null): Freshness {
  if (ageMin === null) return "TIME UNKNOWN";
  return ageMin <= 60 ? "BREAKING" : ageMin <= 360 ? "RECENT" : ageMin <= 1440 ? "TODAY" : "OLD";
}

export function newsItems(articles: ScoredNewsArticle[], now: number): NewsItem[] {
  return articles
    .map((a) => {
      const t = Date.parse(a.publishedAt);
      const known = a.dateKnown !== false && Number.isFinite(t);
      const ageMin = known ? Math.max(0, Math.round((now - t) / 60_000)) : null;
      return {
        headline: a.headline,
        source: a.source,
        url: a.url,
        cats: categorize(`${a.headline} ${a.summary ?? ""}`),
        market: a.affectedMarket === "CRUDE" ? ("Crude" as const) : a.affectedMarket === "NG" ? ("NG" as const) : ("Both" as const),
        lean: a.impactScale >= 1 ? ("bullish" as const) : a.impactScale <= -1 ? ("bearish" as const) : ("neutral" as const),
        impact: a.impactScale,
        freshness: freshnessOf(ageMin),
        ageMin,
        istTime: Number.isFinite(t) ? `${ist(t)}${known ? "" : " (first seen)"}` : "time unknown",
      };
    })
    .sort((a, b) => (a.ageMin ?? 1e9) - (b.ageMin ?? 1e9));
}

export interface UpcomingEvent {
  name: string;
  istTime: string;
  minutesAway: number;
  impact: EconCalendarEvent["impact"];
  affects: string;
}

/** Calendar events in the next `days` days, soonest first. */
export function upcoming(events: EconCalendarEvent[], now: number, days = 7): UpcomingEvent[] {
  return events
    .map((e) => ({ e, t: Date.parse(e.date) }))
    .filter(({ t }) => Number.isFinite(t) && t >= now - 5 * 60_000 && t <= now + days * 86_400_000)
    .sort((a, b) => a.t - b.t)
    .map(({ e, t }) => ({ name: e.name, istTime: ist(t), minutesAway: Math.round((t - now) / 60_000), impact: e.impact, affects: e.affects === "CRUDE" ? "Crude" : e.affects === "NG" ? "NG" : "Both" }));
}
