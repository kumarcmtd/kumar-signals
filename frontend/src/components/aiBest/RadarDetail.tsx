// AI-BEST Radar: everything behind one opportunity (layer A) and its manual trading information (layer B).

import { checkIcon, clock, px } from "./look";
import type { RadarItem } from "../../utils/aiBestRadar/kit";
import type { ManualTrade } from "../../utils/aiBestRadar/manual";
import { RadarTrade } from "./RadarTrade";

export function RadarDetail({ it, m }: { it: RadarItem; m: ManualTrade | undefined }) {
  return (
    <div className="mt-1.5 space-y-1.5">
      <div className="grid grid-cols-2 gap-1.5 text-[11px] font-semibold text-slate-700 sm:grid-cols-4">
        <p className="rounded-xl bg-sky-50 px-2 py-1">
          Trigger <b className="block text-[12px] text-slate-900">{px(it.triggerPrice)}</b>
        </p>
        <p className="rounded-xl bg-rose-50 px-2 py-1">
          Invalidation <b className="block text-[12px] text-slate-900">{px(it.invalidation)}</b>
        </p>
        <p className="rounded-xl bg-violet-50 px-2 py-1">
          Level <b className="block text-[12px] text-slate-900">{it.level ? px(it.level.price) : "—"}</b>
        </p>
        <p className="rounded-xl bg-amber-50 px-2 py-1">
          Seen <b className="block text-[12px] text-slate-900">{`${clock(it.detectedAt)}${it.confirmedAt ? ` · ✔ ${clock(it.confirmedAt)}` : ""}`}</b>
        </p>
      </div>
      <p className="text-[11px] font-semibold text-slate-600">Trigger: {it.trigger}</p>
      {it.level && <p className="text-[11px] font-semibold text-slate-600">Level: {it.level.label}</p>}
      <div className="grid gap-1.5 sm:grid-cols-2">
        <div className="rounded-xl bg-emerald-50 p-1.5">
          <p className="text-[10.5px] font-black text-emerald-800">Evidence</p>
          {it.evidence.map((e) => (
            <p key={e.label} className="text-[10.5px] font-semibold text-slate-700">
              {checkIcon(e.ok)} {e.label}
            </p>
          ))}
        </div>
        <div className="rounded-xl bg-rose-50 p-1.5">
          <p className="text-[10.5px] font-black text-rose-800">Why it could fail</p>
          {it.risks.map((r) => (
            <p key={r} className="text-[10.5px] font-semibold text-slate-700">
              • {r}
            </p>
          ))}
        </div>
      </div>
      <div className="rounded-xl bg-gradient-to-r from-violet-50 to-fuchsia-50 p-1.5">
        <p className="text-[10.5px] font-black text-violet-800">
          Strength {it.strength}/100 <span className="font-semibold text-slate-500">— a ranking of the evidence, not a probability</span>
        </p>
        {it.parts.map((p) => (
          <div key={p.key} className="flex items-center gap-2 text-[10px] font-bold text-slate-700" title={p.why}>
            <span className="w-32 shrink-0">{p.label}</span>
            <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white">
              <span className="block h-full rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500" style={{ width: `${p.value}%` }} />
            </span>
            <span className="w-7 shrink-0 text-right">{p.value}</span>
          </div>
        ))}
      </div>
      {m ? <RadarTrade m={m} /> : <p className="text-[10.5px] font-semibold text-slate-500">Manual trading information is worked out for the top 12 opportunities.</p>}
    </div>
  );
}
