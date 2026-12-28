// AI-Test Pro (useTimeframeSuite) with excluded Upstox rows (Decision 2, variant b, revised): the hook is rendered
// once with replies already in the query cache (no request is made), exactly as the page receives them.
// Made-up prices -- never results.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test } from "vitest";
import type { Candle, RowCheck } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { useTimeframeSuite } from "../hooks/useTimeframeSuite";

const IST = 5.5 * 3600_000;
const AT = Date.parse("2026-12-22T08:10:00Z"); // Tuesday 13:40 IST
function market(sessions: number, endMs: number): Candle[] {
  let seed = 11;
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
const TF = ["15", "30", "60", "240"] as const;
const bars: Record<string, Candle[]> = Object.fromEntries(TF.map((tf) => [tf, resampleCandles(minutes, Number(tf))]));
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
/** The reply for one timeframe with the bar `back` bars from the newest marked (back 0 = the forming bar). */
const markedReply = (tf: string, back: number) => {
  const l = bars[tf];
  const i = l.length - 1 - back;
  return { tradingSymbol: "CRUDEOIL TEST FUT", timeframe: tf, candles: l.map((c, j) => (j === i ? { ...c, rowCheck: mark(Date.parse(c.date) + 60_000) } : c)) };
};
const reply = (tf: string) => ({ tradingSymbol: "CRUDEOIL TEST FUT", timeframe: tf, candles: bars[tf] });

function suite(replies: Record<string, unknown>) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const tf of [...TF, "1D"]) qc.setQueryData(["candles", "CRUDEOIL", tf], replies[tf] ?? reply(tf));
  let out: ReturnType<typeof useTimeframeSuite> | null = null;
  const Probe = () => {
    out = useTimeframeSuite("CRUDEOIL", null);
    return null;
  };
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: qc }, createElement(Probe))));
  return out!;
}
const scored = (s: ReturnType<typeof suite>) => s.analyses.map((a) => a.insufficient === null);

describe("AI-Test Pro with excluded Upstox rows", () => {
  const clean = suite({});
  test("clean candles: all four timeframes scored, no message, no note", () => {
    expect(scored(clean)).toEqual([true, true, true, true]);
    expect(clean.liveDataUnavailable).toBe(false);
    expect(clean.errorMessage).toBeUndefined();
    expect(clean.dataNote).toBeNull();
  });
  test("a mark in force on the 1-hour candles: that card says DATA INCOMPLETE (not 'not enough bars'); the page says why", () => {
    const s = suite({ "60": markedReply("60", 1) });
    expect(scored(s)).toEqual([true, true, false, true]);
    expect(s.analyses[2].insufficient).toMatch(/^DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row/);
    expect(s.analyses[2].underlyingEntry).toBeNull();
    expect(s.analyses[2].hitProbability).toBeNull();
    expect(s.liveDataUnavailable).toBe(true); // the page's "Live data incomplete" box; no option chain is used
    expect(s.errorMessage).toBe(s.analyses[2].insufficient);
    expect(s.dataNote).toBeNull();
  });
  test("a mark in force on the daily reference: no timeframe is scored (each reads it for its pivots)", () => {
    const s = suite({ "1D": markedReply("1D", 0) });
    expect(scored(s)).toEqual([false, false, false, false]);
    for (const a of s.analyses) expect(a.insufficient).toMatch(/^DATA INCOMPLETE/);
  });
  test("an older mark: scored exactly as before, and AI-Test Pro says so itself (not only the page banner)", () => {
    const s = suite({ "15": markedReply("15", 20) });
    expect(JSON.stringify(s.analyses)).toBe(JSON.stringify(clean.analyses));
    expect(s.liveDataUnavailable).toBe(false);
    expect(s.dataNote).toMatch(/^Some candles used here were built without Upstox rows the server excluded as malformed \(.+ IST\)\. Nothing was repaired or filled in/);
  });
});
