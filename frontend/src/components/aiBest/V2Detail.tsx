// AI-BEST V2: the full output for one opportunity -- underlying and option side by side, every field the brief
// lists. A missing value says DATA UNAVAILABLE; nothing is filled in. Premiums beyond the entry are Black-76
// estimates at the live implied volatility.

import { expiryLabel } from "../../utils/aiBest/options";
import type { BestSym } from "../../utils/aiBest/kit";
import { ENGINE_NAME, OPP_LABEL, V2 } from "../../utils/aiBestV2/kit";
import type { OppDecision } from "../../utils/aiBestV2/scanV2";
import type { RelRow } from "../../utils/aiBestV2/reliability";
import { checkIcon, clock, MARKET_NAME, px, rs } from "./look";

const NA = "DATA UNAVAILABLE";
const val = (x: string | null | undefined) => (x === null || x === undefined || x === "" || x.includes("—") ? NA : x);

function Cell({ k, v, tint }: { k: string; v: string; tint: string }) {
  return (
    <div className={`rounded-2xl px-2 py-1 ${tint}`}>
      <p className="text-[9.5px] font-bold uppercase tracking-wide text-slate-500">{k}</p>
      <p className={`text-[12px] font-black ${v === NA ? "text-slate-400" : "text-slate-900"}`}>{v}</p>
    </div>
  );
}

export function V2Detail({ x, sym, atr5, rel }: { x: OppDecision; sym: BestSym; atr5: number | null; rel: RelRow[] }) {
  const o = x.opp;
  const p = x.plan;
  const d = o.side === "CE" ? 1 : -1;
  const opt = x.pick?.chosen ?? x.pick?.cands[0] ?? null;
  const fresh = rel.filter((r) => r.critical);
  const entryHi = atr5 ? o.triggerPrice + d * V2.chaseAtr5 * atr5 : null;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        <Cell tint="bg-sky-50" k="Market" v={MARKET_NAME[sym]} />
        <Cell tint={o.side === "CE" ? "bg-emerald-50" : "bg-rose-50"} k="Direction" v={o.side === "CE" ? "📈 Bullish → CE" : "📉 Bearish → PE"} />
        <Cell tint="bg-violet-50" k="Stage" v={x.exec.status} />
        <Cell tint="bg-violet-50" k="Setup" v={`${o.engine} · ${OPP_LABEL[o.id]}`} />
        <Cell tint="bg-sky-50" k="Timeframe" v={`${o.tf}-minute`} />
        <Cell tint="bg-amber-50" k="Trigger" v={val(px(o.triggerPrice))} />
        <Cell tint="bg-amber-50" k="Entry range (future)" v={entryHi === null ? NA : `${px(Math.min(o.triggerPrice, entryHi))} – ${px(Math.max(o.triggerPrice, entryHi))}`} />
        <Cell tint="bg-rose-50" k="Invalidation" v={val(px(o.invalidation))} />
        <Cell tint="bg-rose-50" k="Stop (future)" v={`${px(p.stop)} · ${p.stopAtr5} ATR5`} />
        <Cell tint="bg-emerald-50" k="T1 → stop to cost" v={val(px(p.t1))} />
        <Cell tint="bg-emerald-50" k="Final target" v={`${px(p.target)} · ${p.targetKind === "rupee" ? "₹ target" : p.targetKind === "zone" ? "before a zone" : "2 ATR5"}`} />
        <Cell tint="bg-sky-50" k="Hold / time exit" v={`~${p.holdMin} min · exit by ${p.timeExitMin} min`} />
        <Cell tint="bg-rose-50" k="Max loss (option)" v={p.opt ? rs(p.opt.maxLoss) : NA} />
        <Cell tint="bg-emerald-50" k="Net at target (after charges)" v={p.opt ? `${rs(p.opt.netTarget)} · T1 ${rs(p.opt.netT1)}` : NA} />
        <Cell tint="bg-amber-50" k="Reward : risk (net)" v={p.opt && Number.isFinite(p.opt.rr) ? `${p.opt.rr} : 1` : NA} />
        <Cell tint="bg-indigo-50" k="Strike · expiry" v={opt ? `${opt.strike} ${o.side} · ${expiryLabel(x.pick?.expiry)}` : NA} />
        <Cell tint="bg-indigo-50" k="Bid / ask" v={opt && opt.bid !== null && opt.ask !== null ? `₹${px(opt.bid)} / ₹${px(opt.ask)} (${opt.spreadPct ?? "—"}%)` : NA} />
        <Cell tint="bg-indigo-50" k="Option volume · OI" v={opt && opt.volume !== null && opt.oi !== null ? `${opt.volume.toLocaleString("en-IN")} · ${opt.oi.toLocaleString("en-IN")}` : NA} />
        <Cell tint="bg-teal-50" k="Data freshness" v={fresh.length ? (fresh.every((r) => r.ok === true) ? "✅ all fresh" : `❌ ${fresh.find((r) => r.ok !== true)?.label}`) : NA} />
        <Cell tint="bg-fuchsia-50" k="Catalyst" v={x.score.catalyst.why[0] ?? NA} />
        <Cell tint="bg-sky-50" k="Detected · confirmed" v={`${clock(o.detectedAt)} · ${o.confirmedAt ? clock(o.confirmedAt) : "not yet"}`} />
      </div>
      {!x.pick?.chosen && opt && <p className="text-[10.5px] font-semibold text-slate-500">Option shown is the nearest candidate — it failed the liquidity rules, so execution is blocked; the underlying setup is still shown.</p>}
      <div className="grid gap-1.5 sm:grid-cols-2">
        <div className="rounded-2xl bg-emerald-50 p-2">
          <p className="text-[11px] font-black text-emerald-800">👍 Reasons for</p>
          {o.evidence.map((e) => (
            <p key={e.label} className="text-[11px] font-semibold text-slate-700">
              {checkIcon(e.ok)} {e.label}
            </p>
          ))}
        </div>
        <div className="rounded-2xl bg-rose-50 p-2">
          <p className="text-[11px] font-black text-rose-800">⚠️ Why it could fail</p>
          {o.risks.map((r) => (
            <p key={r} className="text-[11px] font-semibold text-slate-700">
              • {r}
            </p>
          ))}
        </div>
      </div>
      <div className="rounded-2xl bg-gradient-to-br from-violet-50 via-fuchsia-50 to-sky-50 p-2">
        <p className="text-[11px] font-black text-violet-800">
          Opportunity score {x.score.opportunity}/100 · {ENGINE_NAME[o.engine]} <span className="font-semibold text-slate-500">(a ranking, not a probability)</span>
        </p>
        <div className="mt-1 space-y-0.5">
          {[...x.score.parts, x.score.catalyst, x.score.liquidity].map((s) => (
            <div key={s.key} className="flex items-center gap-2 text-[10.5px] font-bold text-slate-700">
              <span className="w-28 shrink-0">{s.label}</span>
              <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white">
                <span className="block h-full rounded-full bg-gradient-to-r from-violet-500 via-fuchsia-500 to-amber-400" style={{ width: `${s.value}%` }} />
              </span>
              <span className="w-8 shrink-0 text-right">{s.value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
