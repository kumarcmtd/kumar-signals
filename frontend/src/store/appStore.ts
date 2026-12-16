import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { InstrumentSymbol, Direction } from "../types";
import type { StrategyTier } from "../utils/strategyVerification";
// TradeLogEntry/TradeLogStatus now live in the pure, React-free tradeLogCore
// module so the Cloudflare Worker's Cron can share the exact same shape and
// advance/close logic. Re-exported here so every existing
// `import { type TradeLogEntry } from "../store/appStore"` keeps working.
export type { TradeLogStatus, TradeLogEntry } from "../utils/tradeLogCore";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import type { GuardPosition } from "../utils/capitalGuard";

export type Timeframe = "5" | "15" | "30" | "1D";

interface RiskSettings {
  capital: number;
  riskPercent: number; // max loss per trade, % of capital
  dailyLossPercent: number; // stop trading for the day past this, % of capital
}

// One line per fired alert, newest first. The engine that produces these
// (useAlertEngine) never invents a signal -- every entry mirrors a decision
// the corresponding page (AI-Test V2/Pro, AI Elite, or Kimi AI) is already
// showing live, just surfaced app-wide instead of only on that one page.
export type AlertSource = "Timeframe" | "Elite" | "Kimi" | "BestCall" | "Twenty20" | "Happy";

export interface AlertEntry {
  id: string;
  createdAt: number;
  source: AlertSource;
  symbol: InstrumentSymbol;
  tfLabel: string;
  title: string;
  detail: string;
  read: boolean;
  // Explicit bearish flag set from the real decision/direction at creation
  // time -- older, already-persisted alerts predate this field and fall
  // back to text-sniffing the title (see Alerts.tsx) since label wording
  // isn't guaranteed to contain "sell" anymore.
  bearish?: boolean;
}

export interface AlertSettings {
  enabled: boolean;
  browserNotifications: boolean;
  soundEnabled: boolean;
  /** 0-100; missing on settings saved before the slider existed (read as 80). */
  soundVolume?: number;
  /** Seconds the alarm sounds; missing on older settings (read as 5). */
  soundSeconds?: number;
  /** "tone" (the owner's ringtone) or "siren"; missing on older settings (read as "tone"). */
  soundTone?: "tone" | "siren";
  /** Hold the screen awake while the app is open, so alerts keep running. */
  keepScreenOn?: boolean;
  // "strong" only fires on STRONG BUY/STRONG SELL (Timeframe/Elite) or a
  // tradeable BUY/STRONG BUY Kimi setup -- "all" also includes the weaker
  // BUY/WATCH BUY/SELL tiers, which is noisier but catches earlier signals.
  minTier: "strong" | "all";
  // twenty20 was added after the others and is the one most people actually
  // want, so it defaults ON and everything else defaults OFF. Settings saved
  // before it existed have no `twenty20` key at all, which would read as
  // undefined/false -- the store's rehydrate step fills it in rather than
  // leaving the alert he asked for silently switched off.
  // happy: missing on settings saved before Ai Happy existed -- counts as on.
  sources: { timeframe: boolean; elite: boolean; kimi: boolean; bestCall: boolean; twenty20: boolean; happy?: boolean };
}

const MAX_ALERTS = 200;

// AI SuperTrend Pro's own trade log. Kept separate from TradeLogEntry/
// tradeLogs above rather than reusing that shape: every other engine in this
// app trades OPTION PREMIUM off a strike (strike/optSide/3 targets),
// SuperTrend Pro trades the raw underlying/futures price directly with 5
// ATR-based targets -- a genuinely different shape, not a variant of the
// same one. Keyed by "<symbol>-<timeframe>", same rolling-history
// convention as tradeLogs.
export type SuperTrendLogStatus = "running" | "sl_hit" | "target5_hit" | "stopped_trailing";

export interface SuperTrendLogEntry {
  id: string;
  symbol: InstrumentSymbol;
  timeframe: string;
  direction: Direction;
  entry: number;
  stop: number;
  targets: [number, number, number, number, number];
  targetsHit: [boolean, boolean, boolean, boolean, boolean];
  confidence: number;
  status: SuperTrendLogStatus;
  closed: boolean;
  openedAt: number;
  closedAt: number | null;
  // The option leg this futures setup is actually traded through: the ATM CE
  // for a bullish trend, the ATM PE for a bearish one. Recorded at open from
  // the live chain, with optHighWaterMark tracking the highest premium seen
  // since -- that peak is what lets the profit-milestone ticks survive a
  // later stop-out, the same way TradeLogEntry.highWaterMark does elsewhere.
  // All optional: entries logged before this existed, or opened while the
  // option chain was unreachable, simply carry no option leg and the
  // milestone card stays hidden rather than guessing one.
  optStrike?: number;
  optSide?: "CE" | "PE";
  optEntry?: number;
  optHighWaterMark?: number;
  // The call's audit grade FROZEN at the moment it was given. Kept rather than
  // recomputed so the card can show whether the call has weakened since -- a
  // grade that silently re-rates itself would quietly rewrite its own history.
  auditScore?: number;
  auditGrade?: string;
}

const MAX_SUPERTREND_HISTORY = 100;

// AI Verify Pro's own "self-learning" track record -- track-only, never
// auto-adjusts any engine's weights. Frozen once per trade the moment it's
// first verified (never overwritten on later 5s ticks), keyed by the SAME
// TradeLogEntry.id Best Call already uses for that call, so it can later be
// joined against tradeLogs' own win/loss outcome (flattenClosedTrades) to
// build a real "when THIS check passed, we won X% of the time" report. Local
// only -- persisted via this store's existing persist() below, not synced to
// the cross-device KV backend the trade logs use.
export interface VerifyProSnapshot {
  checks: Record<string, StrategyTier>;
  tradeGrade: string;
  weightedScorePct: number;
  capturedAt: number;
}

interface AppState {
  selectedInstrument: InstrumentSymbol;
  setSelectedInstrument: (symbol: InstrumentSymbol) => void;

  selectedTimeframe: Timeframe;
  setSelectedTimeframe: (tf: Timeframe) => void;

  risk: RiskSettings;
  setRisk: (risk: Partial<RiskSettings>) => void;
  // Capital Guard: positions the trader enters by hand (this app cannot see
  // the broker account), and today's booked P&L. Local to this device only.
  guardPositions: GuardPosition[];
  addGuardPosition: (p: GuardPosition) => void;
  removeGuardPosition: (id: string) => void;
  guardDay: { date: string; realised: number };
  setGuardRealised: (date: string, realised: number) => void;
  // Ai-Trust checklist: trades the trader says they took today (max 3 rule).
  // The app cannot see broker orders, so this is a tap counter.
  tradesToday: { date: string; count: number };
  bumpTradesToday: (date: string, delta: number) => void;

  tradeLogs: Record<string, TradeLogEntry[]>;
  setTradeLog: (key: string, entries: TradeLogEntry[]) => void;
  // Bulk-replaces the whole record in one go -- used only by the
  // cross-device sync bootstrap (see syncTradeLogs.ts) after it has merged
  // this browser's local history with whatever's on the server, so every
  // page's own per-key setTradeLog calls don't need to know sync exists.
  hydrateTradeLogs: (logs: Record<string, TradeLogEntry[]>) => void;
  // Manually ends the currently-open entry for a key right now (e.g. the
  // user took profit/loss outside of any target/SL level the app tracks) --
  // a no-op if that key's last entry is already closed, so it can't
  // resurrect or overwrite real history.
  forceCloseTradeLog: (key: string) => void;
  // Bulk-closes every still-open call across ALL pages that was opened on a
  // PREVIOUS IST day (a stale "runner" left over from yesterday or earlier).
  // Books each at its entry (status closed_manual -> no fabricated P&L), the
  // same honest way forceCloseTradeLog does. Returns how many it cleared so
  // the caller can confirm. Never touches a call opened today.
  clearStaleTradeLogs: () => number;

  alerts: AlertEntry[];
  addAlerts: (entries: AlertEntry[]) => void;
  markAlertRead: (id: string) => void;
  markAllAlertsRead: () => void;
  clearAlerts: () => void;

  alertSettings: AlertSettings;
  setAlertSettings: (patch: Partial<AlertSettings>) => void;
  setAlertSources: (patch: Partial<AlertSettings["sources"]>) => void;

  superTrendLogs: Record<string, SuperTrendLogEntry[]>;
  setSuperTrendLog: (key: string, entries: SuperTrendLogEntry[]) => void;

  verifyProSnapshots: Record<string, VerifyProSnapshot>;
  recordVerifyProSnapshot: (id: string, snapshot: VerifyProSnapshot) => void;

  // Auto-update on the pages OUTSIDE the six main tabs. Off by default: those
  // pages load once when opened and then hold still until the user taps
  // Update. Persisted, so the choice survives a reload.
  liveOnOtherPages: boolean;
  setLiveOnOtherPages: (on: boolean) => void;
}

// Midnight of the current calendar day in IST, as an epoch ms. A call whose
// openedAt is before this was raised on a previous IST trading day.
function istDayStartMs(): number {
  const ymd = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // YYYY-MM-DD
  return new Date(`${ymd}T00:00:00+05:30`).getTime();
}

export const useAppStore = create<AppState>()(
  persist(
    (set, get) => ({
      selectedInstrument: "CRUDEOIL",
      setSelectedInstrument: (symbol) => set({ selectedInstrument: symbol }),

      selectedTimeframe: "1D",
      setSelectedTimeframe: (tf) => set({ selectedTimeframe: tf }),

      risk: { capital: 100000, riskPercent: 2, dailyLossPercent: 3 },
      setRisk: (risk) => set((s) => ({ risk: { ...s.risk, ...risk } })),

      guardPositions: [],
      addGuardPosition: (p) => set((s) => ({ guardPositions: [...s.guardPositions, p] })),
      removeGuardPosition: (id) => set((s) => ({ guardPositions: s.guardPositions.filter((p) => p.id !== id) })),
      guardDay: { date: "", realised: 0 },
      setGuardRealised: (date, realised) => set({ guardDay: { date, realised } }),
      tradesToday: { date: "", count: 0 },
      bumpTradesToday: (date, delta) =>
        set((s) => ({ tradesToday: { date, count: Math.max(0, (s.tradesToday.date === date ? s.tradesToday.count : 0) + delta) } })),

      tradeLogs: {},
      setTradeLog: (key, entries) => set((s) => ({ tradeLogs: { ...s.tradeLogs, [key]: entries } })),
      hydrateTradeLogs: (logs) => set({ tradeLogs: logs }),
      forceCloseTradeLog: (key) =>
        set((s) => {
          const history = s.tradeLogs[key];
          const last = history?.[history.length - 1];
          if (!last || last.closed) return s;
          const closed: TradeLogEntry = { ...last, closed: true, closedAt: Date.now(), status: "closed_manual" };
          return { tradeLogs: { ...s.tradeLogs, [key]: [...history.slice(0, -1), closed] } };
        }),
      clearStaleTradeLogs: () => {
        const dayStart = istDayStartMs();
        const s = get();
        const next: Record<string, TradeLogEntry[]> = {};
        let cleared = 0;
        for (const [k, history] of Object.entries(s.tradeLogs)) {
          const last = history[history.length - 1];
          if (last && !last.closed && last.openedAt < dayStart) {
            next[k] = [...history.slice(0, -1), { ...last, closed: true, closedAt: Date.now(), status: "closed_manual" }];
            cleared++;
          } else {
            next[k] = history;
          }
        }
        if (cleared > 0) set({ tradeLogs: next });
        return cleared;
      },

      alerts: [],
      addAlerts: (entries) =>
        set((s) => ({ alerts: [...entries, ...s.alerts].slice(0, MAX_ALERTS) })),
      markAlertRead: (id) => set((s) => ({ alerts: s.alerts.map((a) => (a.id === id ? { ...a, read: true } : a)) })),
      markAllAlertsRead: () => set((s) => ({ alerts: s.alerts.map((a) => (a.read ? a : { ...a, read: true })) })),
      clearAlerts: () => set({ alerts: [] }),

      alertSettings: {
        enabled: true,
        browserNotifications: false,
        soundEnabled: true,
        minTier: "strong",
        // Only Ai20-20 by default. Having all four legacy engines on is what
        // produced 199 unread alerts from pages that were not being traded,
        // which trains you to ignore the bell -- the opposite of what an alert
        // is for.
        sources: { timeframe: false, elite: false, kimi: false, bestCall: false, twenty20: true },
      },
      setAlertSettings: (patch) => set((s) => ({ alertSettings: { ...s.alertSettings, ...patch } })),
      setAlertSources: (patch) => set((s) => ({ alertSettings: { ...s.alertSettings, sources: { ...s.alertSettings.sources, ...patch } } })),

      superTrendLogs: {},
      setSuperTrendLog: (key, entries) =>
        set((s) => ({
          superTrendLogs: {
            ...s.superTrendLogs,
            [key]: entries.length > MAX_SUPERTREND_HISTORY ? entries.slice(entries.length - MAX_SUPERTREND_HISTORY) : entries,
          },
        })),

      verifyProSnapshots: {},
      recordVerifyProSnapshot: (id, snapshot) =>
        set((s) => (s.verifyProSnapshots[id] ? s : { verifyProSnapshots: { ...s.verifyProSnapshots, [id]: snapshot } })),

      // On the Workers paid plan every page can stay live; the switch is
      // still there to hold a page still by hand.
      liveOnOtherPages: true,
      setLiveOnOtherPages: (on) => set({ liveOnOtherPages: on }),
    }),
    {
      name: "kumar-signals-pro-store",
      version: 4,
      // v0 -> v1: the Kimi AI Trade ledger used to open a line for ANY
      // scanner hit (a pattern match alone, no confluence/edge-score bar),
      // which produced a genuinely broken ~9% win rate. Now that a real
      // gate exists (kimiScanner.ts's detectConfluence + calculateHitProbability's
      // tradeable check), that old data is just noise, not a fair baseline
      // for the new logic -- clearing only the KIMI-* keys here (AI-Test
      // V2/Pro and Elite's own trade logs are untouched) so the win rate
      // starts clean instead of dragging a broken average for a long time.
      migrate: (persistedState, version) => {
        const state = persistedState as { tradeLogs?: Record<string, TradeLogEntry[]>; alertSettings?: { sources?: AlertSettings["sources"] } } | undefined;
        if (version < 1 && state?.tradeLogs) {
          const filtered: Record<string, TradeLogEntry[]> = {};
          for (const [k, v] of Object.entries(state.tradeLogs)) {
            if (!k.startsWith("KIMI-")) filtered[k] = v;
          }
          state.tradeLogs = filtered;
        }
        // v1 -> v2: the Ai20-20 alert source did not exist before, so saved
        // settings have no `twenty20` key -- it would read as false and the
        // one alert actually wanted would stay silent. Switch it on, and turn
        // the legacy sources off: four engines alerting at once is what
        // produced 199 unread alerts from pages that were not being traded.
        if (version < 2 && state?.alertSettings?.sources) {
          state.alertSettings.sources = { timeframe: false, elite: false, kimi: false, bestCall: false, twenty20: true };
        }
        // v2 -> v3: capital set to the owner's ₹1,00,000, and the old 3%
        // per-trade default lowered to 2% -- 3% a trade lets five losers in a
        // row take 15% of the account. Only the old defaults are changed; a
        // value the owner set by hand is kept.
        if (version < 3) {
          const s = state as unknown as { risk?: Partial<RiskSettings> } | undefined;
          if (s) {
            const r = s.risk ?? {};
            s.risk = {
              capital: r.capital === undefined || r.capital === 200000 ? 100000 : r.capital,
              riskPercent: r.riskPercent === undefined || r.riskPercent === 3 ? 2 : r.riskPercent,
              dailyLossPercent: r.dailyLossPercent ?? 3,
            };
          }
        }
        // v3 -> v4: moved to the Workers paid plan -- every page live.
        if (version < 4 && state) (state as unknown as { liveOnOtherPages?: boolean }).liveOnOtherPages = true;
        return state;
      },
    }
  )
);
