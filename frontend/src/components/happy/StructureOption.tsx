// The option check under a structure-engine CANDIDATE: at-the-money and in-the-money strikes from the live
// chain with spread, liquidity, Greeks, the premium expected at the levels (Black-76 estimates), costs and the
// reward/risk after costs -- or NOT VERIFIED with the reasons. Never a call.

import type { OptionIntel } from "../../utils/structure/optionIntel";

const f = (v: number | null, d = 2) => (v === null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: d }));

export function StructureOption({ o }: { o: OptionIntel }) {
  return (
    <div className="space-y-1 rounded-xl bg-white/75 p-2 text-[11px] leading-snug text-slate-700">
      <p className="font-black">{o.headline}</p>
      {o.strikes.map((s) => (
        <div key={s.kind} className={`rounded-lg px-1.5 py-1 ${s.ok ? "bg-emerald-50" : "bg-slate-50"}`}>
          <p className="font-bold">{`${s.kind} ${s.strike} ${s.side}${o.expiry ? ` (${o.expiry})` : ""} · LTP ₹${f(s.ltp)} · bid ${f(s.bid)} / ask ${f(s.ask)}${s.spreadPct !== null ? ` (${s.spreadPct}%)` : ""} · vol ${f(s.volume, 0)} · OI ${f(s.oi, 0)}`}</p>
          <p>{`Δ ${f(s.delta, 3)} · Γ ${f(s.gamma, 4)} · Θ ${f(s.theta)} · ν ${f(s.vega)} · IV ${s.iv === null ? "—" : `${s.iv}%`}`}</p>
          {s.atT1 !== null && <p>{`Estimate at stop ₹${f(s.atStop)} · T1 ₹${f(s.atT1)} (${s.moveToT1 !== null && s.moveToT1 >= 0 ? "+" : ""}${f(s.moveToT1)}) · T2 ₹${f(s.atT2)} · costs ₹${f(s.costRs, 0)}/lot · net reward/risk T1 ${f(s.netRrT1)}:1, T2 ${f(s.netRrT2)}:1`}</p>}
          {s.reasons.length > 0 && <p className="text-rose-700">{s.reasons.join(" · ")}</p>}
        </div>
      ))}
      {o.reasons.length > 0 && <p className="text-rose-700">{o.reasons.join(" ")}</p>}
      {o.strikes.length > 0 && <p className="text-[10px] text-slate-500">Greeks: Black-76 from the live premium. Premiums at the levels are Black-76 ESTIMATES, not traded prices.</p>}
    </div>
  );
}
