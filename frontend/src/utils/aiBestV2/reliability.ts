// AI-BEST V2 live-data reliability. Execution is blocked (never the display) when a CRITICAL check fails:
//   - a 1-minute candle counts only if it ENDED before it was fetched (a candle still forming when the feed answered
//     is not used -- otherwise a strong-looking close could repaint within the next 15 seconds);
//   - no more than one missing minute in the last 30 minutes of the session;
//   - fresh 1-minute (3 min) and 5-minute (10 min) candles;
//   - a fresh option chain (2 min) whose quotes are sane (bid <= ask, both present near the money).
//   - no Upstox candle row excluded from today's or the previous session's 1-, 5- or 30-minute candles (see
//     bestDataQuality below: stricter than the shared 2-hour rule, and it also stops the display -- radar.ts,
//     engineV2.ts and the existing engine show DATA INCOMPLETE instead of any opportunity or plan).
// Non-critical, shown: lot size from the exchange list, weather snapshot age, news timestamps, API errors.

import type { Candle, OptionsAnalytics } from "../../types";
import { describeRows, mergeQuality, qualitySince, type CandleQuality } from "../candleQuality";

const IST_MS = 5.5 * 3600_000;
const DAY_MS = 86_400_000;
const istDayOf = (ms: number) => Math.floor((ms + IST_MS) / DAY_MS);

/** AI-BEST's own rule for Upstox rows the server excluded as malformed (src/candleRows.ts): ANY such row in today's
 *  or the previous MCX session -- the sessions its levels, set-ups, plans and paper signals read -- stops it, for as
 *  long as those sessions are in its data (so a row excluded late today also stops the whole of the next session).
 *  The previous session is the newest IST day before today that has 1- or 5-minute candles. Older marks (the
 *  20-day 5-minute and 90-day 30-minute history) are shown by the page-wide banner, not blocking.
 *
 *  Counting: the 1- and 5-minute candles are both built from Upstox's 1-minute rows, so one excluded row usually
 *  marks a bar in each -- the count is the larger of the two, never their sum, and is "at least" that many when both
 *  carry marks (they may be different rows). The 30-minute history is a separate Upstox reply and adds its own. */
export function bestDataQuality(m1: readonly Candle[] | undefined, c5: readonly Candle[] | undefined, c30: readonly Candle[] | undefined, now: number): BestQuality {
  const today = istDayOf(now);
  let prev = -Infinity;
  for (const list of [m1, c5]) {
    for (const c of list ?? []) {
      const d = istDayOf(Date.parse(c.date));
      if (d < today && d > prev) prev = d;
    }
  }
  const from = (Number.isFinite(prev) ? prev : today) * DAY_MS - IST_MS;
  const q1 = qualitySince([m1], from);
  const q5 = qualitySince([c5], from);
  const minute = q1.rows >= q5.rows ? q1 : q5;
  const all = mergeQuality([q1, q5, qualitySince([c30], from)]); // the time span of every marked bar
  const q = mergeQuality([minute, qualitySince([c30], from)]);
  return { ...q, first: all.first, last: all.last, atLeast: q1.rows > 0 && q5.rows > 0 };
}
export type BestQuality = CandleQuality & { atLeast: boolean };

/** The label of the reliability row for excluded Upstox rows (radar.ts / engineV2.ts look it up). */
export const EXCLUDED_ROWS_LABEL = "No Upstox candle rows excluded (today and the previous session)";

/** "DATA INCOMPLETE — ..." for AI-BEST's views. */
export const bestIncompleteText = (q: BestQuality, now: number) =>
  `DATA INCOMPLETE — the server excluded ${q.atLeast ? "at least " : ""}${describeRows(q, now)} from the candles AI-BEST reads; nothing was repaired or filled in, so no opportunity or plan is shown until those sessions have left its data.`;

export interface RelRow {
  label: string;
  ok: boolean | null;
  detail: string;
  critical: boolean;
}

/** The server can hand out intraday candles up to about 23 s old (an 8 s in-memory copy of a shared copy under
 *  15 s old). When it does not say when its data came from the exchange, a candle must have ended this long before
 *  the page received it to count as finished. */
export const SERVER_CACHE_MARGIN_MS = 25_000;

/** When fetched data reflects the exchange: the server's own time when it sends one, else the time the page
 *  received it minus the server's cache margin. */
export const dataTime = (serverAt: number | null | undefined, receivedAt: number | null): number | null => (typeof serverAt === "number" && Number.isFinite(serverAt) ? serverAt : receivedAt ? receivedAt - SERVER_CACHE_MARGIN_MS : null);

/** Candles that had ended by the time they were fetched (and by `now`), one per start time (a repeated minute keeps
 *  its latest copy), in time order. */
export function completeCandles(c: Candle[] | undefined, minutes: number, fetchedAt: number | null, now: number): Candle[] {
  const cut = Math.min(now, fetchedAt ?? now);
  const done = (c ?? []).filter((x) => Date.parse(x.date) + minutes * 60_000 <= cut);
  if (done.length < 2) return done;
  const by = new Map<number, Candle>();
  let ordered = true;
  let prev = -Infinity;
  for (const x of done) {
    const t = Date.parse(x.date);
    if (t <= prev) ordered = false;
    prev = Math.max(prev, t);
    by.set(t, x);
  }
  if (ordered && by.size === done.length) return done;
  return [...by.entries()].sort((a, b) => a[0] - b[0]).map(([, x]) => x);
}

/** How many repeated start times a candle list has (shown in the data audit). */
export const duplicateCount = (c: Candle[] | undefined) => (c ?? []).length - new Set((c ?? []).map((x) => x.date)).size;

export interface RelInput {
  now: number;
  sessionOpen: boolean;
  sessionStart: number;
  m1: Candle[] | undefined;
  m1FetchedAt: number | null;
  /** True when m1FetchedAt is the server's own data time (not the page's receive time minus a margin). */
  m1TimeKnown?: boolean;
  m1Error: string | null;
  /** The 5- and 30-minute candles as received (with their excluded-row marks), for bestDataQuality. */
  c5?: Candle[];
  c30?: Candle[];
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
  const when = x.m1TimeKnown ? "the server's data time" : "the time received minus a 25 s server-cache margin";
  const dq = bestDataQuality(all, x.c5, x.c30, x.now);
  rows.push({ label: EXCLUDED_ROWS_LABEL, ok: dq.rows === 0, detail: dq.rows ? bestIncompleteText(dq, x.now) : "every row Upstox sent was a valid candle", critical: true });
  const dup = duplicateCount(all);
  rows.push({ label: "No repeated 1-minute candles", ok: dup === 0, detail: dup ? `${dup} repeated minute${dup > 1 ? "s" : ""} in the feed — the latest copy of each is used` : "one candle per minute", critical: false });
  rows.push({ label: "1-minute candles finished before they were fetched", ok: true, detail: `${forming ? "the newest candle was still forming when fetched — it is not used until it is complete" : "all fetched candles were complete"} (judged by ${when})`, critical: false });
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
