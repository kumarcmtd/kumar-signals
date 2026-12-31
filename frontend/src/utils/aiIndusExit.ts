// AI-INDUS exits that AI-BEST 2000 did not have.
//
// The shared trade-log ladder (tradeLogCore.advanceOpenEntry) already moves the stop to
// breakeven after T1, to T1 after T2, and closes at T3 or at the stop. This module adds the
// three rules the audit found missing:
//   - the hard premium stop: entry minus AI_INDUS.stopPoints (10 premium points), applied when
//     the call is opened, so it is entry.stop and the server cron enforces it too;
//   - the time stop: no T1 after AI_INDUS.timeStopMin (45) minutes -> close at the live premium;
//   - the pre-close exit: nothing is held into the last AI_INDUS.preCloseMin (15) minutes.
//
// It closes an entry by returning a NEW closed entry (the store never mutates in place); the
// reason is written into meta.reasons as "Exit: ..." so the page can label the result honestly.

import type { TradeLogEntry } from "./tradeLogCore";
import type { McxSession } from "./mcxSession";
import { AI_INDUS } from "./aiIndus";

/** The stop that will be hit first: the invalidation premium, or entry minus 10 premium points. */
export function aiIndusStop(planStop: number, entry: number): number {
  const hardStop = entry - AI_INDUS.stopPoints;
  return Math.max(planStop, hardStop) > 0 ? Math.round(Math.max(planStop, hardStop) * 100) / 100 : planStop;
}

export type AiIndusExitReason = "time_stop" | "pre_close";

export interface AiIndusExitResult {
  reason: AiIndusExitReason;
  entry: TradeLogEntry;
}

function withExitReason(entry: TradeLogEntry, text: string): TradeLogEntry["meta"] {
  return {
    label: entry.meta?.label ?? "AI-INDUS",
    confirmingTimeframes: entry.meta?.confirmingTimeframes ?? [],
    reasons: [...(entry.meta?.reasons ?? []), text],
  };
}

/**
 * The two time-based exits. Returns null when neither applies (or when there is no live
 * premium to close at — a close is never invented).
 */
export function aiIndusExit(entry: TradeLogEntry, livePremium: number | null, now: number, session: McxSession): AiIndusExitResult | null {
  if (entry.closed || livePremium === null || !Number.isFinite(livePremium) || livePremium <= 0) return null;

  const minutesToClose = session.closeMin - session.minutes;
  if (session.isOpen && minutesToClose <= AI_INDUS.preCloseMin) {
    return {
      reason: "pre_close",
      entry: {
        ...entry, closed: true, closedAt: now, status: "closed_eod", exitPrice: livePremium,
        meta: withExitReason(entry, "Exit: pre-close — closed " + Math.max(0, minutesToClose) + " min before the MCX bell"),
      },
    };
  }

  const minutesOpen = (now - entry.openedAt) / 60_000;
  if (minutesOpen >= AI_INDUS.timeStopMin && !entry.targetsHit[0]) {
    return {
      reason: "time_stop",
      entry: {
        ...entry, closed: true, closedAt: now, status: "closed_manual", exitPrice: livePremium,
        meta: withExitReason(entry, "Exit: time stop — " + AI_INDUS.timeStopMin + " min without T1"),
      },
    };
  }
  return null;
}

/** True when this entry was closed by one of the AI-INDUS time exits (for labels and stats). */
export function aiIndusExitReason(entry: TradeLogEntry): AiIndusExitReason | null {
  const reasons = entry.meta?.reasons ?? [];
  if (reasons.some((r) => r.startsWith("Exit: time stop"))) return "time_stop";
  if (reasons.some((r) => r.startsWith("Exit: pre-close"))) return "pre_close";
  return null;
}
