// One Opportunity Radar setup, coloured by what it is: green bullish base / breakout, red bearish breakdown,
// amber early watch, blue retest, purple momentum, grey extended / invalidated. An observation, never a call.

import type { OptionsAnalytics } from "../../types";
import type { RadarItem } from "../../utils/radar/opportunityRadar";
import { optionCheck } from "../../utils/radar/optionCheck";
import { lifecycleOf, type RadarRecord } from "../../utils/radar/lifecycle";
import { colourOf, istTime, LOOK, tfLabel } from "./radarLook";

function Tick({ label, ok }: { label: string; ok: boolean | null }) {
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${ok === null ? "bg-slate-100 text-slate-400" : ok ? "bg-emerald-100 text-emerald-800" : "bg-white/70 text-slate-400 line-through"}`}>{`${ok === null ? "–" : ok ? "✓" : "✗"} ${label}`}</span>;
}

export function RadarCard({ sym, x, compact, options, optionsAt, now, price, minutesToClose, record, dec }: { sym: "CRUDEOIL" | "NATURALGAS"; x: RadarItem; compact?: boolean; options?: OptionsAnalytics; optionsAt: number | null; now: number; price: number | null; minutesToClose: number | null; record?: RadarRecord; dec: number }) {
  const look = LOOK[colourOf(x)];
  const n = (v: number | null) => (v === null ? "—" : `₹${v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);
  if (compact) {
    return (
      <div className="flex items-center gap-2 rounded-2xl px-2.5 py-1.5 text-[11px]" style={{ background: look.bg, color: look.ink }}>
        <span className="rounded-full px-1.5 py-0.5 text-[9.5px] font-black text-white" style={{ background: look.chip }}>{tfLabel(x.tf)}</span>
        <span className="min-w-0 flex-1 truncate font-black">{x.state}</span>
        <span className="shrink-0 font-bold">{x.trigger !== null ? `trig ${n(x.trigger)}` : x.zone ? `zone ${n(x.zone.lower)}–${n(x.zone.upper)}` : ""}</span>
      </div>
    );
  }
  const opt = price !== null ? optionCheck(sym, x, options, optionsAt, now, price, x.atr, minutesToClose) : null;
  const status = x.stage === "watch" ? "Watching — not confirmed, no entry." : x.stage === "extended" ? `Do not chase — ${x.extAtr ?? "?"} ATR past the trigger.` : `Confirmed at ${istTime(x.at)} IST (${x.ageBars} candle${x.ageBars === 1 ? "" : "s"} ago) — act only near the trigger.`;
  return (
    <div className="space-y-1.5 rounded-2xl p-3 shadow-sm" style={{ background: look.bg, color: look.ink }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full px-2 py-0.5 text-[10.5px] font-black text-white" style={{ background: look.chip }}>{`${tfLabel(x.tf)} · ${x.family === "momentum" ? "momentum" : "structure"}`}</span>
        {x.bias && <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{`${x.bias} bias`}</span>}
        <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{`Evidence: ${x.quality}`}</span>
      </div>
      <p className="text-[17px] font-black leading-tight">{x.state}</p>
      <p className="text-[11.5px] font-semibold leading-snug">{x.note}</p>
      <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11.5px]">
        {x.zone && <p className="col-span-2">{`Zone ${n(x.zone.lower)}–${n(x.zone.upper)} · tested ${x.zone.tests}× · ${x.zone.status}`}</p>}
        <p>{`Trigger ${n(x.trigger)}`}</p>
        <p>{`Invalidation ${n(x.invalidation)}`}</p>
        <p className="col-span-2">{x.targets ? `T1 ${n(x.targets[0])} · T2 ${n(x.targets[1])} · T3 ${n(x.targets[2])}` : "Targets after confirmation"}</p>
        <p className="col-span-2 font-bold">{status}</p>
        <p className="col-span-2">{`Detected ${istTime(x.at)} IST · higher timeframes: ${x.mtf}`}</p>
      </div>
      <div className="flex flex-wrap gap-1">
        <Tick label="structure" ok={x.evidence.structure} />
        <Tick label="tested zone" ok={x.evidence.zone} />
        <Tick label="strong candle" ok={x.evidence.displacement} />
        <Tick label="volatility rising" ok={x.evidence.expansion} />
        <Tick label={x.evidence.volume === null ? "volume n/a" : "volume"} ok={x.evidence.volume} />
        <Tick label="retest" ok={x.evidence.retest} />
      </div>
      {opt && (
        <div className="rounded-xl bg-white/75 p-2 text-[11px] text-slate-700">
          <p className="font-black">{opt.headline}</p>
          {opt.strike !== null && opt.quote && <p>{`${opt.strike} ${opt.side} (${opt.expiry ?? "—"}) · LTP ₹${opt.quote.ltp} · bid ${opt.quote.bid ?? "—"} / ask ${opt.quote.ask ?? "—"}${opt.quote.spreadPct !== null ? ` (${opt.quote.spreadPct}%)` : ""} · OI ${opt.quote.oi ?? "—"} · vol ${opt.quote.volume ?? "—"}`}</p>}
          {opt.estimate && <p>{`Premium at the underlying levels (Black-76 ESTIMATE, not a traded price): stop ₹${opt.estimate.stop} · T1 ₹${opt.estimate.t1} · T2 ₹${opt.estimate.t2} · reward after charges ${opt.estimate.netRr ?? "—"}:1`}</p>}
          {opt.reasons.length > 0 && <p className="text-rose-700">{opt.reasons.join(" ")}</p>}
        </div>
      )}
      {record && <p className="text-[10.5px] font-bold opacity-80">{`Server record: first seen ${istTime(record.firstSeen)} IST · ${lifecycleOf(record)}${record.transitions.length > 1 ? ` · ${record.transitions.map((s) => s.state.split(" ")[0]).join(" → ")}` : ""}`}</p>}
    </div>
  );
}
