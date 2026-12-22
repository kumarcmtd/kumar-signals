// Options intelligence: the strikes around the money for each market, re-read
// at the live price, with liquidity, IV, Greeks, decay and vega in rupees a
// lot, the chain's OI picture, and what the feed does not give marked DATA
// UNAVAILABLE. Same option-chain query as the rest of the page (no extra calls).

import { useMemo } from "react";
import { useCandles, useOptionsAnalytics } from "../../api/hooks";
import { optionsIntel, type IntelLeg, type Liquidity, type OptionsIntel } from "../../utils/happy/optionsIntel";
import { Fold } from "./Fold";
import { inr, MARKET, type HappySym } from "./happyStyle";

const LIQ: Record<Liquidity, string> = { good: "text-emerald-700", thin: "text-amber-700", poor: "text-rose-600" };
const k = (n: number | null) => (n === null ? "—" : n >= 100_000 ? `${(n / 100_000).toFixed(1)}L` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const pct = (n: number | null) => (n === null ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(0)}%`);

function useIntel(sym: HappySym, now: number) {
  const c5 = useCandles(sym, "5").data?.candles;
  const q = useOptionsAnalytics(sym);
  const o = q.data && !q.data.error ? q.data : undefined;
  const intel = useMemo(() => (c5?.length ? optionsIntel(sym, o, c5[c5.length - 1].close, c5, now) : null), [sym, o, c5, now]);
  return { intel, failed: !!q.error || !!q.data?.error, loading: q.isLoading };
}

function Unavailable({ what }: { what: string }) {
  return (
    <div className="rounded-xl bg-slate-100 px-2 py-1 text-center">
      <p className="text-[9.5px] font-black uppercase text-slate-500">{what}</p>
      <p className="text-[10.5px] font-black text-slate-400">DATA UNAVAILABLE</p>
    </div>
  );
}

function AtmLeg({ side, l, check }: { side: "CE" | "PE"; l: IntelLeg; check: OptionsIntel["premium"]["ce"] }) {
  return (
    <div className={`rounded-xl p-2 text-[11px] leading-snug ${side === "CE" ? "bg-emerald-50" : "bg-rose-50"}`}>
      <p className="font-black text-slate-800">{`${side === "CE" ? "CALL" : "PUT"} ${l.ltp === null ? "—" : inr(l.ltp)} (${pct(l.changePct)} today)`}</p>
      <p>{`Δ ${l.delta ?? "—"} · Γ ${l.gamma ?? "—"} · IV ${l.iv === null ? "—" : `${l.iv.toFixed(1)}%`}`}</p>
      <p>{`Decay ${l.thetaRs === null ? "—" : `₹${Math.abs(l.thetaRs).toLocaleString("en-IN")}`} a lot per session · Vega ${l.vegaRs === null ? "—" : `₹${l.vegaRs.toLocaleString("en-IN")}`} a lot per IV point`}</p>
      <p className={`font-bold ${LIQ[l.liquidity]}`}>{`Liquidity ${l.liquidity} (vol ${k(l.volume)}, OI ${k(l.oi)})`}</p>
      <p className={check && check.ratio > 1.25 ? "font-bold text-rose-600" : "text-slate-600"}>{check ? `Price vs tested: ${check.ratio}× (${check.verdict})` : "Price vs tested: DATA UNAVAILABLE"}</p>
    </div>
  );
}

function MarketBody({ sym, now }: { sym: HappySym; now: number }) {
  const { intel: x, failed, loading } = useIntel(sym, now);
  const mk = MARKET[sym];
  if (!x) {
    return (
      <div className="space-y-1.5 rounded-2xl bg-slate-50 p-2.5">
        <p className="text-[12.5px] font-black text-slate-800">{`${mk.emoji} ${mk.name}`}</p>
        <p className="text-[11.5px] font-bold text-slate-500">{loading ? "Reading the option chain…" : failed ? "Option chain: DATA UNAVAILABLE — no option numbers are shown or used." : "Option chain: DATA UNAVAILABLE (no live price or expiry to read it at)."}</p>
      </div>
    );
  }
  const dec = x.F < 1000 ? 2 : 0;
  const atm = x.rows.find((r) => r.atm)!;
  return (
    <div className="space-y-1.5 rounded-2xl bg-slate-50 p-2.5">
      <p className="text-[12.5px] font-black text-slate-800">{`${mk.emoji} ${mk.name} · ATM ${x.atm} · expiry ${x.expiry.slice(5)} (${x.sessionsLeft} sessions)`}</p>
      <p className="text-[11px] text-slate-600">
        {`Underlying ${inr(x.F, dec)} (${x.source === "options" ? "from the option prices" : "live futures"})`}
        {x.staleSpot && <b className="text-rose-600">{` · the shared chain still reads ${inr(x.serverSpot, dec)} (previous close) — ATM corrected from ${x.serverAtm ?? "—"} to ${x.atm}; IV and Greeks re-worked live`}</b>}
      </p>
      <table className="w-full text-[10.5px] tabular-nums">
        <thead>
          <tr className="text-[9px] uppercase text-slate-400">
            <th className="text-left font-bold">Strike</th>
            <th className="text-right font-bold">CE ₹</th>
            <th className="text-right font-bold">Δ</th>
            <th className="text-right font-bold">IV</th>
            <th className="text-right font-bold">OI</th>
            <th className="text-right font-bold">PE ₹</th>
            <th className="text-right font-bold">Δ</th>
            <th className="text-right font-bold">IV</th>
            <th className="text-right font-bold">OI</th>
          </tr>
        </thead>
        <tbody>
          {x.rows.map((r) => (
            <tr key={r.strike} className={`border-t border-slate-100 ${r.atm ? "bg-violet-50 font-black" : ""}`}>
              <td className="py-0.5 text-left text-slate-800">{r.strike}</td>
              <td className={`text-right ${LIQ[r.ce.liquidity]}`}>{r.ce.ltp ?? "—"}</td>
              <td className="text-right">{r.ce.delta ?? "—"}</td>
              <td className="text-right">{r.ce.iv === null ? "—" : r.ce.iv.toFixed(0)}</td>
              <td className="text-right">{k(r.ce.oi)}</td>
              <td className={`text-right ${LIQ[r.pe.liquidity]}`}>{r.pe.ltp ?? "—"}</td>
              <td className="text-right">{r.pe.delta ?? "—"}</td>
              <td className="text-right">{r.pe.iv === null ? "—" : r.pe.iv.toFixed(0)}</td>
              <td className="text-right">{k(r.pe.oi)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="grid grid-cols-2 gap-1.5">
        <AtmLeg side="CE" l={atm.ce} check={x.premium.ce} />
        <AtmLeg side="PE" l={atm.pe} check={x.premium.pe} />
      </div>
      <p className="text-[11px] text-slate-700">{`PCR ${x.pcr ?? "—"} · biggest put OI (support) ${x.oiSupport ?? "—"} · biggest call OI (resistance) ${x.oiResistance ?? "—"} · max pain ${x.maxPain ?? "—"}`}</p>
      <div className="grid grid-cols-3 gap-1.5">
        {x.unavailable.map((u) => (
          <Unavailable key={u} what={u} />
        ))}
      </div>
    </div>
  );
}

export function OptionsPanel({ now }: { now: number }) {
  return (
    <Fold title="📊 Options intelligence" hint="ATM ±2 strikes, live">
      <MarketBody sym="CRUDEOIL" now={now} />
      <MarketBody sym="NATURALGAS" now={now} />
      <p className="text-[10px] leading-snug text-slate-400">
        Strike colours: green = liquid, amber = thin, red = too thin to trade (under 100 lots traded or 100 OI — the live filter refuses it). IV and Greeks are worked out with Black-76 at the live underlying, time counted in MCX sessions. "Price vs tested" compares the option's IV with what the backtest paid (recent realized volatility × 1.15): above 1.6× Ai Happy will not call. The feed has no previous-day OI, no bid/ask and no IV history, so those show DATA UNAVAILABLE instead of a guess.
      </p>
    </Fold>
  );
}
