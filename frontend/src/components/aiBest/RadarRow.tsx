// AI-BEST Radar: one opportunity in the list (ID, labels, stage, time, prices); tap for everything behind it.

import type { TrackedOpp } from "../../utils/aiBestRadar/lifecycle";
import type { ManualTrade } from "../../utils/aiBestRadar/manual";
import { clock, px } from "./look";
import { RadarDetail } from "./RadarDetail";
import { HEADLINE_LOOK, PHASE_LOOK, STATUS_HELP, STATUS_LOOK } from "./radarLook";

export function RadarRow({ t, m, price, open, onToggle }: { t: TrackedOpp; m: ManualTrade | undefined; price: number | null; open: boolean; onToggle: () => void }) {
  const it = t.item;
  const ended = t.life === "INVALIDATED" || t.life === "COMPLETED";
  return (
    <li className={`rounded-2xl border-l-4 bg-white p-2 shadow-sm ${it.side === "CE" ? "border-emerald-400" : "border-rose-400"} ${ended ? "opacity-80" : ""}`}>
      <button type="button" className="w-full text-left" onClick={onToggle} aria-expanded={open}>
        <div className="flex flex-wrap items-center gap-1">
          <span className="rounded-md bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-white">{t.id}</span>
          {!ended && <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-black ${HEADLINE_LOOK[it.headline]}`}>{it.headline}</span>}
          <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-black ${STATUS_LOOK[t.life]}`} title={STATUS_HELP[t.life]}>
            {t.life}
          </span>
          <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-bold ${PHASE_LOOK[it.phase]}`}>{it.phase}</span>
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
          seen {clock(t.firstSeen)} IST · trigger {px(it.triggerPrice)} · now {px(price)} · wrong beyond {px(t.invalidation)}
          {t.note ? ` · ${t.note}${ended ? ` at ${clock(t.lifeAt)}` : ""}` : ""}
        </p>
      </button>
      {open && <RadarDetail t={t} m={ended ? undefined : m} price={price} />}
    </li>
  );
}
