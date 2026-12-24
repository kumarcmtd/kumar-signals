// One structure reading, NOT VALIDATED – OBSERVATION ONLY: what formed (bullish or bearish structure), its stage on
// the Watch -> Early confirmation -> Structure confirmed path, the 0-100 structure score (design weights, not a
// probability), the levels that confirm or break it, the next levels, higher-timeframe conflict, the evidence and
// its 10-year record. A one-line row that opens on tap. Never a CALL or PUT signal.

import { useState } from "react";
import type { StructItem } from "../../utils/structure/engine";
import { FAMILY_LABEL } from "../../utils/structure/kit";
import { WEIGHTS, type ScorePart } from "../../utils/structure/score";
import { lookOf, NOT_VALIDATED, PART_LABEL, sideLabel, STEP_LABEL, STEPS } from "./structureLook";
import { istTime, tfLabel } from "./radarLook";

function Tick({ label, ok }: { label: string; ok: boolean | null }) {
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${ok === null ? "bg-slate-100 text-slate-400" : ok ? "bg-emerald-100 text-emerald-800" : "bg-white/70 text-slate-400 line-through"}`}>{`${ok === null ? "–" : ok ? "✓" : "✗"} ${label}`}</span>;
}

export function StructureCard({ x, dec, defaultOpen = false }: { x: StructItem; dec: number; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const look = lookOf(x);
  const n = (v: number | null) => (v === null ? "—" : `₹${v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);
  const up = x.dir === 1;
  const ev = x.evidence;
  return (
    <div className="rounded-2xl shadow-sm" style={{ background: look.bg, color: look.ink }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px]">
        <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-black text-white" style={{ background: look.chip }}>{tfLabel(x.tf)}</span>
        <span className="min-w-0 flex-1 truncate font-black">{`${STEP_LABEL[x.stage]} · ${FAMILY_LABEL[x.family]}`}</span>
        <span className="shrink-0 font-bold">{`${x.score.total}/100 ${open ? "▴" : "▾"}`}</span>
      </button>
      {open && (
        <div className="space-y-1.5 px-3 pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-black text-white">{NOT_VALIDATED}</span>
            <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{`${x.grade.grade} zone`}</span>
          </div>
          <p className="text-[15px] font-black leading-tight">{`${FAMILY_LABEL[x.family]} — ${sideLabel(x.dir)}`}</p>
          <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-bold">
            {STEPS.map((st, i) => (
              <span key={st} className={`rounded-full px-1.5 py-0.5 ${x.stage === st || (x.stage === "EXTENDED" && st === "CANDIDATE") ? "bg-white text-slate-900 shadow-sm" : "bg-white/40 opacity-60"}`}>{`${i ? "→ " : ""}${STEP_LABEL[st]}`}</span>
            ))}
            {x.stage === "EXTENDED" && <span className="rounded-full bg-slate-700 px-1.5 py-0.5 text-white">{`Already moved ${x.extAtr ?? "?"} ATR past the confirmation level`}</span>}
          </div>
          <p className="text-[11.5px] font-semibold leading-snug">{x.note}</p>
          <div className="rounded-xl bg-white/70 p-2">
            <p className="text-[12px] font-black">{`Structure score ${x.score.total}/100`} <span className="text-[10px] font-bold text-slate-500">design weights — not a probability</span></p>
            <div className="mt-1 grid grid-cols-4 gap-x-1.5 gap-y-1">
              {(Object.keys(WEIGHTS) as ScorePart[]).map((k) => (
                <div key={k} title={`${PART_LABEL[k]} ${WEIGHTS[k]}%`}>
                  <div className="h-1.5 rounded-full bg-slate-200">
                    <div className="h-1.5 rounded-full" style={{ width: `${Math.round((x.score.parts[k] ?? 0) * 100)}%`, background: look.chip }} />
                  </div>
                  <p className="mt-0.5 text-center text-[9px] font-bold leading-tight text-slate-500">{x.score.parts[k] === null ? `${PART_LABEL[k]} n/a` : PART_LABEL[k]}</p>
                </div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11.5px]">
            <p>{`${up ? "Confirms above" : "Confirms below"} ${n(x.trigger)}`}</p>
            <p>{`${up ? "Fails below" : "Fails above"} ${n(x.invalidation)}`}</p>
            <p className="col-span-2">{x.targets ? `Next levels ${up ? "up" : "down"}: ${x.targets.map(n).join(" · ")}` : "Next levels after confirmation"}</p>
            <p className="col-span-2">{`Zone ${n(x.zone.lower)}–${n(x.zone.upper)} · ${x.grade.why.slice(0, 3).join(", ")}`}</p>
            <p className="col-span-2">{`Nearest support ${n(x.nearestSupport)} · nearest resistance ${n(x.nearestResistance)}`}</p>
            <p className="col-span-2">{`Higher timeframes: ${x.higher.length ? x.higher.map((h) => `${tfLabel(h.tf)} ${h.trend}`).join(" · ") : "none above"} (${x.mtf})`}</p>
            {x.conflict && <p className="col-span-2 font-bold text-amber-800">{x.conflict}</p>}
          </div>
          <div className="flex flex-wrap gap-1">
            {x.checks.map((c) => (
              <Tick key={c.label} label={c.label} ok={c.ok} />
            ))}
          </div>
          <p className="rounded-xl bg-slate-800 px-2 py-1 text-[11px] font-bold text-white">
            {ev.facts ? `${ev.status} — 10-year test of this detector on ${tfLabel(x.tf)} as option trades: ${ev.facts.n} trades, won ${ev.facts.wr ?? "—"}%, PF ${ev.facts.pf ?? "—"}, ${ev.facts.avgNet === null ? "—" : `${ev.facts.avgNet < 0 ? "−" : ""}₹${Math.abs(ev.facts.avgNet).toLocaleString("en-IN")}`} a trade after costs.` : `${ev.status} — ${ev.reason}`}
          </p>
          <p className="text-[10.5px] font-bold opacity-80">{`${x.stage === "WATCH" ? "Seen" : "Stage reached"} at ${istTime(x.at)} IST (${x.ageBars} candle${x.ageBars === 1 ? "" : "s"} ago) · ${x.warnings.length ? `early warnings: ${x.warnings.map((w) => w.toLowerCase()).join(", ")}` : "no early warning on its timeframe"}`}</p>
        </div>
      )}
    </div>
  );
}
