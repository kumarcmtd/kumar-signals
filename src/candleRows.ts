// Upstox candle rows -> candles, checked where they arrive (Decision 2, variant b, REVISED).
//
// A row that cannot be a candle is EXCLUDED -- never repaired, swapped, moved or filled in:
//   shape   not a list, or fewer than 5 entries (time, open, high, low, close)
//   time    the time is not exactly Upstox's form "YYYY-MM-DDTHH:MM:SS+05:30" (".000" allowed), is not a real
//           calendar date and time (30 February, 24:00 ...), is not a whole minute, or is more than a minute in the
//           future. Another offset (Z, -04:00) is excluded too, not converted: pages read the IST date from the time
//           text, and a converted time would be a repair. JavaScript's own parser is NOT used to accept a time: it
//           reads a time without an offset as UTC (5 h 30 min wrong), rolls 30 February over to 2 March and 24:00
//           to the next day, and accepts "2026-12-24 09:15" and "Dec 24 2026".
//   price   open / high / low / close is not a number (missing, null, text such as "5409")
//   range   high below the larger of open/close, or low above the smaller: an impossible candle (also for
//           negative prices)
//   count   a volume or OI that is present but is not a count (text, negative). Missing / null stays 0 as before.
//   repeat  the same minute sent more than once with DIFFERENT values: which copy is right cannot be known, so
//           EVERY copy is excluded. This includes a minute whose other copy is malformed (excluded for its own
//           reason above): the valid-looking copy is not preferred to it. Copies that are identical in every field
//           are one candle sent twice: one is used and the repeat is only counted in the log line (nothing is lost
//           or uncertain).
// The result does not depend on the order of Upstox's reply (newest first, oldest first): the same rows are kept
// and excluded either way, and the caller sorts the kept rows by their own times.
// Zero and negative prices are KEPT unchanged: they are real numbers, and genuine negative prices exist (MCX crude
// oil settled below zero in April 2020). They are counted in the log line.
//
// Nothing is excluded silently: each reply that loses, merges or flags a row writes one log line, and every
// excluded row marks the bar its minute belongs to (Candle.rowCheck), at every timeframe the server builds. What a
// mark means for each page is decided in ONE place: frontend/src/utils/candleQuality.ts.
// Clean data comes out exactly as before: no row excluded, no mark, the same values in the same order.
import { sessionBucketStart } from "../frontend/src/utils/candleResample";
import type { RowCheck } from "../frontend/src/types";
import type { Candle } from "./env";
import { gateBars } from "../frontend/src/utils/candleQuality";

export type RemovedWhy = "shape" | "time" | "price" | "range" | "count" | "repeat";
export interface RemovedRow {
  /** The minute the row was for (epoch ms). For a row whose time cannot be read: the OLDER (by time) of its two
   *  nearest readable neighbours in the reply -- the same in a newest-first and an oldest-first reply. Null when the
   *  reply's readable times are in neither order -- its position then says nothing: its minute could be any. It then
   *  marks the NEWEST bar (so it is in force), and its mark spans the whole list (markRemovedRows). */
  t: number | null;
  why: RemovedWhy;
}
const KIND: Record<RemovedWhy, "missing" | "invalid" | "repeated"> = { shape: "missing", time: "missing", price: "missing", range: "invalid", count: "invalid", repeat: "repeated" };
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const isCount = (v: unknown) => v === undefined || v === null || (isNum(v) && v >= 0);

const UPSTOX_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):00(?:\.0{1,3})?\+05:30$/;
const IST_OFFSET_MS = 5.5 * 3600_000;

/** Epoch ms of an Upstox candle time, or null when it is not exactly a whole minute of a real IST date and time in
 *  Upstox's own form. */
export function upstoxTime(v: unknown): number | null {
  if (typeof v !== "string") return null;
  const m = UPSTOX_TIME.exec(v);
  if (!m) return null;
  const [, Y, Mo, D, h, mi] = m;
  if (+Y < 2000 || +Y > 2100 || +h > 23 || +mi > 59) return null;
  const wall = Date.UTC(+Y, +Mo - 1, +D, +h, +mi);
  const d = new Date(wall);
  if (d.getUTCFullYear() !== +Y || d.getUTCMonth() !== +Mo - 1 || d.getUTCDate() !== +D) return null;
  return wall - IST_OFFSET_MS;
}

export function parseCandleRows(raw: unknown, what: string, now = Date.now()): { candles: Candle[]; removed: RemovedRow[] } {
  if (!Array.isArray(raw)) throw new Error(`Upstox ${what}: candles not in the expected format — DATA UNAVAILABLE`);
  const removed: RemovedRow[] = [];
  const times = raw.map((c) => {
    const t = Array.isArray(c) ? upstoxTime(c[0]) : null;
    return t !== null && t <= now + 60_000 ? t : null;
  });
  // Upstox replies newest first (some older paths oldest first). In any other order a row's position says nothing.
  let up = true;
  let down = true;
  let prevT: number | null = null;
  for (const t of times) {
    if (t === null) continue;
    if (prevT !== null) {
      if (t < prevT) up = false;
      if (t > prevT) down = false;
    }
    prevT = t;
  }
  const near = (i: number): number | null => {
    if (!up && !down) return null;
    let a: number | null = null;
    let b: number | null = null;
    for (let j = i - 1; j >= 0 && a === null; j--) a = times[j];
    for (let j = i + 1; j < times.length && b === null; j++) b = times[j];
    return a === null ? b : b === null ? a : Math.min(a, b);
  };
  // 1. Each row on its own. `malformedAt`: the minutes of malformed rows whose own time could be read.
  const ok: { i: number; t: number; row: Candle; key: string }[] = [];
  const malformedAt = new Set<number>();
  const exclude = (t: number, why: RemovedWhy) => {
    removed.push({ t, why });
    malformedAt.add(t);
  };
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    const t = times[i];
    if (!Array.isArray(c) || c.length < 5) {
      if (t === null) removed.push({ t: near(i), why: "shape" });
      else exclude(t, "shape");
      continue;
    }
    if (t === null) {
      removed.push({ t: near(i), why: "time" });
      continue;
    }
    const [date, open, high, low, close] = c as [string, unknown, unknown, unknown, unknown];
    if (!isNum(open) || !isNum(high) || !isNum(low) || !isNum(close)) {
      exclude(t, "price");
      continue;
    }
    if (high < Math.max(open, close) || low > Math.min(open, close)) {
      exclude(t, "range");
      continue;
    }
    if (!isCount(c[5]) || !isCount(c[6])) {
      exclude(t, "count");
      continue;
    }
    const row: Candle = { date, open, high, low, close, volume: c[5] ?? 0, oi: c[6] ?? 0 };
    ok.push({ i, t, row, key: JSON.stringify([date, open, high, low, close, row.volume, row.oi]) });
  }
  // 2. A minute sent more than once: identical copies are one candle; differing copies -- a malformed copy
  //    included -- are all excluded.
  const byMinute = new Map<number, typeof ok>();
  for (const r of ok) {
    const g = byMinute.get(r.t);
    if (g) g.push(r);
    else byMinute.set(r.t, [r]);
  }
  const candles: Candle[] = [];
  let same = 0;
  let nonPositive = 0;
  for (const r of ok) {
    const g = byMinute.get(r.t)!;
    if (malformedAt.has(r.t)) {
      removed.push({ t: r.t, why: "repeat" });
      continue;
    }
    if (g.length > 1) {
      if (g.some((x) => x.key !== g[0].key)) {
        removed.push({ t: r.t, why: "repeat" });
        continue;
      }
      if (r !== g[0]) {
        same++;
        continue;
      }
    }
    if (r.row.open <= 0 || r.row.high <= 0 || r.row.low <= 0 || r.row.close <= 0) nonPositive++;
    candles.push(r.row);
  }
  if (removed.length || same || nonPositive) {
    const by: Partial<Record<RemovedWhy, number>> = {};
    for (const r of removed) by[r.why] = (by[r.why] ?? 0) + 1;
    console.warn(
      `Upstox ${what}: ${removed.length} of ${raw.length} candle rows excluded ${JSON.stringify(by)}` +
        (same ? `; ${same} identical repeat${same > 1 ? "s" : ""} used once` : "") +
        (nonPositive ? `; ${nonPositive} kept with a zero or negative price` : ""),
    );
    // Every row excluded: there is no candle to carry the mark, and an empty list would read as "no data yet /
    // market closed". Said as what it is instead (e.g. Upstox changing its time format).
    if (!candles.length) throw new Error(`Upstox ${what}: none of the ${raw.length} candle rows could be used ${JSON.stringify(by)} — DATA UNAVAILABLE`);
  }
  return { candles, removed };
}

// The excluded rows of a list of 1-minute candles travel with the list itself (the caches hand the same list
// object to every caller), like the fetch time in intradayTime.ts. Nothing about the candles changes.
const removedOf = new WeakMap<Candle[], RemovedRow[]>();
export function tagRemoved<L extends Candle[]>(list: L, removed: readonly RemovedRow[] | undefined): L {
  if (removed?.length) removedOf.set(list, [...removed]);
  return list;
}
export const removedRows = (list: Candle[] | null | undefined): RemovedRow[] => (list ? (removedOf.get(list) ?? []) : []);

const IST_MS = 5.5 * 3600_000;
const DAY_MS = 86_400_000;
const istDay = (ms: number) => Math.floor((ms + IST_MS) / DAY_MS);
/** The period start of a bar, for each kind of list the server builds. */
export const periodOf = {
  minutes: (tf: number) => (ms: number) => (tf <= 1 ? Math.floor(ms / 60_000) * 60_000 : sessionBucketStart(ms, tf)),
  day: (ms: number) => istDay(ms) * DAY_MS - IST_MS,
};

/** A raw 1-minute list (its excluded rows still kept beside it): the shared rule, as for any other bars. */
export const gateMinutes = (list: Candle[]): Candle[] | { error: string } => gateBars(markRemovedRows(list, removedRows(list), periodOf.minutes(1)), 1);

/** Marks each excluded row on a bar: the bar of its period; when that period has no bar, the next bar of the same
 *  IST day, else the previous bar of the same day, else the next bar. A row whose minute is unknown (t null) marks
 *  the newest bar, and its mark spans the whole list (first = the oldest bar): its minute could be any, so nothing
 *  timed inside the list -- an AI-BEST paper outcome -- is decided as if it had not been sent. Marked bars are
 *  copies (cached lists are never changed in place); the values of a bar never change. Returns the same list when
 *  nothing was excluded. */
export function markRemovedRows<C extends Candle>(bars: C[], removed: readonly RemovedRow[] | undefined, period: (ms: number) => number): C[] {
  if (!removed?.length || !bars.length) return bars;
  const t0 = bars.map((b) => Date.parse(b.date));
  const starts = t0.map(period);
  const out = bars.slice();
  for (const r of removed) {
    let i = out.length - 1;
    if (r.t !== null) {
      const s = period(r.t);
      const day = istDay(r.t);
      let j = starts.indexOf(s);
      if (j < 0) j = starts.findIndex((x, k) => x > s && istDay(t0[k]) === day);
      if (j < 0) for (let k = starts.length - 1; k >= 0 && j < 0; k--) if (starts[k] < s && istDay(t0[k]) === day) j = k;
      if (j < 0) j = starts.findIndex((x) => x > s);
      if (j >= 0) i = j;
    }
    const first = r.t ?? t0[0];
    const last = r.t ?? t0[i];
    const rc = out[i].rowCheck;
    const next: RowCheck = rc ? { ...rc, first: Math.min(rc.first, first), last: Math.max(rc.last, last) } : { missing: 0, invalid: 0, repeated: 0, first, last };
    next[KIND[r.why]]++;
    out[i] = { ...out[i], rowCheck: next };
  }
  return out;
}
