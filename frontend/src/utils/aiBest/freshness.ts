// AI-BEST data freshness -- one rule for the whole page and the header badge: prices are live only while the newest
// finished 1-minute candle ended within the last 3 minutes (the rule the radar, V1 and V2 already use to block).
// Older (or no) candles while MCX is open = STALE: an old detection is history, never a live opportunity.

export const FRESH_MS = 3 * 60_000;

export interface Freshness {
  /** Start time of the newest finished 1-minute candle (its timestamp in the feed); null = none received. */
  lastStart: number | null;
  lastEnd: number | null;
  /** Minutes since that candle ended. */
  ageMin: number | null;
  stale: boolean;
}

export function freshness(lastStart: number | null | undefined, now: number): Freshness {
  if (lastStart === null || lastStart === undefined || !Number.isFinite(lastStart)) return { lastStart: null, lastEnd: null, ageMin: null, stale: true };
  const lastEnd = lastStart + 60_000;
  const age = Math.max(0, now - lastEnd);
  return { lastStart, lastEnd, ageMin: Math.round(age / 60_000), stale: age > FRESH_MS };
}

const ist = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** e.g. "last 1-minute candle 7:55 pm IST (closed 7:56 pm), data 10 min old" -- the candle's own timestamp, and the
 *  age counted from its close (its last price). */
export function staleText(f: Freshness): string {
  return f.lastStart === null || f.lastEnd === null ? "no 1-minute candles received" : `last 1-minute candle ${ist(f.lastStart)} IST (closed ${ist(f.lastEnd)}), data ${f.ageMin} min old`;
}

/** A paper signal may be recorded only from fresh candles (the engines already block stale data; this keeps it so). */
export const mayRecord = (bars1: { t: number }[], now: number): boolean => !freshness(bars1.length ? bars1[bars1.length - 1].t : null, now).stale;
