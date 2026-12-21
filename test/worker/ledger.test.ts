// The permanent ledger keeps every call as it first closed -- losers too --
// even after the rolling trade log has dropped it, and never rewrites a row.

import { expect, test } from "vitest";
import { MAX_HISTORY, type TradeLogEntry } from "../../frontend/src/utils/tradeLogCore";
import type { CardCall } from "../../frontend/src/utils/tradeCardLog";
import { saveTradeLogsToKv } from "../../src/storage";
import { isSharded, migrateTradeLogs, pushTradeLogs, readAllTradeLogsJson, readTradeLogKey, saveCronResult, listTradeLogKeys } from "../../src/tradeLogStore";
import { appendToLedger, backfillLedger, cardRows, readLedgerJson, type LedgerRow } from "../../src/ledger";

function makeKv() {
  const store = new Map<string, string>();
  const meta = new Map<string, unknown>();
  const asType = (v: string | null, type?: string) => (v === null ? null : type === "json" ? JSON.parse(v) : type === "stream" ? new Response(v).body : v);
  return {
    store,
    async get(key: string, type?: string) { return asType(store.get(key) ?? null, type); },
    async getWithMetadata(key: string, type?: string) { return { value: asType(store.get(key) ?? null, type), metadata: meta.get(key) ?? null }; },
    async put(key: string, value: string, opts?: { metadata?: unknown }) { store.set(key, value); if (opts?.metadata !== undefined) meta.set(key, opts.metadata); },
    async delete(key: string) { store.delete(key); meta.delete(key); },
  };
}
type Kv = ReturnType<typeof makeKv>;
const envWith = (kv: Kv) => ({ COMMODITY_KV: kv }) as never;
const NOW = Date.now();

let n = 0;
function entry(over: Partial<TradeLogEntry> = {}): TradeLogEntry {
  n += 1;
  return {
    id: `t${n}`, strike: 6000 + n, optSide: "CE", entry: 100, targets: [110, 120, 130], stop: 90,
    targetsHit: [false, false, false], status: "sl_hit", closed: true, openedAt: NOW - 3600_000 + n * 1000, closedAt: NOW - 3600_000 + n * 1000 + 500, exitPrice: 88,
    ...over,
  } as TradeLogEntry;
}
const running = (over: Partial<TradeLogEntry> = {}) => entry({ status: "running", closed: false, closedAt: null, exitPrice: undefined, ...over });

async function sharded(logs: Record<string, TradeLogEntry[]> = { "BEST-CRUDEOIL": [] }) {
  const kv = makeKv();
  await saveTradeLogsToKv(envWith(kv), logs);
  for (let i = 0; i < 10 && !(await isSharded(envWith(kv))); i++) await migrateTradeLogs(envWith(kv));
  return kv;
}
const ledger = async (kv: Kv, months = 4) => JSON.parse(await readLedgerJson(envWith(kv), months)) as { since: number | null; rows: LedgerRow[] };

test("a call is archived when it first closes, and the row is never rewritten", async () => {
  const kv = await sharded();
  const open = running();
  await pushTradeLogs(envWith(kv), { "BEST-CRUDEOIL": [open] });
  expect((await ledger(kv)).rows).toHaveLength(0); // still running: not a result yet

  const lost = { ...open, status: "sl_hit", closed: true, closedAt: open.openedAt + 60_000, exitPrice: 70 } as TradeLogEntry;
  await pushTradeLogs(envWith(kv), { "BEST-CRUDEOIL": [lost] });
  let rows = (await ledger(kv)).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ k: "BEST-CRUDEOIL", id: open.id, kind: "log" });
  expect((rows[0].e as TradeLogEntry).exitPrice).toBe(70);

  // A later, different "close" of the same call (a stale phone) changes nothing in the ledger.
  await pushTradeLogs(envWith(kv), { "BEST-CRUDEOIL": [{ ...lost, exitPrice: 100, status: "closed_manual", closedAt: lost.closedAt! + 5000 }] });
  rows = (await ledger(kv)).rows;
  expect(rows).toHaveLength(1);
  expect((rows[0].e as TradeLogEntry).exitPrice).toBe(70);
});

test("losers stay in the ledger after the rolling log has dropped them", async () => {
  const kv = await sharded();
  const calls = Array.from({ length: MAX_HISTORY + 15 }, () => entry());
  for (const c of calls) await pushTradeLogs(envWith(kv), { "BEST-CRUDEOIL": [c] });
  const log = JSON.parse(await readAllTradeLogsJson(envWith(kv)))["BEST-CRUDEOIL"] as TradeLogEntry[];
  expect(log.length).toBe(MAX_HISTORY);
  const rows = (await ledger(kv)).rows;
  expect(rows.length).toBe(MAX_HISTORY + 15);
  expect(rows.every((r) => (r.e as TradeLogEntry).status === "sl_hit")).toBe(true);
  expect(rows.map((r) => r.at)).toEqual([...rows.map((r) => r.at)].sort((a, b) => a - b));
});

test("a trade the cron closes is archived too", async () => {
  const kv = await sharded();
  const open = running();
  await pushTradeLogs(envWith(kv), { "SHOOT-NATURALGAS-15": [open] });
  const closed = { ...open, status: "target3_hit", closed: true, closedAt: open.openedAt + 120_000, exitPrice: 131 } as TradeLogEntry;
  await saveCronResult(envWith(kv), { "SHOOT-NATURALGAS-15": [open] }, { "SHOOT-NATURALGAS-15": [closed] }, new Map());
  const rows = (await ledger(kv)).rows;
  expect(rows).toHaveLength(1);
  expect(rows[0]).toMatchObject({ k: "SHOOT-NATURALGAS-15", id: open.id });
  expect((await readTradeLogKey(envWith(kv), "SHOOT-NATURALGAS-15"))[0].closed).toBe(true);
});

test("rows are kept by IST month and read back for the months asked", async () => {
  const kv = makeKv();
  const old = entry({ openedAt: NOW - 200 * 86_400_000, closedAt: NOW - 200 * 86_400_000 + 1 });
  const fresh = entry();
  await appendToLedger(envWith(kv), [old, fresh].map((e) => ({ k: "LITE-CRUDEOIL", id: e.id, kind: "log", at: e.openedAt, e }) as LedgerRow));
  expect((await ledger(kv, 2)).rows.map((r) => r.id)).toEqual([fresh.id]);
  expect((await ledger(kv, 12)).rows.map((r) => r.id)).toEqual([old.id, fresh.id]);
});

test("backfill copies what the logs and the Trade Card still hold, once", async () => {
  const kv = await sharded({ "BEST-CRUDEOIL": [entry(), entry(), running()], "LITE-NATURALGAS": [entry()] });
  const card: CardCall = { id: "c1", symbol: "CRUDEOIL", side: "PE", candleAt: new Date(NOW - 7200_000).toISOString(), openedAt: new Date(NOW - 7000_000).toISOString(), entry: 6000, stop: 6020, t1: 5960, reason: "", closed: true, result: "stop", exit: 6020, closedAt: new Date(NOW - 6000_000).toISOString(), pnlPts: -20, r: -1, bestPts: 3, tier: "trust" };
  const keys = (await listTradeLogKeys(envWith(kv)))!;
  const read = (k: string) => readTradeLogKey(envWith(kv), k);
  const cards = async () => ({ CRUDEOIL: [card] });
  let guard = 0;
  while ((await backfillLedger(envWith(kv), keys, read, cards, 1)) && guard++ < 10);
  const got = await ledger(kv);
  expect(got.since).not.toBeNull();
  expect(got.rows.filter((r) => r.kind === "log")).toHaveLength(3); // the running trade is not a result
  expect(got.rows.filter((r) => r.kind === "card").map((r) => r.k)).toEqual(["TRUST-CRUDEOIL-trust"]);
  // Done means done: another run adds nothing.
  expect(await backfillLedger(envWith(kv), keys, read, cards, 1)).toBe(false);
  expect((await ledger(kv)).rows).toHaveLength(4);
});

test("Trade Card rows use the same keys as its page report", () => {
  const c = { id: "x", tier: undefined, closed: true, openedAt: new Date(NOW).toISOString() } as unknown as CardCall;
  expect(cardRows("NATURALGAS", [c])[0].k).toBe("TRUST-NATURALGAS-card");
  expect(cardRows("NATURALGAS", [{ ...c, closed: false }])).toHaveLength(0);
});
