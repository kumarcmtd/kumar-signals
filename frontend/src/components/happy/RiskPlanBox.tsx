// The full trade plan under an Ai Happy call, sized by the trader's own money
// rules (the same saved plan as Ai20-20's "My plan").

import { useMyPlan } from "../../store/myPlanStore";
import { useCosts } from "../../store/costStore";
import type { LiveSignal } from "../../utils/strategy/live";
import { tradePlan } from "../../utils/happy/tradePlan";
import { inr, type HappySym } from "./happyStyle";

const rs = (n: number) => `₹${Math.round(n).toLocaleString("en-IN")}`;

function Line({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex gap-2 border-t border-slate-100 py-0.5">
      <span className="w-[86px] shrink-0 font-black text-slate-500">{k}</span>
      <span className="min-w-0 font-semibold text-slate-800">{v}</span>
    </div>
  );
}

export function RiskPlanBox({ sym, s }: { sym: HappySym; s: LiveSignal }) {
  const plan = useMyPlan((st) => st.plan);
  const costs = useCosts((st) => st.costs);
  const p = tradePlan(sym, s, plan, costs);
  if (!p) return null;
  const dec = s.underlying < 1000 ? 2 : 0;
  return (
    <details className="rounded-2xl bg-white/95 p-2 text-[11px] text-slate-800">
      <summary className="cursor-pointer text-[11px] font-black uppercase tracking-wide text-slate-600">📋 Full trade plan & position size</summary>
      <div className="mt-1.5">
        <Line k="Instrument" v={p.instrument} />
        <Line k="Direction" v={p.direction} />
        <Line k="Entry range" v={`premium ${inr(p.entryPremium[0])}–${inr(p.entryPremium[1])} (futures ${inr(p.entryFutures[0], dec)}–${inr(p.entryFutures[1], dec)})`} />
        <Line k="Stop-loss" v={`${inr(p.stop.premium)}${p.stop.range ? ` (${inr(p.stop.range[0])}–${inr(p.stop.range[1])})` : ""} · futures ${inr(p.stop.futures, dec)}`} />
        {p.targets.map((t) => (
          <Line key={t.name} k={t.name} v={`${inr(t.premium)}${t.range ? ` (${inr(t.range[0])}–${inr(t.range[1])})` : ""} · futures ${inr(t.futures, dec)} — ${t.action}`} />
        ))}
        <Line k="Pricing" v={p.pricing} />
        <Line k="Reward : risk" v={`1 : ${p.rrPlanned} planned · ${p.rrNet === null ? "—" : `1 : ${p.rrNet}`} after costs${p.testedWinLoss ? ` · in testing the average win was ${p.testedWinLoss}× the average loss` : ""}`} />
        <Line k="Position size" v={`${p.lots.why} (your risk per trade ${rs(p.budgetRs)}; one lot risks ${rs(p.riskPerLotRs)} incl. costs)`} />
        <Line k="Max loss" v={p.lots.lots > 0 ? `${rs(p.maxLossRs)} at the stop with ${p.lots.lots} lot${p.lots.lots > 1 ? "s" : ""}, costs included` : `${rs(p.maxLossRs)} for one lot — over your plan's limit`} />
        <div className="border-t border-slate-100 py-0.5">
          <p className="font-black text-slate-500">Invalidation — exit when</p>
          {p.invalidation.map((x) => (
            <p key={x}>{`• ${x}`}</p>
          ))}
        </div>
        <p className="pt-1 text-[10px] leading-snug text-slate-500">Size is a fixed share of your capital — never add lots to win back a loss. Change your capital and risk % under "My money rules". Premium levels are delta estimates; a PAPER call until it proves itself live.</p>
      </div>
    </details>
  );
}
