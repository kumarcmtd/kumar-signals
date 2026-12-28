// Page-wide notice of Upstox candle rows the server excluded as malformed (src/candleRows.ts): never silent.
// It reads the candle replies already in the page's query cache (no request of its own) and lists each feed that
// carries a mark. RED while a mark is in force on a feed the pages withhold (utils/candleQuality.ts): results that
// read it are not shown. AMBER for older marks, and for the 30-minute history and AI-BEST's 1-minute feed, which
// are not withheld by this rule (they are used as older history / AI-BEST applies its own, stricter rule).
import { useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { describeRows } from "../utils/candleQuality";
import { FEEDS, feedNotes } from "../utils/candleFeeds";

export function DataQualityBanner() {
  const qc = useQueryClient();
  const [version, setVersion] = useState(0);
  useEffect(
    () =>
      qc.getQueryCache().subscribe((e) => {
        if (e.type === "updated" && e.action.type === "success" && String(e.query.queryKey[0]) in FEEDS) setVersion((v) => v + 1);
        if (e.type === "removed" && String(e.query.queryKey[0]) in FEEDS) setVersion((v) => v + 1);
      }),
    [qc],
  );
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const notes = useMemo(() => feedNotes(qc.getQueryCache().getAll()), [qc, version]);
  if (!notes.length) return null;
  const red = notes.some((n) => n.red);
  return (
    <div role="status" className={`mb-3 rounded-2xl px-3 py-2 text-[11.5px] font-semibold ${red ? "bg-rose-50 text-rose-900 ring-1 ring-rose-200" : "bg-amber-50 text-amber-900 ring-1 ring-amber-200"}`}>
      <p className="font-black">{red ? "DATA INCOMPLETE — Upstox sent malformed candle rows" : "Upstox sent malformed candle rows earlier"}</p>
      <ul className="mt-0.5 list-disc pl-4">
        {notes.map((n) => (
          <li key={n.feed}>
            {n.feed}: {describeRows(n.q)} excluded{n.red ? ` — results that use ${n.span} are withheld` : ""}.
          </li>
        ))}
      </ul>
      <p className="mt-0.5 text-[10.5px] opacity-80">Nothing was repaired, moved or filled in. AI-Happy and AI-BEST apply their own data rules and say so on their pages.</p>
    </div>
  );
}
