import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ShieldCheck, Target, TrendingDown, TrendingUp, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { useCandles, useHistory30m, useLedger, useMarketStatus, useOptionsAnalytics } from "../api/hooks";
import { useBestBars } from "../hooks/aiBest/useBestBars";
import { effectiveStopFor, liveLtpFor, useEliteTradeLog } from "../hooks/useTradeLog";
import { useAppStore, type TradeLogEntry } from "../store/appStore";
import { CallReviewCard } from "../components/CallReviewCard";
import { PriceScale, ProfitEstimate, tickMarks } from "../components/CallCardKit";
import { reviewCall, medianWinnerMinutes } from "../utils/callReviewEngine";
import { mcxSessionAt } from "../utils/mcxSession";
import { sessionDayKey } from "../utils/tradeLogStats";
import { pickOption, expiryLabel } from "../utils/aiBest/options";
import { tradePlan } from "../utils/aiBest/target";
import { DEFAULT_COSTS, TICK_SIZE } from "../utils/strategy/costs";
import { AI_BEST_2000_TIMEFRAMES, atrBefore, buildAiBest2000Frames, calculateAiBest2000TargetRates, classifyAiBest2000Feed, isOpenAiBest2000Call, scanAiBest2000Timeframes, type AiBest2000FeedState, type AiBest2000Opportunity, type AiBest2000Side, type AiBest2000Symbol, type AiBest2000Timeframe } from "../utils/aiBest2000";
import type { Decision6 } from "../utils/timeframeEngine";
import type { Candle, OptionsAnalytics } from "../types";

const PREFIX = "AIBEST2000";
const MARKET_NAME: Record<AiBest2000Symbol, string> = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" };
const TF_LABEL: Record<AiBest2000Timeframe, string> = { 1: "1m", 3: "3m", 5: "5m", 10: "10m", 15: "15m", 30: "30m", 60: "1h" };
const STATUS_LABEL: Record<TradeLogEntry["status"], string> = {
  running: "Running", sl_hit: "SL Hit", stopped_breakeven: "Breakeven", stopped_after_t1: "T2 locked", target3_hit: "T3 Hit",
  closed_manual: "Closed manually", closed_eod: "Session close", data_unknown: "Data incomplete · Unknown",
};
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

function TargetHistory({ entries, side, timeframe }: { entries: TradeLogEntry[]; side: AiBest2000Side; timeframe: AiBest2000Timeframe }) {
  const stats = useMemo(() => calculateAiBest2000TargetRates(entries, side, timeframe), [entries, side, timeframe]);
  return (
    <section className="space-y-2 rounded-xl border border-sky-100 bg-sky-50/60 p-3">
      <div className="flex items-start justify-between gap-2"><div><p className="text-[10px] font-black uppercase tracking-wide text-sky-800">Historical target-hit record</p><p className="text-[9px] text-slate-500">{side} · {TF_LABEL[timeframe]} · same rule version</p></div><span className="rounded-full bg-white px-2 py-1 text-[9px] font-black text-slate-600">{stats.earlySample ? "EARLY SAMPLE" : "HISTORY ≥ 30"}</span></div>
      <div className="grid grid-cols-3 gap-2">
        {stats.rates.map((r) => <div key={r.target} className="rounded-lg border border-slate-100 bg-white p-2 text-center"><p className="text-[9px] font-black text-slate-500">{r.target}</p><p className="text-lg font-black text-slate-900 tabular-nums">{r.percentage === null ? "—" : r.percentage + "%"}</p><p className="text-[8px] text-slate-500">{r.hits}/{r.samples} reached</p>{r.low !== null && r.high !== null && <p className="text-[8px] text-slate-400">95% {r.low.toFixed(0)}–{r.high.toFixed(0)}%</p>}</div>)}
      </div>
      <p className="text-[9px] leading-relaxed text-slate-500">{stats.samples === 0 ? "Insufficient history. No probability is invented. Values appear after comparable paper calls resolve." : "Observed target-touch frequencies from " + stats.samples + " resolved calls; not guaranteed future probabilities."}</p>
    </section>
  );
}

function PaperCallCard({ symbol, entry, livePremium, chain, candles5, history }: { symbol: AiBest2000Symbol; entry: TradeLogEntry; livePremium: number | null; chain: OptionsAnalytics | undefined; candles5: Candle[]; history: TradeLogEntry[]; }) {
  const side = entry.optSide;
  const open = !entry.closed;
  const lotSize = symbol === "CRUDEOIL" ? 100 : 1250;
  const exitValue = entry.closed ? (entry.exitPrice ?? entry.entry) : livePremium;
  const expiry = entry.meta?.reasons.find((r) => r.startsWith("Expiry:"))?.replace("Expiry:", "").trim() ?? "expiry not recorded";
  const tfText = entry.meta?.label.match(/AI-BEST 2000 · (1|3|5|10|15|30|60)m/)?.[1] ?? "5";
  const timeframe = Number(tfText) as AiBest2000Timeframe;
  const theta = chain && !chain.error ? (() => {
    const row = chain.rows.find((r) => r.strike === entry.strike);
    const leg = row ? (side === "CE" ? row.call : row.put) : null;
    return typeof leg?.theta === "number" && Number.isFinite(leg.theta) ? leg.theta : null;
  })() : null;
  const review = open ? reviewCall({
    optSide: side, direction: side === "CE" ? "bullish" : "bearish", entry: entry.entry,
    stop: effectiveStopFor(entry), targets: entry.targets, targetsHit: entry.targetsHit, current: livePremium,
    peak: entry.highWaterMark, openedAt: entry.openedAt, lotSize, goalRs: 2000, thetaPerDay: theta,
    candles: candles5, medianWinnerMinutes: medianWinnerMinutes(history.filter((e) => e.closed)),
  }) : null;
  return (
    <section className={"overflow-hidden rounded-3xl border-l-8 bg-white shadow-md " + (side === "CE" ? "border-emerald-500" : "border-rose-500")}>
      <div className={"flex items-start justify-between gap-3 p-4 " + (side === "CE" ? "bg-gradient-to-br from-emerald-50 to-white" : "bg-gradient-to-br from-rose-50 to-white")}>
        <div className="min-w-0"><p className="text-[10px] font-bold uppercase text-slate-400">{MARKET_NAME[symbol]} · MCX OPTIONS · PAPER</p><p className={"flex items-center gap-1.5 text-lg font-black " + (side === "CE" ? "text-emerald-600" : "text-rose-600")}>{side === "CE" ? <TrendingUp size={18}/> : <TrendingDown size={18}/>} {side} QUICK WIN</p><p className="mt-0.5 text-sm font-bold text-slate-700">{entry.strike} {side} · Entry ₹{entry.entry.toFixed(2)} · {expiry}</p><p className="mt-0.5 text-[10px] text-slate-400">Created {formatTime(entry.openedAt)} · {TF_LABEL[timeframe]} trigger</p></div>
        <div className="shrink-0 text-center"><div className="flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-br from-blue-600 to-violet-600 text-[11px] font-black text-white shadow">₹2,000</div><p className="mt-1 text-[9px] font-bold text-slate-400">NET / LOT · T1</p></div>
      </div>
      <div className="space-y-3 p-4">
        <div className="grid grid-cols-3 gap-2">
          <StatTile label="Stop Loss" value={"₹" + effectiveStopFor(entry).toFixed(2)} tone="text-rose-600"/>
          <StatTile label="Target 1" value={"₹" + entry.targets[0].toFixed(2)} tone="text-emerald-600"/>
          <StatTile label="Target 2" value={"₹" + entry.targets[1].toFixed(2)} tone="text-emerald-600"/>
          <StatTile label="Target 3" value={"₹" + entry.targets[2].toFixed(2)} tone="text-emerald-600"/>
          <StatTile label="Live Premium" value={livePremium === null ? "—" : "₹" + livePremium.toFixed(2)} tone="text-indigo-600"/>
          <StatTile label="Status" value={STATUS_LABEL[entry.status]} tone={open ? "text-sky-600" : "text-slate-600"}/>
        </div>
        <p className="text-[10px] text-slate-400">{lotSize.toLocaleString("en-IN")} units per lot · T1 is modelled net of configured charges/spread; actual fills can differ.</p>
        <PriceScale entry={entry} current={open ? livePremium : null}/>
        {exitValue !== null && <ProfitEstimate trade={entry} current={exitValue} lotSize={lotSize}/>}
        <TargetHistory entries={history} side={side} timeframe={timeframe}/>
        {review && <CallReviewCard review={review}/>}
        <div className="rounded-xl border border-slate-100 bg-slate-50 p-3"><p className="text-[10px] font-black uppercase text-slate-500">Why this qualified</p><ul className="mt-1 space-y-1">{(entry.meta?.reasons ?? []).map((r) => <li key={r} className="text-[10px] leading-snug text-slate-600">• {r}</li>)}</ul></div>
      </div>
    </section>
  );
}

function PaperTracker({ symbol, opportunity, chain, chainAt, futuresPrice, atr5, pace, lot, canCreate, dataReason, minutesToClose, allOpportunities, candles5, now }: {
  symbol: AiBest2000Symbol; opportunity: AiBest2000Opportunity | null; chain: OptionsAnalytics | undefined; chainAt: number | null;
  futuresPrice: number | null; atr5: number | null; pace: number; lot: number | null; canCreate: boolean; dataReason: string | null;
  minutesToClose: number; allOpportunities: AiBest2000Opportunity[]; candles5: Candle[]; now: number;
}) {
  const key = PREFIX + "-" + symbol;
  const allLogs = useAppStore((s) => s.tradeLogs);
  const history = allLogs[key] ?? [];
  const last = history[history.length - 1];
  const open = last && !last.closed ? last : null;
  const pick = useMemo(() => (!opportunity || futuresPrice === null || chainAt === null) ? null : pickOption(symbol, opportunity.side, chain, chainAt, futuresPrice, now), [opportunity, symbol, chain, chainAt, futuresPrice, now]);
  const plan = useMemo(() => {
    if (!opportunity || opportunity.stage !== "CONFIRMED" || !pick?.chosen || pick.T === null || pick.F === null || futuresPrice === null || atr5 === null || lot === null) return null;
    return tradePlan({ side: opportunity.side, opt: pick.chosen, futures: futuresPrice, F: pick.F, T: pick.T, invalidation: opportunity.invalidation, atr5, pace, lot, tick: TICK_SIZE[symbol], minutesToClose, costs: DEFAULT_COSTS, s: { targetRs: 2000, mode: "net", lots: 1, stopRiskCapRs: 1000 } });
  }, [opportunity, pick, futuresPrice, atr5, pace, lot, symbol, minutesToClose]);
  const moveAtr = plan && opportunity?.atr ? plan.movePts / opportunity.atr : null;
  const issuedToday = Object.entries(allLogs).filter(([name]) => name.startsWith(PREFIX + "-")).reduce((sum, [, list]) => sum + list.filter((entry) => sessionDayKey(entry.openedAt) === sessionDayKey(now)).length, 0);
  const issuedTodayThisSymbol = history.filter((entry) => sessionDayKey(entry.openedAt) === sessionDayKey(now)).length;
  const dailyLoss = Object.entries(allLogs).filter(([name]) => name.startsWith(PREFIX + "-")).reduce((sum, [name, list]) => sum + list.filter((entry) => entry.closed && entry.closedAt !== null && sessionDayKey(entry.closedAt) === sessionDayKey(now) && (entry.status === "sl_hit" || entry.status === "closed_eod")).reduce((loss, entry) => loss + Math.max(0, (entry.entry - (entry.exitPrice ?? entry.stop)) * (name.includes("NATURALGAS") ? 1250 : 100)), 0), 0);
  const cooldown = last && last.closed && last.status === "sl_hit" && last.closedAt !== null && now - last.closedAt < 5 * 60_000;
  const repeated = !!opportunity && history.some((entry) => entry.meta?.label === opportunity.eventKey);
  const block = !opportunity ? null
    : !canCreate ? (dataReason ?? "Data checks are not complete.")
      : open ? "An AI-BEST 2000 option call is already running for this commodity."
        : opportunity.stage !== "CONFIRMED" ? "Breakout is WATCH only: candle/volume confirmation has not passed."
          : !pick?.chosen ? (pick?.reasons[0] ?? "No liquid ATM/ITM option candidate.")
            : !plan ? "The ₹2,000 NET target cannot be modelled within the ₹1,000 maximum net stop-risk per lot, or the option/underlying price model is unavailable."
              : !(plan.stop < plan.buy && plan.target > plan.buy) ? "Premium risk levels are invalid; paper call withheld."
                : !(plan.rr >= 1.2) ? "Net reward:risk " + plan.rr + ":1 is below 1.2:1."
                  : plan.timeExitMin < 10 ? "Too little session time remains for the estimated option move."
                    : moveAtr !== null && moveAtr > 6 ? "₹2,000 NET needs " + moveAtr.toFixed(1) + " trigger-timeframe ATR; limit 6."
                      : issuedToday >= 6 || issuedTodayThisSymbol >= 3 ? "Daily paper-call limit reached (maximum 6 total, 3 per commodity)."
                        : dailyLoss >= 4000 ? "Daily paper loss limit reached (₹4,000)."
                          : cooldown ? "5-minute cooldown after the last stop."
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
        "T1 estimates ₹2,000 NET / lot; underlying move " + plan.movePts.toFixed(2) + " points (" + (moveAtr === null ? "—" : moveAtr.toFixed(1)) + " trigger-timeframe ATR)",
        "Estimated max loss ₹" + plan.maxLossRs.toLocaleString("en-IN") + " / lot; net reward:risk " + plan.rr + ":1",
        "Stop policy: maximum modelled net loss ₹1,000 per lot; structural invalidation must fit inside this cap.",
        "Estimated costs/spread/slippage ₹" + (plan.chargesRs + plan.spreadRs + plan.slippageRs).toLocaleString("en-IN"),
      ],
      confirmingTimeframes: allOpportunities.filter((item) => item.stage === "CONFIRMED" && item.side === opportunity.side).map((item) => TF_LABEL[item.timeframe]),
    };
  }, [opportunity, plan, pick, moveAtr, allOpportunities]);
  const projection = canIssue && plan && pick?.chosen && opportunity
    ? { strike: pick.chosen.strike, optSide: opportunity.side, entry: plan.buy, stop: plan.stop, targets: [plan.target, plan.buy + (plan.target - plan.buy) * 1.6, plan.buy + (plan.target - plan.buy) * 2.25] as [number, number, number] }
    : null;
  const decision = canIssue && opportunity ? (opportunity.side === "CE" ? "STRONG BUY" : "STRONG SELL") as Decision6 : "WAIT";
  const tracked = useEliteTradeLog(key, decision, canIssue && opportunity ? opportunity.side : null, projection, chain, meta);
  const trackedLast = tracked[tracked.length - 1];
  const trackedOpen = isOpenAiBest2000Call(trackedLast);
  const justClosedSameSetup = !!trackedLast?.closed && (!opportunity || trackedLast.meta?.label === opportunity.eventKey);
  const trackedPremium = trackedOpen && trackedLast ? liveLtpFor(chain, trackedLast.strike, trackedLast.optSide) : null;

  return (
    <div className="space-y-3">
      {opportunity && !justClosedSameSetup && <div className={"rounded-2xl border p-3 " + (opportunity.stage === "CONFIRMED" ? "border-emerald-200 bg-emerald-50" : "border-amber-200 bg-amber-50")}>
        <div className="flex items-center justify-between gap-2"><p className="text-[11px] font-black text-slate-800">{opportunity.side} · {TF_LABEL[opportunity.timeframe]} · {opportunity.method}</p><span className={"rounded-full px-2 py-1 text-[9px] font-black " + (opportunity.stage === "CONFIRMED" ? "bg-emerald-100 text-emerald-800" : "bg-amber-100 text-amber-800")}>{opportunity.stage}</span></div>
        <p className="mt-1 text-[10px] text-slate-600">{opportunity.side === "PE" ? "Support breakdown" : "Resistance breakout"} at ₹{opportunity.level.toFixed(2)} · reference close ₹{opportunity.triggerPrice.toFixed(2)}.</p>
        <p className="mt-1 text-[10px] text-slate-500">Setup strength {opportunity.strength}/100 · not a probability · relative volume {opportunity.relativeVolume === null ? "unavailable" : opportunity.relativeVolume + "x"}.</p>
        {block && <p className="mt-1 text-[10px] font-semibold text-amber-800">Option call not issued: {block}</p>}
      </div>}
      {trackedOpen && trackedLast && <PaperCallCard symbol={symbol} entry={trackedLast} livePremium={trackedPremium} chain={chain} candles5={candles5} history={tracked}/>}
      {justClosedSameSetup && <div className="rounded-2xl border border-slate-200 bg-white p-4 text-center"><p className="text-xs font-black text-slate-700">Last call closed · {trackedLast?.status ? STATUS_LABEL[trackedLast.status] : "Closed"}</p><p className="mt-1 text-[10px] text-slate-500">The call has been saved in Call Log History. Waiting for a fresh setup.</p></div>}
      {!trackedOpen && !opportunity && !justClosedSameSetup && <div className="rounded-2xl border border-cyan-200 bg-gradient-to-br from-cyan-50 via-white to-indigo-50 p-4 text-center shadow-sm"><span className="mx-auto mb-2 flex h-9 w-9 items-center justify-center rounded-full bg-indigo-100 text-lg">◉</span><p className="text-xs font-black text-indigo-900">SCANNER ACTIVE · NO VALID OPTION CALL</p><p className="mt-1 text-[10px] text-slate-600">Market data and all seven timeframes are monitored. No setup has passed every candle, option-liquidity and risk check yet.</p><p className="mt-2 text-[9px] font-bold text-emerald-700">This is not a feed failure. Waiting for a qualified setup.</p></div>}
      {opportunity && !justClosedSameSetup && !trackedOpen && block && <div className="rounded-xl border border-slate-200 bg-white p-3"><p className="text-[10px] font-black uppercase text-slate-500">Option feasibility</p><p className="mt-1 text-[10px] text-slate-600">{block} {pick?.reasons?.join(" · ")}</p>{pick?.cands?.length ? <div className="mt-2 space-y-1 border-t border-slate-100 pt-2">{pick.cands.map((candidate) => <p key={candidate.strike} className="text-[9px] text-slate-500">{candidate.moneyness} {candidate.strike} {candidate.side}: {candidate.ok ? "eligible" : candidate.reasons.join(", ")}</p>)}</div> : null}</div>}
    </div>
  );
}

function ageLabel(at: number | null, now: number): string {
  if (at === null || !Number.isFinite(at) || at <= 0) return "not received";
  const seconds = Math.max(0, Math.floor((now - at) / 1000));
  if (seconds < 10) return "just now";
  if (seconds < 60) return seconds + "s ago";
  const minutes = Math.floor(seconds / 60);
  return minutes < 60 ? minutes + "m ago" : Math.floor(minutes / 60) + "h " + (minutes % 60) + "m ago";
}
function FeedPulse({ state }: { state: AiBest2000FeedState }) {
  const live = state === "RECEIVED";
  return <span className="relative flex h-3 w-3 shrink-0">{live && <span className="absolute h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70"/>}<span className={"relative h-3 w-3 rounded-full " + (live ? "bg-emerald-500" : state === "STALE" ? "bg-amber-500" : "bg-slate-300")}/></span>;
}
function FeedTile({ title, state, value, detail, age }: { title: string; state: AiBest2000FeedState; value: string; detail: string; age: string }) {
  const palette = state === "RECEIVED" ? "border-emerald-200 from-emerald-50 to-white text-emerald-800" : state === "STALE" ? "border-amber-200 from-amber-50 to-white text-amber-800" : "border-slate-200 from-slate-50 to-white text-slate-500";
  return <div className={"min-w-0 rounded-2xl border bg-gradient-to-br p-3 shadow-sm " + palette}><div className="flex items-center justify-between gap-1"><p className="truncate text-[10px] font-black uppercase">{title}</p><FeedPulse state={state}/></div><p className="mt-2 text-xs font-black">{value}</p><p className="mt-1 truncate text-[9px] text-slate-600">{detail}</p><p className="mt-1 text-[8px] font-bold text-slate-400">{age}</p></div>;
}

function MarketPanel({ symbol, now }: { symbol: AiBest2000Symbol; now: number }) {
  const one = useBestBars(symbol);
  const five = useCandles(symbol, "5", { marked: true });
  const history30 = useHistory30m(symbol, true);
  const options = useOptionsAnalytics(symbol);
  const contracts = useQuery({ queryKey: ["ai-best-contracts"], queryFn: api.aiBestContracts, staleTime: 6 * 60 * 60_000, refetchInterval: false });
  const session = mcxSessionAt(now);
  const m1 = one.data?.candles ?? [];
  const c5 = five.data && "candles" in five.data ? five.data.candles ?? [] : [];
  const c30 = history30.data && "candles" in history30.data ? history30.data.candles ?? [] : [];
  const frames = useMemo(() => buildAiBest2000Frames(m1, c5, c30, now), [m1, c5, c30, now]);
  const opportunities = useMemo(() => scanAiBest2000Timeframes(symbol, frames), [symbol, frames]);
  const primary = opportunities.find((item) => item.stage === "CONFIRMED") ?? opportunities[0] ?? null;
  const bars5 = frames[5];
  const priceBars = frames[1].length ? frames[1] : bars5;
  const underlying = priceBars.length ? priceBars[priceBars.length - 1].close : null;
  const atr5 = bars5.length ? atrBefore(bars5, bars5.length - 1) : null;

  const feed = one.data?.feed ?? null;
  const feedAt = feed?.dataAt ?? one.data?.asOf ?? null;
  const feedState = classifyAiBest2000Feed(!!feed && (feed.source === "UPSTOX" || feed.source === "SHARED_CACHE"), feedAt, now, 3 * 60_000);
  // frames[5] contains completed 5-minute bars only; the current forming candle is deliberately excluded.
  const last5 = frames[5];
  const last5Close = last5.length ? Date.parse(last5[last5.length - 1].date) + 5 * 60_000 : null;
  const fiveState = classifyAiBest2000Feed(last5.length > 0, last5Close, now, 10 * 60_000);
  const chain = options.data && !options.data.error ? options.data : undefined;
  const chainAt = chain ? options.dataUpdatedAt || null : null;
  const chainState = classifyAiBest2000Feed(!!chain && !options.isError, chainAt, now, 2 * 60_000);
  const name5 = five.data && "tradingSymbol" in five.data ? five.data.tradingSymbol : null;
  const name1 = one.data?.symbol ?? feed?.contract ?? null;
  const namesKnown = !!name5 && !!name1;
  const mismatch = namesKnown && name5 !== name1;
  const qualityCutoff = now - 2 * 60 * 60_000;
  const incomplete = [...m1, ...c5].some((c) => !!c.rowCheck && Date.parse(c.date) >= qualityCutoff);
  const lot = contracts.data?.lots?.[symbol] ?? null;
  const lotOk = typeof lot === "number" && lot > 0;
  const contractState: AiBest2000FeedState = !namesKnown ? "WAITING" : mismatch ? "STALE" : "RECEIVED";
  const lotState: AiBest2000FeedState = lotOk && !contracts.isError ? "RECEIVED" : contracts.isError ? "STALE" : "WAITING";
  const received = [feedState, fiveState, chainState, contractState, lotState].filter((v) => v === "RECEIVED").length;
  const dataOk = feedState === "RECEIVED" && fiveState === "RECEIVED" && contractState === "RECEIVED" && !incomplete && lotOk;
  const canCreate = session.isOpen && dataOk && chainState === "RECEIVED";
  const dataReason = !session.isOpen ? "MCX is closed; new paper entries pause."
    : feedState !== "RECEIVED" ? "MCX one-minute feed is stale or unavailable."
      : fiveState !== "RECEIVED" ? "MCX five-minute feed is stale or unavailable."
        : !namesKnown ? "The one-minute and five-minute contract names are not both known."
          : mismatch ? "Contract mismatch: 1m " + name1 + " vs 5m " + name5 + "."
            : incomplete ? "Recent Upstox candle rows are incomplete."
              : chainState !== "RECEIVED" ? "The live MCX option chain is stale or unavailable."
                : !lotOk ? "Exchange lot size is not verified." : null;
  const minutesToClose = Math.max(0, session.closeMin - session.minutes);
  const lastTwo = frames[1].slice(-2);
  const pace = lastTwo.length === 2 ? Math.max(Math.abs(lastTwo[1].close - lastTwo[0].close), (atr5 ?? 0) * 0.03) : Math.max((atr5 ?? 0) * 0.05, 0.01);
  const currentChain = chainState === "RECEIVED" ? chain : undefined;

  return <section className="overflow-hidden rounded-[28px] border border-white bg-white shadow-[0_12px_36px_rgba(30,64,175,0.10)]">
    <div className="relative overflow-hidden bg-gradient-to-r from-blue-700 via-indigo-600 to-violet-600 p-4 text-white">
      <div className="pointer-events-none absolute -right-8 -top-10 h-40 w-40 rounded-full bg-cyan-300/25 blur-2xl"/>
      <div className="relative flex items-start justify-between gap-3"><div className="flex min-w-0 items-center gap-2.5"><span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white/15 text-2xl">{symbol === "CRUDEOIL" ? "🛢️" : "🔥"}</span><div className="min-w-0"><p className="text-base font-black">{MARKET_NAME[symbol]}</p><p className="truncate text-[9px] font-semibold text-blue-100">MCX FUTURES · REFERENCE DATA ONLY</p><p className="truncate text-[9px] text-blue-100">{name1 ?? "Waiting for contract name"}</p></div></div><span className="flex shrink-0 items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1.5 text-[9px] font-black ring-1 ring-white/20"><FeedPulse state={received === 5 ? "RECEIVED" : received >= 3 ? "STALE" : "WAITING"}/>{received}/5 DATA</span></div>
      <div className="mt-4 flex items-end justify-between gap-3"><div><p className="text-[9px] font-bold uppercase tracking-wide text-blue-100">Underlying reference price</p><p className="mt-0.5 text-3xl font-black tabular-nums">{underlying === null ? "—" : underlying.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p><p className="mt-1 text-[9px] text-blue-100">Not an option premium · not a futures trade signal</p></div><div className="text-right"><p className="text-[9px] font-bold text-blue-100">MARKET SESSION</p><p className="mt-1 inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-2.5 py-1.5 text-[10px] font-black"><span className={"h-2 w-2 rounded-full " + (session.isOpen ? "animate-pulse bg-emerald-300" : "bg-slate-300")}/>{session.isOpen ? "MCX OPEN" : "MCX CLOSED"}</p><p className="mt-1 text-[9px] text-blue-100">{session.isOpen ? "Scanning completed candles" : "New entries paused"}</p></div></div>
    </div>
    <div className="space-y-3 bg-gradient-to-br from-sky-50 via-white to-fuchsia-50 p-3">
      <div className="flex items-center justify-between gap-2"><div><p className="text-[11px] font-black uppercase text-slate-800">LIVE DATA MONITOR</p><p className="text-[9px] text-slate-500">Exchange timestamp · actual data age</p></div><span className="rounded-full bg-white px-2 py-1 text-[8px] font-black text-indigo-700 shadow-sm">1m 20s · 5m 15s · OPTIONS 20s</span></div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        <FeedTile title="1-minute candles" state={feedState} value={feedState === "RECEIVED" ? "✓ DATA RECEIVED" : feedState} detail={(feed?.source ?? "Source unknown") + " · " + m1.length + " candles"} age={"Exchange " + formatTime(feedAt) + " · " + ageLabel(feedAt, now)}/>
        <FeedTile title="5-minute candles" state={fiveState} value={fiveState === "RECEIVED" ? "✓ DATA RECEIVED" : fiveState} detail={c5.length + " candles · " + (name5 ?? "contract unknown")} age={"Last completed " + formatTime(last5Close) + " · fetch " + ageLabel(five.dataUpdatedAt || null, now)}/>
        <FeedTile title="MCX option chain" state={chainState} value={chainState === "RECEIVED" ? "✓ DATA RECEIVED" : chainState} detail={chain ? chain.rows.length + " strikes · " + (chain.expiry ?? "expiry unknown") : options.isError ? "Request failed" : "Waiting for quotes"} age={"Quote cache " + ageLabel(chainAt, now)}/>
        <FeedTile title="Contract match" state={contractState} value={mismatch ? "MISMATCH" : namesKnown ? "MATCHED" : "WAITING"} detail={"1m " + (name1 ?? "—") + " · 5m " + (name5 ?? "—")} age={mismatch ? "Signal generation blocked" : "Symbols must match exactly"}/>
        <FeedTile title="Exchange lot master" state={lotState} value={lotOk ? lot.toLocaleString("en-IN") + " units" : "NOT VERIFIED"} detail={lotOk ? "Verified lot size for " + symbol : "Lot size unavailable"} age={"Master refresh " + ageLabel(contracts.dataUpdatedAt || null, now)}/>
      </div>
      {incomplete && <div className="rounded-xl border border-amber-300 bg-amber-50 p-2.5 text-[10px] font-bold text-amber-900">⚠ DATA QUALITY WARNING · Recent incomplete candle rows detected. Affected calls are blocked.</div>}
      {mismatch && <div className="rounded-xl border border-rose-300 bg-rose-50 p-2.5 text-[10px] font-bold text-rose-900">⚠ CONTRACT MISMATCH · {name1} vs {name5}. New calls are blocked.</div>}
      {dataReason && <div className="rounded-xl border border-amber-200 bg-amber-50 p-2.5 text-[10px] font-semibold text-amber-900">Why new calls are paused: {dataReason}</div>}
      <div className="flex items-center justify-between rounded-xl border border-indigo-100 bg-white px-3 py-2"><div className="flex items-center gap-2"><span className="relative flex h-2.5 w-2.5"><span className="absolute h-full w-full animate-ping rounded-full bg-indigo-400 opacity-60"/><span className="relative h-2.5 w-2.5 rounded-full bg-indigo-600"/></span><div><p className="text-[10px] font-black text-indigo-900">7-TIMEFRAME SCANNER ACTIVE</p><p className="text-[8px] text-slate-500">Completed candles only · no forced calls</p></div></div><p className="text-[9px] font-black text-indigo-700">{opportunities.length} setup{opportunities.length === 1 ? "" : "s"}</p></div>
      <div className="grid grid-cols-7 gap-1">{AI_BEST_2000_TIMEFRAMES.map((tf) => { const item = opportunities.find((o) => o.timeframe === tf); const cell = item?.stage === "CONFIRMED" ? "border-emerald-300 from-emerald-100 to-green-50" : item ? "border-amber-300 from-amber-100 to-orange-50" : "border-slate-200 from-white to-slate-50"; const side = item?.side === "PE" ? "text-rose-600" : item?.side === "CE" ? "text-emerald-700" : "text-slate-400"; return <div key={tf} className={"rounded-xl border bg-gradient-to-b p-1.5 text-center shadow-sm " + cell}><p className="text-[9px] font-black text-slate-700">{TF_LABEL[tf]}</p><p className={"mt-0.5 text-[8px] font-black " + side}>{item ? item.side + (item.stage === "CONFIRMED" ? " ✓" : " · WATCH") : "NO SETUP"}</p></div>; })}</div>
      <PaperTracker symbol={symbol} opportunity={primary} chain={currentChain} chainAt={chainAt} futuresPrice={underlying} atr5={atr5} pace={pace} lot={lotOk ? lot : null} canCreate={canCreate} dataReason={dataReason} minutesToClose={minutesToClose} allOpportunities={opportunities} candles5={c5} now={now}/>
      {opportunities.length > 1 && <div className="rounded-2xl border border-violet-100 bg-white p-3 shadow-sm"><p className="text-[10px] font-black uppercase text-violet-800">Other timeframe observations</p>{opportunities.slice(1, 5).map((item) => <p key={item.eventKey} className="mt-1 text-[10px] text-slate-600">{TF_LABEL[item.timeframe]} · {item.side} · {item.stage} · {item.method} · level {item.level.toFixed(2)}</p>)}</div>}
    </div>
  </section>;
}

function HistoryLine({ symbol, entry }: { symbol: AiBest2000Symbol; entry: TradeLogEntry }) {
  const lotSize = symbol === "CRUDEOIL" ? 100 : 1250;
  const exitPrice = typeof entry.exitPrice === "number" ? entry.exitPrice : null;
  const pnlPoints = exitPrice === null ? null : exitPrice - entry.entry;
  const grossPnl = pnlPoints === null ? null : pnlPoints * lotSize;
  const pnlLabel = grossPnl === null ? "" : (grossPnl >= 0 ? "+₹" : "−₹") + Math.abs(grossPnl).toLocaleString("en-IN");
  return <div className="rounded-xl border border-slate-100 bg-white px-3 py-2">
    <div className="flex items-center justify-between gap-2"><p className="text-xs font-black text-slate-700">{entry.strike} {entry.optSide} · Entry ₹{entry.entry.toFixed(2)}</p><span className={"shrink-0 text-[9px] font-black " + (entry.status === "sl_hit" ? "text-rose-600" : entry.closed ? "text-emerald-600" : "text-sky-600")}>{STATUS_LABEL[entry.status]}</span></div>
    <p className="mt-1 text-[9px] text-slate-400">{MARKET_NAME[symbol]} · {entry.meta?.label ?? "AI-BEST 2000"} · Called {formatTime(entry.openedAt)}{entry.closedAt ? " · Closed " + formatTime(entry.closedAt) : ""}</p>
    {entry.closed && exitPrice !== null && <p className={"mt-1 text-[10px] font-bold " + (grossPnl !== null && grossPnl < 0 ? "text-rose-600" : "text-emerald-600")}>Exit ₹{exitPrice.toFixed(2)} · {pnlPoints !== null && pnlPoints >= 0 ? "+" : ""}{pnlPoints?.toFixed(2)} premium points · Approx gross P&amp;L {pnlLabel}</p>}
    {entry.closed && exitPrice === null && <p className="mt-1 text-[9px] text-slate-500">Closed · exit premium was not recorded.</p>}
    <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[9px] text-slate-500"><span className={entry.targetsHit[0] ? "font-bold text-emerald-600" : ""}>{tickMarks(entry.targetTouches?.[0] ?? (entry.targetsHit[0] ? 1 : 0))} T1 ₹{entry.targets[0].toFixed(2)}</span><span className={entry.targetsHit[1] ? "font-bold text-emerald-600" : ""}>{tickMarks(entry.targetTouches?.[1] ?? (entry.targetsHit[1] ? 1 : 0))} T2 ₹{entry.targets[1].toFixed(2)}</span><span className={entry.targetsHit[2] ? "font-bold text-emerald-600" : ""}>{tickMarks(entry.targetTouches?.[2] ?? (entry.targetsHit[2] ? 1 : 0))} T3 ₹{entry.targets[2].toFixed(2)}</span><span>SL ₹{effectiveStopFor(entry).toFixed(2)}</span></div>
    <p className="mt-1 text-[8px] text-slate-400">Approximate gross P&amp;L before brokerage, taxes and slippage.</p>
  </div>;
}
interface HistoryRow { symbol: AiBest2000Symbol; entry: TradeLogEntry; key: string; }
interface DayStats { dateKey: string; label: string; target: number; breakeven: number; sl: number; other: number; total: number; }

export function AiBest2000() {
  const now = useClock();
  const { data: market } = useMarketStatus();
  const tradeLogs = useAppStore((s) => s.tradeLogs);
  const ledger = useLedger(24);
  const [historyOpen, setHistoryOpen] = useState(false);
  useEffect(() => {
    if (!historyOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setHistoryOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [historyOpen]);
  const localRows = useMemo(() => {
    const rows: HistoryRow[] = [];
    for (const [key, entries] of Object.entries(tradeLogs)) {
      if (!key.startsWith(PREFIX + "-")) continue;
      const symbol: AiBest2000Symbol = key.includes("NATURALGAS") ? "NATURALGAS" : "CRUDEOIL";
      for (const entry of entries) rows.push({ symbol, entry, key });
    }
    return rows;
  }, [tradeLogs]);
  const allRows = useMemo(() => {
    const byId = new Map<string, HistoryRow>();
    for (const row of localRows) byId.set(row.key + "|" + row.entry.id, row);
    for (const row of ledger.data?.rows ?? []) {
      if (row.kind !== "log" || !row.k.startsWith(PREFIX + "-")) continue;
      const ledgerKey = row.k + "|" + row.id;
      const existing = byId.get(ledgerKey);
      if (existing && (existing.entry.closed || !row.e.closed)) continue;
      const symbol: AiBest2000Symbol = row.k.includes("NATURALGAS") ? "NATURALGAS" : "CRUDEOIL";
      byId.set(ledgerKey, { symbol, entry: row.e, key: row.k });
    }
    return [...byId.values()].sort((a, b) => b.entry.openedAt - a.entry.openedAt);
  }, [localRows, ledger.data]);
  const days = useMemo(() => {
    const buckets = new Map<string, DayStats>();
    for (const row of allRows) {
      const entry = row.entry;
      if (!entry.closed || entry.closedAt === null || entry.status === "data_unknown" || entry.status === "closed_manual") continue;
      const dateKey = sessionDayKey(entry.closedAt);
      const bucket = buckets.get(dateKey) ?? { dateKey, label: new Date(dateKey + "T12:00:00+05:30").toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short" }), target: 0, breakeven: 0, sl: 0, other: 0, total: 0 };
      if (entry.status === "target3_hit" || entry.status === "stopped_after_t1") bucket.target++;
      else if (entry.status === "stopped_breakeven") bucket.breakeven++;
      else if (entry.status === "sl_hit") bucket.sl++;
      else bucket.other++;
      bucket.total++;
      buckets.set(dateKey, bucket);
    }
    return [...buckets.values()].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [allRows]);
  const resolved = allRows.filter(({ entry }) => entry.closed && ["sl_hit", "stopped_breakeven", "stopped_after_t1", "target3_hit"].includes(entry.status));
  const targetCount = resolved.filter(({ entry }) => entry.status === "stopped_after_t1" || entry.status === "target3_hit").length;
  const stopCount = resolved.filter(({ entry }) => entry.status === "sl_hit").length;

  return <div className="-mx-4 -mt-4 min-h-screen space-y-4 bg-gradient-to-br from-sky-100 via-indigo-50 to-fuchsia-50 px-3 pb-8 pt-3 text-slate-800">
    <header className="rounded-[28px] border border-white bg-gradient-to-r from-blue-700 via-indigo-600 to-fuchsia-600 p-4 text-white shadow-[0_14px_36px_rgba(79,70,229,0.24)]">
      <div className="flex items-center justify-between gap-2"><div><p className="text-[11px] font-black text-cyan-100">Kumar Signals Pro</p><p className="text-[10px] font-semibold text-blue-100">MCX Crude Oil & Natural Gas · CE/PE Options</p></div><span className={"rounded-full px-2.5 py-1 text-[9px] font-black " + (market?.isOpen ? "bg-emerald-100 text-emerald-800" : "bg-slate-200 text-slate-600")}>{market?.isOpen ? "MCX OPEN" : "MCX CLOSED"}</span></div>
      <h1 className="mt-2 text-3xl font-black tracking-tight text-white">AI-BEST <span className="text-cyan-200">2000</span></h1>
      <p className="text-[11px] leading-relaxed text-blue-100">Colourful digital scanner for MCX CE/PE options. Futures are reference prices only; option quotes are used for paper calls.</p><div className="mt-3 flex items-center gap-2 rounded-xl bg-white/10 px-3 py-2 ring-1 ring-white/20"><span className="relative flex h-2.5 w-2.5"><span className="absolute h-full w-full animate-ping rounded-full bg-emerald-300 opacity-70"/><span className="relative h-2.5 w-2.5 rounded-full bg-emerald-300"/></span><span className="text-[10px] font-black">DATA MONITOR ACTIVE · EACH FEED SHOWS ITS REAL AGE</span></div>
      <div className="mt-3 flex flex-wrap gap-1.5 text-[9px] font-black"><span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-900">1m · 3m · 5m · 10m · 15m · 30m · 1h</span><span className="rounded-full bg-indigo-100 px-2.5 py-1 text-indigo-900">₹2,000 NET / lot at T1</span><span className="rounded-full bg-amber-100 px-2.5 py-1 text-amber-900">₹1,000 MAX MODELLED LOSS / LOT</span><span className="rounded-full bg-emerald-100 px-2.5 py-1 text-emerald-900">PAPER ONLY · NO ORDERS</span></div>
    </header>
    <section className="rounded-2xl border border-cyan-200 bg-gradient-to-r from-white via-cyan-50 to-violet-50 p-3 shadow-sm"><p className="flex items-center gap-1.5 text-[11px] font-black text-indigo-900"><ShieldCheck size={14}/> DATA STATUS ≠ TRADE SIGNAL</p><p className="mt-1 text-[10px] leading-relaxed text-slate-600">A green data light means fresh market data arrived. WAIT / WATCH means the strategy has not qualified a call. AI-BEST V1 remains unchanged. Paper engine only; no broker orders.</p></section>
    <div className="space-y-4"><MarketPanel symbol="CRUDEOIL" now={now}/><MarketPanel symbol="NATURALGAS" now={now}/></div>
    <section className="rounded-3xl bg-white p-4 shadow-md"><p className="mb-3 flex items-center gap-1.5 text-xs font-black uppercase text-slate-600"><Target size={14} className="text-orange-500"/> AI-BEST 2000 · Track Record</p><div className="grid grid-cols-4 gap-2"><StatTile label="Calls issued" value={String(allRows.length)}/><StatTile label="Resolved" value={String(resolved.length)}/><StatTile label="Target exits" value={String(targetCount)} tone="text-emerald-600"/><StatTile label="SL exits" value={String(stopCount)} tone="text-rose-600"/></div><p className="mt-2 text-[9px] text-slate-400">Target exits mean calls that locked T2/T3 profit. Breakevens are separate. This is a paper record, not broker execution.</p></section>
    <section className="rounded-2xl border border-indigo-100 bg-white p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <div><p className="text-xs font-black uppercase text-slate-700">Call Log History</p><p className="mt-1 text-[10px] text-slate-500">Saved automatically. Open only when you want to review what happened.</p></div>
        <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-[10px] font-black text-indigo-700">{allRows.length} calls</span>
      </div>
      <button type="button" onClick={() => setHistoryOpen(true)} className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-xs font-black text-white shadow-sm active:scale-[0.99]">
        <CalendarDays size={16}/> Open Call Log History
      </button>
    </section>
    {historyOpen && <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/55 p-2 sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-labelledby="ai-best-2000-history-title">
      <button type="button" aria-label="Close call history" onClick={() => setHistoryOpen(false)} className="absolute inset-0 h-full w-full cursor-default"/>
      <div className="relative z-[1] flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl bg-[#F4F7FB] shadow-2xl sm:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3">
          <div><p id="ai-best-2000-history-title" className="text-sm font-black text-slate-900">Call Log History</p><p className="text-[10px] text-slate-500">Both Crude Oil and Natural Gas · newest first</p></div>
          <button type="button" aria-label="Close call history" onClick={() => setHistoryOpen(false)} className="rounded-full bg-slate-100 p-2 text-slate-600"><X size={18}/></button>
        </div>
        <div className="space-y-4 overflow-y-auto p-3">
          <section className="rounded-2xl bg-white p-3 shadow-sm">
            <p className="mb-2 text-[11px] font-black uppercase text-slate-600">Call outcomes</p>
            <div className="grid grid-cols-4 gap-2">
              <StatTile label="Calls" value={String(allRows.length)}/>
              <StatTile label="Resolved" value={String(resolved.length)}/>
              <StatTile label="Target" value={String(targetCount)} tone="text-emerald-600"/>
              <StatTile label="SL Hit" value={String(stopCount)} tone="text-rose-600"/>
            </div>
          </section>
          <section className="space-y-2 rounded-2xl bg-white p-3 shadow-sm">
            <p className="text-[11px] font-black uppercase text-slate-600">Every call · Entry, targets, stop and result</p>
            {allRows.length === 0 ? <p className="py-4 text-center text-xs text-slate-400">No paper calls recorded yet.</p> : allRows.map(({ symbol, entry, key }) => <HistoryLine key={key + "|" + entry.id} symbol={symbol} entry={entry}/>)}
          </section>
          <section className="overflow-x-auto rounded-2xl bg-white p-3 shadow-sm">
            <p className="mb-1 text-[11px] font-black uppercase text-slate-600">Day-wise Trade Log</p>
            <p className="mb-3 text-[10px] text-slate-400">MCX session date · India time. Unknown/manual closures are not counted as wins or losses.</p>
            {days.length === 0 ? <p className="py-3 text-center text-xs text-slate-400">Daily summary fills as paper calls close.</p> : <table className="min-w-[460px] w-full text-[10px]"><thead><tr className="text-left text-slate-400"><th className="pb-2">Date</th><th className="pb-2">Target</th><th className="pb-2">Breakeven</th><th className="pb-2">SL Hit</th><th className="pb-2">Other</th><th className="pb-2">Total</th></tr></thead><tbody>{days.map((day) => <tr key={day.dateKey} className="border-t border-slate-100"><td className="py-2 font-bold text-slate-700">{day.label}</td><td className="py-2 font-black text-emerald-600">{day.target}</td><td className="py-2 font-black text-lime-600">{day.breakeven}</td><td className="py-2 font-black text-rose-600">{day.sl}</td><td className="py-2 text-slate-500">{day.other}</td><td className="py-2 text-slate-500">{day.total}</td></tr>)}</tbody></table>}
          </section>
        </div>
      </div>
    </div>}
    <p className="px-3 pb-2 text-center text-[9px] leading-relaxed text-slate-400">Educational paper simulation only, not financial advice. Futures are reference-only. Every call is an MCX CE/PE option contract. Actual fills, spread, IV, theta and slippage can differ from the model.</p>
  </div>;
}
