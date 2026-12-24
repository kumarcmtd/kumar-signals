// Historical evidence for the missed-move engine, copied by hand from the GitHub audit run
// (scripts/audit/missedAudit.ts). The design was built on 2017-22 only; 2023-26 had already been opened once for
// the base-engine verdict, so it is reported as out-of-sample for THIS design but is not a fresh, untouched holdout.
// The only genuinely unseen test is the live paper record (lifecycle.ts). A hit rate is always shown beside the
// chance rate it must beat, never alone; nothing here is a profit probability.

export interface MissedCell {
  /** Readings (first EARLY or CONFIRMED) on 2023-26, the share that went the right way first (%), and chance. */
  n: number;
  hit: number | null;
  chance: number | null;
  /** Average favourable and adverse move after the reading (1-hour ATRs, 12 hours). */
  mfe: number | null;
  mae: number | null;
}

export const MISSED_AUDIT: {
  run: number | null;
  commit: string | null;
  date: string | null;
  verdict: "NOT YET AUDITED" | "NOT VALIDATED — OBSERVATION ONLY" | "DETECTION IMPROVED — OPTIONS NOT VALIDATED";
  headline: string;
  cells: Record<string, MissedCell>;
} = {
  run: null,
  commit: null,
  date: null,
  verdict: "NOT YET AUDITED",
  headline: "Not audited yet. Observation only: it describes structure as it forms; it does not predict and makes no CALL or PUT signal.",
  cells: {},
};

export const missedCell = (key: string): MissedCell | null => MISSED_AUDIT.cells[key] ?? null;
