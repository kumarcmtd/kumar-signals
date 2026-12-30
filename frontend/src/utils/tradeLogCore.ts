import type { OptionsAnalytics } from "../types";
import type { Decision6 } from "./timeframeEngine";
import type { QuoteSnap, QuoteStats } from "./strategy/quotes";
import { dedupeOverlappingEntries } from "./dedupeTradeLog";
import { isTradingWeekday, istParts, mcxCloseInstant } from "./mcxSession";

// The pure, React-free heart of trade-log tracking: the entry shape, the
// advance/close rules, and the cross-source merge. Deliberately kept free of
// any React or Zustand import so BOTH the browser (via useTradeLog.ts's
// hooks) AND the Cloudflare Worker's Cron (worker.ts) can run the exact same
// logic -- the worker advances and closes open trades server-side on a
// schedule so a call's target/stop is detected even when the app is fully
// closed, and it can never drift from what the browser would have done
// because it is literally the same code.

// One trade instance for a given "<prefix>-<symbol>[-<timeframe>]" line:
// entry/targets/stop are frozen at the moment the signal first fired,
// targetsHit ticks off each level as the live premium reaches it
// (permanently, even if price later retraces), and once closed the line is
// done -- the next actionable signal for that key starts a brand-new entry
// rather than mutating this one.
//
// closed_eod: still running when MCX shut, closed by the server at the bell
// at the last observed premium. Its own status rather than closed_manual for
// two reasons: P&L deliberately books closed_manual at breakeven, which would
// erase the real result of every trade the session ended on; and the label
// "Closed Manually" would claim a person did something nobody did.
//
// data_unknown: a server-followed call (an Ai Happy futures paper call, or a
// Trade Card call shown as a log line) whose life reached a candle minute the
// server excluded as a malformed Upstox row before any exit
// (utils/candleQuality.ts). Its result cannot be known: it is closed for good,
// has no exit price, and is left out of EVERY score -- never booked at
// breakeven, never a win or a loss (outcomeUnknown below).
export type TradeLogStatus = "running" | "sl_hit" | "stopped_breakeven" | "stopped_after_t1" | "target3_hit" | "closed_manual" | "closed_eod" | "data_unknown";

/** Closed with no knowable result (data_unknown): every score and P&L must skip it. */
export const outcomeUnknown = (e: Pick<TradeLogEntry, "status">): boolean => e.status === "data_unknown";

export interface TradeLogEntry {
  id: string;
  strike: number;
  optSide: "CE" | "PE";
  entry: number;
  targets: [number, number, number];
  stop: number;
  targetsHit: [boolean, boolean, boolean];
  status: TradeLogStatus;
  closed: boolean;
  openedAt: number;
  closedAt: number | null;
  // Captured at the moment the entry opened, so a later "explain this call"
  // view can show the REAL reasoning from back then instead of substituting
  // today's live analysis (which has nothing to do with an already-closed
  // trade) or inventing something. Optional so existing entries and callers
  // that don't track this (AI-Test V2/Pro) are unaffected.
  meta?: { label: string; reasons: string[]; confirmingTimeframes: string[] };
  // The decision tier (Strong Buy/Good Buy/Risky Buy/Don't Buy Risky) that
  // was active when this entry opened -- lets a "which signal actually wins
  // more" ranking group real closed trades by tier. Optional: entries from
  // before this field existed, and Kimi's setup-based log (no Decision6
  // concept), simply have no tier and are excluded from that ranking.
  decision?: Decision6;
  // How many separate TIMES price has crossed up through each target --
  // unlike targetsHit (a permanent, one-way "reached at least once" flag
  // used to trail the stop and decide closure), this keeps counting on every
  // fresh touch: hit T1, pull back below it, hit T1 again -> 2. Optional so
  // entries persisted before this field existed just start counting from
  // whatever targetsHit already recorded (see advanceOpenEntry).
  targetTouches?: [number, number, number];
  // Internal bookkeeping for targetTouches: was price at/above each target
  // as of the last poll -- lets advanceOpenEntry tell a genuine new touch
  // (crossing up from below) apart from "still sitting above from before."
  targetAboveState?: [boolean, boolean, boolean];
  // Highest live premium seen since this entry opened -- a call can run up
  // most of the way to a target and pull back WITHOUT ever crossing that
  // target's exact level, which targetsHit/targetTouches has no way to show
  // (they only fire at the target price itself). This is the number a price
  // scale needs to answer "how close did it actually get before pulling
  // back," independent of whether any target line was crossed. Optional so
  // entries persisted before this field existed just start tracking from
  // whatever price is live the next time they're advanced.
  highWaterMark?: number;
  // The REAL live premium observed at the moment this entry closed -- the
  // first poll (client or Cron) at which the target/stop condition was met.
  // Recorded so P&L uses the actual observed fill rather than the rule's own
  // level: options gap, and a fast move through a stop fills well below it,
  // so booking losses at exactly the stop level understated them. Optional so
  // entries closed before this field existed fall back to the level-based
  // exitPriceFor() approximation.
  exitPrice?: number;
  // "hold": a call whose rules keep the ORIGINAL stop and hold to the session
  // close (Ai20-20 v3's opening drive) -- targets are profit marks only, the
  // stop never moves and T3 does not close it. Absent = the usual steps.
  // "futures": an Ai Happy call tracked on the FUTURES with its tested exits
  // (strategy/futuresExit.ts, run by the server); the premium steps below
  // never move or close it.
  manage?: "hold" | "futures";
  // A practice (paper) call: tracked and alerted like any other, but from a
  // setup that has not proven itself -- no real money is suggested for it.
  practice?: boolean;
  // What an Ai Happy signal was when it fired (strategy, timeframe, the
  // 1-hour regime, the data's timestamp, the tested win rate, the futures
  // levels), for the signal audit. Optional: other pages' calls and calls
  // recorded before this existed have none.
  signal?: SignalMeta;
}

export interface SignalMeta {
  strategy: string;
  tf: number;
  /** When the signal candle closed. */
  at: number;
  /** When the last finished 5-minute candle closed (the data the call was read from). */
  dataAt: number | null;
  regime: string | null;
  /** Out-of-sample win rate and call count of the strategy (a tested fact, not a forecast). */
  testedWinPct: number;
  testedCalls: number;
  underlying: number;
  stopU: number;
  targetsU: [number, number, number];
  /** Option volatility against the tested level (1 = as tested). */
  premiumRatio: number | null;
  netRr: number | null;
  /** The exact setting it came from (strategy|tf|stopATR|targetR), for the live record. */
  config?: string;
  /** The market and the option when it was made: indicators on the signal candle, IV and Greeks. */
  entry?: { rsi: number | null; adx: number | null; atr: number | null; ext: number | null; vwapSide: number; volRatio: number | null; htf: number; iv: number | null; delta: number | null; gamma: number | null; thetaSession: number | null; vega: number | null };
  /** How the premium levels were worked out. */
  pricing?: string;
  /** Futures price when the call was made: a futures-tracked call's stop moves here at 1R. */
  entryU?: number;
  /** Live quotes at entry and at exit, and the spread over the tracker's checks (strategy/quotes.ts). */
  quoteIn?: QuoteSnap | null;
  quoteOut?: QuoteSnap | null;
  quotes?: QuoteStats;
  /** When the futures exit rule fired (the close is at the first live premium after it). */
  exitRuleAt?: number;
  /** Closed as data_unknown: the first minute of the call's life the server excluded (epoch ms). */
  dataUnknownAt?: number;
  /** The write was confirmed after the signal's 15-minute life: recorded, never pushed as a fresh call. */
  late?: boolean;
}

// Every page's own trade log is a rolling window capped at this many entries
// per key. Well past what any real trading day produces per key, so
// "study today's results" actually has today's results to look at.
export const MAX_HISTORY = 200;

export interface ProjLike {
  strike: number;
  optSide: "CE" | "PE";
  entry: number;
  targets: [number, number, number];
  stop: number;
}

// The stop this trade will ACTUALLY exit on next, as opposed to entry.stop
// (the original level, frozen at open). Once Target 1 is touched a pullback
// to breakeven closes it neutral; once Target 2 is touched the floor rises
// to the Target 1 level. Every card/row showing "SL ₹..." should show THIS.
export function effectiveStopFor(entry: TradeLogEntry): number {
  if (entry.manage === "hold") return entry.stop;
  return entry.targetsHit[1] ? entry.targets[0] : entry.targetsHit[0] ? entry.entry : entry.stop;
}

export function liveLtpFor(options: OptionsAnalytics | undefined, strike: number, optSide: "CE" | "PE", exitQuote: "ltp" | "bid" = "ltp"): number | null {
  // A long option exits at the bid, not at the last traded price. Callers that
  // explicitly request bid-based tracking never fall back to LTP when the book is empty.
  if (!options || options.error || !Array.isArray(options.rows)) return null;
  const row = options.rows.find((r) => r && r.strike === strike);
  if (!row) return null;
  const leg = optSide === "CE" ? row.call : row.put;
  const value = exitQuote === "bid" ? leg?.bid : leg?.ltp;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : null;
}

function makeId(proj: ProjLike, now: number): string {
  return `${proj.strike}-${proj.optSide}-${now}`;
}

export function openNewEntry(proj: ProjLike, now: number, meta?: TradeLogEntry["meta"], decision?: Decision6): TradeLogEntry {
  return {
    id: makeId(proj, now),
    strike: proj.strike,
    optSide: proj.optSide,
    entry: proj.entry,
    targets: proj.targets,
    stop: proj.stop,
    targetsHit: [false, false, false],
    status: "running",
    closed: false,
    openedAt: now,
    closedAt: null,
    meta,
    decision,
    highWaterMark: proj.entry,
  };
}

// Advances one open entry against a fresh live premium. Target HITS are
// permanent once touched (drives the trailing stop/closure below). Target
// TOUCHES keep counting on every fresh crossing. Close rules, in order:
// hit stop before any target -> SL Hit; after Target 1 the effective stop
// trails to breakeven; after Target 2 it trails to the Target 1 level;
// Target 3 fully closes. On any close, exitPrice records the real observed
// premium (liveLtp), not the rule level -- so losses that gapped through the
// stop are booked at the true fill, not flattered. Returns the SAME object
// reference when nothing changed, so callers can skip a write.
export function advanceOpenEntry(entry: TradeLogEntry, liveLtp: number | null, now: number): TradeLogEntry {
  // A futures-tracked Ai Happy call is moved only by its tested futures exits (server side).
  if (entry.closed || liveLtp === null || entry.manage === "futures") return entry;

  const priorAbove = entry.targetAboveState ?? entry.targetsHit;
  const aboveNow: [boolean, boolean, boolean] = [liveLtp >= entry.targets[0], liveLtp >= entry.targets[1], liveLtp >= entry.targets[2]];
  const stateChanged = aboveNow.some((v, i) => v !== priorAbove[i]);

  const priorTouches = entry.targetTouches ?? [0, 0, 0];
  const targetTouches = priorTouches.map((t, i) => t + (aboveNow[i] && !priorAbove[i] ? 1 : 0)) as [number, number, number];

  const targetsHit: [boolean, boolean, boolean] = [
    entry.targetsHit[0] || aboveNow[0],
    entry.targetsHit[1] || aboveNow[1],
    entry.targetsHit[2] || aboveNow[2],
  ];

  const priorHigh = entry.highWaterMark ?? entry.entry;
  const highWaterMark = Math.max(priorHigh, liveLtp);
  const highChanged = highWaterMark !== priorHigh;

  if (targetsHit[2] && entry.manage !== "hold") {
    if (entry.status === "target3_hit") return entry;
    return { ...entry, targetsHit, targetTouches, targetAboveState: aboveNow, highWaterMark, status: "target3_hit", closed: true, closedAt: entry.closedAt ?? now, exitPrice: liveLtp };
  }

  const hold = entry.manage === "hold";
  const effectiveStop = hold ? entry.stop : targetsHit[1] ? entry.targets[0] : targetsHit[0] ? entry.entry : entry.stop;
  if (liveLtp <= effectiveStop) {
    const status: TradeLogStatus = hold ? "sl_hit" : targetsHit[1] ? "stopped_after_t1" : targetsHit[0] ? "stopped_breakeven" : "sl_hit";
    return { ...entry, targetsHit, targetTouches, targetAboveState: aboveNow, highWaterMark, status, closed: true, closedAt: now, exitPrice: liveLtp };
  }

  if (!stateChanged && !highChanged) return entry;
  return { ...entry, targetsHit, targetTouches, targetAboveState: aboveNow, highWaterMark, status: "running" };
}

/** After a stop-loss close, the same strike + side cannot re-open for this long. */
export const REENTRY_COOLDOWN_MS = 10 * 60_000;

function isStopClose(e: TradeLogEntry): boolean {
  return e.status === "sl_hit" || e.status === "stopped_breakeven" || e.status === "stopped_after_t1";
}

// Pure reducer over one key's trade log: advances the currently open entry
// (if any) against the live premium, or opens a fresh entry once the previous
// one has closed and the engine is newly actionable again. Returns the SAME
// array reference when nothing changed.
export function advanceTradeLog(
  history: TradeLogEntry[],
  ctx: {
    decision: Decision6;
    insufficient: string | null | undefined;
    optSide: "CE" | "PE" | null | undefined;
    proj: ProjLike | null;
    liveLtpForOpen: number | null;
    meta?: TradeLogEntry["meta"];
  },
  now: number,
  maxHistory = MAX_HISTORY
): TradeLogEntry[] {
  const last = history[history.length - 1];
  const open = last && !last.closed ? last : undefined;

  if (open) {
    const advanced = advanceOpenEntry(open, ctx.liveLtpForOpen, now);
    if (advanced === open) return history;
    const next = [...history.slice(0, -1), advanced];
    return next.length > maxHistory ? next.slice(next.length - maxHistory) : next;
  }

  if (!ctx.insufficient && ctx.decision !== "WAIT" && ctx.optSide && ctx.proj) {
    // No instant re-entry into a leg that has just been stopped out. Without
    // this, a stale option-chain snapshot (entry above the real premium)
    // re-opened the same strike every scan and the next fresh quote stopped
    // it out again -- dozens of identical losing lines in a minute.
    if (last && last.closed && isStopClose(last) && last.strike === ctx.proj.strike && last.optSide === ctx.optSide && now - (last.closedAt ?? last.openedAt) < REENTRY_COOLDOWN_MS) {
      return history;
    }
    const created = openNewEntry({ strike: ctx.proj.strike, optSide: ctx.optSide, entry: ctx.proj.entry, targets: ctx.proj.targets, stop: ctx.proj.stop }, now, ctx.meta, ctx.decision);
    const next = [...history, created];
    return next.length > maxHistory ? next.slice(next.length - maxHistory) : next;
  }

  return history;
}

// Merges one key's two entry lists by id (a real union, not a whole-array
// pick). For an id both sides have, the closed/more-advanced version always
// wins -- which is exactly what lets the Cron close a trade server-side and
// have that close survive even when a browser later pushes its own still-open
// copy of the same id. Otherwise local wins (it's what's actually running).
// Capped to MAX_HISTORY, keeping the newest by open time.
/**
 * Two running copies of the same trade, merged so progress only moves forward.
 *
 * The old rule let the local copy win whole, which silently discarded every
 * target hit the cron recorded on a trade that was still open: the cron
 * re-reads KV before writing and merges with THAT copy as "local", so its own
 * T1 was overwritten by the un-advanced copy on the same write. Since the
 * trailing stop is derived from targetsHit (T1 hit -> stop to breakeven), a
 * trade that touched T1 while the app was shut and then fell back was booked
 * as a stop-loss at the original stop instead of a breakeven exit.
 *
 * Every progress field is monotonic, so it merges without choosing a winner:
 * a target once hit stays hit, touches and the high-water mark take the
 * larger. Everything else comes from whichever copy got further.
 */
function mergeRunningProgress(a: TradeLogEntry, b: TradeLogEntry): TradeLogEntry {
  const score = (e: TradeLogEntry) => e.targetsHit.filter(Boolean).length * 1e9 + (e.highWaterMark ?? 0);
  const base = score(a) >= score(b) ? a : b;
  const targetsHit: [boolean, boolean, boolean] = [
    a.targetsHit[0] || b.targetsHit[0],
    a.targetsHit[1] || b.targetsHit[1],
    a.targetsHit[2] || b.targetsHit[2],
  ];
  const merged: TradeLogEntry = { ...base, targetsHit };
  if (a.targetTouches || b.targetTouches) {
    const ta = a.targetTouches ?? [0, 0, 0];
    const tb = b.targetTouches ?? [0, 0, 0];
    merged.targetTouches = [Math.max(ta[0], tb[0]), Math.max(ta[1], tb[1]), Math.max(ta[2], tb[2])];
  }
  if (typeof a.highWaterMark === "number" || typeof b.highWaterMark === "number") {
    merged.highWaterMark = Math.max(a.highWaterMark ?? Number.NEGATIVE_INFINITY, b.highWaterMark ?? Number.NEGATIVE_INFINITY);
  }
  return merged;
}

export function mergeTradeLogEntryLists(local: TradeLogEntry[], server: TradeLogEntry[]): TradeLogEntry[] {
  const byId = new Map<string, TradeLogEntry>();
  for (const e of server) byId.set(e.id, e);
  for (const e of local) {
    const existing = byId.get(e.id);
    if (existing && !existing.closed && !e.closed) {
      // Both copies still running: merge PROGRESS, never pick a side whole.
      byId.set(e.id, mergeRunningProgress(e, existing));
    } else if (!existing || !existing.closed) {
      byId.set(e.id, e);
    } else if (e.closed) {
      // Both sides closed the same trade. The FIRST close is the real one;
      // anything later is a second opinion on a trade that had already
      // finished. Letting the local copy win unconditionally lost real
      // results: the server closes a trade at the bell with the observed
      // premium, and next morning a phone still holding a stale "running"
      // copy runs its own stale-close as breakeven and pushes -- overwriting
      // a real loss or gain with zero.
      const localAt = e.closedAt ?? Number.POSITIVE_INFINITY;
      const serverAt = existing.closedAt ?? Number.POSITIVE_INFINITY;
      if (localAt < serverAt) byId.set(e.id, e);
    }
    // else: server closed, local still running -- a stale copy never reopens it.
  }
  const merged = Array.from(byId.values()).sort((a, b) => a.openedAt - b.openedAt);
  const deduped = dedupeOverlappingEntries(merged);
  return deduped.length > MAX_HISTORY ? deduped.slice(deduped.length - MAX_HISTORY) : deduped;
}

export function mergeTradeLogs(
  local: Record<string, TradeLogEntry[]>,
  server: Record<string, TradeLogEntry[]>
): Record<string, TradeLogEntry[]> {
  const keys = new Set([...Object.keys(local), ...Object.keys(server)]);
  const out: Record<string, TradeLogEntry[]> = {};
  for (const key of keys) {
    out[key] = mergeTradeLogEntryLists(local[key] ?? [], server[key] ?? []);
  }
  return out;
}

// The two markets whose option premiums drive every trade-log line. Every
// key across the app ("BEST-CRUDEOIL", "TWENTY20-NATURALGAS-15", ...) embeds
// exactly one of these as a substring, and neither is a substring of the
// other, so a key's symbol can be recovered without knowing which page's
// naming convention produced it.
export const TRADE_LOG_SYMBOLS = ["CRUDEOIL", "NATURALGAS"] as const;
export type TradeLogSymbol = (typeof TRADE_LOG_SYMBOLS)[number];

export function symbolOfTradeLogKey(key: string): TradeLogSymbol | null {
  for (const s of TRADE_LOG_SYMBOLS) if (key.includes(s)) return s;
  return null;
}

/** Every open trade for a symbol that was opened before a given close. */
export function runningBeforeClose(logs: Record<string, TradeLogEntry[]>, symbol: TradeLogSymbol, closeAt: number): { key: string; entry: TradeLogEntry }[] {
  const out: { key: string; entry: TradeLogEntry }[] = [];
  for (const [key, entries] of Object.entries(logs)) {
    if (symbolOfTradeLogKey(key) !== symbol) continue;
    const last = entries[entries.length - 1];
    if (last && !last.closed && last.openedAt < closeAt) out.push({ key, entry: last });
  }
  return out;
}

/**
 * End-of-day force-close: every trade still running when MCX shut is closed
 * at the bell.
 *
 * Without this the app had no end of day at all. A call still open at 23:30
 * stayed "running" all night, and was only closed the next morning when a
 * phone happened to open the app -- as closed_manual, at breakeven, erasing
 * whatever it had actually made or lost.
 *
 * Closed at the LAST observed premium, which is where the position genuinely
 * stood when trading stopped: MCX's quote does not move while it is shut, so
 * a reading taken an hour after the close is the closing price, not a
 * guess. `closedAt` is the close itself, not the moment the cron got round
 * to it, because that is when the trade actually ended.
 *
 * A trade whose strike has no quote at all is still closed -- it cannot
 * resolve on live prices again -- but with no exitPrice, so P&L books it at
 * breakeven rather than inventing an outcome. The caller must only invoke
 * this after a SUCCESSFUL quote fetch; a failed fetch closes nothing.
 */
export function closeRunningAtSessionEnd(
  logs: Record<string, TradeLogEntry[]>,
  symbol: TradeLogSymbol,
  closeAt: number,
  ltpFor: (strike: number, optSide: "CE" | "PE") => number | null
): { logs: Record<string, TradeLogEntry[]>; closed: number; withoutPrice: number } {
  let closed = 0;
  let withoutPrice = 0;
  const next = { ...logs };
  for (const { key, entry } of runningBeforeClose(logs, symbol, closeAt)) {
    const ltp = ltpFor(entry.strike, entry.optSide);
    const hasPrice = typeof ltp === "number" && Number.isFinite(ltp) && ltp > 0;
    const done: TradeLogEntry = { ...entry, closed: true, closedAt: closeAt, status: "closed_eod" };
    if (hasPrice) done.exitPrice = ltp;
    else withoutPrice += 1;
    const entries = next[key];
    next[key] = [...entries.slice(0, -1), done];
    closed += 1;
  }
  return { logs: next, closed, withoutPrice };
}

/**
 * True when the only difference is a new high-water mark on the same running
 * trade. Those change on almost every tick of a rising trade, and saving each
 * one used a large share of the free plan's 1,000 KV writes a day, so they
 * are saved on a slower clock. Everything that changes an OUTCOME -- a target
 * hit, the stop moving, a close, the above/below-target state touches are
 * counted from -- is never "minor".
 */
// 5 minutes on the Workers paid plan (it was 30 on the free plan's 1,000
// writes a day).
export const MINOR_PROGRESS_SAVE_MS = 5 * 60 * 1000;

export function isMinorProgress(was: TradeLogEntry | undefined, now: TradeLogEntry | undefined): boolean {
  if (!was || !now || was.id !== now.id || was.closed || now.closed) return false;
  const { highWaterMark: _a, ...restWas } = was;
  const { highWaterMark: _b, ...restNow } = now;
  return JSON.stringify(restWas) === JSON.stringify(restNow);
}

/** Same, for a whole key's list: only its last (running) entry moved its high. */
export function isMinorListChange(was: TradeLogEntry[] | undefined, now: TradeLogEntry[] | undefined): boolean {
  if (!was || !now || was.length !== now.length || now.length === 0) return false;
  for (let i = 0; i < now.length - 1; i++) if (was[i] !== now[i] && JSON.stringify(was[i]) !== JSON.stringify(now[i])) return false;
  return isMinorProgress(was[was.length - 1], now[now.length - 1]);
}

/** The close of the MCX session a trade was opened in: the first close at or after it opened. */
export function sessionCloseFor(openedAt: number): number {
  for (let ahead = 0; ahead < 10; ahead += 1) {
    const p = istParts(openedAt + ahead * 86_400_000);
    if (!isTradingWeekday(p.weekday)) continue;
    const closeAt = mcxCloseInstant(p.y, p.m, p.d);
    if (closeAt >= openedAt) return closeAt;
  }
  return openedAt;
}

/**
 * How long after the bell the phone waits before closing a stale trade
 * itself -- the server's day-end close, which records the real last premium,
 * gets the first chance.
 */
export const STALE_GRACE_MS = 60 * 60_000;

/**
 * Closes every trade still "running" from an EARLIER session.
 *
 * Every call in this app is intraday, and the server closes them at the bell
 * with the last premium -- but only the trades it knows about. A trade that
 * never reached it (sync refused, e.g. no app key on this phone), or whose
 * contract has expired so no quote ever comes, stayed "running" on the phone
 * for weeks: the browser only closes on a live target or stop. Same rule as
 * the server's own day-end close: closed_eod at that session's close, with no
 * exit price, so P&L books it at breakeven -- never an invented result.
 */
export function sweepStaleRunning(logs: Record<string, TradeLogEntry[]>, now: number): { logs: Record<string, TradeLogEntry[]>; closedKeys: string[] } {
  const closedKeys: string[] = [];
  let next = logs;
  for (const [key, entries] of Object.entries(logs)) {
    // EVERY entry, not just the newest: merging two devices' copies can leave
    // a still-"running" copy of an old call in the MIDDLE of a list (seen
    // live: a 24 Sept call under weeks of later ones). Nothing advances a
    // middle entry -- page and server only move the newest -- so it stayed
    // "running" for good, and the page's search for a running call found it.
    let changed = false;
    const fixed = entries.map((e) => {
      if (e.closed) return e;
      const closeAt = sessionCloseFor(e.openedAt);
      if (now < closeAt + STALE_GRACE_MS) return e;
      changed = true;
      return { ...e, closed: true, closedAt: closeAt, status: "closed_eod" as const };
    });
    if (!changed) continue;
    if (next === logs) next = { ...logs };
    next[key] = fixed;
    closedKeys.push(key);
  }
  return { logs: next, closedKeys };
}
