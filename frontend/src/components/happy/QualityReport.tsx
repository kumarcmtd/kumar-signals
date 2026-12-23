// Ai Happy quality report (second-level forensic audit, 23 Dec 2026): three datasets kept strictly apart --
// HISTORICAL BACKTEST, INDEPENDENT VALIDATION and LIVE PAPER PERFORMANCE (utils/audit/quality.ts).
// Read-only: it changes no call, no record and no other panel.

import { qualityView } from "../../utils/audit/quality";
import type { LiveRecord } from "../../utils/strategy/liveMonitor";
import { Fold } from "./Fold";
import { signedRs } from "./happyStyle";

const rs = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
const dateText = (iso: string) => new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function QualityReport({ records }: { records: Record<string, LiveRecord> }) {
  const q = qualityView(records);
  const f = q.independent;
  const live = q.live;
  return (
    <Fold title="🧪 Quality report" hint={`${q.status} · audit ${dateText(f.date)}`}>
      <p className="rounded-2xl bg-rose-50 px-3 py-2 text-[12px] font-black text-rose-800">{`Validation status: ${q.status}.${q.withdrawn ? ` Crude CALL was withdrawn on ${dateText(q.withdrawn.on)}: it ${q.withdrawn.reason}.` : ""} Natural Gas: no strategy qualified (0 of ${f.gate.cells}).`}</p>

      <div className="space-y-1 rounded-2xl bg-amber-50 p-2.5 text-[11px] leading-snug text-amber-950">
        <p className="text-[11.5px] font-black tracking-wide">HISTORICAL BACKTEST · as recorded</p>
        {q.historical ? (
          <>
            <p>{`Crude CALL · EMA momentum · 4-hour. Sample: ${q.historical.calls} backtest calls, 2017–2026.`}</p>
            <p>{`${q.historical.periods.map(([p, n, pf]) => `${p}: ${n} calls, PF ${pf}`).join(" · ")} · last period net ${signedRs(q.historical.oosNetRs)}.`}</p>
          </>
        ) : (
          <p>No backtested strategy on record.</p>
        )}
        <p className="text-[10px] text-amber-800">Modelled option prices; the backtest's approximate expiry dates and yearly USDINR. Not proof of future profit.</p>
      </div>

      <div className="space-y-1 rounded-2xl bg-slate-50 p-2.5 text-[11px] leading-snug text-slate-800">
        <p className="text-[11.5px] font-black tracking-wide">{`INDEPENDENT VALIDATION · ${f.passed ? "PASSED" : "FAILED"}`}</p>
        <p>{`Corrected data (MCX's expiry rule, no yearly USDINR jump, entry 5 min late): ${f.corrected.all.calls} calls, PF ${f.corrected.all.pf} (95% range ${f.corrected.all.pfLo}–${f.corrected.all.pfHi}), ${rs(f.corrected.all.avgRs)} a call (${rs(f.corrected.all.avgLo)} to ${rs(f.corrected.all.avgHi)}), max drawdown ${rs(f.corrected.all.maxDD)}.`}</p>
        <p>{`By period: ${f.corrected.periods.map(([p, n, pf, net]) => `${p} ${n} calls, PF ${pf}, ${signedRs(net)}`).join(" · ")}. 2023–26 chance of no edge: ${Math.round(f.corrected.oos.pNoEdge * 100)}%.`}</p>
        <p>{`The same gate on corrected data: ${f.gate.crude} of ${f.gate.cells} Crude and ${f.gate.gas} of ${f.gate.cells} Natural Gas settings pass (this one fails "${f.gate.liveSettingFailed}"). Adjusted for every version tried: p ${f.searchAdjustedP.corrected}. Choosing the setting each year on earlier years only, 2023–26: ${f.selection.calls} calls, PF ${f.selection.pf}, ${signedRs(f.selection.net)}.`}</p>
        <p>{`No look-ahead found: ${f.lookAhead.crude[1].toLocaleString("en-IN")} of ${f.lookAhead.crude[0].toLocaleString("en-IN")} Crude decisions identical when recomputed from only the data known at the time.`}</p>
        <p className="text-[10px] text-slate-500">Modelled option prices (no MCX option history exists); an IV fall of 10% during the trade turns every period into a loss.</p>
      </div>

      <div className="space-y-1 rounded-2xl bg-sky-50 p-2.5 text-[11px] leading-snug text-sky-950">
        <p className="text-[11.5px] font-black tracking-wide">LIVE PAPER PERFORMANCE · recorded paper calls</p>
        <p>{`${live.calls} paper calls · ${live.closed} closed with a real exit price · ${live.unknown} unknown exits (left out of every number).`}</p>
        {live.available ? (
          <p>{`Profit factor ${live.pf ?? "—"} · net after spread and charges ${signedRs(live.netRs ?? 0)} · max drawdown ${rs(live.maxDD ?? 0)}${live.winPct !== null ? ` · won ${live.winPct}%` : ""}.`}</p>
        ) : (
          <p>Live profit factor, net and drawdown: DATA UNAVAILABLE (no closed paper call with a real exit price yet).</p>
        )}
        <p>{`Live record status: ${live.status} — ${live.reason}`}</p>
      </div>

      <p className="text-[10.5px] font-bold text-slate-500">{`Last successful audit: ${dateText(f.date)} · GitHub run ${f.run} · commit ${f.commit}. The three boxes are separate datasets and are never added together.`}</p>
    </Fold>
  );
}
