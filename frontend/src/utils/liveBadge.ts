// The header badge on every page. MCX being open does not make prices live, so:
//   CLOSED      MCX closed (the server's market status)
//   LIVE        MCX open and the page on screen reported fresh prices (its newest candle is recent)
//   STALE DATA  MCX open and that page's prices are old (or missing)
//   MCX OPEN    MCX open; this page does not report its price age, so nothing is claimed about the data
// Pure, for tests. Pages report through store/dataAgeStore (in memory only).

export interface DataAgeReport {
  /** The route that reported it; ignored on any other page. */
  path: string;
  label: string;
  lastStart: number | null;
  ageMin: number | null;
  stale: boolean;
}

export type BadgeTone = "live" | "open" | "stale" | "closed";

export interface Badge {
  label: "LIVE" | "MCX OPEN" | "STALE DATA" | "CLOSED";
  tone: BadgeTone;
  /** Shown in place of the clock when the data is stale. */
  detail: string | null;
}

export function liveBadge(isOpen: boolean | undefined, report: DataAgeReport | null, path: string): Badge {
  if (!isOpen) return { label: "CLOSED", tone: "closed", detail: null };
  const r = report && report.path === path ? report : null;
  if (!r) return { label: "MCX OPEN", tone: "open", detail: null };
  if (!r.stale) return { label: "LIVE", tone: "live", detail: null };
  return { label: "STALE DATA", tone: "stale", detail: r.lastStart === null ? "no candles" : `${r.ageMin} min old` };
}
