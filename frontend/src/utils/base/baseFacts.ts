// Historical evidence for the base engine, copied by hand from the GitHub audit run (scripts/audit/baseAudit.ts).
// Per configuration (detector | market | timeframe) on untouched years. NOT VALIDATED until it has passed every
// predeclared test; a hit rate is shown beside the chance rate it must beat, never alone.

import type { ScoreModel } from "./features";

export interface BaseCell {
  /** Readings on untouched years, the share that went the right way first (%), and chance for the same market. */
  n: number;
  hit: number | null;
  chance: number | null;
  /** Average favourable and adverse move after detection (ATRs, 24 candles). */
  mfe: number | null;
  mae: number | null;
}

export const BASE_AUDIT: {
  run: number | null;
  commit: string | null;
  date: string | null;
  verdict: "NOT YET AUDITED" | "NOT VALIDATED" | "PASSED — observation only";
  headline: string;
  /** The fitted score per market, and whether it separated readings on untouched years. */
  model: Partial<Record<"CRUDEOIL" | "NATURALGAS", ScoreModel>>;
  scoreOk: boolean;
  scoreNote: string;
  cells: Record<string, BaseCell>;
} = {
  run: null,
  commit: null,
  date: null,
  verdict: "NOT YET AUDITED",
  headline: "Historical audit not run yet — NOT VALIDATED. Observation only: it shows structure; it does not predict and makes no CALL or PUT signal.",
  model: {},
  scoreOk: false,
  scoreNote: "No score until the audit has fitted and tested it.",
  cells: {},
};

export const baseCell = (key: string): BaseCell | null => BASE_AUDIT.cells[key] ?? null;
