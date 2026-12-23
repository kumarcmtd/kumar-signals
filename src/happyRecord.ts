// Reliable recording of an Ai Happy paper call (used by src/happyCron.ts).
//   1. A PENDING record is saved first (KV), holding the finished call and its
//      push message.
//   2. The call is written to the trade log under a deterministic id
//      (happy-<symbol>-<signal candle close>), so a retry or an overlapping
//      run can never create a second call -- the merge keeps one entry per id.
//   3. The write is read back; only then is the call CONFIRMED.
//   4. A confirmed call is pushed once: "pushed" is saved BEFORE sending (a
//      missed push is better than a double one) and cleared again if the send
//      fails, so it is retried.
// A write that is not confirmed is retried on the next 5-minute ticks of the
// same session instead of being lost. Once the signal is older than its
// 15-minute life it is still recorded (marked late) but never pushed as a
// fresh call -- the price in that push would be stale (reality audit, fix 6).

import type { TradeLogEntry } from "../frontend/src/utils/tradeLogCore";
import { cachePut, type Env } from "./env";
import { pushTradeLogs, readTradeLogKey } from "./tradeLogStore";

export type HappySym = "CRUDEOIL" | "NATURALGAS";

export interface PendingCall {
  id: string;
  key: string;
  sym: HappySym;
  /** When the signal candle closed. */
  signalAt: number;
  entry: TradeLogEntry;
  createdAt: number;
  attempts: number;
  confirmed: boolean;
  pushed: boolean;
  pushAttempts: number;
  push: { title: string; body: string } | null;
  /** The run that saved this record last for a claim (KV has no locks: write, read back, back off if not ours). */
  owner?: string;
  /** Confirmed after the signal's life: recorded, not pushed. */
  late?: boolean;
}

/** A call pushed later than this after its signal candle closed would carry a stale price: never pushed. */
export const PUSH_WITHIN_MS = 15 * 60_000;

/** Saves `p` as claimed by `runId` and reads it back: false = another run holds it, leave it to that run. */
export async function claim(env: Env, p: PendingCall, runId: string): Promise<boolean> {
  p.owner = runId;
  if (!(await savePending(env, p))) return false;
  const cur = await readPending(env, p.sym);
  return !!cur && cur.id === p.id && cur.owner === runId;
}

export const happyId = (sym: HappySym, signalAt: number) => `happy-${sym}-${signalAt}`;
export const pendingKey = (sym: HappySym) => `happy:pending:${sym}`;
/** Retries stop after this many tries or this long, and never cross into another session. */
export const MAX_ATTEMPTS = 12;
export const MAX_PUSH_ATTEMPTS = 3;
export const RETRY_FOR_MS = 3 * 3600_000;
const IST_MS = 5.5 * 3600_000;
const istDay = (ms: number) => Math.floor((ms + IST_MS) / 86_400_000);

export async function readPending(env: Env, sym: HappySym): Promise<PendingCall | null> {
  try {
    const raw = await env.COMMODITY_KV.get(pendingKey(sym));
    const p = raw ? (JSON.parse(raw) as PendingCall) : null;
    return p && typeof p.id === "string" && p.entry && typeof p.signalAt === "number" ? p : null;
  } catch {
    return null;
  }
}

export const savePending = (env: Env, p: PendingCall) => cachePut(env.COMMODITY_KV, pendingKey(p.sym), JSON.stringify(p), { expirationTtl: 2 * 86_400 });

/** Still worth retrying: unfinished, recent, same session. */
export function needsWork(p: PendingCall, now: number): boolean {
  if (p.confirmed && (p.pushed || p.pushAttempts >= MAX_PUSH_ATTEMPTS || !p.push)) return false;
  return now - p.createdAt < RETRY_FOR_MS && istDay(now) === istDay(p.createdAt) && p.attempts < MAX_ATTEMPTS;
}

async function writeAndVerify(env: Env, p: PendingCall): Promise<boolean> {
  try {
    await pushTradeLogs(env, { [p.key]: [p.entry] });
    const log = await readTradeLogKey(env, p.key);
    return log.some((e) => e.id === p.id);
  } catch {
    return false;
  }
}

/** Moves a pending call forward one step (write + confirm, then push once) and says what happened. */
export async function settle(env: Env, p: PendingCall, send: (title: string, body: string) => Promise<{ ok: boolean; error?: string }>, runId: string, now: number = Date.now()): Promise<string> {
  const stale = now - p.signalAt > PUSH_WITHIN_MS;
  if (!p.confirmed) {
    p.attempts++;
    if (stale && !p.late) {
      // Written after the signal's life: kept on record, marked late, and never pushed as a fresh call.
      p.late = true;
      if (p.entry.signal) p.entry = { ...p.entry, signal: { ...p.entry.signal, late: true } };
    }
    p.confirmed = await writeAndVerify(env, p);
    if (!p.confirmed) {
      await savePending(env, p);
      return p.attempts >= MAX_ATTEMPTS ? `recording NOT confirmed after ${p.attempts} tries -- given up; check the server logs.` : `write not confirmed (try ${p.attempts}) -- will retry on the next tick.`;
    }
    // The old already-handled marker, kept for anything that still reads it.
    await cachePut(env.COMMODITY_KV, `notified:${p.key}`, String(p.signalAt), { expirationTtl: 86_400 });
  }
  let pushed = "not pushed.";
  if (!p.push) pushed = "no ntfy topic saved -- not pushed.";
  else if (!p.pushed && stale) {
    // Too late for a fresh call: the push would carry the signal-time premium. Stop trying.
    p.pushAttempts = MAX_PUSH_ATTEMPTS;
    pushed = `recorded late (signal ${Math.round((now - p.signalAt) / 60_000)} min old) -- not pushed as a fresh call.`;
  } else if (!p.pushed && p.pushAttempts < MAX_PUSH_ATTEMPTS) {
    p.pushAttempts++;
    p.pushed = true;
    if (!(await claim(env, p, runId))) {
      // Not saved, or another run claimed it in between: never risk a second push.
      const cur = await readPending(env, p.sym);
      if (cur && cur.owner !== runId) return `paper call recorded; another run is pushing it.`;
      p.pushed = false;
      pushed = "push held back (could not save the pushed flag -- avoiding a double push).";
    } else {
      const sent = await send(p.push.title, p.push.body).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : "error" }));
      if (sent.ok) pushed = "pushed.";
      else {
        p.pushed = false;
        pushed = `push failed (${sent.error ?? "unknown error"}) -- will retry.`;
      }
    }
  } else if (p.pushed) pushed = "already pushed.";
  await savePending(env, p);
  return `paper call recorded; ${pushed}`;
}
