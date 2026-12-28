// v3.1 -- each page hook under every daily-candle and option-chain condition the owner listed. The hooks are rendered
// once with the replies already in the query cache (no request is made), exactly as their pages receive them:
//   AI-Test Pro (useTimeframeSuite), the multi-timeframe AI snapshot page (useKumarAISuite), Hit Score / AI-Shoot and
//   Level Cross (useHitScoreSuite), Ai-Today (useTodayFocus) and AI Own (useAiOwn).
// While the daily candles are not usable, nothing may be scored on any of them: no score, confidence, Hit Score,
// direction, paper call or daily picture. Without a live option chain, a SELL / STRONG SELL waits ("Option chain
// unavailable — OI check not completed") and no premium is projected or tracked; nothing else changes. Made-up prices
// (OFFLINE) -- never results.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterAll, describe, expect, test, vi } from "vitest";
import type { Candle, OptionsAnalytics, RowCheck } from "../types";
import { resampleCandles } from "../utils/candleResample";
import type { TimeframeAnalysis } from "../utils/timeframeEngine";
import { CHAIN_UNAVAILABLE } from "../utils/dailyUsable";
import { advanceTradeLog, liveLtpFor } from "../utils/tradeLogCore";
import { projectPremium } from "../components/aiTest/kit";
import { projectCall } from "../hooks/useTodayFocus";
import { useTimeframeSuite } from "../hooks/useTimeframeSuite";
import { useKumarAISuite } from "../hooks/useKumarAISuite";
import { useHitScoreSuite } from "../hooks/useHitScoreSuite";
import { useTodayFocus } from "../hooks/useTodayFocus";
import { useAiOwn } from "../hooks/useAiOwn";

const SYMBOL = "CRUDEOIL";
const REF = "CRUDEOIL FUT 19 JAN 27";
const NEXT = "CRUDEOIL FUT 17 FEB 27";
/** Trading days (no weekends, no listed MCX holidays), oldest first, ending on `last` (inclusive). */
function tradingDays(last: string, n: number, holidays: string[] = []): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${last}T00:00:00Z`); out.length < n; t -= 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && !holidays.includes(d)) out.unshift(d);
  }
  return out;
}
/** One-minute bars, 09:00 IST onwards, over the given sessions, the last one cut at `endMs`. */
function minutesOver(days: string[], endMs: number): Candle[] {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = [];
  let p = 6000;
  let vel = 0;
  for (const d of days) {
    const open = Date.parse(`${d}T09:00:00+05:30`);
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
const TFS = ["5", "10", "15", "30", "60", "240"] as const;
interface World {
  bars: Record<string, Candle[]>;
  daily: Candle[];
  spot: number;
}
function world(lastSession: string, endMs: number, holidays: string[] = []): World {
  const sessions = tradingDays(lastSession, 14, holidays);
  const minutes = minutesOver(sessions, endMs);
  const bars: Record<string, Candle[]> = Object.fromEntries(TFS.map((tf) => [tf, resampleCandles(minutes, Number(tf))]));
  // The daily reply during a session ends on the session before it (the server sends no candle for today).
  const daily = tradingDays(sessions[sessions.length - 2], 60, holidays).map((d, i) => ({ date: `${d}T00:00:00+05:30`, open: 5900 + i, high: 5950 + i, low: 5850 + i, close: 5910 + i, volume: 1000, oi: 9000 }));
  return { bars, daily, spot: minutes[minutes.length - 1].close };
}
// Tuesday 22 Dec 2026, 13:40 IST (sessions to Mon 21 Dec complete).
const TUE = world("2026-12-22", Date.parse("2026-12-22T13:40:00+05:30"));
// Monday 28 Dec 2026, 13:40 IST: Fri 25 Dec was an MCX holiday, then the weekend -- the previous session is Thu 24 Dec.
const MON = world("2026-12-28", Date.parse("2026-12-28T13:40:00+05:30"), ["2026-12-25"]);

const leg = (ltp: number) => ({ ltp, oi: 1000, iv: 30, volume: 500, change: 0, changePercent: 0, bid: null, ask: null, delta: 0.5, gamma: 0, theta: 0, vega: 0 });
const chainFor = (w: World, bias: "bullish" | "bearish" | "neutral" = "neutral"): OptionsAnalytics => {
  const atm = Math.round(w.spot / 50) * 50;
  return { symbol: SYMBOL, tradingSymbol: REF, expiry: "2027-01-14", spot: w.spot, atmStrike: atm, pcr: 1, bias, support: null, resistance: null, maxPain: null, rows: [{ strike: atm, call: leg(120), put: leg(110) }] } as unknown as OptionsAnalytics;
};
const reply = (tf: string, candles: Candle[], contract = REF) => ({ tradingSymbol: contract, timeframe: tf, candles });
const mark = (t: number): RowCheck => ({ missing: 1, invalid: 0, repeated: 0, first: t, last: t });
const markedNewest = (tf: string, candles: Candle[], back = 0) => reply(tf, candles.map((c, j) => (j === candles.length - 1 - back ? { ...c, rowCheck: mark(Date.parse(c.date) + 60_000) } : c)));

type State = { data?: unknown; status?: "error" | "pending" | "success" };
type Setup = { candles?: Record<string, State>; chain?: State; signal?: State; w?: World; retryOnMount?: boolean };
const requests: string[] = [];
vi.stubGlobal("fetch", (u: unknown) => {
  requests.push(String(u));
  throw new Error("no network in this test");
});
afterAll(() => expect(requests).toEqual([]));

/** Renders `use` once with every reply in the cache; `setup` replaces some (data and/or request status). */
function render<T>(use: () => T, setup: Setup = {}): T {
  const w = setup.w ?? TUE;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(w === MON ? "2026-12-28T13:41:00+05:30" : "2026-12-22T13:41:00+05:30"));
  // React Query retries a failed query that has no data when a page mounts, and reports it as loading meanwhile; with
  // retryOnMount off the cache shows the state the page is in once that retry has failed too (status "error").
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: setup.retryOnMount ?? false } } });
  const put = (key: unknown[], st: State | undefined, dflt: unknown) => {
    const s = st ?? { data: dflt };
    if (s.status === "pending" || (s.status === "error" && s.data === undefined)) {
      qc.getQueryCache().build(qc, { queryKey: key }).setState({ status: s.status, data: undefined, error: s.status === "error" ? new Error("Failed to fetch") : null, fetchStatus: "idle" });
      return;
    }
    qc.setQueryData(key, s.data);
    if (s.status === "error") qc.getQueryCache().find({ queryKey: key })!.setState({ status: "error", error: new Error("Failed to fetch"), fetchStatus: "idle" });
  };
  for (const tf of TFS) put(["candles", SYMBOL, tf], setup.candles?.[tf], reply(tf, w.bars[tf]));
  put(["candles", SYMBOL, "1D"], setup.candles?.["1D"], reply("1D", w.daily));
  put(["options-analytics", SYMBOL, ""], setup.chain, chainFor(w));
  put(["signal", SYMBOL], setup.signal, { symbol: SYMBOL, expiry: "2027-01-14" });
  let out: T | null = null;
  const Probe = () => {
    out = use();
    return null;
  };
  try {
    renderToStaticMarkup(createElement(MemoryRouter, null, createElement(QueryClientProvider, { client: qc }, createElement(Probe))));
  } finally {
    vi.useRealTimers();
  }
  return out!;
}

// ---- the five hooks, read the same way -------------------------------------------------------------------------------
interface Read {
  analyses: TimeframeAnalysis[];
  reason: string | null | undefined;
  unavailable: boolean;
  /** Every premium the page would project (and open a paper call at) from what the hook gives it. */
  projections: unknown[];
  extra?: Record<string, unknown>;
}
const HOOKS: [string, (s?: Setup) => Read][] = [
  ["AI-Test Pro (useTimeframeSuite)", (s) => {
    const r = render(() => useTimeframeSuite(SYMBOL, null), s);
    return { analyses: r.analyses, reason: r.errorMessage, unavailable: r.liveDataUnavailable, projections: r.analyses.map((a) => projectPremium(a, r.liveOptions)), extra: { dataIncomplete: r.dataIncomplete } };
  }],
  ["the multi-timeframe AI snapshot page (useKumarAISuite)", (s) => {
    const r = render(() => useKumarAISuite(SYMBOL, null), s);
    return { analyses: r.snapshots.map((x) => x.analysis), reason: r.errorMessage, unavailable: r.liveDataUnavailable, projections: r.snapshots.map((x) => projectPremium(x.analysis, r.options)), extra: { ema20: r.snapshots.map((x) => x.ema20), rsi14: r.snapshots.map((x) => x.rsi14) } };
  }],
  ["Hit Score / AI-Shoot and Level Cross (useHitScoreSuite)", (s) => {
    const r = render(() => useHitScoreSuite(SYMBOL, null), s);
    return { analyses: r.entries.map((e) => e.analysis), reason: r.errorMessage, unavailable: r.liveDataUnavailable, projections: r.entries.map((e) => projectPremium(e.analysis, r.options)), extra: { candles: r.entries.map((e) => e.candles.length) } };
  }],
  ["Ai-Today (useTodayFocus)", (s) => {
    const r = render(() => useTodayFocus(SYMBOL), s);
    return { analyses: r.analyses, reason: r.dataIncomplete, unavailable: r.dataIncomplete !== null, projections: r.analyses.map((a) => projectCall(a, r.options)), extra: { dailyPicture: r.daily.length } };
  }],
  ["AI Own (useAiOwn)", (s) => {
    const r = render(() => useAiOwn(SYMBOL), s);
    return { analyses: [r.analysis], reason: r.dataIncomplete, unavailable: r.liveDataUnavailable, projections: [r.setup.optSide ? r.analysis.underlyingEntry : null], extra: { setup: { decision: r.setup.decision, optSide: r.setup.optSide, direction: r.setup.direction, confidence: r.setup.confidence, waitingReason: r.setup.waitingReason } } };
  }],
];
const scored = (a: TimeframeAnalysis) => a.insufficient === null;
/** No score, confidence, Hit Score, direction, entry or paper call -- and no trade-log entry can open from it. */
function nothingScored(r: Read, reason: RegExp) {
  expect(r.analyses.length).toBeGreaterThan(0);
  for (const a of r.analyses) {
    expect(a.insufficient).toMatch(reason);
    expect(a).toMatchObject({ overallScore: null, hitProbability: null, decision: "WAIT", optSide: null, underlyingEntry: null, underlyingStop: null, underlyingTargets: null });
    expect(advanceTradeLog([], { decision: a.decision, insufficient: a.insufficient, optSide: a.optSide, proj: null, liveLtpForOpen: null }, Date.now())).toEqual([]);
  }
  for (const p of r.projections) expect(p).toBeNull();
  expect(r.reason).toMatch(reason);
  expect(r.unavailable).toBe(true);
}

// ---- 1. the daily candles ---------------------------------------------------------------------------------------------
const D = (st: State): Setup => ({ candles: { "1D": st } });
const DAILY_CASES: [string, Setup, RegExp][] = [
  ["withheld by the excluded-row rule (a mark in force on the newest daily candle)", D({ data: markedNewest("1D", TUE.daily) }), /^DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row/],
  ["request failure with no data", D({ status: "error" }), /^DATA INCOMPLETE — the latest daily-candle request failed/],
  ["request failure with the earlier (still current) copy kept", D({ status: "error", data: reply("1D", TUE.daily) }), /^DATA INCOMPLETE — the latest daily-candle request failed, and the earlier copy is not used/],
  ["still loading", D({ status: "pending" }), /^DATA INCOMPLETE — the daily candles are still loading/],
  ["empty list", D({ data: reply("1D", []) }), /^DATA INCOMPLETE — the daily reply has no candles/],
  ["the server's no-data reply (HTTP 200 {error})", D({ data: { error: "Not enough historical data yet" } }), /^DATA INCOMPLETE — the server sent no daily candles/],
  ["one candle only", D({ data: reply("1D", TUE.daily.slice(-1)) }), /^DATA INCOMPLETE — fewer than 2 daily candles/],
  ["stale: newest daily candle Fri 18 Dec while the latest completed session is Mon 21 Dec", D({ data: reply("1D", TUE.daily.slice(0, -1)) }), /^DATA INCOMPLETE — the newest daily candle is for 18 Dec 2026, but the latest completed trading session is 21 Dec 2026/],
  ["contract change: daily for the next contract, intraday for the current one", D({ data: reply("1D", TUE.daily, NEXT) }), new RegExp(`^DATA INCOMPLETE — the daily candles are for ${NEXT} but the intraday candles are for ${REF}`)],
];

describe.each(HOOKS)("%s", (_name, read) => {
  const clean = read();
  test("clean: scored, no message", () => {
    expect(clean.analyses.filter(scored).length).toBeGreaterThan(0);
    expect(clean.reason ?? null).toBeNull();
    expect(clean.unavailable).toBe(false);
  });
  test.each(DAILY_CASES)("daily candles -- %s: nothing scored, DATA INCOMPLETE", (_c, setup, reason) => {
    const r = read(setup);
    nothingScored(r, reason);
    if (r.extra && "dailyPicture" in r.extra) expect(r.extra.dailyPicture).toBe(0); // Ai-Today: no daily picture
    if (r.extra && "setup" in r.extra) expect(r.extra.setup).toMatchObject({ decision: "WAIT", optSide: null, direction: null, confidence: null, waitingReason: expect.stringMatching(reason) });
    if (r.extra && "ema20" in r.extra) expect(new Set([...(r.extra.ema20 as unknown[]), ...(r.extra.rsi14 as unknown[])])).toEqual(new Set([null]));
    if (r.extra && "candles" in r.extra) expect(new Set(r.extra.candles as number[])).toEqual(new Set([0]));
  });
  test("request failure with no data, while the page's mount-time retry is running: also nothing scored", () => {
    nothingScored(read({ ...D({ status: "error" }), retryOnMount: true }), /^DATA INCOMPLETE — the daily candles are still loading/);
  });
  test("recovery: the next successful refresh gives exactly the clean result again", () => {
    const failedThenOk = read(D({ status: "success", data: reply("1D", TUE.daily) }));
    expect(JSON.stringify(failedThenOk)).toBe(JSON.stringify(clean));
  });
  test("weekend + MCX holiday: on Mon 28 Dec the daily candles ending Thu 24 Dec are the right previous session -- scored", () => {
    const r = read({ w: MON });
    expect(r.analyses.filter(scored).length).toBeGreaterThan(0);
    expect(r.reason ?? null).toBeNull();
  });
  test("weekend + MCX holiday: on Mon 28 Dec a daily copy ending Wed 23 Dec is stale -- nothing scored", () => {
    nothingScored(read({ w: MON, candles: { "1D": { data: reply("1D", MON.daily.slice(0, -1)) } } }), /^DATA INCOMPLETE — the newest daily candle is for 23 Dec 2026, but the latest completed trading session is 24 Dec 2026/);
  });
  test("contract change on one intraday timeframe only: that one is held, the daily candles are still used", () => {
    // The first timeframe in each hook's list is its session evidence; change a later one (the 60-minute candles where
    // the hook reads them, else its last timeframe).
    const r = read({ candles: { "60": { data: reply("60", TUE.bars["60"], NEXT) }, "240": { data: reply("240", TUE.bars["240"], NEXT) } } });
    r.analyses.forEach((a, i) => {
      if (a.tf === "60" || a.tf === "240") {
        expect(a.insufficient).toMatch(/^DATA INCOMPLETE — these candles are for CRUDEOIL FUT 17 FEB 27 but the daily candles are for CRUDEOIL FUT 19 JAN 27/);
        expect(a).toMatchObject({ overallScore: null, decision: "WAIT", optSide: null });
      } else {
        expect(JSON.stringify(a)).toBe(JSON.stringify(clean.analyses[i])); // the daily candles are still used for the rest
      }
    });
  });
});

// ---- 2. the option chain (AI-Test Pro and the pages that share its rule) -----------------------------------------------
const C = (st: State): Setup => ({ chain: st });
const CHAIN_CASES: [string, Setup, RegExp][] = [
  ["chain request timed out / failed, nothing kept", C({ status: "error" }), /the latest option-chain request failed/],
  ["refresh failed, the earlier chain kept", C({ status: "error", data: chainFor(TUE) }), /the latest option-chain request failed; the earlier copy is not used as live data/],
  ["HTTP 200 {error} reply", C({ data: { error: "Option chain unavailable" } }), /the server sent no option chain \(Option chain unavailable\)/],
  ["rows missing", C({ data: { ...chainFor(TUE), rows: undefined } }), /could not be read/],
  ["rows malformed", C({ data: { ...chainFor(TUE), rows: [{ strike: "x", call: null }] } }), /could not be read/],
];
const isSell = (a: TimeframeAnalysis) => a.decision === "SELL" || a.decision === "STRONG SELL";

describe("AI-Test Pro: the option chain is used only while live (input-specific)", () => {
  const suite = (s?: Setup) => render(() => useTimeframeSuite(SYMBOL, null), s);
  const clean = suite();
  test("the clean fixture really has SELL calls (so the cases below test the SELL side) and projects them", () => {
    expect(clean.analyses.some(isSell)).toBe(true);
    expect(clean.analyses.filter(isSell).every((a) => projectPremium(a, clean.liveOptions) !== null)).toBe(true);
  });
  test.each(CHAIN_CASES)("%s: every SELL / STRONG SELL waits with the reason; nothing else changes; no projection, no paper call, no crash", (_c, setup, issue) => {
    const s = suite(setup);
    expect(s.liveOptions).toBeUndefined();
    expect(s.errorMessage).toMatch(new RegExp(`^${CHAIN_UNAVAILABLE} \\(`));
    expect(s.errorMessage).toMatch(issue);
    expect(s.liveDataUnavailable).toBe(true);
    s.analyses.forEach((a, i) => {
      const before = clean.analyses[i];
      expect(a.overallScore).toBe(before.overallScore); // what does not read the chain is unchanged
      expect(a.insufficient).toBe(before.insufficient);
      if (isSell(before)) {
        expect(a.decision).toBe("WAIT");
        expect(a.vetoes).toContain(CHAIN_UNAVAILABLE);
        expect(a.optSide).toBeNull();
      } else {
        expect(a.decision).toBe(before.decision);
      }
      expect(projectPremium(a, s.liveOptions)).toBeNull();
      expect(advanceTradeLog([], { decision: a.decision, insufficient: a.insufficient, optSide: a.optSide, proj: projectPremium(a, s.liveOptions), liveLtpForOpen: null }, Date.now())).toEqual([]);
    });
    // The raw reply the server sent is still exposed to the other pages; reading it never crashes.
    expect(() => liveLtpFor(s.options, 6000, "CE")).not.toThrow();
    expect(liveLtpFor(s.liveOptions, 6000, "CE")).toBeNull();
  });
  test("an open paper call is not moved by a stale chain (no live premium while the chain is not live)", () => {
    const s = suite(C({ status: "error", data: chainFor(TUE) }));
    const atm = chainFor(TUE).atmStrike!;
    expect(liveLtpFor(s.options, atm, "PE")).toBe(110); // the kept copy still holds a premium...
    expect(liveLtpFor(s.liveOptions, atm, "PE")).toBeNull(); // ...but it is not live, so the trade log waits
  });
  test("one timeframe withheld: only it stops; the others keep their OI veto (bullish chain) and projections (neutral chain)", () => {
    const withheld = { candles: { "60": { data: markedNewest("60", TUE.bars["60"], 1) } } };
    const bull = suite({ ...withheld, chain: { data: chainFor(TUE, "bullish") } });
    const bullClean = suite({ chain: { data: chainFor(TUE, "bullish") } });
    bull.analyses.forEach((a, i) => {
      if (TFS_SUITE[i] === "60") return expect(a.insufficient).toMatch(/^DATA INCOMPLETE/);
      expect(JSON.stringify(a)).toBe(JSON.stringify(bullClean.analyses[i]));
    });
    expect(bullClean.analyses.some((a) => a.vetoes.includes("Chain shows heavy put writing (bullish OI bias)"))).toBe(true);
    const neutral = suite(withheld);
    neutral.analyses.forEach((a, i) => {
      if (TFS_SUITE[i] === "60") return expect(projectPremium(a, neutral.liveOptions)).toBeNull();
      expect(projectPremium(a, neutral.liveOptions)).toEqual(projectPremium(clean.analyses[i], clean.liveOptions));
    });
  });
  test("a signal-card failure gates nothing: analyses and projections exactly as clean, no box", () => {
    for (const signal of [{ status: "error" as const }, { data: { error: "Signal unavailable" } }]) {
      const s = suite({ signal });
      expect(JSON.stringify(s.analyses)).toBe(JSON.stringify(clean.analyses));
      expect(s.liveOptions).toBe(s.options);
      expect([s.liveDataUnavailable, s.errorMessage]).toEqual([false, undefined]);
    }
  });
  test("the daily candles not usable: every timeframe stops, even with a live chain", () => {
    const s = suite(D({ status: "error", data: reply("1D", TUE.daily) }));
    expect(s.analyses.every((a) => /^DATA INCOMPLETE/.test(a.insufficient ?? ""))).toBe(true);
    expect(s.dataIncomplete).toMatch(/^DATA INCOMPLETE/);
  });
  test("a projection uses the chain's own CE/PE premium, never the futures price", () => {
    const sell = clean.analyses.find(isSell)!;
    const p = projectPremium(sell, clean.liveOptions)!;
    expect(p.entry).toBe(110); // the PE leg's premium
    expect(p.entry).not.toBe(sell.underlyingEntry);
  });
});
const TFS_SUITE = ["15", "30", "60", "240"];

// The same market mirrored (every price p -> 12000 - p), so the calls are on the BUY side: a BUY never reads the chain.
const mirror = (c: Candle): Candle => ({ ...c, open: 12000 - c.open, close: 12000 - c.close, high: 12000 - c.low, low: 12000 - c.high });
const UP: World = { bars: Object.fromEntries(Object.entries(TUE.bars).map(([tf, l]) => [tf, l.map(mirror)])), daily: TUE.daily, spot: 12000 - TUE.spot };
const isBuy = (a: TimeframeAnalysis) => a.decision === "BUY" || a.decision === "STRONG BUY" || a.decision === "WATCH BUY";
describe("BUY side: calculations that do not read the chain are not disabled", () => {
  const suite = (s?: Setup) => render(() => useTimeframeSuite(SYMBOL, null), { w: UP, chain: { data: chainFor(UP) }, ...s });
  const clean = suite();
  test("the mirrored fixture really has BUY calls", () => {
    expect(clean.analyses.some(isBuy)).toBe(true);
  });
  test.each(CHAIN_CASES.map(([n, setup]) => [n, setup] as const))("%s: every BUY decision is exactly as with a live chain; only its premium projection is withheld", (_c, setup) => {
    const s = suite({ chain: setup.chain });
    s.analyses.forEach((a, i) => {
      expect(JSON.stringify(a)).toBe(JSON.stringify(clean.analyses[i])); // nothing a BUY reads comes from the chain
      expect(projectPremium(a, s.liveOptions)).toBeNull(); // but no premium, entry, target or stop without a live chain
    });
    expect(clean.analyses.filter(isBuy).every((a) => projectPremium(a, clean.liveOptions) !== null)).toBe(true);
  });
});

describe("the four daily pages share the SELL-side rule", () => {
  test.each(HOOKS.slice(1))("%s: with the chain's refresh failed, no SELL / STRONG SELL and no projection", (_n, read) => {
    const r = read(C({ status: "error", data: chainFor(TUE) }));
    for (const a of r.analyses) expect(isSell(a)).toBe(false);
    for (const p of r.projections) expect(p).toBeNull();
    expect(r.analyses.some((a) => a.vetoes.includes(CHAIN_UNAVAILABLE)) || r.analyses.every((a) => a.decision === "WAIT")).toBe(true);
  });
});
