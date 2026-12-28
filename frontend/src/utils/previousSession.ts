// Which daily candle is the PREVIOUS session -- the completed MCX session whose high / low / close give the floor pivot
// and CPR of the session being analysed.
//
// Upstox's daily endpoint returns completed sessions only, so while a session trades the newest daily candle is the
// previous session itself, and the candle before it (daily[length - 2]) is the session TWO back. LIVE check, Mon 28 Dec
// 2026: all 1,278 daily replies from 09:12 to 12:44 IST had Thu 24 Dec as the newest candle, and that candle's open, high
// and low equal the 24 Dec session rebuilt from the same contract's 5-minute candles. Once a session's own daily candle
// is published (after its close) it is not its own previous session either.
//
// Rule: the previous session is the newest IST date, in the analysed candles, before the newest candle's date (the
// server sends prior sessions with today's), and the daily candles must agree: their newest candle dated before the
// analysed session is that same date. Weekends, MCX holidays and closures have no candles, so no calendar arithmetic is
// needed: on Mon 28 Dec (Fri 25 Dec a holiday) the previous session is Thu 24 Dec. When the daily candles lack that
// session (stale), the analysed candles lack it (a gap in their history), or the analysed candles hold only one
// session, there is no pivot -- PIVOT_WITHHELD is shown -- rather than one from the wrong day. An MCX session lies
// within one IST date (09:00 to 23:30 / 23:55), and a daily candle is stamped at IST midnight of its date.
//
// Contract identity is checked by the callers, before the candles get here: both lists must be the SAME reference
// futures contract, by its full trading symbol, which carries the expiry ("NATURALGAS FUT 28 DEC 26", not
// "NATURALGAS"). The pages withhold a timeframe whose candles name another contract than the daily candles
// (utils/dailyUsable.ts: dailyUsable, contractMismatch); the server reads both for one contract (one instrument key,
// and every candle cache is keyed by it). The option chain's underlying is not compared: it may be another contract.
import type { Candle } from "../types";
import { istDayNumber } from "./mcxSession";

/** Shown in place of the pivot / CPR when daily candles were supplied but the previous session's candle could not be
 *  confirmed. */
export const PIVOT_WITHHELD = "Pivot/CPR WITHHELD — the previous completed MCX session's daily candle could not be confirmed";

const dayOf = (c: Candle): number | null => {
  const t = Date.parse(c.date);
  return Number.isFinite(t) ? istDayNumber(t) : null;
};

/** The daily candle of the session before the newest session in `analysed`, when both lists agree which session that
 *  was; otherwise null. Does not depend on the candles' order; unreadable times are skipped. */
export function previousSessionDaily(daily: readonly Candle[] | undefined, analysed: readonly Candle[] | undefined): Candle | null {
  if (!daily?.length || !analysed?.length) return null;
  let newest = -Infinity;
  let previous = -Infinity;
  for (const c of analysed) {
    const d = dayOf(c);
    if (d === null) continue;
    if (d > newest) {
      previous = newest;
      newest = d;
    } else if (d < newest && d > previous) previous = d;
  }
  if (!Number.isFinite(previous)) return null;
  let found: Candle | null = null;
  let foundDay = -Infinity;
  for (const c of daily) {
    const d = dayOf(c);
    if (d !== null && d < newest && d > foundDay) {
      found = c;
      foundDay = d;
    }
  }
  return foundDay === previous ? found : null;
}
