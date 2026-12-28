import type { ScoredNewsArticle, EiaScoreResult, NewsEvent, AffectedMarket } from "../utils/newsScoring";

export type InstrumentSymbol = "CRUDEOIL" | "NATURALGAS" | "GOLD" | "SILVER";

export type Direction = "bullish" | "bearish" | "neutral";
export type OptionSide = "CE" | "PE";

export interface Candle {
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  oi?: number;
  /** Present ONLY on a bar built without some Upstox rows the server excluded as malformed (src/candleRows.ts):
   *  how many, of which kind, and the first / last excluded minute. Clean bars never carry it. */
  rowCheck?: RowCheck;
}

/** Upstox rows the server excluded from a bar, by kind (never repaired, never filled in). */
export interface RowCheck {
  /** No readable time, or a price that is not a number. */
  missing: number;
  /** An impossible candle (high/low do not contain open/close), or a volume / OI that is not a count. */
  invalid: number;
  /** A minute sent more than once with DIFFERENT values: every copy excluded. */
  repeated: number;
  /** Earliest and latest excluded minute (epoch ms) marked on this bar. */
  first: number;
  last: number;
}

export interface MarketStatus {
  isOpen: boolean;
  timeLabel: string;
  mcxStatus: string;
}

export interface PriceCard {
  symbol: InstrumentSymbol;
  tradingSymbol: string;
  ltp: number;
  change: number;
  changePercent: number;
  volume: number | null;
  oi: number | null;
  high: number | null;
  low: number | null;
  lastUpdated: string;
}

export interface TradeSignal {
  action: string; // e.g. "BUY 6500 CE" or "NO TRADE"
  optSide?: OptionSide;
  strike?: number;
  premiumEntry?: number;
  premiumTarget?: number;
  premiumStop?: number;
  confidence?: string;
  pcr?: number | null;
  note: string;
}

export interface PatternSignal {
  pattern: string;
  direction: Direction;
  entry: number | string;
  stop: number | string;
  target: number | string;
  reliability: number | null;
  note: string;
  /** Bars since the pattern's final swing. Absent on "No Clear Pattern". */
  barsSinceFormed?: number;
  /** Other patterns that also qualified, best first. */
  alternatives?: PatternSignal[];
}

export interface SignalCard {
  symbol: InstrumentSymbol;
  tradingSymbol: string;
  expiry: string;
  currentPrice: number;
  lastDate: string;
  pattern: PatternSignal;
  trade: TradeSignal;
  error?: string;
}

export interface Greeks {
  delta?: number;
  gamma?: number;
  theta?: number;
  vega?: number;
  rho?: number;
}

export interface OptionLeg extends Greeks {
  ltp: number | null;
  oi: number | null;
  iv: number | null;
  volume: number | null;
  change: number | null;
  changePercent: number | null;
  /** Best bid and ask from the exchange's order book (absent on older data or when the book is empty). */
  bid?: number | null;
  ask?: number | null;
}

export interface OptionRowAnalytics {
  strike: number;
  call: OptionLeg;
  put: OptionLeg;
}

export interface OptionsAnalytics {
  symbol: InstrumentSymbol;
  tradingSymbol: string;
  expiry: string;
  spot: number;
  atmStrike: number | null;
  pcr: number | null;
  bias: Direction;
  support: number | null;
  resistance: number | null;
  maxPain: number | null;
  rows: OptionRowAnalytics[];
  error?: string;
}

export interface ExpiryAlert {
  symbol: "CRUDEOIL" | "NATURALGAS";
  displayName: string;
  expiry: string;
  daysLeft: number;
  message: string;
}

export interface DepthLevel {
  price: number;
  quantity: number;
  orders: number;
}

export interface MarketDepthSnapshot {
  tradingSymbol: string;
  bestBid: number | null;
  bestAsk: number | null;
  buyDepth: DepthLevel[];
  sellDepth: DepthLevel[];
  totalBuyQuantity: number;
  totalSellQuantity: number;
  volume: number | null;
  averagePrice: number | null;
  asOf: string;
  error?: string;
}

// News Based Trade AI's wire format -- ScoredNewsArticle/EiaScoreResult are
// imported straight from the same pure module worker.ts uses to build this
// exact response, so the frontend's expected shape can never silently drift
// from what the backend actually sends.
export interface NewsFetchResponse {
  available: boolean;
  articles: ScoredNewsArticle[];
  events: NewsEvent[];
  sourceStatus: { source: string; ok: boolean; count: number; error?: string }[];
  /** When the Worker's Cron last rebuilt the feed payload. */
  builtAt?: string;
  /** How the last scan went (automatic every 5 min, or "Scan now"). */
  lastScan?: { at: string; ok: boolean; trigger: "auto" | "manual"; sourcesOk: number; sourcesTotal: number; articles: number; ms: number; error?: string };
  error?: string;
}

export interface EiaFetchResponse {
  available: boolean;
  crude: EiaScoreResult | null;
  ngStorage: EiaScoreResult | null;
  error?: string;
}

export interface EconCalendarEvent {
  name: string;
  date: string;
  actual: number | null;
  previous: number | null;
  affects: AffectedMarket;
  impact: "HIGH" | "MEDIUM" | "LOW";
}

export interface CalendarFetchResponse {
  available: boolean;
  events: EconCalendarEvent[];
  error?: string;
}

export interface MarketStatus {
  isOpen: boolean;
  session: "OPEN" | "CLOSED" | "PRE_OPEN";
  timeLabel: string;
  mcxStatus: string;
}

export interface NewsTradeApiResponse {
  news: NewsFetchResponse;
  eia: EiaFetchResponse;
  calendar: CalendarFetchResponse;
  marketStatus: MarketStatus;
  fetchedAt: string;
}

export interface IndicatorSnapshot {
  ema9: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi14: number | null;
  macd: { line: number; signal: number; histogram: number } | null;
  vwap: number | null;
  atr14: number | null;
  adx14: number | null;
  superTrend: { value: number; direction: Direction } | null;
  bollinger: { upper: number; middle: number; lower: number } | null;
  pivots: { pivot: number; r1: number; r2: number; r3: number; s1: number; s2: number; s3: number } | null;
  trendDirection: Direction;
  momentumScore: number | null;
}

export interface PortfolioTrade {
  id: string;
  symbol: InstrumentSymbol;
  optSide?: OptionSide;
  strike?: number;
  entryPrice: number;
  exitPrice?: number;
  quantity: number;
  lotSize: number;
  stopLoss?: number;
  target?: number;
  entryDate: string;
  exitDate?: string;
  status: "OPEN" | "CLOSED";
  pnl?: number;
  notes?: string;
  mistakes?: string;
  lessons?: string;
  emotion?: string;
  source?: "manual" | "master-ai" | "signal";
}

/**
 * How far WTI / Brent / Henry Hub have moved SINCE MCX SHUT.
 *
 * Distinct from GlobalQuote.changePercent, which Yahoo measures from the
 * previous US session close -- a different and usually longer window that
 * partly covers ground MCX had already priced in before its own close.
 */
export interface OvernightMove {
  symbol: string;
  name: string;
  tracksMCX: string;
  /** The price recorded when MCX closed. Null until the first snapshot exists. */
  anchorPrice: number | null;
  price: number | null;
  /** Move since MCX closed. Null when there is no anchor to measure from. */
  changePct: number | null;
  /** Yahoo's own day change, over its own window. Labelled as such on screen. */
  dayChangePct: number | null;
  error?: string;
}

export interface OvernightTrackerResponse {
  anchor: { takenAt: string; istDate: string } | null;
  moves: OvernightMove[];
  marketStatus: MarketStatus;
}

export interface GlobalQuote {
  symbol: string;
  name: string;
  tracksMCX: string;
  price: number | null;
  change: number | null;
  changePercent: number | null;
  currency: string | null;
  marketState: string | null;
  asOf: string | null;
  error?: string;
}

// Kumar AI page: the entry/stop/target/decision/confidence numbers below are
// ALWAYS computed by this app's own deterministic rule-based engine before
// being sent to the backend -- the Workers AI model is only asked to explain
// them (reasoning/bullish-bearish factors/risk factors), never to invent or
// change them.
export interface KumarAiIndicatorSnapshot {
  ema9: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  rsi14: number | null;
  macd: { line: number; signal: number; histogram: number } | null;
  vwap: number | null;
  atr14: number | null;
  adx14: number | null;
  bollinger: { upper: number; middle: number; lower: number } | null;
  superTrend: { value: number; direction: string } | null;
  volumeRatio: number | null;
}

export interface KumarAiAnalyzeRequest {
  symbol: string;
  timeframeLabel: string;
  decision: string;
  bias: string;
  optSide: string | null;
  entry: number;
  stop: number;
  targets: [number, number, number];
  rr: number | null;
  confidencePct: number | null;
  indicators: KumarAiIndicatorSnapshot;
  structureLabel: string | null;
  patternLabel: string | null;
  supportResistanceNote: string | null;
  reasons: string[];
}

export interface KumarAiAnalyzeResult {
  reasoning: string;
  bullishReasons: string[];
  bearishReasons: string[];
  riskFactors: string[];
  expectedMovement: string;
  holdingDuration: string;
  bestTimeframeNote: string;
  error?: string;
}
