// ⚡ MOMENTUM & BREAKOUT RADAR -- near the top of Ai Happy. Market-structure OBSERVATIONS on MCX futures
// (utils/radar), Crude Oil and Natural Gas apart, strongest fresh setup first. Never a trade call: only the
// validated strategy (the cards below) makes paper calls. Read-only; no other panel changes.

import { useRadarRecords } from "../../api/hooks";
import type { RadarStoreJson } from "../../api/client";
import type { RadarMarket } from "../../hooks/happy/useRadar";
import { recordKey } from "../../utils/radar/lifecycle";
import { mcxSessionAt } from "../../utils/mcxSession";
import { MARKET } from "./happyStyle";
import { RADAR_AUDIT } from "../../utils/radar/radarFacts";
import { RadarCard } from "./RadarCard";
import { istTime, LOOK, tfLabel } from "./radarLook";

const ARROW = { up: "▲", down: "▼", range: "▬", unknown: "·" } as const;

function Market({ sym, m, now, records }: { sym: "CRUDEOIL" | "NATURALGAS"; m: RadarMarket; now: number; records?: RadarStoreJson | null }) {
  const v = m.view;
  const mk = MARKET[sym];
  const dec = sym === "CRUDEOIL" ? 0 : 1;
  const session = mcxSessionAt(now);
  const minutesToClose = session.isOpen ? session.closeMin - session.minutes : null;
  const recOf = (x: Parameters<typeof recordKey>[1]) => records?.records.find((r) => r.outcome === null && r.key === recordKey(sym, x));
  const closed = (records?.records ?? []).filter((r) => r.outcome !== null).slice(0, 3);
  return (
    <div className="space-y-2 rounded-2xl bg-white/85 p-2.5 shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full px-2.5 py-0.5 text-[12px] font-black text-white" style={{ background: mk.chip }}>{`${mk.emoji} ${mk.name}`}</span>
        <span className="text-[11px] font-bold text-slate-600">{v?.contract ?? "MCX contract —"}</span>
        {v?.price !== null && v?.price !== undefined && <span className="ml-auto text-[13px] font-black text-slate-800">{`₹${v.price.toLocaleString("en-IN", { maximumFractionDigits: dec })}`}</span>}
      </div>
      {!v ? (
        <p className="text-[11.5px] font-bold text-slate-500">{m.loading ? "Reading MCX candles…" : "MCX candles unavailable — no radar reading (DATA UNAVAILABLE)."}</p>
      ) : v.stale ? (
        <p className="rounded-xl px-2.5 py-2 text-[11.5px] font-bold" style={{ background: LOOK.grey.bg, color: LOOK.grey.ink }}>{v.note}</p>
      ) : v.items.length === 0 ? (
        <p className="rounded-xl px-2.5 py-2 text-[12px] font-black" style={{ background: LOOK.grey.bg, color: LOOK.grey.ink }}>NO QUALITY SETUP — no tested zone or momentum structure worth watching right now.</p>
      ) : (
        <>
          <RadarCard sym={sym} x={v.items[0]} options={m.options} optionsAt={m.optionsAt} now={now} price={v.price} minutesToClose={minutesToClose} record={recOf(v.items[0])} dec={dec} />
          {v.items.slice(1).map((x) => (
            <RadarCard key={`${x.family}${x.tf}${x.zone?.id}`} sym={sym} x={x} compact optionsAt={m.optionsAt} now={now} price={v.price} minutesToClose={minutesToClose} dec={dec} />
          ))}
        </>
      )}
      {v && v.rows.length > 0 && (
        <div className="grid grid-cols-6 gap-1 text-center text-[10px] font-bold text-slate-600">
          {v.rows.map((r) => (
            <div key={r.tf} className="rounded-lg bg-slate-50 py-1">
              <p className="text-slate-400">{tfLabel(r.tf)}</p>
              <p className={r.trend === "up" ? "text-emerald-600" : r.trend === "down" ? "text-rose-600" : "text-slate-400"}>{ARROW[r.trend]}</p>
            </div>
          ))}
        </div>
      )}
      {closed.length > 0 && <p className="text-[10.5px] text-slate-500">{`Recent setups (server record): ${closed.map((r) => `${tfLabel(r.tf)} ${r.state.toLowerCase()} → ${r.outcome!.toLowerCase()}`).join(" · ")}`}</p>}
      {v?.asOf && <p className="text-[10px] text-slate-400">{`${v.source} · last candle ${istTime(v.asOf)} IST`}</p>}
    </div>
  );
}

export function RadarBox({ crude, gas, now }: { crude: RadarMarket; gas: RadarMarket; now: number }) {
  const rec = useRadarRecords();
  return (
    <section className="space-y-2.5 rounded-3xl p-3.5 shadow-lg" style={{ background: "linear-gradient(135deg,#FDF4FF 0%,#EEF2FF 50%,#ECFEFF 100%)" }}>
      <div>
        <h2 className="text-[19px] font-black tracking-tight text-slate-900">⚡ MOMENTUM & BREAKOUT RADAR</h2>
        <p className="text-[11px] font-bold text-slate-500">Bases, breakouts, retests and breakdowns found early on MCX futures. RADAR OBSERVATIONS — not trade calls; only the validated strategy below makes paper calls.</p>
      </div>
      <Market sym="CRUDEOIL" m={crude} now={now} records={rec.data?.CRUDEOIL} />
      <Market sym="NATURALGAS" m={gas} now={now} records={rec.data?.NATURALGAS} />
      <p className="rounded-xl bg-white/70 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-700">{`10-year audit (${RADAR_AUDIT.date}): confirmed readings were right ${RADAR_AUDIT.markets.CRUDEOIL.precision}% (Crude) and ${RADAR_AUDIT.markets.NATURALGAS.precision}% (NG) of the time — the same as picking any hour at random (${RADAR_AUDIT.markets.CRUDEOIL.chance}%). The radar shows market structure; it does not predict. "Evidence" describes the chart, not a chance of profit.`}</p>
      <p className="text-[10px] font-semibold text-slate-500">Option premiums shown as estimates are Black-76 models, not traded prices.</p>
    </section>
  );
}
