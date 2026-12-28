// Excluded Upstox rows: ONE rule for every page and every server job (Decision 2, variant b, revised).
//
// The server excludes an Upstox candle row that cannot be a candle (src/candleRows.ts) and marks the bar the row
// belonged to (Candle.rowCheck). This module decides what such a mark means for a consumer of the bars:
//
//   IN FORCE  a marked bar is among the bars that cover the last 2 hours of trading, or is the bar still forming.
//             Counted in bars, like AI-Happy's own rule (its last 24 finished 5-minute bars), so it reaches across
//             the overnight gap: a row excluded at 23:30 is still in force at 09:05 the next morning.
//               tf < 120 min: the last ceil(120 / tf) + 1 bars     (1m: 121, 5m: 25, 15m: 9, 30m: 5, 60m: 3)
//               tf >= 120   : the last 2 bars                       (240m, daily)
//             -> every signal-producing consumer gets NO data ("DATA INCOMPLETE ..."), exactly like the server's
//                existing {error} reply, so each one takes the path it already takes every morning before 09:00.
//   EARLIER   marks on older bars -> the data is used, and the page-wide banner says so (never silent).
//
// AI-Happy keeps its own, unchanged rule (utils/strategy/guards.ts). AI-BEST is stricter (utils/aiBestV2/
// reliability.ts: any mark in today's or the previous session). Nothing here repairs, fills in or moves a candle.
import type { Candle, RowCheck } from "../types";

const IST_MS = 5.5 * 3600_000;
/** "HH:MM" in IST. */
export const istHm = (ms: number) => new Date(ms + IST_MS).toISOString().slice(11, 16);
const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
/** "D Mon" in IST, with the year when it is not the year of `now` ("29 Dec 2026" seen in January). */
const istDayLabel = (ms: number, now: number) => {
  const d = new Date(ms + IST_MS);
  const y = d.getUTCFullYear();
  return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}${y === new Date(now + IST_MS).getUTCFullYear() ? "" : ` ${y}`}`;
};

/** How many of the newest bars count as "the last 2 hours of trading plus the forming bar". */
export const recentBars = (tfMinutes: number): number => (tfMinutes >= 120 ? 2 : Math.ceil(120 / tfMinutes) + 1);

/** Minutes of a timeframe label ("1D" -> one day). */
export const tfMinutesOf = (tf: string | number): number => (typeof tf === "number" ? tf : tf === "1D" ? 1440 : Number.parseInt(tf, 10) || 1);

export interface CandleQuality {
  /** A mark on the bars of the last 2 hours of trading (or the forming bar): consumers must not use these bars. */
  inForce: boolean;
  /** Bars carrying a mark, and the excluded rows on them by kind. */
  bars: number;
  rows: number;
  missing: number;
  invalid: number;
  repeated: number;
  /** Earliest / latest excluded minute, over all marked bars (null when none). */
  first: number | null;
  last: number | null;
}

const NONE: CandleQuality = { inForce: false, bars: 0, rows: 0, missing: 0, invalid: 0, repeated: 0, first: null, last: null };

export function candleQuality(bars: readonly Candle[] | null | undefined, tf: string | number): CandleQuality {
  if (!bars?.length) return NONE;
  let q: CandleQuality | null = null;
  const from = bars.length - recentBars(tfMinutesOf(tf));
  for (let i = 0; i < bars.length; i++) {
    const rc = bars[i].rowCheck;
    if (!rc) continue;
    q ??= { ...NONE };
    q.bars++;
    q.missing += rc.missing;
    q.invalid += rc.invalid;
    q.repeated += rc.repeated;
    q.rows += rc.missing + rc.invalid + rc.repeated;
    q.first = q.first === null ? rc.first : Math.min(q.first, rc.first);
    q.last = q.last === null ? rc.last : Math.max(q.last, rc.last);
    if (i >= from) q.inForce = true;
  }
  return q ?? NONE;
}

/** Marks on bars that START at or after `from` (epoch ms), over several lists (counted once per bar). */
export function qualitySince(lists: readonly (readonly Candle[] | null | undefined)[], from: number): CandleQuality {
  const out = { ...NONE };
  for (const list of lists) {
    for (const b of list ?? []) {
      const rc = b.rowCheck;
      if (!rc || !(Date.parse(b.date) >= from)) continue;
      out.inForce = true;
      out.bars++;
      out.missing += rc.missing;
      out.invalid += rc.invalid;
      out.repeated += rc.repeated;
      out.rows += rc.missing + rc.invalid + rc.repeated;
      out.first = out.first === null ? rc.first : Math.min(out.first, rc.first);
      out.last = out.last === null ? rc.last : Math.max(out.last, rc.last);
    }
  }
  return out;
}

/** Sum of several qualities (e.g. all of one market's feeds). */
export function mergeQuality(list: readonly CandleQuality[]): CandleQuality {
  const out = { ...NONE };
  for (const q of list) {
    if (!q.bars) continue;
    out.inForce ||= q.inForce;
    out.bars += q.bars;
    out.rows += q.rows;
    out.missing += q.missing;
    out.invalid += q.invalid;
    out.repeated += q.repeated;
    out.first = out.first === null ? q.first : q.first === null ? out.first : Math.min(out.first, q.first);
    out.last = out.last === null ? q.last : q.last === null ? out.last : Math.max(out.last, q.last);
  }
  return out;
}

/** When the excluded rows were: "10:41 IST", "10:41–10:42 IST", "23 Dec 23:20–09:41 IST" (the day only when not
 *  today, the year only when not this year), or "18 Dec (daily candle)" for daily rows (stamped at midnight IST;
 *  MCX never trades at midnight). */
export function describeWhen(q: CandleQuality, now = Date.now()): string {
  if (q.first === null || q.last === null) return "";
  const day = (ms: number) => Math.floor((ms + IST_MS) / 86_400_000);
  const midnight = (ms: number) => (ms + IST_MS) % 86_400_000 === 0;
  if (midnight(q.first) && midnight(q.last)) {
    const a = istDayLabel(q.first, now);
    const b = istDayLabel(q.last, now);
    return a === b ? `${a} (daily candle)` : `${a}–${b} (daily candles)`;
  }
  const at = (ms: number) => (day(ms) === day(now) ? istHm(ms) : `${istDayLabel(ms, now)} ${istHm(ms)}`);
  return `${q.first === q.last ? at(q.first) : `${at(q.first)}–${at(q.last)}`} IST`;
}

/** "2 malformed Upstox candle rows (10:41-10:42 IST: 1 with a missing price, 1 sent twice with different values)". */
export function describeRows(q: CandleQuality, now = Date.now()): string {
  if (!q.rows || q.first === null || q.last === null) return "";
  const when = describeWhen(q, now);
  const kinds = [
    q.missing ? `${q.missing} with no readable time or price` : "",
    q.invalid ? `${q.invalid} impossible` : "",
    q.repeated ? `${q.repeated} sent more than once with different values` : "",
  ].filter(Boolean);
  return `${q.rows} malformed Upstox candle row${q.rows > 1 ? "s" : ""} (${when}: ${kinds.join(", ")})`;
}

export const DATA_INCOMPLETE = "DATA INCOMPLETE";
/** True for the reason this module gives (so a consumer can tell it from the server's other "no candles" replies). */
export const isIncomplete = (reason: unknown): reason is string => typeof reason === "string" && reason.startsWith(DATA_INCOMPLETE);
/** The DATA INCOMPLETE reason of a (gated) reply, or null. */
export const incompleteOf = (data: unknown): string | null => {
  const e = (data as { error?: unknown } | null | undefined)?.error;
  return isIncomplete(e) ? e : null;
};

/** What the rule withholds at a timeframe, in words: "the last 2 hours of trading", or for bars of 2 hours and
 *  longer "the newest two daily candles" / "the newest two 4-hour candles". */
export const ruleSpan = (tf: string | number = 1) => {
  const m = tfMinutesOf(tf);
  return m >= 120 ? `the newest two ${m >= 1440 ? "daily" : `${m / 60}-hour`} candles` : "the last 2 hours of trading";
};

/** The reason a consumer shows while a mark is in force (the span named is the rule's for that timeframe). */
export const incompleteText = (q: CandleQuality, now = Date.now(), tf: string | number = 1) =>
  `${DATA_INCOMPLETE} — the server excluded ${describeRows(q, now)}; nothing was repaired or filled in. Results that use ${ruleSpan(tf)} are withheld.`;

/** A page banner for markets whose daily candles are withheld: "Crude Oil: DATA INCOMPLETE -- ..." per market, or
 *  null when none is. `other` is said for a market that is not withheld but has no live data (its existing text). */
export function incompleteBanner(markets: { name: string; reason: string | null; unavailable: boolean }[], other: string): string | null {
  if (!markets.some((m) => m.reason)) return null;
  return markets
    .filter((m) => m.reason || m.unavailable)
    .map((m) => `${m.name}: ${m.reason ?? other}`)
    .join(" ");
}

/** Server side: the bars, or the same {error} the server already returns when it has no usable candles. */
export function gateBars<C extends Candle>(bars: C[], tf: string | number, now = Date.now()): C[] | { error: string } {
  const q = candleQuality(bars, tf);
  return q.inForce ? { error: incompleteText(q, now, tf) } : bars;
}

/** Page side (React Query `select`): a reply whose candles have a mark in force becomes {error} -- the shape the
 *  server already sends when it has no candles (every morning before 09:00), so each page takes its existing path.
 *  Replies without candles, and clean replies, come back unchanged (the same object). */
export function gateReply<T>(tf: string | number): (data: T) => T {
  // One function per timeframe: React Query re-runs `select` only when the data or the function itself changes.
  const key = String(tfMinutesOf(tf));
  let fn = gates.get(key);
  if (!fn) {
    fn = (data: unknown) => {
      const c = (data as { candles?: unknown } | null | undefined)?.candles;
      if (!Array.isArray(c) || !c.length) return data;
      const q = candleQuality(c as Candle[], tf);
      return q.inForce ? { error: incompleteText(q, Date.now(), tf) } : data;
    };
    gates.set(key, fn);
  }
  return fn as (data: T) => T;
}
const gates = new Map<string, (data: unknown) => unknown>();

// ---- Records followed over time (paper calls on 5-minute candles) ----
// A call that is OPEN while the server excludes a minute of its life can never be scored on the remaining candles:
// the stop or the target could have been hit in the missing minute. From the first 5-minute candle that holds or
// follows such a minute, its result is UNKNOWN for good (utils/tradeCardLog.ts advanceCall, src/happyTrack.ts
// trackFuturesCall). Candles that ended before that minute are complete, so an exit on them stands.
// Where the marks put a minute (src/candleRows.ts): a readable excluded row -> its own minute, which then has no
// 1-minute candle; a row whose time could not be read -> the readable minute just before it (the bad row lies after
// it, so that minute's own 1-minute candle is complete), or the whole list when the reply's times are in neither
// order. A 5-minute candle holding the marked minute may hold the bad row in every case, so it is never used.
// (AI-BEST replays 1-minute candles and keeps its own reviewed v2 rule, utils/aiBest/history.ts passedExcluded:
// the 1-minute candle AT a marked minute counts when present, the next one does not.)

/** The excluded minutes on a list of bars: one span (first..last excluded minute, epoch ms) per marked bar. */
export interface ExcludedSpan {
  first: number;
  last: number;
}
export const excludedSpans = (bars: readonly Candle[] | null | undefined): ExcludedSpan[] =>
  (bars ?? []).flatMap((b) => (b.rowCheck ? [{ first: b.rowCheck.first, last: b.rowCheck.last }] : []));

/** True when the bar [start, start + ms) of a life that began at `from` holds an excluded minute of that life or
 *  comes after one. Spans that end before the life began do not count. */
export const reachesExcluded = (spans: readonly ExcludedSpan[], from: number, start: number, ms: number): boolean =>
  spans.some((g) => g.last >= from && start + ms > Math.max(g.first, from));

/** The first excluded minute inside a life that began at `from` (epoch ms), or null when there is none. */
export function firstExcludedFrom(spans: readonly ExcludedSpan[], from: number): number | null {
  let out: number | null = null;
  for (const g of spans) if (g.last >= from) out = out === null ? Math.max(g.first, from) : Math.min(out, Math.max(g.first, from));
  return out;
}

/** What a call closed as unknown says (pages, pushes): "DATA INCOMPLETE -- result unknown (10:41 IST): ...". */
export const unknownResultText = (minute: number | null, now = Date.now()) =>
  `${DATA_INCOMPLETE} — result unknown${minute === null ? "" : ` (${describeWhen({ ...NONE, first: minute, last: minute }, now)})`}: an Upstox candle row inside this call's life was excluded as malformed, so whether the stop or the target came first cannot be known. Closed for good and left out of every result.`;

/** Adds one bar's marks to another (resampling): counts add up, first/last widen. */
export function addRowCheck(a: RowCheck | undefined, b: RowCheck | undefined): RowCheck | undefined {
  if (!b) return a;
  if (!a) return { ...b };
  return { missing: a.missing + b.missing, invalid: a.invalid + b.invalid, repeated: a.repeated + b.repeated, first: Math.min(a.first, b.first), last: Math.max(a.last, b.last) };
}
