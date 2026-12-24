// AI-BEST live pulse: the MCX future (the execution reference) from finished 1-minute candles, the order book's
// best bid / ask and the exchange's own VWAP, today's and the previous session's high / low, the 1- and 5-minute
// ATR, the slower trends (context only), the global benchmarks and the session windows -- each with its time.

import type { GlobalQuote, MarketDepthSnapshot } from "../../types";
import type { BestView } from "../../utils/aiBest/engine";
import type { Bar } from "../../utils/strategy/series";
import { istDay } from "../../utils/aiBest/levels";
import { ago, clock, pct, px } from "./look";

const TREND: Record<string, string> = { up: "⬆️ up", down: "⬇️ down", range: "↔️ range", unknown: "—" };
const GLOBAL: Record<string, string> = { "CL=F": "WTI", "BZ=F": "Brent", "NG=F": "Henry Hub" };

function Cell({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <div className="rounded-xl bg-slate-50 px-2 py-1">
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{k}</p>
      <p className="text-[13px] font-black text-slate-900">{v}</p>
      {sub && <p className="text-[10px] font-semibold text-slate-500">{sub}</p>}
    </div>
  );
}

export function BestPulse({ v, bars1, depth, globals }: { v: BestView; bars1: Bar[]; depth: MarketDepthSnapshot | null; globals: GlobalQuote[] | null }) {
  const last = bars1[bars1.length - 1];
  const prevDay = last ? [...bars1].reverse().find((b) => istDay(b.t) < istDay(last.t)) : undefined;
  const chg = last && prevDay ? ((last.c - prevDay.c) / prevDay.c) * 100 : null;
  const spread = depth?.bestBid && depth?.bestAsk ? depth.bestAsk - depth.bestBid : null;
  const s = v.session;
  return (
    <section className="rounded-3xl bg-white/95 p-3.5 shadow-md ring-1 ring-slate-100">
      <div className="flex items-baseline gap-2">
        <p className="text-[13px] font-black text-slate-800">📡 Live pulse</p>
        <p className="ml-auto text-[11px] font-bold text-slate-500">last 1-min candle {ago(v.now, v.asOf)}</p>
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        <Cell k="MCX future" v={px(v.price)} sub={chg === null ? "change —" : `${pct(chg)} vs prev. close`} />
        <Cell k="Bid / ask" v={depth?.bestBid && depth?.bestAsk ? `${px(depth.bestBid)} / ${px(depth.bestAsk)}` : "—"} sub={spread !== null ? `spread ${px(spread)}` : "order book unavailable"} />
        <Cell k="VWAP" v={px(v.vwap)} sub={depth?.averagePrice ? `exchange ${px(depth.averagePrice)}` : "from 1-min candles"} />
        <Cell k="Day high / low" v={v.day ? `${px(v.day.dayHigh)} / ${px(v.day.dayLow)}` : "—"} />
        <Cell k="Prev. high / low" v={v.day?.pdh != null && v.day?.pdl != null ? `${px(v.day.pdh)} / ${px(v.day.pdl)}` : "—"} />
        <Cell k="ATR 1m / 5m" v={`${px(v.atr1)} / ${px(v.atr5)}`} />
      </div>
      <p className="mt-2 text-[11px] font-bold text-slate-600">
        Context (never blocks a fast setup): {v.context.map((c) => `${c.tf >= 60 ? `${c.tf / 60}h` : `${c.tf}m`} ${TREND[c.trend]}`).join(" · ")}
      </p>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {(globals ?? [])
          .filter((g) => GLOBAL[g.symbol])
          .map((g) => (
            <Cell key={g.symbol} k={GLOBAL[g.symbol]} v={g.price !== null ? `$${px(g.price)}` : "—"} sub={g.error ? "unavailable" : `${pct(g.changePercent)}${g.asOf ? ` · ${clock(Date.parse(g.asOf))}` : ""}`} />
          ))}
      </div>
      <p className="mt-1.5 text-[10.5px] font-semibold text-slate-500">USDINR is not in the app's feeds, so it is not shown; the MCX price above is the execution reference.</p>
      <div className="mt-2 rounded-2xl bg-indigo-50/70 p-2">
        <p className="text-[11.5px] font-black text-indigo-900">
          🕒 {s.open ? `MCX open — closes ${s.closeLabel} IST (${s.minutesToClose} min)` : `MCX closed — today's close ${s.closeLabel} IST`}
          {s.lastEntryPassed ? " · last 30 min: no new entries" : ""}
        </p>
        <ul className="mt-1 space-y-0.5">
          {s.windows.map((w) => (
            <li key={w.label} className={`text-[10.5px] font-semibold ${w.now ? "font-black text-indigo-800" : "text-slate-600"}`} title={w.why}>
              {w.now ? "▶ " : ""}
              {w.label}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-[10px] font-semibold text-slate-500">Exchange holidays are not in the calendar: no fresh candles = no signal.</p>
      </div>
    </section>
  );
}
