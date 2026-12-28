// D2(b) v3, finding P1: the Strategy Lab "Proven setup -- BUY" card (Ai-Trust, Ai-Today) is read only from TODAY's
// 30-minute candle that has just closed, never from the previous session's last candle (before 09:30 IST, at weekends,
// or while today's candles are loading, failed or withheld). The rule itself (utils/liveBar.ts) is shared with the
// Trade Card's server-side proven call (P2, test/worker/candleRowsGates.test.ts). OFFLINE: made-up candles; the
// strategy engine is replaced by a stand-in that always "fires", so only the new rule decides what is shown.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, describe, expect, test, vi } from "vitest";
import type { Candle } from "../types";
import { liveBarReason } from "../utils/liveBar";
import { StrategyLab } from "../components/trust/StrategyLab";

// The stand-in engine: one PROVEN strategy that fires on whatever candle is newest, and a record of what it was given.
const seen: Candle[][] = [];
vi.mock("../utils/strategyBacktest", async (orig) => {
  const real = await orig<typeof import("../utils/strategyBacktest")>();
  const stats = { strategy: "stand-in", targetR: 2, trades: 30, hitRate: 50, avgR: 0.3, maxLosingStreak: 3, proven: true, firstHalfR: 1, secondHalfR: 1, why: "passes every test" };
  return {
    ...real,
    testAll: () => ({ all: [stats], best: [stats] }),
    liveSignals: (candles: Candle[]) => {
      seen.push(candles);
      const last = candles[candles.length - 1];
      return [{ strategy: stats.strategy, side: "CE", entry: last.close, stop: last.close - 10, stats, target: last.close + 20 }];
    },
  };
});
vi.mock("../utils/strategies", async (orig) => {
  const real = await orig<typeof import("../utils/strategies")>();
  return { ...real, STRATEGIES: [...real.STRATEGIES, { id: "stand-in", name: "Stand-in strategy" }] };
});

const at = (ist: string) => Date.parse(`${ist}+05:30`);
const bar = (ist: string, close = 100): Candle => ({ date: `${ist}+05:30`, open: close, high: close + 1, low: close - 1, close, volume: 10, oi: 1 });
/** 30-minute candles 09:00-23:30 IST for each date (the previous session's last candle opens at 23:30). */
const session = (day: string) => Array.from({ length: 30 }, (_, i) => bar(`${day}T${String(9 + Math.floor(i / 2)).padStart(2, "0")}:${i % 2 ? "30" : "00"}:00`, 100 + i));
const history: Candle[] = [];
for (let d = 1; d <= 23; d++) if (![5, 6, 12, 13, 19, 20].includes(d)) history.push(...session(`2026-12-${String(d).padStart(2, "0")}`));
const THU = "2026-12-24"; // the 90-day history ends the day before (Wednesday 23 Dec), as the server's does

describe("the rule (utils/liveBar.ts)", () => {
  const today = [...session(THU).slice(0, 4)]; // 09:00, 09:30, 10:00, 10:30
  test("today's candle that has just closed is in today's reply: a live signal may be read", () => {
    expect(liveBarReason(today, at(`${THU}T11:05:00`))).toBeNull();
  });
  test("before 09:30 IST (and before 09:00): never -- the newest candle would be the previous session's", () => {
    for (const t of ["08:10", "09:00", "09:29"]) expect(liveBarReason(today, at(`${THU}T${t}:00`))).toBe("No live setup before today's first 30-minute candle closes at 09:30 IST — the previous session's candles are never used for one.");
  });
  test("today's reply failed, is loading, or is withheld: never", () => {
    const now = at(`${THU}T11:05:00`);
    expect(liveBarReason({ error: "Not enough intraday data yet — market may be closed" }, now)).toBe("Today's 30-minute candles are unavailable (Not enough intraday data yet — market may be closed) — no live setup is shown.");
    expect(liveBarReason(undefined, now)).toBe("Today's 30-minute candles have not loaded — no live setup is shown.");
    const incomplete = "DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row (10:44 IST: 1 repeated with different values); nothing was repaired or filled in. Results that use the last 2 hours of trading are withheld.";
    expect(liveBarReason({ error: incomplete }, now)).toBe(incomplete);
  });
  test("the candle that has just closed is not in the reply (late, or the reply is an older copy): never", () => {
    expect(liveBarReason(today.slice(0, 3), at(`${THU}T11:05:00`))).toBe("Today's 10:30 IST 30-minute candle is not in today's data yet — no live setup is shown.");
    expect(liveBarReason(session("2026-12-23"), at(`${THU}T11:05:00`))).toMatch(/^Today's 10:30 IST 30-minute candle is not in today's data yet/); // yesterday's only
  });
  test("ISO (Z) and +05:30 stamps are the same minute", () => {
    expect(liveBarReason([{ date: new Date(at(`${THU}T10:30:00`)).toISOString() }], at(`${THU}T11:05:00`))).toBeNull();
  });
});

// ---- The Strategy Lab card itself -----------------------------------------------------------------------------------
const requests: string[] = [];
vi.stubGlobal("fetch", (u: unknown) => {
  requests.push(String(u));
  throw new Error("no network in this test");
});
afterEach(() => vi.useRealTimers());
afterAll(() => expect(requests).toEqual([]));
const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
function card(now: number, today: unknown | undefined): string {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(now);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["history-30m", "CRUDEOIL"], { symbol: "CRUDEOIL", tradingSymbol: "TEST FUT", candles: history });
  if (today !== undefined) qc.setQueryData(["candles", "CRUDEOIL", "30"], today);
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: qc }, createElement(StrategyLab, { symbol: "CRUDEOIL" }))));
  return decode(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}
const reply = (candles: Candle[]) => ({ tradingSymbol: "TEST FUT", timeframe: "30", candles });
// Today's reply as the server sends it: the prior days' candles stitched in front of today's.
const stitched = (todayBars: Candle[]) => reply([...history.slice(-60), ...todayBars]);

describe("the Strategy Lab card", () => {
  test("during the session, with today's candle that has just closed: the card is shown, read from THAT candle", () => {
    seen.length = 0;
    const t = card(at(`${THU}T11:05:00`), stitched(session(THU).slice(0, 5))); // 09:00 .. 11:00 (11:00 is forming)
    expect(t).toMatch(/Proven setup · Crude Oil BUY CE Stand-in strategy/);
    expect(seen.at(-1)!.at(-1)!.date).toBe(`${THU}T10:30:00+05:30`);
  });
  test("before 09:30 IST: no BUY card, the reason instead (the newest candle would be the previous session's 23:30)", () => {
    seen.length = 0;
    const t = card(at(`${THU}T08:40:00`), { error: "Not enough intraday data yet — market may be closed" });
    expect(t).not.toMatch(/BUY/);
    expect(t).toMatch(/No live setup before today's first 30-minute candle closes at 09:30 IST/);
    expect(seen).toEqual([]); // the strategy was never asked
    const t2 = card(at(`${THU}T09:12:00`), stitched(session(THU).slice(0, 1))); // today's 09:00 candle is still forming
    expect(t2).not.toMatch(/BUY/);
  });
  test("today's candles failed or are still loading during the session: no BUY card, the reason instead", () => {
    seen.length = 0;
    const failed = card(at(`${THU}T11:05:00`), { error: "Upstox request failed" });
    expect(failed).not.toMatch(/BUY/);
    expect(failed).toMatch(/Today's 30-minute candles are unavailable \(Upstox request failed\) — no live setup is shown\./);
    const loading = card(at(`${THU}T11:05:00`), undefined);
    expect(loading).not.toMatch(/BUY/);
    expect(loading).toMatch(/Today's 30-minute candles have not loaded — no live setup is shown\./);
    expect(seen).toEqual([]);
  });
  test("today's reply lacks the candle that has just closed: no BUY card", () => {
    const t = card(at(`${THU}T11:05:00`), stitched(session(THU).slice(0, 3))); // newest is 10:00; 10:30 missing
    expect(t).not.toMatch(/BUY/);
    expect(t).toMatch(/Today's 10:30 IST 30-minute candle is not in today's data yet/);
  });
  test("a Saturday: no BUY card from the previous session's last candle", () => {
    const t = card(at("2026-12-26T11:05:00"), { error: "Not enough intraday data yet — market may be closed" });
    expect(t).not.toMatch(/BUY/);
  });
});
