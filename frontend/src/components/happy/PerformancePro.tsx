// The performance dashboard: recorded live (paper) results only -- the equity
// curve and its drawdown, profit factor, expectancy, and results by market,
// CALL/PUT, strategy, regime, IST hour, day, week and month, with the number
// of calls next to every win rate. Ai Happy's own calls or every page's.

import { useMemo, useState, type PointerEvent } from "react";
import type { AuditCall } from "../../utils/audit/performance";
import { within } from "../../utils/audit/performance";
import { dayLabel, equityCurve, groupStats, hourLabel, monthLabel, proStats, weekLabel, type EquityPoint, type ProStats } from "../../utils/audit/perfPro";
import { Fold } from "./Fold";
import { MARKET, signedRs } from "./happyStyle";
import { EST_COST_RS } from "../../utils/pageReport";

const PERIODS: [string, number | null][] = [
  ["7 d", 7],
  ["30 d", 30],
  ["90 d", 90],
  ["All", null],
];
const when = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

function Tile({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <div className="rounded-2xl bg-slate-50 px-1.5 py-1.5 text-center">
      <p className="text-[9px] font-black uppercase text-slate-500">{k}</p>
      <p className={`whitespace-nowrap text-[13px] font-black ${tone ?? "text-slate-800"}`}>{v}</p>
    </div>
  );
}

/** One line (cumulative net) with the drawdown below its running peak shaded; tap or hover for the call. */
function Equity({ pts: calls }: { pts: EquityPoint[] }) {
  const [hover, setHover] = useState<number | null>(null);
  if (calls.length < 2) return <p className="text-[11px] text-slate-500">The equity curve starts after two closed calls.</p>;
  // The curve starts at zero, before the first call.
  const pts: EquityPoint[] = [{ at: calls[0].at, eq: 0, dd: 0, netRs: 0, id: "start" }, ...calls];
  const W = 320;
  const H = 120;
  const pad = 6;
  const all = [0, ...pts.map((p) => p.eq), ...pts.map((p) => p.eq - p.dd)];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const y = (v: number) => pad + ((hi - v) / (hi - lo || 1)) * (H - 2 * pad);
  const x = (i: number) => pad + (i / (pts.length - 1)) * (W - 2 * pad);
  const line = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.eq).toFixed(1)}`).join("");
  const peak = pts.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.eq - p.dd).toFixed(1)}`).join("");
  const dd = `${peak}${pts.map((_, i) => `L${x(pts.length - 1 - i).toFixed(1)},${y(pts[pts.length - 1 - i].eq).toFixed(1)}`).join("")}Z`;
  const h = hover === null ? null : pts[hover];
  const onMove = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((px - pad) / (W - 2 * pad)) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  };
  return (
    <div className="space-y-1">
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full touch-none" role="img" aria-label="Equity curve of closed calls" onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => setHover(null)}>
        <line x1={pad} x2={W - pad} y1={y(0)} y2={y(0)} stroke="#CBD5E1" strokeWidth={1} strokeDasharray="3 3" />
        <path d={dd} fill="#F43F5E" opacity={0.18} />
        <path d={line} fill="none" stroke="#7C3AED" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {h && hover !== null && (
          <>
            <line x1={x(hover)} x2={x(hover)} y1={pad} y2={H - pad} stroke="#94A3B8" strokeWidth={1} />
            <circle cx={x(hover)} cy={y(h.eq)} r={4} fill="#7C3AED" stroke="#FFFFFF" strokeWidth={2} />
          </>
        )}
      </svg>
      <p className="min-h-[16px] text-[11px] font-bold text-slate-600">
        {h && hover ? `${when(h.at)} · this call ${signedRs(h.netRs)} · total ${signedRs(h.eq)}${h.dd < 0 ? ` · ${signedRs(h.dd)} below the peak` : " · at a new high"}` : `Total ${signedRs(calls[calls.length - 1].eq)} over ${calls.length} closed calls · shaded = drawdown below the running peak`}
      </p>
    </div>
  );
}

function Table({ title, rows }: { title: string; rows: [string, ProStats][] }) {
  if (!rows.length) return null;
  return (
    <div className="space-y-0.5">
      <p className="text-[10.5px] font-black uppercase tracking-wide text-slate-500">{title}</p>
      <table className="w-full text-[11px] tabular-nums">
        <thead>
          <tr className="text-[9.5px] text-slate-400">
            <th className="text-left font-bold">Name</th>
            <th className="text-right font-bold">Calls</th>
            <th className="text-right font-bold">Win %</th>
            <th className="text-right font-bold">PF</th>
            <th className="text-right font-bold">Net ₹</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, s]) => (
            <tr key={k} className="border-t border-slate-100">
              <td className="py-0.5 font-bold text-slate-700">{k}</td>
              <td className="text-right text-slate-600">{s.active ? `${s.closed}+${s.active}` : s.closed}</td>
              <td className="text-right font-black text-slate-800">{s.winPct === null ? "—" : `${s.winPct}%`}</td>
              <td className="text-right text-slate-700">{s.pf ?? "—"}</td>
              <td className={`text-right font-black ${s.netRs >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{signedRs(s.netRs)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function PerformancePro({ calls, regimeOf, strategyOf, now }: { calls: AuditCall[]; regimeOf: (c: AuditCall) => string | null; strategyOf?: (c: AuditCall) => string | null; now: number }) {
  const [scope, setScope] = useState<"happy" | "all">("happy");
  const [days, setDays] = useState<number | null>(null);
  const happy = useMemo(() => calls.filter((c) => c.key.startsWith("HAPPY-")), [calls]);
  const list = within(scope === "happy" ? happy : calls, days, now);
  const s = proStats(list);
  // Gross (before costs) and the estimated costs (the audit's ₹150 Crude / ₹200 NG a lot), never mixed with net.
  const closedList = list.filter((c) => c.netRs !== null);
  const costsRs = closedList.reduce((a, c) => a + EST_COST_RS[c.sym], 0);
  const side = (k: "CE" | "PE") => proStats(list.filter((c) => c.side === k));
  const ce = side("CE");
  const pe = side("PE");
  const curve = useMemo(() => equityCurve(list), [list]);
  const hs = proStats(happy);
  return (
    <Fold title="📈 Performance dashboard" hint={`Ai Happy ${hs.closed} closed · ${hs.winPct === null ? "—" : `${hs.winPct}%`} · PF ${hs.pf ?? "—"}${hs.unknown ? ` · ${hs.unknown} not scored (no exit price)` : ""}`}>
      <div className="flex flex-wrap gap-1">
        {(["happy", "all"] as const).map((k) => (
          <button key={k} type="button" onClick={() => setScope(k)} className={`rounded-full px-2.5 py-1 text-[11px] font-black ${scope === k ? "bg-violet-600 text-white" : "bg-slate-100 text-slate-600"}`}>
            {k === "happy" ? "Ai Happy" : "All pages"}
          </button>
        ))}
        <span className="mx-1 w-px bg-slate-200" />
        {PERIODS.map(([label, d]) => (
          <button key={label} type="button" onClick={() => setDays(d)} className={`rounded-full px-2.5 py-1 text-[11px] font-black ${days === d ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600"}`}>
            {label}
          </button>
        ))}
      </div>
      <div className="grid grid-cols-4 gap-1.5">
        <Tile k="Closed" v={String(s.closed)} />
        <Tile k="Running" v={String(s.active)} tone="text-blue-600" />
        <Tile k="Win %" v={s.winPct === null ? "—" : `${s.winPct}%`} />
        <Tile k="Net ₹" v={signedRs(s.netRs)} tone={s.netRs >= 0 ? "text-emerald-600" : "text-rose-600"} />
        <Tile k="Profit factor" v={s.pf === null ? "—" : String(s.pf)} />
        <Tile k="₹ a call" v={s.expectancy === null ? "—" : signedRs(s.expectancy)} />
        <Tile k="Max drawdown" v={s.maxDD ? signedRs(-s.maxDD) : "₹0"} tone="text-rose-600" />
        <Tile k="Losses in a row" v={String(s.maxLossStreak)} />
        <Tile k="CALL win %" v={ce.winPct === null ? "—" : `${ce.winPct}% (${ce.closed})`} tone="text-emerald-700" />
        <Tile k="PUT win %" v={pe.winPct === null ? "—" : `${pe.winPct}% (${pe.closed})`} tone="text-rose-600" />
        <Tile k="Gross ₹" v={signedRs(s.netRs + costsRs)} />
        <Tile k="Costs ₹ (est.)" v={signedRs(-costsRs)} tone="text-slate-500" />
      </div>
      {s.closed > 0 && <p className="text-[11px] text-slate-600">{`Average win ${s.avgWin === null ? "—" : signedRs(s.avgWin)} · average loss ${s.avgLoss === null ? "—" : signedRs(s.avgLoss)} · worst call ${s.worstRs === null ? "—" : signedRs(s.worstRs)}`}</p>}
      <Equity pts={curve} />
      {s.calls === 0 ? (
        <p className="text-[11.5px] text-slate-500">{scope === "happy" ? "No Ai Happy call recorded in this period yet — the tables fill in as calls close." : "No calls in this period."}</p>
      ) : (
        <>
          <Table title="CALL vs PUT" rows={groupStats(list, (c) => (c.side === "CE" ? "CALL (CE)" : "PUT (PE)"))} />
          <Table title="Crude vs Natural Gas" rows={groupStats(list, (c) => MARKET[c.sym].name)} />
          {scope === "all" && <Table title="By strategy (page)" rows={groupStats(list, (c) => c.page)} />}
          {scope === "happy" && strategyOf && <Table title="By strategy and setting" rows={groupStats(list, strategyOf)} />}
          <Table title="By timeframe" rows={groupStats(list, (c) => (c.tf === "—" ? "page's own" : c.tf))} />
          <Table title="By market regime (1h, when recorded)" rows={groupStats(list, regimeOf)} />
          <Table title="By entry time (IST)" rows={groupStats(list, hourLabel)} />
          <Table title="Daily (newest first)" rows={groupStats(list, dayLabel, "newest").slice(0, 10)} />
          <Table title="Weekly" rows={groupStats(list, weekLabel, "newest").slice(0, 8)} />
          <Table title="Monthly" rows={groupStats(list, monthLabel, "newest").slice(0, 12)} />
        </>
      )}
      <p className="text-[10px] leading-snug text-slate-400">LIVE PAPER RESULTS — the 10-year backtest is kept apart in "Why calls lost & strategy arena". Actual recorded results only (the permanent ledger plus the live logs), 1 lot a call, after estimated charges — never backtest numbers. "8+2" = 8 closed + 2 running. Profit factor = money won ÷ money lost. Max drawdown = the deepest fall of the running total below its peak. Ai Happy's calls are paper calls.</p>
    </Fold>
  );
}
