import { expect, test } from "vitest";
import { configTag, liveMonitor, liveNetRs } from "../utils/strategy/liveMonitor";
import { VALIDATED } from "../utils/strategy/validated";
import type { TradeLogEntry } from "../utils/tradeLogCore";

// The older rule (profit factor / drawdown), as used by a setting without calibrated bounds.
const c = { ...VALIDATED[0], monitor: undefined };
const tag = configTag(c);
let n = 0;
/** A closed CALL bought at 150 and sold at `exit` (live premiums), from this setting unless told otherwise. */
const call = (exit: number, config = tag): TradeLogEntry => {
  n++;
  return { id: `x${n}`, strike: 6000, optSide: "CE", entry: 150, targets: [180, 195, 195], stop: 130, targetsHit: [false, false, false], status: exit >= 150 ? "target3_hit" : "sl_hit", closed: true, openedAt: n * 3600_000, closedAt: n * 3600_000 + 1800_000, exitPrice: exit, practice: true, signal: { strategy: "EMA momentum", tf: 240, at: n * 3600_000, dataAt: null, regime: null, testedWinPct: 51, testedCalls: 53, underlying: 6000, stopU: 5950, targetsU: [6050, 6062, 6075], premiumRatio: 1, netRr: 1.3, config } };
};

test("live P&L of a call: live premiums, spread and charges as tested", () => {
  const e = call(180);
  expect(liveNetRs(e, "CRUDEOIL")).toBeLessThan(30 * 100);
  expect(liveNetRs(e, "CRUDEOIL")).toBeGreaterThan(30 * 100 - 400);
});

test("too few calls: proving; only this setting's calls count", () => {
  const r = liveMonitor(c, [call(180), call(120), call(120, "ema_momentum|240|2|3")]);
  expect(r).toMatchObject({ status: "proving", closed: 2 });
});

test("20+ calls with a live profit factor under 0.8: suspended, with the reason", () => {
  const log = [...Array.from({ length: 6 }, () => call(175)), ...Array.from({ length: 14 }, () => call(130))];
  const r = liveMonitor(c, log);
  expect(r.status).toBe("suspended");
  expect(r.reason).toMatch(/live profit factor/);
});

test("30+ calls making money: holding up live", () => {
  const log = [...Array.from({ length: 18 }, () => call(185)), ...Array.from({ length: 12 }, () => call(135))];
  const r = liveMonitor(c, log);
  expect(r.status).toBe("holding");
  expect(r.closed).toBe(30);
});
