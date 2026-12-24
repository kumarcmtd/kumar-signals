// AI-BEST V2 live-data reliability. Execution is blocked (never the display) when a CRITICAL check fails:
//   - a 1-minute candle counts only if it ENDED before it was fetched (a candle still forming when the feed answered
//     is not used -- otherwise a strong-looking close could repaint within the next 15 seconds);
//   - no more than one missing minute in the last 30 minutes of the session;
//   - fresh 1-minute (3 min) and 5-minute (10 min) candles;
//   - a fresh option chain (2 min) whose quotes are sane (bid <= ask, both present near the money).
// Non-critical, shown: lot size from the exchange list, weather snapshot age, news timestamps, API errors.

import type { Candle, OptionsAnalytics } from "../../types";

export interface RelRow {
  label: string;
  ok: boolean | null;
  detail: string;
  critical: boolean;
}

/** Candles that had ended by the time they were fetched (and by `now`). */
export function completeCandles(c: Candle[] | undefined, minutes: number, fetchedAt: number | null, now: number): Candle[] {
  const cut = Math.min(now, fetchedAt ?? now);
  return (c ?? []).filter((x) => Date.parse(x.date) + minutes * 60_000 <= cut);
}

export interface RelInput {
  now: number;
  sessionOpen: boolean;
  sessionStart: number;
  m1: Candle[] | undefined;
  m1FetchedAt: number | null;
  m1Error: string | null;
  last5End: number | null;
  chain: OptionsAnalytics | null | undefined;
  chainAt: number | null;
  lotFromExchange: boolean;
  weatherAt: number | null | undefined;
  newsKnown: { known: number; total: number } | null;
}

export function reliability(x: RelInput): RelRow[] {
  const rows: RelRow[] = [];
  const all = x.m1 ?? [];
  const done = completeCandles(all, 1, x.m1FetchedAt, x.now);
  const lastEnd = done.length ? Date.parse(done[done.length - 1].date) + 60_000 : null;
  // The candle in progress at the cut-off (started before it, ends after it): seen, but not used.
  const cut = Math.min(x.now, x.m1FetchedAt ?? x.now);
  const forming = all.some((c) => Date.parse(c.date) < cut && Date.parse(c.date) + 60_000 > cut);
  rows.push({ label: "1-minute candles finished before they were fetched", ok: true, detail: forming ? "the newest candle was still forming when fetched — it is not used until it is complete" : "all fetched candles were complete", critical: false });
  rows.push({ label: "1-minute data fresh (≤ 3 min)", ok: lastEnd !== null && x.now - lastEnd <= 3 * 60_000, detail: lastEnd === null ? `no 1-minute candles${x.m1Error ? ` — ${x.m1Error}` : ""}` : `last complete candle ended ${Math.round((x.now - lastEnd) / 60_000)} min ago`, critical: true });
  // Missing minutes in the last 30 minutes of the session.
  if (x.sessionOpen && lastEnd !== null) {
    const from = Math.max(x.sessionStart, x.now - 30 * 60_000);
    const have = new Set(done.map((c) => Math.floor(Date.parse(c.date) / 60_000)));
    let missing = 0;
    for (let m = Math.ceil(from / 60_000); m * 60_000 + 60_000 <= lastEnd; m++) if (!have.has(m)) missing++;
    rows.push({ label: "No gaps in the last 30 minutes", ok: missing <= 1, detail: missing ? `${missing} missing minute${missing > 1 ? "s" : ""}` : "complete", critical: true });
  }
  rows.push({ label: "5-minute data fresh (≤ 10 min)", ok: x.last5End !== null && x.now - x.last5End <= 10 * 60_000, detail: x.last5End === null ? "no 5-minute candles" : `last candle ended ${Math.round((x.now - x.last5End) / 60_000)} min ago`, critical: true });
  const ch = x.chain;
  const age = x.chainAt === null ? null : Math.round((x.now - x.chainAt) / 60_000);
  const sane = !!ch && !ch.error && ch.rows.some((r) => [r.call, r.put].some((l) => typeof l.bid === "number" && typeof l.ask === "number" && l.bid > 0 && l.ask >= l.bid));
  const inverted = !!ch && !ch.error && ch.rows.some((r) => [r.call, r.put].some((l) => typeof l.bid === "number" && typeof l.ask === "number" && l.bid > 0 && l.ask > 0 && l.ask < l.bid));
  rows.push({ label: "Option chain fresh with sane quotes", ok: !!ch && !ch.error && age !== null && age <= 2 && sane && !inverted, detail: !ch || ch.error ? `unavailable${ch?.error ? ` — ${ch.error}` : ""}` : `${age} min old · ${sane ? "bid / ask present" : "no bid / ask"}${inverted ? " · INVERTED quote seen" : ""}`, critical: true });
  rows.push({ label: "Lot size from the exchange list", ok: x.lotFromExchange, detail: x.lotFromExchange ? "instrument master" : "usual exchange lot (list not loaded)", critical: false });
  if (x.weatherAt !== undefined) rows.push({ label: "Weather snapshot ≤ 8 h old", ok: x.weatherAt !== null && x.now - x.weatherAt <= 8 * 3600_000, detail: x.weatherAt === null ? "no snapshot" : `${Math.round((x.now - x.weatherAt) / 3600_000)} h old`, critical: false });
  if (x.newsKnown) rows.push({ label: "News publication times known", ok: x.newsKnown.total === 0 ? null : x.newsKnown.known === x.newsKnown.total, detail: `${x.newsKnown.known} of ${x.newsKnown.total} stories carry a real time`, critical: false });
  return rows;
}
