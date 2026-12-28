import { useEffect, useMemo, useRef, useState } from "react";
import { DATA_INCOMPLETE } from "../utils/candleQuality";
import { motion, AnimatePresence } from "framer-motion";
import {
  Cpu,
  Sparkles,
  RefreshCw,
  Zap,
  Copy,
  Download,
  Share2,
  Sun,
  Moon,
  ChevronDown,
  TrendingUp,
  TrendingDown,
  Minus,
  Clock,
  Target,
  ShieldAlert,
  Gauge,
  Radar,
  AlertTriangle,
  Crown,
} from "lucide-react";
import { useMarketStatus, usePortfolio, useOptionsAnalytics, useKumarAiAnalyze } from "../api/hooks";
import { computePortfolioSummary } from "../utils/portfolioStats";
import { useTradeLog, liveLtpFor, effectiveStopFor } from "../hooks/useTradeLog";
import { rankSignalsByWinRate } from "../utils/tradeLogStats";
import { evaluateEntryTiming } from "../utils/entryTiming";
import { EntryTimingBadge } from "../components/EntryTimingBadge";
import type { TradeLogEntry, TradeLogStatus } from "../store/appStore";
import { useKumarAISuite, KUMAR_AI_TIMEFRAMES, type KumarAiTimeframeSnapshot, type KumarAiTradableSymbol } from "../hooks/useKumarAISuite";
import type { TimeframeAnalysis } from "../utils/timeframeEngine";
import type { Direction, OptionsAnalytics, KumarAiAnalyzeRequest, KumarAiAnalyzeResult } from "../types";

// This page's own trade-log namespace: "KUMARAI-<symbol>-<tf>" keys in the
// SAME shared, persisted tradeLogs store every other page already writes
// to -- exclusive to this page (mirrors how AI Elite tracks under its own
// "ELITE-<symbol>" key) so it never collides with AI-Test V2/Pro's logs
// for the same symbol+timeframe, while still surviving page reloads like
// every other page's trade log does.
function kumarAiKeyPrefix(sym: KumarAiTradableSymbol): string {
  return `KUMARAI-${sym}`;
}

const LOG_STATUS_LABEL: Record<TradeLogStatus, string> = {
  running: "Running",
  sl_hit: "Stop Loss Hit",
  stopped_breakeven: "Closed at Breakeven (T1)",
  stopped_after_t1: "Closed after T1 (T2 hit)",
  target3_hit: "Target 3 Hit",
  closed_manual: "Closed Manually",
  closed_eod: "Closed at Day End",
  data_unknown: "Data incomplete — result unknown",
};
const LOG_STATUS_COLOR: Record<TradeLogStatus, string> = {
  running: "#38BDF8",
  sl_hit: "#EF4444",
  stopped_breakeven: "#A3E635",
  stopped_after_t1: "#22C55E",
  target3_hit: "#22C55E",
  closed_manual: "#94A3B8",
  closed_eod: "#94A3B8",
  data_unknown: "#F59E0B",
};

function fmtLogTime(ms: number): string {
  return new Date(ms).toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}

interface TfRanking {
  tf: string;
  label: string;
  targetHit: number;
  breakeven: number;
  slHit: number;
  total: number;
  winRate: number | null;
}

// Ranks the 6 timeframes by real closed-trade performance, combined across
// both Natural Gas and Crude Oil (same "Both Symbols" convention the
// Day-wise Trade Log summary on AI-Test V2 already uses). Win rate excludes
// breakeven closes from the decided count -- a breakeven is not a loss, but
// it isn't a win either, same convention tradeLogPnl.ts's accuracyPct uses.
function rankTimeframes(tradeLogs: Record<string, TradeLogEntry[]>): TfRanking[] {
  return KUMAR_AI_TIMEFRAMES.map(({ tf, label }) => {
    const entries = [...(tradeLogs[`${kumarAiKeyPrefix("NATURALGAS")}-${tf}`] ?? []), ...(tradeLogs[`${kumarAiKeyPrefix("CRUDEOIL")}-${tf}`] ?? [])].filter((e) => e.closed);
    let targetHit = 0;
    let breakeven = 0;
    let slHit = 0;
    for (const e of entries) {
      if (e.status === "target3_hit" || e.status === "stopped_after_t1") targetHit += 1;
      else if (e.status === "stopped_breakeven") breakeven += 1;
      else if (e.status === "sl_hit") slHit += 1;
    }
    const decided = targetHit + slHit;
    const winRate = decided > 0 ? Math.round((targetHit / decided) * 100) : null;
    return { tf, label, targetHit, breakeven, slHit, total: entries.length, winRate };
  }).sort((a, b) => {
    if (a.winRate === null && b.winRate === null) return b.total - a.total;
    if (a.winRate === null) return 1;
    if (b.winRate === null) return -1;
    if (b.winRate !== a.winRate) return b.winRate - a.winRate;
    return b.total - a.total;
  });
}

const SYMBOLS: KumarAiTradableSymbol[] = ["NATURALGAS", "CRUDEOIL"];
const DISPLAY_NAME: Record<KumarAiTradableSymbol, string> = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" };
const SIGNAL_VALIDITY_MS = 20 * 60 * 1000;

// This page's own plain BUY/SELL/WAIT vocabulary -- deliberately separate
// from the "Very Strong Buy"/"Very Risky Buy" tier labels used on the other
// AI pages, per this page's own spec.
function decisionWord(bias: Direction): "BUY" | "SELL" | "WAIT" {
  return bias === "bullish" ? "BUY" : bias === "bearish" ? "SELL" : "WAIT";
}

function confidenceTier(pct: number | null): { label: string; color: string } {
  if (pct === null) return { label: "—", color: "#94A3B8" };
  if (pct >= 95) return { label: "Very Strong", color: "#16A34A" };
  if (pct >= 85) return { label: "Strong", color: "#22C55E" };
  if (pct >= 70) return { label: "Moderate", color: "#F59E0B" };
  return { label: "Weak", color: "#EF4444" };
}

interface PremiumProjection {
  strike: number;
  optSide: "CE" | "PE";
  entry: number;
  targets: [number, number, number];
  stop: number;
  rr: number | null;
}

// Same delta~=0.5 ATM premium projection every other AI page in this app
// already uses, kept as this page's own independent copy.
function projectPremium(analysis: TimeframeAnalysis, options: OptionsAnalytics | undefined): PremiumProjection | null {
  if (!options || options.error || !analysis.optSide || analysis.underlyingEntry === null || analysis.underlyingStop === null || !analysis.underlyingTargets) {
    return null;
  }
  const row = options.rows.find((r) => r.strike === options.atmStrike) ?? options.rows[Math.floor(options.rows.length / 2)];
  if (!row) return null;
  const leg = analysis.optSide === "CE" ? row.call : row.put;
  if (leg.ltp === null || leg.ltp <= 0) return null;
  const DELTA = 0.5;
  const favMove = Math.abs(analysis.underlyingTargets[0] - analysis.underlyingEntry);
  const riskMove = Math.abs(analysis.underlyingEntry - analysis.underlyingStop);
  const entry = leg.ltp;
  const targets: [number, number, number] = [
    Number((entry + DELTA * favMove).toFixed(2)),
    Number((entry + DELTA * Math.abs(analysis.underlyingTargets[1] - analysis.underlyingEntry)).toFixed(2)),
    Number((entry + DELTA * Math.abs(analysis.underlyingTargets[2] - analysis.underlyingEntry)).toFixed(2)),
  ];
  const stop = Number(Math.max(entry * 0.35, entry - DELTA * riskMove).toFixed(2));
  const rr = entry - stop !== 0 ? Number(((targets[0] - entry) / (entry - stop)).toFixed(2)) : null;
  return { strike: row.strike, optSide: analysis.optSide, entry, targets, stop, rr };
}

interface GeneratedSignal {
  strike: number;
  optSide: "CE" | "PE";
  entry: number;
  stop: number;
  targets: [number, number, number];
  rr: number | null;
  confidencePct: number | null;
  bias: Direction;
  generatedAt: number;
  expiresAt: number;
  ai?: KumarAiAnalyzeResult;
  aiLoading: boolean;
  aiError?: string;
}

function fmtCountdown(ms: number): string {
  if (ms <= 0) return "Expired";
  const totalSec = Math.floor(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
}

// Once a target is touched, the risk on this call is already banked -- don't
// wait for the original, deeper stop: a pullback to that locked-in floor
// closes it out right away (neutral at breakeven after T1, locked profit at
// T1 after T2), same close rule the real tracked trade log (advanceOpenEntry
// in useTradeLog.ts) already applies. This mirrors that logic for the
// per-card generated "sig" instance, which tracks its own ephemeral status
// independently of the persisted KUMARAI-<symbol>-<tf> trade log.
function sigTargetsHit(sig: GeneratedSignal, liveLtp: number | null): [boolean, boolean, boolean] {
  if (liveLtp === null) return [false, false, false];
  const bullish = sig.bias === "bullish";
  const favorable = (level: number) => (bullish ? liveLtp >= level : liveLtp <= level);
  return [favorable(sig.targets[0]), favorable(sig.targets[1]), favorable(sig.targets[2])];
}

function sigEffectiveStop(sig: GeneratedSignal, liveLtp: number | null): number {
  const [t1Hit, t2Hit] = sigTargetsHit(sig, liveLtp);
  return t2Hit ? sig.targets[0] : t1Hit ? sig.entry : sig.stop;
}

function tradeStatus(sig: GeneratedSignal, liveLtp: number | null, now: number): { label: string; color: string } {
  if (now > sig.expiresAt) return { label: "Expired", color: "#64748B" };
  if (liveLtp === null) return { label: "Active", color: "#F59E0B" };
  const bullish = sig.bias === "bullish";
  const adverse = (level: number) => (bullish ? liveLtp <= level : liveLtp >= level);
  const [t1Hit, t2Hit, t3Hit] = sigTargetsHit(sig, liveLtp);
  if (t3Hit) return { label: "Target 3 Hit", color: "#16A34A" };
  if (adverse(sigEffectiveStop(sig, liveLtp))) {
    if (t2Hit) return { label: "Closed After T1 (T2 Hit)", color: "#16A34A" };
    if (t1Hit) return { label: "Closed At Breakeven (T1)", color: "#A3E635" };
    return { label: "Stop Loss Hit", color: "#EF4444" };
  }
  if (t2Hit) return { label: "Target 2 Hit", color: "#22C55E" };
  if (t1Hit) return { label: "Target 1 Hit", color: "#22C55E" };
  return { label: "Running", color: "#38BDF8" };
}

function formatSignalText(symbol: KumarAiTradableSymbol, snap: KumarAiTimeframeSnapshot, sig: GeneratedSignal): string {
  const tier = confidenceTier(sig.confidencePct);
  return [
    `Kumar AI Signal -- ${DISPLAY_NAME[symbol]} (${snap.label})`,
    `${decisionWord(sig.bias)} ${sig.strike} ${sig.optSide}`,
    `Entry: Rs.${sig.entry}  |  Stop Loss: Rs.${sig.stop}`,
    `Target 1: Rs.${sig.targets[0]}  |  Target 2: Rs.${sig.targets[1]}  |  Target 3: Rs.${sig.targets[2]}`,
    `Risk:Reward: 1:${sig.rr ?? "-"}  |  Confidence: ${sig.confidencePct ?? "-"}% (${tier.label})`,
    `Generated: ${new Date(sig.generatedAt).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })}`,
    sig.ai?.reasoning ? `\nWhy: ${sig.ai.reasoning}` : "",
    "\nEducational reference only, not financial advice.",
  ]
    .filter(Boolean)
    .join("\n");
}

const DARK_VARS: Record<string, string> = {
  "--ka-bg": "linear-gradient(180deg,#07060C,#0D0B17 40%,#07060C)",
  "--ka-card": "rgba(255,255,255,0.05)",
  "--ka-card-strong": "rgba(255,255,255,0.08)",
  "--ka-border": "rgba(255,255,255,0.1)",
  "--ka-text": "#F1F5F9",
  "--ka-muted": "#94A3B8",
  "--ka-accent": "#22D3EE",
};
const LIGHT_VARS: Record<string, string> = {
  "--ka-bg": "linear-gradient(180deg,#F0F9FF,#FFFFFF 35%)",
  "--ka-card": "rgba(255,255,255,0.85)",
  "--ka-card-strong": "rgba(255,255,255,0.98)",
  "--ka-border": "rgba(15,23,42,0.08)",
  "--ka-text": "#0F172A",
  "--ka-muted": "#64748B",
  "--ka-accent": "#0891B2",
};

export function KumarAI() {
  const [theme, setTheme] = useState<"dark" | "light">("dark");
  const [symbol, setSymbol] = useState<KumarAiTradableSymbol>("NATURALGAS");
  const [now, setNow] = useState(Date.now());
  const [signals, setSignals] = useState<Record<string, GeneratedSignal>>({});
  const [expandedTech, setExpandedTech] = useState<Set<string>>(new Set());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [sharedKey, setSharedKey] = useState<string | null>(null);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const { data: market } = useMarketStatus();
  const { data: trades } = usePortfolio();
  const journalSummary = useMemo(() => computePortfolioSummary(trades ?? []), [trades]);

  const naturalGas = useKumarAISuite("NATURALGAS", journalSummary.winRate);
  const crudeOil = useKumarAISuite("CRUDEOIL", journalSummary.winRate);
  const board: Record<KumarAiTradableSymbol, ReturnType<typeof useKumarAISuite>> = { NATURALGAS: naturalGas, CRUDEOIL: crudeOil };
  const current = board[symbol];
  const { data: options } = useOptionsAnalytics(symbol);
  const aiMutation = useKumarAiAnalyze();

  // Background trade-log tracking for BOTH symbols regardless of which one
  // is currently selected -- same reason AI-Test V2 does this: switching
  // symbols must not stall the other one's log, or its history/ranking
  // would silently go stale. Namespaced under "KUMARAI-<symbol>-<tf>" keys
  // so it never mixes with any other page's trade log.
  const ngAnalyses = useMemo(() => naturalGas.snapshots.map((s) => s.analysis), [naturalGas.snapshots]);
  const ngProjections = useMemo(() => naturalGas.snapshots.map((s) => projectPremium(s.analysis, naturalGas.options)), [naturalGas.snapshots, naturalGas.options]);
  const clAnalyses = useMemo(() => crudeOil.snapshots.map((s) => s.analysis), [crudeOil.snapshots]);
  const clProjections = useMemo(() => crudeOil.snapshots.map((s) => projectPremium(s.analysis, crudeOil.options)), [crudeOil.snapshots, crudeOil.options]);
  useTradeLog("NATURALGAS", ngAnalyses, ngProjections, naturalGas.options, kumarAiKeyPrefix("NATURALGAS"));
  const kumarAiTradeLogs = useTradeLog("CRUDEOIL", clAnalyses, clProjections, crudeOil.options, kumarAiKeyPrefix("CRUDEOIL"));
  const tfRanking = useMemo(() => rankTimeframes(kumarAiTradeLogs), [kumarAiTradeLogs]);
  const signalRanking = useMemo(
    () =>
      rankSignalsByWinRate(
        Object.entries(kumarAiTradeLogs)
          .filter(([k]) => k.startsWith("KUMARAI-"))
          .flatMap(([, v]) => v)
      ),
    [kumarAiTradeLogs]
  );

  const keyFor = (sym: KumarAiTradableSymbol, tf: string) => `${sym}-${tf}`;

  async function runAiReasoning(sym: KumarAiTradableSymbol, snap: KumarAiTimeframeSnapshot, sigOverride?: GeneratedSignal) {
    const key = keyFor(sym, snap.tf);
    const sig = sigOverride ?? signals[key];
    if (!sig) return;
    setSignals((prev) => ({ ...prev, [key]: { ...prev[key], aiLoading: true, aiError: undefined } }));
    const req: KumarAiAnalyzeRequest = {
      symbol: sym,
      timeframeLabel: snap.label,
      decision: decisionWord(sig.bias),
      bias: sig.bias,
      optSide: sig.optSide,
      entry: sig.entry,
      stop: sig.stop,
      targets: sig.targets,
      rr: sig.rr,
      confidencePct: sig.confidencePct,
      indicators: {
        ema9: snap.ema9,
        ema20: snap.ema20,
        ema50: snap.ema50,
        ema200: snap.ema200,
        rsi14: snap.rsi14,
        macd: snap.macd,
        vwap: snap.vwap,
        atr14: snap.atr14,
        adx14: snap.adx14,
        bollinger: snap.bollinger,
        superTrend: snap.superTrend,
        volumeRatio: snap.volumeRatio,
      },
      structureLabel: snap.structureLabel,
      patternLabel: snap.patternLabel,
      supportResistanceNote: snap.supportResistanceNote,
      reasons: snap.analysis.reasons,
    };
    try {
      const result = await aiMutation.mutateAsync(req);
      setSignals((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], ai: result, aiLoading: false, aiError: result.error } } : prev));
    } catch (err) {
      setSignals((prev) => (prev[key] ? { ...prev, [key]: { ...prev[key], aiLoading: false, aiError: err instanceof Error ? err.message : "AI reasoning failed" } } : prev));
    }
  }

  function generateSignal(sym: KumarAiTradableSymbol, snap: KumarAiTimeframeSnapshot, withAi: boolean) {
    const proj = projectPremium(snap.analysis, board[sym].options);
    if (!proj || snap.analysis.bias === "neutral") return;
    const key = keyFor(sym, snap.tf);
    const nowTs = Date.now();
    const sig: GeneratedSignal = {
      strike: proj.strike,
      optSide: proj.optSide,
      entry: proj.entry,
      stop: proj.stop,
      targets: proj.targets,
      rr: proj.rr,
      confidencePct: snap.analysis.hitProbability,
      bias: snap.analysis.bias,
      generatedAt: nowTs,
      expiresAt: nowTs + SIGNAL_VALIDITY_MS,
      aiLoading: false,
    };
    setSignals((prev) => ({ ...prev, [key]: sig }));
    if (withAi) void runAiReasoning(sym, snap, sig);
  }

  // The single most decisive, currently-actionable timeframe across BOTH
  // symbols and all 6 timeframes -- this is what makes the page useful with
  // zero clicks: instead of requiring the user to manually generate all 12
  // combinations just to find something worth reading, this surfaces
  // whichever one already has the highest real hit-probability right now.
  const bestPick = useMemo(() => {
    const all = SYMBOLS.flatMap((sym) => board[sym].snapshots.map((snap) => ({ sym, snap })));
    const actionable = all.filter(({ snap }) => !snap.analysis.insufficient && snap.analysis.bias !== "neutral" && snap.analysis.hitProbability !== null);
    if (!actionable.length) return null;
    return actionable.reduce((best, c) => ((c.snap.analysis.hitProbability ?? 0) > (best.snap.analysis.hitProbability ?? 0) ? c : best));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [naturalGas.snapshots, crudeOil.snapshots]);

  const bestPickProj = bestPick ? projectPremium(bestPick.snap.analysis, board[bestPick.sym].options) : null;
  const bestPickKey = bestPick ? keyFor(bestPick.sym, bestPick.snap.tf) : null;
  const bestPickSig = bestPickKey ? signals[bestPickKey] : undefined;

  // Auto-fetches the AI's plain-language reasoning for the featured pick the
  // moment it changes identity (symbol+timeframe+decision) -- no button
  // press needed. The ref guard keeps this to one fetch per genuinely new
  // pick rather than re-firing on every poll.
  const autoFetchedPickRef = useRef<string | null>(null);
  useEffect(() => {
    if (!bestPick || !bestPickProj || !bestPickKey) return;
    const identity = `${bestPickKey}-${bestPick.snap.analysis.decision}`;
    if (autoFetchedPickRef.current === identity) return;
    autoFetchedPickRef.current = identity;
    if (bestPickSig?.ai || bestPickSig?.aiLoading) return;
    generateSignal(bestPick.sym, bestPick.snap, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bestPick, bestPickProj, bestPickKey]);

  function analyzeMarket() {
    for (const snap of current.snapshots) {
      if (snap.analysis.bias !== "neutral") generateSignal(symbol, snap, true);
    }
  }

  function exportSignal(sym: KumarAiTradableSymbol, snap: KumarAiTimeframeSnapshot, sig: GeneratedSignal) {
    const text = formatSignalText(sym, snap, sig);
    const blob = new Blob([text], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `kumar-ai-${sym.toLowerCase()}-${snap.tf}m-${sig.generatedAt}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function shareSignal(key: string, text: string) {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: "Kumar AI Signal", text });
        return;
      } catch {
        // user cancelled or share failed -- fall through to clipboard
      }
    }
    await navigator.clipboard.writeText(text);
    setSharedKey(key);
    setTimeout(() => setSharedKey(null), 2000);
  }

  // ---- Dashboard stats (scoped to the currently selected symbol) ----
  const validAnalyses = current.snapshots.filter((s) => s.analysis.overallScore !== null);
  const bullishCount = validAnalyses.filter((s) => s.analysis.bias === "bullish").length;
  const bearishCount = validAnalyses.filter((s) => s.analysis.bias === "bearish").length;
  const marketTrend: Direction = bullishCount > bearishCount ? "bullish" : bearishCount > bullishCount ? "bearish" : "neutral";
  // Always reflects live analysis, not just manually-generated calls -- with
  // real entry/stop/target now shown on every card automatically, "active"
  // means "genuinely has a BUY/SELL read right now," not "was clicked."
  const actionableAnalyses = validAnalyses.filter((s) => s.analysis.bias !== "neutral");
  const winningProbability = actionableAnalyses.length
    ? Math.round(actionableAnalyses.reduce((s, a) => s + (a.analysis.hitProbability ?? 50), 0) / actionableAnalyses.length)
    : null;
  const anyAiLoading = Object.values(signals).some((s) => s.aiLoading);

  const vars = theme === "dark" ? DARK_VARS : LIGHT_VARS;
  const isDark = theme === "dark";

  return (
    <div
      className="-mx-4 -mt-4 px-4 pt-4 pb-6 min-h-screen space-y-4 transition-colors"
      style={{ ...(vars as React.CSSProperties), background: "var(--ka-bg)", color: "var(--ka-text)" }}
    >
      {/* HEADER */}
      <section className="text-center pt-2 space-y-1.5 relative">
        <button
          onClick={() => setTheme(isDark ? "light" : "dark")}
          className="absolute right-0 top-2 p-2 rounded-full"
          style={{ background: "var(--ka-card)", border: "1px solid var(--ka-border)" }}
          title="Toggle light/dark theme"
        >
          {isDark ? <Sun size={15} /> : <Moon size={15} />}
        </button>
        <div className="flex items-center justify-center gap-2">
          <Cpu size={22} style={{ color: "var(--ka-accent)" }} />
          <h1 className="text-xl font-black tracking-tight bg-gradient-to-r from-cyan-400 via-blue-400 to-cyan-400 bg-clip-text text-transparent">Kumar AI</h1>
        </div>
        <p className="text-[11px] px-6" style={{ color: "var(--ka-muted)" }}>
          Advanced AI-powered MCX trading assistant — the single most decisive timeframe across both markets is auto-picked and auto-explained below with zero clicks, and every other
          timeframe's real entry/stop/target is always visible too. Every price level is deterministic; Cloudflare Workers AI (Llama 4 Scout) only explains it, never invents it.
        </p>
        <p className="text-[10px] flex items-center justify-center gap-1" style={{ color: "var(--ka-muted)" }}>
          <span className={`w-1.5 h-1.5 rounded-full ${market?.isOpen ? "bg-emerald-500" : "bg-rose-500"}`} />
          {market ? (market.isOpen ? "Market Open" : "Market Closed") : "…"}
        </p>
      </section>

      {/* DASHBOARD CARDS */}
      <section className="grid grid-cols-2 gap-2.5">
        <DashCard label="Market Trend" value={marketTrend === "bullish" ? "Bullish" : marketTrend === "bearish" ? "Bearish" : "Neutral"} icon={marketTrend === "bullish" ? TrendingUp : marketTrend === "bearish" ? TrendingDown : Minus} color={marketTrend === "bullish" ? "#22C55E" : marketTrend === "bearish" ? "#EF4444" : "#94A3B8"} />
        <DashCard label="AI Status" value={anyAiLoading ? "Analyzing…" : "Ready"} icon={Sparkles} color={anyAiLoading ? "#F59E0B" : "#22D3EE"} pulse={anyAiLoading} />
        <DashCard label="Active Signals" value={String(actionableAnalyses.length)} icon={Radar} color="#38BDF8" />
        <DashCard label="Winning Probability" value={winningProbability !== null ? `${winningProbability}%` : "—"} icon={Gauge} color="#A78BFA" />
        <DashCard label="Buy Signals" value={String(bullishCount)} icon={TrendingUp} color="#22C55E" />
        <DashCard label="Sell Signals" value={String(bearishCount)} icon={TrendingDown} color="#EF4444" />
        <DashCard label="Live Price" value={options && !options.error && options.spot ? `₹${options.spot}` : "—"} icon={Zap} color="#FBBF24" />
        <DashCard label="Last Updated" value={current.dataUpdatedAt > 0 ? new Date(current.dataUpdatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—"} icon={Clock} color="var(--ka-muted)" />
      </section>

      {/* KUMAR AI'S PICK -- the single most decisive live timeframe across
          both markets, auto-selected and auto-explained with zero clicks.
          This is the page's whole point: real numbers plus a real
          AI-explained "why," with nothing to press. */}
      {bestPick && bestPickProj ? (
        <section className="rounded-2xl overflow-hidden" style={{ border: "1px solid var(--ka-accent)" }}>
          <div className="px-4 py-2.5 flex items-center justify-between" style={{ background: "var(--ka-accent)" }}>
            <p className="text-xs font-black flex items-center gap-1.5" style={{ color: isDark ? "#07060C" : "#FFFFFF" }}>
              <Crown size={14} /> Kumar AI's Pick
            </p>
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(0,0,0,0.2)", color: isDark ? "#07060C" : "#FFFFFF" }}>
              {DISPLAY_NAME[bestPick.sym]} · {bestPick.snap.label}
            </span>
          </div>
          <div className="p-4 space-y-3" style={{ background: "var(--ka-card-strong)" }}>
            <div className="flex items-center justify-between gap-2">
              <p className="text-lg font-black flex items-center gap-1.5" style={{ color: bestPick.snap.analysis.bias === "bullish" ? "#22C55E" : "#EF4444" }}>
                {bestPick.snap.analysis.bias === "bullish" ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
                {decisionWord(bestPick.snap.analysis.bias)} {bestPickProj.strike} {bestPickProj.optSide}
              </p>
              <div className="text-right shrink-0">
                <p className="text-sm font-black" style={{ color: confidenceTier(bestPick.snap.analysis.hitProbability).color }}>
                  {bestPick.snap.analysis.hitProbability}% · {confidenceTier(bestPick.snap.analysis.hitProbability).label}
                </p>
                <p className="text-[9px]" style={{ color: "var(--ka-muted)" }}>
                  Confidence
                </p>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <Stat label="Entry" value={`₹${bestPickProj.entry}`} />
              <Stat label="Stop Loss" value={`₹${bestPickProj.stop}`} color="#EF4444" />
              <Stat label="Risk:Reward" value={bestPickProj.rr !== null ? `1:${bestPickProj.rr}` : "—"} />
              <Stat label="Target 1" value={`₹${bestPickProj.targets[0]}`} color="#22C55E" />
              <Stat label="Target 2" value={`₹${bestPickProj.targets[1]}`} color="#22C55E" />
              <Stat label="Target 3" value={`₹${bestPickProj.targets[2]}`} color="#22C55E" />
            </div>

            <div className="rounded-xl p-3 space-y-2" style={{ background: "var(--ka-card)", border: "1px solid var(--ka-border)" }}>
              <p className="text-[10px] font-bold uppercase flex items-center gap-1.5" style={{ color: "var(--ka-accent)" }}>
                <Sparkles size={12} /> Why Kumar AI picked this (Llama 4 Scout)
              </p>
              {bestPickSig?.aiLoading ? (
                <p className="text-xs" style={{ color: "var(--ka-muted)" }}>
                  Analyzing market conditions…
                </p>
              ) : bestPickSig?.aiError ? (
                <p className="text-xs flex items-center gap-1.5" style={{ color: "#EF4444" }}>
                  <ShieldAlert size={12} /> {bestPickSig.aiError}
                </p>
              ) : bestPickSig?.ai ? (
                <div className="space-y-2 text-xs" style={{ color: "var(--ka-text)" }}>
                  <p>{bestPickSig.ai.reasoning}</p>
                  {bestPickSig.ai.bullishReasons.length > 0 && <ReasonList label="Bullish reasons" items={bestPickSig.ai.bullishReasons} color="#22C55E" />}
                  {bestPickSig.ai.bearishReasons.length > 0 && <ReasonList label="Bearish reasons" items={bestPickSig.ai.bearishReasons} color="#EF4444" />}
                  {bestPickSig.ai.riskFactors.length > 0 && <ReasonList label="Risk factors" items={bestPickSig.ai.riskFactors} color="#F59E0B" />}
                  {bestPickSig.ai.expectedMovement && (
                    <p>
                      <span className="font-bold">Expected movement:</span> {bestPickSig.ai.expectedMovement}
                    </p>
                  )}
                  {bestPickSig.ai.holdingDuration && (
                    <p className="flex items-center gap-1.5">
                      <Clock size={11} /> <span className="font-bold">Suggested holding:</span> {bestPickSig.ai.holdingDuration}
                    </p>
                  )}
                </div>
              ) : (
                <p className="text-xs" style={{ color: "var(--ka-muted)" }}>
                  Fetching the AI's reasoning for this pick…
                </p>
              )}
            </div>

            <button
              onClick={() => setSymbol(bestPick.sym)}
              className="w-full py-2 rounded-xl text-xs font-bold border"
              style={{ borderColor: "var(--ka-border)", color: "var(--ka-text)" }}
            >
              View full {bestPick.snap.label} breakdown below ↓
            </button>
          </div>
        </section>
      ) : (
        <section className="rounded-2xl p-6 text-center space-y-2" style={{ background: "var(--ka-card)", border: "1px solid var(--ka-border)" }}>
          <Radar size={22} className="mx-auto" style={{ color: "var(--ka-muted)" }} />
          <p className="text-sm font-bold">No decisive timeframe right now</p>
          <p className="text-xs px-4" style={{ color: "var(--ka-muted)" }}>
            Every timeframe across both markets currently reads neutral or lacks enough data. Check back after the next candle close.
          </p>
        </section>
      )}

      {/* SYMBOL SELECTOR */}
      <div className="flex gap-2">
        {SYMBOLS.map((sym) => (
          <button
            key={sym}
            onClick={() => setSymbol(sym)}
            className="flex-1 rounded-2xl py-2.5 text-sm font-bold border transition-all"
            style={
              symbol === sym
                ? { background: "var(--ka-accent)", color: isDark ? "#07060C" : "#FFFFFF", borderColor: "var(--ka-accent)" }
                : { background: "var(--ka-card)", borderColor: "var(--ka-border)", color: "var(--ka-muted)" }
            }
          >
            {DISPLAY_NAME[sym]}
          </button>
        ))}
      </div>

      {/* ACTION BUTTONS -- entry/stop/target are always live now, so the only
          remaining manual actions are refreshing the underlying data and
          asking the AI to explain every timeframe for the selected symbol
          (the featured pick above already gets this automatically). */}
      <div className="grid grid-cols-2 gap-2">
        <ActionButton icon={RefreshCw} label="Refresh Analysis" onClick={() => current.refetchAll()} spinning={current.isFetching} isDark={isDark} />
        <ActionButton icon={Sparkles} label="Ask AI About All Timeframes" onClick={analyzeMarket} accent="var(--ka-accent)" isDark={isDark} />
      </div>

      {/* TIMEFRAME PERFORMANCE RANKING -- combined Natural Gas + Crude Oil,
          from real closed trades this page has tracked in the background */}
      <section className="rounded-2xl p-4" style={{ background: "var(--ka-card)", border: "1px solid var(--ka-border)" }}>
        <p className="text-xs font-bold uppercase mb-1" style={{ color: "var(--ka-text)" }}>
          Timeframe Performance Ranking
        </p>
        <p className="text-[10px] mb-3" style={{ color: "var(--ka-muted)" }}>
          Ranked by real closed-trade win rate, both markets combined. Win rate excludes breakeven closes.
        </p>
        <div className="space-y-1.5">
          {tfRanking.map((r, i) => (
            <div key={r.tf} className="flex items-center justify-between gap-2 rounded-xl px-3 py-2" style={{ background: "var(--ka-card-strong)", border: "1px solid var(--ka-border)" }}>
              <div className="flex items-center gap-2">
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0"
                  style={i === 0 && r.winRate !== null ? { background: "#FBBF24", color: "#07060C" } : { background: "var(--ka-border)", color: "var(--ka-muted)" }}
                >
                  {i + 1}
                </span>
                <span className="text-xs font-bold">{r.label}</span>
              </div>
              {r.total === 0 ? (
                <span className="text-[10px]" style={{ color: "var(--ka-muted)" }}>
                  No closed trades yet
                </span>
              ) : (
                <div className="text-right">
                  <span className="text-xs font-black" style={{ color: r.winRate === null ? "var(--ka-muted)" : r.winRate >= 50 ? "#22C55E" : "#EF4444" }}>
                    {r.winRate !== null ? `${r.winRate}% win rate` : "Breakeven only"}
                  </span>
                  <p className="text-[9px]" style={{ color: "var(--ka-muted)" }}>
                    {r.targetHit}W · {r.breakeven}BE · {r.slHit}L ({r.total} closed)
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {/* SIGNAL WIN RATE RANKING -- which signal (Strong Buy, Good Buy, Risky
          Buy, Don't Buy Risky) actually wins more, combined across every
          timeframe and both markets */}
      <section className="rounded-2xl p-4" style={{ background: "var(--ka-card)", border: "1px solid var(--ka-border)" }}>
        <p className="text-xs font-bold uppercase mb-1" style={{ color: "var(--ka-text)" }}>
          Signal Win Rate Ranking
        </p>
        <p className="text-[10px] mb-3" style={{ color: "var(--ka-muted)" }}>
          Ranked by real closed-trade win rate, every timeframe and both markets combined. Win rate excludes breakeven closes.
        </p>
        <div className="space-y-1.5">
          {signalRanking.map((r, i) => (
            <div key={r.label} className="flex items-center justify-between gap-2 rounded-xl px-3 py-2" style={{ background: "var(--ka-card-strong)", border: "1px solid var(--ka-border)" }}>
              <div className="flex items-center gap-2">
                <span
                  className="w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-black shrink-0"
                  style={i === 0 && r.winRate !== null ? { background: "#FBBF24", color: "#07060C" } : { background: "var(--ka-border)", color: "var(--ka-muted)" }}
                >
                  {i + 1}
                </span>
                <span className="text-xs font-bold">{r.label}</span>
              </div>
              {r.total === 0 ? (
                <span className="text-[10px]" style={{ color: "var(--ka-muted)" }}>
                  No closed trades yet
                </span>
              ) : (
                <div className="text-right">
                  <span className="text-xs font-black" style={{ color: r.winRate === null ? "var(--ka-muted)" : r.winRate >= 50 ? "#22C55E" : "#EF4444" }}>
                    {r.winRate !== null ? `${r.winRate}% win rate` : "Breakeven only"}
                  </span>
                  <p className="text-[9px]" style={{ color: "var(--ka-muted)" }}>
                    {r.targetHit}W · {r.breakeven}BE · {r.slHit}L ({r.total} closed)
                  </p>
                </div>
              )}
            </div>
          ))}
        </div>
      </section>

      {current.liveDataUnavailable && (
        <div className="rounded-2xl p-4 text-center" style={{ background: "var(--ka-card)", border: "1px solid rgba(239,68,68,0.3)" }}>
          <p className="text-sm font-bold flex items-center justify-center gap-1.5" style={{ color: "#EF4444" }}>
            <AlertTriangle size={14} /> {current.dataIncomplete ? DATA_INCOMPLETE : "Live data unavailable"}
          </p>
          <p className="text-xs mt-1" style={{ color: "var(--ka-muted)" }}>
            {current.dataIncomplete
              ? `${current.dataIncomplete} No timeframe is scored and no entry, target, stop loss or confidence is given while this lasts.`
              : `${current.errorMessage ?? "Option chain unreachable"} — no entry, target, stop loss, or confidence is fabricated while this is down.`}
          </p>
        </div>
      )}

      {/* PER-TIMEFRAME SIGNAL CARDS */}
      <div className="space-y-3">
        {current.snapshots.map((snap) => {
          const key = keyFor(symbol, snap.tf);
          const sig = signals[key];
          // Live entry/stop/target/RR computed fresh every render -- shown
          // immediately on every card regardless of whether the user has
          // ever pressed "Ask AI Why" for it. sig (once asked) freezes a
          // specific instance for tracking/copy/export/share; until then,
          // this live projection is what the numbers below fall back to.
          const liveProj = projectPremium(snap.analysis, current.options);
          const activeStrike = sig?.strike ?? liveProj?.strike;
          const activeOptSide = sig?.optSide ?? liveProj?.optSide;
          const liveLtp = activeStrike !== undefined && activeOptSide ? liveLtpFor(current.options, activeStrike, activeOptSide) : null;
          const status = sig ? tradeStatus(sig, liveLtp, now) : null;
          const tier = confidenceTier(sig?.confidencePct ?? snap.analysis.hitProbability);
          const techOpen = expandedTech.has(key);
          const word = decisionWord(snap.analysis.bias);
          const wordColor = word === "BUY" ? "#22C55E" : word === "SELL" ? "#EF4444" : "#94A3B8";
          const log = kumarAiTradeLogs[`${kumarAiKeyPrefix(symbol)}-${snap.tf}`] ?? [];
          const openLogEntry = log.length && !log[log.length - 1].closed ? log[log.length - 1] : undefined;
          const openLogLiveLtp = openLogEntry ? liveLtpFor(current.options, openLogEntry.strike, openLogEntry.optSide) : null;
          // Only meaningful once a specific instance is frozen ("Ask AI Why"
          // tapped) -- liveProj's own "entry" is just the current live premium
          // recalculated every poll, so there's no original commitment price
          // to measure progress against until sig exists.
          const [sigT1Hit, sigT2Hit] = sig && liveLtp !== null ? sigTargetsHit(sig, liveLtp) : [false, false];
          const sigNextTarget = sig ? (sigT2Hit ? sig.targets[2] : sigT1Hit ? sig.targets[1] : sig.targets[0]) : null;
          const sigLegFloor = sig ? (sigT2Hit ? sig.targets[1] : sigT1Hit ? sig.targets[0] : sig.entry) : null;
          const entryTiming =
            sig && liveLtp !== null && sigNextTarget !== null && sigLegFloor !== null
              ? evaluateEntryTiming(sigLegFloor, sigNextTarget, sigEffectiveStop(sig, liveLtp), liveLtp)
              : null;

          return (
            <section key={snap.tf} className="rounded-2xl overflow-hidden backdrop-blur-xl" style={{ background: "var(--ka-card)", border: "1px solid var(--ka-border)" }}>
              <div className="px-4 py-3 flex items-center justify-between border-b" style={{ borderColor: "var(--ka-border)" }}>
                <p className="text-sm font-bold">{snap.label}</p>
                {snap.analysis.insufficient ? (
                  <span className="text-[10px] font-bold" style={{ color: "var(--ka-muted)" }}>
                    NO DATA
                  </span>
                ) : (
                  <span className="text-[11px] font-black px-2.5 py-1 rounded-full text-white flex items-center gap-1" style={{ background: wordColor }}>
                    {word} {activeStrike !== undefined && activeOptSide ? `${activeStrike} ${activeOptSide}` : snap.analysis.optSide ?? ""}
                  </span>
                )}
              </div>

              {snap.analysis.insufficient ? (
                <p className="text-xs text-center py-4 px-4" style={{ color: "var(--ka-muted)" }}>
                  {snap.analysis.insufficient}
                </p>
              ) : (
                <div className="p-4 space-y-3">
                  {/* Confidence meter */}
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[10px] font-bold uppercase" style={{ color: "var(--ka-muted)" }}>
                        Confidence
                      </span>
                      <span className="text-xs font-black" style={{ color: tier.color }}>
                        {sig?.confidencePct ?? snap.analysis.hitProbability ?? "—"}% · {tier.label}
                      </span>
                    </div>
                    <div className="h-2 rounded-full overflow-hidden" style={{ background: "var(--ka-border)" }}>
                      <motion.div
                        className="h-full rounded-full"
                        style={{ background: tier.color }}
                        initial={{ width: 0 }}
                        animate={{ width: `${sig?.confidencePct ?? snap.analysis.hitProbability ?? 0}%` }}
                        transition={{ duration: 0.7, ease: "easeOut" }}
                      />
                    </div>
                  </div>

                  {/* Trade fields -- prefer the frozen sig (once "Ask AI
                      Why" has been tapped and a specific instance is being
                      tracked), otherwise fall back to the always-available
                      live projection so a number is never just "—". */}
                  <div className="grid grid-cols-3 gap-2">
                    <Stat label="Entry" value={sig ? `₹${sig.entry}` : liveProj ? `₹${liveProj.entry}` : "—"} />
                    <Stat label="Current" value={liveLtp !== null ? `₹${liveLtp}` : "—"} />
                    <Stat label="Stop Loss" value={sig ? `₹${sigEffectiveStop(sig, liveLtp)}` : liveProj ? `₹${liveProj.stop}` : "—"} color="#EF4444" />
                    <Stat label="Target 1" value={sig ? `₹${sig.targets[0]}` : liveProj ? `₹${liveProj.targets[0]}` : "—"} color="#22C55E" />
                    <Stat label="Target 2" value={sig ? `₹${sig.targets[1]}` : liveProj ? `₹${liveProj.targets[1]}` : "—"} color="#22C55E" />
                    <Stat label="Target 3" value={sig ? `₹${sig.targets[2]}` : liveProj ? `₹${liveProj.targets[2]}` : "—"} color="#22C55E" />
                    <Stat label="Risk:Reward" value={(sig?.rr ?? liveProj?.rr) !== null && (sig?.rr ?? liveProj?.rr) !== undefined ? `1:${sig?.rr ?? liveProj?.rr}` : "—"} />
                    <Stat label="Trend Direction" value={snap.analysis.bias === "bullish" ? "Bullish" : snap.analysis.bias === "bearish" ? "Bearish" : "Neutral"} color={wordColor} />
                    <Stat label="Trade Status" value={status?.label ?? "Live — not locked"} color={status?.color} />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Stat label="Time Generated" value={sig ? new Date(sig.generatedAt).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : "—"} />
                    <Stat label="Signal Expiry" value={sig ? fmtCountdown(sig.expiresAt - now) : "—"} />
                  </div>
                  {entryTiming && <EntryTimingBadge verdict={entryTiming} theme={isDark ? "dark" : "light"} />}

                  {/* Trade log -- when this timeframe's call was actually given
                      and, once closed, when it closed and the real result.
                      Tracked automatically in the background (same as
                      AI-Test V2/Pro), independent of the Generate button
                      above, so it stays a truthful record even if nothing
                      was ever manually generated for this timeframe. */}
                  {log.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-[10px] font-bold uppercase" style={{ color: "var(--ka-muted)" }}>
                        Trade Log (newest first)
                      </p>
                      {[...log]
                        .reverse()
                        .slice(0, 5)
                        .map((entry) => (
                          <KumarTradeLogLine key={entry.id} entry={entry} liveLtp={entry.id === openLogEntry?.id ? openLogLiveLtp : null} isDark={isDark} />
                        ))}
                    </div>
                  )}

                  {/* Card actions */}
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      onClick={() => generateSignal(symbol, snap, true)}
                      className="py-2 rounded-xl text-xs font-bold text-white flex items-center justify-center gap-1.5"
                      style={{ background: "var(--ka-accent)" }}
                    >
                      <Sparkles size={13} /> {sig?.ai ? "Ask AI Again" : "Ask AI Why"}
                    </button>
                    <button
                      onClick={() =>
                        setExpandedTech((prev) => {
                          const n = new Set(prev);
                          if (n.has(key)) n.delete(key);
                          else n.add(key);
                          return n;
                        })
                      }
                      className="py-2 rounded-xl text-xs font-bold border flex items-center justify-center gap-1.5"
                      style={{ borderColor: "var(--ka-border)", color: "var(--ka-text)" }}
                    >
                      Technical Analysis <ChevronDown size={13} className={`transition-transform ${techOpen ? "rotate-180" : ""}`} />
                    </button>
                  </div>

                  {sig && (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(formatSignalText(symbol, snap, sig));
                          setCopiedKey(key);
                          setTimeout(() => setCopiedKey(null), 2000);
                        }}
                        className="py-1.5 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1"
                        style={{ borderColor: "var(--ka-border)", color: "var(--ka-text)" }}
                      >
                        <Copy size={11} /> {copiedKey === key ? "Copied ✓" : "Copy"}
                      </button>
                      <button onClick={() => exportSignal(symbol, snap, sig)} className="py-1.5 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1" style={{ borderColor: "var(--ka-border)", color: "var(--ka-text)" }}>
                        <Download size={11} /> Export
                      </button>
                      <button
                        onClick={() => shareSignal(key, formatSignalText(symbol, snap, sig))}
                        className="py-1.5 rounded-lg text-[10px] font-bold border flex items-center justify-center gap-1"
                        style={{ borderColor: "var(--ka-border)", color: "var(--ka-text)" }}
                      >
                        <Share2 size={11} /> {sharedKey === key ? "Shared ✓" : "Share"}
                      </button>
                    </div>
                  )}

                  {/* Technical analysis grid (collapsible) */}
                  <AnimatePresence>
                    {techOpen && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">
                        <div className="rounded-xl p-3 space-y-2" style={{ background: "var(--ka-card-strong)", border: "1px solid var(--ka-border)" }}>
                          <div className="grid grid-cols-3 gap-2">
                            <Stat label="EMA 9" value={snap.ema9?.toFixed(2) ?? "—"} />
                            <Stat label="EMA 20" value={snap.ema20?.toFixed(2) ?? "—"} />
                            <Stat label="EMA 50" value={snap.ema50?.toFixed(2) ?? "—"} />
                            <Stat label="EMA 200" value={snap.ema200?.toFixed(2) ?? "—"} />
                            <Stat label="RSI (14)" value={snap.rsi14?.toFixed(1) ?? "—"} />
                            <Stat label="ADX (14)" value={snap.adx14?.toFixed(1) ?? "—"} />
                            <Stat label="ATR (14)" value={snap.atr14?.toFixed(2) ?? "—"} />
                            <Stat label="VWAP" value={snap.vwap?.toFixed(2) ?? "—"} />
                            <Stat label="Volume vs Avg" value={snap.volumeRatio !== null ? `${snap.volumeRatio}x` : "—"} />
                            <Stat label="MACD Line" value={snap.macd?.line.toFixed(3) ?? "—"} />
                            <Stat label="MACD Signal" value={snap.macd?.signal.toFixed(3) ?? "—"} />
                            <Stat label="MACD Hist" value={snap.macd?.histogram.toFixed(3) ?? "—"} color={snap.macd && snap.macd.histogram > 0 ? "#22C55E" : snap.macd && snap.macd.histogram < 0 ? "#EF4444" : undefined} />
                            <Stat label="Bollinger Upper" value={snap.bollinger?.upper.toFixed(2) ?? "—"} />
                            <Stat label="Bollinger Mid" value={snap.bollinger?.middle.toFixed(2) ?? "—"} />
                            <Stat label="Bollinger Lower" value={snap.bollinger?.lower.toFixed(2) ?? "—"} />
                            <Stat
                              label="SuperTrend"
                              value={snap.superTrend ? snap.superTrend.value.toFixed(2) : "—"}
                              color={snap.superTrend?.direction === "bullish" ? "#22C55E" : snap.superTrend?.direction === "bearish" ? "#EF4444" : undefined}
                            />
                            <Stat label="Momentum" value={snap.analysis.categories ? `${snap.analysis.categories.momentum.score}/100` : "—"} />
                            <Stat label="Volatility" value={snap.analysis.categories ? `${snap.analysis.categories.volatility.score}/100` : "—"} />
                          </div>
                          <div className="pt-2 border-t space-y-1" style={{ borderColor: "var(--ka-border)" }}>
                            <p className="text-[11px]">
                              <span className="font-bold">Structure:</span> {snap.structureLabel ?? "—"}
                              {snap.changeOfCharacter ? " (change of character)" : ""}
                            </p>
                            <p className="text-[11px]">
                              <span className="font-bold">Breakout:</span>{" "}
                              {snap.breakout ? `Confirmed (${snap.breakoutDirection})` : "None detected"}
                            </p>
                            <p className="text-[11px]">
                              <span className="font-bold">Price Action Pattern:</span> {snap.patternLabel ? snap.patternLabel.replace(/_/g, " ") : "None detected"}
                            </p>
                            {snap.supportResistanceNote && (
                              <p className="text-[11px]">
                                <span className="font-bold">Support/Resistance:</span> {snap.supportResistanceNote}
                              </p>
                            )}
                          </div>
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* AI reasoning panel */}
                  {sig && (
                    <div className="rounded-xl p-3 space-y-2" style={{ background: "var(--ka-card-strong)", border: `1px solid ${sig.aiError ? "rgba(239,68,68,0.3)" : "var(--ka-border)"}` }}>
                      <p className="text-[10px] font-bold uppercase flex items-center gap-1.5" style={{ color: "var(--ka-accent)" }}>
                        <Sparkles size={12} /> AI Reasoning (Llama 4 Scout)
                      </p>
                      {sig.aiLoading ? (
                        <p className="text-xs" style={{ color: "var(--ka-muted)" }}>
                          Analyzing market conditions…
                        </p>
                      ) : sig.aiError ? (
                        <p className="text-xs flex items-center gap-1.5" style={{ color: "#EF4444" }}>
                          <ShieldAlert size={12} /> {sig.aiError}
                        </p>
                      ) : sig.ai ? (
                        <div className="space-y-2 text-xs" style={{ color: "var(--ka-text)" }}>
                          <p>{sig.ai.reasoning}</p>
                          {sig.ai.bullishReasons.length > 0 && (
                            <ReasonList label="Bullish reasons" items={sig.ai.bullishReasons} color="#22C55E" />
                          )}
                          {sig.ai.bearishReasons.length > 0 && (
                            <ReasonList label="Bearish reasons" items={sig.ai.bearishReasons} color="#EF4444" />
                          )}
                          {sig.ai.riskFactors.length > 0 && <ReasonList label="Risk factors" items={sig.ai.riskFactors} color="#F59E0B" />}
                          {sig.ai.expectedMovement && (
                            <p>
                              <span className="font-bold">Expected movement:</span> {sig.ai.expectedMovement}
                            </p>
                          )}
                          {sig.ai.holdingDuration && (
                            <p className="flex items-center gap-1.5">
                              <Clock size={11} /> <span className="font-bold">Suggested holding:</span> {sig.ai.holdingDuration}
                            </p>
                          )}
                          {sig.ai.bestTimeframeNote && (
                            <p>
                              <span className="font-bold">Best timeframe:</span> {sig.ai.bestTimeframeNote}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs" style={{ color: "var(--ka-muted)" }}>
                          Tap "Ask AI Why" to get the AI's reasoning for this call.
                        </p>
                      )}
                    </div>
                  )}

                  {snap.analysis.reasons.length > 0 && (
                    <div className="space-y-1">
                      <p className="text-[10px] font-bold uppercase" style={{ color: "var(--ka-muted)" }}>
                        Technical Factors
                      </p>
                      {snap.analysis.reasons.slice(0, 5).map((r, i) => (
                        <p key={i} className="text-[11px] flex items-start gap-1.5" style={{ color: "var(--ka-muted)" }}>
                          <Target size={11} className="shrink-0 mt-0.5" style={{ color: "var(--ka-accent)" }} /> {r}
                        </p>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          );
        })}
      </div>

      <p className="text-[10px] leading-relaxed text-center px-4 pb-2" style={{ color: "var(--ka-muted)" }}>
        Educational reference only, not financial advice. Entry/stop/target/confidence numbers are always computed deterministically from real live data — Workers AI only explains them, it
        never invents or overrides a price level. Signals are independent per browser session and aren't shared with any other page on this site.
      </p>
    </div>
  );
}

function KumarTradeLogLine({ entry, liveLtp, isDark }: { entry: TradeLogEntry; liveLtp: number | null; isDark: boolean }) {
  const dulled = entry.closed;
  const effStop = effectiveStopFor(entry);
  const nextTarget = entry.targetsHit[1] ? entry.targets[2] : entry.targetsHit[0] ? entry.targets[1] : entry.targets[0];
  const legFloor = entry.targetsHit[1] ? entry.targets[1] : entry.targetsHit[0] ? entry.targets[0] : entry.entry;
  const entryTiming = !dulled && liveLtp !== null ? evaluateEntryTiming(legFloor, nextTarget, effStop, liveLtp) : null;
  return (
    <div className="rounded-lg px-2.5 py-2 transition-opacity" style={{ opacity: dulled ? 0.6 : 1, background: "var(--ka-card-strong)", border: "1px solid var(--ka-border)" }}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold">
          {entry.strike} {entry.optSide} · Entry ₹{entry.entry}
        </span>
        <span className="text-[10px] font-bold shrink-0" style={{ color: LOG_STATUS_COLOR[entry.status] }}>
          {LOG_STATUS_LABEL[entry.status]}
        </span>
      </div>
      <p className="text-[9px] mt-1" style={{ color: "var(--ka-muted)" }}>
        Called {fmtLogTime(entry.openedAt)}
        {entry.closedAt !== null ? ` · Closed ${fmtLogTime(entry.closedAt)}` : ""}
      </p>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1.5 text-[10px]" style={{ color: "var(--ka-muted)" }}>
        <KumarTargetTick label="T1" price={entry.targets[0]} hit={entry.targetsHit[0]} />
        <KumarTargetTick label="T2" price={entry.targets[1]} hit={entry.targetsHit[1]} />
        <KumarTargetTick label="T3" price={entry.targets[2]} hit={entry.targetsHit[2]} />
        <span>
          SL ₹{effStop}
          {effStop !== entry.stop && (
            <span style={{ opacity: 0.6 }}> (was ₹{entry.stop})</span>
          )}
        </span>
      </div>
      {!dulled && liveLtp !== null && (
        <p className="text-[10px] mt-1" style={{ color: "var(--ka-muted)" }}>
          Current premium: ₹{liveLtp}
        </p>
      )}
      {entryTiming && <EntryTimingBadge verdict={entryTiming} theme={isDark ? "dark" : "light"} className="mt-1.5" />}
    </div>
  );
}

function KumarTargetTick({ label, price, hit }: { label: string; price: number; hit: boolean }) {
  return (
    <span style={hit ? { color: "#22C55E", fontWeight: 600 } : undefined}>
      {hit ? "✓" : "○"} {label} ₹{price}
    </span>
  );
}

function DashCard({ label, value, icon: Icon, color, pulse }: { label: string; value: string; icon: typeof TrendingUp; color: string; pulse?: boolean }) {
  return (
    <div className="rounded-xl p-3" style={{ background: "var(--ka-card)", border: "1px solid var(--ka-border)" }}>
      <p className="text-[9px] uppercase font-bold flex items-center gap-1" style={{ color: "var(--ka-muted)" }}>
        <Icon size={11} className={pulse ? "animate-pulse" : ""} style={{ color }} /> {label}
      </p>
      <p className="text-sm font-black mt-0.5" style={{ color }}>
        {value}
      </p>
    </div>
  );
}

function ActionButton({
  icon: Icon,
  label,
  onClick,
  accent,
  spinning,
  isDark,
}: {
  icon: typeof Zap;
  label: string;
  onClick: () => void;
  accent?: string;
  spinning?: boolean;
  isDark: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className="rounded-xl py-2.5 text-[10px] font-bold flex flex-col items-center justify-center gap-1 border transition-transform active:scale-95"
      style={accent ? { background: accent, color: isDark ? "#07060C" : "#FFFFFF", borderColor: accent } : { background: "var(--ka-card)", borderColor: "var(--ka-border)", color: "var(--ka-text)" }}
    >
      <Icon size={15} className={spinning ? "animate-spin" : ""} />
      {label}
    </button>
  );
}

function Stat({ label, value, color }: { label: string; value: string; color?: string }) {
  return (
    <div className="rounded-lg px-2.5 py-2" style={{ background: "var(--ka-card-strong)", border: "1px solid var(--ka-border)" }}>
      <p className="text-[9px]" style={{ color: "var(--ka-muted)" }}>
        {label}
      </p>
      <p className="text-xs font-bold" style={{ color: color ?? "var(--ka-text)" }}>
        {value}
      </p>
    </div>
  );
}

function ReasonList({ label, items, color }: { label: string; items: string[]; color: string }) {
  return (
    <div>
      <p className="font-bold text-[11px]" style={{ color }}>
        {label}
      </p>
      {items.map((item, i) => (
        <p key={i} className="text-[11px] pl-2" style={{ color: "var(--ka-text)" }}>
          • {item}
        </p>
      ))}
    </div>
  );
}
