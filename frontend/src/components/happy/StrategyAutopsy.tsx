// Strategy Autopsy: every closed Ai Happy call taken apart -- the market and
// the option at entry, how it ended, why it won or lost, how it compares with
// the test -- and a 7-day report of the conditions that cost the most. It
// explains only: no setting is changed from recent results.

import type { Autopsy, WeeklyReport } from "../../utils/audit/autopsy";
import { Fold } from "./Fold";
import { MARKET, signedRs } from "./happyStyle";

const when = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const TONE = { won: "text-emerald-600", lost: "text-rose-600", flat: "text-slate-500" } as const;

function Week({ w }: { w: WeeklyReport }) {
  return (
    <div className="space-y-1 rounded-2xl bg-violet-50 p-2.5 text-[11px] leading-snug text-violet-950">
      <p className="text-[12px] font-black">{`Last 7 days: ${w.closed} closed, ${w.lost} lost, net ${signedRs(w.netRs)}`}</p>
      {w.closed === 0 ? (
        <p>No Ai Happy call closed this week.</p>
      ) : (
        <>
          <p className="font-black">Most damaging conditions at entry</p>
          {w.conditions.length === 0 ? <p>None of the watched conditions was present.</p> : w.conditions.slice(0, 5).map(([k, l, n, rs]) => <p key={k}>{`• ${k}: ${l} of ${n} lost (${signedRs(rs)})`}</p>)}
          <p className="font-black">How the losses happened</p>
          {w.hows.length === 0 ? <p>No losing call.</p> : w.hows.map(([k, n, rs]) => <p key={k}>{`• ${k}: ${n} (${signedRs(rs)})`}</p>)}
        </>
      )}
    </div>
  );
}

function Item({ a }: { a: Autopsy }) {
  const x = a.entry;
  const lot = a.sym === "CRUDEOIL" ? 100 : 1250;
  return (
    <details className="rounded-2xl border border-slate-100 px-2.5 py-1.5">
      <summary className="flex cursor-pointer list-none items-center gap-1.5 text-[11.5px]">
        <span className="whitespace-nowrap font-bold text-slate-500">{when(a.openedAt)}</span>
        <span className="whitespace-nowrap font-black text-slate-800">{`${MARKET[a.sym].emoji} ${a.strike} ${a.side}`}</span>
        <span className={`ml-auto whitespace-nowrap font-black ${TONE[a.result]}`}>{signedRs(a.netRs)}</span>
      </summary>
      <div className="mt-1.5 space-y-0.5 text-[11px] leading-snug text-slate-700">
        <p>
          <b>How it ended:</b> {a.how}
        </p>
        {x ? (
          <>
            <p>
              <b>At entry:</b> {`RSI ${x.rsi ?? "—"} · ADX ${x.adx ?? "—"} · ATR ${x.atr ?? "—"} · ${x.ext ?? "—"} ATR past EMA20 · ${x.vwapSide > 0 ? "above" : x.vwapSide < 0 ? "below" : "at"} VWAP · volume ${x.volRatio ?? "—"}× · higher trend ${x.htf > 0 ? "up" : x.htf < 0 ? "down" : "flat"} · ${a.regime ?? "regime not recorded"}`}
            </p>
            <p>
              <b>Option at entry:</b> {`IV ${x.iv ?? "—"}% · Δ ${x.delta ?? "—"} · Γ ${x.gamma ?? "—"} · decay ${x.thetaSession != null ? `₹${Math.abs(Math.round(x.thetaSession * lot)).toLocaleString("en-IN")} a lot per session` : "—"} · vega ${x.vega != null ? `₹${Math.round(x.vega * lot).toLocaleString("en-IN")} a lot per IV point` : "—"}${a.pricing ? ` · levels: ${a.pricing}` : ""}`}
            </p>
          </>
        ) : (
          <p className="text-slate-500">Entry details were not recorded (the call was made before the autopsy existed).</p>
        )}
        {a.flags.length > 0 && (
          <p>
            <b>Conditions present:</b> {a.flags.join(" · ")}
          </p>
        )}
        <p>
          <b>Against the test:</b> {a.vsTested.join(" · ")}
        </p>
      </div>
    </details>
  );
}

export function StrategyAutopsy({ list, week }: { list: Autopsy[]; week: WeeklyReport }) {
  const lost = list.filter((a) => a.result === "lost").length;
  return (
    <Fold title="🔍 Strategy autopsy" hint={list.length ? `${list.length} closed · ${lost} lost · 7-day report` : "no closed call yet"}>
      <Week w={week} />
      {list.length === 0 ? (
        <p className="text-[11.5px] text-slate-500">Every Ai Happy call will be taken apart here when it closes: the indicators, the option's Greeks and IV at entry, how it ended and why.</p>
      ) : (
        <div className="space-y-1">
          {list.slice(0, 20).map((a) => (
            <Item key={a.id} a={a} />
          ))}
        </div>
      )}
      <p className="text-[10px] leading-snug text-slate-400">Explains only — it never changes a validated setting. A new rule (for example, skipping calls against the higher trend, which lost most often in the 10-year test) must pass the full historical audit before it is used. Rupees: 1 lot, live premiums, spread and charges as tested.</p>
    </Fold>
  );
}
