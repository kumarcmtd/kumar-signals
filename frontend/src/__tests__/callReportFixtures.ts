// Made-up records (OFFLINE) for the AI CALL PERFORMANCE REPORT tests: shaped exactly like the app's trade-log
// entries, Trade Card calls, ledger rows and AI-BEST signals. They test the report's rules; they are not results.
import type { LedgerRow } from "../api/client";
import type { BestSignal } from "../utils/aiBest/history";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import type { CardCall } from "../utils/tradeCardLog";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import type { ReportInput } from "../utils/callReport/report";

export const ist = (s: string) => Date.parse(`${s}+05:30`);
export const T0 = ist("2026-12-28T10:00:00");
export const MIN = 60_000;
export const HAPPY = "HAPPY-CRUDEOIL-60";
export const T2020 = "TWENTY20-NATURALGAS-LIVE";

export function log(over: Partial<TradeLogEntry> = {}): TradeLogEntry {
  return {
    id: "L1",
    strike: 5600,
    optSide: "CE",
    entry: 100,
    targets: [120, 140, 160],
    stop: 80,
    targetsHit: [false, false, false],
    status: "running",
    closed: false,
    openedAt: T0,
    closedAt: null,
    ...over,
  };
}
export const closedLog = (over: Partial<TradeLogEntry>): TradeLogEntry => log({ closed: true, closedAt: T0 + 30 * MIN, ...over });

export function card(over: Partial<CardCall> = {}): CardCall {
  return {
    id: "C1",
    symbol: "CRUDEOIL",
    side: "CE",
    candleAt: new Date(T0 - 5 * MIN).toISOString(),
    openedAt: new Date(T0).toISOString(),
    entry: 5600,
    stop: 5580,
    t1: 5640,
    reason: "test",
    closed: false,
    result: null,
    exit: null,
    closedAt: null,
    pnlPts: null,
    r: null,
    bestPts: 0,
    tier: "trust",
    t2: 5660,
    opt: { strike: 5600, entry: 150, stop: 140, t1: 170, t2: 180, delta: 0.5 },
    ...over,
  };
}

export function best(over: Partial<BestSignal> = {}): BestSignal {
  return {
    id: "B1",
    sym: "NATURALGAS",
    side: "PE",
    setup: "breakdown",
    tf: 15,
    at: T0,
    score: 80,
    option: "NATURALGAS 26 JAN 330 PE",
    strike: 330,
    expiry: "2027-01-26",
    fut: 335,
    futStop: 338,
    futT1: 332,
    futTarget: 329,
    buy: 12.5,
    target: 15,
    stop: 11,
    qty: 1250,
    netTargetRs: 3000,
    maxLossRs: 1900,
    timeExitAt: T0 + 120 * MIN,
    sigma: 0.6,
    T: 0.07,
    basis: 0,
    half: 0.1,
    slip: 0,
    costs: DEFAULT_COSTS,
    validated: false,
    status: "open",
    ...over,
  } as BestSignal;
}

/** Every source at once: a ledger copy that wins, a duplicate, a converted card line, an old log, bad records. */
export function mixedInput(): ReportInput {
  const ledger: LedgerRow[] = [
    // The ledger's copy of L2 (closed at the target) wins over the phone's stale running copy.
    { k: "BEST-CRUDEOIL-15", id: "L2", kind: "log", at: T0 + 30 * MIN, e: closedLog({ id: "L2", openedAt: T0 - 60 * MIN, status: "target3_hit", exitPrice: 130 }) },
    { k: "TRUST-CRUDEOIL-trust", id: "C9", kind: "card", at: T0, e: card({ id: "C9", closed: true, result: "target", exit: 5640, pnlPts: 40, bestPts: 40 }) },
  ];
  return {
    ledger,
    logs: {
      "BEST-CRUDEOIL-15": [
        log({ id: "L2", openedAt: T0 - 60 * MIN }),
        closedLog({ id: "L3", strike: 5700, status: "sl_hit", exitPrice: 70 }),
        // Same leg, opened while L3 was still open: a second device's copy of the same signal.
        closedLog({ id: "L3dup", strike: 5700, openedAt: T0 + 5 * MIN, status: "sl_hit", exitPrice: 70 }),
      ],
      [T2020]: [closedLog({ id: "N1", openedAt: T0 + 60 * MIN, closedAt: T0 + 90 * MIN, status: "closed_eod", exitPrice: 150 })],
      // A converted Trade Card line: read from the card record instead, never twice.
      "TRUST-CRUDEOIL-trust": [closedLog({ id: "C9", status: "target3_hit", exitPrice: 170 })],
      // An old Ai20-20 rule log no page report counts.
      "TWENTY20-CRUDEOIL-15": [closedLog({ id: "OLD" })],
      "HAPPY-NATURALGAS-60": [null as unknown as TradeLogEntry, { id: "bad" } as unknown as TradeLogEntry],
    },
    cards: {
      CRUDEOIL: [card({ id: "C9" }), card({ id: "C10", openedAt: new Date(T0 + 120 * MIN).toISOString(), closed: true, result: "stop", exit: 5580, pnlPts: -20, bestPts: 40 })],
      NATURALGAS: [],
    },
    best: [best({ status: "target", exitAt: T0 + 40 * MIN, exitFut: 329 }), { id: 5 } as unknown as BestSignal],
  };
}
