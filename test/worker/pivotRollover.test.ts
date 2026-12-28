// The server reads the daily and the intraday candles for the pivot from ONE futures contract: src/profiles.ts
// (computePullback) and src/notify.ts (computeBestCallForSymbol) each choose the contract once (getNearestFuture) and
// read every timeframe and the daily candles for it (getCandlesForTF), and every candle cache is keyed by the contract's
// instrument key. These tests walk through the Natural Gas expiry on Mon 28 Dec 2026 with the December copies still in
// storage and memory: every read uses one contract only, and the pull-back's daily pivot is that contract's own previous
// session.
//
// When exactly the server moves to January depends on how Upstox's contract SEARCH reply writes the expiry, which has
// not been seen (the instrument list writes a millisecond number; earlier report, item D2): as a number the December
// contract is used until 23:59:59 IST, as a date it is dropped at the MCX close, 23:55 IST. Both are run.
// The contract choice and the parse / bucket / cache path are the real ones; Upstox's replies (answering the requested
// dates), storage, news and EIA are simulated. Made-up prices (OFFLINE) -- never results.
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Candle } from "../../src/env";
import { pivotPoints } from "../../frontend/src/utils/indicators";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const m of ["../../src/news", "../../src/eiaCalendar"]) vi.doUnmock(m);
  vi.resetModules();
});

const IST = (s: string) => Date.parse(`${s}+05:30`);
const istDate = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);

/** Trading days (no weekends, no Fri 25 Dec 2026 -- an MCX holiday), oldest first, ending on `last`. */
function tradingDays(last: string, n: number): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${last}T00:00:00Z`); out.length < n; t -= 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && d !== "2026-12-25") out.unshift(d);
  }
  return out;
}
const SESSIONS = tradingDays("2026-12-29", 12); // 11 Dec ... Wed 23, Thu 24, Mon 28, Tue 29 Dec
const OLDER = tradingDays(SESSIONS[0], 46).slice(0, -1); // the server needs 40 daily rows: 45 made-up sessions before
const stamp = (d: string, m: number) => `${d}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00+05:30`;

/** One contract's minutes, every session 09:00 to 23:55 IST, and its replies. */
function contract(base: number, seed0: number) {
  let seed = seed0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  let p = base;
  const minutes: { d: string; t: number; row: (string | number)[] }[] = [];
  for (const d of SESSIONS) {
    for (let m = 540; m < 540 + 895; m++) {
      const o = p;
      p = Number((p + (rnd() - 0.5) * 0.6).toFixed(2));
      minutes.push({ d, t: IST(stamp(d, m).slice(0, 19)), row: [stamp(d, m), o, Number((Math.max(o, p) + 0.1).toFixed(2)), Number((Math.min(o, p) - 0.1).toFixed(2)), p, 100, 9000] });
    }
  }
  /** A session's daily candle, as the daily reply below sends it. */
  const session = (d: string): Candle => {
    const rs = minutes.filter((x) => x.d === d).map((x) => x.row as number[]);
    return { date: `${d}T00:00:00+05:30`, open: rs[0][1], high: Math.max(...rs.map((r) => r[2])), low: Math.min(...rs.map((r) => r[3])), close: rs[rs.length - 1][4], volume: 1000, oi: 9000 };
  };
  const done = (now: number) => minutes.filter((x) => x.t + 60_000 <= now); // the minute still forming is not sent
  const newestFirst = <T,>(xs: T[]) => [...xs].reverse();
  return {
    session,
    /** The intraday reply: today's minutes so far. */
    today: (now: number) => newestFirst(done(now).filter((x) => x.d === istDate(now)).map((x) => x.row)),
    /** The 1-minute history reply for [from, to]. */
    history: (now: number, from: string, to: string) => newestFirst(done(now).filter((x) => x.d >= from && x.d <= to).map((x) => x.row)),
    /** The daily reply for [from, to]: completed sessions before today (as seen LIVE on Mon 28 Dec: no row for the
     *  session in progress). Whether Monday's row appears the same evening was not seen; the pivot is the same either
     *  way (frontend/src/utils/previousSession.ts). */
    daily: (now: number, from: string, to: string) => {
      const mine = SESSIONS.filter((d) => d < istDate(now)).map((d) => { const s = session(d); return [s.date, s.open, s.high, s.low, s.close, s.volume, s.oi]; });
      const older = OLDER.map((d) => [`${d}T00:00:00+05:30`, base, base + 3, base - 3, base + 1, 1000, 9000]);
      return newestFirst([...older, ...mine].filter((r) => String(r[0]).slice(0, 10) >= from && String(r[0]).slice(0, 10) <= to));
    },
  };
}
const DEC = contract(300, 7);
const JAN = contract(500, 11); // another contract with far-apart prices, so any mix would show
const SPLIT = 400;

// Records shaped as Upstox lists them (as in mainContract.test.ts): the real keys; the expiry in either format.
const rec = (trading_symbol: string, key: string, expiry: number | string) => ({ instrument_key: `MCX_FO|${key}`, trading_symbol, expiry, instrument_type: "FUT", underlying_symbol: "NATURALGAS", asset_symbol: "NATURALGAS", lot_size: 1250, exchange: "MCX" });
const FORMATS: [string, number | string, number | string, "DEC" | "JAN"][] = [
  ["a millisecond number (as in Upstox's instrument list)", 1798482599000, 1800901799000, "DEC"],
  ["a date", "2026-12-28", "2027-01-25", "JAN"],
];

/** Upstox, simulated: the contract list, and each contract's candles by its instrument key, for the dates asked. */
function upstox(decExpiry: number | string, janExpiry: number | string): string[] {
  const NG_DEC = rec("NATURALGAS FUT 28 DEC 26", "578249", decExpiry);
  const NG_JAN = rec("NATURALGAS FUT 25 JAN 27", "581135", janExpiry);
  const calls: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = decodeURIComponent(String(input));
    calls.push(url);
    const json = (candles: unknown) => new Response(JSON.stringify({ status: "success", data: url.includes("instruments/search") ? candles : { candles } }), { status: 200 });
    if (url.includes("instruments/search")) return json([NG_DEC, NG_JAN]);
    const c = url.includes("/MCX_FO|578249/") ? DEC : url.includes("/MCX_FO|581135/") ? JAN : null;
    const range = /\/(?:1minute|day)\/(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(url);
    if (c && url.includes("/intraday/")) return json(c.today(Date.now()));
    if (c && range && url.includes("/1minute/")) return json(c.history(Date.now(), range[2], range[1]));
    if (c && range && url.includes("/day/")) return json(c.daily(Date.now(), range[2], range[1]));
    throw new Error(`unexpected request ${url}`);
  });
  return calls;
}
/** Storage shared by every read, so the December copies are still there when January is read. */
const storage = () => {
  const m = new Map<string, string>([["access_token", "t"]]);
  return { keys: m, kv: { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) } };
};
const contractsIn = (calls: string[]) => new Set(calls.filter((u) => u.includes("historical-candle")).map((u) => (u.includes("|578249/") ? "DEC" : u.includes("|581135/") ? "JAN" : "OTHER")));
const side = (cs: Candle[] | { error: string }) => {
  if ("error" in cs) return cs.error;
  const ps = cs.flatMap((c) => [c.low, c.high]);
  return Math.max(...ps) < SPLIT ? "DEC" : Math.min(...ps) > SPLIT ? "JAN" : "MIXED";
};

test("the fixture: the two contracts' prices never meet", () => {
  for (const d of SESSIONS) {
    expect(DEC.session(d).high).toBeLessThan(SPLIT);
    expect(JAN.session(d).low).toBeGreaterThan(SPLIT);
  }
});

describe.each(FORMATS)("the search reply's expiry as %s", (_f, decExpiry, janExpiry, at2356) => {
  // [the clock, the contract the server must use, the previous completed session its pivot must come from]
  const READS: [string, "DEC" | "JAN", string][] = [
    ["2026-12-28T13:40:00", "DEC", "2026-12-24"], // Monday's session, December's expiry day
    ["2026-12-28T23:56:00", at2356, "2026-12-24"], // just after the close
    ["2026-12-29T10:00:00", "JAN", "2026-12-28"], // Tuesday
  ];

  test("getCandlesForTF: every read takes one contract's candles only -- daily, 60- and 15-minute -- with the other contract's copies in storage and memory", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const calls = upstox(decExpiry, janExpiry);
    const { keys, kv } = storage();
    vi.resetModules();
    const { bindSharedCache, getNearestFuture } = await import("../../src/upstox");
    const { getCandlesForTF } = await import("../../src/signals");
    const env = { COMMODITY_KV: kv } as never;
    bindSharedCache(env);
    for (const [at, want] of READS) {
      vi.setSystemTime(IST(at));
      const from = calls.length;
      const fut = (await getNearestFuture("t", "NATURALGAS"))!;
      expect([at, fut.trading_symbol]).toEqual([at, want === "DEC" ? "NATURALGAS FUT 28 DEC 26" : "NATURALGAS FUT 25 JAN 27"]);
      const read = [await getCandlesForTF(env, "t", fut, "1D"), await getCandlesForTF(env, "t", fut, "60"), await getCandlesForTF(env, "t", fut, "15")];
      expect([at, read.map(side)]).toEqual([at, [want, want, want]]);
      expect([at, contractsIn(calls.slice(from))]).toEqual([at, new Set([want])]);
    }
    expect([...keys.keys()].some((k) => k.startsWith("daily:MCX_FO|578249:"))).toBe(true); // December's copy: kept, unused
  });

  test("the pull-back: one contract per read, and its 'Daily pivot' zone is that contract's previous completed session -- never the other contract's", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.doMock("../../src/news", async (orig) => ({ ...(await orig<typeof import("../../src/news")>()), fetchEnergyNews: async () => ({ available: false, articles: [], events: [], sourceStatus: [] }) }));
    vi.doMock("../../src/eiaCalendar", async (orig) => ({ ...(await orig<typeof import("../../src/eiaCalendar")>()), fetchEiaData: async () => ({ available: false, crude: null, ngStorage: null }) }));
    const calls = upstox(decExpiry, janExpiry);
    const { kv } = storage();
    vi.resetModules();
    const { bindSharedCache } = await import("../../src/upstox");
    const { computePullback } = await import("../../src/profiles");
    const env = { COMMODITY_KV: kv } as never;
    bindSharedCache(env);
    for (const [at, want, prevDay] of READS) {
      vi.setSystemTime(IST(at));
      const from = calls.length;
      const r = await computePullback(env, "t", "NATURALGAS");
      expect([at, contractsIn(calls.slice(from))]).toEqual([at, new Set([want])]);
      const mine = pivotPoints((want === "DEC" ? DEC : JAN).session(prevDay)).pivot;
      const other = pivotPoints((want === "DEC" ? JAN : DEC).session(prevDay)).pivot;
      const zones = [...r.supportZones, ...r.resistanceZones];
      const daily = zones.filter((z) => z.sources.includes("Daily pivot"));
      expect([at, daily.length, daily.every((z) => z.low <= mine && mine <= z.high)]).toEqual([at, 1, true]);
      expect([at, zones.some((z) => z.low <= other && other <= z.high)]).toEqual([at, false]);
      expect([at, r.warnings.filter((w) => w.startsWith("Pivot/CPR WITHHELD"))]).toEqual([at, []]);
    }
  });
});
