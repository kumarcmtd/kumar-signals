// AI-BEST live pulse: the MCX future (the execution reference) from finished 1-minute candles, the order book's
// best bid / ask and the exchange's own VWAP, today's and the previous session's high / low, the 1- and 5-minute
// ATR, the slower trends (context only), the global benchmarks and the session windows -- each with its time.

import type { GlobalQuote, MarketDepthSnapshot } from "../../types";
import type { BestView } from "../../utils/aiBest/engine";
import type { Freshness } from "../../utils/aiBest/freshness";
import type { Bar } from "../../utils/strategy/series";
import { istDay } from "../../utils/aiBest/levels";
import { ago, clock, pct, px } from "./look";

const TREND: Record<string, string> = { up: "⬆️ up", down: "⬇️ down", range: "↔️ range", unknown: "—" };
const GLOBAL: Record<string, string> = { "CL=F": "🛢️ WTI", "BZ=F": "🌍 Brent", "NG=F": "🔥 Henry Hub" };

function Cell({ k, v, sub, tint }: { k: string; v: string; sub?: string; tint: string }) {
  return (
    <div className={`rounded-2xl px-2 py-1.5 ${tint}`}>
      <p className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{k}</p>
      <p className="text-[13px] font-black text-slate-900">{v}</p>
      {sub && <p className="text-[10px] font-semibold text-slate-500">{sub}</p>}
    </div>
  );
}

/** stale = MCX open but the newest 1-minute candle is old: the box says STALE DATA and the price is marked not live. */
export function BestPulse({ v, bars1, depth, globals, stale = null }: { v: BestView; bars1: Bar[]; depth: MarketDepthSnapshot | null; globals: GlobalQuote[] | null; stale?: Freshness | null }) {
  const last = bars1[bars1.length - 1];
  const prevDay = last ? [...bars1].reverse().find((b) => istDay(b.t) < istDay(last.t)) : undefined;
  const chg = last && prevDay ? ((last.c - prevDay.c) / prevDay.c) * 100 : null;
  const spread = depth?.bestBid && depth?.bestAsk ? depth.bestAsk - depth.bestBid : null;
  const s = v.session;
  return (
    <section className="rounded-3xl bg-white p-3.5 shadow-md ring-2 ring-sky-200">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-2xl bg-gradient-to-br from-sky-400 to-cyan-500 text-[15px] shadow-sm" aria-hidden="true">
          📡
        </span>
        <p className="text-[13.5px] font-black text-sky-800">{stale ? "Pulse — STALE DATA" : "Live pulse"}</p>
        {stale ? (
          <p className="ml-auto rounded-full bg-amber-100 px-2 py-0.5 text-[10.5px] font-black text-amber-900">{stale.lastStart === null ? "no 1-min candles" : `last candle ${clock(stale.lastStart)} IST · ${stale.ageMin} min old`}</p>
        ) : (
          <p className="ml-auto rounded-full bg-sky-50 px-2 py-0.5 text-[10.5px] font-bold text-sky-800">last 1-min candle {ago(v.now, v.asOf)}</p>
        )}
      </div>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        <Cell tint="bg-gradient-to-br from-indigo-50 to-violet-50" k="MCX future" v={px(v.price)} sub={stale ? `as of ${clock(stale.lastEnd)} IST — not live` : chg === null ? "change —" : `${pct(chg)} vs prev. close`} />
        <Cell tint="bg-gradient-to-br from-sky-50 to-cyan-50" k="Bid / ask" v={depth?.bestBid && depth?.bestAsk ? `${px(depth.bestBid)} / ${px(depth.bestAsk)}` : "—"} sub={spread !== null ? `spread ${px(spread)}` : "order book unavailable"} />
        <Cell tint="bg-gradient-to-br from-violet-50 to-fuchsia-50" k="VWAP" v={px(v.vwap)} sub={depth?.averagePrice ? `exchange ${px(depth.averagePrice)}` : "from 1-min candles"} />
        <Cell tint="bg-gradient-to-br from-emerald-50 to-teal-50" k="Day high / low" v={v.day ? `${px(v.day.dayHigh)} / ${px(v.day.dayLow)}` : "—"} />
        <Cell tint="bg-gradient-to-br from-amber-50 to-orange-50" k="Prev. high / low" v={v.day?.pdh != null && v.day?.pdl != null ? `${px(v.day.pdh)} / ${px(v.day.pdl)}` : "—"} />
        <Cell tint="bg-gradient-to-br from-rose-50 to-pink-50" k="ATR 1m / 5m" v={`${px(v.atr1)} / ${px(v.atr5)}`} />
      </div>
      <p className="mt-2 rounded-2xl bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-600">
        🧭 Context (never blocks a fast setup): {v.context.map((c) => `${c.tf >= 60 ? `${c.tf / 60}h` : `${c.tf}m`} ${TREND[c.trend]}`).join(" · ")}
      </p>
      <div className="mt-2 grid grid-cols-3 gap-1.5">
        {(Array.isArray(globals) ? globals : [])
          .filter((g) => g && GLOBAL[g.symbol])
          .map((g) => (
            <Cell key={g.symbol} tint={(g.changePercent ?? 0) >= 0 ? "bg-gradient-to-br from-emerald-50 to-lime-50" : "bg-gradient-to-br from-rose-50 to-orange-50"} k={GLOBAL[g.symbol]} v={typeof g.price === "number" ? `$${px(g.price)}` : "—"} sub={g.error ? "unavailable" : `${pct(g.changePercent)}${g.asOf ? ` · ${clock(Date.parse(g.asOf))}` : ""}`} />
          ))}
      </div>
      <p className="mt-1.5 text-[10.5px] font-semibold text-slate-500">USDINR is not in the app's feeds, so it is not shown; the MCX price above is the execution reference.</p>
      <div className="mt-2 rounded-2xl bg-gradient-to-br from-indigo-50 via-sky-50 to-cyan-50 p-2">
        <p className="text-[11.5px] font-black text-indigo-900">
          🕒 {s.open ? `MCX open — closes ${s.closeLabel} IST (${s.minutesToClose} min)` : `MCX closed — today's close ${s.closeLabel} IST`}
          {s.lastEntryPassed ? " · last 30 min: no new entries" : ""}
        </p>
        <ul className="mt-1 space-y-0.5">
          {s.windows.map((w) => (
            <li key={w.label} className={`text-[10.5px] font-semibold ${w.now ? "font-black text-fuchsia-700" : "text-slate-600"}`} title={w.why}>
              {w.now ? "▶ " : "· "}
              {w.label}
            </li>
          ))}
        </ul>
        <p className="mt-1 text-[10px] font-semibold text-slate-500">Exchange holidays are not in the calendar: no fresh candles = no signal.</p>
      </div>
    </section>
  );
}
