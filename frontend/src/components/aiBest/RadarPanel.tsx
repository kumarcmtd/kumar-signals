// AI-BEST Opportunity Radar (layer A on top, layer B on tap): every opportunity with its lasting ID, stage and
// lifecycle (EARLY / DEVELOPING / CONFIRMED / EXTENDED / INVALIDATED / COMPLETED), its reasons and a strength
// ranking. Nothing is hidden: long sections open with "show all". Detection only -- no orders, no recorded
// signals, no BUY / SELL; the trader looks at the chart and decides.

import { useState } from "react";
import type { RadarView } from "../../utils/aiBestRadar/radar";
import { provisional, type TrackedOpp } from "../../utils/aiBestRadar/lifecycle";
import { AI_BEST_RADAR_FACTS } from "../../utils/aiBestRadar/factsRadar";
import { checkIcon, clock, px } from "./look";
import { RadarRow } from "./RadarRow";
import { HEADLINE_LOOK, STATUS_LOOK } from "./radarLook";

const TREND: Record<string, string> = { up: "⬆️ up", down: "⬇️ down", range: "↔️ range", unknown: "—" };
const SHOW = 8;

function Hero({ t, side }: { t: TrackedOpp | undefined; side: "CE" | "PE" }) {
  const head = <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">{side === "CE" ? "📈 Bullish (CE)" : "📉 Bearish (PE)"}</p>;
  if (!t)
    return (
      <div className="rounded-2xl bg-white/70 p-2.5 ring-1 ring-slate-200">
        {head}
        <p className="text-[12px] font-bold text-slate-500">Nothing {side === "CE" ? "bullish" : "bearish"} forming right now.</p>
      </div>
    );
  const it = t.item;
  return (
    <div className="rounded-2xl bg-white p-2.5 shadow-sm ring-1 ring-slate-200">
      {head}
      <p className={`mt-0.5 rounded-xl px-2 py-1 text-[12.5px] font-black leading-tight ${HEADLINE_LOOK[it.headline]}`}>{it.headline}</p>
      <p className="mt-1 text-[12px] font-black text-slate-900">{it.label}</p>
      <p className="text-[10.5px] font-semibold text-slate-500">
        <span className={`rounded-full px-1.5 py-0.5 text-[9.5px] font-black ${STATUS_LOOK[t.life]}`}>{t.life}</span> · {it.frames.map((f) => `${f}m`).join(" · ")} · strength {it.strength}
      </p>
      <p className="font-mono text-[9.5px] font-bold text-slate-500">
        {t.id} · seen {clock(t.firstSeen)} IST
      </p>
      <p className="mt-0.5 text-[10.5px] font-semibold leading-snug text-slate-600">{it.why[0]}</p>
      <p className="text-[10.5px] font-semibold text-slate-500">wrong beyond {px(t.invalidation)}</p>
    </div>
  );
}

function Section({ title, list, v, startOpen, note }: { title: string; list: TrackedOpp[]; v: RadarView; startOpen: boolean; note?: string }) {
  const [open, setOpen] = useState(startOpen);
  const [all, setAll] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  if (!list.length) return null;
  const shown = all ? list : list.slice(0, SHOW);
  return (
    <div className="mt-2">
      <button type="button" onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-1.5 text-left" aria-expanded={open}>
        <span className="text-[11.5px] font-black text-indigo-900">{title}</span>
        <span className="rounded-full bg-indigo-100 px-1.5 text-[10px] font-black text-indigo-800">{list.length}</span>
        <span className="ml-auto text-[11px] font-black text-indigo-700">{open ? "▴" : "▾"}</span>
      </button>
      {note && open && <p className="text-[10px] font-semibold text-slate-500">{note}</p>}
      {open && (
        <>
          <ul className="mt-1 space-y-1">
            {shown.map((t) => (
              <RadarRow key={t.id} t={t} m={v.manual[t.item.key]} price={v.price} open={sel === t.id} onToggle={() => setSel(sel === t.id ? null : t.id)} />
            ))}
          </ul>
          {list.length > SHOW && (
            <button type="button" onClick={() => setAll((a) => !a)} className="mt-1 w-full rounded-xl bg-indigo-50 py-1 text-[11px] font-black text-indigo-800">
              {all ? "Show fewer" : `Show all ${list.length}`}
            </button>
          )}
        </>
      )}
    </div>
  );
}

export function RadarPanel({ v, tracked }: { v: RadarView; tracked: TrackedOpp[] }) {
  const list = tracked.length || !v.atr5 ? tracked : provisional(v.items, v.sym, v.atr5, v.now);
  const ended = (t: TrackedOpp) => t.life === "INVALIDATED" || t.life === "COMPLETED";
  // Shown as live only while this scan still reports it (others are kept a while for their ID, not shown).
  const now = (t: TrackedOpp) => !ended(t) && t.lastSeen === v.now;
  const live = list.filter((t) => now(t) && t.life !== "EXTENDED" && !t.item.lowEvidence);
  const extended = list.filter((t) => now(t) && t.life === "EXTENDED" && !t.item.lowEvidence);
  const done = list.filter(ended);
  const low = list.filter((t) => now(t) && t.item.lowEvidence);
  const best = (side: "CE" | "PE") => live.find((t) => t.item.side === side);
  const n = (s: string) => live.filter((t) => t.life === s).length;
  const critical = v.rel.filter((r) => r.critical && r.ok !== true);
  const facts = AI_BEST_RADAR_FACTS.markets[v.sym];
  const c = v.catalyst;
  return (
    <section className="rounded-3xl bg-gradient-to-br from-cyan-500 via-indigo-500 to-fuchsia-500 p-[2px] shadow-xl">
      <div className="rounded-[22px] bg-gradient-to-b from-white to-indigo-50/60 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="text-[16px] font-black text-indigo-900">📡 Opportunity Radar</h2>
          <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-black text-indigo-800">detection only — you decide</span>
          <span className="ml-auto text-[10.5px] font-bold text-slate-500">{v.status === "LIVE" ? `${n("CONFIRMED")} confirmed · ${n("DEVELOPING")} developing · ${n("EARLY")} early` : v.status}</span>
        </div>
        {v.status !== "LIVE" && <p className="mt-2 rounded-2xl bg-white px-3 py-2 text-[12px] font-bold text-slate-600">{v.status === "MCX CLOSED" ? "MCX closed — the radar scans live 1-, 3-, 5- and 15-minute candles only." : "DATA UNAVAILABLE — no fresh MCX candles, so nothing is scanned."}</p>}
        {v.status === "LIVE" && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Hero t={best("CE")} side="CE" />
            <Hero t={best("PE")} side="PE" />
          </div>
        )}
        <Section title="Live opportunities" list={live} v={v} startOpen />
        <Section title="Extended — do not chase" list={extended} v={v} startOpen={false} />
        <Section title="Recent outcomes (last 90 min)" list={done} v={v} startOpen={false} note="INVALIDATED = price traded through the invalidation · COMPLETED = T2 reached after confirmation. In memory only — not a trade record." />
        <Section title="Low-evidence setups" list={low} v={v} startOpen={false} note="Setup families that did worse than random minutes on the 2023-24 training data — shown for completeness." />
        {v.status === "LIVE" && !list.length && <p className="mt-2 text-[11.5px] font-semibold text-slate-500">No setup forming on 1m / 3m / 5m / 15m right now.</p>}
        <div className="mt-2 space-y-0.5 text-[10.5px] font-semibold text-slate-600">
          <p>
            {checkIcon(critical.length === 0)} Data: {critical.length ? critical.map((r) => `${r.label} — ${r.detail}`).join("; ") : "fresh finished candles and chain"}
          </p>
          <p>🧭 Context only (never blocks): {v.context.map((x) => `${x.tf >= 60 ? `${x.tf / 60}h` : `${x.tf}m`} ${TREND[x.trend]}`).join(" · ")}</p>
          {c && (
            <p>
              {c.kind === "weather" ? "🌦️" : c.kind === "eia" ? "🛢️" : "📰"} Catalyst at {clock(c.at)} IST: {c.label}. Market since: {c.reactionAtr5 === null ? "reaction unknown" : `${c.reactionAtr5 > 0 ? "+" : ""}${c.reactionAtr5} ATR5 ${c.reactionAtr5 >= 0.5 ? "its way (reacting)" : c.reactionAtr5 <= -0.5 ? "against it (rejected)" : "(little reaction yet)"}`}. A catalyst never makes an opportunity by itself.
            </p>
          )}
          <p className="text-slate-500">EARLY = first sign · DEVELOPING = trigger fired, evidence missing · CONFIRMED = trigger + evidence · EXTENDED = do not chase · INVALIDATED / COMPLETED = how it ended. Strength ranks evidence; it is not a probability of winning.</p>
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
