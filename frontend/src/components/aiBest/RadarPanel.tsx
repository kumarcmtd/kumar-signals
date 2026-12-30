// AI-BEST Radar: simple view shows only the top current CONFIRMED setup on each side. Full Analysis reveals all
// other lifecycle stages, evidence, prior-session warnings and the local paper observation log. Detection only:
// no orders, no BUY / SELL, and evidence strength is not a probability of winning.

import { useEffect, useState } from "react";
import type { RadarLifecycle } from "../../hooks/aiBest/useRadarLifecycle";
import type { RadarView } from "../../utils/aiBestRadar/radar";
import type { ManualTrade } from "../../utils/aiBestRadar/manual";
import { provisional, type TrackedOpp } from "../../utils/aiBestRadar/lifecycle";
import { istStamp, PAPER_KEEP_DAYS } from "../../utils/aiBestRadar/paper";
import { useBestPaper } from "../../store/aiBestPaperStore";
import { useAiBest } from "../../store/aiBestStore";
import { DEFAULT_LOT } from "../../utils/aiBest/engine";
import { AI_BEST_RADAR_FACTS } from "../../utils/aiBestRadar/factsRadar";
import { checkIcon, clock, px } from "./look";
import { RadarRow } from "./RadarRow";
import { HEADLINE_LOOK } from "./radarLook";
import { EXCLUDED_ROWS_LABEL } from "../../utils/aiBestV2/reliability";
import { topConfirmedBySide } from "../../utils/aiBestRadar/presentation";

const NEW_ID = "ID in a moment";
const TREND: Record<string, string> = { up: "⬆️ up", down: "⬇️ down", range: "↔️ range", unknown: "—" };
const SHOW = 8;

function Hero({
  t,
  side,
  m,
  price,
}: {
  t: TrackedOpp | undefined;
  side: "CE" | "PE";
  m: ManualTrade | undefined;
  price: number | null;
}) {
  const label = side === "CE" ? "📈 CALL (CE)" : "📉 PUT (PE)";
  const head = <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">Top confirmed setup · {label}</p>;
  if (!t)
    return (
      <div className="rounded-2xl bg-white/70 p-3 ring-1 ring-slate-200">
        {head}
        <p className="mt-1 text-[12px] font-bold text-slate-500">No confirmed {side === "CE" ? "CALL" : "PUT"} setup right now.</p>
      </div>
    );

  const it = t.item;
  const optionReady = !!m?.optionUsable && !!m.option;
  const premium = (v: number | null | undefined) => (v == null ? "—" : `₹${px(v)}`);
  return (
    <div className="rounded-2xl border border-indigo-100 bg-white p-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        {head}
        <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[9.5px] font-black text-amber-900">PAPER · WATCH ONLY</span>
      </div>
      <p className={`mt-1 rounded-xl px-2 py-1.5 text-[12px] font-black leading-tight ${HEADLINE_LOOK[it.headline]}`}>{it.headline}</p>
      <p className="mt-1 text-[12px] font-black text-slate-900">{it.label} · {it.frames.map((f) => `${f}m`).join(" / ")} timeframe</p>
      <p className="text-[10.5px] font-semibold leading-snug text-slate-600">Trigger condition: {it.trigger}</p>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <div className="rounded-xl bg-sky-50 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase text-slate-500">Trigger · future</p>
          <p className="text-[14px] font-black text-slate-900">{px(it.triggerPrice)}</p>
        </div>
        <div className="rounded-xl bg-indigo-50 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase text-slate-500">Current · future</p>
          <p className="text-[14px] font-black text-slate-900">{px(price)}</p>
        </div>
        <div className="rounded-xl bg-rose-50 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase text-slate-500">Stop / invalidation</p>
          <p className="text-[14px] font-black text-slate-900">{px(m?.stop.fut ?? t.invalidation)}</p>
        </div>
        <div className="rounded-xl bg-emerald-50 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase text-slate-500">Targets · future</p>
          <p className="text-[14px] font-black text-slate-900">{m ? `${px(m.t1.fut)} / ${px(m.t2.fut)}` : "—"}</p>
          <p className="text-[9px] text-slate-500">T1 / T2 reference levels</p>
        </div>
      </div>
      {m && m.restrictions.length > 0 && (
        <p className="mt-2 rounded-xl bg-rose-50 px-2 py-1.5 text-[10px] font-semibold text-rose-800">
          CHECK / BLOCK: {m.restrictions.slice(0, 2).join(" · ")}
        </p>
      )}
      <div className="mt-2 rounded-xl bg-gradient-to-r from-violet-50 to-cyan-50 p-2">
        {optionReady && m ? (
          <>
            <p className="text-[11px] font-black text-indigo-900">OPTION PAPER PLAN · {m.option!.label}</p>
            <p className="text-[9.5px] font-semibold text-slate-500">{m.option!.expiry} · bid ₹{premium(m.option!.bid)} / ask ₹{premium(m.option!.ask)}</p>
            <div className="mt-1 grid grid-cols-2 gap-1.5">
              <div className="rounded-lg bg-white px-2 py-1">
                <p className="text-[9px] font-bold text-slate-500">Entry estimate</p>
                <p className="text-[13px] font-black text-slate-900">{premium(m.entry.prem)}</p>
              </div>
              <div className="rounded-lg bg-white px-2 py-1">
                <p className="text-[9px] font-bold text-slate-500">Stop estimate</p>
                <p className="text-[13px] font-black text-rose-700">{premium(m.stop.prem)}</p>
              </div>
              <div className="rounded-lg bg-white px-2 py-1">
                <p className="text-[9px] font-bold text-slate-500">T1 estimate</p>
                <p className="text-[13px] font-black text-slate-900">{premium(m.t1.prem)}</p>
              </div>
              <div className="rounded-lg bg-white px-2 py-1">
                <p className="text-[9px] font-bold text-slate-500">T2 estimate</p>
                <p className="text-[13px] font-black text-emerald-700">{premium(m.t2.prem)}</p>
              </div>
            </div>
            <p className="mt-1 text-[9.5px] font-semibold text-slate-500">Projected option premiums from the live chain — estimates, not fills.</p>
          </>
        ) : (
          <>
            <p className="text-[11px] font-black text-amber-900">OPTION PLAN NOT READY</p>
            <p className="text-[10px] font-semibold text-amber-900">{m?.optionNote ?? "Waiting for a usable live option chain."}</p>
          </>
        )}
      </div>
    </div>
  );
}

function Section({ title, list, v, startOpen, note, pending, idless }: { title: string; list: TrackedOpp[]; v: RadarView; startOpen: boolean; note?: string; pending: boolean; idless?: Set<TrackedOpp> }) {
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
              <RadarRow key={t.id} t={t} m={v.manual[t.item.key]} price={v.price} open={sel === t.id} onToggle={() => setSel(sel === t.id ? null : t.id)} pending={idless?.has(t) ? NEW_ID : pending} />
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

/** The device's radar paper log: how many opportunities it holds and a CSV download (nothing is sent anywhere). */
function PaperLine() {
  const stored = useBestPaper((s) => s.stored);
  const since = useBestPaper((s) => s.since);
  const kept = useBestPaper((s) => s.kept);
  const csv = useBestPaper((s) => s.csv);
  const costs = useAiBest((s) => s.costs);
  const download = () =>
    void csv((s) => DEFAULT_LOT[s], costs).then((text) => {
      const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = `ai-best-radar-paper-${istStamp(Date.now()).slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1_000);
    });
  return (
    <p>
      📒 Paper log on this device: {stored} opportunit{stored === 1 ? "y" : "ies"}
      {since !== null ? ` since ${istStamp(since).slice(0, 10)}` : ""} (only the market on screen is followed) — the real CE / PE bid and ask when first shown, at confirmation, after 5 / 15 / 30 / 60 min and at the end; a moment this page did not catch is marked missed. Paper at quoted prices with your cost settings — not fills.{" "}
      {kept === false ? "This browser does not let the page keep it: it lasts only while the page is open. " : `Kept on this device for ${PAPER_KEEP_DAYS} days, not in the app backup. `}
      {stored > 0 && (
        <button type="button" onClick={download} className="font-black text-indigo-700 underline">
          Download CSV
        </button>
      )}
    </p>
  );
}

export function RadarPanel({ v, tracked, expanded = false }: { v: RadarView; tracked: RadarLifecycle; expanded?: boolean }) {
  const [showDetails, setShowDetails] = useState(expanded);
  useEffect(() => setShowDetails(expanded), [expanded]);
  // Until the session's tracking reaches now (the first minutes, or a rebuild after a reload), the current
  // detections are shown WITHOUT IDs or endings: an ID shown now could differ from the final one.
  const pending = v.status === "LIVE" && (tracked.building !== null || tracked.asOf === null);
  // While the newest minute's pass waits for the 5-minute feed (25-40 s after each 5-minute mark) the preview shows
  // that minute (display only); an opportunity new in it gets its ID from the pass.
  const pre = pending ? undefined : tracked.preview;
  const list = pending ? (v.atr5 ? provisional(v.items, v.sym, v.atr5, v.now) : []) : (pre?.list ?? tracked.list);
  const asOf = pending ? v.now : (pre?.asOf ?? tracked.asOf);
  const idless = new Set(pre ? list.filter((t) => pre.fresh.has(t.id)) : []);
  const ended = (t: TrackedOpp) => t.life === "INVALIDATED" || t.life === "COMPLETED";
  // Shown as live only while the latest tracking pass still reports it (others are kept a while for their ID).
  const now = (t: TrackedOpp) => !ended(t) && t.lastSeen === asOf;
  const today = list.filter((t) => !t.carried);
  const live = today.filter((t) => now(t) && t.life !== "EXTENDED" && !t.item.lowEvidence);
  const extended = today.filter((t) => now(t) && t.life === "EXTENDED" && !t.item.lowEvidence);
  const done = today.filter(ended);
  const low = today.filter((t) => now(t) && t.item.lowEvidence);
  const previous = list.filter((t) => t.carried && (ended(t) || now(t)));
  // Only the strongest current CONFIRMED, non-low-evidence setup from each side enters the simple top cards.
  const best = topConfirmedBySide(live);
  const n = (s: string) => live.filter((t) => t.life === s).length;
  const confirmedCount = live.filter((t) => t.life === "CONFIRMED").length;
  const critical = v.rel.filter((r) => r.critical && r.ok !== true);
  const facts = AI_BEST_RADAR_FACTS.markets[v.sym];
  const c = v.catalyst;
  const b = tracked.building;
  return (
    <section className="rounded-3xl bg-gradient-to-br from-cyan-500 via-indigo-500 to-fuchsia-500 p-[2px] shadow-xl">
      <div className="rounded-[22px] bg-gradient-to-b from-white to-indigo-50/60 p-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <h2 className="text-[16px] font-black text-indigo-900">📡 TOP CONFIRMED SETUPS</h2>
          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-black text-amber-900">PAPER · NOT VALIDATED</span>
          <span className="ml-auto text-[10.5px] font-bold text-slate-500">{v.status === "LIVE" ? (showDetails ? `${n("CONFIRMED")} confirmed · ${n("DEVELOPING")} developing · ${n("EARLY")} early` : `${confirmedCount} confirmed`) : v.status}</span>
        </div>
        {v.status !== "LIVE" && <p className="mt-2 rounded-2xl bg-white px-3 py-2 text-[12px] font-bold text-slate-600">{v.status === "MCX CLOSED" ? "MCX closed — the radar scans live 1-, 3-, 5- and 15-minute candles only." : v.status === "DATA INCOMPLETE" ? (v.rel.find((r) => r.label === EXCLUDED_ROWS_LABEL)?.detail ?? "DATA INCOMPLETE") : "DATA UNAVAILABLE — no fresh MCX candles, so nothing is scanned."}</p>}
        {pending && (
          <p className="mt-2 rounded-2xl bg-sky-50 px-3 py-2 text-[11px] font-bold text-sky-900">
            ⏳ {b ? `Rebuilding today's radar from the 09:00 open, so IDs and outcomes match an unbroken session — checked up to ${clock(b.at)} of ${clock(b.upTo)} IST (${Math.max(0, Math.min(100, Math.round(((b.at - b.open) / Math.max(1, b.upTo - b.open)) * 100)))}%).` : "Waiting for the first tracking pass."} Current detections are shown without IDs or outcomes until then.
          </p>
        )}
        {v.status === "LIVE" && (
          <div className="mt-2 grid grid-cols-1 gap-2">
            {(["CE", "PE"] as const).filter((side) => !!best[side]).map((side) => {
              const t = best[side]!;
              return <Hero key={side} t={t} side={side} m={v.manual[t.item.key]} price={v.price} />;
            })}
            {!best.CE && !best.PE && (
              <p className="rounded-2xl bg-white/80 px-3 py-3 text-center text-[11.5px] font-semibold text-slate-600">
                No confirmed setup right now. Early and developing ideas remain in Full Analysis.
              </p>
            )}
          </div>
        )}
        {v.status === "LIVE" && (
          <p className="mt-2 rounded-xl bg-amber-50 px-2.5 py-1.5 text-[10px] font-semibold leading-snug text-amber-900">
            AI-BEST is detection-only and not validated for profitable entries. Futures prices are reference levels; option premiums are estimates. No order is placed.
          </p>
        )}
        {showDetails && idless.size > 0 && (
          <p className="mt-2 text-[10.5px] font-semibold text-slate-500">
            ⏱️ {idless.size} new in the newest minute, shown without an ID: the tracking checks {idless.size === 1 ? "it" : "them"} again once the 5-minute candle has finished (about half a minute after each 5-minute mark), then gives an ID or drops {idless.size === 1 ? "it" : "them"}.
          </p>
        )}
        {!showDetails && v.status === "LIVE" && (
          <p className="mt-2 rounded-xl bg-white/80 px-2.5 py-2 text-[10.5px] font-semibold text-slate-500">
            Developing and early ideas are hidden from this simple view. Use “Expand details” above to inspect every setup, evidence and audit result.
          </p>
        )}
        {showDetails && (
          <>
        <Section title="Live opportunities" list={live} v={v} startOpen pending={pending} idless={idless} />
        <Section title="Extended — do not chase" list={extended} v={v} startOpen={false} pending={pending} idless={idless} />
        <Section title="Recent outcomes (last 90 min)" list={done} v={v} startOpen={false} pending={pending} idless={idless} note="INVALIDATED = price traded through the invalidation · COMPLETED = T2 reached after confirmation. Kept on this device for today's session only — not a trade record." />
        <Section title="Previous session — not new opportunities" list={previous} v={v} startOpen={false} pending={pending} idless={idless} note="Detected at or before today's 09:00 open (a 00:00 time is the previous evening's last 15-minute candle). Checked with its original level against every candle since it was detected: INVALIDATED once broken. Never a headline, never T1 / T2, no manual trading information." />
        <Section title="Low-evidence setups" list={low} v={v} startOpen={false} pending={pending} idless={idless} note="Setup families that did worse than random minutes on the 2023-24 training data — shown for completeness." />
        {v.status === "LIVE" && !list.length && <p className="mt-2 text-[11.5px] font-semibold text-slate-500">No setup forming on 1m / 3m / 5m / 15m right now.</p>}
        </>
        )}
        {showDetails && <div className="mt-2 space-y-0.5 text-[10.5px] font-semibold text-slate-600">
          <p>
            {checkIcon(critical.length === 0)} Data: {critical.length ? critical.map((r) => `${r.label} — ${r.detail}`).join("; ") : "fresh finished candles and chain"}
          </p>
          <p>🧭 Context only (never blocks): {v.context.map((x) => `${x.tf >= 60 ? `${x.tf / 60}h` : `${x.tf}m`} ${TREND[x.trend]}`).join(" · ")}</p>
          <PaperLine />
          {c && (
            <p>
              {c.kind === "weather" ? "🌦️" : c.kind === "eia" ? "🛢️" : "📰"} Catalyst at {clock(c.at)} IST: {c.label}. Market since: {c.reactionAtr5 === null ? "reaction unknown" : `${c.reactionAtr5 > 0 ? "+" : ""}${c.reactionAtr5} ATR5 ${c.reactionAtr5 >= 0.5 ? "its way (reacting)" : c.reactionAtr5 <= -0.5 ? "against it (rejected)" : "(little reaction yet)"}`}. A catalyst never makes an opportunity by itself.
            </p>
          )}
          <p className="text-slate-500">EARLY = first sign · DEVELOPING = trigger fired, evidence missing · CONFIRMED = trigger + evidence · EXTENDED = do not chase · INVALIDATED / COMPLETED = how it ended · PREVIOUS SESSION = detected before today's open, not new. Strength ranks evidence; it is not a probability of winning.</p>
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
        </div>}
      </div>
    </section>
  );
}
