// How a tested signal becomes Ai Happy's recorded call -- the same on the
// server (src/happyCron.ts, which records it) and in the app (which shows it).
// Every call is a PAPER forward test: the strategy passed the backtest audit,
// but its edge is thin, so it is not a real-money signal (reality audit).
// New calls are tracked on the futures with their tested exits (futuresExit.ts).

import type { OptionsAnalytics } from "../../types";
import { openNewEntry, type TradeLogEntry } from "../tradeLogCore";
import type { ChainLive, LiveSignal } from "./live";
import { liveChain } from "./liveChain";
import { configTag } from "./liveMonitor";
import type { FuturesPlan } from "./futuresExit";

export const happyKey = (sym: "CRUDEOIL" | "NATURALGAS") => `HAPPY-${sym}`;

/**
 * The at-the-money option of each side from a live chain. With `live` (Ai
 * Happy, app and server), "at the money" is measured from the live underlying
 * and IV/delta are worked out there (liveChain.ts) -- the chain's own numbers
 * come from the previous close; if that cannot be done, no chain (no call on
 * stale option numbers). Without `live`, the chain's own numbers, as before.
 */
export function atmLegs(o: OptionsAnalytics | undefined | null, live?: { price: number | null; now: number }) {
  if (!o || o.error) return null;
  if (live) {
    const lc = liveChain(o, live.price, live.now);
    const row = lc?.rows.find((r) => r.strike === lc.atmStrike);
    if (!lc || !row) return null;
    const meta: ChainLive = { F: lc.F, source: lc.source, staleSpot: lc.staleSpot, T: lc.T };
    return { strike: row.strike, ce: row.call, pe: row.put, live: meta };
  }
  if (o.atmStrike === null) return null;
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

/**
 * The trade-log entry for a signal: premium levels from the futures levels
 * (delta estimate), marked as a paper call. Targets [T1, T3, T3] as tested
 * (T1 moves the stop to cost); a config whose T2 lock passed its own test
 * records [T1, T2, T3], so the tracker lifts the stop to T1 at T2.
 */
export function happyEntry(s: LiveSignal, now: number): TradeLogEntry | null {
  const o = s.option;
  if (!o) return null;
  const t2 = s.levels?.t2Locks ? s.levels.premium[1] : o.t2;
  const e = openNewEntry(
    { strike: o.strike, optSide: s.side, entry: o.premium, targets: [o.t1, t2, o.t2], stop: o.stop },
    now,
    {
      label: `Ai Happy · ${s.strategy} ${s.tf}m`,
      reasons: [...s.reasons, s.higher, `Tested: won ${s.config.outOfSample.winPct}% of ${s.config.outOfSample.calls} out-of-sample calls after costs`],
      confirmingTimeframes: [`${s.tf}m`],
    },
    s.side === "CE" ? "STRONG BUY" : "STRONG SELL"
  );
  return {
    ...e,
    practice: true,
    // Tracked by its tested futures exits (needs the futures price at entry); the premium steps never move it.
    ...(typeof s.entryU === "number" && s.entryU > 0 ? { manage: "futures" as const } : {}),
    signal: {
      strategy: s.strategy,
      tf: s.tf,
      at: s.at,
      dataAt: s.dataAt ?? null,
      regime: s.regime1h ?? null,
      testedWinPct: s.config.outOfSample.winPct,
      testedCalls: s.config.outOfSample.calls,
      underlying: s.underlying,
      stopU: s.stop,
      targetsU: s.levels?.futures ?? ([s.t1, s.t2, s.t2] as [number, number, number]),
      premiumRatio: s.premiumCheck?.ratio ?? null,
      netRr: s.reward?.rr ?? null,
      config: configTag(s.config),
      ...(s.snapshot ? { entry: s.snapshot } : {}),
      pricing: s.pricing?.method === "black76" ? `Black-76 · IV ${s.pricing.iv}% · ${s.pricing.sessionsLeft} sessions left` : "delta estimate",
      ...(typeof s.entryU === "number" ? { entryU: s.entryU } : {}),
      ...(s.quote ? { quoteIn: s.quote } : {}),
    },
  };
}

/** The futures plan of a futures-tracked call, from what it recorded; null for any other entry. */
export function futuresPlanOf(e: TradeLogEntry): FuturesPlan | null {
  const g = e.signal;
  if (e.manage !== "futures" || !g || typeof g.entryU !== "number" || !g.targetsU) return null;
  return { side: e.optSide, entryU: g.entryU, stopU: g.stopU, oneRU: g.targetsU[0], targetU: g.targetsU[2], openedAt: e.openedAt };
}
