import { afterEach, expect, test, vi } from "vitest";

// The 1-minute data's time travels with the list (by identity): a fresh fetch carries the moment it was sent, a
// shared copy the time that copy was made -- including the older copy served when Upstox refuses. The candles
// themselves are unchanged.
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.resetModules(); });

const rows = [["2026-10-14T09:00:00+05:30", 100, 101, 99, 100.5, 10, 5000], ["2026-10-14T09:01:00+05:30", 100.5, 101, 100, 100.8, 10, 5000]];
const ok = () => new Response(JSON.stringify({ status: "success", data: { candles: rows } }));
const rateLimited = () => new Response("<html>error code: 1015</html>", { status: 429 });
function makeKv() {
  const store = new Map<string, string>();
  return { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => void store.set(k, v) } as unknown as KVNamespace;
}
async function isolate(kv: KVNamespace) {
  vi.resetModules();
  const m = await import("../../src/upstox");
  const t = await import("../../src/intradayTime");
  m.bindSharedCache({ COMMODITY_KV: kv } as never);
  return { ...m, intradayTime: t.intradayTime, getIntradayFeedStatus: t.getIntradayFeedStatus };
}

test("fresh fetch, shared copy and the refused-Upstox fallback each carry their own data time", async () => {
  const t0 = Date.parse("2026-10-14T10:00:00+05:30");
  vi.useFakeTimers({ now: new Date(t0), toFake: ["Date"] });
  const kv = makeKv();
  vi.stubGlobal("fetch", vi.fn(async () => ok()));
  const a = await isolate(kv);
  const fresh = await a.getIntradayCandles("t", "K");
  expect(fresh).toHaveLength(2);
  expect(a.intradayTime(fresh)).toBe(t0);
  expect(a.getIntradayFeedStatus("K")).toMatchObject({ source: "UPSTOX", dataAt: t0, lastError: null });
  // Another isolate 5 s later reuses the shared copy: its time is the copy's, not "now".
  vi.setSystemTime(t0 + 5_000);
  const b = await isolate(kv);
  const copy = await b.getIntradayCandles("t", "K");
  expect(copy).toEqual(fresh);
  expect(b.intradayTime(copy)).toBe(t0);
  expect(b.getIntradayFeedStatus("K")).toMatchObject({ source: "SHARED_CACHE", dataAt: t0 });
  // Two minutes on, Upstox refuses: the 2-minute-old copy is served and says so.
  vi.setSystemTime(t0 + 2 * 60_000);
  vi.stubGlobal("fetch", vi.fn(async () => rateLimited()));
  const c = await isolate(kv);
  const stale = await c.getIntradayCandles("t", "K");
  expect(stale).toHaveLength(2);
  expect(c.intradayTime(stale)).toBe(t0);
  expect(c.getIntradayFeedStatus("K")).toMatchObject({ source: "STALE_FALLBACK", dataAt: t0, lastError: expect.stringContaining("1015") });
  expect(c.intradayTime(null)).toBeNull();
  expect(c.intradayTime([])).toBeNull();
});
