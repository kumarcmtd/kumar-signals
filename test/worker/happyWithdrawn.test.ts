import { afterEach, expect, test, vi } from "vitest";
import type { TradeLogEntry } from "../../frontend/src/utils/tradeLogCore";
import { VALIDATED } from "../../frontend/src/utils/strategy/validated";

// The forensic audit (23 Dec 2026) withdrew the Crude CALL setting: the server makes no call at all -- it does
// not even fetch market data for it -- and never swaps in another setting.
const pushTradeLogs = vi.fn(async (_env: unknown, _body: Record<string, TradeLogEntry[]>) => {});
vi.mock("../../src/tradeLogStore", () => ({ pushTradeLogs: (e: unknown, b: Record<string, TradeLogEntry[]>) => pushTradeLogs(e, b), readTradeLogKey: async () => [] }));
const getNearestFuture = vi.fn(async () => ({ instrument_key: "MCX_FO|1", trading_symbol: "CRUDEOIL FUT" }));
vi.mock("../../src/upstox", () => ({ getNearestFuture: () => getNearestFuture() }));
const pushes: string[] = [];
vi.mock("../../src/notify", () => ({ NTFY_TOPIC_KV_KEY: "ntfy", sendNtfyNotification: async (_t: string, title: string) => (pushes.push(title), { ok: true }) }));

import { runHappyCallCheck } from "../../src/happyCron";

afterEach(() => vi.useRealTimers());
const kv = () => {
  const m = new Map<string, string>([["access_token", "t"], ["ntfy", "topic"]]);
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
};

test("the withdrawn Crude setting makes no call, fetches nothing and pushes nothing", async () => {
  expect(VALIDATED.find((c) => c.sym === "CRUDEOIL")?.withdrawn?.on).toBe("2026-12-23");
  expect(VALIDATED.some((c) => c.sym === "NATURALGAS")).toBe(false);
  // Tuesday 22 Dec 2026, 13:05 IST: four minutes after a 4-hour candle closed, MCX open.
  const now = Date.parse("2026-12-22T13:05:00+05:30");
  vi.useFakeTimers();
  vi.setSystemTime(now);
  const report = await runHappyCallCheck({ COMMODITY_KV: kv() } as never, now);
  expect(report.join(" ")).toMatch(/NO TRADE -- no qualified strategy \(the last one was withdrawn/);
  expect(getNearestFuture).not.toHaveBeenCalled();
  expect(pushTradeLogs).not.toHaveBeenCalled();
  expect(pushes).toHaveLength(0);
});
