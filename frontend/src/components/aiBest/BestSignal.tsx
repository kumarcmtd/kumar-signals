// AI-BEST live signal: the verdict first (TRIGGERED / WATCH / NO TRADE / MCX CLOSED), then the exact contract, the
// entry, the stop, T1 and the target with the rupees (net AND gross), the maximum loss, reward : risk, how long it
// may take and when to get out; the score by part, and every mandatory check. Premiums beyond the entry are
// Black-76 estimates. Nothing here is a promise.

import type { BestView } from "../../utils/aiBest/engine";
import { AI_BEST_FACTS } from "../../utils/aiBest/facts";
import { SETUP_LABEL } from "../../utils/aiBest/kit";
import { checkIcon, clock, px, rs, shownHeadline, sideLook, VERDICT_LOOK } from "./look";

function Row({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="rounded-2xl bg-slate-50 px-2.5 py-1.5">
      <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500">{k}</p>
      <p className="text-[15px] font-black text-slate-900">{v}</p>
      {sub && <p className="text-[10.5px] font-semibold text-slate-500">{sub}</p>}
    </div>
  );
}

export function BestSignal({ v }: { v: BestView }) {
  const look = VERDICT_LOOK[v.verdict];
  const d = v.decision;
  const opt = v.option?.chosen ?? null;
  const p = d?.plan ?? null;
  const facts = AI_BEST_FACTS.markets[v.sym];
  const entryMax = p ? p.buy + 0.25 * (p.target - p.buy) : null;
  return (
    <section className={`rounded-3xl bg-white p-3.5 shadow-lg ring-2 ${look.ring}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-3 py-1 text-[13px] font-black ${look.bg} ${look.text}`}>{v.verdict === "TRIGGERED" && !facts.validated ? "TRIGGERED · PAPER" : look.label}</span>
        {d && <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${sideLook(d.setup.side)}`}>{d.setup.side === "CE" ? "CALL (CE)" : "PUT (PE)"}</span>}
        <span className={`ml-auto rounded-full px-2 py-0.5 text-[10.5px] font-black ${facts.validated ? "bg-emerald-50 text-emerald-700" : "bg-orange-50 text-orange-700"}`}>{facts.validated ? "Backtest passed (paper, modelled)" : "PAPER — NOT VALIDATED"}</span>
      </div>
      {!facts.validated && <p className="mt-2 rounded-2xl bg-orange-50 px-2.5 py-1.5 text-[11.5px] font-bold text-orange-800">⚠ {facts.short} Signals here are a paper forward test — not trade advice.</p>}
      <h2 className="mt-2 text-[16px] font-black leading-snug text-slate-900">{shownHeadline(v.headline, facts.validated)}</h2>
      {d && (
        <p className="mt-1 text-[12px] font-semibold text-slate-600">
          {SETUP_LABEL[d.setup.id]} · {d.setup.tf}-minute · {d.setup.stage.toLowerCase()}. Trigger: {d.setup.trigger}. Wrong if the future {d.setup.side === "CE" ? "falls below" : "rises above"} {px(d.setup.invalidation)}.
        </p>
      )}
      {v.verdict !== "CLOSED" && opt && p && d && (
        <>
          <p className="mt-2 text-[13px] font-black text-indigo-800">
            {opt.label} <span className="font-semibold text-slate-500">· {opt.moneyness} · delta {opt.delta ?? "—"} · IV {opt.ivPct ?? "—"}% · spread {opt.spreadPct ?? "—"}%</span>
          </p>
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <Row k={v.verdict !== "TRIGGERED" ? "If triggered: entry at" : facts.validated ? "Buy at (ask)" : "Paper entry (ask)"} v={`₹${px(p.buy)}`} sub={`skip above ₹${px(entryMax)}`} />
            <Row k="Stop (premium)" v={`₹${px(p.stop)}`} sub={`future ${px(p.futStop)}`} />
            <Row k="T1 — stop to cost" v={`₹${px(p.t1)}`} sub={`future ${px(p.futT1)}`} />
            <Row k="Target (sell at bid)" v={`₹${px(p.target)}`} sub={`future ${px(p.futTarget)}`} />
            <Row k="Net profit at target" v={rs(p.netRs)} sub={`gross ${rs(p.grossRs)} · charges ${rs(p.chargesRs)} · slippage ${rs(p.slippageRs)}`} />
            <Row k="Max loss at stop" v={rs(p.maxLossRs)} sub={`reward : risk ${Number.isFinite(p.rr) ? p.rr : "—"} : 1`} />
            <Row k="Needs the future to move" v={px(p.movePts)} sub={`${Number.isFinite(p.moveAtr5) ? p.moveAtr5 : "—"} five-minute ATR`} />
            <Row k="Time" v={`~${p.holdMin} min`} sub={`exit by ${clock(v.now + p.timeExitMin * 60_000)} if not done`} />
          </div>
          <p className="mt-1.5 text-[10.5px] font-semibold text-slate-500">
            {p.qty} units ({p.lots} lot{p.lots > 1 ? "s" : ""} of {v.lot}{v.lotFromExchange ? "" : ", usual lot — exchange list not loaded"}). Bought at the live ask, sold at the bid; premiums beyond the entry are Black-76 estimates at today's implied volatility — not promises. Bid-ask spread paid: {rs(p.spreadRs)}.
          </p>
        </>
      )}
      {d && (
        <div className="mt-2.5 rounded-2xl bg-slate-50 p-2.5">
          <div className="flex items-baseline gap-2">
            <p className="text-[12px] font-black text-slate-800">Score {d.score.total}/100</p>
            <p className="text-[11.5px] font-black text-indigo-700">{d.score.cls}</p>
            <p className="ml-auto text-[10.5px] font-semibold text-slate-500">85+ strong · 75-84 good · 65-74 watch only</p>
          </div>
          <div className="mt-1.5 space-y-1">
            {d.score.parts.map((s) => (
              <div key={s.key}>
                <div className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
                  <span className="w-28 shrink-0">{s.label}</span>
                  <span className="h-2 flex-1 overflow-hidden rounded-full bg-slate-200">
                    <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${(100 * s.got) / s.max}%` }} />
                  </span>
                  <span className="w-12 shrink-0 text-right">
                    {s.got}/{s.max}
                  </span>
                </div>
                <p className="pl-28 text-[10px] font-semibold text-slate-500">{s.why.join(" · ")}</p>
              </div>
            ))}
          </div>
        </div>
      )}
      {d && (
        <ul className="mt-2 space-y-0.5">
          {d.checks.map((c) => (
            <li key={c.label} className={`text-[11.5px] font-semibold ${c.ok === true ? "text-slate-600" : "text-rose-700"}`}>
              {checkIcon(c.ok)} {c.label}
            </li>
          ))}
        </ul>
      )}
      {!d && v.reasons.length > 0 && (
        <ul className="mt-2 space-y-0.5">
          {v.reasons.map((r) => (
            <li key={r} className="text-[11.5px] font-semibold text-slate-600">
              • {r}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
