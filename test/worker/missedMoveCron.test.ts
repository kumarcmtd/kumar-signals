import { afterEach, expect, test, vi } from "vitest";
import type { Candle } from "../../frontend/src/types";
import { missedMoveEngine } from "../../frontend/src/utils/missedMove/engine";
import { missedId } from "../../frontend/src/utils/missedMove/lifecycle";

// The server's missed-move recorder: the page's engine on the radar's own candles, recorded once, never pushed.
const NOW = Date.parse("2026-12-22T13:07:00+05:30");
function walk(days: number): Candle[] {
  const out: Candle[] = [];
  let px = 6000;
  let s = 11;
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
const calls = { candles: 0 };
vi.mock("../../src/upstox", () => ({ getNearestFuture: async (_t: string, q: string) => ({ instrument_key: `MCX_FO|${q}`, trading_symbol: `${q}26JANFUT` }) }));
vi.mock("../../src/signals", () => ({ getCandlesForTF: async () => (calls.candles++, c5) }));
vi.mock("../../src/gapStudy", () => ({ getHistorical30mCandles: async () => c30, GAP_STUDY_DAYS: 90 }));
const sent: string[] = [];
vi.mock("../../src/notify", () => ({ NTFY_TOPIC_KV_KEY: "ntfy", sendNtfyNotification: async (_t: string, title: string) => (sent.push(title), { ok: true }) }));

import { runRadarScan } from "../../src/radarCron";
import { missedKey, readMissedJson, runMissedMoveScan, type MissedFeed } from "../../src/missedMoveCron";

afterEach(() => vi.useRealTimers());
const kv = () => {
  const m = new Map<string, string>([["access_token", "t"]]);
  let writes = 0;
  return { m, writes: () => writes, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void (writes++, m.set(k, v)), delete: async (k: string) => void m.delete(k) };
};
/** One FAST tick as cron.ts runs it: the radar scan hands its candles to the missed-move scan. */
async function tick(env: never, now: number) {
  const feed: MissedFeed = {};
  await runRadarScan(env, now, (sym, x) => (feed[sym] = x));
  return runMissedMoveScan(env, now, feed);
}

test("the server records exactly the readings the page engine shows, on the radar's own candles -- once, no push", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const store = kv();
  const env = { COMMODITY_KV: store } as never;
  calls.candles = 0;
  await tick(env, NOW);
  // One candle fetch per market for the radar AND the missed-move scan together.
  expect(calls.candles).toBe(2);
  const saved = JSON.parse(store.m.get(missedKey("CRUDEOIL"))!);
  const page = missedMoveEngine({ sym: "CRUDEOIL", now: NOW, c5, c30, contract: "CRUDEOIL26JANFUT", marketOpen: true });
  expect(page.all.length).toBeGreaterThan(0);
  expect(new Set(saved.records.map((r: { id: string }) => r.id))).toEqual(new Set(page.all.map((x) => missedId(x))));
  expect(saved.contract).toBe("CRUDEOIL26JANFUT");
  for (const r of saved.records) {
    const x = page.all.find((y) => missedId(y) === r.id)!;
    expect(r.stages).toEqual(x.at);
    expect(r.dataAt).toBe(page.asOf);
    if (x.stage === "EARLY" || x.stage === "CONFIRMED") expect(r.entry).toBe(page.price);
  }
  // The same candles again: nothing new, nothing written.
  const before = store.writes();
  await tick(env, NOW);
  expect(store.writes()).toBe(before);
  expect(JSON.parse(await readMissedJson(env)).CRUDEOIL.records).toHaveLength(saved.records.length);
  expect(sent).toHaveLength(0);
});

test("after the bell: no candle fetch; watches that never reached EARLY close once as NO_ENTRY", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const store = kv();
  const env = { COMMODITY_KV: store } as never;
  await tick(env, NOW);
  const shut = Date.parse("2026-12-22T23:58:00+05:30");
  vi.setSystemTime(shut);
  calls.candles = 0;
  await tick(env, shut);
  expect(calls.candles).toBe(0);
  const recs = JSON.parse(store.m.get(missedKey("CRUDEOIL"))!).records as { entry: number | null; outcome: string | null; reason: string | null }[];
  expect(recs.filter((r) => r.entry === null).every((r) => r.outcome === "NO_ENTRY")).toBe(true);
  const writes = store.writes();
  await tick(env, shut + 300_000);
  expect(store.writes()).toBe(writes);
});

test("no candles fetched for a market (logged out): its records are left untouched", async () => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  const store = kv();
  const env = { COMMODITY_KV: store } as never;
  await tick(env, NOW);
  const saved = store.m.get(missedKey("NATURALGAS"));
  await runMissedMoveScan(env, NOW + 300_000, {});
  expect(store.m.get(missedKey("NATURALGAS"))).toBe(saved);
});
