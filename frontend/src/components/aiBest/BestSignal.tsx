// AI-BEST live signal: the verdict first (TRIGGERED / WATCH / NO TRADE / MCX CLOSED), then the exact contract, the
// entry, the stop, T1 and the target with the rupees (net AND gross), the maximum loss, reward : risk, how long it
// may take and when to get out; the score by part, and every mandatory check. Premiums beyond the entry are
// Black-76 estimates. Nothing here is a promise.

import type { BestView } from "../../utils/aiBest/engine";
import { AI_BEST_FACTS } from "../../utils/aiBest/facts";
import { staleText, type Freshness } from "../../utils/aiBest/freshness";
import { SETUP_LABEL } from "../../utils/aiBest/kit";
import { checkIcon, clock, px, rs, shownHeadline, sideLook, VERDICT_LOOK } from "./look";

const BAR: Record<BestView["verdict"], string> = { TRIGGERED: "from-emerald-400 via-teal-400 to-cyan-400", WATCH: "from-amber-300 via-orange-400 to-pink-400", "NO TRADE": "from-slate-300 via-violet-300 to-slate-400", CLOSED: "from-slate-300 to-slate-400" };

function Row({ k, v, sub, tint }: { k: string; v: string; sub?: string; tint: string }) {
  return (
    <div className={`rounded-2xl px-2.5 py-1.5 ${tint}`}>
      <p className="text-[10.5px] font-bold uppercase tracking-wide text-slate-500">{k}</p>
      <p className="text-[15px] font-black text-slate-900">{v}</p>
      {sub && <p className="text-[10.5px] font-semibold text-slate-500">{sub}</p>}
    </div>
  );
}

/** stale = MCX open but the newest 1-minute candle is old: an old setup is labelled STALE and its plan is hidden. */
export function BestSignal({ v, stale = null, expanded = false }: { v: BestView; stale?: Freshness | null; expanded?: boolean }) {
  const look = VERDICT_LOOK[v.verdict];
  const d = v.decision;
  const opt = v.option?.chosen ?? null;
  const p = d?.plan ?? null;
  const facts = AI_BEST_FACTS.markets[v.sym];
  const entryMax = p ? p.buy + 0.25 * (p.target - p.buy) : null;
  return (
    <section className={`overflow-hidden rounded-3xl bg-white shadow-lg ring-2 ${look.ring}`}>
      <div className={`h-2 bg-gradient-to-r ${BAR[v.verdict]}`} />
      <div className="p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-full px-3 py-1 text-[13px] font-black shadow-sm ${look.bg} ${look.text}`}>{v.verdict === "TRIGGERED" && !facts.validated ? "TRIGGERED · PAPER" : look.label}</span>
          {d && <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${stale ? "bg-slate-100 text-slate-500" : sideLook(d.setup.side)}`}>{stale ? "STALE · was " : ""}{d.setup.side === "CE" ? "📈 CALL (CE)" : "📉 PUT (PE)"}</span>}
          <span className={`ml-auto rounded-full px-2 py-0.5 text-[10.5px] font-black ${facts.validated ? "bg-emerald-100 text-emerald-700" : "bg-orange-100 text-orange-700"}`}>{facts.validated ? "Backtest passed (paper, modelled)" : "PAPER — NOT VALIDATED"}</span>
        </div>
        <p className="mt-1.5 text-[10.5px] font-black uppercase tracking-wider text-violet-500">Existing engine (v1)</p>
        {!facts.validated && <p className="mt-1 rounded-2xl bg-gradient-to-r from-orange-50 to-amber-50 px-2.5 py-1.5 text-[11.5px] font-bold text-orange-800">⚠ {facts.short} Signals here are a paper forward test — not trade advice.</p>}
        {stale && (
          <div className="mt-2 rounded-2xl bg-amber-100 px-2.5 py-1.5 ring-1 ring-amber-300">
            <p className="text-[12.5px] font-black text-amber-950">⚠️ {d ? "STALE — NOT A LIVE OPPORTUNITY" : "STALE DATA — no live signal possible"}</p>
            <p className="text-[11px] font-semibold text-amber-900">
              {staleText(stale).replace(/^l/, "L")}.{d ? " The setup below is from then, not now; its trade plan is hidden." : ""}
            </p>
          </div>
        )}
        <h2 className="mt-2 text-[16px] font-black leading-snug text-slate-900">{shownHeadline(v.headline, facts.validated)}</h2>
        {d && (
          <p className="mt-1 text-[12px] font-semibold text-slate-600">
            {stale ? "Last reading (old): " : ""}
            {SETUP_LABEL[d.setup.id]} · {d.setup.tf}-minute · {d.setup.stage.toLowerCase()}. Trigger: {d.setup.trigger}. Wrong if the future {d.setup.side === "CE" ? "falls below" : "rises above"} {px(d.setup.invalidation)}.
          </p>
        )}
        {v.verdict !== "CLOSED" && opt && p && d && !stale && (
          <>
            <p className="mt-2 rounded-2xl bg-gradient-to-r from-indigo-50 via-violet-50 to-fuchsia-50 px-2.5 py-1.5 text-[13px] font-black text-indigo-800">
              🎯 {opt.label} <span className="font-semibold text-slate-500">· {opt.moneyness} · delta {opt.delta ?? "—"} · IV {opt.ivPct ?? "—"}% · spread {opt.spreadPct ?? "—"}%</span>
            </p>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              <Row tint="bg-sky-50" k={v.verdict !== "TRIGGERED" ? "Paper entry (ask)" : "Paper entry (ask)"} v={`₹${px(p.buy)}`} />
              <Row tint="bg-rose-50" k="Stop (premium)" v={`₹${px(p.stop)}`} sub={expanded ? `future ${px(p.futStop)}` : undefined} />
              <Row tint="bg-violet-50" k="T1" v={`₹${px(p.t1)}`} sub={expanded ? `future ${px(p.futT1)}` : undefined} />
              <Row tint="bg-emerald-50" k="Paper target (bid)" v={`₹${px(p.target)}`} sub={expanded ? `future ${px(p.futTarget)}` : undefined} />
              {expanded && (
                <>
                  <Row tint="bg-emerald-50" k="Net profit at target" v={rs(p.netRs)} sub={`gross ${rs(p.grossRs)} · charges ${rs(p.chargesRs)} · slippage ${rs(p.slippageRs)}`} />
                  <Row tint="bg-rose-50" k="Max loss at stop" v={rs(p.maxLossRs)} sub={`reward : risk ${Number.isFinite(p.rr) ? p.rr : "—"} : 1`} />
                  <Row tint="bg-amber-50" k="Future move needed" v={px(p.movePts)} sub={`${Number.isFinite(p.moveAtr5) ? p.moveAtr5 : "—"} five-minute ATR`} />
                  <Row tint="bg-amber-50" k="Time estimate" v={`~${p.holdMin} min`} sub={`exit by ${clock(v.now + p.timeExitMin * 60_000)} if not done`} />
                </>
              )}
            </div>
            <p className="mt-1.5 text-[10.5px] font-semibold text-slate-500">
              {expanded
                ? `${p.qty} units (${p.lots} lot${p.lots > 1 ? "s" : ""} of ${v.lot}${v.lotFromExchange ? "" : ", usual lot — exchange list not loaded"}). Bought at the live ask, sold at the bid; premiums beyond the entry are Black-76 estimates at today's implied volatility — not promises. Bid-ask spread paid: ${rs(p.spreadRs)}.`
                : "Paper price plan only. Entry uses the live ask; exits are model estimates, not actual option fills."}
            </p>
          </>
        )}
        {expanded && d && (
          <div className="mt-2.5 rounded-2xl bg-gradient-to-br from-fuchsia-50 via-violet-50 to-cyan-50 p-2.5">
            <div className="flex items-baseline gap-2">
              <p className="text-[12px] font-black text-slate-800">Score {d.score.total}/100</p>
              <p className="text-[11.5px] font-black text-fuchsia-700">{d.score.cls}</p>
              <p className="ml-auto text-[10.5px] font-semibold text-slate-500">85+ strong · 75-84 good · 65-74 watch only</p>
            </div>
            <div className="mt-1.5 space-y-1">
              {d.score.parts.map((s) => (
                <div key={s.key}>
                  <div className="flex items-center gap-2 text-[11px] font-bold text-slate-700">
                    <span className="w-28 shrink-0">{s.label}</span>
                    <span className="h-2 flex-1 overflow-hidden rounded-full bg-white">
                      <span className="block h-full rounded-full bg-gradient-to-r from-fuchsia-500 via-violet-500 to-cyan-500" style={{ width: `${(100 * s.got) / s.max}%` }} />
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
        {expanded && d && (
          <ul className="mt-2 space-y-0.5">
            {d.checks.map((c) => (
              <li key={c.label} className={`text-[11.5px] font-semibold ${c.ok === true ? "text-slate-600" : "text-rose-700"}`}>
                {checkIcon(c.ok)} {c.label}
              </li>
            ))}
          </ul>
        )}
        {expanded && !d && v.reasons.length > 0 && (
          <ul className="mt-2 space-y-0.5">
            {v.reasons.map((r) => (
              <li key={r} className="text-[11.5px] font-semibold text-slate-600">
                • {r}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
