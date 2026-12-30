// AI-BEST server side -- three small read endpoints and one cron job, nothing shared with Ai Happy.
//
// GET /api/ai-best/bars?symbol=CRUDEOIL[&since=ms]  1-minute futures candles: the previous session (warm-up) and
//   today. /api/candles?tf=1 would rebuild 20 days of minutes (~1.9 MB, an Upstox call) on every poll, so this
//   keeps its own cut: the previous session is cached in KV once a day, today's minutes come from the worker's
//   shared 8-second intraday cache, and a poll with `since` returns only the newest minutes (no Upstox call).
// GET /api/ai-best/weather  stored snapshots of two forecast models (GFS and ECMWF IFS from Open-Meteo, no key):
//   gas-weighted heating / cooling degree days per day for big US gas-consuming cities (an approximation of where
//   demand is, not an official index). The WARM cron adds a snapshot every 3 hours; the last 16 are kept, so the
//   app can measure what each new run added or removed.
// GET /api/ai-best/contracts  lot sizes from the exchange's instrument list (Upstox search) for CRUDEOIL,
//   CRUDEOILM, NATURALGAS, NATGASMINI, cached a day. A value outside a sane range is dropped, never guessed.

import { cachePut, type Candle, type Env, UPSTOX_SEARCH_URL, upstoxJson } from "./env";
import { getIntradayFeedStatus, intradayTime } from "./intradayTime";
import { getHistoricalIntradayCandles, getIntradayCandles, getNearestFuture, mainContractError } from "./upstox";
import { markRemovedRows, periodOf, removedRows } from "./candleRows";
import { degreeDays, parseOpenMeteo } from "./weather";

const IST_MS = 5.5 * 3600_000;
const istDate = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 10);

// ---- 1-minute candles -------------------------------------------------------------------------------------------

const prevMem = new Map<string, { at: number; candles: Candle[] }>();

/** The last full session before today (1-minute), cached in KV for the day. */
async function previousSession(env: Env, token: string, key: string, now: number): Promise<Candle[]> {
  const kvKey = `aibest:prev1m:v1:${key}:${istDate(now)}`;
  const mem = prevMem.get(kvKey);
  if (mem) return mem.candles;
  const raw = await env.COMMODITY_KV.get(kvKey).catch(() => null);
  if (raw) {
    try {
      const candles = JSON.parse(raw) as Candle[];
      prevMem.set(kvKey, { at: now, candles });
      return candles;
    } catch {
      // corrupt entry -- rebuild below
    }
  }
  // Excluded Upstox rows are marked on the minutes BEFORE the slice and the cache, so the stored copy keeps them.
  const fetched = await getHistoricalIntradayCandles(env, token, key, 5);
  const minutes = markRemovedRows(fetched, removedRows(fetched), periodOf.minutes(1));
  const today = istDate(now);
  const before = minutes.filter((c) => istDate(Date.parse(c.date)) < today);
  const lastDay = before.length ? istDate(Date.parse(before[before.length - 1].date)) : null;
  const candles = lastDay ? before.filter((c) => istDate(Date.parse(c.date)) === lastDay) : [];
  if (candles.length) {
    if (prevMem.size > 8) prevMem.clear();
    prevMem.set(kvKey, { at: now, candles });
    await cachePut(env.COMMODITY_KV, kvKey, JSON.stringify(candles), { expirationTtl: 20 * 3600 });
  }
  return candles;
}

export async function computeAiBestBars(env: Env, token: string, symbol: "CRUDEOIL" | "NATURALGAS", since: number | null, now = Date.now()) {
  const fut = await getNearestFuture(token, symbol);
  if (!fut) return { error: mainContractError(symbol), tradingSymbol: null, candles: [], partial: since !== null, asOf: null, feed: null };

  let raw: Candle[] | null = null;
  let requestError: string | null = null;
  try {
    raw = await getIntradayCandles(token, fut.instrument_key);
  } catch (e) {
    requestError = String((e as Error)?.message ?? e).slice(0, 220);
  }

  const asOf = intradayTime(raw);
  const remembered = getIntradayFeedStatus(fut.instrument_key);
  const feed = {
    source: remembered?.source ?? (raw ? "UPSTOX" as const : "UNAVAILABLE" as const),
    contract: fut.trading_symbol,
    dataAt: remembered?.dataAt ?? asOf,
    checkedAt: remembered?.checkedAt ?? now,
    lastAttemptAt: remembered?.lastAttemptAt ?? now,
    lastSuccessAt: remembered?.lastSuccessAt ?? asOf,
    lastError: requestError ?? remembered?.lastError ?? (raw ? null : "No one-minute candles were returned by Upstox."),
  };

  // A failed refresh may still return the last shared cache. Keep its original data time and
  // explicitly label the fallback; the browser's 3-minute freshness gate must still block calls.
  if (!raw || requestError) {
    return {
      tradingSymbol: fut.trading_symbol,
      candles: [],
      partial: since !== null,
      asOf,
      feed,
      error: feed.lastError ?? "AI-BEST one-minute feed unavailable.",
    };
  }

  // Each excluded Upstox row marks the next minute of the same day (Candle.rowCheck): AI-BEST's own rule reads the
  // marks (frontend/src/utils/aiBestV2/reliability.ts). Clean minutes are passed on unchanged.
  const today = markRemovedRows(raw, removedRows(raw), periodOf.minutes(1));
  if (since !== null) return { tradingSymbol: fut.trading_symbol, candles: today.filter((c) => Date.parse(c.date) >= since), partial: true, asOf, feed };
  const prev = await previousSession(env, token, fut.instrument_key, now).catch(() => [] as Candle[]);
  const start = today.length ? Date.parse(today[0].date) : Infinity;
  return { tradingSymbol: fut.trading_symbol, candles: [...prev.filter((c) => Date.parse(c.date) < start), ...today], partial: false, asOf, feed };
}
// ---- Weather-model snapshots ------------------------------------------------------------------------------------

const BASKET = [
  { name: "Chicago", lat: 41.88, lon: -87.63, weight: 0.2 },
  { name: "New York", lat: 40.71, lon: -74.01, weight: 0.2 },
  { name: "Detroit", lat: 42.33, lon: -83.05, weight: 0.1 },
  { name: "Philadelphia", lat: 39.95, lon: -75.17, weight: 0.1 },
  { name: "Boston", lat: 42.36, lon: -71.06, weight: 0.08 },
  { name: "Minneapolis", lat: 44.98, lon: -93.27, weight: 0.08 },
  { name: "Dallas", lat: 32.78, lon: -96.8, weight: 0.09 },
  { name: "Houston", lat: 29.76, lon: -95.37, weight: 0.08 },
  { name: "Atlanta", lat: 33.75, lon: -84.39, weight: 0.07 },
];
const MODELS = { gfs: { id: "gfs_seamless", days: 16 }, ecmwf: { id: "ecmwf_ifs025", days: 15 } } as const;
const WX_KEY = "aibest:wx:v1";
const WX_EVERY_MS = 3 * 3600_000;
const WX_KEEP = 16;

interface WxDay {
  date: string;
  hdd: number;
  cdd: number;
}
interface WxSnapshot {
  at: number;
  models: Partial<Record<keyof typeof MODELS, WxDay[]>>;
}
interface WxStore {
  snapshots: WxSnapshot[];
  error?: string;
}

const r1 = (n: number) => Math.round(n * 10) / 10;

async function fetchModel(model: keyof typeof MODELS): Promise<WxDay[]> {
  const m = MODELS[model];
  const usp = new URLSearchParams({
    latitude: BASKET.map((c) => c.lat).join(","),
    longitude: BASKET.map((c) => c.lon).join(","),
    daily: "temperature_2m_max,temperature_2m_min",
    forecast_days: String(m.days),
    models: m.id,
    timezone: "America/New_York",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${usp.toString()}`, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Open-Meteo ${m.id}: HTTP ${res.status}`);
  const cities = parseOpenMeteo(await res.json());
  const dates = [...(cities[0]?.keys() ?? [])];
  const out: WxDay[] = [];
  for (const date of dates) {
    let w = 0;
    let hdd = 0;
    let cdd = 0;
    BASKET.forEach((c, i) => {
      const v = cities[i]?.get(date);
      if (!v) return;
      const dd = degreeDays((v.max + v.min) / 2);
      w += c.weight;
      hdd += c.weight * dd.hdd;
      cdd += c.weight * dd.cdd;
    });
    // A day with under 80% of the basket's weight is dropped, never filled in.
    if (w >= 0.8) out.push({ date, hdd: r1(hdd / w), cdd: r1(cdd / w) });
  }
  return out;
}

async function readWx(env: Env): Promise<WxStore> {
  const raw = await env.COMMODITY_KV.get(WX_KEY).catch(() => null);
  if (!raw) return { snapshots: [] };
  try {
    return JSON.parse(raw) as WxStore;
  } catch {
    return { snapshots: [] };
  }
}

/** WARM cron: a new snapshot when the last is 3+ hours old. A failed model is left out of that snapshot. */
export async function refreshAiBestWeather(env: Env, now = Date.now()): Promise<void> {
  const store = await readWx(env);
  const last = store.snapshots[store.snapshots.length - 1];
  if (last && now - last.at < WX_EVERY_MS) return;
  const errors: string[] = [];
  const models: WxSnapshot["models"] = {};
  for (const m of Object.keys(MODELS) as (keyof typeof MODELS)[]) {
    try {
      const days = await fetchModel(m);
      if (days.length >= 10) models[m] = days;
      else errors.push(`${MODELS[m].id}: only ${days.length} days`);
    } catch (e) {
      errors.push(String((e as Error)?.message ?? e).slice(0, 120));
    }
  }
  const next: WxStore = Object.keys(models).length ? { snapshots: [...store.snapshots, { at: now, models }].slice(-WX_KEEP), error: errors.length ? errors.join("; ") : undefined } : { ...store, error: errors.join("; ") || "no model returned data" };
  await cachePut(env.COMMODITY_KV, WX_KEY, JSON.stringify(next));
}

export async function computeAiBestWeather(env: Env) {
  const store = await readWx(env);
  return { snapshots: store.snapshots, basket: BASKET.map((c) => `${c.name} ${Math.round(c.weight * 100)}%`).join(", "), source: "Open-Meteo: NOAA GFS (gfs_seamless) and ECMWF IFS 0.25° forecasts, °F degree days base 65", error: store.error };
}

// ---- Lot sizes ------------------------------------------------------------------------------------------------------

const CONTRACTS = { CRUDEOIL: [10, 1000], CRUDEOILM: [1, 100], NATURALGAS: [100, 5000], NATGASMINI: [10, 1000] } as const;
type Contract = keyof typeof CONTRACTS;
const LOT_KEY = "aibest:contracts:v1";

async function lotOf(token: string, sym: Contract): Promise<number | null> {
  const usp = new URLSearchParams({ query: sym, exchanges: "MCX", instrument_types: "FUT", records: "10" });
  const res = await fetch(`${UPSTOX_SEARCH_URL}?${usp.toString()}`, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
  const json: any = await upstoxJson(res, "the instrument list");
  const rows: any[] = json?.status === "success" && Array.isArray(json.data) ? json.data : [];
  const mine = rows.filter((r) => String(r.underlying_symbol ?? r.asset_symbol ?? "").toUpperCase() === sym || new RegExp(`^${sym}\\s`).test(String(r.trading_symbol ?? "")));
  const [lo, hi] = CONTRACTS[sym];
  for (const r of mine) {
    const lot = Number(r.lot_size);
    const mult = Number(r.qty_multiplier) || 1;
    for (const v of [lot * mult, lot]) if (Number.isFinite(v) && v >= lo && v <= hi) return v;
  }
  return null;
}

export async function computeAiBestContracts(env: Env, token: string) {
  const raw = await env.COMMODITY_KV.get(LOT_KEY).catch(() => null);
  if (raw) {
    try {
      return JSON.parse(raw);
    } catch {
      // rebuild
    }
  }
  const lots: Record<string, number | null> = {};
  for (const sym of Object.keys(CONTRACTS) as Contract[]) lots[sym] = await lotOf(token, sym).catch(() => null);
  const out = { lots, source: "exchange instrument list (Upstox search)", fetchedAt: new Date().toISOString() };
  if (Object.values(lots).some((v) => v !== null)) await cachePut(env.COMMODITY_KV, LOT_KEY, JSON.stringify(out), { expirationTtl: 24 * 3600 });
  return out;
}
