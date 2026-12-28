// The smaller Ai Happy panels: big news coming, Ai Happy's own calls today,
// and how it decides.

import type { NewsPulse } from "../../utils/newsPulse";
import { rupeesFor } from "../../utils/aiEdgeEngine";
import type { HappyDay } from "../../utils/happy/today";
import { StarBadge } from "../aichart/ChartPanels";
import { countdown, inr, istDate, MARKET, signedRs, type HappySym } from "./happyStyle";

const SYMS: HappySym[] = ["CRUDEOIL", "NATURALGAS"];

export interface HappyEvent {
  name: string;
  istLabel: string;
  minutesAway: number;
  atIso: string;
  moved: boolean;
}

export function HappyNews({ events, news }: { events: Record<HappySym, HappyEvent | null>; news: Record<HappySym, NewsPulse | null> }) {
  return (
    <section className="rounded-3xl bg-white p-3.5 shadow-md space-y-2">
      <p className="text-[13px] font-black text-slate-800">⏰ Big news coming</p>
      {SYMS.map((sym) => {
        const e = events[sym];
        if (!e) return null;
        const soon = e.minutesAway <= 60;
        return (
          <div key={sym} className={`flex items-center gap-2 rounded-2xl px-3 py-2 ${soon ? "bg-rose-50" : "bg-sky-50"}`}>
            <span className="text-[18px]" aria-hidden="true">
              {MARKET[sym].emoji}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-black text-slate-800">{e.name.replace("EIA Weekly ", "EIA ")}</p>
              <p className="text-[11px] text-slate-600">{`${istDate(e.atIso)}, ${e.istLabel}${e.moved ? " · holiday date" : ""}`}</p>
            </div>
            <span className={`text-[11px] font-black ${soon ? "text-rose-600" : "text-sky-700"}`}>{countdown(e.minutesAway)}</span>
          </div>
        );
      })}
      <p className="pt-1 text-[13px] font-black text-slate-800">📰 News mood</p>
      {SYMS.map((sym) => {
        const n = news[sym];
        const mood = !n?.available ? "no fresh news read" : n.net >= 10 ? `📈 leaning up (+${n.net})` : n.net <= -10 ? `📉 leaning down (${n.net})` : "😐 quiet";
        return (
          <div key={sym} className="rounded-2xl bg-amber-50 px-3 py-2">
            <p className="text-[12px] font-black text-slate-800">{`${MARKET[sym].emoji} ${MARKET[sym].name}: ${mood}`}</p>
            {n?.available && n.top && <p className="line-clamp-2 text-[11px] text-slate-600">{`“${n.top.headline}” — ${n.top.source}, ${n.top.ageMin} min ago`}</p>}
          </div>
        );
      })}
    </section>
  );
}

const RESULT: Record<string, string> = {
  running: "▶ running",
  target3_hit: "🏆 T3",
  stopped_after_t1: "✅ T1 after T2",
  stopped_breakeven: "😐 at entry",
  sl_hit: "🛑 stop",
  closed_eod: "🔔 day end",
  closed_manual: "closed",
  data_unknown: "⚠️ data incomplete — not counted",
};
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function HappyToday({ today }: { today: HappyDay }) {
  if (!today.list.length) return null;
  return (
    <section className="rounded-3xl bg-white p-3.5 shadow-md space-y-2">
      <p className="text-[13px] font-black text-slate-800">😊 Ai Happy's calls today</p>
      {today.list.map(({ sym, e }) => {
        const unknown = e.status === "data_unknown";
        const rs = e.closed && !unknown ? rupeesFor(e, sym) : null;
        return (
          <div key={e.id} className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2">
            <StarBadge code="H" side={e.optSide} size={22} />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-black text-slate-800">{`${MARKET[sym].emoji} ${e.strike} ${e.optSide} · bought ${inr(e.entry)}`}</p>
              <p className="text-[10.5px] text-slate-500">{`${hhmm(e.openedAt)} · ${RESULT[e.status] ?? e.status}`}</p>
            </div>
            <span className={`text-[12px] font-black ${rs === null ? "text-blue-600" : rs >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{unknown ? "—" : rs === null ? "live" : signedRs(rs)}</span>
          </div>
        );
      })}
    </section>
  );
}

export function HappyHow() {
  return (
    <details className="rounded-3xl bg-white p-3.5 shadow-md">
      <summary className="cursor-pointer text-[13px] font-black text-slate-800">🤔 How Ai Happy decides</summary>
      <ul className="mt-2 list-disc space-y-1 pl-4 text-[11.5px] leading-snug text-slate-600">
        <li>Every engine in the app was replayed on 2017–2026 Crude and Natural Gas history: signals only from finished candles, entry at the next candle, the option's time decay, the bid-ask spread both ways and every MCX charge. The results are in the audit above — losers included.</li>
        <li>Ai Happy calls ONLY on a strategy that passed the quant re-audit, CALL and PUT judged separately: its setting chosen on 2017–2020 only, then money made on 2021–2022 and on 2023–2026 (profit factor 1.2+), a positive walk-forward, drawdown under its profit, still positive without its best year, profitable under wider spreads, slippage and late entries or exits, a bootstrap bound above zero, and better than random timing. Of 192 Crude and 192 Natural Gas versions, one passed: Crude EMA momentum on 4-hour candles, CALL side only. It runs as a PAPER FORWARD TEST, not a real-money signal: its random-timing p (0.008) is not significant once every version tried is counted, 2023–2026 had been seen in earlier audits, and with MCX's exact expiry dates its 2023–2026 profit factor falls to 1.45. Only calls from 23 Dec 2026 on are a clean test.</li>
        <li>Even then a call needs every live check: the setup on its own timeframe's last finished candle (read only once its last 5-minute candle is in), the daily trend from the long daily history, enough fresh data, MCX open with an hour left, no EIA report from 30 minutes before to 15 after, not expiry day, a liquid option with a real premium, no other tested strategy pointing the other way, nothing already running, fewer than two stop-losses today — and (Pro) clean candles with no missing, impossible or duplicate ones, an option not far dearer than the backtest paid, and enough reward after costs for its tested win rate. Anything else is NO TRADE.</li>
        <li>The record shown is the backtest's 2023–2026 result with modelled option prices — a description, never a forecast or an invented percentage.</li>
        <li>Each paper call is followed with its tested exits on the futures — the stop, the stop to cost at 1R, the target, closed 15 minutes before the bell — and closed at the first real option price after the rule fires. Bid, ask and IV are saved at entry and exit so the option model can be checked. Premium levels are estimates (Black-76, each with a low–high range). Every closed call is kept for good in the ledger; one closed with no real exit price is not scored.</li>
        <li>From 20 closed calls the live record is judged against bounds worked out from the backtest: a strategy as good as its test is wrongly suspended only about 4% of the time within 200 calls. A suspended strategy makes no calls and is never swapped for another.</li>
        <li>No strategy can promise profit. If none passes, Ai Happy says so and stays out — that is the point.</li>
      </ul>
    </details>
  );
}
