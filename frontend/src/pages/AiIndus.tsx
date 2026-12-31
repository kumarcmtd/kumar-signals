// AI-INDUS — momentum page (dark design), a different engine from AI-BEST 2000.
//
// Signal: IGNITION (range/ATR expansion candle) or ORB (opening range breakout).
// Target: Rs 2,000 NET per lot, the owner's objective.
// Exits: 10-point premium stop, 45-minute time stop, 15-minute pre-close exit.
// Paper only. History keys: AIINDUS-CRUDEOIL / AIINDUS-NATURALGAS.

import { useEffect, useMemo, useState } from "react";
import { Activity, Flame, ShieldCheck, Target, TrendingDown, TrendingUp, Zap } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api/client";
import { useCandles, useHistory30m, useMarketStatus, useOptionsAnalytics } from "../api/hooks";
import { useBestBars } from "../hooks/aiBest/useBestBars";
import { effectiveStopFor, liveLtpFor, useEliteTradeLog } from "../hooks/useTradeLog";
import { useAppStore, type TradeLogEntry } from "../store/appStore";
import { mcxSessionAt } from "../utils/mcxSession";
import { sessionDayKey } from "../utils/tradeLogStats";
import { pickOption } from "../utils/aiBest/options";
import { tradePlan } from "../utils/aiBest/target";
import { DEFAULT_COSTS, LOT_SIZE, TICK_SIZE } from "../utils/strategy/costs";
import {
  AI_INDUS, AI_INDUS_TIMEFRAMES, atrBefore, buildAiIndusFrames, aiIndusMoveGate, scanAiIndusTimeframes,
  type AiIndusSymbol, type AiIndusTimeframe,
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
function clock(ms: number | null): string {
  return ms === null ? "—" : new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}
function statusOf(e: TradeLogEntry): string {
  const r = aiIndusExitReason(e);
  if (r === "time_stop") return "TIME STOP";
  if (r === "pre_close") return "PRE-CLOSE";
  if (e.status === "sl_hit") return "STOP HIT";
  if (e.status === "stopped_breakeven") return "BREAKEVEN";
  if (e.status === "stopped_after_t1") return "T2 LOCKED";
  if (e.status === "target3_hit") return "T3 HIT";
  if (e.status === "closed_eod") return "SESSION CLOSE";
  if (e.status === "running") return "RUNNING";
  return e.status.toUpperCase();
}
function tone(e: TradeLogEntry): string {
  if (!e.closed) return "text-sky-300";
  if (e.status === "sl_hit") return "text-rose-400";
  if (e.status === "target3_hit" || e.status === "stopped_after_t1") return "text-emerald-400";
  return "text-slate-300";
}
function Tile({ label, value, tone: t = "text-slate-100" }: { label: string; value: string; tone?: string }) {
  return <div className="rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2"><p className="text-[9px] uppercase tracking-wide text-slate-500">{label}</p><p className={"mt-0.5 text-sm font-black tabular-nums " + t}>{value}</p></div>;
}
function Gate({ ok, label, note }: { ok: boolean; label: string; note?: string }) {
  return (
    <div className="flex items-start gap-2 py-1">
      <span className={"mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-black " + (ok ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300")}>{ok ? "✓" : "×"}</span>
      <div className="min-w-0"><p className={"text-[11px] font-bold " + (ok ? "text-slate-200" : "text-slate-400")}>{label}</p>{note && <p className="text-[10px] leading-snug text-slate-500">{note}</p>}</div>
    </div>
  );
}

function MarketPanel({ symbol, now }: { symbol: AiIndusSymbol; now: number }) {
  const one = useBestBars(symbol);
  const five = useCandles(symbol, "5", { marked: true });
  const history30 = useHistory30m(symbol, true);
  const options = useOptionsAnalytics(symbol);
  const contracts = useQuery({ queryKey: ["ai-best-contracts"], queryFn: api.aiBestContracts, staleTime: 6 * 60 * 60_000, refetchInterval: false });
  const allLogs = useAppStore((s) => s.tradeLogs);
  const setTradeLog = useAppStore((s) => s.setTradeLog);
  const key = PREFIX + "-" + symbol;
  const history = allLogs[key] ?? [];
  const last = history[history.length - 1];
  const open = last && !last.closed ? last : null;

  const session = mcxSessionAt(now);
  const m1 = one.data?.candles ?? [];
  const c5 = five.data && "candles" in five.data ? five.data.candles ?? [] : [];
  const c30 = history30.data && "candles" in history30.data ? history30.data.candles ?? [] : [];
  const frames = useMemo(() => buildAiIndusFrames(m1, c5, c30, now), [m1, c5, c30, now]);
  const opportunities = useMemo(() => scanAiIndusTimeframes(symbol, frames), [symbol, frames]);
  const primary = opportunities[0] ?? null;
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

  const issuedToday = Object.entries(allLogs).filter(([k]) => k.startsWith(PREFIX + "-")).reduce((s, [, list]) => s + list.filter((e) => sessionDayKey(e.openedAt) === sessionDayKey(now)).length, 0);
  const dailyLoss = Object.entries(allLogs).filter(([k]) => k.startsWith(PREFIX + "-")).reduce((s, [k, list]) => s + list.filter((e) => e.closed && e.closedAt !== null && sessionDayKey(e.closedAt) === sessionDayKey(now) && (e.status === "sl_hit" || e.status === "closed_eod" || e.status === "closed_manual")).reduce((loss, e) => loss + Math.max(0, (e.entry - (e.exitPrice ?? e.stop)) * LOT_SIZE[k.includes("NATURALGAS") ? "NATURALGAS" : "CRUDEOIL"]), 0), 0);
  const cooldown = !!last && last.closed && last.status === "sl_hit" && last.closedAt !== null && now - last.closedAt < AI_INDUS.cooldownMin * 60_000;
  const repeated = !!primary && history.some((e) => e.meta?.label === primary.eventKey);

  const gates: { ok: boolean; label: string; note?: string }[] = [
    { ok: session.isOpen, label: "MCX session open", note: session.isOpen ? "closes " + session.closeLabel : "market closed — new paper entries pause" },
    { ok: feedFresh, label: "1-minute feed fresh (≤ 3 min)", note: feed ? (feed.source ?? "unknown") + " · " + clock(feedAt) : "no feed" },
    { ok: feed5Fresh, label: "5-minute feed fresh (≤ 10 min)", note: name5 ?? "contract unknown" },
    { ok: namesKnown && !mismatch, label: "Contract names match (1m = 5m)", note: namesKnown ? (mismatch ? name1 + " vs " + name5 : name1 ?? "") : "name unknown" },
    { ok: !incomplete, label: "No bad Upstox row in 30 min", note: incomplete ? "a rowCheck row was seen" : "clean" },
    { ok: chainFresh, label: "Option chain fresh (≤ 2 min)", note: chainFresh ? "live" : "stale or unavailable" },
    { ok: lotOk, label: "Lot size verified", note: lotOk ? String(lot) : "unknown" },
    { ok: !!primary, label: "Signal (IGNITION or ORB)", note: primary ? primary.method + " · " + TF[primary.timeframe] + " · " + primary.side : "no signal on any of the 7 timeframes" },
    { ok: !open, label: "No call already running", note: open ? open.strike + " " + open.optSide + " running" : "free" },
    { ok: !!pick?.chosen, label: "Liquid ATM/ITM option found", note: pick?.chosen ? pick.chosen.label : (pick?.reasons?.[0] ?? "no chain") },
    { ok: !!plan, label: "₹2,000 NET plan modelled", note: plan ? "buy ₹" + plan.buy.toFixed(2) + " → target ₹" + plan.target.toFixed(2) + " (RR " + plan.rr + ":1)" : "cannot model from this option" },
    { ok: !!moveGate && moveGate.ok, label: "Move gate ≤ " + AI_INDUS.moveAtr15Max + " × ATR(15m)", note: moveGate?.ratio === null || moveGate?.ratio === undefined ? "no ATR yet" : (plan ? Math.round(plan.movePts) + " pts = " + moveGate.ratio + " × ATR(15m)" : "—") },
    { ok: issuedToday < AI_INDUS.dailyCalls, label: "Daily call cap " + AI_INDUS.dailyCalls, note: issuedToday + " issued today" },
    { ok: dailyLoss < AI_INDUS.dailyLossRs, label: "Daily loss cap ₹" + AI_INDUS.dailyLossRs.toLocaleString("en-IN"), note: "₹" + Math.round(dailyLoss) + " lost today" },
    { ok: !cooldown, label: AI_INDUS.cooldownMin + "-min cooldown after a stop", note: cooldown ? "wait" : "ready" },
    { ok: !repeated, label: "Event not already recorded", note: repeated ? "duplicate" : "new" },
  ];
  const allOk = gates.every((g) => g.ok);
  const canIssue = allOk && !!primary && !!plan && !!pick?.chosen;
  const firstFail = gates.find((g) => !g.ok);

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
  const tracked = useEliteTradeLog(key, decision, canIssue && primary ? primary.side : null, projection, chainNow, meta);
  const trackedLast = tracked[tracked.length - 1];
  const livePremium = trackedLast && !trackedLast.closed ? liveLtpFor(chainNow, trackedLast.strike, trackedLast.optSide) : null;

  useEffect(() => {
    const latest = tracked[tracked.length - 1];
    if (!latest || latest.closed) return;
    const ltp = liveLtpFor(chainNow, latest.strike, latest.optSide);
    const closed = aiIndusExit(latest, ltp, now, mcxSessionAt(now));
    if (closed) setTradeLog(key, [...tracked.slice(0, -1), closed.entry]);
  }, [tracked, chainNow, now, key, setTradeLog]);

  return (
    <section className="rounded-3xl border border-white/10 bg-[#0E1626] p-4">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 to-violet-600 text-white">{symbol === "CRUDEOIL" ? <Flame size={16} /> : <Zap size={16} />}</span>
          <div><p className="text-sm font-black text-slate-100">{NAME[symbol]}</p><p className="text-[9px] text-slate-500">{name1 ?? "contract unknown"} · MCX futures reference</p></div>
        </div>
        <span className={"rounded-full px-2 py-1 text-[9px] font-black " + (dataOk ? "bg-emerald-500/15 text-emerald-300" : "bg-amber-500/15 text-amber-300")}>{dataOk ? "DATA OK" : "CHECK DATA"}</span>
      </div>

      <div className="mt-3 grid grid-cols-4 gap-2">
        <Tile label="Underlying" value={underlying === null ? "—" : underlying.toFixed(2)} />
        <Tile label="ATR 15m" value={atr15 === null ? "—" : atr15.toFixed(2)} />
        <Tile label="Session" value={session.isOpen ? "OPEN" : "CLOSED"} tone={session.isOpen ? "text-emerald-300" : "text-slate-400"} />
        <Tile label="Time to close" value={minutesToClose + "m"} />
      </div>

      <div className="mt-3 flex gap-1">
        {AI_INDUS_TIMEFRAMES.map((tf) => {
          const o = opportunities.find((x) => x.timeframe === tf);
          return <div key={tf} className={"flex-1 rounded-lg border px-1 py-1 text-center " + (o ? (o.side === "CE" ? "border-emerald-500/40 bg-emerald-500/10" : "border-rose-500/40 bg-rose-500/10") : "border-white/5 bg-white/[0.02]")}>
            <p className="text-[8px] font-black text-slate-500">{TF[tf]}</p>
            <p className={"text-[8px] font-black " + (o ? (o.side === "CE" ? "text-emerald-300" : "text-rose-300") : "text-slate-700")}>{o ? o.side : "·"}</p>
          </div>;
        })}
      </div>

      {primary && (
        <div className={"mt-3 rounded-2xl border p-3 " + (primary.side === "CE" ? "border-emerald-500/30 bg-emerald-500/[0.07]" : "border-rose-500/30 bg-rose-500/[0.07]")}>
          <div className="flex items-center justify-between gap-2">
            <p className={"flex items-center gap-1.5 text-lg font-black " + (primary.side === "CE" ? "text-emerald-300" : "text-rose-300")}>{primary.side === "CE" ? <TrendingUp size={18} /> : <TrendingDown size={18} />} {primary.side} · {primary.method}</p>
            <span className="rounded-full bg-white/10 px-2 py-0.5 text-[9px] font-black text-slate-300">{TF[primary.timeframe]} · {primary.strength}/100</span>
          </div>
          <p className="mt-1 text-[11px] text-slate-300">{primary.method === "ORB" ? "Opening range breakout" : "Momentum ignition"} · level ₹{primary.level.toFixed(2)} · close ₹{primary.triggerPrice.toFixed(2)} · invalidation ₹{primary.invalidation.toFixed(2)}</p>
          <ul className="mt-2 space-y-0.5">{primary.reasons.map((r) => <li key={r} className="text-[10px] leading-snug text-slate-400">• {r}</li>)}</ul>
        </div>
      )}

      <div className="mt-3 rounded-2xl border border-white/5 bg-black/20 p-3">
        <p className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wide text-slate-400"><Activity size={12} /> Gate board {firstFail ? <span className="ml-auto normal-case text-amber-300">blocked: {firstFail.label}</span> : <span className="ml-auto normal-case text-emerald-300">all gates pass</span>}</p>
        <div className="mt-1 grid grid-cols-1 gap-x-4 sm:grid-cols-2">
          {gates.map((g) => <Gate key={g.label} ok={g.ok} label={g.label} note={g.note} />)}
        </div>
      </div>

      {trackedLast && (
        <div className="mt-3 rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.06] to-transparent p-3">
          <div className="flex items-start justify-between gap-2">
            <div><p className="text-[10px] font-black uppercase tracking-wide text-slate-500">Paper call · {clock(trackedLast.openedAt)}</p><p className="text-base font-black text-slate-100">{trackedLast.strike} {trackedLast.optSide} · entry ₹{trackedLast.entry.toFixed(2)}</p></div>
            <span className={"text-[10px] font-black " + tone(trackedLast)}>{statusOf(trackedLast)}</span>
          </div>
          <div className="mt-2 grid grid-cols-4 gap-2">
            <Tile label="T1 target" value={"₹" + trackedLast.targets[0].toFixed(2)} tone="text-emerald-300" />
            <Tile label="T2" value={"₹" + trackedLast.targets[1].toFixed(2)} tone="text-emerald-300" />
            <Tile label="T3" value={"₹" + trackedLast.targets[2].toFixed(2)} tone="text-emerald-300" />
            <Tile label="Stop" value={"₹" + effectiveStopFor(trackedLast).toFixed(2)} tone="text-rose-300" />
            <Tile label="Live premium" value={livePremium === null ? "—" : "₹" + livePremium.toFixed(2)} tone="text-indigo-300" />
            <Tile label="Exit" value={trackedLast.closed ? (trackedLast.exitPrice !== undefined ? "₹" + trackedLast.exitPrice.toFixed(2) : "—") : "—"} />
            <Tile label="Lot" value={LOT_SIZE[symbol].toLocaleString("en-IN")} />
            <Tile label="Age" value={trackedLast.closed && trackedLast.closedAt ? Math.max(0, Math.round((trackedLast.closedAt - trackedLast.openedAt) / 60_000)) + "m" : Math.max(0, Math.round((now - trackedLast.openedAt) / 60_000)) + "m"} />
          </div>
        </div>
      )}

      {!trackedLast && !primary && (
        <div className="mt-3 rounded-2xl border border-dashed border-white/10 p-4 text-center">
          <p className="text-xs font-black text-slate-300">No signal right now</p>
          <p className="mt-1 text-[10px] text-slate-500">Both detectors scan all seven timeframes. A call appears only when a completed ignition candle or opening-range break passes every gate above.</p>
        </div>
      )}
    </section>
  );
}

function HistoryLine({ symbol, entry }: { symbol: AiIndusSymbol; entry: TradeLogEntry }) {
  return (
    <div className="flex items-center justify-between gap-2 rounded-xl border border-white/5 bg-white/[0.03] px-3 py-2">
      <div className="min-w-0">
        <p className="text-[11px] font-black text-slate-200">{entry.strike} {entry.optSide} · entry ₹{entry.entry.toFixed(2)}</p>
        <p className="text-[9px] text-slate-500">{NAME[symbol]} · {clock(entry.openedAt)}{entry.closedAt ? " → " + clock(entry.closedAt) : ""} · T1 ₹{entry.targets[0].toFixed(2)} · stop ₹{entry.stop.toFixed(2)}</p>
      </div>
      <span className={"shrink-0 text-[9px] font-black " + tone(entry)}>{statusOf(entry)}</span>
    </div>
  );
}

export function AiIndus() {
  const now = useClock();
  const { data: market } = useMarketStatus();
  const tradeLogs = useAppStore((s) => s.tradeLogs);
  const rows = useMemo(() => {
    const out: { symbol: AiIndusSymbol; entry: TradeLogEntry }[] = [];
    for (const [k, entries] of Object.entries(tradeLogs)) {
      if (!k.startsWith(PREFIX + "-")) continue;
      const symbol: AiIndusSymbol = k.includes("NATURALGAS") ? "NATURALGAS" : "CRUDEOIL";
      for (const entry of entries) out.push({ symbol, entry });
    }
    return out.sort((a, b) => b.entry.openedAt - a.entry.openedAt);
  }, [tradeLogs]);
  const resolved = rows.filter(({ entry }) => entry.closed && ["sl_hit", "stopped_breakeven", "stopped_after_t1", "target3_hit"].includes(entry.status));
  const wins = resolved.filter(({ entry }) => entry.status === "stopped_after_t1" || entry.status === "target3_hit").length;
  const losses = resolved.filter(({ entry }) => entry.status === "sl_hit").length;
  const timeExits = rows.filter(({ entry }) => entry.closed && aiIndusExitReason(entry) !== null).length;
  const sessions = new Set(rows.map(({ entry }) => sessionDayKey(entry.openedAt))).size;
  const perSession = sessions ? Math.round((rows.length / sessions) * 10) / 10 : 0;
  const eta = perSession > 0 ? Math.ceil(200 / perSession) : null;

  return (
    <div className="-mx-4 -mt-4 min-h-screen bg-[#070B14] px-3 pb-10 pt-4 text-slate-200">
      <header className="rounded-3xl border border-white/10 bg-gradient-to-br from-indigo-600/25 via-[#0E1626] to-[#0E1626] p-4">
        <div className="flex items-center justify-between">
          <p className="text-[10px] font-black uppercase tracking-[0.2em] text-indigo-300">Kumar Signals Pro</p>
          <span className={"rounded-full px-2 py-0.5 text-[9px] font-black " + (market?.isOpen ? "bg-emerald-500/20 text-emerald-300" : "bg-white/10 text-slate-400")}>{market?.isOpen ? "MCX OPEN" : "MCX CLOSED"}</span>
        </div>
        <h1 className="mt-2 text-3xl font-black tracking-tight text-white">AI<span className="text-indigo-400">-</span>INDUS</h1>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">Momentum engine: an IGNITION candle (range ≥ 1.5 × ATR, body ≥ 60%, ATR expanding) or an opening-range breakout (09:00–09:15 IST). Target ₹2,000 NET per lot; 10-point premium stop, 45-minute time stop, 15-minute pre-close exit. Paper only — no broker orders.</p>
        <div className="mt-3 flex flex-wrap gap-1.5 text-[9px] font-black">
          <span className="rounded-full bg-indigo-500/20 px-2.5 py-1 text-indigo-200">7 timeframes</span>
          <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-emerald-300">₹2,000 NET / lot</span>
          <span className="rounded-full bg-white/10 px-2.5 py-1 text-slate-300">PAPER · NO ORDERS</span>
        </div>
      </header>

      <div className="mt-4 space-y-4"><MarketPanel symbol="CRUDEOIL" now={now} /><MarketPanel symbol="NATURALGAS" now={now} /></div>

      <section className="mt-4 rounded-3xl border border-white/10 bg-[#0E1626] p-4">
        <p className="flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-slate-400"><Target size={14} className="text-orange-400" /> Honest maths</p>
        <div className="mt-2 grid grid-cols-3 gap-2">
          <Tile label="Calls issued" value={String(rows.length)} />
          <Tile label="Resolved" value={String(resolved.length)} />
          <Tile label="Wins (T1+) " value={String(wins)} tone="text-emerald-300" />
          <Tile label="Stop hits" value={String(losses)} tone="text-rose-300" />
          <Tile label="Time / pre-close" value={String(timeExits)} />
          <Tile label="Calls / session" value={String(perSession)} />
        </div>
        <p className="mt-2 text-[10px] leading-relaxed text-slate-500">₹2,000 NET per lot = 20 premium points on the 100-barrel Crude lot, about 1.7 points on the 1,250-unit Gas lot. 100 wins = 2,000 points; at a 50% win rate that is about 200 calls; at the {AI_INDUS.dailyCalls}-call daily cap about 67 sessions. At the pace so far ({perSession} calls per session) 200 calls needs about {eta === null ? "—" : eta} sessions. Arithmetic, not a forecast.</p>
      </section>

      <section className="mt-4 rounded-3xl border border-white/10 bg-[#0E1626] p-4">
        <p className="mb-2 flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wide text-slate-400"><ShieldCheck size={14} className="text-sky-400" /> AI-INDUS call history</p>
        {rows.length === 0 ? <p className="py-4 text-center text-xs text-slate-500">No AI-INDUS paper calls yet. A call is recorded the moment a signal passes every gate.</p> : <div className="space-y-2">{rows.slice(0, 12).map(({ symbol, entry }) => <HistoryLine key={entry.id} symbol={symbol} entry={entry} />)}</div>}
      </section>

      <p className="mt-3 px-3 text-center text-[9px] leading-relaxed text-slate-600">Educational paper simulation only, not financial advice. Futures are reference-only. Actual fills, spread, IV, theta and slippage can differ from the model.</p>
    </div>
  );
}
