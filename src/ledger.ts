// The permanent call ledger. Every call any page makes is copied here the
// moment it FIRST closes, exactly as it closed, and is never changed or
// deleted afterwards -- losers included. The trade logs themselves are a
// rolling window (200 calls per page, 150 per market for the Trade Card),
// so on their own they quietly forget old results; this is the record.
//
// LAYOUT
//   ledger:v1:<logKey>:<yyyy-mm>  that page's calls opened in that IST month,
//                                 as a JSON array, oldest first
//   ledger:v1:index               every shard name, as a JSON array
//   ledger:v1:backfill            keys already copied in from the old logs
//
// Rows are { k, id, kind, at, e } -- kind "log" holds a page's TradeLogEntry,
// kind "card" a Trade Card call -- stored whole, so nothing is lost in
// translation and the app scores them with the same code as the logs.

import type { TradeLogEntry } from "../frontend/src/utils/tradeLogCore";
import type { CardCall } from "../frontend/src/utils/tradeCardLog";
import type { Env } from "./env";

export type LedgerRow = { k: string; id: string; kind: "log"; at: number; e: TradeLogEntry } | { k: string; id: string; kind: "card"; at: number; e: CardCall };

const INDEX_KEY = "ledger:v1:index";
const BACKFILL_KEY = "ledger:v1:backfill";
const IST_MS = 5.5 * 3600_000;
const month = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 7);
const shardName = (k: string, m: string) => `ledger:v1:${k}:${m}`;

function parseRows(raw: string | null): LedgerRow[] {
  if (!raw) return [];
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function readIndex(env: Env): Promise<string[]> {
  const v = parseRows((await env.COMMODITY_KV.get(INDEX_KEY)) as string | null) as unknown as string[];
  return v.filter((s) => typeof s === "string");
}

/** Adds rows that are not in the ledger yet. Rows already there are never touched. */
export async function appendToLedger(env: Env, rows: LedgerRow[]): Promise<number> {
  const groups = new Map<string, LedgerRow[]>();
  for (const r of rows) {
    const name = shardName(r.k, month(r.at));
    const g = groups.get(name);
    if (g) g.push(r);
    else groups.set(name, [r]);
  }
  let added = 0;
  const fresh: string[] = [];
  for (const [name, list] of groups) {
    const raw = (await env.COMMODITY_KV.get(name)) as string | null;
    const have = parseRows(raw);
    const ids = new Set(have.map((r) => r.id));
    const add = list.filter((r) => !ids.has(r.id));
    if (!add.length) continue;
    const next = [...have, ...add].sort((a, b) => a.at - b.at);
    await env.COMMODITY_KV.put(name, JSON.stringify(next));
    added += add.length;
    if (raw === null) fresh.push(name);
  }
  if (fresh.length) {
    const index = await readIndex(env);
    await env.COMMODITY_KV.put(INDEX_KEY, JSON.stringify([...new Set([...index, ...fresh])]));
  }
  return added;
}

/** Trade-log entries that closed between `before` and `after` (closed now, not closed or absent before). */
export function newlyClosed(before: TradeLogEntry[], after: TradeLogEntry[]): TradeLogEntry[] {
  const was = new Map(before.map((e) => [e.id, e.closed]));
  return after.filter((e) => e.closed && was.get(e.id) !== true);
}

export const logRows = (k: string, entries: TradeLogEntry[]): LedgerRow[] => entries.filter((e) => e.closed).map((e) => ({ k, id: e.id, kind: "log", at: e.openedAt, e }));

export const cardRows = (sym: string, calls: CardCall[]): LedgerRow[] =>
  calls.filter((c) => c.closed).map((c) => ({ k: `TRUST-${sym}-${c.tier ?? "card"}`, id: c.id, kind: "card", at: Date.parse(c.openedAt), e: c }));

/** GET /api/ledger -- every row opened in the last `months` IST months (this one included), oldest first. Shards are spliced, not parsed. */
export async function readLedgerJson(env: Env, months: number): Promise<string> {
  const now = Date.now();
  const keep = new Set<string>();
  for (let i = 0; i < months; i++) {
    const d = new Date(now + IST_MS);
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - i);
    keep.add(d.toISOString().slice(0, 7));
  }
  const names = (await readIndex(env)).filter((n) => keep.has(n.slice(-7)));
  const raws = await Promise.all(names.map((n) => env.COMMODITY_KV.get(n)));
  const bodies = raws.map((r) => (typeof r === "string" && r.startsWith("[") ? r.slice(1, -1).trim() : "")).filter(Boolean);
  const since = (await env.COMMODITY_KV.get("ledger:v1:started")) ?? null;
  return `{"since":${since === null ? "null" : JSON.stringify(Number(since))},"rows":[${bodies.join(",")}]}`;
}

/**
 * One-time copy of every closed call the logs still hold, a few keys per run
 * (cron), so the record also keeps what was made before the ledger existed.
 * Returns true while there is still work left.
 */
export async function backfillLedger(env: Env, keys: string[], readKey: (k: string) => Promise<TradeLogEntry[]>, cards: () => Promise<Partial<Record<string, CardCall[]>>>, perRun = 4): Promise<boolean> {
  const raw = (await env.COMMODITY_KV.get(BACKFILL_KEY)) as string | null;
  const done = new Set(parseRows(raw) as unknown as string[]);
  if (done.has("*")) return false;
  if (raw === null) await env.COMMODITY_KV.put("ledger:v1:started", String(Date.now()));
  const todo = keys.filter((k) => !done.has(k)).slice(0, perRun);
  for (const k of todo) {
    await appendToLedger(env, logRows(k, await readKey(k)));
    done.add(k);
  }
  if (todo.length < perRun) {
    // Logs done; the Trade Card's calls last, then never again.
    const c = await cards();
    for (const [sym, list] of Object.entries(c)) await appendToLedger(env, cardRows(sym, list ?? []));
    done.add("*");
  }
  await env.COMMODITY_KV.put(BACKFILL_KEY, JSON.stringify([...done]));
  return !done.has("*");
}
