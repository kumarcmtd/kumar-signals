// One base-engine reading, NOT VALIDATED – OBSERVATION ONLY: the structure, its stage (Watch → Early evidence →
// Confirmed structure, or Already moved), the zone, the level that confirms it and the one where it fails, the
// reference levels beyond, the evidence (✓ / ✗ / – unavailable), when it was first seen (IST) and its record on
// untouched years beside chance. A one-line row that opens on tap. Never a CALL or PUT signal.

import { useState } from "react";
import type { BaseItem } from "../../utils/base/engine";
import { BASE_LABEL } from "../../utils/base/kit";
import { BASE_AUDIT } from "../../utils/base/baseFacts";
import { BASE_STEP, BASE_STEPS, baseLook, NOT_VALIDATED, WHY_EXT } from "./baseLook";
import { istTime, tfLabel } from "./radarLook";

function Tick({ label, ok }: { label: string; ok: boolean | null }) {
  return <span className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${ok === null ? "bg-slate-100 text-slate-400" : ok ? "bg-emerald-100 text-emerald-800" : "bg-white/70 text-slate-400 line-through"}`}>{`${ok === null ? "–" : ok ? "✓" : "✗"} ${label}`}</span>;
}

const IST_MS = 5.5 * 3600_000;
/** HH:MM IST, with the date when it is not today (a 4-hour reading can be from an earlier session). */
function stamp(ms: number, now: number): string {
  const day = (t: number) => Math.floor((t + IST_MS) / 86_400_000);
  if (day(ms) === day(now)) return istTime(ms);
  return `${new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}, ${istTime(ms)}`;
}

export function BaseCard({ x, dec, now, defaultOpen = false }: { x: BaseItem; dec: number; now: number; defaultOpen?: boolean }) {
  const [open, setOpen] = useState(defaultOpen);
  const look = baseLook(x);
  const n = (v: number | null) => (v === null ? "—" : `₹${v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);
  const up = x.dir === 1;
  const h = x.history;
  const when = x.stage === "WATCH" ? `Watching since ${x.seenBefore ? "before " : ""}${stamp(x.seenAt, now)} IST` : `${BASE_STEP[x.stage]} at ${stamp(x.seenAt, now)} IST`;
  return (
    <div className="rounded-2xl shadow-sm" style={{ background: look.bg, color: look.ink }}>
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-[11px]">
        <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-black text-white" style={{ background: look.chip }}>{tfLabel(x.tf)}</span>
        <span className="min-w-0 flex-1 truncate font-black">{`${BASE_STEP[x.stage]} · ${BASE_LABEL[x.family]}`}</span>
        <span className="shrink-0 font-bold">{`${stamp(x.seenAt, now)} ${open ? "▴" : "▾"}`}</span>
      </button>
      {open && (
        <div className="space-y-1.5 px-3 pb-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-slate-800 px-2 py-0.5 text-[10px] font-black text-white">{NOT_VALIDATED}</span>
            {x.grade && <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{`${x.grade.grade} zone`}</span>}
            {x.rank !== null && <span className="rounded-full bg-white/80 px-2 py-0.5 text-[10.5px] font-black">{`Evidence rank ${x.rank}/100 — not a probability`}</span>}
          </div>
          <p className="text-[15px] font-black leading-tight">{`${BASE_LABEL[x.family]} — ${up ? "bullish" : "bearish"} structure`}</p>
          <div className="flex flex-wrap items-center gap-1 text-[10.5px] font-bold">
            {BASE_STEPS.map((st, i) => (
              <span key={st} className={`rounded-full px-1.5 py-0.5 ${x.stage === st || (x.stage === "EXTENDED" && st === "CONFIRMED") ? "bg-white text-slate-900 shadow-sm" : "bg-white/40 opacity-60"}`}>{`${i ? "→ " : ""}${BASE_STEP[st]}`}</span>
            ))}
            {x.stage === "EXTENDED" && <span className="rounded-full bg-slate-700 px-1.5 py-0.5 text-white">{`Do not chase: ${x.why ? WHY_EXT[x.why] : "too far from its level"}`}</span>}
          </div>
          <p className="text-[11.5px] font-semibold leading-snug">{x.note}</p>
          <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11.5px]">
            <p>{`${up ? "Confirms above" : "Confirms below"} ${n(x.confirm)}`}</p>
            <p>{`${up ? "Fails below" : "Fails above"} ${n(x.invalidation)}`}</p>
            <p className="col-span-2">{x.refs ? `Reference levels ${up ? "above" : "below"}: ${x.refs.map(n).join(" · ")}` : "Reference levels: not enough structure to place them"}</p>
            {x.zone && <p className="col-span-2">{`Zone ${n(x.zone.lower)}–${n(x.zone.upper)} · tested ${x.zone.tests}×`}</p>}
            <p className="col-span-2">{x.spaceAtr === null ? `No opposing level in view ${up ? "above" : "below"}` : `Room to the next ${up ? "resistance" : "support"}: ${x.spaceAtr} ATR`}</p>
            <p className="col-span-2">{`Higher timeframes: ${x.higher.length ? x.higher.map((t) => `${tfLabel(t.tf)} ${t.trend}`).join(" · ") : "none above"} (${x.mtf})`}</p>
            {x.conflict && <p className="col-span-2 font-bold text-amber-800">{x.conflict}</p>}
          </div>
          <div className="flex flex-wrap gap-1">
            {x.evidence.map((e) => (
              <Tick key={e.label} label={e.label} ok={e.ok} />
            ))}
          </div>
          <p className="rounded-xl bg-slate-800 px-2 py-1 text-[11px] font-bold text-white">
            {h && h.n >= 30 ? `${BASE_AUDIT.verdict} — on untouched 2023–26 this detector on ${tfLabel(x.tf)} gave ${h.n} readings; ${h.hit ?? "—"}% went 1.5 ATR its way before 1 ATR against (chance ${h.chance ?? "—"}%). Average move after: +${h.mfe ?? "—"} / −${h.mae ?? "—"} ATR.` : `${BASE_AUDIT.verdict} — ${BASE_AUDIT.run ? `only ${h?.n ?? 0} readings on untouched 2023–26 for this detector on ${tfLabel(x.tf)}: too few to judge.` : "historical audit not run yet."}`}
          </p>
          <p className="text-[10.5px] font-bold opacity-80">{`${when} · finished candles only`}</p>
        </div>
      )}
    </div>
  );
}
