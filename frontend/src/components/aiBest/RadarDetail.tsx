// AI-BEST Radar: everything behind one opportunity (layer A) and its manual trading information (layer B). A
// previous-session warning shows when it was detected and never gets T1 / T2 or manual trading information.

import { checkIcon, clock, dayTime, MARKET_NAME, px } from "./look";
import type { TrackedOpp } from "../../utils/aiBestRadar/lifecycle";
import type { ManualTrade } from "../../utils/aiBestRadar/manual";
import { RadarTrade } from "./RadarTrade";
import { STATUS_HELP } from "./radarLook";

const Box = ({ k, v, tint }: { k: string; v: string; tint: string }) => (
  <p className={`rounded-xl px-2 py-1 ${tint}`}>
    {k} <b className="block text-[12px] text-slate-900">{v}</b>
  </p>
);

export function RadarDetail({ t, m, price, pending = false }: { t: TrackedOpp; m: ManualTrade | undefined; price: number | null; pending?: boolean | string }) {
  const it = t.item;
  const ended = t.life === "INVALIDATED" || t.life === "COMPLETED";
  return (
    <div className="mt-1.5 space-y-1.5">
      <p className="rounded-xl bg-slate-50 px-2 py-1 text-[11px] font-bold text-slate-700">
        {pending ? (typeof pending === "string" ? pending : "ID after rebuild") : t.id} · {MARKET_NAME[t.id.startsWith("NG") ? "NATURALGAS" : "CRUDEOIL"]} · {it.side === "CE" ? "bullish (CE)" : "bearish (PE)"} · {it.label} · {t.carried ? `PREVIOUS SESSION — detected ${dayTime(it.detectedAt)} IST, before today's 09:00 open; not a new opportunity${ended ? ` · ${t.life}: ${STATUS_HELP[t.life]}` : ""}` : `${it.phase.toLowerCase()} · ${t.life}: ${STATUS_HELP[t.life]}`}
      </p>
      <div className="grid grid-cols-2 gap-1.5 text-[11px] font-semibold text-slate-700 sm:grid-cols-4">
        <Box tint="bg-sky-50" k="Trigger" v={px(it.triggerPrice)} />
        <Box tint="bg-indigo-50" k="Current price" v={px(price)} />
        <Box tint="bg-rose-50" k="Invalidation" v={px(t.invalidation)} />
        <Box tint="bg-violet-50" k="Level" v={it.level ? px(it.level.price) : "—"} />
        <Box tint="bg-amber-50" k={t.carried ? "Detected (IST)" : "First seen (IST)"} v={t.carried ? dayTime(it.detectedAt) : clock(t.firstSeen)} />
        <Box tint="bg-amber-50" k="Confirmed (IST)" v={t.carried ? "— previous session" : t.confirmedAt ? clock(t.confirmedAt) : "not yet"} />
        <Box tint="bg-teal-50" k="T1 · T2 (after confirmation)" v={t.carried ? "not tracked (previous session)" : t.t1 !== null && t.t2 !== null ? `${px(t.t1)} · ${px(t.t2)}` : "—"} />
        <Box tint="bg-slate-50" k="Timeframes" v={it.frames.map((f) => `${f}m`).join(" · ")} />
      </div>
      {t.note && <p className="text-[11px] font-bold text-slate-700">{`${ended ? (t.life === "COMPLETED" ? "✅" : "❌") : "📍"} ${t.note}${ended ? ` at ${clock(t.lifeAt)} IST` : ""}`}</p>}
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
          {it.lowEvidence && <p className="text-[10.5px] font-semibold text-slate-700">• this setup family did worse than random minutes on the 2023-24 training data</p>}
        </div>
      </div>
      <div className="rounded-xl bg-gradient-to-r from-violet-50 to-fuchsia-50 p-1.5">
        <p className="text-[10.5px] font-black text-violet-800">
          Strength {it.strength}/100 <span className="font-semibold text-slate-500">— a ranking of the evidence, not a probability of winning</span>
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
      {m && !t.carried ? <RadarTrade m={m} /> : <p className="text-[10.5px] font-semibold text-slate-500">{t.carried ? "Previous-session warning — no manual trading information." : ended ? "Ended — no manual trading information." : "Manual trading information appears while the detectors report it."}</p>}
    </div>
  );
}
