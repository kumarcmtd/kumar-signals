// The server's consumers of candles with excluded Upstox rows (Decision 2, variant b, revised): every one that takes
// a result from the newest bars gets "DATA INCOMPLETE" instead of a result from incomplete candles; the ones with a
// rule of their own get the marked bars. Upstox replies go through the real parse / bucket / cache path where the
// test can; contracts, storage and unrelated services are simulated.
import { afterEach, expect, test, vi } from "vitest";
import type { Candle, FutureInfo } from "../../src/env";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const m of ["../../src/upstox", "../../src/optionChain", "../../src/globalMarkets", "../../src/gapStudy", "../../src/signals", "../../frontend/src/utils/strategyBacktest"]) vi.doUnmock(m);
  vi.resetModules();
});

const stamp = (d: string, m: number) => `${d}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00+05:30`;
function day(d: string, from: number, count: number, base: number): unknown[][] {
  const rows: unknown[][] = [];
  for (let i = 0; i < count; i++) {
    const o = base + Math.round(Math.sin(i / 7) * 9), c = o + ((i % 3) - 1) * 2;
    rows.push([stamp(d, from + i), o, Math.max(o, c) + 2, Math.min(o, c) - 2, c, 100 + (i % 7) * 10, 9000]);
  }
  return rows.reverse();
}
const at = (r: unknown[][], hhmm: string) => r.findIndex((x) => String(x[0]).includes(`T${hhmm}:00`));
const FUT = { instrument_key: "MCX_FO|1", trading_symbol: "CRUDEOIL TEST FUT", expiry: "2027-01-19" } as unknown as FutureInfo;
const kv = () => {
  const m = new Map<string, string>([["access_token", "t"]]);
  return { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
};
/** Upstox: today's 1-minute rows on the intraday URL, prior days on the 1-minute history URL. */
const upstox = (today: unknown[][], prior: unknown[][]) =>
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    const candles = u.includes("/intraday/") ? today : u.includes("/1minute/") ? prior : [];
    return new Response(JSON.stringify({ status: "success", data: { candles } }));
  }));
const PRIOR = [...day("2026-12-23", 540, 870, 5400), ...day("2026-12-22", 540, 870, 5390), ...day("2026-12-21", 540, 870, 5380), ...day("2026-12-18", 540, 870, 5370)];
const quiet = () => vi.spyOn(console, "warn").mockImplementation(() => {});

async function candlesAt(now: string, damage: (today: unknown[][], prior: unknown[][]) => void, tf: string, marked = false, todayTo = 13 * 60 + 2) {
  vi.useFakeTimers({ now: Date.parse(now), toFake: ["Date"] });
  quiet();
  const today = day("2026-12-24", 540, todayTo - 540, 5410);
  const prior = PRIOR.map((r) => [...r]);
  damage(today, prior);
  upstox(today, prior);
  vi.resetModules();
  const { getCandlesForTF } = await import("../../src/signals");
  return getCandlesForTF({ COMMODITY_KV: kv() } as never, "t", FUT, tf, { marked });
}

test("getCandlesForTF: withheld (DATA INCOMPLETE) while a mark is in the last 2 hours; marked bars only when asked", async () => {
  const late = (t: unknown[][]) => ((t[at(t, "12:14")] as unknown[])[4] = null);
  const r5 = await candlesAt("2026-12-24T13:02:00+05:30", late, "5");
  expect(r5).toEqual({ error: expect.stringMatching(/^DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row \(12:14 IST: 1 with no readable time or price\)/) });
  const m5 = await candlesAt("2026-12-24T13:02:00+05:30", late, "5", true);
  expect(Array.isArray(m5)).toBe(true);
  const marked = (m5 as Candle[]).filter((c) => c.rowCheck);
  expect(marked.map((c) => c.date)).toEqual(["2026-12-24T12:10:00+05:30"]);
  // A clean run: the same bars, no mark, nothing withheld.
  const clean = (await candlesAt("2026-12-24T13:02:00+05:30", () => {}, "5")) as Candle[];
  // Every other bar is exactly the clean run's bar; the marked one is built from the rows that remained.
  const strip = (l: Candle[]) => l.filter((c) => c.date !== "2026-12-24T12:10:00+05:30").map(({ rowCheck: _, ...c }) => c);
  expect(clean.some((c) => c.rowCheck)).toBe(false);
  expect(JSON.stringify(strip(m5 as Candle[]))).toBe(JSON.stringify(strip(clean)));
});

test("getCandlesForTF: a mark 3 hours back is not in force for 5 or 15 minutes, but is for the 4-hour bars (last 2 bars)", async () => {
  const early = (t: unknown[][]) => ((t[at(t, "09:50")] as unknown[])[4] = null);
  const r5 = (await candlesAt("2026-12-24T13:02:00+05:30", early, "5")) as Candle[];
  expect(Array.isArray(r5)).toBe(true);
  expect(r5.filter((c) => c.rowCheck).map((c) => c.date)).toEqual(["2026-12-24T09:50:00+05:30"]); // used, and still marked (shown)
  expect(Array.isArray(await candlesAt("2026-12-24T13:02:00+05:30", early, "15"))).toBe(true);
  expect(await candlesAt("2026-12-24T13:02:00+05:30", early, "240")).toEqual({ error: expect.stringMatching(/^DATA INCOMPLETE/) });
});

test("overnight: a row excluded at 23:20 is in force at 09:22 the next morning and not at 11:32 -- for AI-Happy's own rule and the shared rule alike", async () => {
  const { candleHealth } = await import("../../frontend/src/utils/strategy/guards");
  const { candleQuality } = await import("../../frontend/src/utils/candleQuality");
  const lateYesterday = (_t: unknown[][], p: unknown[][]) => ((p[at(p, "23:20")] as unknown[])[4] = null);
  const morning = (await candlesAt("2026-12-24T09:22:00+05:30", lateYesterday, "5", true, 9 * 60 + 22)) as Candle[];
  expect(morning.filter((c) => c.rowCheck).map((c) => c.date)).toEqual(["2026-12-23T23:20:00+05:30"]);
  const h1 = candleHealth("CRUDEOIL", morning, Date.parse("2026-12-24T09:22:00+05:30"), true);
  expect(h1.intact).toBe(false);
  expect(h1.integrity.join(" ")).toContain("1 candle with missing prices in the last 2 hours (the server excluded 1 malformed Upstox row)");
  expect(candleQuality(morning, 5).inForce).toBe(true);
  const later = (await candlesAt("2026-12-24T11:32:00+05:30", lateYesterday, "5", true, 11 * 60 + 32)) as Candle[];
  const h2 = candleHealth("CRUDEOIL", later, Date.parse("2026-12-24T11:32:00+05:30"), true);
  expect(h2.intact).toBe(true);
  expect(h2.issues.map((i) => i.text).join(" ")).toContain("Earlier today/yesterday: 1 missing");
  expect(candleQuality(later, 5).inForce).toBe(false);
});

test("an intraday reply with no usable row reaches every timeframe as DATA UNAVAILABLE (not 'market may be closed')", async () => {
  const garble = (t: unknown[][]) => t.forEach((x) => (x[0] = String(x[0]).replace("+05:30", "Z")));
  await expect(candlesAt("2026-12-24T13:02:00+05:30", garble, "5")).rejects.toThrow(/none of the 242 candle rows could be used \{"time":242\} — DATA UNAVAILABLE/);
  await expect(candlesAt("2026-12-24T13:02:00+05:30", garble, "5", true)).rejects.toThrow(/DATA UNAVAILABLE/);
});

test("/api/candles hands the page the marked bars (the page applies the rule per consumer)", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-24T13:02:00+05:30"), toFake: ["Date"] });
  quiet();
  const today = day("2026-12-24", 540, 242, 5410);
  (today[at(today, "12:14")] as unknown[])[4] = null;
  upstox(today, PRIOR);
  vi.resetModules();
  vi.doMock("../../src/upstox", async (orig) => ({ ...(await orig<typeof import("../../src/upstox")>()), getNearestFuture: async () => FUT }));
  const { computeCandles } = await import("../../src/signals");
  const r = await computeCandles({ COMMODITY_KV: kv() } as never, "t", "CRUDEOIL", "5");
  expect("candles" in r && r.candles.filter((c) => c.rowCheck).length).toBe(1);
});

// ---- Daily bars: the signal card, the price card, the options reference price ------------------------------------

function dailyBars(markNewest: boolean): Candle[] {
  const out: Candle[] = [];
  for (let i = 0; i < 60; i++) {
    const d = new Date(Date.UTC(2026, 9, 20) + i * 86_400_000).toISOString().slice(0, 10);
    out.push({ date: `${d}T00:00:00+05:30`, open: 5000 + i, high: 5010 + i, low: 4990 + i, close: 5005 + i, volume: 1000, oi: 9000 });
  }
  if (markNewest) out[out.length - 1] = { ...out[out.length - 1], rowCheck: { missing: 1, invalid: 0, repeated: 0, first: Date.parse("2026-12-18T00:00:00+05:30"), last: Date.parse("2026-12-18T00:00:00+05:30") } };
  return out;
}
async function withDaily(markNewest: boolean) {
  vi.resetModules();
  vi.doMock("../../src/upstox", async (orig) => ({ ...(await orig<typeof import("../../src/upstox")>()), getNearestFuture: async () => FUT, getHistoricalCandles: async () => dailyBars(markNewest) }));
}

test("signal card and price card: no pattern, trade or 'last price' from daily bars whose newest rows were excluded", async () => {
  await withDaily(true);
  const s = await import("../../src/signals");
  const card = await s.computeSignal({} as never, "t", "CRUDEOIL");
  expect(card.trade.action).toBe("NO TRADE");
  expect(card.error).toMatch(/^DATA INCOMPLETE/);
  const prices = await s.computePrices({} as never, "t");
  expect(prices[0]).toEqual({ symbol: "CRUDEOIL", error: expect.stringMatching(/^DATA INCOMPLETE/) });
  await withDaily(false);
  const s2 = await import("../../src/signals");
  const clean = (await s2.computePrices({} as never, "t"))[0] as { error?: string };
  expect(clean.error).toBeUndefined();
});

test("options: the strike window is not centred on a stale close -- the chain's own underlying price is used instead", async () => {
  for (const marked of [true, false]) {
    await withDaily(marked);
    let seenSpot: number | null | undefined;
    vi.doMock("../../src/optionChain", async (orig) => ({
      ...(await orig<typeof import("../../src/optionChain")>()),
      resolveOptionChainAcrossFutures: async (_t: string, _s: string, fut: FutureInfo, spot: number | null) => {
        seenSpot = spot;
        return { fut, expiry: "2027-01-15", chain: [{ strike_price: 5050, underlying_spot_price: 5071, call_options: { market_data: { ltp: 40 } }, put_options: { market_data: { ltp: 35 } } }] };
      },
    }));
    const { computeOptionsAnalytics } = await import("../../src/optionsAnalytics");
    const r = await computeOptionsAnalytics({} as never, "t", "CRUDEOIL");
    expect(seenSpot).toBe(marked ? null : 5064);
    expect("error" in r).toBe(false);
  }
});

// ---- OI card ----------------------------------------------------------------------------------------------------

test("OI card: no price / OI read from minutes whose last 2 hours lost a row; a row 3 hours back is fine", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-09-24T13:02:00+05:30"), toFake: ["Date"] });
  for (const [hhmm, withheld] of [["12:30", true], ["09:40", false]] as const) {
    vi.resetModules();
    const rows = await import("../../src/candleRows");
    const minutes: Candle[] = [];
    for (let m = 540; m < 13 * 60 + 2; m++) minutes.push({ date: stamp("2026-09-24", m), open: 300, high: 301, low: 299, close: 300, volume: 1, oi: 9000 + m });
    const excluded = Date.parse(`2026-09-24T${hhmm}:00+05:30`);
    const today = rows.tagRemoved(minutes.filter((c) => Date.parse(c.date) !== excluded), [{ t: excluded, why: "price" }]);
    vi.doMock("../../src/upstox", () => ({
      getUpcomingFutures: async () => [{ instrument_key: "K1", trading_symbol: "NG-SEP", expiry: "2026-09-25" }],
      getHistoricalCandles: async () => [],
      getIntradayCandles: async () => today,
      mainContractError: () => "x",
    }));
    const { computeOiBuildup } = await import("../../src/oiBuildup");
    const r = await computeOiBuildup({} as never, "t", "NATURALGAS");
    if (withheld) expect(r).toEqual({ symbol: "NATURALGAS", contracts: [], error: expect.stringMatching(/^DATA INCOMPLETE/) });
    else expect(r.contracts[0]).toMatchObject({ session: "live", price: 300 });
  }
});

// ---- Gap study: today's gap ---------------------------------------------------------------------------------------

test("gap study: today's gap is not measured when the opening minute was excluded (the next minute does not stand in)", async () => {
  vi.useFakeTimers({ now: Date.parse("2026-12-24T10:30:00+05:30"), toFake: ["Date"] });
  for (const [hhmm, refused] of [["09:00", true], ["10:00", false]] as const) {
    vi.resetModules();
    const rows = await import("../../src/candleRows");
    const minutes: Candle[] = [];
    for (let m = 540; m < 630; m++) minutes.push({ date: stamp("2026-12-24", m), open: 5100, high: 5101, low: 5099, close: 5100, volume: 1, oi: 1 });
    const excluded = Date.parse(`2026-12-24T${hhmm}:00+05:30`);
    const today = rows.tagRemoved(minutes.filter((c) => Date.parse(c.date) !== excluded), [{ t: excluded, why: "price" }]);
    vi.doMock("../../src/upstox", async (orig) => ({ ...(await orig<typeof import("../../src/upstox")>()), getNearestFuture: async () => FUT, getIntradayCandles: async () => today, getHistoricalCandles: async () => dailyBars(false) }));
    vi.doMock("../../src/globalMarkets", () => ({ getYahooQuote: async () => null, GLOBAL_INSTRUMENTS: [] }));
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ status: "success", data: { candles: [] } }))));
    const { computeGapStudy } = await import("../../src/gapStudy");
    const r = await computeGapStudy({ COMMODITY_KV: kv() } as never, "t", "CRUDEOIL");
    if (refused) expect((r as { error?: string }).error).toMatch(/opening minute malformed/);
    else {
      // A later excluded minute does not touch today's gap (this test has no 30-minute history, hence that note).
      expect((r as { error?: string }).error).toBe("No 30-minute morning history available for this contract yet");
      expect(r.latest).toMatchObject({ open: 5100, live: true });
    }
  }
});

// ---- Trade card: the proven 30-minute signal ------------------------------------------------------------------------

test("trade card: a proven signal only from today's 30-minute candle that has just closed -- never the previous session's (D2(b) v3, P2)", async () => {
  const sentinel = { strategy: "x", side: "CE", entry: 1, stop: 0, target: 2 };
  const run = async (today: Candle[] | { error: string }, nowIst = "2026-12-24T13:02:00") => {
    vi.resetModules();
    const history: Candle[] = [];
    for (let i = 0; i < 300; i++) history.push({ date: new Date(Date.parse("2026-11-01T09:00:00+05:30") + i * 1_800_000).toISOString(), open: 1, high: 2, low: 0.5, close: 1.5, volume: 1, oi: 1 });
    vi.doMock("../../src/gapStudy", async (orig) => ({ ...(await orig<typeof import("../../src/gapStudy")>()), getHistorical30mCandles: async () => history }));
    vi.doMock("../../src/signals", async (orig) => ({ ...(await orig<typeof import("../../src/signals")>()), getCandlesForTF: async () => today }));
    vi.doMock("../../frontend/src/utils/strategyBacktest", async (orig) => ({ ...(await orig<typeof import("../../frontend/src/utils/strategyBacktest")>()), liveSignals: () => [sentinel] }));
    const { provenSignal } = await import("../../src/tradeCardTracker");
    const store = kv();
    await store.put("proven:v1:CRUDEOIL:2026-12-24", JSON.stringify([{ strategy: "x", proven: true, targetR: 2 }]));
    return provenSignal({ COMMODITY_KV: store } as never, "t", FUT, "CRUDEOIL", Date.parse(`${nowIst}+05:30`));
  };
  const bar = (ist: string): Candle => ({ date: `${ist}+05:30`, open: 1, high: 2, low: 0.5, close: 1.5, volume: 1, oi: 1 });
  // Today's reply as the server builds it: the prior days' candles stitched in front of today's.
  const prior = [bar("2026-12-23T22:30:00"), bar("2026-12-23T23:00:00"), bar("2026-12-23T23:30:00")];
  // 13:02 IST, today's 12:30 candle has just closed and is in the reply: the signal stands (as before).
  expect(await run([...prior, bar("2026-12-24T12:00:00"), bar("2026-12-24T12:30:00"), bar("2026-12-24T13:00:00")])).toEqual(sentinel);
  // Withheld (excluded Upstox rows): none (as in v2).
  expect(await run({ error: "DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row (12:14 IST: 1 with no readable time or price); nothing was repaired or filled in. Results that use the last 2 hours of trading are withheld." })).toBeNull();
  // v3: ANY other failure -- none (v2 fell back to the history alone, whose newest candle is the previous session's).
  expect(await run({ error: "Not enough intraday data yet — market may be closed" })).toBeNull();
  expect(await run({ error: "Upstox 503" })).toBeNull();
  // v3: the candle that has just closed (12:30) is missing from today's reply -- none.
  expect(await run([...prior, bar("2026-12-24T12:00:00")])).toBeNull();
  // v3: the Trade Card asks in the first 5 minutes after each half hour -- at 09:02 today's 09:00 candle is still
  // forming, so the newest finished candle is the previous session's 23:30: none.
  expect(await run([...prior, bar("2026-12-24T09:00:00")], "2026-12-24T09:02:00")).toBeNull();
  // ... and at 09:32, with today's 09:00 candle closed and in the reply, it stands.
  expect(await run([...prior, bar("2026-12-24T09:00:00"), bar("2026-12-24T09:30:00")], "2026-12-24T09:32:00")).toEqual(sentinel);
});
