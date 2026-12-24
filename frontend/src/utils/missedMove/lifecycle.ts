// Missed-move paper records: the server's log of every reading the engine showed (src/missedMoveCron.ts, every
// 5 minutes in market hours, with the app closed). Append-only and idempotent: a record's stage times are copied
// from the engine (the close of the candle that completed each stage) the first time each is seen and never
// rewritten, and a scan that sees the same thing again changes nothing. The entry reference is the latest
// 5-minute close at the scan that first saw the reading at EARLY or CONFIRMED -- the real delay is included, never
// back-dated -- and a reading first seen already EXTENDED gets no entry (do not chase). The outcome yardstick is the
// audits' one: +1.5 one-hour ATRs before -1 within 144 five-minute candles (12 trading hours); both in one candle
// counts as the adverse move first. Paper observations only: no order, no push, no CALL or PUT.

import type { Bar } from "../strategy/series";
import { r2, type MoveFamily, type MoveStage } from "./kit";
import type { MissedItem, MissedSym, MissedView } from "./engine";

export type MissedOutcome = "TARGET" | "STOP" | "TIMEOUT" | "NO_ENTRY";
export interface MissedRecord {
  id: string;
  sym: MissedSym;
  contract: string | null;
  family: MoveFamily;
  dir: 1 | -1;
  tf: number;
  /** Close times of the candles that completed each stage (from the engine; each set once, never rewritten). */
  stages: Record<MoveStage, number | null>;
  /** The scan that first saw it, the stage it was at then, and that scan's data time (last finished 5-minute candle). */
  firstSeen: number;
  seenStage: MoveStage;
  dataAt: number | null;
  /** Entry reference: the latest 5-minute close when first seen at EARLY or CONFIRMED, and the 1-hour ATR then. */
  entry: number | null;
  entryAt: number | null;
  entryStage: "EARLY" | "CONFIRMED" | null;
  atrH: number | null;
  confirm: number | null;
  invalidation: number | null;
  zone: { lower: number; upper: number } | null;
  /** Best and worst move since the entry, in 1-hour ATRs, over the 5-minute candles counted so far. */
  mfe: number | null;
  mae: number | null;
  bars: number;
  checkedTo: number | null;
  outcome: MissedOutcome | null;
  closedAt: number | null;
  reason: string | null;
}

/** One market's records as the server stores them (KV missed:v1:<SYM>) and GET /api/missed-move returns them. */
export interface MissedStore {
  sym: MissedSym;
  contract: string | null;
  updatedAt: number;
  asOf: number | null;
  records: MissedRecord[];
}

/** Closed records kept per market (newest first); open ones are always kept. */
export const KEEP_CLOSED = 300;
export const OUTCOME = { target: 1.5, stop: 1, bars: 144 } as const;
const STAGES: MoveStage[] = ["WATCH", "EARLY", "CONFIRMED", "EXTENDED"];
const M5 = 5 * 60_000;
export const missedId = (x: Pick<MissedItem, "sym" | "tf" | "key">) => `${x.sym}|${x.tf}|${x.key}`;

function close(r: MissedRecord, outcome: MissedOutcome, at: number, reason: string) {
  r.outcome = outcome;
  r.closedAt = at;
  r.reason = reason;
}

/** Folds the 5-minute candles after the entry (only ones not counted before) into MFE / MAE and the outcome. */
function advance(r: MissedRecord, bars5: Bar[]): boolean {
  if (r.entry === null || r.entryAt === null || !r.atrH) return false;
  let changed = false;
  for (const b of bars5) {
    if (b.t < r.entryAt || (r.checkedTo !== null && b.t <= r.checkedTo)) continue;
    const fav = (r.dir === 1 ? b.h - r.entry : r.entry - b.l) / r.atrH;
    const adv = (r.dir === 1 ? r.entry - b.l : b.h - r.entry) / r.atrH;
    r.mfe = r2(Math.max(r.mfe ?? 0, fav));
    r.mae = r2(Math.max(r.mae ?? 0, adv));
    r.bars++;
    r.checkedTo = b.t;
    changed = true;
    if (adv >= OUTCOME.stop) close(r, "STOP", b.t + M5, `−${OUTCOME.stop} ATR came first.`);
    else if (fav >= OUTCOME.target) close(r, "TARGET", b.t + M5, `+${OUTCOME.target} ATR came first.`);
    else if (r.bars >= OUTCOME.bars) close(r, "TIMEOUT", b.t + M5, "Neither within 12 trading hours.");
    if (r.outcome !== null) break;
  }
  return changed;
}

/**
 * One scan into the records. `view` = the engine's view of this scan (null when there was none); `open` = market
 * hours. Watches still open when their reading ends (or after the bell) close as NO_ENTRY; a stale feed closes nothing.
 */
export function mergeMissed(prev: MissedRecord[], view: MissedView | null, bars5: Bar[], now: number, open: boolean): { records: MissedRecord[]; changed: boolean; created: string[]; entered: string[] } {
  const byId = new Map(prev.map((r) => [r.id, { ...r, stages: { ...r.stages } }]));
  const created: string[] = [];
  const entered: string[] = [];
  let changed = false;
  const fresh = !!view && !view.stale && open;
  const live = new Set<string>();
  for (const x of fresh ? view!.all : []) {
    const id = missedId(x);
    live.add(id);
    let r = byId.get(id);
    if (!r) {
      r = { id, sym: x.sym, contract: view!.contract, family: x.family, dir: x.dir, tf: x.tf, stages: { ...x.at }, firstSeen: now, seenStage: x.stage, dataAt: view!.asOf, entry: null, entryAt: null, entryStage: null, atrH: null, confirm: x.confirm, invalidation: x.invalidation, zone: x.zone ? { lower: x.zone.lower, upper: x.zone.upper } : null, mfe: null, mae: null, bars: 0, checkedTo: null, outcome: null, closedAt: null, reason: null };
      byId.set(id, r);
      created.push(id);
      changed = true;
      if (x.stage === "EXTENDED") close(r, "NO_ENTRY", now, "First seen already EXTENDED — do not chase.");
    } else
      for (const st of STAGES)
        if (r.stages[st] === null && x.at[st] !== null) {
          r.stages[st] = x.at[st];
          changed = true;
        }
    if (r.outcome === null && r.entry === null && (x.stage === "EARLY" || x.stage === "CONFIRMED") && view!.price !== null && view!.atrH) {
      r.entry = view!.price;
      r.entryAt = view!.asOf;
      r.entryStage = x.stage;
      r.atrH = view!.atrH;
      r.confirm = x.confirm;
      r.invalidation = x.invalidation;
      entered.push(id);
      changed = true;
    }
  }
  for (const r of byId.values()) {
    if (r.outcome !== null) continue;
    if (r.entry === null) {
      if (fresh && !live.has(r.id)) {
        close(r, "NO_ENTRY", now, "The reading ended before EARLY.");
        changed = true;
      } else if (!open) {
        close(r, "NO_ENTRY", now, "The market closed before EARLY.");
        changed = true;
      }
      continue;
    }
    changed = advance(r, bars5) || changed;
  }
  const all = [...byId.values()];
  const openOnes = all.filter((r) => r.outcome === null);
  const closed = all.filter((r) => r.outcome !== null).sort((p, q) => q.closedAt! - p.closedAt! || (p.id < q.id ? -1 : 1));
  const records = [...openOnes, ...closed.slice(0, KEEP_CLOSED)].sort((p, q) => q.firstSeen - p.firstSeen || (p.id < q.id ? -1 : 1));
  if (records.length !== prev.length) changed = true;
  return { records, changed, created, entered };
}

/** Live paper results so far. A rate is given only from 30 finished entries (never from a handful). */
export function paperSummary(records: MissedRecord[]): { entries: number; open: number; target: number; stop: number; timeout: number; noEntry: number; hit: number | null } {
  const done = records.filter((r) => r.entry !== null && r.outcome !== null && r.outcome !== "NO_ENTRY");
  const n = (o: MissedOutcome) => records.filter((r) => r.outcome === o).length;
  const target = n("TARGET");
  return { entries: records.filter((r) => r.entry !== null).length, open: records.filter((r) => r.entry !== null && r.outcome === null).length, target, stop: n("STOP"), timeout: n("TIMEOUT"), noEntry: n("NO_ENTRY"), hit: done.length >= 30 ? Math.round((1000 * target) / done.length) / 10 : null };
}
