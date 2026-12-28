// v3.1 -- when may a page use its daily candles (utils/dailyUsable.ts), and when is the option chain live data?
// Every condition the owner listed: successful, withheld, request failure with no data, request failure with an older
// copy kept, loading, empty list, the server's no-data reply, too few candles, stale, weekend / MCX holiday with the
// right previous session, recovery -- plus contract changes (Natural Gas rollover), a daily candle later than the
// intraday data, broken candles, and genuine negative crude prices. Dates follow the real MCX calendar around today:
// Thu 24 Dec 2026 traded, Fri 25 Dec was a holiday, then the weekend; Mon 28 Dec is the first session after.
// The timestamp format is the server's ("2026-12-24T00:00:00+05:30" for a daily candle). OFFLINE, made-up prices.
import { describe, expect, test } from "vitest";
import type { Candle } from "../types";
import { CHAIN_UNAVAILABLE, contractMismatch, dailyUsable, liveChainOf, readableChain, sessionsOf, type QueryLike } from "../utils/dailyUsable";

const DEC = "NATURALGAS FUT 28 DEC 26";
const JAN = "NATURALGAS FUT 25 JAN 27";
const istMs = (day: string, hhmm: string) => Date.parse(`${day}T${hhmm}:00+05:30`);
const bar = (ms: number, px = 330): Candle => ({ date: new Date(ms).toISOString(), open: px, high: px + 1, low: px - 1, close: px, volume: 10 });
/** An intraday reply holding these sessions (three bars each, the last one late in the evening session). */
const intraday = (days: string[], contract = DEC) => ({ tradingSymbol: contract, timeframe: "15", candles: days.flatMap((d) => [bar(istMs(d, "09:00")), bar(istMs(d, "15:00")), bar(istMs(d, "23:15"))]) });
const dailyBar = (day: string, px = 330): Candle => ({ date: `${day}T00:00:00+05:30`, open: px, high: px + 6, low: px - 6, close: px + 2, volume: 1000 });
const daily = (days: string[], contract = DEC) => ({ tradingSymbol: contract, timeframe: "1D", candles: days.map((d) => dailyBar(d)) });
const ok = (data: unknown): QueryLike => ({ status: "success", data });
const failed = (data?: unknown): QueryLike => ({ status: "error", data });
const loading: QueryLike = { status: "pending", data: undefined };

const SESSIONS_TODAY = ["2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24", "2026-12-28"]; // Mon 28 Dec, trading
const DAILY_TO_24 = ["2026-12-18", "2026-12-21", "2026-12-22", "2026-12-23", "2026-12-24"];
const usable = (d: ReturnType<typeof dailyUsable>) => d.reason === null && d.candles !== null;
const incomplete = (d: ReturnType<typeof dailyUsable>) => d.candles === null && /^DATA INCOMPLETE — /.test(d.reason ?? "");

describe("daily candles: usable only when every rule holds", () => {
  test("successful: the newest daily candle is the latest completed session (24 Dec) during Monday 28 Dec's session", () => {
    const d = dailyUsable(ok(daily(DAILY_TO_24)), [ok(intraday(SESSIONS_TODAY))]);
    expect(usable(d)).toBe(true);
    expect(d.contract).toBe(DEC);
    expect(d.candles!.at(-1)!.date).toBe("2026-12-24T00:00:00+05:30");
  });
  test("weekend + MCX holiday: Fri 25 Dec (holiday), Sat, Sun are not sessions, so 24 Dec is the right previous session", () => {
    // A calendar-day check ("yesterday" = Sun 27 Dec, or "the last weekday" = Fri 25 Dec) would call this stale.
    expect(sessionsOf(intraday(SESSIONS_TODAY).candles).slice(-2)).toEqual(["2026-12-24", "2026-12-28"]);
    expect(usable(dailyUsable(ok(daily(DAILY_TO_24)), [ok(intraday(SESSIONS_TODAY))]))).toBe(true);
  });
  test("a plain Monday after a weekend: Friday's candle is the previous session", () => {
    const d = dailyUsable(ok(daily(["2026-12-16", "2026-12-17", "2026-12-18"])), [ok(intraday(["2026-12-17", "2026-12-18", "2026-12-21"]))]);
    expect(usable(d)).toBe(true);
  });
  test("once Upstox publishes today's daily candle (evening), the newest daily candle may be today's own session", () => {
    expect(usable(dailyUsable(ok(daily([...DAILY_TO_24, "2026-12-28"])), [ok(intraday(SESSIONS_TODAY))]))).toBe(true);
  });
  test("stale: the newest daily candle is 23 Dec, but the latest completed session is 24 Dec", () => {
    const d = dailyUsable(ok(daily(DAILY_TO_24.slice(0, -1))), [ok(intraday(SESSIONS_TODAY))]);
    expect(incomplete(d)).toBe(true);
    expect(d.reason).toMatch(/newest daily candle is for 23 Dec 2026, but the latest completed trading session is 24 Dec 2026/);
  });
  test("stale by many sessions (a copy from two weeks ago, no error flagged)", () => {
    expect(incomplete(dailyUsable(ok(daily(["2026-12-10", "2026-12-11"])), [ok(intraday(SESSIONS_TODAY))]))).toBe(true);
  });
  test("a daily candle later than the newest intraday session is not used", () => {
    const d = dailyUsable(ok(daily([...DAILY_TO_24, "2026-12-29"])), [ok(intraday(SESSIONS_TODAY))]);
    expect(incomplete(d)).toBe(true);
    expect(d.reason).toMatch(/later than the newest intraday session/);
  });
  test("loading: not usable, says so", () => {
    const d = dailyUsable(loading, [ok(intraday(SESSIONS_TODAY))]);
    expect(incomplete(d)).toBe(true);
    expect(d.reason).toMatch(/still loading/);
  });
  test("request failure with no data", () => {
    const d = dailyUsable(failed(undefined), [ok(intraday(SESSIONS_TODAY))]);
    expect(incomplete(d)).toBe(true);
    expect(d.reason).toMatch(/latest daily-candle request failed, and the earlier copy is not used/);
  });
  test("request failure with an older copy kept (React Query keeps it): STRICT -- not used, however recent it is", () => {
    // The kept copy is perfectly current here; it is still not used after the failed refresh (the owner's decision).
    const d = dailyUsable(failed(daily(DAILY_TO_24)), [ok(intraday(SESSIONS_TODAY))]);
    expect(incomplete(d)).toBe(true);
    expect(d.candles).toBeNull();
  });
  test("recovery: the next successful refresh makes the same candles usable again", () => {
    const before = dailyUsable(failed(daily(DAILY_TO_24)), [ok(intraday(SESSIONS_TODAY))]);
    const after = dailyUsable(ok(daily(DAILY_TO_24)), [ok(intraday(SESSIONS_TODAY))]);
    expect(incomplete(before)).toBe(true);
    expect(usable(after)).toBe(true);
  });
  test("empty list", () => {
    expect(dailyUsable(ok(daily([])), [ok(intraday(SESSIONS_TODAY))]).reason).toMatch(/has no candles/);
  });
  test("the server's no-data reply {error} (HTTP 200)", () => {
    const d = dailyUsable(ok({ error: "Not enough historical data yet" }), [ok(intraday(SESSIONS_TODAY))]);
    expect(incomplete(d)).toBe(true);
    expect(d.reason).toMatch(/the server sent no daily candles \(Not enough historical data yet\)/);
  });
  test("withheld by the excluded-row rule (a DATA INCOMPLETE reply): its own reason is kept", () => {
    const reason = "DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row in the newest two daily candles.";
    const d = dailyUsable(ok({ error: reason }), [ok(intraday(SESSIONS_TODAY))]);
    expect(d).toEqual({ candles: null, reason, contract: null });
  });
  test("insufficient: one candle cannot give the previous session's levels", () => {
    expect(dailyUsable(ok(daily(["2026-12-24"])), [ok(intraday(SESSIONS_TODAY))]).reason).toMatch(/fewer than 2 daily candles/);
  });
  test("an impossible or missing price in the newest two candles", () => {
    const broken = daily(DAILY_TO_24);
    broken.candles[broken.candles.length - 1] = { ...broken.candles.at(-1)!, high: 300, low: 340 };
    expect(dailyUsable(ok(broken), [ok(intraday(SESSIONS_TODAY))]).reason).toMatch(/not usable/);
    const nan = daily(DAILY_TO_24);
    nan.candles[nan.candles.length - 2] = { ...nan.candles.at(-2)!, close: Number.NaN };
    expect(dailyUsable(ok(nan), [ok(intraday(SESSIONS_TODAY))]).reason).toMatch(/not usable/);
  });
  test("candles out of time order", () => {
    const d = daily(DAILY_TO_24);
    d.candles.reverse();
    expect(dailyUsable(ok(d), [ok(intraday(SESSIONS_TODAY))]).reason).toMatch(/not in time order/);
  });
  test("genuine negative crude prices (20 April 2020) are valid history, not discarded", () => {
    const neg = { tradingSymbol: "CRUDEOIL FUT 19 MAY 20", timeframe: "1D", candles: [
      { date: "2020-04-17T00:00:00+05:30", open: 1400, high: 1450, low: 1350, close: 1380, volume: 1 },
      { date: "2020-04-20T00:00:00+05:30", open: 1300, high: 1310, low: -2884, close: -2884, volume: 1 },
    ] };
    const intra = { tradingSymbol: "CRUDEOIL FUT 19 MAY 20", timeframe: "15", candles: [bar(istMs("2020-04-20", "10:00")), bar(istMs("2020-04-21", "10:00"))] };
    expect(usable(dailyUsable(ok(neg), [ok(intra)]))).toBe(true);
  });
});

describe("session evidence", () => {
  test("no intraday candles from a successful request (market closed, before the open, or withheld): not confirmed", () => {
    for (const ev of [[], [failed(intraday(SESSIONS_TODAY))], [ok({ error: "Not enough intraday data yet — market may be closed" })], [loading]]) {
      const d = dailyUsable(ok(daily(DAILY_TO_24)), ev);
      expect(incomplete(d)).toBe(true);
      expect(d.reason).toMatch(/no usable intraday candles from a successful request/);
    }
  });
  test("every intraday timeframe withheld (rows the server excluded): the reason names that cause, not a closed market", () => {
    const held = "DATA INCOMPLETE — the server excluded 5 malformed Upstox rows (24 Dec, 12:55 to 12:59 IST); nothing was repaired or filled in. Results that use the last 2 hours of trading are withheld.";
    const d = dailyUsable(ok(daily(DAILY_TO_24)), [ok({ error: held }), ok({ error: held }), failed(undefined)]);
    expect(incomplete(d)).toBe(true);
    expect(d.reason!.startsWith(held)).toBe(true);
    expect(d.reason).toMatch(/the trading session the daily candles end on cannot be confirmed either, so nothing is scored\.$/);
    expect(d.reason).not.toMatch(/market may be closed/);
    expect(d.contract).toBe(DEC);
  });
  test("an intraday copy kept after a failed refresh is not evidence; the next timeframe that succeeded is", () => {
    const d = dailyUsable(ok(daily(DAILY_TO_24)), [failed(intraday(["2026-12-10", "2026-12-11"])), ok(intraday(SESSIONS_TODAY))]);
    expect(usable(d)).toBe(true);
  });
  test("one intraday session only: today's own daily candle is accepted, an older one cannot be confirmed", () => {
    expect(usable(dailyUsable(ok(daily(["2026-12-24", "2026-12-28"])), [ok(intraday(["2026-12-28"]))]))).toBe(true);
    expect(dailyUsable(ok(daily(DAILY_TO_24)), [ok(intraday(["2026-12-28"]))]).reason).toMatch(/cover one session only/);
  });
});

describe("contract identity (Natural Gas expiry and rollover): candles of two contracts are never mixed", () => {
  test("daily for the December contract, intraday for January: not used", () => {
    const d = dailyUsable(ok(daily(DAILY_TO_24, DEC)), [ok(intraday(SESSIONS_TODAY, JAN))]);
    expect(incomplete(d)).toBe(true);
    expect(d.reason).toContain(`the daily candles are for ${DEC} but the intraday candles are for ${JAN}`);
  });
  test("both on the January contract after the rollover: usable", () => {
    expect(usable(dailyUsable(ok(daily(DAILY_TO_24, JAN)), [ok(intraday(SESSIONS_TODAY, JAN))]))).toBe(true);
  });
  test("a daily reply that does not name its contract is not used", () => {
    const d = daily(DAILY_TO_24) as { tradingSymbol?: string };
    delete d.tradingSymbol;
    expect(dailyUsable(ok(d), [ok(intraday(SESSIONS_TODAY))]).reason).toMatch(/does not say which futures contract/);
  });
  test("one timeframe already on the new contract while the daily and the others are on the old: only that one is held", () => {
    const d = dailyUsable(ok(daily(DAILY_TO_24, DEC)), [ok(intraday(SESSIONS_TODAY, DEC))]);
    expect(contractMismatch(intraday(SESSIONS_TODAY, DEC), d)).toBeNull();
    expect(contractMismatch(intraday(SESSIONS_TODAY, JAN), d)).toMatch(new RegExp(`^DATA INCOMPLETE — these candles are for ${JAN} but the daily candles are for ${DEC}`));
    expect(contractMismatch({ error: "Not enough intraday data yet" }, d)).toBeNull(); // nothing to score anyway
  });
});

describe("option chain: live data only when the latest request succeeded and the reply can be read", () => {
  const row = (strike: number) => ({ strike, call: { ltp: 12, oi: 1000, delta: 0.5 }, put: { ltp: 11, oi: 900, delta: -0.5 } });
  const good = { tradingSymbol: JAN, expiry: "2027-01-21", spot: 330, atmStrike: 330, pcr: 1, bias: "neutral", support: null, resistance: null, maxPain: null, rows: [row(325), row(330), row(335)] };
  test("a good reply is live", () => {
    expect(liveChainOf(ok(good))).toEqual({ chain: good, issue: null });
  });
  test("timeout / failure with no data, a failed refresh with the earlier chain kept, still loading: not live", () => {
    expect(liveChainOf(failed(undefined)).chain).toBeNull();
    expect(liveChainOf(failed(good))).toEqual({ chain: null, issue: "the latest option-chain request failed; the earlier copy is not used as live data" });
    expect(liveChainOf(loading).chain).toBeNull();
  });
  test("HTTP 200 {error} reply, missing rows, malformed rows, no readable OI bias: not live, never a crash", () => {
    expect(liveChainOf(ok({ error: "Option chain unavailable" })).issue).toBe("the server sent no option chain (Option chain unavailable)");
    expect(liveChainOf(ok({ ...good, rows: undefined })).issue).toMatch(/could not be read/);
    expect(liveChainOf(ok({ ...good, rows: [] })).issue).toMatch(/could not be read/);
    expect(liveChainOf(ok({ ...good, rows: [row(330), { strike: "335", call: {}, put: {} }] })).issue).toMatch(/could not be read/);
    expect(liveChainOf(ok({ ...good, rows: [row(330), { strike: 335, call: { ltp: 1 } }] })).issue).toMatch(/could not be read/);
    expect(liveChainOf(ok({ ...good, rows: [null] })).issue).toMatch(/could not be read/);
    expect(liveChainOf(ok({ ...good, bias: undefined })).issue).toBe("the option-chain reply has no readable OI bias");
    expect(liveChainOf(ok("oops")).issue).toBe("the option-chain reply was empty");
  });
  test("readableChain (what a projection reads) refuses the same broken replies", () => {
    expect(readableChain(good)).toBe(good);
    for (const bad of [undefined, null, { error: "x" }, { ...good, rows: "x" }, { ...good, rows: [] }, { ...good, rows: [{ strike: 330 }] }]) expect(readableChain(bad)).toBeNull();
  });
  test("the SELL-side reason text is exactly the owner's wording", () => {
    expect(CHAIN_UNAVAILABLE).toBe("Option chain unavailable — OI check not completed");
  });
});
