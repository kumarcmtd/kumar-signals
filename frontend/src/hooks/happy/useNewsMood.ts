// The news mood for both markets (for the "Big news coming" panel only -- the
// news is shown, never used to make a call: it was not part of what passed
// the strategy audit).

import { useMemo } from "react";
import { useNewsTrade } from "../../api/hooks";
import { newsPulseFor, type NewsPulse } from "../../utils/newsPulse";

export function useNewsMood(now: number): Record<"CRUDEOIL" | "NATURALGAS", NewsPulse | null> {
  const q = useNewsTrade();
  return useMemo(() => {
    const d = q.data;
    if (!d?.news?.available) return { CRUDEOIL: null, NATURALGAS: null };
    const at = d.news.builtAt ?? d.fetchedAt ?? null;
    return {
      CRUDEOIL: newsPulseFor("CRUDEOIL", d.news.articles ?? [], d.eia?.crude ?? null, at, now),
      NATURALGAS: newsPulseFor("NATURALGAS", d.news.articles ?? [], d.eia?.ngStorage ?? null, at, now),
    };
  }, [q.data, now]);
}
