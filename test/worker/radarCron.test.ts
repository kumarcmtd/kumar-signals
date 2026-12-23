import { afterEach, expect, test, vi } from "vitest";
import type { Candle } from "../../frontend/src/types";
import { opportunityRadar } from "../../frontend/src/utils/radar/opportunityRadar";
import { recordKey } from "../../frontend/src/utils/radar/lifecycle";

// The server's radar scan: same code as the page, records each setup once, never pushes or calls.
const NOW = Date.parse("2026-12-22T13:07:00+05:30");
function walk(days: number): Candle[] {
  const out: Candle[] = [];
  let px = 6000;
  let s = 7;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let d = days; d >= 0; d--) {
    const day = new Date(NOW - d * 86_400_000);
    const wd = new Date(day.getTime() + 5.5 * 3600_000).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const open = Date.parse(`${new Date(day.getTime() + 5.5 * 3600_000).toISOString().slice(0, 10)}T09:00:00+05:30`);
    for (let m = 0; m < 174; m++) {
      const t = open + m * 300_000;
      if (t + 300_000 > NOW) break;
      const o = px;
      px += 18 * Math.sin(t / 7_200_000) + (rnd() - 0.5) * 14;
      out.push({ date: new Date(t).toISOString(), open: o, high: Math.max(o, px) + 3, low: Math.min(o, px) - 3, close: px, volume: 100 + Math.round(rnd() * 50) });
    }
  }
  return out;
}
const ALL = walk(60);
const c5 = ALL.filter((c) => Date.parse(c.date) > NOW - 20 * 86_400_000);
const c30: Candle[] = [];
for (const c of ALL) {
  const t = Date.parse(c.date);
  const k = Math.floor(t / 1_800_000);
  const last = c30[c30.length - 1];
  if (last && Math.floor(Date.parse(last.date) / 1_800_000) === k) Object.assign(last, { high: Math.max(last.high, c.high), low: Math.min(last.low, c.low), close: c.close, volume: (last.volume ?? 0) + (c.volume ?? 0) });
  else c30.push({ ...c, date: new Date(k * 1_800_000).toISOString() });
}
vi.mock("../../src/upstox", () => ({ getNearestFuture: async (_t: string, q: string) => ({ instrument_key: `MCX_FO|${q}`, trading_symbol: `${q}26JANFUT` }) }));
vi.mock("../../src/signals", () => ({ getCandlesForTF: async () => c5 }));
vi.mock("../../src/gapStudy", () => ({ getHistorical30mCandles: async () => c30, GAP_STUDY_DAYS: 90 }));
const sent: string[] = [];
vi.mock("../../src/notify", () => ({ NTFY_TOPIC_KV_KEY: "ntfy", sendNtfyNotification: async (_t: string, title: string) => (sent.push(title), { ok: true }) }));

import { radarKey, readRadarJson, runRadarScan } from "../../src/radarCron";

afterEach(() => vi.useRealTimers());
const kv = () => {
  const m = new Map<string, string>([["access_token", "t"]]);
  let writes = 0;
  return { m, writes: () => writes, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void (writes++, m.set(k, v)), delete: async (k: string) => void m.delete(k) };
};

test("the server records the same setups the page shows, once, with the MCX contract -- and pushes nothing", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const store = kv();
  const env = { COMMODITY_KV: store } as never;
  await runRadarScan(env, NOW);
  const saved = JSON.parse(store.m.get(radarKey("CRUDEOIL"))!);
  const page = opportunityRadar({ sym: "CRUDEOIL", now: NOW, c5, c30, contract: "CRUDEOIL26JANFUT", marketOpen: true });
  expect(page.all.length).toBeGreaterThan(0);
  const keys = new Set(page.all.map((x) => recordKey("CRUDEOIL", x)));
  expect(new Set(saved.records.map((r: { key: string }) => r.key))).toEqual(keys);
  expect(saved.contract).toBe("CRUDEOIL26JANFUT");
  // A second scan of the same candles adds nothing and writes nothing.
  const before = store.writes();
  await runRadarScan(env, NOW);
  expect(store.writes()).toBe(before);
  expect(JSON.parse(await readRadarJson(env)).CRUDEOIL.records).toHaveLength(saved.records.length);
  expect(sent).toHaveLength(0);
});
