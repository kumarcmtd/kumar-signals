// Ai Happy's own calls on one IST day, both markets: how many, how they went
// (counted like every page's report: won = T2 / T3, stopped = stop before T1)
// and the rupees per lot of the ones that closed.

import { outcomeUnknown, type TradeLogEntry } from "../tradeLogCore";
import { rupeesFor } from "../aiEdgeEngine";
import { verifiedEntryIds } from "../dedupeTradeLog";
import { outcomeOf } from "../pageReport";

export type HappySymbol = "CRUDEOIL" | "NATURALGAS";

export interface HappyDay {
  calls: number;
  won: number;
  stopped: number;
  running: number;
  /** Closed calls only, 1 lot each, before costs. */
  netRs: number;
  list: { sym: HappySymbol; e: TradeLogEntry }[];
}

export const istDay = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);

export function happyDay(logs: Record<string, TradeLogEntry[]>, day: string): HappyDay {
  const out: HappyDay = { calls: 0, won: 0, stopped: 0, running: 0, netRs: 0, list: [] };
  for (const sym of ["CRUDEOIL", "NATURALGAS"] as const) {
    const entries = logs[`HAPPY-${sym}`] ?? [];
    const keep = verifiedEntryIds(entries);
    for (const e of entries) {
      if (!keep.has(e.id) || istDay(e.openedAt) !== day) continue;
      out.calls++;
      out.list.push({ sym, e });
      if (!e.closed) {
        out.running++;
        continue;
      }
      // Listed, but an unknown result (data_unknown) adds nothing to the day's rupees.
      if (outcomeUnknown(e)) continue;
      const o = outcomeOf(e);
      if (o === "won") out.won++;
      else if (o === "stopped") out.stopped++;
      out.netRs += rupeesFor(e, sym);
    }
  }
  out.list.sort((a, b) => b.e.openedAt - a.e.openedAt);
  return out;
}
