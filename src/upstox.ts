// Upstox market data: the cached futures-contract list (nearest and
// upcoming, memory + KV) and daily / intraday / stitched-history candles.

import { expiryStillLive } from "../frontend/src/utils/mcxSession";
import { resampleCandles } from "../frontend/src/utils/candleResample";
import { cachePut, type Candle, type Env, type FutureInfo, UPSTOX_HIST_URL, UPSTOX_INTRADAY_URL, UPSTOX_SEARCH_URL, upstoxJson } from "./env";
import { markIntradayTime, setIntradayFeedStatus, type IntradayFeedStatus } from "./intradayTime";
import { markRemovedRows, parseCandleRows, periodOf, removedRows, tagRemoved, type RemovedRow } from "./candleRows";

// ---- Futures contract list ----
// The nearest future was being looked up on EVERY request -- candles, options,
// depth, prices, the gap study -- to resolve a contract that only changes when
// one expires. And getUpcomingFutures ran the IDENTICAL search a second time,
// uncached, whenever the option-chain fallback needed the next contracts.
//
// Now there is one list per symbol, fetched once and read two ways, cached in
// two layers:
//   * isolate memory, 15 minutes -- free, and absorbs the per-poll traffic;
//   * KV, 6 hours -- shared across every isolate AND the cron, so a cold
//     isolate or the 5-minute cron does not each go back to Upstox.
// The Cache API would be the obvious shared layer, but it is a no-op on
// *.workers.dev deployments, which is where this app runs.
//
// A long TTL is safe because contracts that have EXPIRED are dropped when the
// list is read (expiryStillLive), so on expiry evening the cached list's first
// entry simply becomes next month -- no refetch needed to roll.
const FUTURES_MEM_TTL_MS = 15 * 60 * 1000;
const FUTURES_KV_TTL_S = 6 * 60 * 60;
const futuresListCache = new Map<string, { at: number; list: FutureInfo[] }>();

// The KV namespace for the shared caches, bound at each entry point (fetch and
// scheduled). An isolate only ever has one binding, so this is the same object
// for every request it serves -- it exists so thirteen call sites of
// getNearestFuture do not each need env threaded through them.
/**
 * Oldest first. Each stamp is parsed once, not once per comparison: the old
 * comparator parsed two dates per compare, ~40,000 parses for 90 days of bars,
 * which alone was several ms of the free plan's 10. Upstox sends newest first,
 * so the usual case is a plain reverse.
 */
export function sortByTime(candles: Candle[]): void {
  const t = candles.map((c) => +new Date(c.date));
  let descending = true;
  let ascending = true;
  for (let i = 1; i < t.length && (descending || ascending); i++) {
    if (!(t[i] < t[i - 1])) descending = false;
    if (!(t[i] >= t[i - 1])) ascending = false;
  }
  if (ascending) return;
  if (descending) {
    candles.reverse();
    return;
  }
  const order = candles.map((c, i) => [c, t[i]] as const).sort((x, y) => x[1] - y[1]);
  for (let i = 0; i < order.length; i++) candles[i] = order[i][0];
}

export let sharedKv: KVNamespace | null = null;
export function bindSharedCache(env: Env): void {
  sharedKv = env.COMMODITY_KV;
}

// ---- Main (standard) contract only ----
// This list is the REFERENCE price feed for every page (the app's trades are MCX options; the future is only the
// underlying). Upstox's search matches by name, and the mini / lite contracts share the name ("CRUDE OIL",
// "NATURALGAS") and can share the expiry, so sorting by expiry alone could pick CRUDEOILM, NATGASMINI or NATGASLITE.
// Only the standard contract of the exact symbol family is ever kept, and nothing is substituted when it is missing:
// the pages then show MAIN CONTRACT NOT FOUND — DATA UNAVAILABLE with the reason (fail closed).
export const NO_MAIN_CONTRACT = "MAIN CONTRACT NOT FOUND — DATA UNAVAILABLE";
// The nearest standard contract is never more than one expiry cycle away. Largest gap between consecutive near
// standard expiries in Upstox's instrument list (Dec 2026): Crude Oil 33 days (31/28/31/30/33, monthly near months),
// Natural Gas 33 (28/29/30/33/28), Gold 62 (59/60/62/61/59, every two months), Silver 91 (61/61/60/91). The limit is
// that gap plus about 12 days; a nearest contract further away means a nearer month is missing from the reply -- fail
// closed rather than price the wrong month. Any other symbol gets the monthly limit.
export const MAX_NEAREST_EXPIRY_DAYS: Readonly<Record<string, number>> = { CRUDEOIL: 45, NATURALGAS: 45, GOLD: 75, SILVER: 105 };
const maxNearestDays = (root: string) => MAX_NEAREST_EXPIRY_DAYS[root] ?? 45;

const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/** A standard MCX futures contract of exactly this symbol family ("CRUDEOIL FUT 19 JAN 27"), with a usable key and
 *  expiry. Works on Upstox records and on the cached {instrument_key, expiry, trading_symbol} entries. */
export function isStandardFuture(rec: unknown, root: string): rec is FutureInfo {
  if (!rec || typeof rec !== "object") return false;
  const r = rec as Record<string, unknown>;
  const sym = typeof r.trading_symbol === "string" ? r.trading_symbol.trim() : "";
  if (!new RegExp(`^${escapeRe(root)} FUT \\d{1,2} [A-Z]{3} \\d{2}$`).test(sym)) return false;
  if (r.instrument_type !== undefined && r.instrument_type !== null && r.instrument_type !== "FUT") return false;
  // When the record names its family, it must be this one ("NATGASMINI" / "CRUDEOILM" are not; spacing ignored).
  for (const f of ["underlying_symbol", "asset_symbol"]) if (r[f] !== undefined && r[f] !== null && String(r[f]).toUpperCase().replace(/\s+/g, "") !== root) return false;
  if (typeof r.instrument_key !== "string" || !/^MCX_FO\|\S+$/.test(r.instrument_key)) return false;
  const exp = r.expiry;
  if ((typeof exp !== "string" && typeof exp !== "number") || !Number.isFinite(+new Date(exp))) return false;
  return true;
}

const byExpiry = (a: FutureInfo, b: FutureInfo) => +new Date(a.expiry) - +new Date(b.expiry);

/** Standard, unexpired contracts, nearest first. */
function liveFutures(list: FutureInfo[], root: string): FutureInfo[] {
  const now = Date.now();
  return list.filter((f) => isStandardFuture(f, root) && expiryStillLive(f.expiry, now)).sort(byExpiry);
}

export type MainPick = { fut: FutureInfo; list: FutureInfo[]; reason: null } | { fut: null; list: FutureInfo[]; reason: string };

/** The nearest valid unexpired standard contract (after filtering), or why there is none. Never a substitute. */
export function pickMainFuture(list: unknown[], root: string, now: number, rejected: string[] = []): MainPick {
  const std = list.filter((f): f is FutureInfo => isStandardFuture(f, root));
  const live = std.filter((f) => expiryStillLive(f.expiry, now)).sort(byExpiry);
  const fail = (reason: string): MainPick => ({ fut: null, list: [], reason });
  if (!live.length) {
    if (std.length) return fail(`every standard ${root} futures contract listed has expired`);
    if (rejected.length) return fail(`Upstox listed only ${rejected.slice(0, 4).join(", ")}${rejected.length > 4 ? " …" : ""} — no standard ${root} FUT contract (mini and lite contracts are never used instead)`);
    return fail(`Upstox returned no standard ${root} futures contract`);
  }
  const days = (+new Date(live[0].expiry) - now) / 86_400_000;
  if (days > maxNearestDays(root)) return fail(`the nearest standard contract listed (${live[0].trading_symbol}) expires in ${Math.round(days)} days — a nearer month is missing from Upstox's reply`);
  return { fut: live[0], list: live, reason: null };
}

// Why the last selection for a symbol failed (this isolate), for the pages' error text.
const mainFailure = new Map<string, string>();
// Contracts the last fetch left out for a symbol (mini, lite, malformed), named in that text.
const rejectedAtFetch = new Map<string, string[]>();
/** The page text when there is no main contract: "MAIN CONTRACT NOT FOUND — DATA UNAVAILABLE: <reason>". */
export function mainContractError(query: string): string {
  return `${NO_MAIN_CONTRACT}: ${mainFailure.get(query) ?? `no standard ${query} futures contract`}`;
}

export const UPSTOX_LOGIN_EXPIRED =
  "Upstox login has expired -- Upstox tokens expire every day around 3:30 AM IST. Log in again via the main kumarcmtd worker's /login to restore live data.";

async function fetchFuturesList(token: string, query: string): Promise<FutureInfo[]> {
  const usp = new URLSearchParams({ query, exchanges: "MCX", instrument_types: "FUT", records: "10" });
  const res = await fetch(`${UPSTOX_SEARCH_URL}?${usp.toString()}`, {
    headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
  });
  const json: any = await upstoxJson(res, "the futures contract list");
  // An expired or invalid login used to come back as an empty list, which
  // every page then reported as "No instrument found" -- sounding broken when
  // the real cause is routine: Upstox tokens expire every day around 3:30 AM.
  const messages: string[] = (json?.errors ?? []).map((e: any) => String(e?.message ?? e?.errorCode ?? "")).filter(Boolean);
  if (res.status === 401 || messages.some((m) => /token|unauthori[sz]ed|UDAPI100050/i.test(m))) {
    throw new Error(UPSTOX_LOGIN_EXPIRED);
  }
  if (json.status !== "success") {
    if (messages.length) throw new Error(`Upstox could not list the futures contracts: ${messages.join("; ")}`);
    return [];
  }
  if (!json.data || !json.data.length) {
    rejectedAtFetch.set(query, []);
    return [];
  }
  // Only the standard contract of this exact family survives (never a mini / lite one, never a malformed record).
  const all: any[] = [...json.data];
  rejectedAtFetch.set(query, all.filter((c) => !isStandardFuture(c, query)).map((c) => String(c?.trading_symbol ?? "a record without a trading symbol")));
  return all
    .filter((c) => isStandardFuture(c, query))
    .sort(byExpiry)
    .map((c: any) => ({ instrument_key: c.instrument_key, expiry: c.expiry, trading_symbol: c.trading_symbol }));
}

async function getFuturesList(token: string, query: string): Promise<FutureInfo[]> {
  const mem = futuresListCache.get(query);
  if (mem && Date.now() - mem.at < FUTURES_MEM_TTL_MS) {
    const live = liveFutures(mem.list, query);
    if (live.length) return live;
  }

  const kvKey = `futures:list:v1:${query}`;
  if (sharedKv) {
    const raw = await sharedKv.get(kvKey).catch(() => null);
    if (raw) {
      try {
        // Filtered again on read: an entry written before this check could hold a mini / lite contract.
        const live = liveFutures(JSON.parse(raw) as FutureInfo[], query);
        if (live.length) {
          futuresListCache.set(query, { at: Date.now(), list: live });
          return live;
        }
      } catch {
        // corrupt entry -- fall through and refetch
      }
    }
  }

  const list = liveFutures(await fetchFuturesList(token, query), query);
  // An empty result is never cached: caching nothing would keep the whole app
  // dark for the full TTL after a single blip.
  if (list.length) {
    futuresListCache.set(query, { at: Date.now(), list });
    if (sharedKv) await sharedKv.put(kvKey, JSON.stringify(list), { expirationTtl: FUTURES_KV_TTL_S }).catch(() => undefined);
  }
  return list;
}

/** The main contract (nearest valid unexpired standard contract) with the reason when there is none. */
export async function getMainFuture(token: string, query: string): Promise<MainPick> {
  const pick = pickMainFuture(await getFuturesList(token, query), query, Date.now(), rejectedAtFetch.get(query) ?? []);
  if (pick.reason !== null) mainFailure.set(query, pick.reason);
  else mainFailure.delete(query);
  return pick;
}

/** The main contract, or null (fail closed: the callers then report mainContractError). */
export async function getNearestFuture(token: string, query: string): Promise<FutureInfo | null> {
  return (await getMainFuture(token, query)).fut;
}

// The next few upcoming futures contracts (nearest first), for when the
// NEAREST one's own option series has nothing listed at all (seen live: MCX
// Natural Gas returning zero contracts AND zero discoverable expiries for
// its nearest future the day before that future's own expiry -- its options
// had already stopped listing even though the future itself hadn't expired
// yet). Same cached list as getNearestFuture, so this costs no extra call.
export async function getUpcomingFutures(token: string, query: string, count: number): Promise<FutureInfo[]> {
  return (await getMainFuture(token, query)).list.slice(0, count);
}

const DAILY_CANDLE_CACHE_TTL_SECONDS = 30 * 60;

export async function getHistoricalCandles(env: Env, token: string, instrumentKey: string): Promise<Candle[] | null> {
  const cacheKey = `daily:${instrumentKey}:${new Date().toISOString().slice(0, 10)}`;
  const cached = await env.COMMODITY_KV.get(cacheKey);
  if (cached) {
    try {
      return JSON.parse(cached) as Candle[];
    } catch {
      // fall through and refetch on a corrupt cache entry
    }
  }
  const fresh = await fetchHistoricalCandles(token, instrumentKey);
  // Only a real result is cached -- caching a null would blank out every
  // daily-candle consumer for the whole TTL after one bad response.
  if (fresh) await cachePut(env.COMMODITY_KV, cacheKey, JSON.stringify(fresh), { expirationTtl: DAILY_CANDLE_CACHE_TTL_SECONDS });
  return fresh;
}

async function fetchHistoricalCandles(token: string, instrumentKey: string): Promise<Candle[] | null> {
  const to = new Date();
  const from = new Date();
  from.setDate(from.getDate() - 270);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const url = `${UPSTOX_HIST_URL}/${encodeURIComponent(instrumentKey)}/day/${fmt(to)}/${fmt(from)}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  const json: any = await upstoxJson(res, "price history");
  if (json.status !== "success" || !json.data || !json.data.candles) return null;
  const { candles, removed } = parseCandleRows(json.data.candles, `daily price history ${instrumentKey}`);
  sortByTime(candles);
  return markRemovedRows(candles, removed, periodOf.day);
}

// Every timeframe on a page (15m, 30m, 60m, 240m) is built by RESAMPLING the
// same 1-minute intraday feed -- see getCandlesForTF. React Query fires those
// four requests simultaneously per symbol, so one poll was making four
// byte-identical Upstox calls, eight across both symbols, roughly thirty-two a
// minute for a single payload. That is the largest single source of upstream
// traffic in the app and the most likely reason the 1015 rate limit keeps
// being hit.
//
// The IN-FLIGHT PROMISE is cached, not just the result: the four requests
// arrive together, so a result-only cache would still let all four miss and
// fetch in parallel. Sharing the promise means they await one call. The TTL is
// deliberately tiny -- shorter than the client's own 15s poll -- so this
// collapses the fan-out without making any timeframe staler than it already
// was. A failed fetch is evicted immediately so the next poll retries.
const INTRADAY_CACHE_TTL_MS = 8_000;
const intradayCache = new Map<string, { at: number; promise: Promise<Candle[] | null> }>();

// SHARED across every isolate (KV). A stale fallback is still returned to non-AI-BEST consumers,
// but AI-BEST receives an explicit STALE_FALLBACK status and never treats it as a live price.
const INTRADAY_SHARED_FRESH_MS = 15_000;
const INTRADAY_SHARED_STALE_MS = 10 * 60_000;
const intradayKey = (instrumentKey: string) => `intraday1m:v1:${instrumentKey}`;

interface SharedIntraday {
  at: number;
  /** Exchange-fetch time, kept separate from the KV write time. */
  dataAt: number;
  candles: Candle[];
  lastAttemptAt: number | null;
  lastSuccessAt: number | null;
  lastError: string | null;
}

async function readSharedIntraday(instrumentKey: string): Promise<SharedIntraday | null> {
  if (!sharedKv) return null;
  try {
    const raw = await sharedKv.get(intradayKey(instrumentKey));
    if (!raw) return null;
    const v = JSON.parse(raw) as {
      at: number;
      dataAt?: number;
      candles: Candle[];
      removed?: RemovedRow[];
      lastAttemptAt?: number | null;
      lastSuccessAt?: number | null;
      lastError?: string | null;
    };
    if (!Number.isFinite(v.at) || !Array.isArray(v.candles) || !v.candles.length) return null;
    return {
      at: v.at,
      dataAt: Number.isFinite(v.dataAt) ? v.dataAt! : v.at, // compatible with the previous cache shape
      candles: tagRemoved(v.candles, v.removed),
      lastAttemptAt: v.lastAttemptAt ?? v.dataAt ?? v.at,
      lastSuccessAt: v.lastSuccessAt ?? v.dataAt ?? v.at,
      lastError: v.lastError ?? null,
    };
  } catch {
    return null;
  }
}

const errorMessage = (e: unknown) => String((e as Error)?.message ?? e ?? "Unknown Upstox refresh error").slice(0, 220);

function setUnavailable(instrumentKey: string, error: string, now: number, shared: SharedIntraday | null) {
  const status: IntradayFeedStatus = {
    source: "UNAVAILABLE",
    dataAt: shared?.dataAt ?? null,
    checkedAt: now,
    lastAttemptAt: now,
    lastSuccessAt: shared?.lastSuccessAt ?? null,
    lastError: error,
  };
  setIntradayFeedStatus(instrumentKey, status);
  return status;
}

async function staleFallback(instrumentKey: string, shared: SharedIntraday, error: string, now: number): Promise<Candle[]> {
  const status: IntradayFeedStatus = {
    source: "STALE_FALLBACK",
    dataAt: shared.dataAt,
    checkedAt: now,
    lastAttemptAt: now,
    lastSuccessAt: shared.lastSuccessAt ?? shared.dataAt,
    lastError: error,
  };
  setIntradayFeedStatus(instrumentKey, status);
  // Persist only the diagnostic fields while retaining the ORIGINAL candle/data timestamps.
  // Another Worker isolate can then explain why it is also serving the old copy.
  if (sharedKv) {
    const removed = removedRows(shared.candles);
    await cachePut(sharedKv, intradayKey(instrumentKey), JSON.stringify({
      at: shared.at,
      dataAt: shared.dataAt,
      candles: shared.candles,
      ...(removed.length ? { removed } : {}),
      lastAttemptAt: now,
      lastSuccessAt: status.lastSuccessAt,
      lastError: error,
    }), { expirationTtl: 3600 });
  }
  return markIntradayTime(shared.candles, shared.dataAt, status);
}

// Every list returned below is tagged with its original exchange-fetch time. The status says whether
// it came directly from Upstox, a recent shared copy, or an old fallback after an unsuccessful refresh.
async function fetchIntradayShared(token: string, instrumentKey: string): Promise<Candle[] | null> {
  const shared = await readSharedIntraday(instrumentKey);
  const now = Date.now();
  if (shared && now - shared.at < INTRADAY_SHARED_FRESH_MS) {
    const status: IntradayFeedStatus = {
      source: "SHARED_CACHE",
      dataAt: shared.dataAt,
      checkedAt: now,
      lastAttemptAt: shared.lastAttemptAt,
      lastSuccessAt: shared.lastSuccessAt,
      lastError: shared.lastError,
    };
    setIntradayFeedStatus(instrumentKey, status);
    return markIntradayTime(shared.candles, shared.dataAt, status);
  }

  const sentAt = Date.now();
  try {
    const fresh = await fetchIntradayCandles(token, instrumentKey);
    const checkedAt = Date.now();
    if (fresh && fresh.length) {
      const status: IntradayFeedStatus = {
        source: "UPSTOX",
        dataAt: sentAt,
        checkedAt,
        lastAttemptAt: sentAt,
        lastSuccessAt: sentAt,
        lastError: null,
      };
      setIntradayFeedStatus(instrumentKey, status);
      if (sharedKv) {
        const removed = removedRows(fresh);
        await cachePut(sharedKv, intradayKey(instrumentKey), JSON.stringify({
          at: checkedAt,
          dataAt: sentAt,
          candles: fresh,
          ...(removed.length ? { removed } : {}),
          lastAttemptAt: sentAt,
          lastSuccessAt: sentAt,
          lastError: null,
        }), { expirationTtl: 3600 });
      }
      return markIntradayTime(fresh, sentAt, status);
    }

    const reason = "Upstox returned no usable one-minute candles.";
    if (shared && Date.now() - shared.at < INTRADAY_SHARED_STALE_MS) {
      return staleFallback(instrumentKey, shared, reason, checkedAt);
    }
    setUnavailable(instrumentKey, reason, checkedAt, shared);
    return null;
  } catch (e) {
    const reason = errorMessage(e);
    const checkedAt = Date.now();
    if (shared && checkedAt - shared.at < INTRADAY_SHARED_STALE_MS) {
      return staleFallback(instrumentKey, shared, reason, checkedAt);
    }
    setUnavailable(instrumentKey, reason, checkedAt, shared);
    throw e;
  }
}

export async function getIntradayCandles(token: string, instrumentKey: string): Promise<Candle[] | null> {
  const hit = intradayCache.get(instrumentKey);
  if (hit && Date.now() - hit.at < INTRADAY_CACHE_TTL_MS) return hit.promise;

  const promise = fetchIntradayShared(token, instrumentKey);
  intradayCache.set(instrumentKey, { at: Date.now(), promise });
  promise
    .then((v) => {
      if (!v) intradayCache.delete(instrumentKey);
    })
    .catch(() => intradayCache.delete(instrumentKey));
  return promise;
}
async function fetchIntradayCandles(token: string, instrumentKey: string): Promise<Candle[] | null> {
  const url = `${UPSTOX_INTRADAY_URL}/${encodeURIComponent(instrumentKey)}/1minute`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  const json: any = await upstoxJson(res, "price history");
  if (json.status !== "success" || !json.data || !json.data.candles) return null;
  const { candles, removed } = parseCandleRows(json.data.candles, `1-minute intraday ${instrumentKey}`);
  sortByTime(candles);
  return tagRemoved(candles, removed);
}

const HIST_INTRADAY_CACHE_TTL_SECONDS = 4 * 60 * 60;

// Prior-days history, PRE-BUCKETED.
//
// This used to cache the raw 1-minute candles for the last 20 days -- about
// 12,000 bars, 1.9 MB of JSON -- and every candle request (8 per Best Call
// tick in the cron, plus every chart poll from the app) re-read and re-parsed
// all of it, parsed a date on every bar, and re-bucketed the lot. Measured:
// ~20 ms of CPU per request, twice the free plan's entire 10 ms budget.
//
// Those past days never change. So they are fetched once, bucketed ONCE into
// every timeframe the app uses, and kept in isolate memory with a small KV copy
// (~230 KB) behind it; a request then only buckets today's minutes (~870 bars at
// most) and appends them. Measured: ~1.6 ms for all four cron timeframes of one
// symbol instead of ~80 ms, with output byte-identical to the old full
// re-bucketing (session-anchored buckets never span two days, so bucketing the
// days separately and joining them is exact).
//
// A failure degrades to null, and the caller falls back to today-only data,
// exactly as the old code did on an empty result.
export const PREBUCKETED_TFS = new Set([5, 15, 30, 60, 240]);
const HIST_BARS_MEM_TTL_MS = HIST_INTRADAY_CACHE_TTL_SECONDS * 1000;
const priorBarsMem = new Map<string, { at: number; bars: Record<string, Candle[]> }>();

async function fetchPriorMinutes(token: string, instrumentKey: string, toStr: string, fromStr: string): Promise<Candle[]> {
  const url = `${UPSTOX_HIST_URL}/${encodeURIComponent(instrumentKey)}/1minute/${toStr}/${fromStr}`;
  const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  const json: any = await upstoxJson(res, "prior-day price history");
  if (json.status !== "success" || !json.data || !json.data.candles) return [];
  const { candles, removed } = parseCandleRows(json.data.candles, `prior-day 1-minute history ${instrumentKey}`);
  sortByTime(candles);
  return tagRemoved(candles, removed);
}

/**
 * The days BEFORE today, already bucketed to `tfMinutes`. Null when the
 * timeframe is not pre-bucketed, or when history could not be loaded.
 */
export async function getPriorDayBars(env: Env, token: string, instrumentKey: string, days: number, tfMinutes: number): Promise<Candle[] | null> {
  if (!PREBUCKETED_TFS.has(tfMinutes)) return null;
  const to = new Date();
  to.setDate(to.getDate() - 1);
  const from = new Date();
  from.setDate(from.getDate() - days);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  const toStr = fmt(to);
  const cacheKey = `hist1m-bars:v1:${instrumentKey}:${toStr}:${days}`;

  const mem = priorBarsMem.get(cacheKey);
  if (mem && Date.now() - mem.at < HIST_BARS_MEM_TTL_MS) return mem.bars[tfMinutes] ?? null;

  const cached = await env.COMMODITY_KV.get(cacheKey);
  if (cached) {
    try {
      const bars = JSON.parse(cached) as Record<string, Candle[]>;
      priorBarsMem.set(cacheKey, { at: Date.now(), bars });
      return bars[tfMinutes] ?? null;
    } catch {
      // fall through and rebuild on a corrupt cache entry
    }
  }

  try {
    const minutes = await fetchPriorMinutes(token, instrumentKey, toStr, fmt(from));
    if (!minutes.length) return null;
    const bars: Record<string, Candle[]> = {};
    for (const tf of PREBUCKETED_TFS) bars[tf] = markRemovedRows(resampleCandles(minutes, tf), removedRows(minutes), periodOf.minutes(tf));
    priorBarsMem.set(cacheKey, { at: Date.now(), bars });
    await cachePut(env.COMMODITY_KV, cacheKey, JSON.stringify(bars), { expirationTtl: HIST_INTRADAY_CACHE_TTL_SECONDS });
    return bars[tfMinutes] ?? null;
  } catch {
    return null;
  }
}

/**
 * Raw prior-days 1-minute candles, for a timeframe that is not pre-bucketed.
 * Nothing in the app requests one today; kept so an unusual timeframe still
 * works exactly as before rather than silently losing its history.
 */
export async function getHistoricalIntradayCandles(env: Env, token: string, instrumentKey: string, days: number): Promise<Candle[]> {
  const to = new Date();
  to.setDate(to.getDate() - 1);
  const from = new Date();
  from.setDate(from.getDate() - days);
  const fmt = (d: Date) => d.toISOString().slice(0, 10);
  try {
    return await fetchPriorMinutes(token, instrumentKey, fmt(to), fmt(from));
  } catch {
    return [];
  }
}
