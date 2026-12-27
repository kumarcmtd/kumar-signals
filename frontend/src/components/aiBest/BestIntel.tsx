// AI-BEST intelligence: Crude -- each story once (recycled copies merged), with its time, source tier, confirmation,
// supply / demand / geopolitical tags, 7-level direction, impact 0-100, expected duration and what MCX actually did
// since. Natural Gas -- what the latest GFS and ECMWF runs added or removed in US heating / cooling degree days,
// and whether the two models agree. Neither ever trades by itself.

import type { BestView } from "../../utils/aiBest/engine";
import { ago } from "./look";

function NewsList({ v }: { v: BestView }) {
  const list = v.news.slice(0, 8);
  if (v.newsFeed === "unavailable") return <p className="text-[11.5px] font-semibold text-amber-700">News feed unavailable — no stories were checked (DATA UNAVAILABLE).</p>;
  if (!list.length) return <p className="text-[11.5px] font-semibold text-slate-500">No {v.sym === "CRUDEOIL" ? "crude" : "gas"} stories in the feed right now.</p>;
  return (
    <ul className="space-y-1.5">
      {list.map((e) => (
        <li key={`${e.at}-${e.headline}`} className={`rounded-2xl border-l-4 p-2 ${e.dir === 1 ? "border-emerald-400 bg-emerald-50/60" : e.dir === -1 ? "border-rose-400 bg-rose-50/60" : "border-slate-300 bg-slate-50"}`}>
          <p className="text-[12px] font-bold leading-snug text-slate-800">{e.headline}</p>
          <p className="mt-0.5 text-[10.5px] font-semibold text-slate-500">
            {e.source} (tier {e.tier}) · {e.known ? `published ${ago(v.now, e.at)}` : `first seen ${ago(v.now, e.at)}`}
            {e.copies > 1 ? ` · ${e.copies} copies${e.recycled ? " — RECYCLED" : ""}` : ""}
          </p>
          <p className="mt-0.5 text-[11px] font-black">
            <span className={e.dir === 1 ? "text-emerald-700" : e.dir === -1 ? "text-rose-700" : "text-slate-600"}>{e.dir === 1 ? "🟢 " : e.dir === -1 ? "🔴 " : "⚪ "}{e.cls}</span>
            <span className="text-slate-600">
              {" "}
              · impact {e.impact}/100 · {e.confirmed} · lasts ~{e.duration}
              {e.tags.length ? ` · ${e.tags.join(", ")}` : ""}
            </span>
          </p>
          <p className="text-[10.5px] font-semibold text-indigo-700">MCX since: {e.reaction}</p>
        </li>
      ))}
    </ul>
  );
}

function Weather({ v }: { v: BestView }) {
  const w = v.weather;
  if (!w) return null;
  return (
    <div className="space-y-1.5">
      <p className={`rounded-2xl px-2.5 py-1.5 text-[12px] font-black ${w.dir === 1 ? "bg-emerald-50 text-emerald-700" : w.dir === -1 ? "bg-rose-50 text-rose-700" : "bg-slate-50 text-slate-700"}`}>{w.dir === 1 ? "❄️ " : w.dir === -1 ? "☀️ " : "🌤️ "}{w.summary}</p>
      {w.models.map((m) => (
        <div key={m.model} className="overflow-x-auto rounded-2xl bg-gradient-to-br from-sky-50 to-indigo-50 p-2">
          <p className="text-[11px] font-black text-sky-800">
            {m.name}
            {m.run ? ` · run ${new Date(m.run).toISOString().slice(11, 13)}z` : ""}
          </p>
          <table className="mt-1 w-full text-[10.5px] font-semibold text-slate-600">
            <thead>
              <tr className="text-sky-700">
                <th className="text-left">Days</th>
                <th>HDD</th>
                <th>CDD</th>
                <th>vs ~24 h</th>
                <th>vs last run</th>
              </tr>
            </thead>
            <tbody>
              {m.horizons.map((h) => (
                <tr key={h.days} className="text-center">
                  <td className="text-left">{h.days}</td>
                  <td>{Number.isFinite(h.hdd) ? h.hdd : "—"}</td>
                  <td>{Number.isFinite(h.cdd) ? h.cdd : "—"}</td>
                  <td className={h.d24 === null ? "" : h.d24 > 0 ? "font-black text-emerald-700" : h.d24 < 0 ? "font-black text-rose-700" : ""}>{h.d24 === null ? "—" : `${h.d24 > 0 ? "+" : ""}${h.d24}`}</td>
                  <td>{h.dPrev === null ? "—" : `${h.dPrev > 0 ? "+" : ""}${h.dPrev}`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ))}
      {w.notes.map((n) => (
        <p key={n} className="text-[10.5px] font-semibold text-amber-700">
          ⚠ {n}
        </p>
      ))}
      <p className="text-[10px] font-semibold text-slate-500">
        Gas-weighted heating + cooling degree days (°F, base 65) for big US gas-consuming cities — an approximation of where demand is, not an official index. Latest snapshot {ago(v.now, w.latestAt)}. LNG feedgas and storage are on the app's NG pages; they are not in this score.
      </p>
    </div>
  );
}

export function BestIntel({ v }: { v: BestView }) {
  const cat = v.catalyst;
  return (
    <div className="space-y-2">
      <p className="rounded-2xl bg-gradient-to-r from-indigo-500 via-violet-500 to-fuchsia-500 px-2.5 py-1.5 text-[11.5px] font-bold text-white shadow-sm">
        {cat ? `⚡ Live catalyst: ${cat.label} (${ago(v.now, cat.at)}).` : "No fresh catalyst."} Backdrop: {v.backdrop.label.replace(/\.$/, "")}. News or weather alone never makes a trade — only price confirmation does.
      </p>
      {v.sym === "NATURALGAS" && <Weather v={v} />}
      <NewsList v={v} />
    </div>
  );
}
