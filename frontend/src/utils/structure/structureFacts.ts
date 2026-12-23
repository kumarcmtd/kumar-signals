// Historical evidence for the structure engine, copied by hand from the GitHub audit run
// (scripts/audit/structureAudit.ts). Per configuration (detector | market | timeframe): NOT VALIDATED until it
// has passed every predeclared test -- a structural score is never a win rate. Option results in the audit are
// Black-76 MODELLED premiums on global CFD candles (no MCX option history exists), labelled so wherever shown.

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

/** One engine's detection record on the same history: major moves seen early / late / only watched / missed. */
export interface DetFacts {
  early: number;
  late: number;
  watch: number;
  missed: number;
  recall: number;
  earlyRate: number;
  /** Median share of the move still ahead at the confirmation. */
  left: number | null;
  perSession: number;
  /** Confirmed readings that went 1.5 ATR their way before 1 ATR against (%). */
  hit: number;
}

export interface MarketFacts {
  moves: number;
  newEngine: DetFacts;
  oldRadar: DetFacts;
  /** A detector that knows nothing, with the new engine's number of readings. */
  random: { recall: number; early: number; hit: number };
  chance: number;
  watchHit: number;
  watchPerSession: number;
  why: [string, number][];
  calls: string;
  puts: string;
  cellsPassed: number;
  cells: number;
  bestAdjP: number | null;
}

export const STRUCTURE_AUDIT: { run: number | null; commit: string | null; date: string | null; data: string; headline: string; markets: Partial<Record<"CRUDEOIL" | "NATURALGAS", MarketFacts>>; cells: Record<string, CellFacts> } = {
  run: null,
  commit: null,
  date: null,
  data: "Dukascopy NYMEX CFD 5-minute candles, 2017–2026, MCX hours, smooth USDINR — a study of the logic, not MCX fills",
  headline: "",
  markets: {},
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
