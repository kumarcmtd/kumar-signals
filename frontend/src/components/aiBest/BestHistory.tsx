// AI-BEST signal history (this phone only) with a replay of each signal: the 1-minute future from just before the
// trigger to the exit, against its stop, T1 and target. Outcomes are PAPER, replayed on the futures path with
// Black-76 premiums -- not broker fills. Losses are shown exactly like wins.

import { useState } from "react";
import { useAiBest } from "../../store/aiBestStore";
import { historyStats, type BestSignal } from "../../utils/aiBest/history";
import { SETUP_LABEL, type SetupId } from "../../utils/aiBest/kit";
import type { Bar } from "../../utils/strategy/series";
import { dayClock, px, rs, sideLook } from "./look";

const STATUS: Record<BestSignal["status"], string> = { open: "OPEN", target: "TARGET", stop: "STOP", time: "TIME EXIT", breakeven: "STOP AT COST", unknown: "UNKNOWN" };

function Replay({ s, bars1, now }: { s: BestSignal; bars1: Bar[]; now: number }) {
  const end = s.exitAt ?? now;
  const path = bars1.filter((b) => b.t >= s.at - 10 * 60_000 && b.t <= end);
  if (path.length < 3) return <p className="text-[10.5px] font-semibold text-slate-500">The 1-minute candles for this signal are no longer loaded (the feed keeps two sessions).</p>;
  const lines = [s.futStop, s.fut, s.futT1, s.futTarget];
  const hi = Math.max(...path.map((b) => b.h), ...lines);
  const lo = Math.min(...path.map((b) => b.l), ...lines);
  const W = 300;
  const H = 110;
  const x = (i: number) => (i / (path.length - 1)) * W;
  const y = (p: number) => H - ((p - lo) / (hi - lo || 1)) * H;
  const at = path.findIndex((b) => b.t >= s.at);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="mt-1 h-28 w-full rounded-2xl bg-gradient-to-br from-slate-50 to-indigo-50" role="img" aria-label="Replay of the future after the signal">
      {[
        [s.futStop, "#e11d48", "stop"],
        [s.futT1, "#6366f1", "T1"],
        [s.futTarget, "#059669", "target"],
      ].map(([p, c, label]) => (
        <g key={label as string}>
          <line x1={0} x2={W} y1={y(p as number)} y2={y(p as number)} stroke={c as string} strokeDasharray="4 3" strokeWidth={1} />
          <text x={W - 2} y={y(p as number) - 2} textAnchor="end" fontSize={8} fill={c as string}>
            {label as string}
          </text>
        </g>
      ))}
      {at >= 0 && <line x1={x(at)} x2={x(at)} y1={0} y2={H} stroke="#94a3b8" strokeWidth={1} />}
      <polyline points={path.map((b, i) => `${x(i)},${y(b.c)}`).join(" ")} fill="none" stroke="#7c3aed" strokeWidth={1.8} />
    </svg>
  );
}

export function BestHistory({ bars1, now, sym }: { bars1: Bar[]; now: number; sym: string }) {
  const signals = useAiBest((s) => s.signals);
  const clear = useAiBest((s) => s.clear);
  const [open, setOpen] = useState<string | null>(null);
  const st = historyStats(signals);
  if (!signals.length) return <p className="text-[11.5px] font-semibold text-slate-500">No AI-BEST signal yet on this phone. Every TRIGGERED signal is kept here with its paper outcome.</p>;
  return (
    <div className="space-y-2">
      <p className="rounded-2xl bg-gradient-to-r from-indigo-50 to-fuchsia-50 px-2.5 py-1.5 text-[11.5px] font-bold text-slate-700">
        📊 {st.n} signals · {st.done} closed ({st.wins} in profit) · paper P&L {rs(st.pnlRs)} · {st.open} open · {st.unknown} unknown. Paper outcomes on the futures path with modelled premiums — not broker fills.
      </p>
      <ul className="space-y-1.5">
        {signals.slice(0, 30).map((s) => (
          <li key={s.id} className={`rounded-2xl border-l-4 p-2 ${s.v2 ? "border-fuchsia-400 bg-fuchsia-50/50" : "border-indigo-300 bg-indigo-50/40"}`}>
            <button type="button" className="w-full text-left" onClick={() => setOpen(open === s.id ? null : s.id)} aria-expanded={open === s.id}>
              <div className="flex flex-wrap items-center gap-1.5">
                <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-black ${sideLook(s.side)}`}>{s.side}</span>
                <span className="text-[11.5px] font-black text-slate-800">
                  {s.sym === "CRUDEOIL" ? "🛢️ Crude" : "🔥 NG"} · {s.v2 ? `V2 ${s.v2.engine} · ${s.v2.label}` : SETUP_LABEL[s.setup as SetupId]} · {s.tf}m · score {s.score}
                </span>
                <span className={`ml-auto rounded-full px-2 py-0.5 text-[10px] font-black ${s.status === "target" ? "bg-gradient-to-r from-emerald-400 to-teal-400 text-white" : s.status === "stop" ? "bg-gradient-to-r from-rose-400 to-pink-400 text-white" : s.status === "breakeven" ? "bg-sky-100 text-sky-800" : "bg-slate-200 text-slate-700"}`}>{STATUS[s.status]}</span>
              </div>
              <p className="mt-0.5 text-[10.5px] font-semibold text-slate-600">
                {dayClock(s.at)} · {s.option} · entry ₹{px(s.buy)} · target ₹{px(s.target)} · stop ₹{px(s.stop)} · {s.pnlRs !== undefined ? `paper ${rs(s.pnlRs)}` : "running"}
                {s.validated ? "" : " · not validated"}
              </p>
            </button>
            {open === s.id && (s.sym === sym ? <Replay s={s} bars1={bars1} now={now} /> : <p className="text-[10.5px] font-semibold text-slate-500">Open the {s.sym === "CRUDEOIL" ? "Crude Oil" : "Natural Gas"} tab to replay it.</p>)}
          </li>
        ))}
      </ul>
      <button
        type="button"
        className="rounded-full bg-slate-100 px-3 py-1 text-[11px] font-bold text-slate-600"
        onClick={() => {
          if (window.confirm("Clear AI-BEST's signal history on this phone? This cannot be undone.")) clear();
        }}
      >
        Clear history
      </button>
    </div>
  );
}
