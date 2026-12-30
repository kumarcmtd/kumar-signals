// AI-BEST — Fast Energy Opportunity Intelligence (/ai-best). A page of its own: Ai Happy is not changed, its
// signals are not read, and AI-BEST keeps its own settings and history. Crude: news + price action. Natural Gas:
// weather-model revisions + price action. A catalyst never trades by itself; every signal needs a confirmed fast
// setup, a liquid option from the live chain, a realistic Rs target and every risk check. Otherwise NO TRADE, with
// the reasons.

import { useEffect, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { useGlobalMarkets, useMarketDepth } from "../api/hooks";
import { useBestMarket, type BestMarket } from "../hooks/aiBest/useAiBest";
import { useAiBest } from "../store/aiBestStore";
import { useDataAge } from "../store/dataAgeStore";
import { AI_BEST_FACTS } from "../utils/aiBest/facts";
import { freshness, staleText, type Freshness } from "../utils/aiBest/freshness";
import type { BestSym } from "../utils/aiBest/kit";
import { BestFold, BestGuard } from "../components/aiBest/BestFrame";
import { BestSignal } from "../components/aiBest/BestSignal";
import { BestPulse } from "../components/aiBest/BestPulse";
import { BestIntel } from "../components/aiBest/BestIntel";
import { BestScanner } from "../components/aiBest/BestScanner";
import { BestCalc } from "../components/aiBest/BestCalc";
import { BestHistory } from "../components/aiBest/BestHistory";
import { BestFacts } from "../components/aiBest/BestFacts";
import { V2Panel } from "../components/aiBest/V2Panel";
import { RadarPanel } from "../components/aiBest/RadarPanel";
import { MarketSummary } from "../components/aiBest/MarketSummary";
import { FeedHealth } from "../components/aiBest/FeedHealth";
import { CurrentCalls } from "../components/aiBest/CurrentCalls";
import { useRadarLifecycle } from "../hooks/aiBest/useRadarLifecycle";
import { usePaperLog } from "../hooks/aiBest/usePaperLog";
import { checkIcon, MARKET_NAME } from "../components/aiBest/look";
import { FEATURES } from "../config/features";

const TAB_KEY = "ai-best-tab";

/** A clock that moves every 20 seconds with the dedicated one-minute feed refresh. */
function useTick(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 20_000) * 20_000);
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 20_000) * 20_000), 5_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

/** Tells the header badge this page's price age (in memory only); cleared when the page closes. */
function useReportAge(label: string, f: Freshness | null) {
  const { pathname } = useLocation();
  const setReport = useDataAge((s) => s.setReport);
  const lastStart = f?.lastStart ?? null;
  const ageMin = f?.ageMin ?? null;
  const stale = f ? f.stale : null;
  useEffect(() => {
    setReport(stale === null ? null : { path: pathname, label, lastStart, ageMin, stale });
  }, [setReport, pathname, label, lastStart, ageMin, stale]);
  useEffect(() => () => setReport(null), [setReport]);
}

function Market({ sym, now, m }: { sym: BestSym; now: number; m: BestMarket }) {
  const [showDetails, setShowDetails] = useState(false);
  const depth = useMarketDepth(sym);
  const globals = useGlobalMarkets();
  const settings = useAiBest((s) => s.settings);
  const signals = useAiBest((s) => s.signals);
  const v = m.view;
  const tracked = useRadarLifecycle(sym, m.radarFeeds, m.radar, now);
  const fails = v.decision ? v.decision.checks.filter((c) => c.ok !== true) : [];
  // One rule for the page and the header: live only while the newest finished 1-minute candle ended within 3 min.
  const fresh = freshness(m.bars1.length ? m.bars1[m.bars1.length - 1].t : null, now);
  const stale = v.session.open && !m.loading && fresh.stale ? fresh : null;
  useReportAge(MARKET_NAME[sym], m.loading ? null : fresh);
  usePaperLog(sym, FEATURES.AI_BEST_RADAR ? m.radar : null, tracked, m.radarFeeds?.contract ?? null, m.chain, m.chainAt, fresh.stale, now);
  return (
    <>
      {stale && (
        <div role="alert" className="rounded-2xl bg-amber-100 px-3 py-2 ring-2 ring-amber-300">
          <p className="text-[12.5px] font-black text-amber-950">
            ⚠️ STALE DATA — {MARKET_NAME[sym]}: {staleText(stale)}.
          </p>
          <p className="text-[11px] font-semibold text-amber-900">Nothing below is live: no opportunity is current, every trade plan is hidden and nothing can be recorded until fresh candles arrive.</p>
        </div>
      )}
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
        <div className="min-w-0">
          <p className="text-[10px] font-black uppercase tracking-wide text-slate-700">One-minute feed</p>
          <p className="text-[10px] font-semibold text-slate-500">Automatic refresh every 20 seconds</p>
        </div>
        <button
          type="button"
          onClick={() => { void m.refresh(); }}
          disabled={m.refreshing}
          aria-label={m.refreshing ? "Refreshing one-minute feed" : "Refresh one-minute feed now"}
          className="shrink-0 rounded-xl bg-blue-700 px-3.5 py-2.5 text-[11px] font-black text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-wait disabled:opacity-60"
        >
          {m.refreshing ? "↻ Refreshing…" : "↻ Refresh now"}
        </button>
      </div>
      <FeedHealth feed={m.feed} fresh={fresh} />
      <div className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
        <div className="min-w-0">
          <p className="text-[11px] font-black text-slate-800">SIMPLE VIEW</p>
          <p className="text-[10px] leading-snug text-slate-500">Only qualified option calls are shown as calls. Underlying price, news and weather are reference inputs; no futures trade calls are issued.</p>
        </div>
        <button
          type="button"
          onClick={() => setShowDetails((x) => !x)}
          aria-expanded={showDetails}
          className="shrink-0 rounded-xl bg-blue-700 px-3 py-2 text-[10.5px] font-black text-white shadow-sm"
        >
          {showDetails ? "Minimise" : "Expand details"}
        </button>
      </div>
      {FEATURES.AI_BEST_RADAR && m.radar && (
        <BestGuard name="Opportunity Radar">
          <RadarPanel v={m.radar} tracked={tracked} expanded={showDetails} />
        </BestGuard>
      )}
      <BestSignal v={v} stale={stale} expanded={showDetails} targetProbability={m.targetProbability} />
      <BestFold icon="📡" tone="sky" title="Live pulse" hint={stale ? "STALE data" : "market prices & context"} open={showDetails}>
        <BestGuard name="Live pulse">
          <BestPulse v={v} bars1={m.bars1} depth={depth.data && !depth.data.error ? depth.data : null} globals={globals.data ?? null} stale={stale} />
        </BestGuard>
      </BestFold>
      {FEATURES.AI_BEST_V2 && m.v2 && (
        <BestFold icon="🧪" tone="fuchsia" title="V2 engines A · B · C" hint={stale ? "STALE data" : m.v2.status === "NO OPPORTUNITY" ? "nothing forming" : m.v2.status.toLowerCase()} open={showDetails}>
          <BestGuard name="V2 engines">
            <V2Panel sym={sym} v1={v} v={m.v2} stale={stale} />
          </BestGuard>
        </BestFold>
      )}
      <BestFold icon={sym === "CRUDEOIL" ? "📰" : "🌦️"} tone="sky" title={sym === "CRUDEOIL" ? "News intelligence" : "Weather + news intelligence"} hint={v.catalyst ? "fresh catalyst" : v.backdrop.label} open={showDetails}>
        <BestGuard name="Intelligence">
          <BestIntel v={v} />
        </BestGuard>
      </BestFold>
      <BestFold icon="⚡" tone="orange" title="Underlying reference scanner · 1m 3m 5m" hint={stale ? "STALE data" : `${v.setups.filter((s) => s.stage !== "EXTENDED").length} forming`} open={showDetails}>
        <BestScanner v={v} stale={stale} />
      </BestFold>
      <BestFold icon="🚦" tone="rose" title="Why no trade · data health" hint={v.verdict === "TRIGGERED" ? "all checks pass" : `${fails.length || v.reasons.length} reason(s)`} open={showDetails}>
        <ul className="space-y-0.5">
          {(fails.length ? fails.map((c) => c.label) : v.reasons).map((r) => (
            <li key={r} className="text-[11.5px] font-semibold text-rose-700">
              ❌ {r}
            </li>
          ))}
        </ul>
        <ul className="space-y-0.5 rounded-xl border border-slate-200 bg-slate-50 p-2">
          {v.data.map((r) => (
            <li key={r.label} className="text-[11px] font-semibold text-slate-700">
              {checkIcon(r.ok)} {r.label}: {r.detail}
            </li>
          ))}
        </ul>
      </BestFold>
      <BestFold icon="🧮" tone="emerald" title="Profit calculator & risk settings" hint={`₹${settings.targetRs.toLocaleString("en-IN")} ${settings.mode} / lot · ${settings.lots} lot`} open={showDetails}>
        <BestCalc sym={sym} lots={m.lots} />
      </BestFold>
      <BestFold icon="📜" tone="indigo" title="Signal history & replay" hint={`${signals.length} on this phone`} open={showDetails}>
        <BestHistory bars1={m.bars1} now={now} sym={sym} />
      </BestFold>
      <BestFold icon="🔬" tone="amber" title="Backtest audit" hint={AI_BEST_FACTS.markets[sym].validated ? "passed" : "not validated"} open={showDetails}>
        <BestFacts sym={sym} />
      </BestFold>
      <BestFold icon="💡" tone="teal" title="How AI-BEST decides" open={showDetails}>
        <ul className="space-y-1 text-[11.5px] font-semibold text-slate-700">
          <li>• Fast setups on finished 1-, 3- and 5-minute candles: support reversal, resistance rejection, breakout / breakdown and retest, VWAP reclaim / rejection, momentum expansion, rapid 1m / 3m continuation breaks and catalyst impulse continuation. 15m-4h trends are context only.</li>
          <li>• {sym === "CRUDEOIL" ? "Crude: fresh material news (merged, rated, checked against the price reaction)" : "Natural Gas: an agreed GFS + ECMWF degree-day revision"} or the EIA report is the catalyst. It adds score; it never trades alone.</li>
          <li>• The option comes from the live chain: ATM or in the money, real bid and ask, spread, volume, open interest, delta from the live premium. No chain = NO TRADE.</li>
          <li>• Target ₹{settings.targetRs.toLocaleString("en-IN")} per lot {settings.mode === "net" ? "after brokerage, fees, taxes and slippage" : "before costs"}; the stop is the premium where the setup is wrong; reward : risk at least 1.2 : 1; a time exit; no entry in the last 30 minutes or just before the EIA report; daily loss and trade limits; no averaging, no chasing.</li>
          <li>• Score 0-100 (catalyst 25, price action 25, volume / momentum 20, levels / VWAP 15, option liquidity 15): 75+ needed to trigger. It is a ranking rule, not a probability.</li>
          {FEATURES.AI_BEST_RADAR && (
            <li>• Opportunity Radar: the simple view puts only the strongest currently CONFIRMED, non-low-evidence setup on each side at the top. Early, developing, extended and low-evidence items stay in the expanded view. It is detection only; evidence strength is not a win probability.</li>
          )}
          {FEATURES.AI_BEST_V2 && (
            <>
              <li>• V2 runs beside it, separately: Engine A early momentum (opening-range and previous / today high-low breaks, tight-range breakouts, ignition, shallow-pullback continuation — breaks need volume and range expansion); Engine B strong support / resistance (scored zones; sweeps, rejections and zone breaks on 3m / 5m); Engine C catalyst + market reaction (news, weather revisions, the EIA report — never without a price reaction).</li>
              <li>• V2 keeps detection apart from execution: the underlying setup is always shown, and the option side says exactly why it is blocked. An engine executes only after its training replay (2023-24) picks a score threshold; otherwise it is DETECTION ONLY.</li>
            </>
          )}
        </ul>
      </BestFold>
    </>
  );
}

export function AiBest() {
  const now = useTick();
  const targetSettings = useAiBest((s) => s.settings);
  const [sym, setSym] = useState<BestSym>(() => {
    try {
      return localStorage.getItem(TAB_KEY) === "NATURALGAS" ? "NATURALGAS" : "CRUDEOIL";
    } catch {
      return "CRUDEOIL";
    }
  });
  const pick = (s: BestSym) => {
    setSym(s);
    try {
      localStorage.setItem(TAB_KEY, s);
    } catch {
      // private mode: the tab just is not remembered
    }
  };
  // Keep both markets available for the overview. Only the selected market records paper signals.
  const crudeMarket = useBestMarket("CRUDEOIL", now, sym === "CRUDEOIL", sym === "CRUDEOIL");
  const gasMarket = useBestMarket("NATURALGAS", now, sym === "NATURALGAS", sym === "NATURALGAS");
  return (
    <div className="-mx-4 -mt-4 min-h-screen space-y-4 bg-[#F4F7FB] px-3 pb-6 pt-3 text-slate-800">
      <header className="relative overflow-hidden rounded-[26px] border border-sky-200 bg-gradient-to-br from-sky-100 via-cyan-50 to-violet-100 p-4 text-slate-900 shadow-lg">
        <span className="pointer-events-none absolute -right-7 -top-8 h-32 w-32 rounded-full bg-white/80 blur-2xl" aria-hidden="true" />
        <span className="pointer-events-none absolute -bottom-12 left-10 h-28 w-28 rounded-full bg-violet-300/50 blur-2xl" aria-hidden="true" />
        <span className="pointer-events-none absolute right-24 bottom-0 h-20 w-20 rounded-full bg-cyan-300/50 blur-2xl" aria-hidden="true" />
        <nav className="relative flex gap-1.5 text-[12px] font-black" aria-label="Ai pages">
          <NavLink to="/ai-happy" className="rounded-full border border-white/80 bg-white/75 px-3 py-1 text-slate-700 shadow-sm">
            AI-Happy
          </NavLink>
          <span className="rounded-full bg-gradient-to-r from-blue-700 to-violet-700 px-3 py-1 text-white shadow-md">AI-Best</span>
        </nav>
        <h1 className="relative mt-2 text-[23px] font-black leading-tight tracking-tight text-slate-950">AI-BEST <span className="bg-gradient-to-r from-blue-700 via-indigo-600 to-violet-600 bg-clip-text font-semibold text-transparent">Energy Desk</span></h1>
        <p className="relative max-w-2xl text-[12px] font-semibold leading-relaxed text-slate-600">OPTIONS ONLY: one objective — ₹{targetSettings.targetRs.toLocaleString("en-IN")} {targetSettings.mode === "net" ? "net" : "gross"} per lot on the selected MCX CE / PE option. The target is calculated in option-premium rupees using the actual lot size; futures are reference prices only.</p>
        <div className="relative mt-3 flex flex-wrap gap-1.5 text-[10.5px] font-black">
          <span className="rounded-full border border-amber-200 bg-amber-100 px-2.5 py-1 text-amber-950">⚡ 1m · 3m · 5m</span>
          <span className="rounded-full border border-indigo-200 bg-indigo-100 px-2.5 py-1 text-indigo-950">🎯 Live option chain</span>
          <span className="rounded-full border border-teal-200 bg-teal-100 px-2.5 py-1 text-teal-950">🧮 Every charge</span>
          {FEATURES.AI_BEST_RADAR && <span className="rounded-full border border-cyan-300 bg-cyan-200 px-2.5 py-1 text-cyan-950">📡 Opportunity Radar</span>}
          {FEATURES.AI_BEST_V2 && <span className="rounded-full border border-orange-200 bg-orange-100 px-2.5 py-1 text-orange-950">🧪 V2 engines</span>}
        </div>
        <div className="relative mt-3 grid grid-cols-2 gap-2" role="tablist">
          {(["CRUDEOIL", "NATURALGAS"] as const).map((s) => (
            <button key={s} type="button" role="tab" aria-selected={sym === s} onClick={() => pick(s)} className={`rounded-2xl border px-3 py-2.5 text-[13px] font-black shadow-sm transition ${sym === s ? "border-blue-700 bg-gradient-to-r from-blue-700 to-violet-700 text-white shadow-md" : "border-white bg-white/80 text-slate-700 hover:bg-white"}`}>
              {s === "CRUDEOIL" ? "🛢️ " : "🔥 "}
              {MARKET_NAME[s]}
            </button>
          ))}
        </div>
      </header>
      <CurrentCalls crude={crudeMarket} gas={gasMarket} now={now} />
      <MarketSummary crude={crudeMarket.view} gas={gasMarket.view} />
      <BestGuard name="AI-BEST">
        <Market key={sym} sym={sym} now={now} m={sym === "CRUDEOIL" ? crudeMarket : gasMarket} />
      </BestGuard>
    </div>
  );
}
