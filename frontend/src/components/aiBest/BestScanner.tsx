// AI-BEST fast scanner: every setup forming now on 1m / 3m / 5m (both sides), most advanced first, with its exact
// trigger, where it is wrong and the evidence for and against.

import type { BestView } from "../../utils/aiBest/engine";
import { staleText, type Freshness } from "../../utils/aiBest/freshness";
import { SETUP_LABEL } from "../../utils/aiBest/kit";
import { checkIcon, clock, px, sideLook } from "./look";

const STAGE: Record<string, string> = { TRIGGERED: "bg-gradient-to-r from-emerald-500 to-teal-500 text-white", WATCH: "bg-gradient-to-r from-amber-300 to-orange-400 text-amber-950", EXTENDED: "bg-slate-200 text-slate-600" };

/** stale = MCX open but the newest 1-minute candle is old: the setups are labelled as history, not "now". */
export function BestScanner({ v, stale = null }: { v: BestView; stale?: Freshness | null }) {
  const note = stale && <p className="rounded-2xl bg-amber-100 px-2 py-1 text-[11px] font-black text-amber-950">⚠️ STALE — {staleText(stale)}. Setups below are from then, not now.</p>;
  if (!v.setups.length)
    return (
      <>
        {note}
        <p className="text-[11.5px] font-semibold text-slate-500">{stale ? "No setup in the last candles received." : "Nothing forming on 1m / 3m / 5m right now."}</p>
      </>
    );
  return (
    <>
      {note}
      <ul className="space-y-1.5">
      {v.setups.slice(0, 10).map((s) => (
        <li key={`${s.id}-${s.side}-${s.tf}`} className={`rounded-2xl border-l-4 p-2 ${s.side === "CE" ? "border-emerald-400 bg-emerald-50/50" : "border-rose-400 bg-rose-50/50"}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-black shadow-sm ${STAGE[s.stage]}`}>{s.stage}</span>
            <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-black ${sideLook(s.side)}`}>{s.side}</span>
            <span className="text-[12px] font-black text-slate-800">
              {SETUP_LABEL[s.id]} · {s.tf}m
            </span>
            <span className="ml-auto text-[10.5px] font-semibold text-slate-500">{s.triggerAt ? `triggered ${clock(s.triggerAt)}` : s.watchAt ? `watching since ${clock(s.watchAt)}` : ""}</span>
          </div>
          <p className="mt-0.5 text-[11px] font-semibold text-slate-600">
            {s.trigger} · wrong beyond {px(s.invalidation)}
            {s.relVol !== null ? ` · volume ${s.relVol}× normal` : " · volume unavailable"}
          </p>
          <p className="mt-0.5 text-[10.5px] font-semibold text-slate-500">{s.evidence.map((e) => `${checkIcon(e.ok)} ${e.label}`).join("  ")}</p>
        </li>
      ))}
      </ul>
    </>
  );
}
