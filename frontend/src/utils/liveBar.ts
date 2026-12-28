// D2(b) v3, findings P1 and P2: when a "proven strategy" live signal may be read from the 30-minute candles.
//
// A live signal is read ONLY from today's 30-minute candle that has just closed, and that candle must be in today's own
// reply. Otherwise the newest candle the strategy sees is an older one -- before 09:30 IST, at weekends and holidays,
// or while today's reply has failed, is loading or is withheld, the newest candle is the PREVIOUS session's (the 90-day
// history and the prior days stitched into today's reply both end there) -- and an old setup would be shown or
// recorded as if it were live. Used by the Strategy Lab card (browser) and the Trade Card's proven call (server).
// No strategy, indicator, threshold or option rule is changed: this only decides whether the existing rule may run.
import { isIncomplete } from "./candleQuality";
import { sessionBucketStart } from "./candleResample";

const IST = 5.5 * 3600_000;
const HALF_HOUR = 30 * 60_000;
const hhmm = (ms: number) => new Date(ms + IST).toISOString().slice(11, 16);

/**
 * Why no live 30-minute signal may be read at `now`, or null when today's reply holds the candle that has just closed.
 * `today` is today's 30-minute reply as received (its candles, or the server's {error}); undefined while it has not
 * arrived (loading or a failed request).
 */
export function liveBarReason(today: readonly { date: string }[] | { error: string } | null | undefined, now: number): string | null {
  const forming = sessionBucketStart(now, 30);
  const want = forming - HALF_HOUR; // the candle that has just closed
  const open = Math.floor((now + IST) / 86_400_000) * 86_400_000 - IST + 9 * 3600_000; // today's 09:00 IST, as sessionBucketStart
  if (want < open) return `No live setup before today's first 30-minute candle closes at ${hhmm(open + HALF_HOUR)} IST — the previous session's candles are never used for one.`;
  if (!today) return "Today's 30-minute candles have not loaded — no live setup is shown.";
  if ("error" in today) return isIncomplete(today.error) ? today.error : `Today's 30-minute candles are unavailable (${today.error}) — no live setup is shown.`;
  if (!today.some((c) => Date.parse(c.date) === want)) return `Today's ${hhmm(want)} IST 30-minute candle is not in today's data yet — no live setup is shown.`;
  return null;
}
