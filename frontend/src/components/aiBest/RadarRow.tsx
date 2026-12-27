// AI-BEST Radar: one opportunity in the list (ID, labels, stage, time, prices); tap for everything behind it.
// A previous-session warning says so (PREVIOUS SESSION, with the day and time it was detected) instead of a stage.

import type { TrackedOpp } from "../../utils/aiBestRadar/lifecycle";
import type { ManualTrade } from "../../utils/aiBestRadar/manual";
import { clock, dayTime, px } from "./look";
import { RadarDetail } from "./RadarDetail";
import { HEADLINE_LOOK, PHASE_LOOK, STATUS_HELP, STATUS_LOOK } from "./radarLook";

export const PREVIOUS_SESSION_HELP = "Detected at or before today's 09:00 open — a previous-session warning, not a new opportunity";

export function RadarRow({ t, m, price, open, onToggle, pending = false }: { t: TrackedOpp; m: ManualTrade | undefined; price: number | null; open: boolean; onToggle: () => void; pending?: boolean | string }) {
  const it = t.item;
  const ended = t.life === "INVALIDATED" || t.life === "COMPLETED";
  return (
    <li className={`rounded-2xl border-l-4 bg-white p-2 shadow-sm ${it.side === "CE" ? "border-emerald-400" : "border-rose-400"} ${ended || t.carried ? "opacity-80" : ""}`}>
      <button type="button" className="w-full text-left" onClick={onToggle} aria-expanded={open}>
        <div className="flex flex-wrap items-center gap-1">
          <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-white">{pending ? (typeof pending === "string" ? pending : "ID after rebuild") : t.id}</span>
          {t.carried && (
            <span className="rounded-full bg-slate-200 px-2 py-0.5 text-[9.5px] font-black text-slate-700" title={PREVIOUS_SESSION_HELP}>
              PREVIOUS SESSION
            </span>
          )}
          {!ended && !t.carried && <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-black ${HEADLINE_LOOK[it.headline]}`}>{it.headline}</span>}
          {(ended || !t.carried) && (
            <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-black ${STATUS_LOOK[t.life]}`} title={STATUS_HELP[t.life]}>
              {t.life}
            </span>
          )}
          {!t.carried && <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-bold ${PHASE_LOOK[it.phase]}`}>{it.phase}</span>}
          {it.lowEvidence && <span className="rounded-full bg-slate-100 px-1.5 py-0.5 text-[9.5px] font-bold text-slate-500">LOW EVIDENCE</span>}
        </div>
        <div className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
          <span className="text-[12px] font-black text-slate-800">
            {it.side === "CE" ? "📈 CE" : "📉 PE"} · {it.label}
          </span>
          <span className="ml-auto text-[10px] font-bold text-slate-500">
            {it.frames.map((f) => `${f}m`).join("·")} · strength {it.strength} {open ? "▴" : "▾"}
          </span>
        </div>
        <p className="text-[10.5px] font-semibold text-slate-500">
          {t.carried ? `detected ${dayTime(it.detectedAt)} IST (previous session)` : `seen ${clock(t.firstSeen)} IST`} · trigger {px(it.triggerPrice)} · now {px(price)} · wrong beyond {px(t.invalidation)}
          {t.note ? ` · ${t.note}${ended ? ` at ${clock(t.lifeAt)}` : ""}` : ""}
        </p>
      </button>
      {open && <RadarDetail t={t} m={ended || t.carried ? undefined : m} price={price} pending={pending} />}
    </li>
  );
}
