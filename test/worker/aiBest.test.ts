import { afterEach, expect, test, vi } from "vitest";
import type { Candle } from "../../src/env";

// AI-BEST's server side: the light 1-minute feed, the weather-model snapshots (every 3 hours, last 16 kept, a
// failed model left out, never filled in) and the lot sizes (a value outside a sane range is dropped).
const NOW = Date.parse("2026-12-22T20:07:00+05:30");
const minute = (iso: string, px: number): Candle => ({ date: iso, open: px, high: px + 1, low: px - 1, close: px, volume: 10, oi: 0 });
const today = [minute("2026-12-22T20:05:00+05:30", 6200), minute("2026-12-22T20:06:00+05:30", 6201)];
const prior = [minute("2026-12-19T23:28:00+05:30", 6150), minute("2026-12-21T23:29:00+05:30", 6180), minute("2026-12-21T23:30:00+05:30", 6181)];
const calls = { hist: 0 };
vi.mock("../../src/upstox", () => ({
  getNearestFuture: async (_t: string, q: string) => ({ instrument_key: `MCX_FO|${q}`, trading_symbol: `${q} FUT` }),
  getIntradayCandles: async () => today,
  getHistoricalIntradayCandles: async () => (calls.hist++, prior),
}));

import { computeAiBestBars, computeAiBestContracts, computeAiBestWeather, refreshAiBestWeather } from "../../src/aiBest";

afterEach(() => vi.unstubAllGlobals());
const kv = () => {
  const m = new Map<string, string>();
  let writes = 0;
  return { m, writes: () => writes, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void (writes++, m.set(k, v)) };
};

test("1-minute feed: the last session before today plus today, cached for the day; `since` returns only the newest minutes", async () => {
  const store = kv();
  const env = { COMMODITY_KV: store } as never;
  calls.hist = 0;
  const full = (await computeAiBestBars(env, "t", "CRUDEOIL", null, NOW)) as { candles: Candle[] };
  // Only the last session (21 Dec), never the older one, then today.
  expect(full.candles.map((c) => c.close)).toEqual([6180, 6181, 6200, 6201]);
  await computeAiBestBars(env, "t", "CRUDEOIL", null, NOW);
  expect(calls.hist).toBe(1);
  const part = (await computeAiBestBars(env, "t", "CRUDEOIL", Date.parse("2026-12-22T20:06:00+05:30"), NOW)) as { candles: Candle[]; partial: boolean };
  expect(part.partial).toBe(true);
  expect(part.candles.map((c) => c.close)).toEqual([6201]);
});

function meteo(tMax: number) {
  const days = Array.from({ length: 16 }, (_, i) => new Date(Date.UTC(2026, 11, 22 + i)).toISOString().slice(0, 10));
  const loc = { daily: { time: days, temperature_2m_max: days.map(() => tMax), temperature_2m_min: days.map(() => tMax - 10) } };
  return Array.from({ length: 9 }, () => loc);
}

test("weather snapshots: both models every 3 hours, gas-weighted degree days, a failed model left out, last 16 kept", async () => {
  const store = kv();
  const env = { COMMODITY_KV: store } as never;
  const urls: string[] = [];
  vi.stubGlobal("fetch", async (u: string) => {
    urls.push(u);
    return new Response(JSON.stringify(meteo(5)), { status: 200 });
  });
  await refreshAiBestWeather(env, NOW);
  expect(urls).toHaveLength(2);
  expect(urls.some((u) => u.includes("models=gfs_seamless"))).toBe(true);
  expect(urls.some((u) => u.includes("models=ecmwf_ifs025"))).toBe(true);
  const w = await computeAiBestWeather(env);
  expect(w.snapshots).toHaveLength(1);
  // Mean 0 °C = 32 °F: 33 HDD a day, no CDD.
  expect(w.snapshots[0].models.gfs![0]).toMatchObject({ hdd: 33, cdd: 0 });
  // Within 3 hours: nothing fetched, nothing written.
  const writes = store.writes();
  await refreshAiBestWeather(env, NOW + 2 * 3600_000);
  expect(store.writes()).toBe(writes);
  // ECMWF fails: the snapshot holds GFS only and says why.
  vi.stubGlobal("fetch", async (u: string) => (u.includes("ecmwf") ? new Response("busy", { status: 503 }) : new Response(JSON.stringify(meteo(4)), { status: 200 })));
  await refreshAiBestWeather(env, NOW + 3 * 3600_000);
  const w2 = await computeAiBestWeather(env);
  expect(Object.keys(w2.snapshots[1].models)).toEqual(["gfs"]);
  expect(w2.error).toMatch(/ecmwf_ifs025/);
  for (let k = 2; k < 20; k++) await refreshAiBestWeather(env, NOW + 3 * k * 3600_000);
  expect((await computeAiBestWeather(env)).snapshots).toHaveLength(16);
});

test("lot sizes: from the instrument list, the right contract only, a nonsense value dropped", async () => {
  const store = kv();
  const env = { COMMODITY_KV: store } as never;
  const rows: Record<string, object[]> = {
    CRUDEOIL: [{ underlying_symbol: "CRUDEOILM", trading_symbol: "CRUDEOILM FUT 16 JAN 27", lot_size: 10 }, { underlying_symbol: "CRUDEOIL", trading_symbol: "CRUDEOIL FUT 16 JAN 27", lot_size: 100 }],
    CRUDEOILM: [{ underlying_symbol: "CRUDEOILM", trading_symbol: "CRUDEOILM FUT 16 JAN 27", lot_size: 10 }],
    NATURALGAS: [{ underlying_symbol: "NATURALGAS", trading_symbol: "NATURALGAS FUT 27 JAN 27", lot_size: 1, qty_multiplier: 1250 }],
    NATGASMINI: [{ underlying_symbol: "NATGASMINI", trading_symbol: "NATGASMINI FUT 27 JAN 27", lot_size: 999999 }],
  };
  vi.stubGlobal("fetch", async (u: string) => {
    const q = new URL(u).searchParams.get("query")!;
    return new Response(JSON.stringify({ status: "success", data: rows[q] }), { status: 200 });
  });
  const out = (await computeAiBestContracts(env, "t")) as { lots: Record<string, number | null> };
  expect(out.lots).toEqual({ CRUDEOIL: 100, CRUDEOILM: 10, NATURALGAS: 1250, NATGASMINI: null });
});
