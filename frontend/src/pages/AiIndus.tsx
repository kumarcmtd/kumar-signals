// AI-INDUS — light "aurora" theme (indigo / violet / amber on white cards) with the
// Call History + Day-wise Log structure the owner asked for.
//
// Engine: IGNITION (range/ATR expansion candle) or ORB (09:00–09:15 IST opening range break).
// Target Rs 2,000 NET per lot; 10-point premium stop, 45-minute time stop, 15-minute pre-close exit.
// Paper only. History keys: AIINDUS-CRUDEOIL / AIINDUS-NATURALGAS.

import { useEffect, useMemo, useState } from "react";
import { ArrowDownRight, ArrowUpRight, CalendarDays, ChevronDown, Crosshair, ShieldCheck, Target, Timer, Zap } from "lucide-react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api/client";
import { useCandles, useHistory30m, useMarketStatus, useOptionsAnalytics } from "../api/hooks";
import { useBestBars } from "../hooks/aiBest/useBestBars";
import { effectiveStopFor, liveLtpFor, useEliteTradeLog } from "../hooks/useTradeLog";
import { useAppStore, type TradeLogEntry } from "../store/appStore";
import { PriceScale, ProfitEstimate, tickMarks } from "../components/CallCardKit";
import { mcxSessionAt } from "../utils/mcxSession";
import { sessionDayKey } from "../utils/tradeLogStats";
import { pickOption } from "../utils/aiBest/options";
import { tradePlan } from "../utils/aiBest/target";
import { DEFAULT_COSTS, LOT_SIZE, TICK_SIZE } from "../utils/strategy/costs";
import {
  AI_INDUS, AI_INDUS_TIMEFRAMES, atrBefore, buildAiIndusFrames, aiIndusMoveGate, scanAiIndusTimeframes, postExitVerdict, aiIndusCoach, isEdgeTimeframe,
  type AiIndusSymbol, type AiIndusTimeframe, type PostExit,
} from "../utils/aiIndus";
import { aiIndusExit, aiIndusExitReason, aiIndusStop } from "../utils/aiIndusExit";
import type { Decision6 } from "../utils/timeframeEngine";

const PREFIX = "AIINDUS";
const NAME: Record<AiIndusSymbol, string> = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" };
const TF: Record<AiIndusTimeframe, string> = { 1: "1m", 3: "3m", 5: "5m", 10: "10m", 15: "15m", 30: "30m", 60: "1h" };

function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 5_000); return () => window.clearInterval(t); }, []);
  return now;
}
function when(ms: number | null): string {
  return ms === null ? "—" : new Date(ms).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
}
function hhmm(ms: number | null): string {
  return ms === null ? "—" : new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}
function istClock(now: number): string {
  return new Date(now).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit" });
}
function statusOf(e: TradeLogEntry): string {
  const r = aiIndusExitReason(e);
  if (r === "time_stop") return "Time stop";
  if (r === "pre_close") return "Pre-close exit";
  if (e.status === "sl_hit") return "SL hit";
  if (e.status === "stopped_breakeven") return "Breakeven";
  if (e.status === "stopped_after_t1") return "Stopped after T1";
  if (e.status === "target3_hit") return "T3 hit";
  if (e.status === "closed_eod") return "Closed EOD";
  if (e.status === "running") return "Running";
  return e.status;
}
function tone(e: TradeLogEntry): string {
  if (!e.closed) return "text-amber-600";
  if (e.status === "sl_hit") return "text-rose-600";
  if (e.status === "target3_hit" || e.status === "stopped_after_t1") return "text-emerald-600";
  return "text-slate-500";
}
function ptsText(e: TradeLogEntry): string | null {
  if (!e.closed || e.exitPrice === undefined) return null;
  const p = e.exitPrice - e.entry;
  return (p >= 0 ? "+" : "") + p.toFixed(2) + " pts";
}
function methodOf(e: TradeLogEntry): string {
  const l = e.meta?.label ?? "";
  if (l.includes("IGNITION-2")) return "IGNITION-2";
  if (l.includes("IGNITION")) return "IGNITION";
  if (l.includes("TREND")) return "TREND";
  if (l.includes("ORB")) return "ORB";
  return "AI-INDUS";
}
function contractOf(e: TradeLogEntry): string {
  const c = e.meta?.reasons.find((r) => r.startsWith("Contract:"))?.replace("Contract:", "").trim();
  return c ?? (e.strike + " " + e.optSide);
}

function Cell({ k, v, c = "text-slate-900" }: { k: string; v: string; c?: string }) {
  return <div className="rounded-xl bg-slate-50 px-2.5 py-2"><p className="text-[9px] font-bold uppercase tracking-wide text-slate-400">{k}</p><p className={"mt-0.5 text-[13px] font-black tabular-nums " + c}>{v}</p></div>;
}

function GatePill({ ok, label, note, waiting }: { ok: boolean; label: string; note?: string; waiting?: boolean }) {
  const cls = ok ? "border-emerald-200 bg-emerald-50" : waiting ? "border-slate-200 bg-slate-50" : "border-rose-200 bg-rose-50";
  const dot = ok ? "bg-emerald-500" : waiting ? "bg-slate-300" : "bg-rose-500";
  const txt = ok ? "text-emerald-800" : waiting ? "text-slate-400" : "text-rose-700";
  return (
    <div className={"flex min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1 " + cls} title={note}>
      <span className={"h-1.5 w-1.5 shrink-0 rounded-full " + dot} />
      <span className={"truncate text-[10px] font-bold " + txt}>{label}{waiting ? " · waiting" : ""}</span>
    </div>
  );
}

/** Animated "data is arriving" indicator: five bars that dance while the feed is live, frozen when it is not. */
function LivePulse({ live, at }: { live: boolean; at: number }) {
  return (
    <span className="inline-flex items-center gap-2">
      <span className="flex h-4 items-end gap-[2px]">
        {[0, 1, 2, 3, 4].map((i) => (
          <span
            key={i}
            className={"w-[3px] rounded-sm " + (live ? "bg-emerald-500" : "bg-rose-400")}
            style={live
              ? { height: "100%", transformOrigin: "bottom", animation: "indusPulse 1s ease-in-out infinite", animationDelay: (i * 0.12) + "s" }
              : { height: "4px" }}
          />
        ))}
      </span>
      <span className={"text-[10px] font-black " + (live ? "text-emerald-600" : "text-rose-600")}>
        {live ? "RECEIVING DATA · " + hhmm(at) : "NO DATA — feed not answering"}
      </span>
    </span>
  );
}

function MarketConsole({ symbol, now }: { symbol: AiIndusSymbol; now: number }) {
  const one = useBestBars(symbol);
  const five = useCandles(symbol, "5", { marked: true });
  const history30 = useHistory30m(symbol, true);
  const options = useOptionsAnalytics(symbol);
  const contracts = useQuery({ queryKey: ["ai-best-contracts"], queryFn: api.aiBestContracts, staleTime: 6 * 60 * 60_000, refetchInterval: false });
  const allLogs = useAppStore((s) => s.tradeLogs);
  const setTradeLog = useAppStore((s) => s.setTradeLog);
  // No cap on the number of calls: five concurrent slots per commodity, each its own trade-log key
  // (AIINDUS-CRUDEOIL-1 .. -5). A slot is free when its newest entry is closed or absent.
  const SLOTS = 5;
  const slotKeys = Array.from({ length: SLOTS }, (_, i) => PREFIX + "-" + symbol + "-" + (i + 1));
  const slotLists = slotKeys.map((k) => allLogs[k] ?? []);
  const symbolHistory = slotKeys.flatMap((_, i) => slotLists[i]);
  const openCalls = slotKeys.flatMap((k, i) => {
    const l = slotLists[i][slotLists[i].length - 1];
    return l && !l.closed ? [{ key: k, entry: l }] : [];
  });
  const freeSlot = slotKeys.find((_, i) => {
    const l = slotLists[i][slotLists[i].length - 1];
    return !l || l.closed;
  }) ?? null;

  const session = mcxSessionAt(now);
  const m1 = one.data?.candles ?? [];
  const c5 = five.data && "candles" in five.data ? five.data.candles ?? [] : [];
  const c30 = history30.data && "candles" in history30.data ? history30.data.candles ?? [] : [];
  const frames = useMemo(() => buildAiIndusFrames(m1, c5, c30, now), [m1, c5, c30, now]);
  const opportunities = useMemo(() => scanAiIndusTimeframes(symbol, frames), [symbol, frames]);
  // Only the timeframes the AI Edge report shows profitable for this symbol may open a call.
  const primary = opportunities.find((o) => isEdgeTimeframe(symbol, o.timeframe)) ?? null;
  const bars5 = frames[5];
  const priceBars = frames[1].length ? frames[1] : bars5;
  const underlying = priceBars.length ? priceBars[priceBars.length - 1].close : null;
  const atr15 = frames[15].length ? atrBefore(frames[15], frames[15].length - 1) : null;

  const feed = one.data?.feed ?? null;
  const feedAt = feed?.dataAt ?? one.data?.asOf ?? null;
  const feedFresh = !!feed && (feed.source === "UPSTOX" || feed.source === "SHARED_CACHE") && feedAt !== null && now - feedAt <= 3 * 60_000;
  // Judge the last FINISHED 5-minute bar (frames[5]); the feed also carries the candle still forming.
  const last5 = frames[5];
  const last5Close = last5.length ? Date.parse(last5[last5.length - 1].date) + 5 * 60_000 : NaN;
  const feed5Fresh = Number.isFinite(last5Close) && now - last5Close <= 10 * 60_000;
  const chain = options.data && !options.data.error ? options.data : undefined;
  const chainAt = chain ? options.dataUpdatedAt || null : null;
  const chainFresh = !!chain && chainAt !== null && now - chainAt <= 2 * 60_000;
  const name5 = five.data && "tradingSymbol" in five.data ? five.data.tradingSymbol : null;
  const name1 = one.data?.symbol ?? feed?.contract ?? null;
  const namesKnown = !!name5 && !!name1;
  const mismatch = namesKnown && name5 !== name1;
  const incomplete = [...m1, ...c5].some((c) => !!c.rowCheck && Date.parse(c.date) >= now - 30 * 60_000);
  const lot = contracts.data?.lots?.[symbol] ?? null;
  const lotOk = typeof lot === "number" && lot > 0;
  const dataOk = feedFresh && feed5Fresh && namesKnown && !mismatch && !incomplete && lotOk;
  const minutesToClose = Math.max(0, session.closeMin - session.minutes);
  const lastTwo = frames[1].slice(-2);
  const pace = lastTwo.length === 2 ? Math.max(Math.abs(lastTwo[1].close - lastTwo[0].close), (atr15 ?? 0) * 0.03) : Math.max((atr15 ?? 0) * 0.05, 0.01);
  const chainNow = chainFresh ? chain : undefined;

  const pick = useMemo(() => (!primary || underlying === null || chainAt === null) ? null : pickOption(symbol, primary.side, chainNow, chainAt, underlying, now), [primary, symbol, chainNow, chainAt, underlying, now]);
  const plan = useMemo(() => {
    if (!primary || !pick?.chosen || pick.T === null || pick.F === null || underlying === null || lot === null) return null;
    return tradePlan({ side: primary.side, opt: pick.chosen, futures: underlying, F: pick.F, T: pick.T, invalidation: primary.invalidation, atr5: atr15 ?? 0, pace, lot, tick: TICK_SIZE[symbol], minutesToClose, costs: DEFAULT_COSTS, s: { targetRs: AI_INDUS.targetRs, mode: "net", lots: 1 } });
  }, [primary, pick, underlying, atr15, pace, lot, symbol, minutesToClose]);
  const moveGate = plan ? aiIndusMoveGate(plan.movePts, atr15) : null;
  // The stop this page actually uses is the nearer of the invalidation premium and entry - 10 points,
  // so the reward:risk shown must be measured against THAT stop, not the far invalidation premium.
  const planStop = plan ? aiIndusStop(plan.stop, plan.buy) : null;
  const planRr = plan && planStop !== null && plan.buy > planStop
    ? Math.round(((plan.target - plan.buy) / (plan.buy - planStop)) * 100) / 100
    : null;

  const repeated = !!primary && symbolHistory.some((e) => e.meta?.label === primary.eventKey);

  const gates: { ok: boolean; label: string; note?: string; waiting?: boolean }[] = [
    { ok: session.isOpen, label: "Session", note: session.isOpen ? "MCX open, closes " + session.closeLabel : "MCX closed" },
    { ok: feedFresh, label: "1m feed", note: (feed?.source ?? "unknown") + " · " + hhmm(feedAt) },
    { ok: feed5Fresh, label: "5m feed", note: name5 ?? "contract unknown" },
    { ok: namesKnown && !mismatch, label: "Contracts match", note: namesKnown ? (mismatch ? name1 + " vs " + name5 : name1 ?? "") : "name unknown" },
    { ok: !incomplete, label: "Rows clean", note: "no bad Upstox row in 30 min" },
    { ok: chainFresh, label: "Option chain", note: "≤ 2 min" },
    { ok: lotOk, label: "Lot size", note: lotOk ? String(lot) : "unknown" },
    { ok: !!primary, label: "Signal", note: primary ? primary.method + " " + TF[primary.timeframe] + " " + primary.side : "no TREND / IGNITION / ORB yet" },
    { ok: !!pick?.chosen, waiting: !primary, label: "Liquid strike", note: pick?.chosen ? pick.chosen.label : (pick?.reasons?.[0] ?? "no chain") },
    { ok: !!plan, waiting: !primary, label: "₹2,000 plan", note: plan ? "RR " + (planRr ?? "—") + ":1 at stop ₹" + (planStop ?? 0).toFixed(2) : "cannot model" },
    { ok: !!moveGate && moveGate.ok, waiting: !primary || !plan, label: "Move gate", note: moveGate?.ratio === null || moveGate?.ratio === undefined ? "no ATR" : moveGate.ratio + " × ATR15 (max " + AI_INDUS.moveAtr15Max + ")" },
    { ok: !repeated, label: "Not repeated", note: repeated ? "duplicate event" : "new event" },
  ];
  const allOk = gates.every((g) => g.ok);
  const canIssue = allOk && !!primary && !!plan && !!pick?.chosen;
  const firstFail = gates.find((g) => !g.ok && !g.waiting);

  const meta = useMemo(() => {
    if (!primary || !plan || !pick?.chosen) return undefined;
    return {
      label: primary.eventKey,
      reasons: [
        ...primary.reasons, "Contract: " + pick.chosen.label,
        "Entry live ask: ₹" + plan.buy.toFixed(2),
        "T1 ₹" + AI_INDUS.targetRs.toLocaleString("en-IN") + " NET / lot; underlying move " + plan.movePts.toFixed(2) + " pts (" + (moveGate?.ratio ?? "—") + " × ATR 15m)",
        "Hard stop: entry − " + AI_INDUS.stopPoints + " pts (₹" + aiIndusStop(plan.stop, plan.buy).toFixed(2) + ")",
        "Time stop " + AI_INDUS.timeStopMin + " min without T1; exit " + AI_INDUS.preCloseMin + " min before the bell",
      ],
      confirmingTimeframes: opportunities.filter((o) => o.side === primary.side).map((o) => TF[o.timeframe]),
    };
  }, [primary, plan, pick, moveGate, opportunities]);
  const stop = canIssue && plan ? aiIndusStop(plan.stop, plan.buy) : null;
  const projection = canIssue && plan && pick?.chosen && primary && stop !== null
    ? { strike: pick.chosen.strike, optSide: primary.side, entry: plan.buy, stop, targets: [plan.target, plan.buy + (plan.target - plan.buy) * 1.6, plan.buy + (plan.target - plan.buy) * 2.25] as [number, number, number] }
    : null;
  const decision = canIssue && primary ? (primary.side === "CE" ? "STRONG BUY" : "STRONG SELL") as Decision6 : "WAIT";
  // The signal opens in the first free slot; an event already recorded never opens again.
  useEliteTradeLog(freeSlot, decision, canIssue && primary ? primary.side : null, projection, chainNow, meta);

  // The two time exits (45-minute time stop, 15-minute pre-close) apply to every open slot.
  useEffect(() => {
    for (const k of slotKeys) {
      const list = allLogs[k] ?? [];
      const latest = list[list.length - 1];
      if (!latest || latest.closed) continue;
      const ltp = liveLtpFor(chainNow, latest.strike, latest.optSide);
      const closed = aiIndusExit(latest, ltp, now, mcxSessionAt(now));
      if (closed) setTradeLog(k, [...list.slice(0, -1), closed.entry]);
    }
  }, [allLogs, chainNow, now, slotKeys, setTradeLog]);

  const dayKey = new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10);
  const today5 = frames[5].filter((c) => new Date(Date.parse(c.date) + 5.5 * 3600_000).toISOString().slice(0, 10) === dayKey);
  const dayOpen = today5.length ? today5[0].open : null;
  const coach = aiIndusCoach(frames[15], atr15, underlying, dayOpen);
  const coachTone = coach.state === "ENTER"
    ? "border-emerald-200 bg-emerald-50 text-emerald-800"
    : coach.state === "WAIT_PULLBACK"
      ? "border-amber-200 bg-amber-50 text-amber-800"
      : coach.state === "DONT_CHASE" || coach.state === "TREND_OVER"
        ? "border-rose-200 bg-rose-50 text-rose-800"
        : "border-slate-200 bg-slate-50 text-slate-600";

  const side = primary?.side ?? null;
  const ring = side === "CE" ? "border-emerald-200" : side === "PE" ? "border-rose-200" : "border-white";
  const glow = side === "CE" ? "shadow-[0_18px_40px_-24px_rgba(16,185,129,0.55)]" : side === "PE" ? "shadow-[0_18px_40px_-24px_rgba(244,63,94,0.55)]" : "shadow-[0_18px_40px_-24px_rgba(79,70,229,0.35)]";

  return (
    <section className={"rounded-3xl border bg-white/95 p-4 " + ring + " " + glow}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm">{symbol === "CRUDEOIL" ? <Zap size={17} /> : <Timer size={17} />}</span>
          <div>
            <p className="text-sm font-black text-slate-900">{NAME[symbol]}</p>
            <p className="text-[9px] text-slate-400">{name1 ?? "contract unknown"} · MCX futures</p>
          </div>
        </div>
        <span className={"rounded-full px-2 py-1 text-[9px] font-black " + (dataOk ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700")}>{dataOk ? "FEED VERIFIED" : "CHECK DATA"}</span>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        <Cell k="Underlying" v={underlying === null ? "—" : underlying.toFixed(2)} />
        <Cell k="ATR 15m" v={atr15 === null ? "—" : atr15.toFixed(2)} />
        <Cell k="Session" v={session.isOpen ? "OPEN" : "CLOSED"} c={session.isOpen ? "text-emerald-600" : "text-slate-400"} />
        <Cell k="To close" v={minutesToClose + "m"} />
      </div>

      <div className="mt-3 flex gap-1">
        {AI_INDUS_TIMEFRAMES.map((tf) => {
          const o = opportunities.find((x) => x.timeframe === tf);
          return (
            <div key={tf} className={"flex-1 rounded-lg border px-1 py-1 text-center " + (o ? (o.side === "CE" ? "border-emerald-200 bg-emerald-50" : "border-rose-200 bg-rose-50") : "border-slate-100 bg-slate-50")}>
              <p className="text-[8px] font-black text-slate-400">{TF[tf]}</p>
              <p className={"text-[8px] font-black " + (o ? (o.side === "CE" ? "text-emerald-600" : "text-rose-600") : "text-slate-300")}>{o ? o.side : "·"}</p>
              <p className="text-[7px] font-bold text-slate-400">{isEdgeTimeframe(symbol, tf) ? "edge" : "—"}</p>
            </div>
          );
        })}
      </div>

      <p className="mt-1 text-[8px] text-slate-400">edge = timeframe the AI Edge report shows profitable for {NAME[symbol]} — only those may open a call.</p>
      <div className={"mt-3 rounded-2xl border p-3 " + coachTone}>
        <p className="text-[10px] font-black uppercase tracking-wide">{coach.side ? coach.side + " · " : ""}{coach.title}</p>
        <p className="mt-1 text-[11px] leading-relaxed">{coach.detail}</p>
      </div>

      {primary && (
        <div className={"mt-3 rounded-2xl border p-3 " + (primary.side === "CE" ? "border-emerald-200 bg-gradient-to-br from-emerald-50 to-white" : "border-rose-200 bg-gradient-to-br from-rose-50 to-white")}>
          <div className="flex items-end justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className={"text-2xl font-black leading-none " + (primary.side === "CE" ? "text-emerald-600" : "text-rose-600")}>{primary.side}</span>
              <span className={"flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-black " + (primary.side === "CE" ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700")}>
                {primary.side === "CE" ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}{primary.method} · {TF[primary.timeframe]}
              </span>
            </div>
            <div className="text-right">
              <p className="text-[9px] font-bold text-slate-400">strength</p>
              <p className="text-[15px] font-black text-slate-900 tabular-nums">{primary.strength}<span className="text-[10px] text-slate-400">/100</span></p>
            </div>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
            <div className={"h-full rounded-full " + (primary.side === "CE" ? "bg-emerald-500" : "bg-rose-500")} style={{ width: primary.strength + "%" }} />
          </div>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <Cell k="Level" v={primary.level.toFixed(2)} />
            <Cell k="Close" v={primary.triggerPrice.toFixed(2)} />
            <Cell k="Invalidation" v={primary.invalidation.toFixed(2)} c="text-rose-600" />
          </div>
          <ul className="mt-2 space-y-0.5">{primary.reasons.map((r) => <li key={r} className="text-[10px] leading-snug text-slate-500">• {r}</li>)}</ul>
        </div>
      )}

      <div className="mt-3">
        <p className="mb-1.5 flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-slate-400">
          <Crosshair size={12} /> Gate board
          <span className={"ml-auto normal-case " + (firstFail ? "text-amber-600" : "text-emerald-600")}>{firstFail ? (firstFail.label === "Signal" ? "data OK · waiting for a signal" : "blocked · " + firstFail.label) : "all clear"}</span>
        </p>
        <div className="grid grid-cols-2 gap-1.5">{gates.map((g) => <GatePill key={g.label} ok={g.ok} label={g.label} note={g.note} waiting={g.waiting} />)}</div>
        {firstFail?.note && <p className="mt-1.5 text-[10px] text-slate-500">why: {firstFail.note}</p>}
      </div>

      {openCalls.map(({ entry }) => {
        const lp = liveLtpFor(chainNow, entry.strike, entry.optSide);
        return (
          <div key={entry.id} className="mt-3 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-violet-50 p-3">
            <div className="flex items-start justify-between gap-2">
              <p className="text-[10px] font-bold text-slate-500">Created on {when(entry.openedAt)} at ₹{entry.entry.toFixed(2)}</p>
              <span className={"text-[10px] font-black " + tone(entry)}>{statusOf(entry)}</span>
            </div>
            <div className="mt-1 flex items-start justify-between gap-2">
              <div>
                <p className="text-[17px] font-black leading-tight text-slate-900">{contractOf(entry)}</p>
                <p className="text-[10px] text-slate-500">{NAME[symbol]} · {methodOf(entry)}</p>
              </div>
              <div className="text-right">
                <p className="text-[19px] font-black text-indigo-600 tabular-nums">{lp === null ? "—" : "₹" + lp.toFixed(2)}</p>
                <p className="text-[9px] text-slate-400">current premium</p>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-bold text-slate-600">
              {entry.targets.map((t, i) => (
                <span key={i} className={entry.targetsHit[i] ? "text-emerald-600" : ""}>{tickMarks(entry.targetTouches?.[i] ?? (entry.targetsHit[i] ? 1 : 0))} T{i + 1} ₹{t.toFixed(2)}</span>
              ))}
              <span className="text-rose-600">SL ₹{effectiveStopFor(entry).toFixed(2)}</span>
            </div>
            <PriceScale entry={entry} current={lp} className="mt-2" />
            <ProfitEstimate trade={entry} current={lp} lotSize={LOT_SIZE[symbol]} />
          </div>
        );
      })}

      {!openCalls.length && !primary && (
        <div className="mt-3 rounded-2xl border border-dashed border-indigo-100 bg-indigo-50/40 px-4 py-5 text-center">
          <p className="text-[11px] font-black text-slate-600">No signal right now</p>
          <p className="mt-1 text-[10px] text-slate-500">All four detectors scan all seven timeframes. A call appears when any of them passes the data and plan gates — with no cap on how many calls a day.</p>
        </div>
      )}
    </section>
  );
}

function CallHistoryCard({ symbol, entry, post, expanded, onToggle }: { symbol: AiIndusSymbol; entry: TradeLogEntry; post: PostExit | null; expanded: boolean; onToggle: () => void }) {
  const p = ptsText(entry);
  const tone_ = post?.verdict === "saved" ? "text-emerald-700 bg-emerald-50 border-emerald-200" : post?.verdict === "missed" ? "text-rose-700 bg-rose-50 border-rose-200" : "text-slate-600 bg-slate-50 border-slate-200";
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
      <button onClick={onToggle} className="w-full text-left">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[13px] font-black leading-tight text-slate-900">{NAME[symbol]} · {entry.strike} {entry.optSide} · {methodOf(entry)}</p>
          <p className="mt-0.5 text-[10px] text-slate-500">
            Called {when(entry.openedAt)} at ₹{entry.entry.toFixed(2)}
            {entry.closed && entry.closedAt ? " · Closed " + when(entry.closedAt) + (entry.exitPrice !== undefined ? " at ₹" + entry.exitPrice.toFixed(2) : "") : ""}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={"text-[12px] font-black " + tone(entry)}>{statusOf(entry)}</p>
          {p && <p className="text-[10px] font-bold text-slate-500">{p}</p>}
        </div>
      </div>
      <div className="mt-1.5 flex items-center gap-1.5">
        <span className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[9px] font-black text-emerald-700">✓ Verified</span>
        <span className="rounded-md bg-slate-50 px-1.5 py-0.5 text-[9px] font-bold text-slate-500">Paper</span>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[10px] font-bold text-slate-600">
        {entry.targets.map((t, i) => (
          <span key={i} className={entry.targetsHit[i] ? "text-emerald-600" : ""}>{tickMarks(entry.targetTouches?.[i] ?? (entry.targetsHit[i] ? 1 : 0))} T{i + 1} ₹{t.toFixed(2)}</span>
        ))}
        <span className="text-rose-600">SL ₹{entry.stop.toFixed(2)}</span>
        <span className="ml-auto text-indigo-500">{expanded ? "▲ less" : "▼ what happened next"}</span>
      </div>
      </button>
      {expanded && (
        <div className={"mt-2 rounded-xl border p-2.5 " + tone_}>
          {post ? (
            <>
              <p className="text-[11px] font-black">{post.verdict === "saved" ? "OH… SAVED" : post.verdict === "missed" ? "SORRY… WE MISSED" : "NO CLEAR FOLLOW-THROUGH"}</p>
              <p className="mt-0.5 text-[10px] leading-relaxed">{post.text}</p>
              <p className="mt-1 text-[9px] opacity-70">Underlying move after the close: {post.movePts} pts (next 30 min, 5m candles)</p>
            </>
          ) : (
            <p className="text-[10px] text-slate-500">{entry.closed ? "No candle data for the 30 minutes after this call closed." : "Still running — the after-move is shown once it closes."}</p>
          )}
        </div>
      )}
    </div>
  );
}

function DayWiseLog({ rows }: { rows: { symbol: AiIndusSymbol; entry: TradeLogEntry }[] }) {
  const days = useMemo(() => {
    const buckets = new Map<string, { dateKey: string; label: string; target: number; breakeven: number; sl: number; other: number; total: number }>();
    for (const { entry } of rows) {
      if (!entry.closed || entry.closedAt === null) continue;
      if (entry.status === "data_unknown" || entry.status === "closed_manual") continue;
      const dateKey = sessionDayKey(entry.closedAt);
      const b = buckets.get(dateKey) ?? { dateKey, label: new Date(dateKey + "T12:00:00+05:30").toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short" }), target: 0, breakeven: 0, sl: 0, other: 0, total: 0 };
      if (entry.status === "target3_hit" || entry.status === "stopped_after_t1") b.target++;
      else if (entry.status === "stopped_breakeven") b.breakeven++;
      else if (entry.status === "sl_hit") b.sl++;
      else b.other++;
      b.total++;
      buckets.set(dateKey, b);
    }
    return [...buckets.values()].sort((a, b) => b.dateKey.localeCompare(a.dateKey));
  }, [rows]);

  if (!days.length) return <p className="py-3 text-center text-[10px] text-slate-400">Daily summary fills as AI-INDUS calls close.</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[380px] text-[11px]">
        <thead>
          <tr className="text-left text-slate-400">
            <th className="pb-2">Date</th><th className="pb-2">Target Hit</th><th className="pb-2">Breakeven</th><th className="pb-2">SL</th><th className="pb-2">Other</th><th className="pb-2">Total</th>
          </tr>
        </thead>
        <tbody>
          {days.map((d) => (
            <tr key={d.dateKey} className="border-t border-slate-100">
              <td className="py-2 font-bold text-slate-700">{d.label}</td>
              <td className="py-2 font-black text-emerald-600">{d.target}</td>
              <td className="py-2 font-black text-amber-500">{d.breakeven}</td>
              <td className="py-2 font-black text-rose-600">{d.sl}</td>
              <td className="py-2 text-slate-500">{d.other}</td>
              <td className="py-2 text-slate-500">{d.total}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function AiIndus() {
  const now = useClock();
  const { data: market } = useMarketStatus();
  const tradeLogs = useAppStore((s) => s.tradeLogs);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [openCall, setOpenCall] = useState<string | null>(null);
  const fiveCrude = useCandles("CRUDEOIL", "5", { marked: true });
  const fiveNg = useCandles("NATURALGAS", "5", { marked: true });
  // Manual refresh + a forced refresh every 20 seconds, on top of each query's own polling.
  const qc = useQueryClient();
  const refreshAll = () => {
    qc.invalidateQueries({ queryKey: ["ai-best-bars"] });
    qc.invalidateQueries({ queryKey: ["candles"] });
    qc.invalidateQueries({ queryKey: ["history-30m"] });
    qc.invalidateQueries({ queryKey: ["options-analytics"] });
    qc.invalidateQueries({ queryKey: ["ai-best-contracts"] });
  };
  useEffect(() => {
    const t = window.setInterval(refreshAll, 20_000);
    return () => window.clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [qc]);
  const lastDataAt = Math.max(fiveCrude.dataUpdatedAt || 0, fiveNg.dataUpdatedAt || 0);
  const dataLive = lastDataAt > 0 && now - lastDataAt < 60_000;
  const candlesOf = (s: AiIndusSymbol) => {
    const d = s === "CRUDEOIL" ? fiveCrude.data : fiveNg.data;
    return d && "candles" in d ? d.candles ?? [] : [];
  };
  const neededOf = (e: TradeLogEntry): number | null => {
    const line = (e.meta?.reasons ?? []).find((r) => /underlying move [\d.]+ pts/.test(r));
    const m = line ? /underlying move ([\d.]+) pts/.exec(line) : null;
    return m ? Number(m[1]) : null;
  };
  const postOf = (symbol: AiIndusSymbol, e: TradeLogEntry): PostExit | null =>
    e.closed ? postExitVerdict(e.optSide, e.closedAt, candlesOf(symbol), neededOf(e)) : null;
  const rows = useMemo(() => {
    const out: { symbol: AiIndusSymbol; entry: TradeLogEntry }[] = [];
    for (const [k, entries] of Object.entries(tradeLogs)) {
      if (!k.startsWith(PREFIX + "-")) continue;
      const symbol: AiIndusSymbol = k.includes("NATURALGAS") ? "NATURALGAS" : "CRUDEOIL";
      for (const entry of entries) out.push({ symbol, entry });
    }
    return out.sort((a, b) => b.entry.openedAt - a.entry.openedAt);
  }, [tradeLogs]);
  const verdicts = rows.map(({ symbol, entry }) => postOf(symbol, entry)).filter((p): p is PostExit => p !== null);
  const savedCount = verdicts.filter((v) => v.verdict === "saved").length;
  const missedCount = verdicts.filter((v) => v.verdict === "missed").length;
  // Rupees at one lot — the AI Edge way: net, profit factor, per trade (not win rate).
  const closedWithExit = rows.filter(({ entry }) => entry.closed && entry.exitPrice !== undefined && entry.status !== "data_unknown");
  const rupeesOf = (sym: AiIndusSymbol, e: TradeLogEntry) => Math.round(((e.exitPrice ?? e.entry) - e.entry) * LOT_SIZE[sym]);
  const netRs = closedWithExit.reduce((s, { symbol, entry }) => s + rupeesOf(symbol, entry), 0);
  const grossWin = closedWithExit.reduce((s, { symbol, entry }) => { const r = rupeesOf(symbol, entry); return s + (r > 0 ? r : 0); }, 0);
  const grossLoss = closedWithExit.reduce((s, { symbol, entry }) => { const r = rupeesOf(symbol, entry); return s + (r < 0 ? -r : 0); }, 0);
  const profitFactor = grossLoss > 0 ? Math.round((grossWin / grossLoss) * 100) / 100 : null;
  const perTradeRs = closedWithExit.length ? Math.round(netRs / closedWithExit.length) : null;
  const rs = (n: number) => (n < 0 ? "−" : "+") + "₹" + Math.abs(Math.round(n)).toLocaleString("en-IN");
  const resolved = rows.filter(({ entry }) => entry.closed && ["sl_hit", "stopped_breakeven", "stopped_after_t1", "target3_hit"].includes(entry.status));
  const wins = resolved.filter(({ entry }) => entry.status === "stopped_after_t1" || entry.status === "target3_hit").length;
  const losses = resolved.filter(({ entry }) => entry.status === "sl_hit").length;
  const timeExits = rows.filter(({ entry }) => entry.closed && aiIndusExitReason(entry) !== null).length;
  const sessions = new Set(rows.map(({ entry }) => sessionDayKey(entry.openedAt))).size;
  const perSession = sessions ? Math.round((rows.length / sessions) * 10) / 10 : 0;
  const eta = perSession > 0 ? Math.ceil(200 / perSession) : null;

  return (
    <div className="-mx-4 -mt-4 min-h-screen bg-[#F6F7FE] px-3 pb-12 pt-4 text-slate-800">
      <style>{"@keyframes indusPulse{0%,100%{transform:scaleY(.25)}50%{transform:scaleY(1)}}"}</style>
      <div className="pointer-events-none fixed inset-0" style={{ backgroundImage: "radial-gradient(55% 35% at 85% 0%, rgba(129,140,248,0.22), transparent 62%), radial-gradient(50% 30% at 0% 20%, rgba(251,191,36,0.16), transparent 60%), radial-gradient(45% 30% at 50% 100%, rgba(52,211,153,0.14), transparent 60%)" }} />

      <div className="relative">
        <header className="flex items-center justify-between">
          <div>
            <p className="bg-gradient-to-r from-indigo-600 via-violet-600 to-fuchsia-600 bg-clip-text text-lg font-black text-transparent">Kumar Signals Pro</p>
            <p className="text-[10px] font-semibold text-slate-500">AI-INDUS · MCX Crude Oil &amp; Natural Gas</p>
          </div>
          <div className="text-right">
            <span className={"inline-flex items-center gap-1.5 rounded-full bg-white px-2.5 py-1 text-[10px] font-black shadow-sm " + (market?.isOpen ? "text-emerald-600" : "text-slate-500")}>
              <span className={"h-1.5 w-1.5 rounded-full " + (market?.isOpen ? "bg-emerald-500" : "bg-slate-400")} />{market?.isOpen ? "MCX OPEN" : "MCX CLOSED"}
            </span>
            <p className="mt-1 text-[10px] font-bold text-slate-500 tabular-nums">{istClock(now)} IST</p>
          </div>
        </header>

        <div className="mt-2 flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white/90 px-3 py-2 shadow-sm">
          <LivePulse live={dataLive} at={lastDataAt} />
          <button onClick={refreshAll} className="rounded-lg bg-indigo-600 px-3 py-1 text-[10px] font-black text-white active:scale-95">↻ Refresh</button>
        </div>
        <p className="mt-1 text-[8px] text-slate-400">Auto-refresh every 20 s · tap Refresh any time</p>

        <section className="relative mt-3 overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-violet-600 to-fuchsia-600 p-4 text-white shadow-lg">
          <div className="absolute -right-10 -top-16 h-44 w-44 rounded-full bg-white/15 blur-2xl" />
          <p className="relative text-[10px] font-black uppercase tracking-[0.25em] text-white/70">Momentum console</p>
          <h1 className="relative mt-1 text-3xl font-black tracking-tight">AI-INDUS</h1>
          <p className="relative mt-1 text-[11px] leading-relaxed text-white/85">TREND (10-bar breakout with EMA20 &gt; EMA50 — the rally-day base), IGNITION (range ≥ 1.5 × ATR, body ≥ 60%), IGNITION-2 (range ≥ 1.2 × ATR, body ≥ 45%) or ORB (09:00–09:15 IST opening range). Target ₹2,000 NET per lot · 10-point premium stop · 45-minute time stop · 15-minute pre-close exit.</p>
          <div className="relative mt-2 flex flex-wrap gap-1.5 text-[9px] font-black">
            <span className="rounded-full bg-white/20 px-2 py-1">7 TIMEFRAMES</span>
            <span className="rounded-full bg-white/20 px-2 py-1">₹2,000 NET / LOT</span>
            <span className="rounded-full bg-white/20 px-2 py-1">PAPER · NO ORDERS</span>
          </div>
        </section>

        <div className="mt-4 space-y-4">
          <MarketConsole symbol="CRUDEOIL" now={now} />
          <MarketConsole symbol="NATURALGAS" now={now} />
        </div>

        <section className="mt-4 rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-black text-slate-800"><ShieldCheck size={14} className="text-indigo-500" /> Call History</p>
          <p className="mt-1 text-[10px] leading-relaxed text-slate-500">Every AI-INDUS paper call ever made, newest first — exact time and price it was called, and once closed, the exact time and price of whichever target / breakeven / stop / time rule closed it. Tap a card to see what the price did after it closed.</p>
          {verdicts.length > 0 && <p className="mt-1 text-[10px] font-bold text-slate-600">After the close: <span className="text-emerald-600">saved {savedCount}</span> · <span className="text-rose-600">missed {missedCount}</span> · flat {verdicts.length - savedCount - missedCount}</p>}
          {rows.length === 0
            ? <p className="py-5 text-center text-[11px] text-slate-400">No AI-INDUS calls yet. A call is recorded the moment a signal passes every gate.</p>
            : <div className="mt-3 space-y-2">
              {(historyOpen ? rows : rows.slice(0, 6)).map(({ symbol, entry }) => <CallHistoryCard key={entry.id} symbol={symbol} entry={entry} post={postOf(symbol, entry)} expanded={openCall === entry.id} onToggle={() => setOpenCall((v) => (v === entry.id ? null : entry.id))} />)}
              {rows.length > 6 && <button onClick={() => setHistoryOpen((v) => !v)} className="flex w-full items-center justify-center gap-1 py-2 text-[11px] font-black text-indigo-600">{historyOpen ? "Show less" : "Show all " + rows.length} <ChevronDown size={13} className={historyOpen ? "rotate-180" : ""} /></button>}
            </div>}
        </section>

        <section className="mt-4 rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-black text-slate-800"><CalendarDays size={14} className="text-violet-500" /> Day-wise Log</p>
          <p className="mb-2 mt-1 text-[10px] text-slate-500">One MCX session per date · Asia/Kolkata. Unknown/manual closures are not treated as wins or losses.</p>
          <DayWiseLog rows={rows} />
        </section>

        <section className="mt-4 rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-sm">
          <p className="flex items-center gap-1.5 text-xs font-black text-slate-800"><Target size={14} className="text-amber-500" /> Honest maths</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <Cell k="Net ₹ (1 lot)" v={closedWithExit.length ? rs(netRs) : "—"} c={netRs >= 0 ? "text-emerald-600" : "text-rose-600"} />
            <Cell k="Profit factor" v={profitFactor === null ? "—" : profitFactor.toFixed(2)} c={profitFactor !== null && profitFactor >= 1 ? "text-emerald-600" : "text-slate-700"} />
            <Cell k="Per trade" v={perTradeRs === null ? "—" : rs(perTradeRs)} c={(perTradeRs ?? 0) >= 0 ? "text-emerald-600" : "text-rose-600"} />
            <Cell k="Calls issued" v={String(rows.length)} />
            <Cell k="Resolved" v={String(resolved.length)} />
            <Cell k="Wins T1+" v={String(wins)} c="text-emerald-600" />
            <Cell k="Stop hits" v={String(losses)} c="text-rose-600" />
            <Cell k="Time exits" v={String(timeExits)} />
            <Cell k="Calls / session" v={String(perSession)} />
          </div>
          <p className="mt-1.5 text-[9px] leading-relaxed text-slate-400">Net ₹ and profit factor are rupees at one lot on the closed calls (exit premium − entry, × lot: Crude 100, Gas 1,250) — the same basis AI Edge uses. Win rate alone is not an edge: an engine can win most calls and still lose money.</p>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-500">₹2,000 NET per lot = 20 premium points on the 100-barrel Crude lot, about 1.7 points on the 1,250-unit Gas lot. 100 wins = 2,000 points; at a 50% win rate that is about 200 calls. There is no daily call cap on this page — every signal that passes the data and plan gates is recorded. At the pace so far ({perSession} per session) 200 calls needs about {eta === null ? "—" : eta} sessions. Arithmetic, not a forecast.</p>
        </section>

        <p className="mt-4 px-3 text-center text-[9px] leading-relaxed text-slate-400">Educational paper simulation only, not financial advice. Futures are reference-only. Every call is an MCX CE/PE option contract. Actual fills, spread, IV, theta and slippage can differ from the model.</p>
      </div>
    </div>
  );
}
