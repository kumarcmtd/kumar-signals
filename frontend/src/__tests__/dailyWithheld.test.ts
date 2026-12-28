// D2(b) v3, item 2 -- the four pages that read the DAILY candles for the previous day's pivot stop scoring completely
// while the daily candles are withheld (an excluded Upstox row in force), and say DATA INCOMPLETE: the multi-timeframe
// AI snapshot page (useKumarAISuite), Hit Score / AI-Shoot (useHitScoreSuite, also read by Level Cross), Ai-Today
// (useTodayFocus) and AI Own (useAiOwn). Each hook is rendered once with the replies already in the query cache (no
// request is made), exactly as its page receives them. Made-up prices (OFFLINE) -- never results.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, test } from "vitest";
import type { Candle, RowCheck } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { incompleteBanner } from "../utils/candleQuality";
import type { TimeframeAnalysis } from "../utils/timeframeEngine";
import { useKumarAISuite } from "../hooks/useKumarAISuite";
import { useHitScoreSuite } from "../hooks/useHitScoreSuite";
import { useTodayFocus } from "../hooks/useTodayFocus";
import { useAiOwn } from "../hooks/useAiOwn";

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
/** One timeframe's reply with the bar `back` bars from the newest marked (back 0 = the newest). */
const marked = (tf: string, back: number) => {
  const l = bars[tf];
  const i = l.length - 1 - back;
  return { tradingSymbol: "CRUDEOIL TEST FUT", timeframe: tf, candles: l.map((c, j) => (j === i ? { ...c, rowCheck: mark(Date.parse(c.date) + 60_000) } : c)) };
};
const reply = (tf: string) => ({ tradingSymbol: "CRUDEOIL TEST FUT", timeframe: tf, candles: bars[tf] });

/** Renders `use` once with every candle reply in the cache (`over` replaces some). */
function render<T>(use: () => T, over: Record<string, unknown> = {}): T {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  for (const sym of ["CRUDEOIL", "NATURALGAS"]) for (const tf of [...TFS, "1D"]) qc.setQueryData(["candles", sym, tf], over[tf] ?? reply(tf));
  let out: T | null = null;
  const Probe = () => {
    out = use();
    return null;
  };
  renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: qc }, createElement(Probe))));
  return out!;
}
const DAILY_IN_FORCE = { "1D": marked("1D", 0) };
const DAILY_OLD = { "1D": marked("1D", 10) }; // a daily mark that is no longer in force (2 newest daily candles)
const isScored = (a: TimeframeAnalysis) => a.insufficient === null;
const nothingScored = (list: TimeframeAnalysis[]) => {
  for (const a of list) {
    expect(a.insufficient).toMatch(/^DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row/);
    expect(a).toMatchObject({ overallScore: null, hitProbability: null, decision: "WAIT", optSide: null, underlyingEntry: null, underlyingStop: null, underlyingTargets: null });
  }
};

describe("the multi-timeframe AI snapshot page (useKumarAISuite)", () => {
  const use = () => useKumarAISuite("CRUDEOIL", null);
  const clean = render(use);
  const analyses = (s: typeof clean) => s.snapshots.map((x) => x.analysis);
  test("clean: timeframes are scored, no message", () => {
    expect(analyses(clean).filter(isScored).length).toBeGreaterThan(0);
    expect(clean).toMatchObject({ liveDataUnavailable: false, dataIncomplete: null });
    expect(clean.errorMessage).toBeUndefined();
  });
  test("daily withheld: no timeframe scored, no indicator read-outs, the page says DATA INCOMPLETE", () => {
    const s = render(use, DAILY_IN_FORCE);
    nothingScored(analyses(s));
    for (const x of s.snapshots) expect(x).toMatchObject({ ema20: null, rsi14: null, volumeRatio: null });
    expect(s.liveDataUnavailable).toBe(true);
    expect(s.dataIncomplete).toMatch(/^DATA INCOMPLETE/);
    expect(s.errorMessage).toBe(s.dataIncomplete); // the page's banner text
  });
  test("one timeframe withheld: only that card says DATA INCOMPLETE; every other one is exactly as before", () => {
    const s = render(use, { "60": marked("60", 1) });
    const i = s.snapshots.findIndex((x) => x.tf === "60");
    expect(s.snapshots[i].analysis.insufficient).toMatch(/^DATA INCOMPLETE/);
    expect(JSON.stringify(s.snapshots.filter((_, k) => k !== i))).toBe(JSON.stringify(clean.snapshots.filter((_, k) => k !== i)));
    expect(s).toMatchObject({ liveDataUnavailable: false, dataIncomplete: null });
  });
  test("an older daily mark (no longer in force): exactly as before", () => {
    const s = render(use, DAILY_OLD);
    expect(JSON.stringify(s.snapshots)).toBe(JSON.stringify(clean.snapshots));
    expect([s.liveDataUnavailable, s.dataIncomplete, s.errorMessage]).toEqual([false, null, undefined]);
  });
});

describe("Hit Score / AI-Shoot (useHitScoreSuite; Level Cross reads the same)", () => {
  const use = () => useHitScoreSuite("CRUDEOIL", null);
  const clean = render(use);
  test("clean: timeframes are scored, no message", () => {
    expect(clean.entries.map((e) => e.analysis).filter(isScored).length).toBeGreaterThan(0);
    expect(clean).toMatchObject({ liveDataUnavailable: false, dataIncomplete: null });
  });
  test("daily withheld: no timeframe scored, no candles for the order-block check, DATA INCOMPLETE", () => {
    const s = render(use, DAILY_IN_FORCE);
    nothingScored(s.entries.map((e) => e.analysis));
    for (const e of s.entries) expect(e.candles).toEqual([]);
    expect(s.liveDataUnavailable).toBe(true);
    expect(s.errorMessage).toBe(s.dataIncomplete);
    expect(s.dataIncomplete).toMatch(/^DATA INCOMPLETE/);
  });
  test("one timeframe withheld: only that one is not scored; the others are exactly as before", () => {
    const s = render(use, { "15": marked("15", 2) });
    expect(s.entries[0].analysis.insufficient).toMatch(/^DATA INCOMPLETE/);
    expect(JSON.stringify(s.entries.slice(1))).toBe(JSON.stringify(clean.entries.slice(1)));
  });
  test("an older daily mark: exactly as before", () => {
    const s = render(use, DAILY_OLD);
    expect(JSON.stringify(s.entries)).toBe(JSON.stringify(clean.entries));
    expect([s.liveDataUnavailable, s.dataIncomplete, s.errorMessage]).toEqual([false, null, undefined]);
  });
  test("the AI-Shoot / Level Cross banner names the market and its reason (the other market keeps its own text)", () => {
    const reason = render(use, DAILY_IN_FORCE).dataIncomplete;
    expect(
      incompleteBanner(
        [
          { name: "Crude Oil", reason, unavailable: true },
          { name: "Natural Gas", reason: null, unavailable: true },
        ],
        "option chain unreachable.",
      ),
    ).toBe(`Crude Oil: ${reason} Natural Gas: option chain unreachable.`);
    expect(incompleteBanner([{ name: "Crude Oil", reason: null, unavailable: true }], "x")).toBeNull(); // the old banner text stays
  });
});

describe("Ai-Today (useTodayFocus)", () => {
  const use = () => useTodayFocus("CRUDEOIL");
  const clean = render(use);
  test("clean: timeframes are scored, no message", () => {
    expect(clean.analyses.filter(isScored).length).toBeGreaterThan(0);
    expect(clean.dataIncomplete).toBeNull();
  });
  test("daily withheld: no timeframe scored, and the page's reason is DATA INCOMPLETE", () => {
    const s = render(use, DAILY_IN_FORCE);
    nothingScored(s.analyses);
    expect(s.dataIncomplete).toMatch(/^DATA INCOMPLETE/);
    expect(s.daily).toEqual([]); // the daily picture is not drawn from withheld candles
  });
  test("one timeframe withheld: only that one is not scored; the others are exactly as before", () => {
    const s = render(use, { "10": marked("10", 0) });
    expect(s.analyses[1].insufficient).toMatch(/^DATA INCOMPLETE/);
    expect(JSON.stringify(s.analyses.filter((_, k) => k !== 1))).toBe(JSON.stringify(clean.analyses.filter((_, k) => k !== 1)));
  });
  test("an older daily mark: exactly as before", () => {
    const s = render(use, DAILY_OLD);
    expect(JSON.stringify(s.analyses)).toBe(JSON.stringify(clean.analyses));
    expect(s.dataIncomplete).toBeNull();
  });
});

describe("AI Own (useAiOwn)", () => {
  const use = () => useAiOwn("CRUDEOIL");
  const clean = render(use);
  test("clean: the 15-minute read is scored, no message", () => {
    expect(isScored(clean.analysis)).toBe(true);
    expect(clean.dataIncomplete).toBeNull();
    expect(clean.setup.waitingReason ?? "").not.toMatch(/DATA INCOMPLETE/);
  });
  test("daily withheld: nothing scored, no setup or side (so no call is tracked), the card says DATA INCOMPLETE", () => {
    const s = render(use, DAILY_IN_FORCE);
    nothingScored([s.analysis]);
    expect(s.setup).toMatchObject({ decision: "WAIT", optSide: null, direction: null, confidence: null });
    expect(s.setup.waitingReason).toMatch(/^DATA INCOMPLETE/);
    expect(s.liveDataUnavailable).toBe(true);
  });
  test("15-minute candles withheld: the same", () => {
    const s = render(use, { "15": marked("15", 0) });
    nothingScored([s.analysis]);
    expect(s.setup.waitingReason).toMatch(/^DATA INCOMPLETE/);
  });
  test("an older daily mark: exactly as before", () => {
    const s = render(use, DAILY_OLD);
    expect(JSON.stringify(s.analysis)).toBe(JSON.stringify(clean.analysis));
    expect(s.dataIncomplete).toBeNull();
  });
});
