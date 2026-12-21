import { expect, test } from "vitest";
import { breakdown, collectCalls, statsOf, within } from "../utils/audit/performance";
import type { TradeLogEntry } from "../utils/tradeLogCore";

const NOW = Date.UTC(2026, 11, 21, 12);
let n = 0;
function e(over: Partial<TradeLogEntry> = {}): TradeLogEntry {
  n++;
  return {
    id: `c${n}`, strike: 6000 + n * 50, optSide: "CE", entry: 100, targets: [110, 120, 130], stop: 90,
    targetsHit: [false, false, false], status: "sl_hit", closed: true, openedAt: NOW - n * 3600_000, closedAt: NOW - n * 3600_000 + 600_000, exitPrice: 90,
    ...over,
  } as TradeLogEntry;
}

test("the archived copy of a call wins over the live log, and each call counts once", () => {
  const live = e({ status: "closed_manual", exitPrice: 100 });
  const archived = { ...live, status: "sl_hit", exitPrice: 80 } as TradeLogEntry;
  const calls = collectCalls([{ k: "BEST-CRUDEOIL", e: archived }], { "BEST-CRUDEOIL": [live] });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toMatchObject({ archived: true, state: "stop", page: "Best Call", sym: "CRUDEOIL" });
  // (80 - 100) x 100 barrels, minus Rs 150 estimated charges.
  expect(calls[0].netRs).toBe(-2150);
});

test("a day-end loss is a loss: the win rate counts every closed call", () => {
  const calls = collectCalls([], {
    "LITE-NATURALGAS": [
      e({ status: "target3_hit", exitPrice: 102 }), // +2.5k - 200
      e({ status: "closed_eod", exitPrice: 99 }), // -1,250 - 200
      e({ status: "running", closed: false, closedAt: null, exitPrice: undefined }),
    ],
  });
  const s = statsOf(calls);
  expect(s).toMatchObject({ calls: 3, active: 1, target: 1, other: 1, closed: 2, wins: 1, winPct: 50 });
  expect(s.netRs).toBe(2500 - 200 - 1250 - 200);
  expect(s.maxLossStreak).toBe(1);
});

test("breakdowns by page, timeframe and side, and the day windows", () => {
  const logs = {
    "CRUDEOIL-15": [e({ optSide: "PE", openedAt: NOW - 2 * 86_400_000 })],
    "CRUDEOIL-60": [e({ openedAt: NOW - 20 * 86_400_000 })],
    "SOMETHING-ELSE": [e()],
  };
  const calls = collectCalls([], logs);
  expect(calls).toHaveLength(2); // the unknown key is skipped
  expect(breakdown(calls, (c) => c.tf).map(([k]) => k).sort()).toEqual(["15m", "1h"]);
  expect(breakdown(calls, (c) => c.side).map(([k, s]) => [k, s.calls])).toEqual([["CE", 1], ["PE", 1]]);
  expect(within(calls, 7, NOW)).toHaveLength(1);
  expect(within(calls, null, NOW)).toHaveLength(2);
});
