// AI-BEST Radar, layer B: manual trading information for one opportunity. The trade is always an OPTION (CE / PE);
// the MCX future is only the underlying reference price. With no usable option the card says that an options trade
// plan cannot be verified and shows the underlying levels as reference only. Premiums beyond the entry are Black-76
// estimates; profits are after brokerage, exchange fees, taxes and slippage. Not advice -- you decide.

import type { ManualTrade } from "../../utils/aiBestRadar/manual";
import { px, rs } from "./look";

function Cell({ k, v, sub, tint }: { k: string; v: string; sub?: string; tint: string }) {
  return (
    <div className={`rounded-2xl px-2 py-1 ${tint}`}>
      <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-500">{k}</p>
      <p className="text-[12.5px] font-black text-slate-900">{v}</p>
      {sub && <p className="text-[10px] font-semibold leading-tight text-slate-500">{sub}</p>}
    </div>
  );
}

const prem = (p: number | null) => (p === null ? "—" : `₹${px(p)}`);

export function RadarTrade({ m }: { m: ManualTrade }) {
  const o = m.option;
  return (
    <div className="space-y-1.5 rounded-2xl bg-gradient-to-br from-indigo-50 via-sky-50 to-emerald-50 p-2">
      <p className="text-[11px] font-black text-indigo-900">{m.optionUsable ? "🎯 Manual trading information (option)" : "🧭 Underlying levels only — options trade plan cannot be verified"}</p>
      <p className={`rounded-xl px-2 py-1 text-[11px] font-bold ${m.optionUsable ? "bg-white text-indigo-800" : "bg-amber-100 text-amber-900"}`}>
        {o ? `${o.label} · ${o.moneyness} · bid ₹${px(o.bid)} / ask ₹${px(o.ask)} · spread ${o.spreadPct ?? "—"}% · vol ${o.volume?.toLocaleString("en-IN") ?? "—"} · OI ${o.oi?.toLocaleString("en-IN") ?? "—"} · delta ${o.delta ?? "—"}` : "Option: DATA UNAVAILABLE"}
        {!m.optionUsable && ` — ${m.optionNote}`}
      </p>
      {!m.optionUsable && <p className="text-[10.5px] font-semibold text-amber-900">The levels below are on the MCX future, which is only the reference price — this is not a futures trade. No option entry, stop or target can be verified until a liquid option with a fresh chain is available.</p>}
      {!m.optionUsable ? (
        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
          <Cell tint="bg-white" k="Trigger (future, reference)" v={px(m.entry.fut)} />
          <Cell tint="bg-rose-50" k="Invalidation (future)" v={px(m.stop.fut)} sub={`${m.stop.atr5} ATR5 away`} />
          <Cell tint="bg-slate-50" k="+1 ATR5 (future)" v={px(m.t1.fut)} />
          <Cell tint="bg-slate-50" k={m.t2.kind === "zone" ? "Before a zone (future)" : "+2 ATR5 (future)"} v={px(m.t2.fut)} />
          {m.ext.fut !== null && <Cell tint="bg-slate-50" k="Extended (future)" v={px(m.ext.fut)} />}
        </div>
      ) : (
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        <Cell tint="bg-white" k="Entry (future · premium)" v={`${px(m.entry.fut)} · ${prem(m.entry.prem)}`} sub={m.entry.skipAbove !== null ? `skip the option above ₹${px(m.entry.skipAbove)}` : "premium needs a liquid option"} />
        <Cell tint="bg-rose-50" k="Stop" v={`${px(m.stop.fut)} · ${prem(m.stop.prem)}`} sub={`${m.stop.atr5} ATR5 away${m.stop.wide ? " — WIDE" : ""}${m.maxLoss !== null ? ` · max loss ${rs(m.maxLoss)}` : ""}`} />
        <Cell tint="bg-emerald-50" k="T1 (1 ATR5)" v={`${px(m.t1.fut)} · ${prem(m.t1.prem)}`} sub={m.t1.net !== null ? `net ${rs(m.t1.net)} after charges` : "net needs a liquid option"} />
        <Cell tint="bg-emerald-50" k={m.t2.kind === "zone" ? "T2 (before a zone)" : "T2 (2 ATR5)"} v={`${px(m.t2.fut)} · ${prem(m.t2.prem)}`} sub={m.t2.net !== null ? `net ${rs(m.t2.net)} after charges` : "net needs a liquid option"} />
        <Cell tint="bg-teal-50" k="Extended (₹ target)" v={m.ext.fut !== null ? `${px(m.ext.fut)} · ${prem(m.ext.prem)}` : "—"} sub={m.ext.atr5 !== null ? `net ${rs(m.ext.net)} · needs ${m.ext.atr5} ATR5 — ${m.ext.note}` : m.ext.note} />
        <Cell tint="bg-amber-50" k="Reward : risk · time" v={`${m.rr !== null ? `${m.rr} : 1` : "—"} · ~${m.holdMin} min`} sub={m.qty !== null ? `${m.qty} units` : "lot size from the exchange list"} />
      </div>
      )}
      {m.restrictions.length > 0 && (
        <ul className="space-y-0.5 rounded-xl bg-amber-50 p-1.5">
          {m.restrictions.map((r) => (
            <li key={r} className="text-[10.5px] font-semibold text-amber-900">
              ⚠️ {r}
            </li>
          ))}
        </ul>
      )}
      <p className="text-[10px] font-semibold text-slate-500">{m.optionUsable ? "Estimates from the live chain (Black-76 at today's implied volatility, sold at the bid). Not a recommendation — you make the decision." : "No premium, Greek or profit figure is shown: none can be verified without a usable option. Not a recommendation — you make the decision."}</p>
    </div>
  );
}
