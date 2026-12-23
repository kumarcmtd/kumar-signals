// Structure-engine configurations approved for PAPER signals (detector | market | timeframe). EMPTY on purpose:
// no configuration passed the independent validation (docs/structure-engine.md), and even one that passes is
// added here only after the trader approves it -- nothing is switched on automatically. This file does not
// touch strategy/validated.ts: the withdrawn EMA-momentum setting stays withdrawn, and the validated engine
// alone still makes Ai Happy's paper calls.

export const STRUCTURE_APPROVED: readonly string[] = [];

export const approvalKey = (family: string, sym: string, tf: number) => `${family}|${sym}|${tf}`;
export const isApproved = (family: string, sym: string, tf: number) => STRUCTURE_APPROVED.includes(approvalKey(family, sym, tf));
