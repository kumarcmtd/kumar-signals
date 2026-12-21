// The smaller Ai Happy panels: big news coming, who to trust, Ai Happy's own
// calls today, and how it decides.

import type { NewsPulse } from "../../utils/newsPulse";
import type { PageScore } from "../../utils/callMarks";
import { MIN_SAMPLE, rupeesFor } from "../../utils/aiEdgeEngine";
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

const MEDAL = ["🥇", "🥈", "🥉"];

export function HappyTrust({ scores }: { scores: PageScore[] }) {
  // Ai Happy follows these pages, so it is not one of them here. Pages that
  // made money come first; a high success rate with a rupee loss comes after.
  const group = (s: PageScore) => (s.won + s.stopped >= MIN_SAMPLE ? (s.netRs > 0 ? 0 : 1) : 2);
  const rows = scores
    .filter((s) => s.page !== "Ai Happy")
    .map((s, i) => ({ s, i }))
    .sort((a, b) => group(a.s) - group(b.s) || a.i - b.i)
    .map((x) => x.s)
    .slice(0, 8);
  return (
    <section className="rounded-3xl bg-white p-3.5 shadow-md space-y-2">
      <p className="text-[13px] font-black text-slate-800">🏆 Who to trust · last 30 days</p>
      {rows.length === 0 ? (
        <p className="text-[11.5px] text-slate-500">No finished calls in the last 30 days yet.</p>
      ) : (
        <div className="space-y-1">
          {rows.map((s, i) => {
            const proven = s.won + s.stopped >= MIN_SAMPLE;
            const medal = proven && s.netRs > 0 && i < 3;
            return (
              <div key={s.page} className={`flex items-center gap-2 rounded-2xl px-2.5 py-1.5 ${medal ? "bg-gradient-to-r from-amber-50 to-pink-50" : "bg-slate-50"}`}>
                <span className="w-6 text-center text-[16px]">{medal ? MEDAL[i] : "·"}</span>
                <StarBadge code={s.code} size={22} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[12.5px] font-black text-slate-700">{s.page}</span>
                  <span className={`block text-[10.5px] font-bold ${s.netRs >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{`${signedRs(s.netRs)} a lot`}</span>
                </span>
                <span className={`text-[15px] font-black ${proven ? "text-slate-800" : "text-slate-400"}`}>{s.winPct === null ? "—" : `${s.winPct}%`}</span>
                <span className="w-14 text-right text-[11px] text-slate-500">
                  <b className="text-emerald-600">{s.won}</b> / <b className="text-rose-500">{s.stopped}</b>
                </span>
              </div>
            );
          })}
        </div>
      )}
      <p className="text-[10px] leading-snug text-slate-400">{`Both markets. Success = calls that went on to T2 or T3, out of those that did or hit the stop first — the same count as each page's report. Rupees = what its closed calls made, 1 lot each, after costs. Grey = under ${MIN_SAMPLE} finished calls. Medals only for pages that made money; Ai Happy copies levels only from those.`}</p>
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
};
const hhmm = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

export function HappyToday({ today }: { today: HappyDay }) {
  if (!today.list.length) return null;
  return (
    <section className="rounded-3xl bg-white p-3.5 shadow-md space-y-2">
      <p className="text-[13px] font-black text-slate-800">😊 Ai Happy's calls today</p>
      {today.list.map(({ sym, e }) => {
        const rs = e.closed ? rupeesFor(e, sym) : null;
        return (
          <div key={e.id} className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2">
            <StarBadge code="H" side={e.optSide} size={22} />
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-black text-slate-800">{`${MARKET[sym].emoji} ${e.strike} ${e.optSide} · bought ${inr(e.entry)}`}</p>
              <p className="text-[10.5px] text-slate-500">{`${hhmm(e.openedAt)} · ${RESULT[e.status] ?? e.status}`}</p>
            </div>
            <span className={`text-[12px] font-black ${rs === null ? "text-blue-600" : rs >= 0 ? "text-emerald-600" : "text-rose-600"}`}>{rs === null ? "live" : signedRs(rs)}</span>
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
        <li>It keeps AI-Shoot, Ai20-20, AI-Test V2 and Ai-Today running while you are here, and reads every page's running call — plus Best Call, Ai Lite, Super Fast and the Trade Card's six checks.</li>
        <li>Each page counts as much as its own record on that market over the last 30 days — but a page that lost money counts little, however often it "won". A page with few results counts a little.</li>
        <li>BUY only when the chart check (the Trade Card: trend, candles, strength, news, zone, OI) says TRADE on that side AND a page agrees, and no page with a good record says the opposite. If the chart agrees on the side but says wait, Ai Happy shows GET READY.</li>
        <li>The levels are copied only from a page that made money lately (else the Trade Card's own plan), with the stop no more than 20% below the entry and at least as much to gain at T2.</li>
        <li>No new call 20 minutes before or 10 minutes after an EIA report, in the last 30 minutes of MCX, on option expiry day, for an hour after a stop-loss on that market, or after two stop-losses in a day.</li>
        <li>Each call is followed like every page's: at T1 book half and move the stop to entry; at T2 the stop moves to T1; T3 is the full target; day end closes it.</li>
        <li>It is a summary of the pages, not a promise — always keep the stop, and start with one lot.</li>
      </ul>
    </details>
  );
}
