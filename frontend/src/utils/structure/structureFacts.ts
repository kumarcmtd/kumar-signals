// Historical evidence for each structure-engine configuration (detector | market | timeframe), copied by hand
// from the GitHub audit run (scripts/audit/structureAudit.ts). Until a cell has passed every test it shows
// NOT VALIDATED -- a structural score is never a win rate. Option results in the audit are Black-76 MODELLED
// premiums on global CFD candles (no MCX option history exists), labelled so wherever shown.

export interface CellFacts {
  /** Trades, win rate %, Wilson 95% interval, profit factor, average net Rs per trade, max drawdown Rs (all years, after costs). */
  n: number;
  wr: number | null;
  ci: [number, number] | null;
  pf: number | null;
  avgNet: number | null;
  mdd: number;
  verdict: "NOT VALIDATED" | "PASSED — awaiting approval";
  why: string;
}

export const STRUCTURE_AUDIT: { run: number | null; commit: string | null; date: string | null; data: string; cells: Record<string, CellFacts> } = {
  run: null,
  commit: null,
  date: null,
  data: "Dukascopy NYMEX CFD 5-minute candles, 2017–2026, MCX hours, smooth USDINR — a study of the logic, not MCX fills",
  cells: {},
};

export interface CellEvidence {
  status: "NOT VALIDATED" | "PASSED — awaiting approval";
  facts: CellFacts | null;
  reason: string;
}

export function cellEvidence(key: string): CellEvidence {
  const f = STRUCTURE_AUDIT.cells[key];
  if (!f) return { status: "NOT VALIDATED", facts: null, reason: STRUCTURE_AUDIT.run ? "Too few historical setups to judge." : "Historical audit not run yet." };
  return { status: f.verdict, facts: f, reason: f.why };
}
