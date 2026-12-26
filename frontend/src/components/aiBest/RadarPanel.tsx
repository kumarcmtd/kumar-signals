// AI-BEST Opportunity Radar (layer A on top, layer B on tap): every meaningful developing opportunity, bullish
// and bearish, with its stage, its reason and a strength ranking. Detection only -- no orders, no recorded
// signals, no BUY / SELL; the trader looks at the chart and decides.

import { useState } from "react";
import type { RadarItem } from "../../utils/aiBestRadar/kit";
import type { RadarView } from "../../utils/aiBestRadar/radar";
import { AI_BEST_RADAR_FACTS } from "../../utils/aiBestRadar/factsRadar";
import { checkIcon, px } from "./look";
import { RadarDetail } from "./RadarDetail";
import { HEADLINE_LOOK, STATUS_HELP, STATUS_LOOK } from "./radarLook";

const TREND: Record<string, string> = { up: "⬆️ up", down: "⬇️ down", range: "↔️ range", unknown: "—" };

function Hero({ it, side }: { it: RadarItem | undefined; side: "CE" | "PE" }) {
  if (!it)
    return (
      <div className="rounded-2xl bg-white/70 p-2.5 ring-1 ring-slate-200">
        <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">{side === "CE" ? "📈 Bullish (CE)" : "📉 Bearish (PE)"}</p>
        <p className="text-[12px] font-bold text-slate-500">Nothing {side === "CE" ? "bullish" : "bearish"} forming right now.</p>
      </div>
    );
  return (
    <div className="rounded-2xl bg-white p-2.5 shadow-sm ring-1 ring-slate-200">
      <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">{side === "CE" ? "📈 Bullish (CE)" : "📉 Bearish (PE)"}</p>
      <p className={`mt-0.5 rounded-xl px-2 py-1 text-[12.5px] font-black leading-tight ${HEADLINE_LOOK[it.headline]}`}>{it.headline}</p>
      <p className="mt-1 text-[12px] font-black text-slate-900">{it.label}</p>
      <p className="text-[10.5px] font-semibold text-slate-500">
        <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-black ${STATUS_LOOK[it.status]}`}>{it.status}</span> · {it.frames.map((t) => `${t}m`).join(" · ")} · strength {it.strength}
      </p>
      <p className="mt-0.5 text-[10.5px] font-semibold leading-snug text-slate-600">{it.why[0]}</p>
      <p className="text-[10.5px] font-semibold text-slate-500">wrong beyond {px(it.invalidation)}</p>
    </div>
  );
}

export function RadarPanel({ v }: { v: RadarView }) {
  const [open, setOpen] = useState<string | null>(null);
  const live = v.items.filter((i) => i.status !== "EXTENDED");
  const best = (side: "CE" | "PE") => live.find((i) => i.side === side) ?? v.items.find((i) => i.side === side);
  const n = (s: string) => v.items.filter((i) => i.status === s).length;
  const critical = v.rel.filter((r) => r.critical && r.ok !== true);
  const facts = AI_BEST_RADAR_FACTS.markets[v.sym];
  return (
    <section className="rounded-3xl bg-gradient-to-br from-cyan-500 via-indigo-500 to-fuchsia-500 p-[2px] shadow-xl">
      <div className="rounded-[22px] bg-gradient-to-b from-white to-indigo-50/60 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="text-[16px] font-black text-indigo-900">📡 Opportunity Radar</h2>
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-black text-indigo-800">detection only — you decide</span>
          <span className="ml-auto text-[10.5px] font-bold text-slate-500">{v.status === "LIVE" ? `${n("CONFIRMED")} confirmed · ${n("DEVELOPING")} developing · ${n("EARLY")} early` : v.status}</span>
        </div>
        {v.status !== "LIVE" ? (
          <p className="mt-2 rounded-2xl bg-white px-3 py-2 text-[12px] font-bold text-slate-600">{v.status === "MCX CLOSED" ? "MCX closed — the radar scans live 1-, 3- and 5-minute candles only." : "DATA UNAVAILABLE — no fresh MCX candles, so nothing is scanned."}</p>
        ) : (
          <>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <Hero it={best("CE")} side="CE" />
              <Hero it={best("PE")} side="PE" />
            </div>
            <ul className="mt-2 space-y-1">
              {v.items.slice(0, 12).map((it) => (
                <li key={it.key} className={`rounded-2xl border-l-4 bg-white p-2 shadow-sm ${it.side === "CE" ? "border-emerald-400" : "border-rose-400"}`}>
                  <button type="button" className="flex w-full flex-wrap items-center gap-1.5 text-left" onClick={() => setOpen(open === it.key ? null : it.key)} aria-expanded={open === it.key}>
                    <span className={`rounded-full px-2 py-0.5 text-[9.5px] font-black ${HEADLINE_LOOK[it.headline]}`}>{it.headline}</span>
                    <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-black ${STATUS_LOOK[it.status]}`} title={STATUS_HELP[it.status]}>
                      {it.status}
                    </span>
                    <span className="text-[11.5px] font-black text-slate-800">
                      {it.side} · {it.label}
                    </span>
                    <span className="ml-auto text-[10px] font-bold text-slate-500">
                      {it.frames.map((t) => `${t}m`).join("·")} · {it.strength} {open === it.key ? "▴" : "▾"}
                    </span>
                  </button>
                  {open === it.key && <RadarDetail it={it} m={v.manual[it.key]} />}
                </li>
              ))}
            </ul>
            {!v.items.length && <p className="mt-2 text-[11.5px] font-semibold text-slate-500">No setup forming on 1m / 3m / 5m right now.</p>}
          </>
        )}
        <div className="mt-2 space-y-0.5 text-[10.5px] font-semibold text-slate-600">
          <p>
            {checkIcon(critical.length === 0)} Data: {critical.length ? critical.map((r) => `${r.label} — ${r.detail}`).join("; ") : "fresh finished candles and chain"}
          </p>
          <p>🧭 Context only (never blocks): {v.context.map((c) => `${c.tf >= 60 ? `${c.tf / 60}h` : `${c.tf}m`} ${TREND[c.trend]}`).join(" · ")}</p>
          {v.catalyst && (
            <p>
              {v.catalyst.kind === "weather" ? "🌦️" : v.catalyst.kind === "eia" ? "🛢️" : "📰"} Catalyst (needs a price reaction to count): {v.catalyst.label}
            </p>
          )}
          <p className="text-slate-500">Status: EARLY = first sign · DEVELOPING = trigger fired, evidence missing · CONFIRMED = trigger + evidence · EXTENDED = do not chase. Strength ranks evidence; it is not a probability.</p>
          {AI_BEST_RADAR_FACTS.audited ? (
            <div className="rounded-xl bg-amber-50 p-1.5">
              <p className="font-black text-amber-900">🔬 Measured on past data ({AI_BEST_RADAR_FACTS.period}; run {AI_BEST_RADAR_FACTS.run})</p>
              {facts.lines.map((l) => (
                <p key={l}>• {l}</p>
              ))}
            </div>
          ) : (
            <p className="text-slate-500">🔬 Historical radar audit: not finished yet.</p>
          )}
        </div>
      </div>
    </section>
  );
}
