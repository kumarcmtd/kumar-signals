// D2(b) v3, item 2 -- the four PAGES themselves, rendered offline (network blocked: any request fails the test) with
// the candle replies already in the query cache, at a fixed clock: the multi-timeframe AI snapshot page, AI-Shoot
// (Hit Score), Ai-Today (Today Focus) and AI Own. While the daily candles are withheld each page shows DATA INCOMPLETE
// and no score, confidence, plan, side or Hit Score. Level Cross reads the same Hit Score code, so it is checked too.
// Made-up prices (OFFLINE) -- never results.
import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Candle, RowCheck } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { KumarAI } from "../pages/KumarAI";
import { AiShoot } from "../pages/AiShoot";
import { AiToday } from "../pages/AiToday";
import { AiOwn } from "../pages/AiOwn";
import { LevelCrossScan } from "../pages/LevelCrossScan";

const IST = 5.5 * 3600_000;
const AT = Date.parse("2026-12-22T08:10:00Z"); // Tuesday 13:40 IST
function market(sessions: number, endMs: number): Candle[] {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = [];
  let p = 6000;
  let vel = 0;
  let day = Math.floor((endMs + IST) / 86_400_000);
  const days: number[] = [];
  while (days.length < sessions) {
    const wd = new Date(day * 86_400_000).getUTCDay();
    if (wd !== 0 && wd !== 6) days.unshift(day);
    day--;
  }
  for (const d of days) {
    const open = d * 86_400_000 - IST + 9 * 3600_000;
    for (let m = 0; m < 870; m++) {
      const t = open + m * 60_000;
      if (t + 60_000 > endMs) break;
      const o = p;
      vel = 0.85 * vel + (rnd() - 0.5) * 4;
      p += vel;
      out.push({ date: new Date(t).toISOString(), open: o, high: Math.max(o, p) + rnd(), low: Math.min(o, p) - rnd(), close: p, volume: 100 + Math.round(rnd() * 400), oi: 9000 });
    }
  }
  return out;
}
const minutes = market(14, AT);
const TFS = ["5", "10", "15", "30", "60", "240"] as const;
const bars: Record<string, Candle[]> = Object.fromEntries(TFS.map((tf) => [tf, resampleCandles(minutes, Number(tf))]));
// v3.1: the daily candles are trading days only and end on Monday 21 Dec 2026 -- the latest completed session before the
// clock's Tuesday 22 Dec, as a real daily reply does during a session (utils/dailyUsable.ts checks the newest daily
// candle against the sessions in the intraday candles; the earlier fixture ran on calendar days to Friday 18 Dec).
const TRADING_DAYS: string[] = [];
for (let t = Date.UTC(2026, 11, 21); TRADING_DAYS.length < 60; t -= 86_400_000) {
  const wd = new Date(t).getUTCDay();
  if (wd !== 0 && wd !== 6) TRADING_DAYS.unshift(new Date(t).toISOString().slice(0, 10));
}
bars["1D"] = Array.from({ length: 60 }, (_, i) => {
  const d = TRADING_DAYS[i];
  return { date: `${d}T00:00:00+05:30`, open: 5900 + i, high: 5950 + i, low: 5850 + i, close: 5910 + i, volume: 1000, oi: 9000 };
});
const mark = (t: number): RowCheck => ({ missing: 1, invalid: 0, repeated: 0, first: t, last: t });
const reply = (tf: string, markBack: number | null = null) => {
  const l = bars[tf];
  const i = markBack === null ? -1 : l.length - 1 - markBack;
  return { tradingSymbol: "TEST FUT", timeframe: tf, candles: l.map((c, j) => (j === i ? { ...c, rowCheck: mark(Date.parse(c.date) + 60_000) } : c)) };
};

// v3.1: a working option chain (neutral OI bias) is in the cache, as on a normal day. Without one a SELL now waits
// ("Option chain unavailable — OI check not completed"); this test is about the daily candles, not the chain.
const spotNow = minutes[minutes.length - 1].close;
const atmNow = Math.round(spotNow / 50) * 50;
const leg = (ltp: number) => ({ ltp, oi: 1000, iv: 30, volume: 500, change: 0, changePercent: 0, bid: null, ask: null, delta: 0.5, gamma: 0, theta: 0, vega: 0 });
const chain = (sym: string) => ({ symbol: sym, tradingSymbol: `${sym} TEST`, expiry: "2027-01-15", spot: spotNow, atmStrike: atmNow, pcr: 1, bias: "neutral", support: null, resistance: null, maxPain: null, rows: [{ strike: atmNow, call: leg(120), put: leg(110) }] });
const requests: string[] = [];
vi.stubGlobal("fetch", (u: unknown) => {
  requests.push(String(u));
  throw new Error("no network in this test");
});
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(AT + 60_000);
});
afterEach(() => vi.useRealTimers());
afterAll(() => expect(requests).toEqual([])); // nothing was requested, from any page

const decode = (s: string) => s.replace(/&#x27;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** The page's visible text, with the daily candles withheld (newest daily candle marked) or not. */
function page(P: ComponentType, dailyWithheld: boolean): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const sym of ["CRUDEOIL", "NATURALGAS"]) {
    for (const tf of [...TFS, "1D"]) qc.setQueryData(["candles", sym, tf], reply(tf, dailyWithheld && tf === "1D" ? 0 : null));
    qc.setQueryData(["options-analytics", sym, ""], chain(sym));
  }
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: qc }, createElement(P))));
  return decode(html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " "));
}
const REASON = "DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row";
const count = (s: string, sub: string) => s.split(sub).length - 1;

describe("the multi-timeframe AI snapshot page", () => {
  test("clean: scored as before (a confidence is shown), no DATA INCOMPLETE", () => {
    const t = page(KumarAI, false);
    expect(t).not.toMatch(/DATA INCOMPLETE/);
    expect(t).toMatch(/Confidence \d+%/);
  });
  test("daily withheld: the banner and every timeframe card say DATA INCOMPLETE; no confidence, signal or probability", () => {
    const t = page(KumarAI, true);
    expect(t).toMatch(new RegExp(`DATA INCOMPLETE ${REASON}.*No timeframe is scored and no entry, target, stop loss or confidence is given while this lasts\\.`));
    expect(count(t, `NO DATA ${REASON}`)).toBe(6); // all six timeframe cards
    expect(t).not.toMatch(/Confidence \d+%/);
    expect(t).toMatch(/Active Signals 0 Winning Probability — Buy Signals 0 Sell Signals 0/);
  });
});

describe("AI-Shoot (Hit Score)", () => {
  test("clean: Hit Scores are shown (near-miss rows), no DATA INCOMPLETE", () => {
    const t = page(AiShoot, false);
    expect(t).not.toMatch(/DATA INCOMPLETE/);
    expect(t).toMatch(/\d+\/100 Hit Score \(needs 90\+\)/);
    expect(t).toMatch(/Still scanning both markets/);
  });
  test("daily withheld: the banner names each market and its reason; no Hit Score anywhere; no 'still scanning'", () => {
    const t = page(AiShoot, true);
    expect(t).toMatch(new RegExp(`DATA INCOMPLETE Crude Oil: ${REASON}.* Natural Gas: ${REASON}.* No Hit Score, entry, target or stop loss is given for that market while this lasts\\.`));
    expect(t).not.toMatch(/\/100 Hit Score/);
    expect(t).not.toMatch(/Still scanning/);
    expect(t).toMatch(/DATA INCOMPLETE: a market whose candles are incomplete is not scored at all/);
  });
});

describe("Ai-Today (Today Focus)", () => {
  test("clean: the daily picture, today's side and the plan are shown, no DATA INCOMPLETE", () => {
    const t = page(AiToday, false);
    expect(t).not.toMatch(/DATA INCOMPLETE/);
    expect(t).toMatch(/Today's side: favour/);
    expect(t).toMatch(/of 3 agree/);
  });
  test("daily withheld: no daily picture, no side, no plan, no call -- each says DATA INCOMPLETE", () => {
    const t = page(AiToday, true);
    expect(t).not.toMatch(/Today's side/);
    expect(t).not.toMatch(/of 3 agree/);
    expect(t).not.toMatch(/Daily RSI|3-month range/);
    expect(t).toMatch(new RegExp(`Refresh ${REASON}`)); // in place of the daily picture
    expect(t).toMatch(new RegExp(`DATA INCOMPLETE — no plan ${REASON}`));
    expect(count(t, `No call — ${REASON}`)).toBe(3); // the plan's three call cards
  });
});

describe("AI Own", () => {
  test("clean: the normal session reason, no DATA INCOMPLETE", () => {
    const t = page(AiOwn, false);
    expect(t).not.toMatch(/DATA INCOMPLETE/);
    expect(count(t, "Outside a high-movement window.")).toBe(2);
  });
  test("daily withheld: both market cards say DATA INCOMPLETE instead", () => {
    const t = page(AiOwn, true);
    expect(count(t, `Between windows ${REASON}`)).toBe(2);
    expect(t).not.toMatch(/Outside a high-movement window/);
  });
});

describe("Level Cross (reads the same Hit Score code)", () => {
  test("clean: no DATA INCOMPLETE", () => {
    expect(page(LevelCrossScan, false)).not.toMatch(/DATA INCOMPLETE/);
  });
  test("daily withheld: the banner names each market and its reason", () => {
    const t = page(LevelCrossScan, true);
    expect(t).toMatch(new RegExp(`DATA INCOMPLETE Crude Oil: ${REASON}.* Natural Gas: ${REASON}.* No level-cross call, entry, target or stop loss is given for that market while this lasts\\.`));
  });
});
