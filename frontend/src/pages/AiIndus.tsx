// AI-INDUS — the Rs 2,000 NET option-premium paper engine for MCX Crude Oil and Natural Gas.
//
// A separate page with its own history keys (AIINDUS-<symbol>), built from the AI-BEST 2000
// engine plus every fix the code audit asked for. AI-BEST 2000 itself is untouched.
// Paper only: this page never submits a broker order.

import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChevronDown, ShieldCheck, Target, TrendingDown, TrendingUp } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { useCandles, useHistory30m, useMarketStatus, useOptionsAnalytics } from "../api/hooks";
import { useBestBars } from "../hooks/aiBest/useBestBars";
import { effectiveStopFor, liveLtpFor, useEliteTradeLog } from "../hooks/useTradeLog";
import { useAppStore, type TradeLogEntry } from "../store/appStore";
import { CallReviewCard } from "../components/CallReviewCard";
import { PriceScale, ProfitEstimate } from "../components/CallCardKit";
import { reviewCall, medianWinnerMinutes } from "../utils/callReviewEngine";
import { mcxSessionAt } from "../utils/mcxSession";
import { sessionDayKey } from "../utils/tradeLogStats";
import { pickOption, expiryLabel } from "../utils/aiBest/options";
import { tradePlan } from "../utils/aiBest/target";
import { DEFAULT_COSTS, LOT_SIZE, TICK_SIZE } from "../utils/strategy/costs";
import {
  AI_INDUS, AI_INDUS_TIMEFRAMES, atrBefore, buildAiIndusFrames, aiIndusMoveGate, scanAiIndusTimeframes,
  pickAiIndusPrimary, type AiIndusOpportunity, type AiIndusSymbol, type AiIndusTimeframe,
} from "../utils/aiIndus";
import { aiIndusExit, aiIndusExitReason, aiIndusStop } from "../utils/aiIndusExit";
import type { Decision6 } from "../utils/timeframeEngine";
import type { Candle, OptionsAnalytics } from "../types";

const PREFIX = "AIINDUS";
const MARKET_NAME: Record<AiIndusSymbol, string> = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" };
const TF_LABEL: Record<AiIndusTimeframe, string> = { 1: "1m", 3: "3m", 5: "5m", 10: "10m", 15: "15m", 30: "30m", 60: "1h" };
const STATUS_LABEL: Record<TradeLogEntry["status"], string> = {
  running: "Running", sl_hit: "SL Hit", stopped_breakeven: "Breakeven", stopped_after_t1: "T2 locked", target3_hit: "T3 Hit",
  closed_manual: "Closed manually", closed_eod: "Session close", data_unknown: "Data incomplete · Unknown",
};

function statusOf(entry: TradeLogEntry): string {
  const reason = aiIndusExitReason(entry);
  if (reason === "time_stop") return "Time stop";
  if (reason === "pre_close") return "Pre-close exit";
  return STATUS_LABEL[entry.status];
}
function formatTime(ms: number | null): string {
  return ms === null ? "—" : new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, []);
  return now;
}
function StatTile({ label, value, tone = "text-slate-800" }: { label: string; value: string; tone?: string }) {
  return <div className="rounded-xl border border-slate-100 bg-slate-50 px-2.5 py-2"><p className="text-[9px] text-slate-400">{label}</p><p className={"mt-0.5 text-xs font-black " + tone}>{value}</p></div>;
}

function PaperCallCard({ symbol, entry, livePremium, chain, candles5, history }: { symbol: AiIndusSymbol; entry: TradeLogEntry; livePremium: number | null; chain: OptionsAnalytics | undefined; candles5: Candle[]; history: TradeLogEntry[] }) {
  const side = entry.optSide;
  const open = !entry.closed;
  const lotSize = LOT_SIZE[symbol];
  const exitValue = entry.closed ? (entry.exitPrice ?? entry.entry) : livePremium;
  const expiry = entry.meta?.reasons.find((r) => r.startsWith("Expiry:"))?.replace("Expiry:", "").trim() ?? "expiry not recorded";
  const tfText = entry.meta?.label.match(/AI-INDUS · (1|3|5|10|15|30|60)m/)?.[1] ?? "5";
  const timeframe = Number(tfText) as AiIndusTimeframe;
  const theta = chain && !chain.error ? (() => {
    const row = chain.rows.find((r) => r.strike === entry.strike);
    const leg = row ? (side === "CE" ? row.call : row.put) : null;
    return typeof leg?.theta === "number" && Number.isFinite(leg.theta) ? leg.theta : null;
  })() : null;
  const review = open ? reviewCall({
    optSide: side, direction: side === "CE" ? "bullish" : "bearish", entry: entry.entry,
    stop: effectiveStopFor(entry), targets: entry.targets, targetsHit: entry.targetsHit, current: livePremium,
    peak: entry.highWaterMark, openedAt: entry.openedAt, lotSize, goalRs: AI_INDUS.targetRs, thetaPerDay: theta,
    candles: candles5, medianWinnerMinutes: medianWinnerMinutes(history.filter((e) => e.closed)),
  }) : null;
  return (
    <section className={"overflow-hidden rounded-3xl border-l-8 bg-white shadow-md " + (side === "CE" ? "border-emerald-500" : "border-rose-500")}>
      <div className={"flex items-start justify-between gap-3 p-4 " + (side === "CE" ? "bg-gradient-to-br from-emerald-50 to-white" : "bg-gradient-to-br from-rose-50 to-white")}>
        <div className="min-w-0"><p className="text-[10px] font-bold uppercase text-slate-400">{MARKET_NAME[symbol]} · MCX OPTIONS · PAPER</p><p className={"flex items-center gap-1.5 text-lg font-black " + (side === "CE" ? "text-emerald-600" : "text-rose-600")}>{side === "CE" ? <TrendingUp size={18} /> : <TrendingDown size={18} />} {side} · AI-INDUS</p><p className="mt-0.5 text-sm font-bold text-slate-700">{entry.strike} {side} · Entry ₹{entry.entry.toFixed(2)} · {expiry}</p><p className="mt-0.5 text-[10px] text-slate-400">Created {formatTime(entry.openedAt)} · {TF_LABEL[timeframe]} trigger</p></div>
        <div className="shrink-0 text-center"><div className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-[11px] font-black text-white shadow">₹2,000</div><p className="mt-1 text-[9px] font-bold text-slate-400">NET / LOT · T1</p></div>
      </div>
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-3 gap-2">
          <StatTile label="Stop Loss" value={"₹" + effectiveStopFor(entry).toFixed(2)} tone="text-rose-600" />
          <StatTile label="Target 1" value={"₹" + entry.targets[0].toFixed(2)} tone="text-emerald-600" />
          <StatTile label="Target 2" value={"₹" + entry.targets[1].toFixed(2)} tone="text-emerald-600" />
          <StatTile label="Target 3" value={"₹" + entry.targets[2].toFixed(2)} tone="text-emerald-600" />
          <StatTile label="Live Premium" value={livePremium === null ? "—" : "₹" + livePremium.toFixed(2)} tone="text-indigo-600" />
          <StatTile label="Status" value={statusOf(entry)} tone={open ? "text-sky-600" : "text-slate-600"} />
        </div>
        <p className="text-[10px] text-slate-400">{lotSize.toLocaleString("en-IN")} units per lot · T1 is modelled net of configured charges/spread; actual fills can differ.</p>
        <PriceScale entry={entry} current={open ? livePremium : null} />
        {exitValue !== null && <ProfitEstimate trade={entry} current={exitValue} lotSize={lotSize} />}
        {review && <CallReviewCard review={review} />}
        <div className="rounded-xl border border-slate-100 bg-slate-50 p-3"><p className="text-[10px] font-black uppercase text-slate-500">Why this qualified</p><ul className="mt-1 space-y-1">{(entry.meta?.reasons ?? []).map((r) => <li key={r} className="text-[10px] leading-snug text-slate-600">• {r}</li>)}</ul></div>
      </div>
    </section>
  );
}

function PaperTracker({ symbol, opportunity, chain, chainAt, futuresPrice, atr15, pace, lot, canCreate, dataReason, minutesToClose, allOpportunities, candles5, now }: {
  symbol: AiIndusSymbol; opportunity: AiIndusOpportunity | null; chain: OptionsAnalytics | undefined; chainAt: number | null;
  futuresPrice: number | null; atr15: number | null; pace: number; lot: number | null; canCreate: boolean; dataReason: string | null;
  minutesToClose: number; allOpportunities: AiIndusOpportunity[]; candles5: Candle[]; now: number;
}) {
  const key = PREFIX + "-" + symbol;
  const allLogs = useAppStore((s) => s.tradeLogs);
  const setTradeLog = useAppStore((s) => s.setTradeLog);
  const history = allLogs[key] ?? [];
  const last = history[history.length - 1];
  const open = last && !last.closed ? last : null;
  const pick = useMemo(() => (!opportunity || futuresPrice === null || chainAt === null) ? null : pickOption(symbol, opportunity.side, chain, chainAt, futuresPrice, now), [opportunity, symbol, chain, chainAt, futuresPrice, now]);
  const plan = useMemo(() => {
    if (!opportunity || opportunity.stage !== "CONFIRMED" || !pick?.chosen || pick.T === null || pick.F === null || futuresPrice === null || lot === null) return null;
    return tradePlan({ side: opportunity.side, opt: pick.chosen, futures: futuresPrice, F: pick.F, T: pick.T, invalidation: opportunity.invalidation, atr5: atr15 ?? 0, pace, lot, tick: TICK_SIZE[symbol], minutesToClose, costs: DEFAULT_COSTS, s: { targetRs: AI_INDUS.targetRs, mode: "net", lots: 1 } });
  }, [opportunity, pick, futuresPrice, atr15, pace, lot, symbol, minutesToClose]);
  const moveGate = plan ? aiIndusMoveGate(plan.movePts, atr15) : null;
  const issuedToday = Object.entries(allLogs).filter(([name]) => name.startsWith(PREFIX + "-")).reduce((sum, [, list]) => sum + list.filter((entry) => sessionDayKey(entry.openedAt) === sessionDayKey(now)).length, 0);
  const dailyLoss = Object.entries(allLogs).filter(([name]) => name.startsWith(PREFIX + "-")).reduce((sum, [name, list]) => sum + list.filter((entry) => entry.closed && entry.closedAt !== null && sessionDayKey(entry.closedAt) === sessionDayKey(now) && (entry.status === "sl_hit" || entry.status === "closed_eod" || entry.status === "closed_manual")).reduce((loss, entry) => loss + Math.max(0, (entry.entry - (entry.exitPrice ?? entry.stop)) * LOT_SIZE[name.includes("NATURALGAS") ? "NATURALGAS" : "CRUDEOIL"]), 0), 0);
  const cooldown = last && last.closed && last.status === "sl_hit" && last.closedAt !== null && now - last.closedAt < AI_INDUS.cooldownMin * 60_000;
  const repeated = !!opportunity && history.some((entry) => entry.meta?.label === opportunity.eventKey);
  const block = !opportunity ? null
    : !canCreate ? (dataReason ?? "Data checks are not complete.")
      : open ? "An AI-INDUS option call is already running for this commodity."
        : opportunity.stage !== "CONFIRMED" ? "Breakout is WATCH only: candle confirmation has not passed."
          : !pick?.chosen ? (pick?.reasons[0] ?? "No liquid ATM/ITM option candidate.")
            : !plan ? "The ₹2,000 NET target cannot be modelled from this option."
              : !(plan.stop < plan.buy && plan.target > plan.buy) ? "Premium risk levels are invalid; paper call withheld."
                : !(plan.rr >= AI_INDUS.minRr) ? "Net reward:risk " + plan.rr + ":1 is below " + AI_INDUS.minRr + ":1."
                  : plan.timeExitMin < 10 ? "Too little session time remains for the estimated option move."
                    : moveGate && !moveGate.ok ? (moveGate.reason ?? "Move gate failed.")
                      : issuedToday >= AI_INDUS.dailyCalls ? "Daily paper-call limit reached (" + AI_INDUS.dailyCalls + " across both markets)."
                        : dailyLoss >= AI_INDUS.dailyLossRs ? "Daily paper loss limit reached (₹" + AI_INDUS.dailyLossRs.toLocaleString("en-IN") + ")."
                          : cooldown ? AI_INDUS.cooldownMin + "-minute cooldown after the last stop."
                            : repeated ? "This exact breakout event has already been recorded."
                              : null;
  const canIssue = !!opportunity && !block && !!pick?.chosen && !!plan;
  const meta = useMemo(() => {
    if (!opportunity || !plan || !pick?.chosen) return undefined;
    return {
      label: opportunity.eventKey,
      reasons: [
        ...opportunity.reasons, "Contract: " + pick.chosen.label, "Expiry: " + expiryLabel(pick.expiry),
        "Entry uses live ask + configured slippage: ₹" + plan.buy.toFixed(2),
        "T1 estimates ₹" + AI_INDUS.targetRs.toLocaleString("en-IN") + " NET / lot; underlying move " + plan.movePts.toFixed(2) + " points (" + (moveGate?.ratio === null || moveGate?.ratio === undefined ? "—" : moveGate.ratio) + " × ATR 15m, limit " + AI_INDUS.moveAtr15Max + ")",
        "Hard stop: entry − " + AI_INDUS.stopPoints + " premium points (₹" + aiIndusStop(plan.stop, plan.buy).toFixed(2) + "), or the invalidation premium if that is nearer",
        "Time stop " + AI_INDUS.timeStopMin + " min without T1; no holding inside the last " + AI_INDUS.preCloseMin + " min of the session",
        "Estimated max loss ₹" + plan.maxLossRs.toLocaleString("en-IN") + " / lot; net reward:risk " + plan.rr + ":1",
        "Estimated costs/spread/slippage ₹" + (plan.chargesRs + plan.spreadRs + plan.slippageRs).toLocaleString("en-IN"),
      ],
      confirmingTimeframes: allOpportunities.filter((item) => item.stage === "CONFIRMED" && item.side === opportunity.side).map((item) => TF_LABEL[item.timeframe]),
    };
  }, [opportunity, plan, pick, moveGate, allOpportunities]);
  const stop = canIssue && plan ? aiIndusStop(plan.stop, plan.buy) : null;
  const projection = canIssue && plan && pick?.chosen && opportunity && stop !== null
    ? { strike: pick.chosen.strike, optSide: opportunity.side, entry: plan.buy, stop, targets: [plan.target, plan.buy + (plan.target - plan.buy) * 1.6, plan.buy + (plan.target - plan.buy) * 2.25] as [number, number, number] }
    : null;
  const decision = canIssue && opportunity ? (opportunity.side === "CE" ? "STRONG BUY" : "STRONG SELL") as Decision6 : "WAIT";
  const tracked = useEliteTradeLog(key, decision, canIssue && opportunity ? opportunity.side : null, projection, chain, meta);
  const trackedLast = tracked[tracked.length - 1];
  const trackedOpen = !!trackedLast && !trackedLast.closed;
  const trackedPremium = trackedOpen && trackedLast ? liveLtpFor(chain, trackedLast.strike, trackedLast.optSide) : null;

  // The two AI-INDUS time exits, applied on top of the shared ladder.
  useEffect(() => {
    const latest = tracked[tracked.length - 1];
    if (!latest || latest.closed) return;
    const ltp = liveLtpFor(chain, latest.strike, latest.optSide);
    const closed = aiIndusExit(latest, ltp, now, mcxSessionAt(now));
    if (closed) setTradeLog(key, [...tracked.slice(0, -1), closed.entry]);
  }, [tracked, chain, now, key, setTradeLog]);

  return (
    <div className="space-y-3">
      {opportunity && <div className={"rounded-2xl border p-3 " + (opportunity.stage === "CONFIRMED" ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50")}>
        <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-black text-slate-800">{opportunity.side} · {TF_LABEL[opportunity.timeframe]} · {opportunity.method}</p><span className={"rounded-full px-2 py-1 text-[9px] font-black " + (opportunity.stage === "CONFIRMED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>{opportunity.stage}</span></div>
        <p className="mt-1 text-[10px] text-slate-600">{opportunity.side === "PE" ? "Support breakdown" : "Resistance breakout"} at ₹{opportunity.level.toFixed(2)} · reference close ₹{opportunity.triggerPrice.toFixed(2)}.</p>
        <p className="mt-1 text-[10px] text-slate-500">Setup strength {opportunity.strength}/100 · not a probability · relative volume {opportunity.relativeVolume === null ? "unavailable" : opportunity.relativeVolume + "x"} · ATR(15m) {atr15 === null ? "—" : atr15.toFixed(2)}.</p>
        {moveGate && moveGate.ratio !== null && <p className={"mt-1 text-[10px] font-semibold " + (moveGate.ok ? "text-emerald-700" : "text-rose-700")}>Move gate: ₹2,000 needs {moveGate.ratio} × ATR(15m) · limit {AI_INDUS.moveAtr15Max} ×.</p>}
        {block && <p className="mt-1 text-[10px] font-semibold text-amber-800">Option call not issued: {block}</p>}
      </div>}
      {trackedLast && <PaperCallCard symbol={symbol} entry={trackedLast} livePremium={trackedPremium} chain={chain} candles5={candles5} history={tracked} />}
      {!trackedLast && !opportunity && <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-4 text-center"><p className="text-xs font-black text-slate-600">No option call right now</p><p className="mt-1 text-[10px] text-slate-400">All seven timeframes are scanned. A paper option call appears only when a completed breakout, a liquid MCX contract and the ₹2,000 net plan pass every gate.</p></div>}
      {opportunity && !trackedLast && block && <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-black uppercase text-slate-500">Option feasibility</p><p className="mt-1 text-[10px] text-slate-600">{block} {pick?.reasons?.join(" · ")}</p></div>}
    </div>
  );
}

function MarketPanel({ symbol, now }: { symbol: AiIndusSymbol; now: number }) {
  const one = useBestBars(symbol);
  const five = useCandles(symbol, "5", { marked: true });
  const history30 = useHistory30m(symbol, true);
  const options = useOptionsAnalytics(symbol);
  const contracts = useQuery({ queryKey: ["ai-best-contracts"], queryFn: api.aiBestContracts, staleTime: 6 * 60 * 60_000, refetchInterval: false });
  const session = mcxSessionAt(now);
  const m1 = one.data?.candles ?? [];
  const c5 = five.data && "candles" in five.data ? five.data.candles ?? [] : [];
  const c30 = history30.data && "candles" in history30.data ? history30.data.candles ?? [] : [];
  const frames = useMemo(() => buildAiIndusFrames(m1, c5, c30, now), [m1, c5, c30, now]);
  const opportunities = useMemo(() => scanAiIndusTimeframes(symbol, frames), [symbol, frames]);
  const primary = pickAiIndusPrimary(opportunities);
  const bars5 = frames[5];
  const priceBars = frames[1].length ? frames[1] : bars5;
  const underlying = priceBars.length ? priceBars[priceBars.length - 1].close : null;
  const atr15 = frames[15].length ? atrBefore(frames[15], frames[15].length - 1) : null;
  const feed = one.data?.feed ?? null;
  const feedAt = feed?.dataAt ?? one.data?.asOf ?? null;
  const feedFresh = !!feed && (feed.source === "UPSTOX" || feed.source === "SHARED_CACHE") && feedAt !== null && now - feedAt <= 3 * 60_000;
  const last5Close = c5.length ? Date.parse(c5[c5.length - 1].date) + 5 * 60_000 : NaN;
  const feed5Fresh = Number.isFinite(last5Close) && last5Close <= now && now - last5Close <= 10 * 60_000;
  const chain = options.data && !options.data.error ? options.data : undefined;
  const chainAt = chain ? options.dataUpdatedAt || null : null;
  const chainFresh = !!chain && chainAt !== null && now - chainAt <= 2 * 60_000;
  const name5 = five.data && "tradingSymbol" in five.data ? five.data.tradingSymbol : null;
  const name1 = one.data?.symbol ?? feed?.contract ?? null;
  const namesKnown = !!name5 && !!name1;
  const mismatch = namesKnown && name5 !== name1;
  const qualityCutoff = now - 30 * 60_000;
  const incomplete = [...m1, ...c5].some((c) => !!c.rowCheck && Date.parse(c.date) >= qualityCutoff);
  const lot = contracts.data?.lots?.[symbol] ?? null;
  const lotOk = typeof lot === "number" && lot > 0;
  const dataOk = feedFresh && feed5Fresh && namesKnown && !mismatch && !incomplete && lotOk;
  const canCreate = session.isOpen && dataOk && chainFresh;
  const dataReason = !session.isOpen ? "MCX is closed; new paper entries pause."
    : !feedFresh ? "MCX one-minute feed is stale or unavailable."
      : !feed5Fresh ? "MCX five-minute feed is stale or unavailable."
        : !namesKnown ? "The one-minute and five-minute contract names are not both known."
          : mismatch ? "Contract mismatch: 1m " + name1 + " vs 5m " + name5 + "."
            : incomplete ? "A bad Upstox row was seen in the last 30 minutes."
              : !chainFresh ? "The live MCX option chain is stale or unavailable."
                : !lotOk ? "Exchange lot size is not verified." : null;
  const minutesToClose = Math.max(0, session.closeMin - session.minutes);
  const lastTwo = frames[1].slice(-2);
  const pace = lastTwo.length === 2 ? Math.max(Math.abs(lastTwo[1].close - lastTwo[0].close), (atr15 ?? 0) * 0.03) : Math.max((atr15 ?? 0) * 0.05, 0.01);
  const currentChain = chainFresh ? chain : undefined;

  return (
    <section className="space-y-3">
      <div className="rounded-2xl border border-sky-100 bg-white p-3 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2"><span className="text-xl">{symbol === "CRUDEOIL" ? "🛢️" : "🔥"}</span><div><p className="text-sm font-black text-slate-900">{MARKET_NAME[symbol]}</p><p className="text-[9px] text-slate-500">MCX futures reference · {name1 ?? "contract unknown"}</p></div></div>
          <span className={"rounded-full px-2 py-1 text-[9px] font-black " + (dataOk ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>{dataOk ? "FEED VERIFIED" : "CHECK DATA"}</span>
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2"><StatTile label="Underlying reference" value={underlying === null ? "—" : underlying.toFixed(2)} /><StatTile label="Option chain" value={chainFresh ? "Fresh" : "Unavailable"} tone={chainFresh ? "text-emerald-600" : "text-rose-600"} /></div>
        <p className="mt-2 text-[9px] text-slate-400">1m source: {feed?.source ?? "unknown"} · exchange data: {formatTime(feedAt)} · 5m contract: {name5 ?? "unknown"}</p>
        {dataReason && <p className="mt-2 rounded-lg bg-amber-50 p-2 text-[10px] font-semibold text-amber-800">{dataReason}</p>}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {AI_INDUS_TIMEFRAMES.map((tf) => {
          const item = opportunities.find((o) => o.timeframe === tf);
          const cellClass = item?.stage === "CONFIRMED" ? "border-emerald-200 bg-emerald-50" : item ? "border-amber-200 bg-amber-50" : "border-slate-100 bg-white";
          const sideClass = item?.side === "PE" ? "text-rose-600" : item?.side === "CE" ? "text-emerald-600" : "text-slate-300";
          return <div key={tf} className={"rounded-lg border p-1 text-center " + cellClass}><p className="text-[9px] font-black text-slate-600">{TF_LABEL[tf]}</p><p className={"text-[8px] font-bold " + sideClass}>{item ? item.side + (item.stage === "CONFIRMED" ? " ✓" : " …") : "—"}</p></div>;
        })}
      </div>
      <PaperTracker symbol={symbol} opportunity={primary} chain={currentChain} chainAt={chainAt} futuresPrice={underlying} atr15={atr15} pace={pace} lot={lotOk ? lot : null} canCreate={canCreate} dataReason={dataReason} minutesToClose={minutesToClose} allOpportunities={opportunities} candles5={c5} now={now} />
      {opportunities.length > 1 && <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-black uppercase text-slate-500">Other timeframe observations</p>{opportunities.slice(1, 5).map((item) => <p key={item.eventKey} className="mt-1 text-[10px] text-slate-600">{TF_LABEL[item.timeframe]} · {item.side} · {item.stage} · {item.method} · level {item.level.toFixed(2)}</p>)}</div>}
    </section>
  );
}

function HistoryLine({ symbol, entry }: { symbol: AiIndusSymbol; entry: TradeLogEntry }) {
  const result = entry.closed ? (entry.exitPrice !== undefined ? "₹" + entry.exitPrice.toFixed(2) : "—") : "running";
  return <div className="rounded-xl border border-slate-100 bg-white px-3 py-2">
    <div className="flex items-center justify-between gap-2"><p className="text-xs font-black text-slate-700">{entry.strike} {entry.optSide} · Entry ₹{entry.entry.toFixed(2)}</p><span className={"shrink-0 text-[9px] font-black " + (entry.status === "sl_hit" ? "text-rose-600" : entry.closed ? "text-emerald-600" : "text-sky-600")}>{statusOf(entry)}</span></div>
    <p className="mt-1 text-[9px] text-slate-400">{MARKET_NAME[symbol]} · Called {formatTime(entry.openedAt)}{entry.closedAt ? " · Closed " + formatTime(entry.closedAt) : ""} · Exit {result}</p>
    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-slate-500"><span className={entry.targetsHit[0] ? "font-bold text-emerald-600" : ""}>T1 ₹{entry.targets[0].toFixed(2)}</span><span className={entry.targetsHit[1] ? "font-bold text-emerald-600" : ""}>T2 ₹{entry.targets[1].toFixed(2)}</span><span className={entry.targetsHit[2] ? "font-bold text-emerald-600" : ""}>T3 ₹{entry.targets[2].toFixed(2)}</span><span>SL ₹{effectiveStopFor(entry).toFixed(2)}</span></div>
  </div>;
}

export function AiIndus() {
  const now = useClock();
  const { data: market } = useMarketStatus();
  const tradeLogs = useAppStore((s) => s.tradeLogs);
  const [historyOpen, setHistoryOpen] = useState(false);
  const rows = useMemo(() => {
    const out: { symbol: AiIndusSymbol; entry: TradeLogEntry }[] = [];
    for (const [key, entries] of Object.entries(tradeLogs)) {
      if (!key.startsWith(PREFIX + "-")) continue;
      const symbol: AiIndusSymbol = key.includes("NATURALGAS") ? "NATURALGAS" : "CRUDEOIL";
      for (const entry of entries) out.push({ symbol, entry });
    }
    return out.sort((a, b) => b.entry.openedAt - a.entry.openedAt);
  }, [tradeLogs]);
  const resolved = rows.filter(({ entry }) => entry.closed && ["sl_hit", "stopped_breakeven", "stopped_after_t1", "target3_hit"].includes(entry.status));
  const targetCount = resolved.filter(({ entry }) => entry.status === "stopped_after_t1" || entry.status === "target3_hit").length;
  const stopCount = resolved.filter(({ entry }) => entry.status === "sl_hit").length;
  const timeStops = rows.filter(({ entry }) => entry.closed && aiIndusExitReason(entry) !== null).length;
  const sessions = new Set(rows.map(({ entry }) => sessionDayKey(entry.openedAt))).size;
  const callsPerSession = sessions ? Math.round((rows.length / sessions) * 10) / 10 : 0;
  const sessionsNeeded = callsPerSession > 0 ? Math.ceil(200 / callsPerSession) : null;

  return <div className="-mx-4 -mt-4 min-h-screen space-y-4 bg-[#F4F7FB] px-3 pb-8 pt-3 text-slate-800">
    <header className="rounded-3xl border border-sky-100 bg-gradient-to-br from-sky-100 via-cyan-50 to-violet-100 p-4 shadow-md">
      <div className="flex items-center justify-between gap-2"><div><p className="text-[11px] font-black text-blue-700">Kumar Signals Pro</p><p className="text-[10px] font-semibold text-slate-500">MCX Crude Oil &amp; Natural Gas · CE/PE Options</p></div><span className={"rounded-full px-2.5 py-1 text-[9px] font-black " + (market?.isOpen ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600")}>{market?.isOpen ? "MCX OPEN" : "MCX CLOSED"}</span></div>
      <h1 className="mt-2 text-2xl font-black tracking-tight text-slate-950">AI-<span className="bg-gradient-to-r from-blue-700 via-indigo-600 to-violet-600 bg-clip-text text-transparent">INDUS</span></h1>
      <p className="text-[11px] leading-relaxed text-slate-600">Multi-timeframe support breakdown and resistance breakout scanner with the audit fixes built in: a 1.2 × ATR(15m) move gate, a 10-point premium stop, a 45-minute time stop and a 15-minute pre-close exit. Futures are reference data only; every published call is an MCX option premium paper call.</p>
      <div className="mt-3 flex flex-wrap gap-1.5 text-[9px] font-black"><span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-900">1m · 3m · 5m · 10m · 15m · 30m · 1h</span><span className="rounded-full bg-indigo-100 px-2.5 py-1 text-indigo-900">₹2,000 NET / lot at T1</span><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-900">PAPER ONLY · NO ORDERS</span></div>
    </header>
    <section className="rounded-2xl border border-amber-200 bg-amber-50 p-3"><p className="flex items-center gap-1.5 text-[11px] font-black text-amber-900"><ShieldCheck size={14} /> Separate paper engine</p><p className="mt-1 text-[10px] leading-relaxed text-amber-800">AI-INDUS keeps its own history keys (AIINDUS-…) and never submits broker orders. AI-BEST 2000 and AI-BEST V1 are unchanged. New rules are not yet validated; historical probabilities stay blank until this engine builds resolved paper history.</p></section>
    <div className="space-y-4"><MarketPanel symbol="CRUDEOIL" now={now} /><MarketPanel symbol="NATURALGAS" now={now} /></div>

    <section className="rounded-3xl bg-white p-4 shadow-md">
      <p className="mb-2 flex items-center gap-1.5 text-xs font-black uppercase text-slate-600"><Target size={14} className="text-orange-500" /> The honest maths</p>
      <div className="grid grid-cols-3 gap-2"><StatTile label="Calls issued" value={String(rows.length)} /><StatTile label="Resolved" value={String(resolved.length)} /><StatTile label="Target exits" value={String(targetCount)} tone="text-emerald-600" /><StatTile label="SL exits" value={String(stopCount)} tone="text-rose-600" /><StatTile label="Time / pre-close exits" value={String(timeStops)} /><StatTile label="Calls per session" value={String(callsPerSession)} /></div>
      <p className="mt-2 text-[10px] leading-relaxed text-slate-500">₹2,000 NET per lot = 20 premium points on the 100-barrel Crude lot, and about 1.7 points on the 1,250-unit Gas lot. 100 wins = 2,000 points. At a 50% win rate that is about 200 calls; at the {AI_INDUS.dailyCalls}-call daily cap it is about 67 sessions. At the pace so far ({callsPerSession} calls per session) 200 calls needs about {sessionsNeeded === null ? "—" : sessionsNeeded} sessions. This is arithmetic, not a forecast.</p>
    </section>

    <section className="rounded-3xl bg-white p-4 shadow-md"><p className="mb-1 flex items-center gap-1.5 text-xs font-black uppercase text-slate-600"><CalendarDays size={14} className="text-violet-500" /> Call History — Both Symbols</p><p className="mb-3 text-[10px] text-slate-400">Every AI-INDUS paper option call, newest first, with contract, expiry, targets, stop and final result.</p>
      {rows.length === 0 ? <p className="py-4 text-center text-xs text-slate-400">No paper calls issued yet. This history records a call as soon as its complete option plan passes.</p> : <div className="space-y-2">{(historyOpen ? rows : rows.slice(0, 6)).map(({ symbol, entry }) => <HistoryLine key={entry.id} symbol={symbol} entry={entry} />)}{rows.length > 6 && <button onClick={() => setHistoryOpen((value) => !value)} className="flex w-full items-center justify-center gap-1 py-2 text-[11px] font-black text-orange-600">{historyOpen ? "Show less" : "Show all " + rows.length} <ChevronDown size={13} className={historyOpen ? "rotate-180" : ""} /></button>}</div>}
    </section>
    <p className="px-3 pb-2 text-center text-[9px] leading-relaxed text-slate-400">Educational paper simulation only, not financial advice. Futures are reference-only. Every call is an MCX CE/PE option contract. Actual fills, spread, IV, theta and slippage can differ from the model.</p>
  </div>;
}
