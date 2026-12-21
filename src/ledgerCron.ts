// Cron side of the permanent ledger: the one-time copy of the closed calls
// the logs still hold (see ledger.ts). Cheap once done: one KV read a run.

import type { Env } from "./env";
import { backfillLedger } from "./ledger";
import { listTradeLogKeys, readTradeLogKey } from "./tradeLogStore";
import { readCardLogs } from "./tradeCardTracker";

/** True while the copy still has keys left (the caller then skips other optional work). */
export async function runLedgerBackfill(env: Env): Promise<boolean> {
  const keys = await listTradeLogKeys(env);
  if (keys === null) return false; // the sharded store is not there yet
  return backfillLedger(env, keys, (k) => readTradeLogKey(env, k), () => readCardLogs(env));
}
