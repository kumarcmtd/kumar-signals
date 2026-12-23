// One structure-engine setup: category (WATCH / CANDIDATE / VALIDATED PAPER SIGNAL), its stage on the
// WATCH -> EARLY -> CANDIDATE path, the 0-100 structural score (design weights, not a probability), levels,
// higher-timeframe conflict, evidence, the historical record (NOT VALIDATED until a cell passes) and, for a
// CANDIDATE, the live option check. An observation, never a call.

import type { OptionsAnalytics } from "../../types";
import type { StructItem } from "../../utils/structure/engine";
import { FAMILY_LABEL } from "../../utils/structure/kit";
import { WEIGHTS, type ScorePart } from "../../utils/structure/score";
import { optionIntel } from "../../utils/structure/optionIntel";
import { StructureOption } from "./StructureOption";
import { lookOf, PART_LABEL, sideWord, STEP_LABEL, STEPS } from "./structureLook";
import { istTime, tfLabel } from "./radarLook";

function Tick({ label, ok }: { label: string; ok: boolean | null }) {
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${ok === null ? "bg-slate-100 text-slate-400" : ok ? "bg-emerald-100 text-emerald-800" : "bg-white/70 text-slate-400 line-through"}`}>{`${ok === null ? "–" : ok ? "✓" : "✗"} ${label}`}</span>;
}

export function StructureCard({ x, compact, dec, options, optionsAt, now, price, minutesToClose }: { x: StructItem; compact?: boolean; dec: number; options?: OptionsAnalytics; optionsAt: number | null; now: number; price: number | null; minutesToClose: number | null }) {
  const look = lookOf(x);
  const n = (v: number | null) => (v === null ? "—" : `₹${v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);
  const title = `${FAMILY_LABEL[x.family]} — ${sideWord(x.dir)} setup`;
  if (compact) {
    return (
      <div className="flex items-center gap-2 rounded-2xl px-2.5 py-1.5 text-[11px]" style={{ background: look.bg, color: look.ink }}>
        <span className="rounded-full px-1.5 py-0.5 text-[9.5px] font-black text-white" style={{ background: look.chip }}>{tfLabel(x.tf)}</span>
        <span className="min-w-0 flex-1 truncate font-black">{`${x.stage === "EXTENDED" ? "DO NOT CHASE" : x.stage} · ${title}`}</span>
        <span className="shrink-0 font-bold">{`${x.score.total}/100`}</span>
      </div>
    );
  }
  const opt = x.stage === "CANDIDATE" || x.stage === "EXTENDED" ? optionIntel(x.sym, x, options, optionsAt, now, price, minutesToClose) : null;
  const category = x.approved && opt?.verified ? "VALIDATED PAPER SIGNAL" : x.category;
  const ev = x.evidence;
  return (
    <div className="space-y-1.5 rounded-2xl p-3 shadow-sm" style={{ background: look.bg, color: look.ink }}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full px-2 py-0.5 text-[10.5px] font-black text-white" style={{ background: look.chip }}>{category}</span>
        <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{tfLabel(x.tf)}</span>
        <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{`${x.grade.grade} zone`}</span>
      </div>
      <p className="text-[16px] font-black leading-tight">{title}</p>
      <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-bold">
        {STEPS.map((st, i) => (
          <span key={st} className={`rounded-full px-1.5 py-0.5 ${x.stage === st || (x.stage === "EXTENDED" && st === "CANDIDATE") ? "bg-white text-slate-900 shadow-sm" : "bg-white/40 opacity-60"}`}>{`${i ? "→ " : ""}${STEP_LABEL[st]}`}</span>
        ))}
        {x.stage === "EXTENDED" && <span className="rounded-full bg-slate-700 px-1.5 py-0.5 text-white">{`DO NOT CHASE — ${x.extAtr ?? "?"} ATR past the trigger`}</span>}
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
        <p>{`Trigger ${n(x.trigger)}`}</p>
        <p>{`Invalidation ${n(x.invalidation)}`}</p>
        <p>{`Stop ${n(x.stop)}`}</p>
        <p>{`Reward/risk to T1 ${x.rr ?? "—"}:1`}</p>
        <p className="col-span-2">{x.targets ? `T1 ${n(x.targets[0])} · T2 ${n(x.targets[1])} · T3 ${n(x.targets[2])}` : "Targets after a trigger"}</p>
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
      <p className={`rounded-xl px-2 py-1 text-[11px] font-bold ${ev.facts ? "bg-white/75" : "bg-slate-800 text-white"}`}>
        {ev.facts ? `History (${ev.status}): ${ev.facts.n} trades · won ${ev.facts.wr ?? "—"}% (95% ${ev.facts.ci ? `${ev.facts.ci[0]}–${ev.facts.ci[1]}%` : "—"}) · PF ${ev.facts.pf ?? "—"} · ₹${ev.facts.avgNet ?? "—"}/trade · max drawdown ₹${ev.facts.mdd.toLocaleString("en-IN")} — ${ev.reason}` : `${ev.status} — ${ev.reason}`}
      </p>
      {opt && <StructureOption o={opt} />}
      <p className="text-[10.5px] font-bold opacity-80">{`${x.stage === "WATCH" ? "Seen" : "Stage reached"} at ${istTime(x.at)} IST (${x.ageBars} candle${x.ageBars === 1 ? "" : "s"} ago) · ${x.warnings.length ? `early warnings: ${x.warnings.map((w) => w.toLowerCase()).join(", ")}` : "no early warning on its timeframe"}`}</p>
    </div>
  );
}
