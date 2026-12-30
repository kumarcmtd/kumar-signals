import type { AiBestFeedStatus } from "../../api/client";
import type { Freshness } from "../../utils/aiBest/freshness";

const ist = (ms: number | null | undefined) =>
  ms == null ? "—" : new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }) + " IST";

function title(source: AiBestFeedStatus["source"] | null) {
  switch (source) {
    case "UPSTOX": return "UPSTOX RESPONSE · ORIGINAL FEED";
    case "SHARED_CACHE": return "SHARED CACHE · RECENT COPY";
    case "STALE_FALLBACK": return "OLD CACHE FALLBACK · REFRESH FAILED";
    case "UNAVAILABLE": return "ONE-MINUTE FEED UNAVAILABLE";
    default: return "ONE-MINUTE FEED DIAGNOSTICS";
  }
}

function explanation(source: AiBestFeedStatus["source"] | null, stale: boolean) {
  if (source === "STALE_FALLBACK") {
    return "The latest Upstox refresh failed. The Worker is showing its previous shared copy for reference only; new calls remain blocked.";
  }
  if (source === "UNAVAILABLE") {
    return "The Worker could not obtain a usable one-minute feed. New calls remain blocked until data recovers.";
  }
  if (source === "UPSTOX" && stale) {
    return "Upstox answered, but the newest finished one-minute candle in that response is already old. The delay is present in the source response, not caused by the shared-cache fallback.";
  }
  if (source === "SHARED_CACHE" && stale) {
    return "The Worker reused a recently written shared copy, but the newest candle inside it is old. The underlying one-minute feed has not advanced.";
  }
  return "The one-minute feed is being checked. Call eligibility still depends on candle freshness and every other risk check.";
}

export function FeedHealth({ feed, fresh, requestError }: { feed: AiBestFeedStatus | null; fresh: Freshness; requestError?: string | null }) {
  const visible = fresh.stale || !!requestError || !!feed?.lastError || feed?.source === "STALE_FALLBACK" || feed?.source === "UNAVAILABLE";
  if (!visible) return null;

  const source = feed?.source ?? "UNAVAILABLE";
  const amber = source === "STALE_FALLBACK" || source === "UNAVAILABLE" || fresh.stale;
  return (
    <section role="status" className={`rounded-2xl border-2 p-3 shadow-sm ${amber ? "border-amber-300 bg-gradient-to-br from-amber-50 via-white to-orange-50" : "border-sky-200 bg-sky-50"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`text-[10px] font-black uppercase tracking-[0.13em] ${amber ? "text-amber-950" : "text-sky-950"}`}>🩺 {title(feed?.source ?? null)}</p>
        <span className={`rounded-full px-2 py-1 text-[9px] font-black ${fresh.stale ? "bg-amber-200 text-amber-950" : "bg-emerald-100 text-emerald-900"}`}>
          {fresh.stale ? "CALLS PAUSED" : "DATA FRESH"}
        </span>
      </div>
      <p className="mt-1 text-[11px] font-semibold leading-snug text-slate-700">{explanation(feed?.source ?? null, fresh.stale)}</p>
      <div className="mt-2 grid grid-cols-2 gap-1.5">
        <div className="rounded-xl bg-white/85 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase text-slate-500">Reference contract</p>
          <p className="break-words text-[10.5px] font-black text-slate-800">{feed?.contract ?? "Not resolved"}</p>
        </div>
        <div className="rounded-xl bg-white/85 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase text-slate-500">Last candle (IST)</p>
          <p className="text-[10.5px] font-black text-slate-800">{ist(fresh.lastStart)}</p>
          <p className="text-[9px] font-semibold text-slate-500">{fresh.ageMin == null ? "No candle received" : `${fresh.ageMin} min since close`}</p>
        </div>
        <div className="rounded-xl bg-white/85 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase text-slate-500">Data fetch time</p>
          <p className="text-[10.5px] font-black text-slate-800">{ist(feed?.dataAt)}</p>
        </div>
        <div className="rounded-xl bg-white/85 px-2 py-1.5">
          <p className="text-[9px] font-bold uppercase text-slate-500">Last checked (IST)</p>
          <p className="text-[10.5px] font-black text-slate-800">{ist(feed?.checkedAt)}</p>
        </div>
      </div>
      {(feed?.lastError || requestError) && (
        <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 px-2.5 py-2">
          <p className="text-[9px] font-black uppercase tracking-wide text-rose-800">Last refresh error</p>
          <p className="mt-0.5 break-words text-[10.5px] font-semibold leading-snug text-rose-900">{feed?.lastError ?? requestError}</p>
        </div>
      )}
      <p className="mt-2 text-[9.5px] font-semibold leading-snug text-slate-500">
        Safety is unchanged: AI-BEST requires a finished one-minute candle no older than 3 minutes. Old data is context only; no call, plan or paper result is created from it.
      </p>
    </section>
  );
}
