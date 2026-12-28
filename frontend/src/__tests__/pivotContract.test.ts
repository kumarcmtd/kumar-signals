// The previous session's pivot / CPR on the pages, by contract and session (A + B together). The five page hooks are
// rendered offline with the replies already in the query cache, at a fixed clock (as in v31DataRules.test.ts):
//   AI-Test Pro (useTimeframeSuite), the multi-timeframe AI snapshot page (useKumarAISuite), Hit Score / AI-Shoot and
//   Level Cross (useHitScoreSuite), Ai-Today (useTodayFocus) and AI Own (useAiOwn).
//
// A timeframe's candles are read with the daily candles for the pivot only when both replies name the SAME reference
// futures contract, by its full trading symbol -- "NATURALGAS FUT 28 DEC 26", not "NATURALGAS" -- and the pivot is that
// contract's previous completed session: Thu 24 Dec on Mon 28 Dec (Fri 25 Dec an MCX holiday, then the weekend), not
// daily[length - 2]. The option chain's underlying is not the reference: on Mon 28 Dec 2026 (LIVE) the Natural Gas chain
// was on NATURALGAS FUT 25 JAN 27 while every candle reply named NATURALGAS FUT 28 DEC 26 -- that is not a mismatch.
// The December contract expires at Monday's close; the cases walk through the switch to January and back to normal.
// Made-up prices (OFFLINE) -- never results.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterAll, describe, expect, test, vi } from "vitest";
import type { Candle, OptionsAnalytics } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { centralPivotRange, pivotPoints } from "../utils/indicators";
import { PIVOT_WITHHELD } from "../utils/previousSession";
import type { TimeframeAnalysis } from "../utils/timeframeEngine";
import { useTimeframeSuite } from "../hooks/useTimeframeSuite";
import { useKumarAISuite } from "../hooks/useKumarAISuite";
import { useHitScoreSuite } from "../hooks/useHitScoreSuite";
import { useTodayFocus } from "../hooks/useTodayFocus";
import { useAiOwn } from "../hooks/useAiOwn";

const SYMBOL = "NATURALGAS";
const DEC = "NATURALGAS FUT 28 DEC 26";
const JAN = "NATURALGAS FUT 25 JAN 27";
const TFS = ["5", "10", "15", "30", "60", "240"] as const;

/** Trading days (no weekends, no Fri 25 Dec 2026 -- an MCX holiday), oldest first, ending on `last` (inclusive). */
function tradingDays(last: string, n: number): string[] {
  const out: string[] = [];
  for (let t = Date.parse(`${last}T00:00:00Z`); out.length < n; t -= 86_400_000) {
    const d = new Date(t).toISOString().slice(0, 10);
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6 && d !== "2026-12-25") out.unshift(d);
  }
  return out;
}
const SESSIONS = tradingDays("2026-12-29", 15); // ... Wed 23, Thu 24, Mon 28, Tue 29 Dec
/** One contract's one-minute bars, every session 09:00 to 23:55 IST (Natural Gas in US standard time). */
function series(base: number, seed0: number): Candle[] {
  let seed = seed0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = [];
  let p = base;
  let vel = 0;
  for (const d of SESSIONS) {
    const open = Date.parse(`${d}T09:00:00+05:30`);
    for (let m = 0; m < 895; m++) {
      const o = p;
      vel = 0.85 * vel + (rnd() - 0.5) * 0.4;
      p += vel;
      out.push({ date: new Date(open + m * 60_000).toISOString(), open: o, high: Math.max(o, p) + rnd() * 0.1, low: Math.min(o, p) - rnd() * 0.1, close: p, volume: 100 + Math.round(rnd() * 400), oi: 9000 });
    }
  }
  return out;
}
const istDay = (c: Candle) => new Date(Date.parse(c.date) + 5.5 * 3600_000).toISOString().slice(0, 10);
/** The daily candles the server relays: completed sessions up to `upTo`, each built from that contract's own minutes,
 *  after 45 older made-up sessions -- stamped at IST midnight. */
function dailyOf(minutes: Candle[], upTo: string): Candle[] {
  const older = tradingDays(SESSIONS[0], 46).slice(0, -1).map((d, i) => ({ date: `${d}T00:00:00+05:30`, open: minutes[0].open - 5 + i * 0.1, high: minutes[0].open + i * 0.1, low: minutes[0].open - 10 + i * 0.1, close: minutes[0].open - 4 + i * 0.1, volume: 1000, oi: 9000 }));
  const days = new Map<string, Candle[]>();
  for (const c of minutes) if (istDay(c) <= upTo) days.set(istDay(c), [...(days.get(istDay(c)) ?? []), c]);
  const mine = [...days.entries()].map(([d, cs]) => ({ date: `${d}T00:00:00+05:30`, open: cs[0].open, high: Math.max(...cs.map((c) => c.high)), low: Math.min(...cs.map((c) => c.low)), close: cs[cs.length - 1].close, volume: 1000, oi: 9000 }));
  return [...older, ...mine];
}
const DEC_MIN = series(320, 7);
const JAN_MIN = series(340, 11); // a different contract: different prices
const upTo = (minutes: Candle[], at: string) => minutes.filter((c) => Date.parse(c.date) + 60_000 <= Date.parse(at));
const barsOf = (minutes: Candle[]) => Object.fromEntries(TFS.map((tf) => [tf, resampleCandles(minutes, Number(tf))])) as Record<string, Candle[]>;
const dayOf = (daily: Candle[], d: string) => daily.find((c) => c.date.startsWith(d))!;

const MON_1340 = "2026-12-28T13:40:00+05:30";
const MON_CLOSE = "2026-12-28T23:55:00+05:30";
const TUE_1340 = "2026-12-29T13:40:00+05:30";
const DEC_DAILY = dailyOf(DEC_MIN, "2026-12-24"); // during and after Monday's session (no candle for 28 Dec yet)
const JAN_DAILY = dailyOf(JAN_MIN, "2026-12-24");
const JAN_DAILY_TUE = dailyOf(JAN_MIN, "2026-12-28"); // Tuesday: Monday's session is complete
const DEC_MON = barsOf(upTo(DEC_MIN, MON_1340));
const JAN_MON_CLOSE = barsOf(upTo(JAN_MIN, MON_CLOSE));
const JAN_TUE = barsOf(upTo(JAN_MIN, TUE_1340));

const reply = (tf: string, candles: Candle[], contract: string) => ({ tradingSymbol: contract, timeframe: tf, candles });
const leg = (ltp: number) => ({ ltp, oi: 1000, iv: 30, volume: 500, change: 0, changePercent: 0, bid: null, ask: null, delta: 0.5, gamma: 0, theta: 0, vega: 0 });
/** The option chain as relayed on Mon 28 Dec: its underlying is the JANUARY contract, options expiry 21 Jan 2027. */
const CHAIN = { symbol: SYMBOL, tradingSymbol: JAN, expiry: "2027-01-21", spot: 320, atmStrike: 320, pcr: 1, bias: "neutral", support: null, resistance: null, maxPain: null, rows: [{ strike: 320, call: leg(12), put: leg(11) }] } as unknown as OptionsAnalytics;

const requests: string[] = [];
vi.stubGlobal("fetch", (u: unknown) => {
  requests.push(String(u));
  throw new Error("no network in this test");
});
afterAll(() => expect(requests).toEqual([])); // nothing was requested

type Case = { at: string; replies: Record<string, unknown> };
/** Every intraday timeframe on `bars` for `contract`, the daily reply as given. */
const allOn = (at: string, bars: Record<string, Candle[]>, contract: string, daily: Candle[], dailyContract: string): Case => ({
  at,
  replies: { ...Object.fromEntries(TFS.map((tf) => [tf, reply(tf, bars[tf], contract)])), "1D": reply("1D", daily, dailyContract) },
});
function render<T>(use: () => T, c: Case): T {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.parse(c.at) + 60_000);
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, retryOnMount: false } } });
  for (const [tf, r] of Object.entries(c.replies)) qc.setQueryData(["candles", SYMBOL, tf], r);
  qc.setQueryData(["options-analytics", SYMBOL, ""], CHAIN);
  qc.setQueryData(["signal", SYMBOL], { symbol: SYMBOL, expiry: "2027-01-21" });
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

const HOOKS: [string, (c: Case) => TimeframeAnalysis[]][] = [
  ["AI-Test Pro (useTimeframeSuite)", (c) => render(() => useTimeframeSuite(SYMBOL, null), c).analyses],
  ["the multi-timeframe AI snapshot page (useKumarAISuite)", (c) => render(() => useKumarAISuite(SYMBOL, null), c).snapshots.map((s) => s.analysis)],
  ["Hit Score / AI-Shoot and Level Cross (useHitScoreSuite)", (c) => render(() => useHitScoreSuite(SYMBOL, null), c).entries.map((e) => e.analysis)],
  ["Ai-Today (useTodayFocus)", (c) => render(() => useTodayFocus(SYMBOL), c).analyses],
  ["AI Own (useAiOwn)", (c) => [render(() => useAiOwn(SYMBOL), c).analysis]],
];

const cprNote = (c: Candle) => {
  const p = pivotPoints(c);
  const cpr = centralPivotRange(c);
  return `CPR ${cpr.bc.toFixed(1)}–${cpr.tc.toFixed(1)}, Pivot ${p.pivot.toFixed(1)}`;
};
/** The pivot notes of a read: the CPR / pivot note, or the withheld note. */
const pivotNotes = (a: TimeframeAnalysis) => (a.categories?.supportResistance.notes ?? []).filter((n) => n.startsWith("CPR ") || n === PIVOT_WITHHELD);
const scored = (a: TimeframeAnalysis) => a.insufficient === null;
/** Every timeframe is scored and its pivot is `day`'s -- nothing withheld. */
function allPivotsFrom(analyses: TimeframeAnalysis[], day: Candle) {
  expect(analyses.length).toBeGreaterThan(0);
  for (const a of analyses) {
    expect(scored(a)).toBe(true);
    expect(pivotNotes(a)).toEqual([cprNote(day)]);
  }
}
/** Nothing scored and no pivot anywhere; each read gives `reason`. */
function noPivotAnywhere(analyses: TimeframeAnalysis[], reason: RegExp) {
  expect(analyses.length).toBeGreaterThan(0);
  for (const a of analyses) {
    expect(a.insufficient).toMatch(reason);
    expect(a).toMatchObject({ overallScore: null, decision: "WAIT", optSide: null });
    expect(pivotNotes(a)).toEqual([]);
  }
}

const DEC24 = dayOf(DEC_DAILY, "2026-12-24");
const DEC23 = dayOf(DEC_DAILY, "2026-12-23");
const JAN24 = dayOf(JAN_DAILY, "2026-12-24");
const JAN28 = dayOf(JAN_DAILY_TUE, "2026-12-28");

test("the fixture's pivots really differ: December's 24 Dec, December's 23 Dec, January's 24 Dec and January's 28 Dec", () => {
  expect(new Set([cprNote(DEC24), cprNote(DEC23), cprNote(JAN24), cprNote(JAN28)]).size).toBe(4);
  expect(CHAIN.tradingSymbol).not.toBe(DEC);
});

describe.each(HOOKS)("%s", (_name, read) => {
  const MON = allOn(MON_1340, DEC_MON, DEC, DEC_DAILY, DEC);
  const clean = read(MON);

  test("Mon 28 Dec, every reply on the December contract, the option chain on January: scored, and every pivot is December's Thu 24 Dec -- not Wed 23 Dec", () => {
    allPivotsFrom(clean, DEC24);
    for (const a of clean) expect(pivotNotes(a)).not.toContain(cprNote(DEC23));
  });

  test("part-way through the switch (the 60- and 240-minute replies already on January): those are held, naming both contracts, with no pivot; the rest keep December's 24 Dec pivot", () => {
    const c = { ...MON, replies: { ...MON.replies, "60": reply("60", JAN_MON_CLOSE["60"], JAN), "240": reply("240", JAN_MON_CLOSE["240"], JAN) } };
    read(c).forEach((a, i) => {
      if (a.tf === "60" || a.tf === "240") {
        expect(a.insufficient).toMatch(new RegExp(`^DATA INCOMPLETE — these candles are for ${JAN} but the daily candles are for ${DEC}`));
        expect(pivotNotes(a)).toEqual([]);
      } else {
        expect(JSON.stringify(a)).toBe(JSON.stringify(clean[i]));
      }
    });
  });

  test("at the switch (Monday's close): intraday already January, the daily copy still December's -- nothing scored and no pivot anywhere; the reason names both contracts", () => {
    noPivotAnywhere(read(allOn(MON_CLOSE, JAN_MON_CLOSE, JAN, DEC_DAILY, DEC)), new RegExp(`^DATA INCOMPLETE — the daily candles are for ${DEC} but the intraday candles are for ${JAN}`));
  });

  test("the same market with another expiry is another contract: December's daily candles with January's candles are never read together, whichever came first", () => {
    noPivotAnywhere(read(allOn(MON_1340, DEC_MON, DEC, JAN_DAILY, JAN)), new RegExp(`^DATA INCOMPLETE — the daily candles are for ${JAN} but the intraday candles are for ${DEC}`));
  });

  test("recovery: once the January daily candles arrive, everything is scored again and every pivot is January's Thu 24 Dec -- never December's", () => {
    const r = read(allOn(MON_CLOSE, JAN_MON_CLOSE, JAN, JAN_DAILY, JAN));
    allPivotsFrom(r, JAN24);
    for (const a of r) expect(pivotNotes(a)).not.toContain(cprNote(DEC24));
  });

  test("Tue 29 Dec on January, Monday's daily candle published: the pivot is January's Mon 28 Dec", () => {
    allPivotsFrom(read(allOn(TUE_1340, JAN_TUE, JAN, JAN_DAILY_TUE, JAN)), JAN28);
  });

  test("Tue 29 Dec, the January daily copy still ending Thu 24 Dec: stale -- nothing scored, no pivot", () => {
    noPivotAnywhere(read(allOn(TUE_1340, JAN_TUE, JAN, JAN_DAILY, JAN)), /^DATA INCOMPLETE — the newest daily candle is for 24 Dec 2026, but the latest completed trading session is 28 Dec 2026/);
  });

  test("one timeframe's history lacks the previous session (the 60-minute candles miss 24 Dec): only its pivot is withheld -- its first S/R note says Pivot/CPR WITHHELD -- the rest keep the 24 Dec pivot", () => {
    const gap = DEC_MON["60"].filter((c) => istDay(c) !== "2026-12-24");
    const r = read({ ...MON, replies: { ...MON.replies, "60": reply("60", gap, DEC) } });
    r.forEach((a, i) => {
      if (a.tf === "60") {
        expect(scored(a)).toBe(true);
        expect(pivotNotes(a)).toEqual([PIVOT_WITHHELD]);
        expect(a.categories!.supportResistance.notes[0]).toBe(PIVOT_WITHHELD);
      } else {
        expect(JSON.stringify(a)).toBe(JSON.stringify(clean[i])); // AI Own reads only the 15-minute candles
      }
    });
  });
});
