// When may a page use its daily candles -- the previous session's pivot / CPR, the daily picture? Only when every rule
// below holds. Otherwise the page shows DATA INCOMPLETE and scores nothing: no score, confidence, Hit Score, direction,
// paper call or daily picture.
//
//  1. The latest daily request succeeded. STRICT: after a failed refresh the earlier copy React Query keeps is NOT
//     used, however recent it looks -- only a later successful refresh restores the page.
//  2. It is not loading.
//  3. The reply holds candles, not an error (the server's own no-data reply, or DATA INCOMPLETE when the excluded-row
//     rule withholds it -- utils/candleQuality.ts, applied by useCandles before this).
//  4. Its newest two candles are usable and in time order (the pivot reads the previous session's candle -- the newest
//     one while a session trades, the one before it once the day's own candle is published: utils/previousSession.ts).
//  5. It says which futures contract it is for, and the page's own intraday candles are for the SAME contract -- the
//     candles and pivots of two contracts are never mixed (Natural Gas expiry / rollover).
//  6. Its newest candle is the right trading session, found from those intraday candles (the server sends prior
//     sessions with today's): the session before the newest intraday session -- the latest completed one while that
//     session trades -- or the newest intraday session itself once Upstox has published it. No calendar-day
//     arithmetic: weekends, MCX holidays and closures simply have no intraday candles.
//
// Prices may be zero or negative: crude oil really traded below zero (20 April 2020), and valid history is not
// discarded for it.
import type { Candle, OptionsAnalytics } from "../types";
import { DATA_INCOMPLETE, isIncomplete } from "./candleQuality";

/** The parts of a React Query result these rules read. */
export interface QueryLike {
  status: "pending" | "error" | "success";
  data?: unknown;
}

export interface DailyUse {
  /** The daily candles, only when usable (else null). */
  candles: Candle[] | null;
  /** null when usable; else the reason, starting "DATA INCOMPLETE". */
  reason: string | null;
  /** The futures contract the daily candles are for, when the reply says so. */
  contract: string | null;
}

const IST_MS = 5.5 * 3600_000;
/** The IST date of a time (an MCX session lies within one IST date: 9:00 to 23:30 / 23:55). */
export const istDate = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 10);
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

const fin = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
/** A readable time, and prices that fit: the high at or above, the low at or below the open and the close. */
export const usableCandle = (c: Candle | undefined): boolean =>
  !!c && Number.isFinite(Date.parse(c.date)) && fin(c.open) && fin(c.high) && fin(c.low) && fin(c.close) && c.high >= Math.max(c.open, c.close) && c.low <= Math.min(c.open, c.close);

type Reply = { tradingSymbol?: unknown; candles?: unknown; error?: unknown };
const replyOf = (data: unknown): Reply | null => (data && typeof data === "object" ? (data as Reply) : null);
const candlesOf = (r: Reply | null): Candle[] | null => (r && Array.isArray(r.candles) ? (r.candles as Candle[]) : null);
const contractOf = (r: Reply | null): string | null => (r && typeof r.tradingSymbol === "string" && r.tradingSymbol ? r.tradingSymbol : null);

/** The trading sessions (IST dates, oldest first) of a list of intraday candles. */
export function sessionsOf(candles: readonly Candle[]): string[] {
  const days = new Set<string>();
  for (const c of candles) {
    const t = Date.parse(c.date);
    if (Number.isFinite(t)) days.add(istDate(t));
  }
  return [...days].sort();
}

export function dailyUsable(daily: QueryLike, intraday: readonly QueryLike[]): DailyUse {
  const no = (why: string, contract: string | null = null): DailyUse => ({ candles: null, reason: `${DATA_INCOMPLETE} — ${why}`, contract });
  if (daily.status === "pending") return no("the daily candles are still loading; nothing is scored until they arrive.");
  if (daily.status === "error") return no("the latest daily-candle request failed, and the earlier copy is not used. Nothing is scored until a refresh succeeds.");
  const r = replyOf(daily.data);
  if (!r) return no("the daily reply was empty.");
  if (r.error !== undefined && r.error !== null) {
    const e = String(r.error);
    return isIncomplete(e) ? { candles: null, reason: e, contract: null } : no(`the server sent no daily candles (${e}).`);
  }
  const candles = candlesOf(r);
  if (!candles || candles.length === 0) return no("the daily reply has no candles.");
  if (candles.length < 2) return no("fewer than 2 daily candles; the previous session's levels cannot be read.");
  const newest = candles[candles.length - 1];
  const before = candles[candles.length - 2];
  if (!usableCandle(newest) || !usableCandle(before)) return no("the newest daily candles are not usable (a missing or impossible price, or no readable time).");
  const tNewest = Date.parse(newest.date);
  if (!(Date.parse(before.date) < tNewest) || candles.some((c) => Date.parse(c.date) > tNewest)) return no("the daily candles are not in time order, so the newest one cannot be told.");
  const contract = contractOf(r);
  if (!contract) return no("the daily reply does not say which futures contract it is for.");
  // Session evidence: the page's own intraday candles, from a request that succeeded (an older copy kept after a
  // failed refresh is not evidence of the current session).
  const ev = intraday.map((q) => (q.status === "success" ? replyOf(q.data) : null)).find((x) => x && x.error == null && (candlesOf(x)?.length ?? 0) > 0) ?? null;
  if (!ev) {
    // When the intraday candles are withheld (rows the server excluded), name that cause -- not a closed market.
    const held = intraday.map((q) => (q.status === "success" ? replyOf(q.data)?.error : null)).find(isIncomplete);
    if (held) return { candles: null, reason: `${held} With the intraday candles withheld, the trading session the daily candles end on cannot be confirmed either, so nothing is scored.`, contract };
    return no("there are no usable intraday candles from a successful request to confirm which trading session the daily candles end on (the market may be closed, or they are withheld).", contract);
  }
  const evContract = contractOf(ev);
  if (evContract !== contract) return no(`the daily candles are for ${contract} but the intraday candles are for ${evContract ?? "an unnamed contract"} (a contract change); nothing is scored until both are for the same contract.`, contract);
  const sessions = sessionsOf(candlesOf(ev)!);
  const latest = sessions[sessions.length - 1];
  const previous = sessions.length > 1 ? sessions[sessions.length - 2] : null;
  const day = istDate(tNewest);
  if (day === latest || day === previous) return { candles, reason: null, contract };
  if (day > latest) return no(`the newest daily candle (${dayLabel(day)}) is later than the newest intraday session (${dayLabel(latest)}), so it is not used.`, contract);
  if (previous === null) return no(`the intraday candles cover one session only (${dayLabel(latest)}), so the daily candles (newest ${dayLabel(day)}) cannot be confirmed as current.`, contract);
  return no(`the newest daily candle is for ${dayLabel(day)}, but the latest completed trading session is ${dayLabel(previous)} (from the intraday candles); the daily picture is out of date.`, contract);
}

/** A timeframe's own candles may be read with these daily candles only when they are for the same contract. Returns
 *  the DATA INCOMPLETE reason when they are not (null when they are, or when the timeframe has no candles anyway). */
export function contractMismatch(tfData: unknown, daily: DailyUse): string | null {
  const r = replyOf(tfData);
  if (!daily.contract || !candlesOf(r)?.length) return null;
  const c = contractOf(r);
  return c === daily.contract ? null : `${DATA_INCOMPLETE} — these candles are for ${c ?? "an unnamed contract"} but the daily candles are for ${daily.contract} (a contract change); not scored until both are for the same contract.`;
}

// ---- The option chain: used as LIVE data only when its latest request succeeded and the reply can be read ----

/** What the SELL side shows while the chain cannot be checked (the OI veto, timeframeEngine.ts). */
export const CHAIN_UNAVAILABLE = "Option chain unavailable — OI check not completed";

/** A chain reply whose rows can be read: no error, and rows with a numeric strike and both legs (what a premium
 *  projection reads; anything else gives no projection, never a crash). One malformed row makes the whole reply
 *  unreadable: the server builds every row the same way, so a broken row means the rest cannot be trusted either. */
export function readableChain(o: unknown): OptionsAnalytics | null {
  const c = o && typeof o === "object" ? (o as OptionsAnalytics) : null;
  if (!c || c.error) return null;
  if (!Array.isArray(c.rows) || c.rows.length === 0) return null;
  if (c.rows.some((r) => !r || !fin(r.strike) || !r.call || typeof r.call !== "object" || !r.put || typeof r.put !== "object")) return null;
  return c;
}

/** The chain to use as live data (null when there is none), and why not. STRICT, as for the daily candles: after a
 *  failed refresh the earlier copy React Query keeps is not live data. */
export function liveChainOf(q: QueryLike): { chain: OptionsAnalytics | null; issue: string | null } {
  if (q.status === "pending") return { chain: null, issue: "the option chain is still loading" };
  if (q.status === "error") return { chain: null, issue: "the latest option-chain request failed; the earlier copy is not used as live data" };
  const o = q.data as OptionsAnalytics | undefined | null;
  if (!o || typeof o !== "object") return { chain: null, issue: "the option-chain reply was empty" };
  if (o.error) return { chain: null, issue: `the server sent no option chain (${String(o.error)})` };
  const chain = readableChain(o);
  if (!chain) return { chain: null, issue: "the option-chain reply could not be read (rows missing or malformed)" };
  // The SELL side's OI check reads the bias: a reply without one the check can read is not live data either.
  if (chain.bias !== "bullish" && chain.bias !== "bearish" && chain.bias !== "neutral") return { chain: null, issue: "the option-chain reply has no readable OI bias" };
  return { chain, issue: null };
}
