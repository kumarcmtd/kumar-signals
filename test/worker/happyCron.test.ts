import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { resampleCandles } from "../../frontend/src/utils/candleResample";
import { liveDecision } from "../../frontend/src/utils/strategy/live";
import type { Candle } from "../../frontend/src/types";
import type { TradeLogEntry } from "../../frontend/src/utils/tradeLogCore";

// Data sources are mocked; the validated strategy, the live filter, the
// recording and the push text are real.
const pushTradeLogs = vi.fn(async (_env: unknown, body: Record<string, TradeLogEntry[]>) => {
  for (const [k, v] of Object.entries(body)) stored[k] = [...(stored[k] ?? []), ...v];
});
let stored: Record<string, TradeLogEntry[]> = {};
vi.mock("../../src/tradeLogStore", () => ({
  pushTradeLogs: (env: unknown, body: Record<string, TradeLogEntry[]>) => pushTradeLogs(env, body),
  readTradeLogKey: async (_env: unknown, key: string) => stored[key] ?? [],
}));
let c5: Candle[] = [];
let c30: Candle[] = [];
vi.mock("../../src/signals", () => ({ getCandlesForTF: async () => c5 }));
vi.mock("../../src/gapStudy", () => ({ getHistorical30mCandles: async () => c30, GAP_STUDY_DAYS: 90 }));
vi.mock("../../src/upstox", () => ({ getNearestFuture: async () => ({ instrument_key: "MCX_FO|1", trading_symbol: "CRUDEOIL FUT" }) }));
const chain = (px: number) => {
  const atm = Math.round(px / 50) * 50;
  return { symbol: "CRUDEOIL", atmStrike: atm, spot: px, expiry: "2027-03-16", rows: [{ strike: atm, call: { ltp: 180, delta: 0.5, oi: 4000, volume: 900, iv: 0.35 }, put: { ltp: 175, delta: -0.5, oi: 4000, volume: 900, iv: 0.35 } }] };
};
vi.mock("../../src/optionsAnalytics", () => ({ computeOptionsAnalytics: async () => chain(c5[c5.length - 1].close) }));
const pushes: string[] = [];
vi.mock("../../src/notify", () => ({
  NTFY_TOPIC_KV_KEY: "ntfy",
  sendNtfyNotification: async (_t: string, title: string) => {
    pushes.push(title);
    return { ok: true };
  },
}));

import { justClosed, runHappyCallCheck } from "../../src/happyCron";

/** A seeded walk with long trending spells, weekdays 9:00-23:30 IST. */
function walk(days: number, seed: number): Candle[] {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const out: Candle[] = [];
  let px = 6000;
  let drift = 0;
  const start = Date.parse("2026-10-01T00:00:00Z") - 5.5 * 3600_000;
  for (let d = 0, n = 0; n < days; d++) {
    const wd = new Date(start + d * 86_400_000 + 5.5 * 3600_000).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    n++;
    for (let m = 9 * 60; m < 23 * 60 + 30; m += 5) {
      if (rnd() < 0.004) drift = (rnd() - 0.5) * 4;
      const o = px;
      px += drift + (rnd() - 0.5) * 10;
      out.push({ date: new Date(start + d * 86_400_000 + m * 60_000).toISOString(), open: o, high: Math.max(o, px) + rnd() * 3, low: Math.min(o, px) - rnd() * 3, close: px, volume: 1000 });
    }
  }
  return out;
}

const ALL = walk(110, 7);
/** What the server would have at `now`: 30-minute history up to 20 days back, 5-minute candles since. */
function feedAt(now: number) {
  const cut = now - 20 * 86_400_000;
  c30 = resampleCandles(ALL.filter((c) => Date.parse(c.date) < cut), 30);
  c5 = ALL.filter((c) => Date.parse(c.date) >= cut && Date.parse(c.date) < now);
}
function makeKv() {
  const m = new Map<string, string>([["access_token", "t"], ["ntfy", "topic"]]);
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
}

beforeEach(() => {
  stored = {};
  pushes.length = 0;
  pushTradeLogs.mockClear();
});
afterEach(() => vi.useRealTimers());

test("works only in the 15 minutes after a 4-hour candle closes (13:00, 17:00, 21:00 IST)", () => {
  const at = (hhmm: string) => Date.parse(`2026-12-22T${hhmm}:00+05:30`);
  expect(justClosed(240, at("13:04"))).toBe(true);
  expect(justClosed(240, at("17:14"))).toBe(true);
  expect(justClosed(240, at("17:16"))).toBe(false);
  expect(justClosed(240, at("12:59"))).toBe(false);
  expect(justClosed(240, at("09:05"))).toBe(false);
});

test("a validated signal is recorded once, as a paper call, and pushed once", async () => {
  // Find a moment the real validated strategy fires on this walk.
  let when: number | null = null;
  for (const c of ALL) {
    const t = Date.parse(c.date);
    if (t < Date.parse(ALL[0].date) + 70 * 86_400_000) continue;
    const ist = new Date(t + 5.5 * 3600_000);
    const hm = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    if (hm !== 13 * 60 && hm !== 17 * 60) continue;
    const now = t + 2 * 60_000;
    feedAt(now);
    const d = liveDecision({ sym: "CRUDEOIL", now, c5, c30, marketOpen: true, minutesToClose: 300, event: null, daysToExpiry: 30, chain: { strike: 6000, ce: chain(6000).rows[0].call as never, pe: chain(6000).rows[0].put as never }, running: false });
    if (d.kind === "SIGNAL") {
      when = now;
      break;
    }
  }
  expect(when).not.toBeNull();
  vi.useFakeTimers();
  vi.setSystemTime(when!);
  feedAt(when!);
  const env = { COMMODITY_KV: makeKv() } as never;
  const r1 = await runHappyCallCheck(env, when!);
  expect(r1.join(" ")).toMatch(/paper call recorded; pushed/);
  expect(pushTradeLogs).toHaveBeenCalledTimes(1);
  const e = stored["HAPPY-CRUDEOIL"][0];
  expect(e).toMatchObject({ practice: true, status: "running" });
  expect(e.meta?.label).toBe("Ai Happy · EMA momentum 240m");
  expect(pushes[0]).toMatch(/^😊 Ai Happy \(paper\): BUY Crude \d+ (CE|PE) @ Rs/);

  // Five minutes later: the same signal is not taken again.
  const r2 = await runHappyCallCheck(env, when! + 5 * 60_000);
  expect(pushTradeLogs).toHaveBeenCalledTimes(1);
  expect(r2.join(" ")).toMatch(/NO TRADE|already handled/);
});
