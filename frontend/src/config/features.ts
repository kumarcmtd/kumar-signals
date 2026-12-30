// Feature switches. Turning one off removes the page's route and menu entry; nothing else changes.
export const FEATURES = {
  /** AI-BEST (/ai-best): fast Crude / NG option opportunities, independent of Ai Happy. */
  AI_BEST: true,
  /** AI-BEST V2 engines A / B / C and their comparison panel on /ai-best. Off = the page runs only the existing
   *  engine, exactly as before (instant rollback). V2 never records a paper signal for an engine that did not pass
   *  its training replay. */
  AI_BEST_V2: true,
  /** AI-BEST Opportunity Radar: simple view shows the top confirmed setup per side; Full Analysis shows all stages
   *  and evidence. Detection only (never records or executes). Off = no radar. */
  AI_BEST_RADAR: true,
} as const;
