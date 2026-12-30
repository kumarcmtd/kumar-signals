import { expect, test, vi } from "vitest";
import type { Candle } from "../../src/env";
import { setIntradayFeedStatus } from "../../src/intradayTime";

// AI-BEST's 1-minute feed sends the time its minutes came from the exchange, so the page can tell a finished
// candle from one that was still forming on the server. Unknown time = null (the page then keeps a safety margin).
const { NOW, AT, minute } = vi.hoisted(() => {
  const NOW = Date.parse("2026-12-22T20:07:00+05:30");
  return { NOW, AT: NOW - 9_000, minute: (iso: string, px: number) => ({ date: iso, open: px, high: px + 1, low: px - 1, close: px, volume: 10, oi: 0 }) };
});
vi.mock("../../src/upstox", async () => {
  const { markIntradayTime } = await import("../../src/intradayTime");
  const today = markIntradayTime([minute("2026-12-22T20:05:00+05:30", 6200), minute("2026-12-22T20:06:00+05:30", 6201)], AT);
  return {
    getNearestFuture: async (_t: string, q: string) => ({ instrument_key: `MCX_FO|${q}`, trading_symbol: `${q} FUT` }),
    getIntradayCandles: async (_t: string, key: string) => (key.endsWith("NATURALGAS") ? [minute("2026-12-22T20:06:00+05:30", 330)] : today),
    getHistoricalIntradayCandles: async () => [],
  };
});

import { computeAiBestBars } from "../../src/aiBest";

const kv = () => {
  const m = new Map<string, string>();
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v) };
};

test("full and partial responses carry the data time; an untagged list says null", async () => {
  const env = { COMMODITY_KV: kv() } as never;
  const full = (await computeAiBestBars(env, "t", "CRUDEOIL", null, NOW)) as { asOf: number | null; candles: Candle[]; feed: { source: string; contract: string; dataAt: number | null } };
  expect(full.asOf).toBe(AT);
  expect(full.feed).toMatchObject({ source: "UPSTOX", contract: "CRUDEOIL FUT", dataAt: AT });
  expect(full.candles).toHaveLength(2);
  const part = (await computeAiBestBars(env, "t", "CRUDEOIL", Date.parse("2026-12-22T20:06:00+05:30"), NOW)) as { asOf: number | null; partial: boolean };
  expect(part.partial).toBe(true);
  expect(part.asOf).toBe(AT);
  const gas = (await computeAiBestBars(env, "t", "NATURALGAS", null, NOW)) as { asOf: number | null };
  expect(gas.asOf).toBeNull();
});

test("a stale shared-cache response exposes its original timestamp and exact refresh error", async () => {
  const env = { COMMODITY_KV: kv() } as never;
  setIntradayFeedStatus("MCX_FO|CRUDEOIL", {
    source: "STALE_FALLBACK",
    dataAt: AT,
    checkedAt: NOW,
    lastAttemptAt: NOW,
    lastSuccessAt: AT,
    lastError: "Upstox is rate-limiting this app right now (Cloudflare 1015).",
  });
  const out = (await computeAiBestBars(env, "t", "CRUDEOIL", null, NOW)) as {
    feed: { source: string; dataAt: number | null; checkedAt: number; lastError: string | null };
    asOf: number | null;
  };
  expect(out.asOf).toBe(AT);
  expect(out.feed).toMatchObject({
    source: "STALE_FALLBACK",
    dataAt: AT,
    checkedAt: NOW,
    lastError: expect.stringContaining("Cloudflare 1015"),
  });
});
