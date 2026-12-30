// AI-BEST V1 signal card. Bright CE/PE styling follows the visual language of the Ai20-20 call cards.
// Values and labels remain paper/modelled where applicable; this component does not create live orders.

import type { BestView } from "../../utils/aiBest/engine";
import { AI_BEST_FACTS } from "../../utils/aiBest/facts";
import { staleText, type Freshness } from "../../utils/aiBest/freshness";
import { SETUP_LABEL } from "../../utils/aiBest/kit";
import { checkIcon, clock, px, rs, shownHeadline, VERDICT_LOOK } from "./look";
import type { TargetProbability } from "../../utils/aiBest/probability";

function Row({ k, v, sub, tint }: { k: string; v: string; sub?: string; tint: string }) {
  return (
    <div className={`rounded-2xl border px-3 py-2.5 shadow-sm ${tint}`}>
      <p className="text-[9.5px] font-black uppercase tracking-[0.12em] text-slate-500">{k}</p>
      <p className="mt-0.5 text-[17px] font-black leading-tight text-slate-950">{v}</p>
      {sub && <p className="mt-1 text-[10px] font-semibold leading-snug text-slate-500">{sub}</p>}
    </div>
  );
}

function PriceScale({ stop, entry, t1, target }: { stop: number; entry: number; t1: number; target: number }) {
  const values = [stop, entry, t1, target];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const place = (value: number) => `${Math.max(0, Math.min(100, ((value - min) / (max - min || 1)) * 100))}%`;
  const marks = [
    { label: "SL", value: stop, color: "#E11D48", tag: "bg-rose-600" },
    { label: "ENTRY", value: entry, color: "#2563EB", tag: "bg-blue-600" },
    { label: "T1", value: t1, color: "#0D9488", tag: "bg-teal-600" },
    { label: "TARGET", value: target, color: "#059669", tag: "bg-emerald-600" }
  ];
  return (
    <div className="rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white p-3 shadow-sm">
      <div className="flex items-center justify-between gap-2">
        <p className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-600">Premium price ladder</p>
        <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[9px] font-black text-indigo-800">PAPER PLAN</span>
      </div>
      <div className="relative mx-2 mt-4 h-[58px]">
        <div className="absolute left-0 right-0 top-[24px] h-3 rounded-full bg-gradient-to-r from-rose-500 via-amber-300 to-emerald-500 shadow-inner" />
        {marks.map((mark) => (
          <div key={mark.label} className="absolute top-0 -translate-x-1/2" style={{ left: place(mark.value) }}>
            <span className={`block whitespace-nowrap rounded-md px-1 py-0.5 text-[8px] font-black text-white shadow ${mark.tag}`}>{mark.label}</span>
            <span className="mx-auto mt-1 block h-3.5 w-3.5 rounded-full border-[3px] border-white shadow-md" style={{ background: mark.color }} />
            <span className="mt-1 block -translate-x-1/4 whitespace-nowrap text-[8px] font-black text-slate-700">₹{px(mark.value)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

/** stale = MCX open but the newest 1-minute candle is old: an old setup is labelled STALE and its plan is hidden. */
export function BestSignal({ v, stale = null, expanded = false, targetProbability = null }: { v: BestView; stale?: Freshness | null; expanded?: boolean; targetProbability?: TargetProbability | null }) {
  const look = VERDICT_LOOK[v.verdict];
  const d = v.decision;
  const opt = v.option?.chosen ?? null;
  const p = d?.plan ?? null;
  const facts = AI_BEST_FACTS.markets[v.sym];
  const side = d?.setup.side ?? null;
  const sideName = side === "CE" ? "CALL · CE" : side === "PE" ? "PUT · PE" : "NO OPTION SIDE";
  const banner = side === "CE"
    ? "linear-gradient(120deg,#047857 0%,#059669 48%,#0D9488 100%)"
    : side === "PE"
      ? "linear-gradient(120deg,#BE123C 0%,#E11D48 52%,#DB2777 100%)"
      : v.verdict === "WATCH"
        ? "linear-gradient(120deg,#B45309 0%,#D97706 55%,#F59E0B 100%)"
        : "linear-gradient(120deg,#334155 0%,#475569 55%,#64748B 100%)";
  const marketName = v.sym === "CRUDEOIL" ? "CRUDE OIL · MCX" : "NATURAL GAS · MCX";
  return (
    <section className="overflow-hidden rounded-[28px] border-2 border-slate-200 bg-white shadow-xl">
      <div className="h-1.5 bg-gradient-to-r from-cyan-400 via-blue-500 to-violet-500" />
      <div className="p-3">
        <div className="overflow-hidden rounded-[22px] text-white shadow-lg" style={{ background: banner }}>
          <div className="flex items-start justify-between gap-2 p-3.5">
            <div className="min-w-0">
              <p className="text-[9.5px] font-black uppercase tracking-[0.16em] text-white/80">{marketName} · AI-BEST V1</p>
              <h2 className="mt-1 text-[20px] font-black leading-tight tracking-tight">{shownHeadline(v.headline, facts.validated)}</h2>
              {d && <p className="mt-1.5 text-[11px] font-bold text-white/90">{SETUP_LABEL[d.setup.id]} · {d.setup.tf}-minute · {d.setup.stage.toLowerCase()}</p>}
            </div>
            <span className="shrink-0 rounded-full border border-white/30 bg-white/20 px-2.5 py-1.5 text-[9.5px] font-black shadow-sm backdrop-blur">
              {v.verdict === "TRIGGERED" && !facts.validated ? "TRIGGERED · PAPER" : look.label}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 border-t border-white/20 bg-black/10 px-3.5 py-2">
            <span className="rounded-full bg-white px-2.5 py-1 text-[10px] font-black" style={{ color: side === "CE" ? "#047857" : side === "PE" ? "#BE123C" : "#334155" }}>
              {side === "CE" ? "📈" : side === "PE" ? "📉" : "⏸️"} {sideName}
            </span>
            <span className="text-[10px] font-bold text-white/90">{d ? `Trigger: ${d.setup.trigger}` : "Waiting for a confirmed setup"}</span>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] font-black uppercase tracking-[0.15em] text-blue-800">🎯 Option setup & risk levels</p>
          <span className={`rounded-full px-2.5 py-1 text-[9.5px] font-black ${facts.validated ? "bg-emerald-100 text-emerald-800" : "bg-orange-100 text-orange-900"}`}>
            {facts.validated ? "BACKTEST · PAPER / MODELLED" : "PAPER ONLY · NOT VALIDATED"}
          </span>
        </div>

        {!facts.validated && <p className="mt-2 rounded-2xl border border-amber-300 bg-gradient-to-r from-amber-100 via-yellow-50 to-orange-100 px-3 py-2 text-[11px] font-bold leading-snug text-amber-950">⚠ Backtest has not proved a profitable edge. Treat this as a paper-analysis setup, not a live recommendation.</p>}
        {expanded && !facts.validated && <p className="mt-1 text-[10px] font-semibold text-slate-500">{facts.short}</p>}
        {stale && (
          <div className="mt-2 rounded-2xl border-2 border-amber-300 bg-gradient-to-r from-amber-100 to-yellow-50 px-3 py-2">
            <p className="text-[12px] font-black text-amber-950">⚠️ {d ? "STALE — NOT A LIVE OPPORTUNITY" : "STALE DATA — NO LIVE SIGNAL POSSIBLE"}</p>
            <p className="mt-1 text-[10px] font-bold text-amber-900">Last reading (old) · {side === "CE" ? "STALE · was 📈 CALL (CE)" : side === "PE" ? "STALE · was 📉 PUT (PE)" : "STALE · previous setup"}</p>
            <p className="mt-0.5 text-[10.5px] font-semibold leading-snug text-amber-900">{staleText(stale).replace(/^l/, "L")}.{d ? " This setup is historical; its trade plan is hidden." : ""}</p>
          </div>
        )}

        {d && (
          <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[11px] font-semibold leading-relaxed text-slate-700">
            Option idea is invalidated if the underlying reference price {side === "CE" ? "falls below" : "rises above"} <b className="text-slate-950">{px(d.setup.invalidation)}</b>. This is a reference condition only—not a futures trade.
          </p>
        )}

        {v.verdict !== "CLOSED" && opt && p && d && !stale && (
          <>
            <div className="mt-3 rounded-2xl border border-indigo-100 bg-gradient-to-r from-indigo-50 via-white to-cyan-50 p-3 shadow-sm">
              <p className="text-[9.5px] font-black uppercase tracking-[0.14em] text-indigo-700">Selected live-chain option</p>
              <p className="mt-1 text-[16px] font-black leading-tight text-slate-950">{opt.label}</p>
              <p className="mt-0.5 text-[10px] font-bold text-slate-500">{opt.moneyness}{expanded ? ` · delta ${opt.delta ?? "—"} · IV ${opt.ivPct ?? "—"}% · spread ${opt.spreadPct ?? "—"}%` : ""}</p>
            </div>

            <div className="mt-2 grid grid-cols-2 gap-2">
              <Row tint="border-blue-200 bg-gradient-to-br from-sky-100 to-blue-50" k={v.verdict !== "TRIGGERED" ? "If triggered · paper entry" : "Paper entry · live ask"} v={`₹${px(p.buy)}`} />
              <Row tint="border-rose-200 bg-gradient-to-br from-rose-100 to-pink-50" k="Stop (premium)" v={`₹${px(p.stop)}`} sub={expanded ? `Underlying invalidation: ${px(p.futStop)}` : undefined} />
              <Row tint="border-violet-200 bg-gradient-to-br from-violet-100 to-fuchsia-50" k="Halfway mark" v={`₹${px(p.t1)}`} sub={expanded ? `Underlying reference: ${px(p.futT1)}` : undefined} />
              <Row tint="border-emerald-200 bg-gradient-to-br from-emerald-100 to-green-50" k="Main T1 · ₹2,000 net target" v={`₹${px(p.target)}`} sub={expanded ? `Underlying reference: ${px(p.futTarget)}` : undefined} />
              <Row tint="border-cyan-200 bg-cyan-50" k="Live premium · LTP / BID" v={`₹${px(opt.ltp)} / ₹${px(opt.bid)}`} sub="The tracked exit uses the live bid; entry uses the ask plus slippage." />
            </div>
            <div className="mt-2">
              <PriceScale stop={p.stop} entry={p.buy} t1={p.t1} target={p.target} />
            </div>
            {targetProbability && (
              <div className="mt-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2">
                {targetProbability.probabilityPct !== null ? (
                  <>
                    <p className="text-[12px] font-black text-indigo-900">Observed chance of main T1 before stop: {targetProbability.probabilityPct}%</p>
                    <p className="text-[10px] font-semibold text-slate-500">{targetProbability.wins}/{targetProbability.samples} completed {targetProbability.label} calls · 95% range {targetProbability.lower95Pct}–{targetProbability.upper95Pct}%.</p>
                  </>
                ) : (
                  <>
                    <p className="text-[11px] font-black text-slate-700">T1 probability is not calibrated yet</p>
                    <p className="text-[10px] font-semibold text-slate-500">{targetProbability.samples}/30 completed live-bid outcomes. No percentage is displayed until the minimum sample is reached.</p>
                  </>
                )}
              </div>
            )}

            {expanded && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <Row tint="border-emerald-200 bg-emerald-50" k="Net profit at target" v={rs(p.netRs)} sub={`Gross ${rs(p.grossRs)} · charges ${rs(p.chargesRs)} · slippage ${rs(p.slippageRs)}`} />
                <Row tint="border-cyan-200 bg-cyan-50" k="Option premium move to target" v={`+${px(p.target - p.buy)} points`} sub="Calculated from the option entry and target premiums" />
                <Row tint="border-rose-200 bg-rose-50" k="Maximum loss at stop" v={rs(p.maxLossRs)} sub={`reward : risk ${Number.isFinite(p.rr) ? p.rr : "—"} : 1`} />
                <Row tint="border-amber-200 bg-amber-50" k="Underlying reference move needed" v={px(p.movePts)} sub={`${Number.isFinite(p.moveAtr5) ? p.moveAtr5 : "—"} five-minute ATR`} />
                <Row tint="border-cyan-200 bg-cyan-50" k="Time estimate" v={`~${p.holdMin} min`} sub={`Exit by ${clock(v.now + p.timeExitMin * 60_000)} if not done`} />
              </div>
            )}
            <p className="mt-2 rounded-xl bg-slate-50 px-3 py-2 text-[10px] font-semibold leading-relaxed text-slate-600">
              {expanded
                ? `${p.qty} units (${p.lots} lot${p.lots > 1 ? "s" : ""} of ${v.lot}${v.lotFromExchange ? "" : ", usual lot — exchange list not loaded"}). Entry uses the live ask; exits use the bid. Premiums beyond entry are Black-76 estimates at today's implied volatility, not guaranteed fills. Bid-ask spread paid: ${rs(p.spreadRs)}.`
                : "Paper price plan only. Entry uses the live ask; exits are model estimates, not actual option fills."}
            </p>
          </>
        )}

        {expanded && d && (
          <div className="mt-3 rounded-2xl border border-violet-200 bg-gradient-to-br from-violet-50 via-white to-blue-50 p-3 shadow-sm">
            <div className="flex flex-wrap items-baseline gap-2">
              <p className="text-[13px] font-black text-slate-900">Score {d.score.total}/100</p>
              <p className="text-[11px] font-black text-fuchsia-700">{d.score.cls}</p>
              <p className="ml-auto text-[9.5px] font-semibold text-slate-500">85+ strong · 75–84 good · 65–74 watch only</p>
            </div>
            <div className="mt-2 space-y-2">
              {d.score.parts.map((s) => (
                <div key={s.key}>
                  <div className="flex items-center gap-2 text-[10.5px] font-bold text-slate-700">
                    <span className="w-28 shrink-0">{s.label}</span>
                    <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-white shadow-inner">
                      <span className="block h-full rounded-full bg-gradient-to-r from-cyan-500 via-blue-600 to-violet-500" style={{ width: `${(100 * s.got) / s.max}%` }} />
                    </span>
                    <span className="w-12 shrink-0 text-right tabular-nums">{s.got}/{s.max}</span>
                  </div>
                  <p className="pl-28 text-[9.5px] font-semibold text-slate-500">{s.why.join(" · ")}</p>
                </div>
              ))}
            </div>
          </div>
        )}

        {expanded && d && (
          <ul className="mt-3 space-y-1 rounded-2xl border border-slate-200 bg-slate-50 p-3">
            {d.checks.map((c) => (
              <li key={c.label} className={`text-[10.5px] font-semibold ${c.ok === true ? "text-emerald-700" : "text-rose-700"}`}>
                {checkIcon(c.ok)} {c.label}
              </li>
            ))}
          </ul>
        )}
        {expanded && !d && v.reasons.length > 0 && (
          <ul className="mt-2 space-y-1 rounded-2xl border border-amber-200 bg-amber-50 p-3">
            {v.reasons.map((r) => (
              <li key={r} className="text-[10.5px] font-semibold text-amber-900">• {r}</li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
