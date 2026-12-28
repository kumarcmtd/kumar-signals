// The automatic signal audit: every Ai Happy call ever recorded, newest first,
// each opening to show everything it was and how it ended; CALL and PUT
// scored separately. Read-only -- the record is never edited or erased here.

import type { SignalRow, SideScore } from "../../utils/audit/signals";
import { sideScores } from "../../utils/audit/signals";
import { Fold } from "./Fold";
import { inr, MARKET, signedRs } from "./happyStyle";

const when = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const short = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const TONE: Record<SignalRow["outcome"], string> = {
  ACTIVE: "bg-blue-100 text-blue-700",
  "SL HIT": "bg-rose-100 text-rose-700",
  "T1 → COST": "bg-slate-100 text-slate-700",
  "T2 → T1 STOP": "bg-emerald-100 text-emerald-700",
  "T3 HIT": "bg-emerald-100 text-emerald-700",
  "DAY END": "bg-amber-100 text-amber-800",
  "CLOSED BY HAND": "bg-slate-100 text-slate-600",
  "DATA INCOMPLETE": "bg-amber-50 text-amber-800 ring-1 ring-amber-300",
};

function Side({ k, s }: { k: string; s: SideScore }) {
  return (
    <div className="rounded-2xl bg-slate-50 px-2 py-1.5 text-center">
      <p className="text-[9.5px] font-black uppercase text-slate-500">{k}</p>
      <p className="text-[14px] font-black text-slate-800">{s.winPct === null ? "—" : `${s.winPct}%`}</p>
      <p className="text-[10px] font-bold text-slate-500">{`${s.wins} won of ${s.closed} closed${s.signals - s.closed - s.unknown > 0 ? ` · ${s.signals - s.closed - s.unknown} running` : ""}${s.unknown ? ` · ${s.unknown} no exit price (not scored)` : ""}`}</p>
      <p className={`text-[11px] font-black ${s.netRs >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{s.closed ? signedRs(s.netRs) : "—"}</p>
    </div>
  );
}

function Item({ r }: { r: SignalRow }) {
  const dec = (r.underlying ?? 1000) < 1000 ? 2 : 0;
  const f = (label: string, v: string) => (
    <p>
      <b className="text-slate-500">{label}:</b> {v}
    </p>
  );
  return (
    <details className="rounded-2xl border border-slate-100 px-2.5 py-1.5">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11.5px]">
        <span className="whitespace-nowrap font-bold text-slate-500">{short(r.openedAt)}</span>
        <span className="whitespace-nowrap font-black text-slate-800">{`${MARKET[r.sym].emoji} ${r.strike} ${r.side}`}</span>
        <span className={`ml-auto whitespace-nowrap rounded-full px-1.5 py-0.5 text-[10px] font-black ${TONE[r.outcome]}`}>{r.outcome}</span>
        <span className={`w-[62px] text-right font-black ${r.netRs === null ? "text-slate-400" : r.netRs >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{r.netRs === null ? "open" : signedRs(r.netRs)}</span>
      </summary>
      <div className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-slate-700">
        {f("Signal ID", r.id)}
        {f("Time (IST)", `${when(r.openedAt)}${r.closedAt ? ` → closed ${when(r.closedAt)}` : ""}`)}
        {f("Instrument", `${MARKET[r.sym].name} ${r.strike} ${r.side} — ${r.kind}`)}
        {f("Strategy · timeframe", `${r.strategy} · ${r.tf}`)}
        {f("Entry · SL", `${inr(r.entry)} · ${inr(r.stop)}`)}
        {f("Targets", `T1 ${inr(r.targets[0])}${r.targetsHit[0] ? " ✓" : ""} · T2 ${inr(r.targets[1])}${r.targetsHit[1] ? " ✓" : ""} · T3 ${inr(r.targets[2])}${r.targetsHit[2] ? " ✓" : ""}`)}
        {r.underlying !== null && f("Futures levels", `signal ${inr(r.underlying, dec)} · stop ${r.stopU === null ? "—" : inr(r.stopU, dec)}${r.targetsU ? ` · T1 ${inr(r.targetsU[0], dec)} · T2 ${inr(r.targetsU[1], dec)} · T3 ${inr(r.targetsU[2], dec)}` : ""}`)}
        {f("Market regime (1h)", r.regime ?? "not recorded (call made before the regime was stored)")}
        {f("Tested win rate", r.testedWinPct === null ? "not recorded" : `${r.testedWinPct}% out of sample — a tested fact, not a forecast`)}
        {f("Data timestamp", r.dataAt === null ? "not recorded" : `last finished candle closed ${when(r.dataAt)}`)}
        {f("Outcome", `${r.outcome}${r.exitPrice !== null ? ` at ${inr(r.exitPrice)}` : ""}${r.netRs !== null ? ` · ${signedRs(r.netRs)} a lot after charges` : ""}`)}
        {f("Record", `${r.paper ? "PAPER call — not an executed trade" : "call"} · ${r.archived ? "kept for good in the server ledger" : "in the live log (archived when it closes)"}`)}
      </div>
    </details>
  );
}

export function SignalAudit({ rows }: { rows: SignalRow[] }) {
  const sides = sideScores(rows);
  const hint = rows.length ? `${rows.length} signal${rows.length > 1 ? "s" : ""} · CALL ${sides.CALL.winPct ?? "—"}% · PUT ${sides.PUT.winPct ?? "—"}%` : "no signals yet";
  return (
    <Fold title="🧾 Signal audit" hint={hint}>
      <div className="grid grid-cols-2 gap-1.5">
        <Side k="CALL (CE) accuracy" s={sides.CALL} />
        <Side k="PUT (PE) accuracy" s={sides.PUT} />
      </div>
      {rows.length === 0 ? (
        <p className="text-[11.5px] text-slate-500">No Ai Happy signal has been recorded yet. Each one will appear here the moment the server records it, and stay for good.</p>
      ) : (
        <div className="space-y-1">
          {rows.slice(0, 60).map((r) => (
            <Item key={`${r.key}:${r.id}`} r={r} />
          ))}
        </div>
      )}
      <p className="text-[10px] leading-snug text-slate-400">Every Ai Happy signal with its ID, IST time, instrument, CALL/PUT, strategy, levels, regime, timeframe, tested win rate, data timestamp and outcome (SL hit, T1/T2/T3, day end, closed by hand, still active). Read from the permanent server ledger and the live log — never edited or erased. These are PAPER calls: recorded and scored, not executed trades. Win = money made after estimated charges, 1 lot.</p>
    </Fold>
  );
}
