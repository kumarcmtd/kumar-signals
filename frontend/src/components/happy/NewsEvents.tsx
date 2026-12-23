// News & events filter: the app's own news feed sorted into what moves energy
// prices, with IST time, source, freshness and lean, plus the economic
// calendar's coming events. Context only -- news never makes an Ai Happy call
// (it was not part of what passed the audit); a report due soon blocks new
// calls through the live "News event" check instead.

import { useMemo } from "react";
import { useNewsTrade } from "../../api/hooks";
import { newsItems, upcoming, type Freshness, type Lean, type NewsItem } from "../../utils/happy/newsPro";
import { Fold } from "./Fold";
import { countdown } from "./happyStyle";

const FRESH: Record<Freshness, string> = { BREAKING: "bg-rose-600 text-white", RECENT: "bg-amber-100 text-amber-800", TODAY: "bg-slate-100 text-slate-700", OLD: "bg-slate-100 text-slate-400", "TIME UNKNOWN": "bg-slate-100 text-slate-400" };
const LEAN: Record<Lean, string> = { bullish: "text-emerald-700", bearish: "text-rose-600", neutral: "text-slate-500" };

function Item({ n }: { n: NewsItem }) {
  return (
    <li className="rounded-2xl border border-slate-100 px-2.5 py-1.5">
      <p className="flex flex-wrap items-center gap-1 text-[10px] font-black">
        <span className={`rounded-full px-1.5 py-0.5 ${FRESH[n.freshness]}`}>{n.freshness}</span>
        {n.cats.map((c) => (
          <span key={c} className="rounded-full bg-violet-50 px-1.5 py-0.5 text-violet-700">
            {c}
          </span>
        ))}
        <span className={`ml-auto ${LEAN[n.lean]}`}>{`${n.market} · ${n.lean}${n.impact ? ` (${n.impact > 0 ? "+" : ""}${n.impact})` : ""}`}</span>
      </p>
      {/* Feed links are untrusted: only plain web addresses are made clickable. */}
      <a href={/^https?:\/\//i.test(n.url) ? n.url : undefined} target="_blank" rel="noopener noreferrer" className="mt-0.5 block text-[11.5px] font-bold leading-snug text-slate-800">
        {n.headline}
      </a>
      <p className="text-[10px] text-slate-500">{`${n.source} · ${n.istTime} IST`}</p>
    </li>
  );
}

export function NewsEvents({ now }: { now: number }) {
  const q = useNewsTrade();
  const d = q.data;
  const items = useMemo(() => (d?.news?.available ? newsItems(d.news.articles ?? [], now) : []), [d, now]);
  const events = useMemo(() => (d?.calendar?.available ? upcoming(d.calendar.events ?? [], now) : []), [d, now]);
  const breaking = items.filter((i) => i.freshness === "BREAKING").length;
  const scan = d?.news?.lastScan;
  return (
    <Fold title="📰 News & events filter" hint={!d ? "…" : `${breaking} breaking · ${events.length} events this week`}>
      {!d ? (
        <p className="text-[11.5px] text-slate-500">{q.error ? "News feed: DATA UNAVAILABLE right now." : "Reading the news feed…"}</p>
      ) : (
        <>
          <div className="space-y-1">
            <p className="text-[11px] font-black uppercase tracking-wide text-slate-500">Coming events (IST)</p>
            {events.length === 0 ? (
              <p className="text-[11px] text-slate-500">{d.calendar?.available ? "No calendar event in the next 7 days." : "Economic calendar: DATA UNAVAILABLE."}</p>
            ) : (
              events.slice(0, 8).map((e) => (
                <div key={`${e.name}${e.istTime}`} className={`flex items-center gap-2 rounded-xl px-2 py-1 text-[11px] ${e.impact === "HIGH" ? "bg-rose-50" : "bg-slate-50"}`}>
                  <span className="min-w-0 flex-1 font-bold text-slate-800">{`${e.name} · ${e.affects}`}</span>
                  <span className="shrink-0 text-slate-500">{e.istTime}</span>
                  <span className={`shrink-0 font-black ${e.impact === "HIGH" ? "text-rose-600" : "text-slate-600"}`}>{e.minutesAway > 0 ? countdown(e.minutesAway) : "now"}</span>
                </div>
              ))
            )}
          </div>
          <div className="space-y-1">
            <p className="text-[11px] font-black uppercase tracking-wide text-slate-500">Latest stories</p>
            {items.length === 0 ? (
              <p className="text-[11px] text-slate-500">{d.news?.available ? "No stories in the feed right now." : "News: DATA UNAVAILABLE."}</p>
            ) : (
              <ul className="space-y-1">
                {items.slice(0, 15).map((n) => (
                  <Item key={n.url || n.headline} n={n} />
                ))}
              </ul>
            )}
          </div>
          <div className="rounded-xl bg-slate-50 p-2 text-[10.5px] leading-snug text-slate-600">
            <p className="font-black text-slate-700">Event coverage — what Ai Happy knows the time of</p>
            <p>• EIA crude inventories (Wed) and EIA natural gas storage (Thu): scheduled from the EIA calendar (US holidays moved), in IST — they block new calls 30 min before to 15 min after.</p>
            <p>• US economic data (CPI, jobs, Fed): from the economic calendar feed when it answers{d.calendar?.available ? "" : " — DATA UNAVAILABLE right now"}.</p>
            <p>• OPEC meetings, weather, geopolitics, supply outages, pipelines: news stories only — no reliable schedule, so their timing is DATA UNAVAILABLE and they never block or make a call.</p>
          </div>
          <p className="text-[10px] leading-snug text-slate-400">
            {`From the app's own news sources${scan ? ` (last scan ${new Date(scan.at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST, ${scan.sourcesOk}/${scan.sourcesTotal} sources)` : ""}. BREAKING = published within the hour; a story with no real publish time is never called fresh. Lean comes from the feed's own impact score (−5 to +5). News is context only — it never makes an Ai Happy call; a scheduled report blocks new calls 30 min before to 15 min after.`}
          </p>
        </>
      )}
    </Fold>
  );
}
