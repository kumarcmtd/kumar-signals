// How a validated signal becomes Ai Happy's recorded call -- the same on the
// server (src/happyCron.ts, which records it) and in the app (which shows it).
// Every call is a PAPER call for now: validated on history, proving itself
// live before any real money is suggested.

import type { OptionsAnalytics } from "../../types";
import { openNewEntry, type TradeLogEntry } from "../tradeLogCore";
import type { LiveSignal } from "./live";

export const happyKey = (sym: "CRUDEOIL" | "NATURALGAS") => `HAPPY-${sym}`;

/** The at-the-money option of each side from a live chain. */
export function atmLegs(o: OptionsAnalytics | undefined | null) {
  if (!o || o.error || o.atmStrike === null) return null;
  const row = o.rows.find((r) => r.strike === o.atmStrike);
  return row ? { strike: row.strike, ce: row.call, pe: row.put } : null;
}

/** Days from now to the option expiry (23:30 IST on its date), null when unknown. */
export function daysToExpiryOf(expiry: string | undefined, now: number): number | null {
  if (!expiry) return null;
  const at = Date.parse(`${expiry.slice(0, 10)}T23:30:00+05:30`);
  return Number.isFinite(at) ? (at - now) / 86_400_000 : null;
}

/** Ai Happy stop-losses today (IST), both markets. */
export function stopsToday(logs: Record<string, TradeLogEntry[] | undefined>, now: number): number {
  const day = (ms: number) => new Date(ms + 5.5 * 3600_000).toISOString().slice(0, 10);
  let n = 0;
  for (const sym of ["CRUDEOIL", "NATURALGAS"] as const) for (const e of logs[happyKey(sym)] ?? []) if (e.closed && e.status === "sl_hit" && day(e.closedAt ?? e.openedAt) === day(now)) n++;
  return n;
}

/** The trade-log entry for a signal: premium levels from the futures levels (delta estimate), marked as a paper call. */
export function happyEntry(s: LiveSignal, now: number): TradeLogEntry | null {
  const o = s.option;
  if (!o) return null;
  const e = openNewEntry(
    { strike: o.strike, optSide: s.side, entry: o.premium, targets: [o.t1, o.t2, o.t2], stop: o.stop },
    now,
    {
      label: `Ai Happy · ${s.strategy} ${s.tf}m`,
      reasons: [...s.reasons, s.higher, `Tested: won ${s.config.outOfSample.winPct}% of ${s.config.outOfSample.calls} out-of-sample calls after costs`],
      confirmingTimeframes: [`${s.tf}m`],
    },
    s.side === "CE" ? "STRONG BUY" : "STRONG SELL"
  );
  return { ...e, practice: true };
}
