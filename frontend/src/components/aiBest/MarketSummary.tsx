import type { BestView } from "../../utils/aiBest/engine";
import { SETUP_LABEL } from "../../utils/aiBest/kit";
import { MARKET_NAME } from "./look";

type Direction = -1 | 0 | 1;

function directionLabel(dir: Direction): string {
  return dir === 1 ? "Bullish" : dir === -1 ? "Bearish" : "Neutral / mixed";
}

function directionTone(dir: Direction): string {
  return dir === 1
    ? "bg-emerald-50 text-emerald-800 ring-emerald-200"
    : dir === -1
      ? "bg-rose-50 text-rose-800 ring-rose-200"
      : "bg-amber-50 text-amber-800 ring-amber-200";
}

function trendDirection(v: BestView): { dir: Direction; text: string } {
  const known = v.context.filter((item) => item.trend !== "unknown");
  const up = known.filter((item) => item.trend === "up").length;
  const down = known.filter((item) => item.trend === "down").length;
  const dir: Direction = known.length >= 2 && (up > known.length / 2 || down > known.length / 2) ? (up > down ? 1 : -1) : 0;
  const labels = v.context.map((item) => {
    const tf = item.tf >= 60 ? `${item.tf / 60}h` : `${item.tf}m`;
    const mark = item.trend === "up" ? "↑" : item.trend === "down" ? "↓" : item.trend === "range" ? "↔" : "—";
    return `${tf} ${mark}`;
  });
  const text = known.length
    ? `${up} rising · ${down} falling · ${known.filter((item) => item.trend === "range").length} ranging`
    : "Higher-timeframe trend unavailable";
  return { dir, text: labels.length ? `${text} · ${labels.join(" / ")}` : text };
}

function vwapRead(v: BestView): { dir: Direction; text: string } {
  if (v.price === null || v.vwap === null) return { dir: 0, text: "VWAP unavailable" };
  const gap = v.price - v.vwap;
  const near = Math.max((v.atr5 ?? 0) * 0.12, 0.01);
  if (Math.abs(gap) <= near) return { dir: 0, text: "Near VWAP · no clear side" };
  return gap > 0
    ? { dir: 1, text: "Above VWAP · buyers have the intraday reference" }
    : { dir: -1, text: "Below VWAP · sellers have the intraday reference" };
}

function newsRead(v: BestView): { dir: Direction; text: string; latest: string | null } {
  if (v.newsFeed === "unavailable") return { dir: 0, text: "News feed unavailable · nothing was checked", latest: null };
  const recent = v.news
    .filter((item) => !item.recycled && item.dir !== 0 && item.impact >= 30 && v.now - item.at >= 0 && v.now - item.at <= 6 * 60 * 60_000)
    .sort((a, b) => b.at - a.at);
  const score = recent.reduce((sum, item) => sum + item.dir * item.impact, 0);
  const dir: Direction = score >= 60 ? 1 : score <= -60 ? -1 : 0;
  const text = recent.length
    ? `${directionLabel(dir)} · ${recent.length} material stor${recent.length === 1 ? "y" : "ies"} in last 6h`
    : "No material directional news in last 6h";
  return { dir, text, latest: recent[0]?.headline ?? null };
}

function fastSetup(v: BestView): { dir: Direction; text: string } {
  const setup = v.setups.find((item) => item.stage === "TRIGGERED")
    ?? v.setups.find((item) => item.stage === "WATCH")
    ?? v.setups.find((item) => item.stage === "EXTENDED");
  if (!setup) return { dir: 0, text: "No 1m / 3m / 5m setup forming" };
  const dir: Direction = setup.stage === "EXTENDED" ? 0 : setup.side === "CE" ? 1 : -1;
  const stage = setup.stage === "TRIGGERED" ? "triggered" : setup.stage === "WATCH" ? "watching" : "extended · do not chase";
  return { dir, text: `${SETUP_LABEL[setup.id]} · ${setup.tf}m · ${setup.side} · ${stage}` };
}

function dataWarning(v: BestView): string | null {
  if (v.price === null) return "No usable MCX reference price";
  if (!v.session.open) return null;
  const incomplete = v.data.find((item) => item.label === "Upstox candle rows" && item.ok === false);
  if (incomplete) return "Data incomplete · technical read paused";
  const one = v.data.find((item) => item.label === "1-minute candles");
  const five = v.data.find((item) => item.label === "5-minute candles");
  const weather = v.data.find((item) => item.label === "Weather models");
  if (one?.ok === false || five?.ok === false) return "Candle data is stale or unavailable · current read paused";
  if (v.sym === "NATURALGAS" && weather?.ok === false) return "Weather snapshot is stale · current catalyst read paused";
  return null;
}

function MarketCard({ v }: { v: BestView }) {
  const trend = trendDirection(v);
  const vwap = vwapRead(v);
  const news = newsRead(v);
  const setup = fastSetup(v);
  const weatherDir: Direction = v.weather?.dir ?? 0;
  const isGas = v.sym === "NATURALGAS";
  let catalystDir = news.dir;
  let catalystText = news.text;

  if (isGas) {
    if (weatherDir !== 0 && news.dir !== 0 && weatherDir !== news.dir) {
      catalystDir = 0;
      catalystText = "Mixed · weather and news point in opposite directions";
    } else if (weatherDir !== 0) {
      catalystDir = weatherDir;
      catalystText = `Weather models: ${directionLabel(weatherDir)} · ${v.weather?.agree ? "GFS + ECMWF agree" : "model confirmation limited"}`;
    } else if (news.dir !== 0) {
      catalystDir = news.dir;
      catalystText = `News lean: ${news.text} · weather models not aligned`;
    } else {
      catalystDir = 0;
      catalystText = v.weather?.summary ?? `Weather unclear · ${news.text}`;
    }
  }

  const warning = dataWarning(v);
  let overallDir: Direction = 0;
  let overall = "No dominant alignment";
  let explanation = "Wait for technical structure and the catalyst to provide a clearer common direction.";

  if (warning) {
    overall = "No current read";
    explanation = warning;
  } else if (trend.dir !== 0 && catalystDir !== 0 && trend.dir === catalystDir) {
    overallDir = trend.dir;
    overall = `${directionLabel(overallDir)} alignment`;
    explanation = "Higher-timeframe technical structure and the main news / weather driver are pointing the same way.";
  } else if (trend.dir !== 0 && catalystDir !== 0) {
    overall = "Mixed · conflicting drivers";
    explanation = "Technical trend and the main news / weather driver disagree. Avoid treating either one alone as confirmation.";
  } else if (trend.dir !== 0) {
    overallDir = trend.dir;
    overall = `Technical ${directionLabel(trend.dir).toLowerCase()} lean`;
    explanation = "The chart trend has a direction, but the catalyst is neutral, mixed or not sufficiently confirmed.";
  } else if (catalystDir !== 0) {
    overallDir = catalystDir;
    overall = `Catalyst ${directionLabel(catalystDir).toLowerCase()} lean`;
    explanation = "News / weather has a direction, but higher-timeframe technical confirmation is not clear.";
  }

  const factors = [
    { label: "15m–4h trend", dir: trend.dir },
    { label: "VWAP", dir: vwap.dir },
    { label: "1m / 3m / 5m setup", dir: setup.dir },
    { label: isGas ? "weather / news" : "news", dir: catalystDir },
  ];
  const helping = factors.filter((item) => item.dir === 1).map((item) => item.label);
  const against = factors.filter((item) => item.dir === -1).map((item) => item.label);
  const closed = !v.session.open;
  const lastHeadline = news.latest;
  return (
    <section className={`min-w-0 overflow-hidden rounded-[26px] border-2 border-l-[7px] bg-white p-3 shadow-lg ${isGas ? "border-orange-200 border-l-orange-500" : "border-sky-200 border-l-blue-600"}`}>
      <div className={`-mx-3 -mt-3 mb-3 rounded-t-[23px] p-3.5 text-white shadow-sm ${isGas ? "bg-gradient-to-r from-orange-500 via-amber-500 to-rose-500" : "bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-700"}`}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.16em] text-white/80">{isGas ? "🔥 NATURAL GAS · MCX" : "🛢️ CRUDE OIL · MCX"}</p>
            <p className="mt-0.5 text-[20px] font-black tracking-tight">{MARKET_NAME[v.sym]}</p>
            <p className="text-[10px] font-semibold text-white/80">Reference direction · catalyst · option-side context</p>
          </div>
          <span className={`shrink-0 rounded-full px-2.5 py-1.5 text-[10px] font-black shadow-sm ${warning ? "bg-amber-100 text-amber-950" : overallDir === 1 ? "bg-emerald-100 text-emerald-900" : overallDir === -1 ? "bg-rose-100 text-rose-900" : "bg-white/90 text-slate-800"}`}>
            {warning ? "⚠ DATA CHECK" : overall}
          </span>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-1 gap-2">
        <div className="rounded-2xl border border-sky-100 bg-gradient-to-r from-sky-50 via-white to-blue-50 px-3 py-2.5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-black uppercase tracking-wide text-sky-800">📊 Technical trend · 15m to 4h</p>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${directionTone(trend.dir)}`}>{directionLabel(trend.dir)}</span>
          </div>
          <p className="mt-1 text-[11px] font-semibold leading-relaxed text-slate-700">{trend.text}</p>
          <p className="mt-1 text-[11px] font-semibold text-slate-600">{vwap.text}</p>
        </div>

        <div className="rounded-2xl border border-fuchsia-100 bg-gradient-to-r from-violet-50 via-white to-fuchsia-50 px-3 py-2.5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[10px] font-black uppercase tracking-wide text-fuchsia-800">{isGas ? "🌦️ Weather + news" : "📰 News driver · 6h"}</p>
            <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${directionTone(catalystDir)}`}>{directionLabel(catalystDir)}</span>
          </div>
          <p className="mt-1 text-[11px] font-semibold leading-relaxed text-slate-700">{catalystText}</p>
          {isGas && <p className="mt-1 text-[10.5px] font-medium leading-snug text-slate-500">News: {news.text}{news.latest ? ` · latest: ${news.latest}` : ""}</p>}
          {!isGas && lastHeadline && <p className="mt-1 text-[10.5px] font-medium leading-snug text-slate-500">Latest driver: {lastHeadline}</p>}
        </div>
      </div>

      <div className="mt-2 rounded-2xl border-2 border-amber-200 bg-gradient-to-r from-amber-50 via-orange-50 to-yellow-50 px-3 py-2.5 shadow-sm">
        <p className="text-[10px] font-black uppercase tracking-wide text-amber-800">⚡ Short-term setup · 1m / 3m / 5m</p>
        <p className="mt-1 text-[11px] font-bold leading-snug text-slate-800">{setup.text}</p>
        <p className="mt-1 text-[10px] font-medium text-slate-500">MCX reference: {v.price === null ? "—" : v.price.toLocaleString("en-IN", { maximumFractionDigits: 2 })} · {closed ? "market closed · last available context" : "session open"}</p>
      </div>

      <div className={`mt-2 rounded-2xl border-2 px-3 py-2.5 shadow-sm ${warning ? "border-amber-300 bg-gradient-to-br from-amber-50 to-yellow-50" : overallDir === 1 ? "border-emerald-200 bg-gradient-to-br from-emerald-50 via-white to-green-50" : overallDir === -1 ? "border-rose-200 bg-gradient-to-br from-rose-50 via-white to-pink-50" : "border-indigo-100 bg-gradient-to-br from-indigo-50 via-white to-sky-50"}`}>
        <p className="text-[10px] font-black uppercase tracking-wide text-indigo-800">🚦 Overall read</p>
        <p className="mt-0.5 text-[13px] font-extrabold text-slate-900">{overall}</p>
        <p className="mt-0.5 text-[10.5px] font-medium leading-relaxed text-slate-600">{explanation}{closed && !warning ? " Market is closed; this is the last available context, not a live reading." : ""}</p>
        <p className="mt-1 text-[10px] font-semibold leading-relaxed text-emerald-800">Helping: {helping.length ? helping.join(" · ") : "no clear bullish driver"}</p>
        <p className="mt-0.5 text-[10px] font-semibold leading-relaxed text-rose-800">Against: {against.length ? against.join(" · ") : "no clear bearish factor"}</p>
      </div>
    </section>
  );
}

export function MarketSummary({ crude, gas }: { crude: BestView; gas: BestView }) {
  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-end justify-between gap-1">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.18em] text-blue-700">Energy desk · combined view</p>
          <h2 className="text-[17px] font-black tracking-tight text-slate-900">Crude Oil + Natural Gas</h2>
        </div>
        <p className="text-[10px] font-medium text-slate-500">Technical · news · weather</p>
      </div>
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <MarketCard v={crude} />
        <MarketCard v={gas} />
      </div>
      <p className="rounded-xl border border-blue-100 bg-blue-50/70 px-3 py-2 text-[10px] font-medium leading-relaxed text-blue-900">
        OPTIONS ONLY: this panel is context, not an entry call. Bullish / bearish direction is used only to assess CE / PE options. Futures prices are reference data—not instruments to buy or sell. An option call appears only after a fresh live option contract and all premium-based risk checks pass.
      </p>
    </section>
  );
}
