// D2(b) v3, finding P3 (AI-Test Pro -- needs your separate approval): the premium projections (R:R on every timeframe
// card, the entry/targets/stop a new paper call would open with) use the same option chain the analyses were scored
// with -- none while live data is unavailable. React Query keeps the last good option chain when a refresh fails, so
// before this change the projections were worked out from that kept (possibly stale) chain while the page said "Live
// data unavailable". The page is rendered offline (network blocked) at a fixed clock. Made-up prices (OFFLINE).
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterAll, afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Candle, OptionLeg, OptionsAnalytics } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { AITestPro } from "../pages/AITestPro";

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
const TFS = ["15", "30", "60", "240"] as const;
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
const leg = (ltp: number): OptionLeg => ({ ltp, oi: 1000, iv: 30, volume: 500, change: 0, changePercent: 0, delta: 0.5, gamma: 0, theta: 0, vega: 0 }) as OptionLeg;
const spot = minutes[minutes.length - 1].close;
const atm = Math.round(spot / 50) * 50;
const chain = (sym: string): OptionsAnalytics => ({
  symbol: sym as OptionsAnalytics["symbol"],
  tradingSymbol: `${sym} TEST`,
  expiry: "2027-01-15",
  spot,
  atmStrike: atm,
  pcr: 1,
  bias: "neutral",
  support: null,
  resistance: null,
  maxPain: null,
  rows: [{ strike: atm, call: leg(120), put: leg(110) }],
});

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
afterAll(() => expect(requests).toEqual([]));

type ChainCase = "live" | "refresh failed, last good chain kept" | "request failed, no chain" | "HTTP 200 {error}" | "rows missing" | "rows malformed";
/** The page's text. `refreshFailed`: the option chain's last refresh failed, so React Query holds the last good one.
 *  v3.1: `chainCase` gives the other chain failures (each must leave the page standing, with no projection). */
function page(refreshFailed: boolean, chainCase: ChainCase = refreshFailed ? "refresh failed, last good chain kept" : "live"): string {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  for (const sym of ["CRUDEOIL", "NATURALGAS"]) {
    for (const tf of [...TFS, "1D"]) qc.setQueryData(["candles", sym, tf], { tradingSymbol: "TEST FUT", timeframe: tf, candles: bars[tf] });
    const key = ["options-analytics", sym, ""];
    if (chainCase === "request failed, no chain") {
      qc.getQueryCache().build(qc, { queryKey: key }).setState({ status: "error", error: new Error("Failed to fetch"), fetchStatus: "idle", data: undefined });
      continue;
    }
    const data = chainCase === "HTTP 200 {error}" ? { error: "Option chain unavailable" } : chainCase === "rows missing" ? { ...chain(sym), rows: undefined } : chainCase === "rows malformed" ? { ...chain(sym), rows: [{ strike: "x", call: null, put: null }] } : chain(sym);
    qc.setQueryData(key, data);
    if (chainCase === "refresh failed, last good chain kept") qc.getQueryCache().find({ queryKey: key })!.setState({ status: "error", error: new Error("Failed to fetch"), fetchStatus: "idle" });
  }
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: qc }, createElement(AITestPro))));
  return html.replace(/<!--.*?-->/g, "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").replace(/&#x27;/g, "'");
}

describe("AI-Test Pro premium projections", () => {
  test("live option chain: a projection (R:R) is shown on the scored timeframes", () => {
    const t = page(false);
    expect(t).toMatch(/R:R 1:\d/);
    expect(t).not.toMatch(/Live data unavailable/);
  });
  test("the option chain's refresh failed (the last good chain is kept): no projection anywhere, and the page says why", () => {
    const t = page(true);
    expect(t).not.toMatch(/R:R 1:\d|Risk ?: ?Reward 1:\d/);
    expect(t).toMatch(/Live data unavailable/);
  });
  // v3.1: every other way the chain can be missing or broken -- the page stands (production crashed on {error} at its
  // Open Interest row), shows no projection and no chain figures, and gives the SELL-side reason.
  test.each(["request failed, no chain", "HTTP 200 {error}", "rows missing", "rows malformed"] as ChainCase[])("%s: no crash, no projection, the reason is shown", (c) => {
    const t = page(false, c);
    expect(t).not.toMatch(/R:R 1:\d|Risk ?: ?Reward 1:\d/);
    expect(t).toMatch(/Live data unavailable/);
    expect(t).toMatch(/Option chain unavailable — OI check not completed/);
    expect(t).not.toMatch(/Options Chain Summary/);
  });
});
