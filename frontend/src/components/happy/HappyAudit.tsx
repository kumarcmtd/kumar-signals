// AI STRATEGY PERFORMANCE AUDIT: every page's live (paper) calls scored one
// way -- a win is money made after charges -- for 7 / 30 / 90 days or all,
// by page, timeframe, market and side; and, on its own tab, what the
// backtest found. The two are never mixed.

import { useState } from "react";
import { breakdown, statsOf, within, type AuditCall, type AuditStats } from "../../utils/audit/performance";
import { BACKTEST_FACTS, type FactSym } from "../../utils/audit/backtestFacts";
import { VALIDATED, AUDITED_ON } from "../../utils/strategy/validated";
import { STRATEGIES } from "../../utils/strategy/strategies";
import { MARKET, signedRs } from "./happyStyle";

const PERIODS: [string, number | null][] = [
  ["7 days", 7],
  ["30 days", 30],
  ["90 days", 90],
  ["All", null],
];
const money = (n: number) => <span className={n >= 0 ? "text-emerald-600" : "text-rose-600"}>{signedRs(n)}</span>;

function Tile({ k, v, tone }: { k: string; v: string | number; tone?: string }) {
  return (
    <div className="rounded-2xl bg-slate-50 px-2 py-1.5 text-center">
      <p className="text-[9.5px] font-black uppercase text-slate-500">{k}</p>
      <p className={`whitespace-nowrap text-[14px] font-black ${tone ?? "text-slate-800"}`}>{v}</p>
    </div>
  );
}

function Table({ title, rows }: { title: string; rows: [string, AuditStats][] }) {
  if (!rows.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-black uppercase tracking-wide text-slate-500">{title}</p>
      <table className="w-full text-[11.5px]">
        <thead>
          <tr className="text-left text-[10px] text-slate-400">
            <th className="font-bold">Name</th>
            <th className="text-right font-bold">Calls</th>
            <th className="text-right font-bold">Win %</th>
            <th className="text-right font-bold">Net ₹</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, s]) => (
            <tr key={k} className="border-t border-slate-100">
              <td className="py-0.5 font-bold text-slate-700">{k}</td>
              <td className="text-right text-slate-600">{s.active ? `${s.closed}+${s.active}` : s.closed}</td>
              <td className="text-right font-black text-slate-800">{s.winPct === null ? "—" : `${s.winPct}%`}</td>
              <td className="text-right font-black">{money(s.netRs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Live({ calls, since, ledgerOk, now }: { calls: AuditCall[]; since: number | null; ledgerOk: boolean; now: number }) {
  const [days, setDays] = useState<number | null>(30);
  const list = within(calls, days, now);
  const s = statsOf(list);
  return (
    <div className="space-y-2.5">
      <div className="flex gap-1">
        {PERIODS.map(([label, d]) => (
          <button key={label} onClick={() => setDays(d)} className={`rounded-full px-2.5 py-1 text-[11px] font-black ${days === d ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-600"}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        <Tile k="Calls" v={s.calls} />
        <Tile k="Active" v={s.active} tone="text-blue-600" />
        <Tile k="Target" v={s.target} tone="text-emerald-600" />
        <Tile k="Stop-loss" v={s.stop} tone="text-rose-600" />
        <Tile k="Day end / cost" v={s.other} />
        <Tile k="Win %" v={s.winPct === null ? "—" : `${s.winPct}%`} />
        <Tile k="Net ₹" v={signedRs(s.netRs)} tone={s.netRs >= 0 ? "text-emerald-600" : "text-rose-600"} />
        <Tile k="Losses in a row" v={s.maxLossStreak} />
      </div>
      {s.incomplete > 0 && <p className="text-[11px] font-bold text-amber-800">{`${s.incomplete} call${s.incomplete === 1 ? "" : "s"} closed as DATA INCOMPLETE: an Upstox candle row inside the call's life was excluded, so the result is unknown. Not counted above as a win, a loss or a day-end close.`}</p>}
      {s.closed > 0 && <p className="text-[11px] text-slate-600">{`Average win ${s.avgWin === null ? "—" : signedRs(s.avgWin)} · average loss ${s.avgLoss === null ? "—" : signedRs(s.avgLoss)} · worst call ${s.worstRs === null ? "—" : signedRs(s.worstRs)}`}</p>}
      <Table title="By page (strategy)" rows={breakdown(list, (c) => c.page)} />
      <Table title="By timeframe" rows={breakdown(list, (c) => (c.tf === "—" ? "page's own" : c.tf))} />
      <Table title="Crude vs Natural Gas" rows={breakdown(list, (c) => MARKET[c.sym].name)} />
      <Table title="CE vs PE" rows={breakdown(list, (c) => c.side)} />
      <p className="text-[10px] leading-snug text-slate-400">
        {`Live paper calls, 1 lot each. Win = made money after estimated charges (₹150 Crude, ₹200 NG a lot); day-end and at-cost exits count with what they made; an Ai Happy call closed with no real exit price is not scored. Calls "8+2" = 8 closed + 2 still running. `}
        {ledgerOk ? `Every closed call is kept for good in the server ledger${since ? ` (since ${new Date(since).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })})` : ""}; older calls come from each page's last 200.` : "The permanent ledger could not be read (app key?) — showing each page's last 200 calls only."}
      </p>
    </div>
  );
}

function Backtest() {
  const f = BACKTEST_FACTS;
  return (
    <div className="space-y-3">
      {(["CRUDEOIL", "NATURALGAS"] as FactSym[]).map((sym) => (
        <div key={sym} className="space-y-1">
          <p className="text-[12px] font-black text-slate-800">{`${MARKET[sym].emoji} ${MARKET[sym].name} · the old engines, replayed`}</p>
          {f.markets[sym].length === 0 ? (
            <p className="text-[11px] text-slate-500">No result recorded.</p>
          ) : (
            <table className="w-full text-[11px]">
              <thead>
                <tr className="text-left text-[10px] text-slate-400">
                  <th className="font-bold">Engine</th>
                  <th className="text-right font-bold">Calls</th>
                  <th className="text-right font-bold">Win %</th>
                  <th className="text-right font-bold">Net ₹</th>
                  <th className="text-right font-bold">PF</th>
                </tr>
              </thead>
              <tbody>
                {f.markets[sym].map((r) => (
                  <tr key={r.name} className="border-t border-slate-100">
                    <td className="py-0.5 font-bold text-slate-700">{r.name}</td>
                    <td className="text-right text-slate-600">{r.calls.toLocaleString("en-IN")}</td>
                    <td className="text-right text-slate-800">{r.winPct ?? "—"}</td>
                    <td className="text-right font-black">{money(r.netRs)}</td>
                    <td className="text-right text-slate-600">{r.pf ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      ))}
      <div className="rounded-2xl bg-violet-50 px-3 py-2 text-[11.5px] text-slate-700">
        <p className="font-black">{`New strategies: ${f.candidates.configs} versions tested per market`}</p>
        <p>{`Passed the in-sample test (2017–2021): Crude ${f.candidates.passedInSample.CRUDEOIL}, NG ${f.candidates.passedInSample.NATURALGAS}. Passed all six checks, including 2022–2026 which they were never chosen on: Crude ${f.candidates.qualified.CRUDEOIL} (one signal, ${f.candidates.qualified.CRUDEOIL} exit settings), NG ${f.candidates.qualified.NATURALGAS}.`}</p>
        {VALIDATED.length === 0 ? (
          <p className="mt-1 font-black text-rose-700">No strategy is currently qualified for live trading.</p>
        ) : (
          <>
            {VALIDATED.map((c) => (
              <p key={`${c.sym}${c.id}${c.tf}`} className="mt-1 font-bold">{`✓ ${MARKET[c.sym].name}: ${STRATEGIES[c.id].name} on ${c.tf / 60}-hour candles — won ${c.outOfSample.winPct}% of ${c.outOfSample.calls} calls, avg ${signedRs(c.outOfSample.avgRs)} a call, profit factor ${c.outOfSample.pf} (${c.oosLabel ?? "out of sample"})${c.sides ? ` — ${c.sides.map((x) => (x === "CE" ? "CALL" : "PUT")).join(" and ")} only` : ""}. A paper forward test, not a real-money signal.`}</p>
            ))}
            <p className="mt-1 text-[11px]">{`${VALIDATED.map((c) => c.note).filter(Boolean).join(" ")} Natural Gas: no strategy qualified. These lines are from the latest audit (${AUDITED_ON}); the tables above are the first audit's.`}</p>
          </>
        )}
      </div>
      <p className="text-[10px] leading-snug text-slate-400">{`TF engine = the score AI-Test V2, Ai-Today and AI-Shoot call from. Backtest, audited ${AUDITED_ON}, ${f.period}: 5-minute futures history, signals only from finished candles, entry at the next candle. Option prices are MODELLED (no MCX option history exists): time decay, bid-ask spread both ways and every MCX charge included, one lot, no overnight holds. Real fills can be worse. Not a promise of future results.`}</p>
    </div>
  );
}

export function HappyAudit({ calls, since, ledgerOk, now }: { calls: AuditCall[]; since: number | null; ledgerOk: boolean; now: number }) {
  const [tab, setTab] = useState<"live" | "test">("live");
  return (
    <section className="rounded-3xl bg-white p-3.5 shadow-md space-y-2.5">
      <p className="text-[13px] font-black text-slate-800">📊 AI STRATEGY PERFORMANCE AUDIT</p>
      <div className="flex gap-1 rounded-full bg-slate-100 p-1">
        {(
          [
            ["live", "Live paper calls"],
            ["test", "Backtest 2017–2026"],
          ] as const
        ).map(([k, label]) => (
          <button key={k} onClick={() => setTab(k)} className={`flex-1 rounded-full py-1 text-[11.5px] font-black ${tab === k ? "bg-white text-violet-700 shadow" : "text-slate-500"}`}>
            {label}
          </button>
        ))}
      </div>
      {tab === "live" ? <Live calls={calls} since={since} ledgerOk={ledgerOk} now={now} /> : <Backtest />}
    </section>
  );
}
