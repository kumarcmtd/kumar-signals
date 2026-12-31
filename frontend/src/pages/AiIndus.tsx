// AI-INDUS — own design language: a dark trading console (neon cyan/lime on near-black, mono
// numerals, gate pills, a ticket card). No other page in the app looks like this.
//
// Engine: IGNITION (range/ATR expansion candle) or ORB (09:00–09:15 IST opening range break).
// Target Rs 2,000 NET per lot; 10-point premium stop, 45-minute time stop, 15-minute pre-close exit.
// Paper only. History keys: AIINDUS-CRUDEOIL / AIINDUS-NATURALGAS.

import { useEffect, useMemo, useState } from "react";
import { Activity, ArrowDownRight, ArrowUpRight, Crosshair, Radio, ShieldCheck, Timer, Zap } from "lucide-react";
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
const NAME: Record<AiIndusSymbol, string> = { CRUDEOIL: "CRUDE OIL", NATURALGAS: "NATURAL GAS" };
const TF: Record<AiIndusTimeframe, string> = { 1: "1m", 3: "3m", 5: "5m", 10: "10m", 15: "15m", 30: "30m", 60: "1h" };

function useClock() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const t = window.setInterval(() => setNow(Date.now()), 5_000); return () => window.clearInterval(t); }, []);
  return now;
}
function hhmm(ms: number | null): string {
  return ms === null ? "—" : new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
}
function istClock(now: number): string {
  return new Date(now).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit" });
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
  if (!e.closed) return "text-cyan-300";
  if (e.status === "sl_hit") return "text-rose-400";
  if (e.status === "target3_hit" || e.status === "stopped_after_t1") return "text-lime-300";
  return "text-slate-400";
}

function Cell({ k, v, c = "text-white" }: { k: string; v: string; c?: string }) {
  return <div className="rounded-xl bg-white/[0.04] px-2.5 py-2"><p className="text-[9px] font-semibold uppercase tracking-[0.14em] text-slate-500">{k}</p><p className={"mt-0.5 font-mono text-[13px] font-bold tabular-nums " + c}>{v}</p></div>;
}

function Pill({ ok, label, note }: { ok: boolean; label: string; note?: string }) {
  return (
    <div className={"flex min-w-0 items-center gap-1.5 rounded-lg border px-2 py-1 " + (ok ? "border-lime-400/20 bg-lime-400/[0.06]" : "border-rose-400/20 bg-rose-400/[0.06]")} title={note}>
      <span className={"h-1.5 w-1.5 shrink-0 rounded-full " + (ok ? "bg-lime-300 shadow-[0_0_6px_#a3e635]" : "bg-rose-400")} />
      <span className={"truncate text-[10px] font-semibold " + (ok ? "text-slate-300" : "text-rose-200")}>{label}</span>
    </div>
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
  // /api/candles includes the 5-minute candle still forming (its close is in the FUTURE), so the
  // old test "last5Close <= now" was false all session and blocked every call. Judge the last
  // FINISHED 5-minute bar instead: frames[5] holds only bars whose close is already in the past.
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

  const issuedToday = Object.entries(allLogs).filter(([k]) => k.startsWith(PREFIX + "-")).reduce((s, [, list]) => s + list.filter((e) => sessionDayKey(e.openedAt) === sessionDayKey(now)).length, 0);
  const dailyLoss = Object.entries(allLogs).filter(([k]) => k.startsWith(PREFIX + "-")).reduce((s, [k, list]) => s + list.filter((e) => e.closed && e.closedAt !== null && sessionDayKey(e.closedAt) === sessionDayKey(now) && (e.status === "sl_hit" || e.status === "closed_eod" || e.status === "closed_manual")).reduce((loss, e) => loss + Math.max(0, (e.entry - (e.exitPrice ?? e.stop)) * LOT_SIZE[k.includes("NATURALGAS") ? "NATURALGAS" : "CRUDEOIL"]), 0), 0);
  const cooldown = !!last && last.closed && last.status === "sl_hit" && last.closedAt !== null && now - last.closedAt < AI_INDUS.cooldownMin * 60_000;
  const repeated = !!primary && history.some((e) => e.meta?.label === primary.eventKey);

  const gates: { ok: boolean; label: string; note?: string }[] = [
    { ok: session.isOpen, label: "Session", note: session.isOpen ? "MCX open, closes " + session.closeLabel : "MCX closed" },
    { ok: feedFresh, label: "1m feed", note: (feed?.source ?? "unknown") + " · " + hhmm(feedAt) },
    { ok: feed5Fresh, label: "5m feed", note: name5 ?? "contract unknown" },
    { ok: namesKnown && !mismatch, label: "Contracts match", note: namesKnown ? (mismatch ? name1 + " vs " + name5 : name1 ?? "") : "name unknown" },
    { ok: !incomplete, label: "Rows clean", note: "no bad Upstox row in 30 min" },
    { ok: chainFresh, label: "Option chain", note: "≤ 2 min" },
    { ok: lotOk, label: "Lot size", note: lotOk ? String(lot) : "unknown" },
    { ok: !!primary, label: "Signal", note: primary ? primary.method + " " + TF[primary.timeframe] + " " + primary.side : "no signal" },
    { ok: !open, label: "No open call", note: open ? open.strike + " " + open.optSide + " running" : "free" },
    { ok: !!pick?.chosen, label: "Liquid strike", note: pick?.chosen ? pick.chosen.label : (pick?.reasons?.[0] ?? "no chain") },
    { ok: !!plan, label: "₹2,000 plan", note: plan ? "RR " + plan.rr + ":1" : "cannot model" },
    { ok: !!moveGate && moveGate.ok, label: "Move gate", note: moveGate?.ratio === null || moveGate?.ratio === undefined ? "no ATR" : moveGate.ratio + " × ATR15 (max " + AI_INDUS.moveAtr15Max + ")" },
    { ok: issuedToday < AI_INDUS.dailyCalls, label: "Daily cap", note: issuedToday + " / " + AI_INDUS.dailyCalls },
    { ok: dailyLoss < AI_INDUS.dailyLossRs, label: "Loss cap", note: "₹" + Math.round(dailyLoss) + " / ₹" + AI_INDUS.dailyLossRs.toLocaleString("en-IN") },
    { ok: !cooldown, label: "Cooldown", note: cooldown ? "wait " + AI_INDUS.cooldownMin + "m" : "ready" },
    { ok: !repeated, label: "Not repeated", note: repeated ? "duplicate event" : "new event" },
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

  const side = primary?.side ?? null;
  const accent = side === "CE" ? "text-lime-300" : side === "PE" ? "text-rose-300" : "text-slate-500";
  const rail = side === "CE" ? "from-lime-400/70" : side === "PE" ? "from-rose-400/70" : "from-slate-600/50";

  return (
    <section className="relative overflow-hidden rounded-[26px] border border-white/[0.07] bg-[#0A0F1A] shadow-[0_20px_60px_-30px_rgba(0,0,0,0.9)]">
      <div className={"absolute inset-y-0 left-0 w-[3px] bg-gradient-to-b to-transparent " + rail} />
      <div className="p-4 pl-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-mono text-[10px] tracking-[0.3em] text-slate-500">{NAME[symbol]}</p>
            <p className="mt-1 font-mono text-[26px] font-bold leading-none tracking-tight text-white tabular-nums">{underlying === null ? "—" : underlying.toFixed(2)}</p>
            <p className="mt-1 truncate text-[9px] text-slate-500">{name1 ?? "contract unknown"} · ATR15 {atr15 === null ? "—" : atr15.toFixed(2)} · close in {minutesToClose}m</p>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <span className={"flex items-center gap-1 rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold " + (dataOk ? "border-lime-400/30 text-lime-300" : "border-amber-400/30 text-amber-300")}>
              <span className={"h-1.5 w-1.5 rounded-full " + (dataOk ? "animate-pulse bg-lime-300" : "bg-amber-300")} />{dataOk ? "LIVE" : "CHECK DATA"}
            </span>
            <span className={"rounded-full border px-2 py-0.5 font-mono text-[9px] font-bold " + (session.isOpen ? "border-cyan-400/30 text-cyan-300" : "border-white/10 text-slate-500")}>{session.isOpen ? "MCX OPEN" : "MCX CLOSED"}</span>
          </div>
        </div>

        <div className="mt-3 flex gap-1">
          {AI_INDUS_TIMEFRAMES.map((tf) => {
            const o = opportunities.find((x) => x.timeframe === tf);
            return (
              <div key={tf} className={"flex-1 rounded-lg border px-1 py-1 text-center " + (o ? (o.side === "CE" ? "border-lime-400/40 bg-lime-400/10" : "border-rose-400/40 bg-rose-400/10") : "border-white/[0.05] bg-white/[0.02]")}>
                <p className="font-mono text-[8px] font-bold text-slate-500">{TF[tf]}</p>
                <p className={"font-mono text-[9px] font-bold " + (o ? (o.side === "CE" ? "text-lime-300" : "text-rose-300") : "text-slate-700")}>{o ? o.side : "·"}</p>
              </div>
            );
          })}
        </div>

        {primary && (
          <div className={"mt-3 rounded-2xl border p-3 " + (primary.side === "CE" ? "border-lime-400/25 bg-lime-400/[0.05]" : "border-rose-400/25 bg-rose-400/[0.05]")}>
            <div className="flex items-end justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className={"font-mono text-[34px] font-black leading-none " + accent}>{primary.side}</span>
                <span className={"flex items-center gap-1 rounded-md px-1.5 py-0.5 font-mono text-[9px] font-bold " + (primary.side === "CE" ? "bg-lime-400/15 text-lime-200" : "bg-rose-400/15 text-rose-200")}>
                  {primary.side === "CE" ? <ArrowUpRight size={11} /> : <ArrowDownRight size={11} />}{primary.method}
                </span>
              </div>
              <div className="text-right">
                <p className="font-mono text-[10px] text-slate-500">{TF[primary.timeframe]} · strength</p>
                <p className="font-mono text-[15px] font-bold text-white tabular-nums">{primary.strength}<span className="text-[10px] text-slate-500">/100</span></p>
              </div>
            </div>
            <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.06]">
              <div className={"h-full rounded-full " + (primary.side === "CE" ? "bg-lime-400" : "bg-rose-400")} style={{ width: primary.strength + "%" }} />
            </div>
            <div className="mt-2 grid grid-cols-3 gap-2">
              <Cell k="Level" v={primary.level.toFixed(2)} />
              <Cell k="Close" v={primary.triggerPrice.toFixed(2)} />
              <Cell k="Invalidation" v={primary.invalidation.toFixed(2)} c="text-rose-300" />
            </div>
            <ul className="mt-2 space-y-0.5">{primary.reasons.map((r) => <li key={r} className="font-mono text-[9.5px] leading-relaxed text-slate-400">› {r}</li>)}</ul>
          </div>
        )}

        <div className="mt-3">
          <p className="mb-1.5 flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500">
            <Crosshair size={11} /> Gate board
            <span className={"ml-auto normal-case tracking-normal " + (firstFail ? "text-amber-300" : "text-lime-300")}>{firstFail ? "blocked · " + firstFail.label : "all clear"}</span>
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {gates.map((g) => <Pill key={g.label} ok={g.ok} label={g.label} note={g.note} />)}
          </div>
          {firstFail?.note && <p className="mt-1.5 font-mono text-[9px] text-slate-500">why: {firstFail.note}</p>}
        </div>

        {trackedLast && (
          <div className="relative mt-3 overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.07] to-transparent p-3">
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-mono text-[9px] uppercase tracking-[0.2em] text-slate-500">Paper ticket · {hhmm(trackedLast.openedAt)}</p>
                <p className="mt-0.5 font-mono text-[19px] font-bold leading-none text-white tabular-nums">{trackedLast.strike} {trackedLast.optSide} <span className="text-[12px] text-slate-400">@ ₹{trackedLast.entry.toFixed(2)}</span></p>
              </div>
              <span className={"font-mono text-[10px] font-bold " + tone(trackedLast)}>{statusOf(trackedLast)}</span>
            </div>
            <div className="mt-2 grid grid-cols-4 gap-2">
              <Cell k="T1" v={"₹" + trackedLast.targets[0].toFixed(2)} c="text-lime-300" />
              <Cell k="T2" v={"₹" + trackedLast.targets[1].toFixed(2)} c="text-lime-300" />
              <Cell k="T3" v={"₹" + trackedLast.targets[2].toFixed(2)} c="text-lime-300" />
              <Cell k="Stop" v={"₹" + effectiveStopFor(trackedLast).toFixed(2)} c="text-rose-300" />
              <Cell k="Live" v={livePremium === null ? "—" : "₹" + livePremium.toFixed(2)} c="text-cyan-300" />
              <Cell k="Exit" v={trackedLast.closed && trackedLast.exitPrice !== undefined ? "₹" + trackedLast.exitPrice.toFixed(2) : "—"} />
              <Cell k="Lot" v={LOT_SIZE[symbol].toLocaleString("en-IN")} />
              <Cell k="Age" v={(trackedLast.closed && trackedLast.closedAt ? Math.max(0, Math.round((trackedLast.closedAt - trackedLast.openedAt) / 60_000)) : Math.max(0, Math.round((now - trackedLast.openedAt) / 60_000))) + "m"} />
            </div>
          </div>
        )}

        {!trackedLast && !primary && (
          <div className="mt-3 rounded-2xl border border-dashed border-white/10 px-4 py-5 text-center">
            <p className="font-mono text-[11px] font-bold text-slate-300">NO SIGNAL RIGHT NOW</p>
            <p className="mt-1 text-[10px] text-slate-500">Both detectors scan all seven timeframes. A call appears only when a completed ignition candle or an opening-range break passes every gate.</p>
          </div>
        )}
      </div>
    </section>
  );
}

function HistoryRow({ symbol, entry }: { symbol: AiIndusSymbol; entry: TradeLogEntry }) {
  return (
    <div className="flex items-center gap-3 border-l border-white/[0.06] py-2 pl-3">
      <span className="w-9 shrink-0 font-mono text-[9px] text-slate-500">{hhmm(entry.openedAt)}</span>
      <div className="min-w-0 flex-1">
        <p className="font-mono text-[11px] font-bold text-slate-200">{entry.strike} {entry.optSide} · ₹{entry.entry.toFixed(2)} <span className="text-slate-500">→ T1 ₹{entry.targets[0].toFixed(2)}</span></p>
        <p className="text-[9px] text-slate-500">{NAME[symbol]} · stop ₹{entry.stop.toFixed(2)}{entry.closedAt ? " · closed " + hhmm(entry.closedAt) : ""}</p>
      </div>
      <span className={"shrink-0 font-mono text-[9px] font-bold " + tone(entry)}>{statusOf(entry)}</span>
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
    <div className="-mx-4 -mt-4 min-h-screen bg-[#05070D] px-3 pb-12 pt-4 text-slate-200">
      <div className="pointer-events-none fixed inset-0 opacity-[0.35]" style={{ backgroundImage: "radial-gradient(60% 40% at 80% 0%, rgba(34,211,238,0.10), transparent 60%), radial-gradient(50% 35% at 0% 30%, rgba(163,230,53,0.07), transparent 60%)" }} />

      <div className="relative">
        <header className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-400 to-indigo-500 text-[13px] font-black text-[#05070D]">AI</span>
            <div>
              <p className="font-mono text-[13px] font-black tracking-[0.18em] text-white">INDUS</p>
              <p className="font-mono text-[8px] tracking-[0.25em] text-slate-500">MOMENTUM CONSOLE</p>
            </div>
          </div>
          <div className="text-right">
            <p className="font-mono text-[15px] font-bold tabular-nums text-white">{istClock(now)}</p>
            <p className="font-mono text-[8px] tracking-[0.2em] text-slate-500">IST · {market?.isOpen ? "MCX OPEN" : "MCX CLOSED"}</p>
          </div>
        </header>

        <section className="relative mt-4 overflow-hidden rounded-[26px] border border-white/10 bg-[#0A0F1A] p-5">
          <div className="absolute -right-20 -top-24 h-60 w-60 rounded-full bg-cyan-500/20 blur-3xl" />
          <div className="absolute -bottom-28 -left-16 h-56 w-56 rounded-full bg-indigo-500/20 blur-3xl" />
          <div className="relative">
            <p className="flex items-center gap-1.5 font-mono text-[9px] font-bold tracking-[0.3em] text-cyan-300/80"><Radio size={11} /> KUMAR SIGNALS PRO</p>
            <h1 className="mt-2 font-mono text-[40px] font-black leading-none tracking-tighter text-white">AI<span className="text-cyan-400">·</span>INDUS</h1>
            <p className="mt-2 max-w-[36ch] text-[11px] leading-relaxed text-slate-400">Two detectors — <span className="text-lime-300">IGNITION</span> (range ≥ 1.5 × ATR, body ≥ 60%, ATR expanding) and <span className="text-lime-300">ORB</span> (09:00–09:15 IST opening range). Target ₹2,000 NET per lot.</p>
            <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[9px] font-bold">
              <span className="rounded-md border border-cyan-400/25 bg-cyan-400/10 px-2 py-1 text-cyan-200">7 TIMEFRAMES</span>
              <span className="rounded-md border border-lime-400/25 bg-lime-400/10 px-2 py-1 text-lime-200">₹2,000 NET / LOT</span>
              <span className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-slate-300">PAPER · NO ORDERS</span>
            </div>
          </div>
        </section>

        <div className="mt-4 space-y-4">
          <MarketConsole symbol="CRUDEOIL" now={now} />
          <MarketConsole symbol="NATURALGAS" now={now} />
        </div>

        <section className="mt-4 rounded-[26px] border border-white/[0.07] bg-[#0A0F1A] p-4">
          <p className="flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500"><Activity size={11} className="text-cyan-300" /> Track record</p>
          <div className="mt-2 grid grid-cols-3 gap-2">
            <Cell k="Calls" v={String(rows.length)} />
            <Cell k="Resolved" v={String(resolved.length)} />
            <Cell k="Wins T1+" v={String(wins)} c="text-lime-300" />
            <Cell k="Stops" v={String(losses)} c="text-rose-300" />
            <Cell k="Time exits" v={String(timeExits)} />
            <Cell k="Calls / session" v={String(perSession)} />
          </div>
          <p className="mt-2 text-[10px] leading-relaxed text-slate-500">₹2,000 NET per lot = 20 premium points on the 100-barrel Crude lot, about 1.7 points on the 1,250-unit Gas lot. 100 wins = 2,000 points; at a 50% win rate that is about 200 calls; at the {AI_INDUS.dailyCalls}-call daily cap about 67 sessions. At the pace so far ({perSession} per session) 200 calls needs about {eta === null ? "—" : eta} sessions. Arithmetic, not a forecast.</p>
        </section>

        <section className="mt-4 rounded-[26px] border border-white/[0.07] bg-[#0A0F1A] p-4">
          <p className="flex items-center gap-1.5 font-mono text-[9px] font-bold uppercase tracking-[0.2em] text-slate-500"><ShieldCheck size={11} className="text-lime-300" /> Ledger</p>
          {rows.length === 0
            ? <p className="py-5 text-center font-mono text-[10px] text-slate-500">NO AI-INDUS CALLS YET — a call is recorded the moment a signal passes every gate.</p>
            : <div className="mt-1 space-y-0">{rows.slice(0, 12).map(({ symbol, entry }) => <HistoryRow key={entry.id} symbol={symbol} entry={entry} />)}</div>}
        </section>

        <p className="mt-4 flex items-center justify-center gap-1.5 font-mono text-[8px] tracking-[0.15em] text-slate-600"><Timer size={9} /> PAPER SIMULATION · NOT FINANCIAL ADVICE · <Zap size={9} /> NO BROKER ORDERS</p>
      </div>
    </div>
  );
}
