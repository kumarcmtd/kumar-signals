// Why the old calls lost (CALL / PUT autopsy, A-D), the strategy arena and
// the safety add-ons -- straight from the Pro audit's 10-year run
// (utils/audit/proFacts.ts). Backtest facts, kept apart from live results.

import { useState } from "react";
import { PRO_AUDITED_ON, PRO_FACTS, type ArenaFact, type FactSide, type PooledSide, type Split } from "../../utils/audit/proFacts";
import { Fold } from "./Fold";
import { MARKET, signedRs, type HappySym } from "./happyStyle";
import { QuantReport } from "./QuantReport";

const TABS = ["Quant re-audit", "Why calls lost", "Arena", "Safety add-ons"] as const;
const GROUPS: { id: string; sym: HappySym; side: FactSide }[] = [
  { id: "A", sym: "NATURALGAS", side: "CE" },
  { id: "B", sym: "NATURALGAS", side: "PE" },
  { id: "C", sym: "CRUDEOIL", side: "CE" },
  { id: "D", sym: "CRUDEOIL", side: "PE" },
];
const n = (x: number) => x.toLocaleString("en-IN");
const vs = ([share, inGroup, rest]: number[], what: string) => `${what} ${share}% of calls: ${signedRs(inGroup)} a call vs ${signedRs(rest)} for the rest${inGroup < rest - 50 ? " — worse" : inGroup > rest + 50 ? " — not worse (better)" : " — about the same"}`;

function Group({ id, sym, side }: { id: string; sym: HappySym; side: FactSide }) {
  const p: PooledSide = PRO_FACTS[sym].pooled[side];
  const hours = PRO_FACTS[sym].hours[side];
  const worst = [...hours].sort((a, b) => a[3] - b[3])[0];
  const best = [...hours].sort((a, b) => b[3] - a[3])[0];
  return (
    <div className="space-y-1 rounded-2xl bg-slate-50 p-2.5 text-[11px] leading-snug text-slate-700">
      <p className="text-[12.5px] font-black text-slate-800">{`${id}. ${MARKET[sym].emoji} ${MARKET[sym].name} ${side === "CE" ? "CALL" : "PUT"} — ${n(p.n)} calls, won ${p.win}%`}</p>
      <p className="font-bold">{`Before costs ${signedRs(p.before)} a call → costs ${signedRs(-p.costs)} → after costs ${signedRs(p.perCall)} (profit factor ${p.pf})`}</p>
      <p>{`• Direction right at the day's close: ${p.rightByClose}% — a coin flip's odds`}</p>
      <p>{`• ${p.stopShare}% ended at the stop; ${p.ourWay}% of those then moved 1 ATR our way the same day (stop inside normal noise); ${p.quickStop}% were stopped within 15 min`}</p>
      <p>{`• ${p.lostRight}% of the losing calls had the direction right by the close`}</p>
      <p>{`• ${vs(p.hiIv, "High volatility (top IV rank):")}`}</p>
      <p>{`• ${vs(p.late, "Late entries:")}`}</p>
      <p>{`• ${vs(p.sideways, "Sideways market:")}`.replace("for the rest", "in strong trends")}</p>
      <p>{`• ${vs(p.repeats, "Same side again after a stop:")}`}</p>
      <p>{`• Entry hour: worst ${worst[0]} IST (won ${worst[2]}%, ${signedRs(worst[3])} a call), least bad ${best[0]} IST (${signedRs(best[3])})`}</p>
    </div>
  );
}

function Autopsy() {
  return (
    <div className="space-y-2">
      <p className="text-[11.5px] font-semibold leading-snug text-slate-700">Every old engine (the timeframe engine 5m–4h, Trade Card, Proven 30-min, Ai Lite, Ai20-20) replayed on 2017–2026 with modelled option prices and every cost, tagged by what was true at entry. The answer is the same for all four groups: no direction edge, and costs on top.</p>
      {GROUPS.map((g) => (
        <Group key={g.id} {...g} />
      ))}
      <div className="rounded-2xl bg-violet-50 p-2.5 text-[11px] font-semibold leading-snug text-violet-900">
        <p className="font-black">What Ai Happy does about it</p>
        <p>• Only the one strategy that passed the quant re-audit (EMA momentum on 4-hour candles, CALL side, stop 1 ATR) makes calls — as a paper forward test; everything else is NO TRADE.</p>
        <p>• An option far dearer than the backtest paid (IV over 1.6× tested) is refused — entries in high-volatility spells lost the most in all of A–D.</p>
        <p>• One call at a time and no new call after two stop-losses in a day — going the same way again right after a stop never helped (for Natural Gas CALLs, A, it did worse).</p>
        <p>• Late entries and sideways markets were not the cause in this data, so they are shown, not used to block.</p>
      </div>
    </div>
  );
}

const split = (s: Split) => `${s.n} · ${s.win ?? "—"}% · ${signedRs(s.net)} · PF ${s.pf ?? "—"}`;

function ArenaCard({ a }: { a: ArenaFact }) {
  return (
    <div className="space-y-0.5 rounded-2xl bg-slate-50 p-2 text-[10.5px] leading-snug text-slate-700">
      <p className="flex items-center gap-1 text-[11.5px] font-black text-slate-800">
        {`${a.name} · ${a.tf >= 60 ? `${a.tf / 60}h` : `${a.tf}m`} · stop ${a.stopAtr} ATR · ${a.targetR}R`}
        <span className={`ml-auto rounded-full px-1.5 py-0.5 text-[9.5px] ${a.approved ? "bg-emerald-100 text-emerald-700" : "bg-rose-100 text-rose-700"}`}>{a.approved ? "APPROVED" : a.verdict.replace("no — ", "✗ ")}</span>
      </p>
      <p>{`Train 2017–20: ${split(a.train)}`}</p>
      <p>{`Validation 2021–22: ${split(a.val)}`}</p>
      <p className="font-bold">{`Out of sample 2023–26: ${split(a.oos)}`}</p>
      <p>{`Avg win ${a.oos.avgWin === null ? "—" : signedRs(a.oos.avgWin)} · avg loss ${a.oos.avgLoss === null ? "—" : signedRs(a.oos.avgLoss)} · ${a.oos.exp === null ? "—" : signedRs(a.oos.exp)} a call · max DD ${signedRs(-a.oos.dd)} · ${a.oos.streak} losses in a row`}</p>
      <p>{`CALL ${signedRs(a.oosCE.net)} (PF ${a.oosCE.pf ?? "—"}) · PUT ${signedRs(a.oosPE.net)} (PF ${a.oosPE.pf ?? "—"}) · at 2× spread ${signedRs(a.x2)}`}</p>
    </div>
  );
}

function Arena() {
  return (
    <div className="space-y-2">
      <p className="text-[11.5px] font-semibold leading-snug text-slate-700">Trend following, breakout, VWAP reversal, momentum and volatility-adaptive on the same data: each one's settings chosen on 2017–20 only, then it must make money with profit factor ≥ 1.1 on 2021–22 AND on 2023–26 (also at double the spread). None passed this time.</p>
      {(["CRUDEOIL", "NATURALGAS"] as const).map((sym) => (
        <div key={sym} className="space-y-1">
          <p className="text-[12px] font-black text-slate-800">{`${MARKET[sym].emoji} ${MARKET[sym].name}`}</p>
          {PRO_FACTS[sym].arena.map((a) => (
            <ArenaCard key={a.name} a={a} />
          ))}
        </div>
      ))}
      <p className="text-[10.5px] leading-snug text-slate-500">Crude's momentum family made good money in 2023–26 (PF 1.6) but almost nothing in 2021–22 (PF 1.04), so it failed the stricter three-way test. The live Crude strategy (EMA momentum 4h, 3R, from the first audit) stays a PAPER call: its edge is real in testing but uneven across years.</p>
    </div>
  );
}

function AddOns() {
  const adopted: Record<string, string> = {
    "As validated": "the live strategy",
    "+ skip when the 1h regime is sideways": "✗ not used — 2022–26 profit halved",
    "+ T2 (2R) moves the stop to +1R": "✓ adopted — no worse in either period",
    "+ skip after a volatility shock (5-min range > 4 ATR)": "✓ adopted — no worse in either period",
  };
  return (
    <div className="space-y-2">
      {(["CRUDEOIL", "NATURALGAS"] as const).map((sym) => (
        <div key={sym} className="space-y-1">
          <p className="text-[12px] font-black text-slate-800">{sym === "CRUDEOIL" ? "🛢️ Crude Oil — the EMA-momentum 4h strategy (paper forward test)" : "🔥 The same strategy run on Natural Gas (it did not pass there)"}</p>
          {PRO_FACTS[sym].variants.map((v) => (
            <div key={v.name} className="rounded-2xl bg-slate-50 p-2 text-[10.5px] leading-snug text-slate-700">
              <p className="text-[11.5px] font-black text-slate-800">
                {v.name}
                {sym === "CRUDEOIL" && <span className="ml-1 font-bold text-violet-700">{adopted[v.name] ?? ""}</span>}
              </p>
              <p>{`2017–21: ${split(v.is)}`}</p>
              <p className="font-bold">{`2022–26: ${split(v.oos)} · max DD ${signedRs(-v.oos.dd)} · at 2× spread ${signedRs(v.x2)}`}</p>
            </div>
          ))}
        </div>
      ))}
      <p className="text-[10.5px] leading-snug text-slate-500">An add-on is used only if it is no worse in BOTH periods — never chosen because it made one period look better. On Natural Gas the strategy loses in both periods with or without add-ons, which is why NG has no qualified strategy.</p>
    </div>
  );
}

export function StrategyLab() {
  const [tab, setTab] = useState<(typeof TABS)[number]>("Quant re-audit");
  return (
    <Fold title="🔬 Why calls lost & strategy arena" hint="10-year backtest">
      <div className="flex flex-wrap gap-1">
        {TABS.map((t) => (
          <button key={t} type="button" onClick={() => setTab(t)} className={`rounded-full px-2.5 py-1 text-[11px] font-black ${tab === t ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-600"}`}>
            {t}
          </button>
        ))}
      </div>
      {tab === "Quant re-audit" ? <QuantReport /> : tab === "Why calls lost" ? <Autopsy /> : tab === "Arena" ? <Arena /> : <AddOns />}
      <p className="text-[10px] leading-snug text-slate-400">{`Backtest, ${PRO_AUDITED_ON}: ${n(PRO_FACTS.CRUDEOIL.candles)} Crude and ${n(PRO_FACTS.NATURALGAS.candles)} NG 5-minute candles (2017–2026). Option prices are modelled (no MCX option history exists); entry at the next candle, spread both ways and every MCX charge, no overnight holds. Rupees are 1 lot. Past results, not a promise.`}</p>
    </Fold>
  );
}
