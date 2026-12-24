// AI-BEST — Fast Energy Opportunity Intelligence (/ai-best). A page of its own: Ai Happy is not changed, its
// signals are not read, and AI-BEST keeps its own settings and history. Crude: news + price action. Natural Gas:
// weather-model revisions + price action. A catalyst never trades by itself; every signal needs a confirmed fast
// setup, a liquid option from the live chain, a realistic Rs target and every risk check. Otherwise NO TRADE, with
// the reasons.

import { useEffect, useState } from "react";
import { NavLink } from "react-router-dom";
import { useGlobalMarkets, useMarketDepth } from "../api/hooks";
import { useBestMarket } from "../hooks/aiBest/useAiBest";
import { useAiBest } from "../store/aiBestStore";
import { AI_BEST_FACTS } from "../utils/aiBest/facts";
import type { BestSym } from "../utils/aiBest/kit";
import { BestFold, BestGuard } from "../components/aiBest/BestFrame";
import { BestSignal } from "../components/aiBest/BestSignal";
import { BestPulse } from "../components/aiBest/BestPulse";
import { BestIntel } from "../components/aiBest/BestIntel";
import { BestScanner } from "../components/aiBest/BestScanner";
import { BestCalc } from "../components/aiBest/BestCalc";
import { BestHistory } from "../components/aiBest/BestHistory";
import { BestFacts } from "../components/aiBest/BestFacts";
import { checkIcon, MARKET_NAME } from "../components/aiBest/look";

const TAB_KEY = "ai-best-tab";

/** A clock that moves every 15 seconds (the data refresh). */
function useTick(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 15_000) * 15_000);
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 15_000) * 15_000), 5_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

function Market({ sym, now }: { sym: BestSym; now: number }) {
  const m = useBestMarket(sym, now);
  const depth = useMarketDepth(sym);
  const globals = useGlobalMarkets();
  const settings = useAiBest((s) => s.settings);
  const signals = useAiBest((s) => s.signals);
  const v = m.view;
  const fails = v.decision ? v.decision.checks.filter((c) => c.ok !== true) : [];
  return (
    <>
      <BestSignal v={v} />
      <BestGuard name="Live pulse">
        <BestPulse v={v} bars1={m.bars1} depth={depth.data && !depth.data.error ? depth.data : null} globals={globals.data ?? null} />
      </BestGuard>
      <BestFold title={sym === "CRUDEOIL" ? "📰 News intelligence" : "🌦️ Weather + news intelligence"} hint={v.catalyst ? "fresh catalyst" : v.backdrop.label} open>
        <BestGuard name="Intelligence">
          <BestIntel v={v} />
        </BestGuard>
      </BestFold>
      <BestFold title="⚡ Fast scanner · 1m 3m 5m" hint={`${v.setups.filter((s) => s.stage !== "EXTENDED").length} forming`} open>
        <BestScanner v={v} />
      </BestFold>
      <BestFold title="🚦 Why no trade · data health" hint={v.verdict === "TRIGGERED" ? "all checks pass" : `${fails.length || v.reasons.length} reason(s)`}>
        <ul className="space-y-0.5">
          {(fails.length ? fails.map((c) => c.label) : v.reasons).map((r) => (
            <li key={r} className="text-[11.5px] font-semibold text-rose-700">
              ❌ {r}
            </li>
          ))}
        </ul>
        <ul className="space-y-0.5 rounded-2xl bg-slate-50 p-2">
          {v.data.map((r) => (
            <li key={r.label} className="text-[11px] font-semibold text-slate-700">
              {checkIcon(r.ok)} {r.label}: {r.detail}
            </li>
          ))}
        </ul>
      </BestFold>
      <BestFold title="🧮 Profit calculator & risk settings" hint={`₹${settings.targetRs.toLocaleString("en-IN")} ${settings.mode} / lot · ${settings.lots} lot`}>
        <BestCalc sym={sym} lots={m.lots} />
      </BestFold>
      <BestFold title="📜 Signal history & replay" hint={`${signals.length} on this phone`}>
        <BestHistory bars1={m.bars1} now={now} sym={sym} />
      </BestFold>
      <BestFold title="🔬 Backtest audit" hint={AI_BEST_FACTS.markets[sym].validated ? "passed" : "not validated"}>
        <BestFacts sym={sym} />
      </BestFold>
      <BestFold title="ℹ️ How AI-BEST decides">
        <ul className="space-y-1 text-[11.5px] font-semibold text-slate-700">
          <li>• Fast setups on finished 1-, 3- and 5-minute candles: support reversal, resistance rejection, breakout / breakdown and retest, VWAP reclaim / rejection, momentum expansion, catalyst impulse continuation. 15m-4h trends are context only.</li>
          <li>• {sym === "CRUDEOIL" ? "Crude: fresh material news (merged, rated, checked against the price reaction)" : "Natural Gas: an agreed GFS + ECMWF degree-day revision"} or the EIA report is the catalyst. It adds score; it never trades alone.</li>
          <li>• The option comes from the live chain: ATM or in the money, real bid and ask, spread, volume, open interest, delta from the live premium. No chain = NO TRADE.</li>
          <li>• Target ₹{settings.targetRs.toLocaleString("en-IN")} per lot {settings.mode === "net" ? "after brokerage, fees, taxes and slippage" : "before costs"}; the stop is the premium where the setup is wrong; reward : risk at least 1.2 : 1; a time exit; no entry in the last 30 minutes or just before the EIA report; daily loss and trade limits; no averaging, no chasing.</li>
          <li>• Score 0-100 (catalyst 25, price action 25, volume / momentum 20, levels / VWAP 15, option liquidity 15): 75+ needed to trigger. It is a ranking rule, not a probability.</li>
        </ul>
      </BestFold>
    </>
  );
}

export function AiBest() {
  const now = useTick();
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
  return (
    <div className="-mx-4 -mt-4 min-h-screen space-y-3 px-3 pb-6 pt-3 text-slate-800" style={{ background: "linear-gradient(180deg,#ECFDF5 0%,#ECFEFF 45%,#EEF2FF 100%)" }}>
      <header className="rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-900 to-emerald-800 p-3.5 text-white shadow-lg">
        <nav className="flex gap-1.5 text-[12px] font-black" aria-label="Ai pages">
          <NavLink to="/ai-happy" className="rounded-full bg-white/15 px-3 py-1">
            AI-Happy
          </NavLink>
          <span className="rounded-full bg-white px-3 py-1 text-indigo-900">AI-Best</span>
        </nav>
        <h1 className="mt-2 text-[19px] font-black leading-tight">🏆 AI-BEST</h1>
        <p className="text-[12px] font-semibold text-white/80">Fast Energy Opportunity Intelligence — Crude news + price action, Natural Gas weather + price action. Paper signals with every cost; never a guaranteed profit.</p>
        <div className="mt-2.5 grid grid-cols-2 gap-1.5" role="tablist">
          {(["CRUDEOIL", "NATURALGAS"] as const).map((s) => (
            <button key={s} type="button" role="tab" aria-selected={sym === s} onClick={() => pick(s)} className={`rounded-2xl px-3 py-2 text-[13px] font-black ${sym === s ? "bg-white text-indigo-900" : "bg-white/10 text-white"}`}>
              {s === "CRUDEOIL" ? "🛢️ " : "🔥 "}
              {MARKET_NAME[s]}
            </button>
          ))}
        </div>
      </header>
      <BestGuard name="AI-BEST">
        <Market key={sym} sym={sym} now={now} />
      </BestGuard>
    </div>
  );
}
