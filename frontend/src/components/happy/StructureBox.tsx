// 🎯 EARLY REVERSAL & STRUCTURE ENGINE -- under the Opportunity Radar on Ai Happy. Six structure detectors on
// graded zones, 5m to 4h, Crude Oil and Natural Gas apart: early warnings, then each setup's stage, score,
// levels, conflicts and (for a CANDIDATE) the live option check. WATCH and CANDIDATE are never trade calls;
// a VALIDATED PAPER SIGNAL needs an approved configuration (none) plus a passing live option check.

import type { RadarMarket } from "../../hooks/happy/useRadar";
import { useStructureMarket } from "../../hooks/happy/useStructure";
import { mcxSessionAt } from "../../utils/mcxSession";
import { STRUCTURE_AUDIT } from "../../utils/structure/structureFacts";
import { MARKET } from "./happyStyle";
import { StructureCard } from "./StructureCard";
import { istTime, LOOK, tfLabel } from "./radarLook";

const ARROW = { up: "▲", down: "▼", range: "▬", unknown: "·" } as const;

function Market({ sym, m, now, marketOpen }: { sym: "CRUDEOIL" | "NATURALGAS"; m: RadarMarket; now: number; marketOpen: boolean }) {
  const s = useStructureMarket(sym, m, now, marketOpen);
  const v = s.view;
  const mk = MARKET[sym];
  const dec = sym === "CRUDEOIL" ? 0 : 1;
  const session = mcxSessionAt(now);
  const minutesToClose = session.isOpen ? session.closeMin - session.minutes : null;
  return (
    <div className="space-y-2 rounded-2xl bg-white/85 p-2.5 shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full px-2.5 py-0.5 text-[12px] font-black text-white" style={{ background: mk.chip }}>{`${mk.emoji} ${mk.name}`}</span>
        {v?.price !== null && v?.price !== undefined && <span className="ml-auto text-[13px] font-black text-slate-800">{`₹${v.price.toLocaleString("en-IN", { maximumFractionDigits: dec })}`}</span>}
      </div>
      {!v ? (
        <p className="text-[11.5px] font-bold text-slate-500">{s.loading ? "Reading MCX candles…" : "MCX candles unavailable — DATA UNAVAILABLE."}</p>
      ) : v.stale ? (
        <p className="rounded-xl px-2.5 py-2 text-[11.5px] font-bold" style={{ background: LOOK.grey.bg, color: LOOK.grey.ink }}>{v.note}</p>
      ) : (
        <>
          {v.warnings.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {v.warnings.map((w) => (
                <span key={`${w.kind}${w.tf}`} className={`rounded-full px-2 py-0.5 text-[10px] font-black ${w.dir === 1 ? "bg-emerald-100 text-emerald-800" : w.dir === -1 ? "bg-rose-100 text-rose-800" : "bg-slate-100 text-slate-600"}`}>{`⚠ ${tfLabel(w.tf)} ${w.kind.toLowerCase()}`}</span>
              ))}
            </div>
          )}
          {v.items.length === 0 ? (
            <p className="rounded-xl px-2.5 py-2 text-[12px] font-black" style={{ background: LOOK.grey.bg, color: LOOK.grey.ink }}>NO STRUCTURE SETUP — no graded zone is being tested, broken or reclaimed right now.</p>
          ) : (
            <>
              <StructureCard x={v.items[0]} dec={dec} options={s.options} optionsAt={s.optionsAt} now={now} price={v.price} minutesToClose={minutesToClose} />
              {v.items.slice(1).map((x) => (
                <StructureCard key={`${x.family}${x.tf}${x.zone.id}`} x={x} compact dec={dec} optionsAt={s.optionsAt} now={now} price={v.price} minutesToClose={minutesToClose} />
              ))}
            </>
          )}
          <div className="grid grid-cols-6 gap-1 text-center text-[10px] font-bold text-slate-600">
            {v.rows.map((r) => (
              <div key={r.tf} className="rounded-lg bg-slate-50 py-1">
                <p className="text-slate-400">{tfLabel(r.tf)}</p>
                <p className={r.trend === "up" ? "text-emerald-600" : r.trend === "down" ? "text-rose-600" : "text-slate-400"}>{ARROW[r.trend]}</p>
                <p className="text-[9px] text-slate-400">{r.bars < 60 ? "—" : `${r.strong}S ${r.moderate}M`}</p>
              </div>
            ))}
          </div>
          {v.asOf && <p className="text-[10px] text-slate-400">{`MCX futures candles, finished only · last candle ${istTime(v.asOf)} IST · S/M = strong/moderate zones`}</p>}
        </>
      )}
    </div>
  );
}

export function StructureBox({ crude, gas, now, marketOpen }: { crude: RadarMarket; gas: RadarMarket; now: number; marketOpen: boolean }) {
  const a = STRUCTURE_AUDIT;
  return (
    <section className="space-y-2.5 rounded-3xl p-3.5 shadow-lg" style={{ background: "linear-gradient(135deg,#F0FDF4 0%,#EFF6FF 55%,#FEFCE8 100%)" }}>
      <div>
        <h2 className="text-[19px] font-black tracking-tight text-slate-900">🎯 EARLY REVERSAL & STRUCTURE ENGINE</h2>
        <p className="text-[11px] font-bold text-slate-500">Reversals, breakouts, breakdowns and failed breaks at graded zones, 5m–4h. WATCH = structure, no entry · CANDIDATE = trade-ready on the chart, awaiting validation · VALIDATED PAPER SIGNAL = an approved strategy plus a passing live option check (none approved). Never a trade call.</p>
      </div>
      <Market sym="CRUDEOIL" m={crude} now={now} marketOpen={marketOpen} />
      <Market sym="NATURALGAS" m={gas} now={now} marketOpen={marketOpen} />
      <p className="rounded-xl bg-white/70 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-700">{a.run ? a.headline : "Historical audit pending — every setup shows NOT VALIDATED and none can make a paper call."}</p>
      <p className="text-[10px] font-semibold text-slate-500">The structure score uses design weights (structure 20, zone 20, price action 20, momentum 15, volume 10, timeframes 10, entry 5) — it is not a win probability.</p>
    </section>
  );
}
