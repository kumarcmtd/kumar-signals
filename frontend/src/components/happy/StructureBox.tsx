// 🎯 EARLY REVERSAL & STRUCTURE ENGINE -- NOT VALIDATED – OBSERVATION ONLY. Under the Opportunity Radar on Ai Happy:
// for Crude Oil and Natural Gas apart, the strong support and resistance levels, early warnings, and the bullish
// and bearish structures forming on 5m to 4h (rallies from support and reversals from resistance listed first).
// It never makes a CALL or PUT signal and has no link to the validated strategy engine.

import type { RadarMarket } from "../../hooks/happy/useRadar";
import { useStructureMarket } from "../../hooks/happy/useStructure";
import type { KeyLevel, StructItem } from "../../utils/structure/engine";
import { STRUCTURE_AUDIT } from "../../utils/structure/structureFacts";
import { MARKET } from "./happyStyle";
import { StructureCard } from "./StructureCard";
import { NOT_VALIDATED } from "./structureLook";
import { istTime, LOOK, tfLabel } from "./radarLook";

const ARROW = { up: "▲", down: "▼", range: "▬", unknown: "·" } as const;

function Side({ title, tone, list, empty, dec }: { title: string; tone: string; list: StructItem[]; empty: string; dec: number }) {
  return (
    <div className="space-y-1">
      <p className={`text-[11.5px] font-black ${tone}`}>{title}</p>
      {list.length === 0 ? <p className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-500">{empty}</p> : list.map((x, i) => <StructureCard key={`${x.family}${x.tf}${x.zone.id}`} x={x} dec={dec} defaultOpen={i === 0} />)}
    </div>
  );
}

function Levels({ label, list, n, tone }: { label: string; list: KeyLevel[]; n: (v: number) => string; tone: string }) {
  return <p className={`text-[11px] font-bold ${tone}`}>{`${label}: ${list.length ? list.map((z) => `${n(z.lower)}–${n(z.upper)} (${tfLabel(z.tf)}, tested ${z.tests}×${z.distAtr > 0 ? `, ${z.distAtr} ATR away` : ""})`).join(" · ") : "none strong nearby"}`}</p>;
}

function Market({ sym, m, now, marketOpen }: { sym: "CRUDEOIL" | "NATURALGAS"; m: RadarMarket; now: number; marketOpen: boolean }) {
  const s = useStructureMarket(sym, m, now, marketOpen);
  const v = s.view;
  const mk = MARKET[sym];
  const dec = sym === "CRUDEOIL" ? 0 : 1;
  const n = (x: number) => `₹${x.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
  return (
    <div className="space-y-2 rounded-2xl bg-white/85 p-2.5 shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full px-2.5 py-0.5 text-[12px] font-black text-white" style={{ background: mk.chip }}>{`${mk.emoji} ${mk.name}`}</span>
        {v?.price !== null && v?.price !== undefined && <span className="ml-auto text-[13px] font-black text-slate-800">{n(v.price)}</span>}
      </div>
      {!v ? (
        <p className="text-[11.5px] font-bold text-slate-500">{s.loading ? "Reading MCX candles…" : "MCX candles unavailable — DATA UNAVAILABLE."}</p>
      ) : v.stale ? (
        <p className="rounded-xl px-2.5 py-2 text-[11.5px] font-bold" style={{ background: LOOK.grey.bg, color: LOOK.grey.ink }}>{v.note}</p>
      ) : (
        <>
          <div className="space-y-0.5 rounded-xl bg-slate-50 px-2.5 py-1.5">
            <Levels label="Strong resistance above" list={v.levels.resistances} n={n} tone="text-rose-700" />
            {v.levels.inside.length > 0 && <Levels label="Price is inside a strong zone now" list={v.levels.inside} n={n} tone="text-amber-700" />}
            <Levels label="Strong support below" list={v.levels.supports} n={n} tone="text-emerald-700" />
          </div>
          {v.warnings.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {v.warnings.map((w) => (
                <span key={`${w.kind}${w.tf}`} className={`rounded-full px-2 py-0.5 text-[10px] font-black ${w.dir === 1 ? "bg-emerald-100 text-emerald-800" : w.dir === -1 ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-600"}`}>{`⚠ ${tfLabel(w.tf)} ${w.kind.toLowerCase()}`}</span>
              ))}
            </div>
          )}
          <Side title="🟢 Bullish structure — rallies from support, breakouts, failed breakdowns" tone="text-emerald-800" list={v.bullish} empty="No bullish structure forming right now." dec={dec} />
          <Side title="🔴 Bearish structure — reversals from resistance, breakdowns, failed breakouts" tone="text-rose-800" list={v.bearish} empty="No bearish structure forming right now." dec={dec} />
          <div className="grid grid-cols-6 gap-1 text-center text-[10px] font-bold text-slate-600">
            {v.rows.map((r) => (
              <div key={r.tf} className="rounded-lg bg-slate-50 py-1">
                <p className="text-slate-400">{tfLabel(r.tf)}</p>
                <p className={r.trend === "up" ? "text-emerald-600" : r.trend === "down" ? "text-rose-600" : "text-slate-400"}>{ARROW[r.trend]}</p>
                <p className="text-[9px] text-slate-400">{r.bars < 60 ? "—" : `${r.strong}S ${r.moderate}M`}</p>
              </div>
            ))}
          </div>
          {v.asOf && <p className="text-[10px] text-slate-400">{`MCX futures candles, finished only · last candle ${istTime(v.asOf)} IST · S/M = strong/moderate zones per timeframe`}</p>}
        </>
      )}
    </div>
  );
}

export function StructureBox({ crude, gas, now, marketOpen }: { crude: RadarMarket; gas: RadarMarket; now: number; marketOpen: boolean }) {
  const a = STRUCTURE_AUDIT;
  return (
    <section className="space-y-2.5 rounded-3xl p-3.5 shadow-lg" style={{ background: "linear-gradient(135deg,#F0FDF4 0%,#EFF6FF 55%,#FEFCE8 100%)" }}>
      <div className="space-y-1">
        <h2 className="text-[19px] font-black tracking-tight text-slate-900">🎯 EARLY REVERSAL & STRUCTURE ENGINE</h2>
        <p className="inline-block rounded-full bg-slate-900 px-3 py-1 text-[12px] font-black tracking-wide text-white">{NOT_VALIDATED}</p>
        <p className="text-[11px] font-bold text-slate-500">Strong support and resistance, breakouts, breakdowns and failed breaks on 5m–4h, shown as they form: Watch → Early confirmation → Structure confirmed. Never a CALL or PUT signal, and it does not touch the validated strategy below.</p>
      </div>
      <Market sym="CRUDEOIL" m={crude} now={now} marketOpen={marketOpen} />
      <Market sym="NATURALGAS" m={gas} now={now} marketOpen={marketOpen} />
      <p className="rounded-xl bg-white/70 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-700">{a.run ? a.headline : "Historical audit pending — NOT VALIDATED."}</p>
      <p className="text-[10px] font-semibold text-slate-500">The structure score uses design weights (structure 20, zone strength 20, price action 20, momentum 15, volume 10, timeframes 10, nearness to the confirmation level 5) — it is not a win probability.</p>
    </section>
  );
}
