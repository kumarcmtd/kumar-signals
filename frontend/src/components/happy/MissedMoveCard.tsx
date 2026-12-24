// One missed-move reading, OBSERVATION ONLY: the detector, its own timeframe, every stage with the IST time it was
// reached (each kept, never rewritten), the level that confirms it and the one where it fails, the nearest support
// and resistance, the higher timeframes and whether they agree, the evidence for (✓ / ✗ / – no data) and against,
// and its record beside chance once audited. A one-line row that opens on tap. Never a CALL or PUT signal.

import { useState } from "react";
import type { MissedItem } from "../../utils/missedMove/engine";
import { MISSED_AUDIT, missedCell } from "../../utils/missedMove/facts";
import { MOVE_STEP, MOVE_STEPS, moveLook, stampIst, verdictLabel, WHY_EXTENDED } from "./missedLook";
import { tfLabel } from "./radarLook";

function Tick({ label, ok }: { label: string; ok: boolean | null }) {
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${ok === null ? "bg-slate-100 text-slate-400" : ok ? "bg-emerald-100 text-emerald-800" : "bg-white/70 text-slate-400 line-through"}`}>{`${ok === null ? "–" : ok ? "✓" : "✗"} ${label}`}</span>;
}
const MTF_WORDS: Record<string, string> = { Aligned: "agrees with every higher timeframe", "Partially aligned": "agrees with the higher timeframes that have a trend", Countertrend: "against the higher timeframes (countertrend)", Conflicting: "higher timeframes disagree with each other", Unknown: "no higher-timeframe trend to compare" };

export function MissedMoveCard({ x, dec, now, defaultOpen = false }: { x: MissedItem; dec: number; now: number; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const look = moveLook(x);
  const n = (v: number | null) => (v === null ? "—" : `₹${v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);
  const up = x.dir === 1;
  const last = x.at[x.stage] ?? x.latest;
  const h = missedCell(`${x.family}|${x.sym}|${x.tf}`);
  const met = x.evidence.filter((e) => e.ok === true).length;
  return (
    <div className="rounded-2xl shadow-sm" style={{ background: look.bg, color: look.ink }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px]">
        <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-black text-white" style={{ background: look.chip }}>{tfLabel(x.tf)}</span>
        <span className="min-w-0 flex-1 truncate font-black">{`${MOVE_STEP[x.stage]} · ${x.label}`}</span>
        <span className="shrink-0 font-bold">{`${stampIst(last, now)} ${open ? "▴" : "▾"}`}</span>
      </button>
      {open && (
        <div className="space-y-1.5 px-3 pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-black text-white">{verdictLabel()}</span>
            <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{`Detector ${x.detector} · ${tfLabel(x.tf)} · ${up ? "bullish" : "bearish"}`}</span>
            <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{`${met} of ${x.evidence.length} checks met — not a probability`}</span>
          </div>
          <p className="text-[15px] font-black leading-tight">{`${x.label} — ${up ? "bullish" : "bearish"} structure`}</p>
          <div className="grid grid-cols-2 gap-1 text-[10.5px] font-bold">
            {MOVE_STEPS.map((st) => (
              <span key={st} className={`rounded-lg px-1.5 py-0.5 ${x.at[st] !== null ? "bg-white text-slate-900 shadow-sm" : "bg-white/40 opacity-60"}`}>{`${MOVE_STEP[st]}: ${x.at[st] !== null ? `${stampIst(x.at[st]!, now)} IST` : st === "WATCH" && x.at.EARLY !== null ? "no forming stage" : "not reached"}`}</span>
            ))}
          </div>
          {x.stage === "EXTENDED" && <p className="rounded-xl bg-slate-700 px-2 py-1 text-[11px] font-bold text-white">{`Do not chase: ${x.why ? WHY_EXTENDED[x.why] : "too far from its level"}.`}</p>}
          <p className="text-[11.5px] font-semibold leading-snug">{x.note}</p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11.5px]">
            <p>{`${up ? "Confirms above" : "Confirms below"} ${n(x.confirm)}`}</p>
            <p>{`${up ? "Fails below" : "Fails above"} ${n(x.invalidation)}`}</p>
            <p className="col-span-2">{x.refs.length ? `Mechanical reference levels ${up ? "above" : "below"} (next zones, else steps of the risk — not targets): ${x.refs.map(n).join(" · ")}` : "Reference levels: not enough structure to place them"}</p>
            {x.zone && <p className="col-span-2">{`${x.zone.strength.toLowerCase()} zone ${n(x.zone.lower)}–${n(x.zone.upper)} · tested ${x.zone.tests}×`}</p>}
            <p className="col-span-2">{`Nearest support ${n(x.support)} · nearest resistance ${n(x.resistance)} (${tfLabel(x.tf)})`}</p>
            <p className="col-span-2">{`Higher timeframes: ${x.higher.length ? x.higher.map((t) => `${tfLabel(t.tf)} ${t.trend}`).join(" · ") : "none above"} — ${MTF_WORDS[x.mtf] ?? x.mtf}`}</p>
            {x.conflict && <p className="col-span-2 font-bold text-amber-800">{x.conflict}</p>}
          </div>
          <div className="flex flex-wrap gap-1">
            {x.evidence.map((e) => (
              <Tick key={e.label} label={e.label} ok={e.ok} />
            ))}
          </div>
          {x.against.length > 0 && (
            <ul className="list-disc space-y-0.5 pl-4 text-[11px] font-semibold text-amber-900">
              {x.against.map((a) => (
                <li key={a}>{a}</li>
              ))}
            </ul>
          )}
          <p className="rounded-xl bg-slate-800 px-2 py-1 text-[11px] font-bold text-white">
            {h && h.n >= 30 ? `${MISSED_AUDIT.verdict} — 2023–26 (out-of-sample for this design, not a fresh holdout): ${h.n} readings of this detector on ${tfLabel(x.tf)}; ${h.hit ?? "—"}% went 1.5 ATR its way before 1 ATR against (chance ${h.chance ?? "—"}%). Average move after: +${h.mfe ?? "—"} / −${h.mae ?? "—"} ATR.` : MISSED_AUDIT.run ? `Only ${h?.n ?? 0} historical readings for this detector on ${tfLabel(x.tf)} — too few to judge.` : "Historical audit not run yet — no record to show."}
          </p>
          <p className="text-[10.5px] font-bold opacity-80">{`Latest completed ${tfLabel(x.tf)} candle ${stampIst(x.latest, now)} IST · finished candles only · an observation, not a signal`}</p>
        </div>
      )}
    </div>
  );
}
