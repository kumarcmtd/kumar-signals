import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { resampleCandles } from "../../frontend/src/utils/candleResample";
import { liveDecision } from "../../frontend/src/utils/strategy/live";
import type { Candle } from "../../frontend/src/types";
import type { TradeLogEntry } from "../../frontend/src/utils/tradeLogCore";

// Data sources are mocked; the validated strategy, the live filter, the
// recording and the push text are real. The recording machinery is tested on
// the Crude setting as it was approved; its withdrawal by the forensic audit
// (no call at all) is tested in happyWithdrawn.test.ts.
vi.mock("../../frontend/src/utils/strategy/validated", async (importOriginal) => {
  const m = await importOriginal<typeof import("../../frontend/src/utils/strategy/validated")>();
  return { ...m, VALIDATED: m.VALIDATED.map((c) => ({ ...c, withdrawn: undefined })) };
});
let failWrites = 0;
const pushTradeLogs = vi.fn(async (_env: unknown, body: Record<string, TradeLogEntry[]>) => {
  if (failWrites > 0) {
    failWrites--;
    throw new Error("KV write failed");
  }
  // Like the real store: one entry per id (the merge keeps the first close).
  for (const [k, v] of Object.entries(body)) for (const e of v) if (!(stored[k] ?? []).some((x) => x.id === e.id)) stored[k] = [...(stored[k] ?? []), e];
});
let stored: Record<string, TradeLogEntry[]> = {};
vi.mock("../../src/tradeLogStore", () => ({
  pushTradeLogs: (env: unknown, body: Record<string, TradeLogEntry[]>) => pushTradeLogs(env, body),
  readTradeLogKey: async (_env: unknown, key: string) => stored[key] ?? [],
}));
let c5: Candle[] = [];
let c30: Candle[] = [];
let daily: Candle[] = [];
vi.mock("../../src/signals", () => ({ getCandlesForTF: async (_e: unknown, _t: unknown, _f: unknown, tf: string) => (tf === "1D" ? daily : c5) }));
vi.mock("../../src/gapStudy", () => ({ getHistorical30mCandles: async () => c30, GAP_STUDY_DAYS: 90 }));
vi.mock("../../src/upstox", () => ({ getNearestFuture: async () => ({ instrument_key: "MCX_FO|1", trading_symbol: "CRUDEOIL FUT" }) }));
const chain = (px: number) => {
  const atm = Math.round(px / 50) * 50;
  // Expiry a month after the latest candle, so the walk's later dates are never on expiry day.
  const expiry = c5.length ? new Date(Date.parse(c5[c5.length - 1].date) + 30 * 86_400_000).toISOString().slice(0, 10) : "2027-03-16";
  return { symbol: "CRUDEOIL", atmStrike: atm, spot: px, expiry, rows: [{ strike: atm, call: { ltp: 180, delta: 0.5, oi: 4000, volume: 900, iv: 0.35 }, put: { ltp: 175, delta: -0.5, oi: 4000, volume: 900, iv: 0.35 } }] };
};
vi.mock("../../src/optionsAnalytics", () => ({ computeOptionsAnalytics: async () => chain(c5[c5.length - 1].close) }));
const pushes: string[] = [];
let pushFails = 0;
vi.mock("../../src/notify", () => ({
  NTFY_TOPIC_KV_KEY: "ntfy",
  sendNtfyNotification: async (_t: string, title: string) => {
    if (pushFails > 0) {
      pushFails--;
      return { ok: false, error: "ntfy down" };
    }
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

// A walk long enough for the daily trend's 130 daily candles, on which the live strategy (EMA momentum 4h,
// CALL side only) fires.
const ALL = walk(260, 11);
const IST_MS = 5.5 * 3600_000;
/** One candle per IST day (dated at IST midnight, like Upstox's daily history). */
const DAYS: Candle[] = (() => {
  const out: Candle[] = [];
  for (const c of ALL) {
    const d = Math.floor((Date.parse(c.date) + IST_MS) / 86_400_000);
    const last = out[out.length - 1];
    if (last && Math.floor((Date.parse(last.date) + IST_MS) / 86_400_000) === d) {
      last.high = Math.max(last.high, c.high);
      last.low = Math.min(last.low, c.low);
      last.close = c.close;
    } else out.push({ date: new Date(d * 86_400_000 - IST_MS).toISOString(), open: c.open, high: c.high, low: c.low, close: c.close, volume: 1000 });
  }
  return out;
})();
/** What the server would have at `now`: 30-minute history up to 20 days back, 5-minute candles since, daily history. */
function feedAt(now: number) {
  const cut = now - 20 * 86_400_000;
  c30 = resampleCandles(ALL.filter((c) => Date.parse(c.date) < cut), 30);
  c5 = ALL.filter((c) => Date.parse(c.date) >= cut && Date.parse(c.date) < now);
  daily = DAYS.filter((c) => Date.parse(c.date) < now && Date.parse(c.date) >= now - 270 * 86_400_000);
}
/** The first scanned moment: enough daily history behind it. */
const SCAN_FROM = Date.parse(ALL[0].date) + 200 * 86_400_000;
function makeKv() {
  const m = new Map<string, string>([["access_token", "t"], ["ntfy", "topic"]]);
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
}

beforeEach(() => {
  stored = {};
  pushes.length = 0;
  failWrites = 0;
  pushFails = 0;
  pushTradeLogs.mockClear();
});

/** The first moment the real validated strategy fires on this walk (13:00 or 17:00 IST, two minutes after); found once. */
let found: number | null = null;
function findSignal(): number {
  if (found !== null) return found;
  for (const c of ALL) {
    const t = Date.parse(c.date);
    if (t < SCAN_FROM) continue;
    const ist = new Date(t + 5.5 * 3600_000);
    const hm = ist.getUTCHours() * 60 + ist.getUTCMinutes();
    if (hm !== 13 * 60 && hm !== 17 * 60) continue;
    const now = t + 2 * 60_000;
    feedAt(now);
    const d = liveDecision({ sym: "CRUDEOIL", now, c5, c30, daily, marketOpen: true, minutesToClose: 300, event: null, daysToExpiry: 30, chain: { strike: 6000, ce: chain(6000).rows[0].call as never, pe: chain(6000).rows[0].put as never }, running: false });
    if (d.kind === "SIGNAL") return (found = now);
  }
  throw new Error("no signal on this walk");
}
// The scan over a long walk is slow on shared CI machines.
vi.setConfig({ testTimeout: 60_000 });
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
  const when: number | null = findSignal();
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
  expect(pushes[0]).toMatch(/^😊 Ai Happy paper test: Crude \d+ (CE|PE) @ Rs/);
  // Tracked on the futures with its tested exits, with the futures price and the option quote at entry kept.
  expect(e.manage).toBe("futures");
  expect(e.signal?.entryU).toBeGreaterThan(0);
  expect(e.signal?.quoteIn?.ltp).toBe(e.entry);
  // Frontend/server parity: the page's decision function on the same candles names the same signal, side and futures stop.
  const page = liveDecision({ sym: "CRUDEOIL", now: when!, c5, c30, daily, marketOpen: true, minutesToClose: 300, event: null, daysToExpiry: 30, chain: { strike: 6000, ce: chain(6000).rows[0].call as never, pe: chain(6000).rows[0].put as never }, running: false });
  expect(page.kind).toBe("SIGNAL");
  if (page.kind === "SIGNAL") expect([e.signal?.at, e.optSide, e.signal?.stopU]).toEqual([page.signal.at, page.signal.side, page.signal.stop]);

  // Five minutes later: the same signal is not taken again.
  const r2 = await runHappyCallCheck(env, when! + 5 * 60_000);
  expect(pushTradeLogs).toHaveBeenCalledTimes(1);
  expect(r2.join(" ")).toMatch(/NO TRADE|already handled/);
});

test("a failed write is not lost: kept as pending, retried next tick, then pushed once", async () => {
  const when = findSignal();
  vi.useFakeTimers();
  vi.setSystemTime(when);
  feedAt(when);
  const env = { COMMODITY_KV: makeKv() } as never;
  failWrites = 1;
  const r1 = await runHappyCallCheck(env, when);
  expect(r1.join(" ")).toMatch(/write not confirmed \(try 1\)/);
  expect(stored["HAPPY-CRUDEOIL"]).toBeUndefined();
  expect(pushes).toHaveLength(0);
  // Next tick: the pending call is written, confirmed and pushed -- once.
  vi.setSystemTime(when + 5 * 60_000);
  feedAt(when + 5 * 60_000);
  const r2 = await runHappyCallCheck(env, when + 5 * 60_000);
  expect(r2.join(" ")).toMatch(/retrying .* paper call recorded; pushed/);
  expect(stored["HAPPY-CRUDEOIL"]).toHaveLength(1);
  expect(stored["HAPPY-CRUDEOIL"][0].id).toMatch(/^happy-CRUDEOIL-\d+$/);
  expect(pushes).toHaveLength(1);
  // And again: nothing more is written or pushed.
  vi.setSystemTime(when + 10 * 60_000);
  feedAt(when + 10 * 60_000);
  await runHappyCallCheck(env, when + 10 * 60_000);
  expect(stored["HAPPY-CRUDEOIL"]).toHaveLength(1);
  expect(pushes).toHaveLength(1);
});

test("two overlapping runs on the same signal make one call and one push", async () => {
  const when = findSignal();
  vi.useFakeTimers();
  vi.setSystemTime(when);
  feedAt(when);
  const env = { COMMODITY_KV: makeKv() } as never;
  await Promise.all([runHappyCallCheck(env, when), runHappyCallCheck(env, when + 1000)]);
  expect(stored["HAPPY-CRUDEOIL"]).toHaveLength(1);
  expect(pushes.length).toBeLessThanOrEqual(1);
});

test("a failed push is retried, and never sent twice once it went through", async () => {
  const when = findSignal();
  vi.useFakeTimers();
  vi.setSystemTime(when);
  feedAt(when);
  const env = { COMMODITY_KV: makeKv() } as never;
  pushFails = 1;
  const r1 = await runHappyCallCheck(env, when);
  expect(r1.join(" ")).toMatch(/paper call recorded; push failed .* will retry/);
  expect(pushes).toHaveLength(0);
  vi.setSystemTime(when + 5 * 60_000);
  feedAt(when + 5 * 60_000);
  await runHappyCallCheck(env, when + 5 * 60_000);
  expect(pushes).toHaveLength(1);
  vi.setSystemTime(when + 10 * 60_000);
  feedAt(when + 10 * 60_000);
  await runHappyCallCheck(env, when + 10 * 60_000);
  expect(pushes).toHaveLength(1);
  expect(stored["HAPPY-CRUDEOIL"]).toHaveLength(1);
});

test("a call confirmed after the signal's 15-minute life is recorded as late and never pushed as a fresh call", async () => {
  const when = findSignal();
  vi.useFakeTimers();
  const env = { COMMODITY_KV: makeKv() } as never;
  failWrites = 3;
  for (const dt of [0, 5, 10]) {
    vi.setSystemTime(when + dt * 60_000);
    feedAt(when + dt * 60_000);
    await runHappyCallCheck(env, when + dt * 60_000);
  }
  expect(stored["HAPPY-CRUDEOIL"]).toBeUndefined();
  // The fourth try lands 17 minutes after the 4-hour candle closed: recorded, marked late, not pushed.
  vi.setSystemTime(when + 15 * 60_000);
  feedAt(when + 15 * 60_000);
  const r = await runHappyCallCheck(env, when + 15 * 60_000);
  expect(r.join(" ")).toMatch(/recorded late .* not pushed as a fresh call/);
  expect(stored["HAPPY-CRUDEOIL"]).toHaveLength(1);
  expect(stored["HAPPY-CRUDEOIL"][0].signal?.late).toBe(true);
  expect(pushes).toHaveLength(0);
  // And it stays unpushed on later ticks.
  vi.setSystemTime(when + 20 * 60_000);
  feedAt(when + 20 * 60_000);
  await runHappyCallCheck(env, when + 20 * 60_000);
  expect(pushes).toHaveLength(0);
});

test("no call without enough daily history for the daily trend (never a different trend)", async () => {
  const when = findSignal();
  vi.useFakeTimers();
  vi.setSystemTime(when);
  feedAt(when);
  daily = daily.slice(-61); // 60 finished days + today's (never used)
  const env = { COMMODITY_KV: makeKv() } as never;
  const r = await runHappyCallCheck(env, when);
  expect(r.join(" ")).toMatch(/Daily trend needs 90 daily candles of history — only 60 available/);
  expect(stored["HAPPY-CRUDEOIL"]).toBeUndefined();
});
