import type { RadarRecord } from "../utils/radar/lifecycle";
import type { MissedStore } from "../utils/missedMove/lifecycle";
import type { BestWxPayload } from "../utils/aiBest/weather";
import type { CardCall } from "../utils/tradeCardLog";
import type { MarketStatus, PriceCard, SignalCard, InstrumentSymbol, Candle, OptionsAnalytics, MarketDepthSnapshot, GlobalQuote, OvernightTrackerResponse, PortfolioTrade, KumarAiAnalyzeRequest, KumarAiAnalyzeResult, NewsTradeApiResponse, NewsFetchResponse, ExpiryAlert } from "../types";
import type { OiBuildupResponse } from "../utils/oiBuildup";
import type { WeekBar } from "../utils/seasonalCompare";
import type { WeatherRegion } from "../utils/weatherCompare";
import type { StorageWeek } from "../utils/storageCompare";
import type { WhyCommodity } from "../utils/whyTodaySummary";
import type { EiaScoreResult } from "../utils/newsScoring";
import type { MorningGapRecord } from "../utils/overnightGapEngine";
import type { TimeProfile, ClaimResult, ScheduledEvent, EventProfile } from "../utils/timeProfileEngine";
import type { PullbackResult } from "../utils/pullbackReversalEngine";

export interface AiBestFeedStatus {
  source: "UPSTOX" | "SHARED_CACHE" | "STALE_FALLBACK" | "UNAVAILABLE";
  contract: string | null;
  dataAt: number | null;
  checkedAt: number;
  lastAttemptAt: number | null;
  lastSuccessAt: number | null;
  lastError: string | null;
}

export interface AiBestBarsResponse {
  tradingSymbol?: string | null;
  candles?: Candle[];
  partial?: boolean;
  asOf?: number | null;
  feed?: AiBestFeedStatus | null;
  error?: string;
}

export interface EnergyDataResponse {
  available: boolean;
  crude: EiaScoreResult | null;
  ngStorage: EiaScoreResult | null;
  error?: string;
}

export interface NewsFeedResponse extends NewsFetchResponse {
  fetchedAt: string;
}

export interface GapStudyResponse {
  available: boolean;
  windowLabel: string;
  latest: { date: string; gapPct: number; open: number; prevClose: number; live: boolean } | null;
  global: { name: string; changePct: number | null } | null;
  sessions: MorningGapRecord[];
  error?: string;
}

// GPT News' macro backdrop (USD/INR, DXY, Gold, US 10Y). `spark` is a list of
// real daily closes, oldest first -- an empty list means that source failed,
// never a flat synthesized line.
export interface MacroQuote {
  symbol: string;
  name: string;
  short: string;
  unit: "usd" | "inr" | "index" | "pct";
  price: number | null;
  change: number | null;
  changePercent: number | null;
  spark: number[];
  asOf: string | null;
  error?: string;
}

export interface MacroMarketsResponse {
  quotes: MacroQuote[];
  fetchedAt: string;
}

// Price-Alerts. The heavy lifting happens on the worker (which imports the
// very same timeProfileEngine module), so the page receives finished statistics
// rather than ~1,200 raw half-hour bars over a mobile connection.
export interface TimeProfileResponse {
  available: boolean;
  symbol: InstrumentSymbol;
  tradingSymbol: string | null;
  profile: TimeProfile | null;
  claims: ClaimResult[];
  events: ScheduledEvent[];
  eventProfiles: EventProfile[];
  sessionsAnalyzed: number;
  firstDate: string | null;
  lastDate: string | null;
  contractNote: string;
  computedAt: string;
  error?: string;
}

export interface WhyTodayResponse {
  crude: WhyCommodity;
  naturalGas: WhyCommodity;
  newsAvailable: boolean;
  fetchedAt: string;
}
import type { TradeLogEntry } from "../store/appStore";

// The owner's app access key, typed into Settings once and kept in THIS
// device's storage only. The storage key contains "secret" on purpose: the
// backup exporter strips any key that looks like a credential, so it can
// never end up in a backup file that gets emailed or synced.
export const ACCESS_KEY_STORAGE = "kumar-signals-access-secret";

export function readAccessKey(): string | null {
  try {
    const v = localStorage.getItem(ACCESS_KEY_STORAGE);
    return v && v.trim() ? v.trim() : null;
  } catch {
    return null;
  }
}

export function saveAccessKey(key: string | null): void {
  try {
    if (key && key.trim()) localStorage.setItem(ACCESS_KEY_STORAGE, key.trim());
    else localStorage.removeItem(ACCESS_KEY_STORAGE);
  } catch {
    // Storage blocked (private mode). The key simply is not remembered.
  }
}

/** Sent on every request: harmless on open routes, and it exempts the owner from the rate limit. */
function authHeaders(): Record<string, string> {
  const key = readAccessKey();
  return key ? { "X-App-Key": key } : {};
}

async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(`/api${path}`, { headers: authHeaders() });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

async function sendJSON<T>(path: string, method: "POST" | "PATCH" | "DELETE", data?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: data !== undefined ? { ...authHeaders(), "Content-Type": "application/json" } : authHeaders(),
    body: data !== undefined ? JSON.stringify(data) : undefined,
  });
  if (!res.ok) {
    const body = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(body.error || `Request failed: ${res.status}`);
  }
  return res.json();
}

/** One archived call: a page's trade-log entry, or a Trade Card call (src/ledger.ts). */
export type LedgerRow = { k: string; id: string; kind: "log"; at: number; e: TradeLogEntry } | { k: string; id: string; kind: "card"; at: number; e: CardCall };
export interface LedgerResponse {
  /** When the ledger started keeping calls (ms), null before its first run. */
  since: number | null;
  rows: LedgerRow[];
}

/** GET /api/radar, one market (src/radarCron.ts RadarStore). */
export interface RadarStoreJson {
  sym: "CRUDEOIL" | "NATURALGAS";
  contract: string | null;
  updatedAt: number;
  asOf: number | null;
  records: RadarRecord[];
}

export const api = {
  marketStatus: () => getJSON<MarketStatus>("/market-status"),
  authStatus: () => getJSON<{ keyConfigured: boolean; keyAccepted: boolean }>("/auth-status"),
  prices: () => getJSON<PriceCard[]>("/prices"),
  signals: () => getJSON<SignalCard[]>("/signals"),
  signal: (symbol: InstrumentSymbol) => getJSON<SignalCard>(`/signals/${symbol}`),
  scan: (symbol: InstrumentSymbol, tf: string) =>
    getJSON<SignalCard & { timeframe: string }>(`/scan?symbol=${symbol}&tf=${tf}`),
  candles: (symbol: InstrumentSymbol, tf: string) =>
    getJSON<{ tradingSymbol: string; timeframe: string; candles: Candle[] }>(`/candles?symbol=${symbol}&tf=${tf}`),
  optionsAnalytics: (symbol: InstrumentSymbol, pinnedStrikes: number[] = []) =>
    getJSON<OptionsAnalytics>(`/options/${symbol}${pinnedStrikes.length ? `?strikes=${pinnedStrikes.join(",")}` : ""}`),
  depth: (symbol: InstrumentSymbol) => getJSON<MarketDepthSnapshot>(`/depth/${symbol}`),
  oiBuildup: (symbol: InstrumentSymbol) => getJSON<OiBuildupResponse>(`/oi-buildup?symbol=${symbol}`),
  newsTrade: () => getJSON<NewsTradeApiResponse>("/news-trade"),
  // AI Flash's feed. Deliberately the lighter /news route rather than
  // /news-trade -- the flash page needs only headlines, not the EIA and
  // economic-calendar payloads, and it polls far more often than that page.
  newsFeed: () => getJSON<NewsFeedResponse>("/news"),
  tradeCardLog: () => getJSON<Partial<Record<"CRUDEOIL" | "NATURALGAS", CardCall[]>>>("/trade-card/log"),
  /** The permanent call ledger: every call any page made, exactly as it closed. */
  ledger: (months = 4) => getJSON<LedgerResponse>(`/ledger?months=${months}`),
  /** Opportunity Radar: each market's recorded setups with their state changes (observations, not calls). */
  radar: () => getJSON<Record<"CRUDEOIL" | "NATURALGAS", RadarStoreJson | null>>("/radar"),
  /** Missed-move engine: each market's paper records (observations recorded by the server, never calls). */
  missedMove: () => getJSON<Record<"CRUDEOIL" | "NATURALGAS", MissedStore | null>>("/missed-move"),
  /** AI-BEST's light 1-minute feed: the previous session and today, or only the minutes since `since`. */
  aiBestBars: (symbol: "CRUDEOIL" | "NATURALGAS", since?: number) =>
    getJSON<AiBestBarsResponse>(`/ai-best/bars?symbol=${symbol}${since ? `&since=${since}` : ""}`),
  /** AI-BEST: stored GFS / ECMWF degree-day snapshots (US gas basket). */
  aiBestWeather: () => getJSON<BestWxPayload>("/ai-best/weather"),
  /** AI-BEST: lot sizes from the exchange's instrument list. */
  aiBestContracts: () => getJSON<{ lots: Record<string, number | null>; source: string; fetchedAt: string; error?: string }>("/ai-best/contracts"),
  scanNewsNow: () => sendJSON<NewsFeedResponse>("/news/refresh", "POST"),
  globalMarkets: () => getJSON<GlobalQuote[]>("/global-markets"),
  overnightTracker: () => getJSON<OvernightTrackerResponse>("/overnight-tracker"),
  ngStorage: () => getJSON<{ source: string; weeks: StorageWeek[]; fetchedAt: string; error?: string }>("/ng-storage"),
  weather: () => getJSON<{ asOf: string; source: string; regions: WeatherRegion[]; fetchedAt: string; error?: string }>("/weather"),
  seasonal: (symbol: InstrumentSymbol) =>
    getJSON<{ symbol: string; source: string; unit: string; weeks: WeekBar[]; months?: WeekBar[]; fetchedAt: string; error?: string }>(`/seasonal?symbol=${symbol}`),
  macroMarkets: () => getJSON<MacroMarketsResponse>("/macro-markets"),
  expiryAlerts: () => getJSON<{ alerts: ExpiryAlert[] }>("/expiry-alerts"),
  whyToday: () => getJSON<WhyTodayResponse>("/why-today"),
  energy: () => getJSON<EnergyDataResponse>("/energy"),
  gapStudy: (symbol: InstrumentSymbol) => getJSON<GapStudyResponse>(`/gap-study?symbol=${symbol}`),
  timeProfile: (symbol: InstrumentSymbol) => getJSON<TimeProfileResponse>(`/time-profile?symbol=${symbol}`),
  // One shared read of the central Pullback/Reversal engine. Computed on the
  // Worker so the six main tabs share a single request instead of each fetching
  // four timeframes of candles for themselves.
  pullback: (symbol: InstrumentSymbol) => getJSON<PullbackResult>(`/pullback?symbol=${symbol}`),
  // Raw 30-minute history for the AI Backtest Lab, which runs the backtest in
  // the browser -- a Worker invocation gets 10ms of CPU and the run needs
  // seconds. Server-side this is the same KV-cached series the gap study uses.
  history30m: (symbol: InstrumentSymbol) =>
    getJSON<{ symbol: InstrumentSymbol; tradingSymbol: string | null; candles: Candle[]; error?: string }>(`/history-30m?symbol=${symbol}`),
  /** 20 days of finished 5-minute candles (also while MCX is shut), for the Ai20-20 record. */
  history5m: (symbol: InstrumentSymbol) => getJSON<{ tradingSymbol?: string; candles?: Candle[]; error?: string }>(`/history-5m?symbol=${symbol}`),
  portfolio: () => getJSON<PortfolioTrade[]>("/portfolio"),
  createTrade: (trade: Partial<PortfolioTrade>) => sendJSON<PortfolioTrade>("/portfolio", "POST", trade),
  updateTrade: (id: string, patch: Partial<PortfolioTrade>) => sendJSON<PortfolioTrade>(`/portfolio/${id}`, "PATCH", patch),
  deleteTrade: (id: string) => sendJSON<{ ok: true }>(`/portfolio/${id}`, "DELETE"),
  kumarAiAnalyze: (payload: KumarAiAnalyzeRequest) => sendJSON<KumarAiAnalyzeResult>("/kumar-ai/analyze", "POST", payload),
  getNtfyTopic: () => getJSON<{ topic: string | null; tokenSet?: boolean }>("/notify/topic"),
  saveNtfyTopic: (topic: string) => sendJSON<{ ok: true; topic: string }>("/notify/topic", "POST", { topic }),
  deleteNtfyTopic: () => sendJSON<{ ok: true }>("/notify/topic", "DELETE"),
  sendTestNotification: () => sendJSON<{ ok: true }>("/notify/test", "POST"),
  checkNotificationsNow: () => sendJSON<{ ok: true }>("/notify/check-now", "POST"),
  sendTestMatched: () => sendJSON<{ ok: true }>("/notify/test?kind=matched", "POST"),
  sendTestAlert: (kind: "card" | "event" | "quick" | "twenty") => sendJSON<{ ok: true }>(`/notify/test?kind=${kind}`, "POST"),
  checkMatchedNow: () => sendJSON<{ report: string[] }>("/notify/check-matched", "POST"),
  getTradeLogs: () => getJSON<Record<string, TradeLogEntry[]>>("/trade-logs"),
  saveTradeLogs: (logs: Record<string, TradeLogEntry[]>) => saveTradeLogsInChunks(logs),
};

// A save is sent in pieces of about this size, one after another. Merging a
// whole history (over 1 MB) in one request is more CPU than the Worker's
// free plan allows per request; each piece is merged on its own, and merging
// the same data twice is harmless, so a retry after a partial failure is safe.
const TRADE_LOG_CHUNK_BYTES = 120_000;

async function saveTradeLogsInChunks(logs: Record<string, TradeLogEntry[]>): Promise<{ ok: true }> {
  let chunk: Record<string, TradeLogEntry[]> = {};
  let size = 0;
  const send = async () => {
    if (Object.keys(chunk).length) await sendJSON<{ ok: true }>("/trade-logs", "POST", chunk);
    chunk = {};
    size = 0;
  };
  for (const [key, list] of Object.entries(logs)) {
    const bytes = JSON.stringify(list).length;
    if (size > 0 && size + bytes > TRADE_LOG_CHUNK_BYTES) await send();
    chunk[key] = list;
    size += bytes;
  }
  await send();
  return { ok: true };
}
