// Excluded Upstox rows on the page (Decision 2, variant b, revised): the shared rule, AI-Happy's own counting,
// AI-BEST's stricter rule in all three of its views and its paper outcomes, and the page-wide banner.
// Made-up prices throughout -- never results.
import { describe, expect, test } from "vitest";
import type { Candle, OptionsAnalytics, RowCheck } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { addRowCheck, candleQuality, describeRows, gateBars, gateReply, incompleteOf, isIncomplete, qualitySince, recentBars, tfMinutesOf } from "../utils/candleQuality";
import { candleHealth } from "../utils/strategy/guards";
import { HIGHER_TF, higherBars } from "../utils/strategy/live";
import { describeWhen, incompleteText } from "../utils/candleQuality";
import { b76 } from "../utils/strategy/black76";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import { DEFAULT_SETTINGS, EMPTY_DAY } from "../utils/aiBest/risk";
import { excludedSpans, resolveSignal, type BestSignal } from "../utils/aiBest/history";
import { resolveV2 } from "../utils/aiBestV2/historyV2";
import { bestEngine } from "../utils/aiBest/engine";
import { bestV2 } from "../utils/aiBestV2/engineV2";
import { bestDataQuality, EXCLUDED_ROWS_LABEL, reliability } from "../utils/aiBestV2/reliability";
import { buildRadar } from "../utils/aiBestRadar/radar";
import { feedNotes } from "../utils/candleFeeds";

const IST = 5.5 * 3600_000;
const ist = (s: string) => Date.parse(`${s}+05:30`);
const mark = (t: number, kind: "missing" | "invalid" | "repeated" = "missing", n = 1): RowCheck => ({ missing: 0, invalid: 0, repeated: 0, [kind]: n, first: t, last: t });
const withMark = <C extends Candle>(c: C, rc: RowCheck): C => ({ ...c, rowCheck: rc });
function flat(n: number, startMs: number, tf: number): Candle[] {
  return Array.from({ length: n }, (_, i) => ({ date: new Date(startMs + i * tf * 60_000).toISOString(), open: 100, high: 101, low: 99, close: 100, volume: 10, oi: 1 }));
}

// ---- The shared rule -----------------------------------------------------------------------------------------------

describe("the shared rule: a mark on the bars of the last 2 hours of trading (counted in bars)", () => {
  test("bars per timeframe", () => {
    expect([1, 5, 15, 30, 60, 120, 240, 1440].map(recentBars)).toEqual([121, 25, 9, 5, 3, 2, 2, 2]);
    expect([tfMinutesOf("1D"), tfMinutesOf("15"), tfMinutesOf(30), tfMinutesOf("240")]).toEqual([1440, 15, 30, 240]);
  });
  test("the boundary bar is in force; one bar older is counted but not in force -- for every timeframe", () => {
    for (const tf of ["1", "5", "15", "30", "60", "240", "1D"]) {
      const bars = flat(200, ist("2026-12-01T09:00:00"), 1);
      const k = 200 - recentBars(tfMinutesOf(tf));
      const at = (i: number) => bars.map((b, j) => (j === i ? withMark(b, mark(Date.parse(b.date))) : b));
      expect(candleQuality(at(k), tf), tf).toMatchObject({ inForce: true, bars: 1, rows: 1, missing: 1 });
      expect(candleQuality(at(k - 1), tf), tf).toMatchObject({ inForce: false, bars: 1, rows: 1 });
      expect(gateBars(at(k), tf)).toEqual({ error: expect.stringMatching(/^DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row/) });
      const older = at(k - 1);
      expect(gateBars(older, tf)).toBe(older); // used as is (the banner says so)
    }
  });
  test("page side: clean replies and replies without candles come back as the same object; a mark in force becomes the {error} reply", () => {
    const clean = { tradingSymbol: "X", timeframe: "5", candles: flat(60, ist("2026-12-24T09:00:00"), 5) };
    expect(gateReply<typeof clean>("5")(clean)).toBe(clean);
    for (const r of [{ error: "Not enough intraday data yet — market may be closed" }, { candles: [] }, null, undefined]) expect(gateReply<unknown>("5")(r)).toBe(r);
    const bad = { ...clean, candles: clean.candles.map((c, i) => (i === 50 ? withMark(c, mark(Date.parse(c.date), "invalid")) : c)) };
    const out = gateReply<typeof bad>("5")(bad) as unknown as { error: string; candles?: unknown };
    expect(out.candles).toBeUndefined();
    expect(isIncomplete(out.error)).toBe(true);
    expect(out.error).toContain("1 impossible");
    // One stable function per timeframe (React Query re-runs `select` only when the data or the function changes).
    expect(gateReply("5")).toBe(gateReply(5));
    expect(gateReply("15")).not.toBe(gateReply("5"));
  });
  test("DATA INCOMPLETE is told apart from the server's other 'no candles' replies", () => {
    expect(incompleteOf({ error: "DATA INCOMPLETE — x" })).toBe("DATA INCOMPLETE — x");
    for (const d of [{ error: "Not enough intraday data yet — market may be closed" }, { error: 5 }, {}, null, undefined, "DATA INCOMPLETE"]) expect(incompleteOf(d)).toBeNull();
  });
  test("wording: minute, span across days, kinds", () => {
    const now = ist("2026-12-24T13:00:00");
    const q1 = candleQuality([withMark(flat(1, ist("2026-12-24T12:14:00"), 1)[0], mark(ist("2026-12-24T12:14:00")))], 1);
    expect(describeRows(q1, now)).toBe("1 malformed Upstox candle row (12:14 IST: 1 with no readable time or price)");
    const two = [withMark(flat(1, ist("2026-12-23T23:20:00"), 1)[0], mark(ist("2026-12-23T23:20:00"), "repeated", 2)), withMark(flat(1, ist("2026-12-24T09:41:00"), 1)[0], mark(ist("2026-12-24T09:41:00"), "invalid"))];
    expect(describeRows(candleQuality(two, 1), now)).toBe("3 malformed Upstox candle rows (23 Dec 23:20–09:41 IST: 1 impossible, 2 sent more than once with different values)");
    // The year only when it is not this year (a span across New Year, or a whole daily history).
    const jan = ist("2027-01-04T10:00:00");
    expect(describeWhen({ ...candleQuality(two, 1), first: ist("2026-12-23T23:20:00"), last: ist("2027-01-04T09:41:00") }, jan)).toBe("23 Dec 2026 23:20–09:41 IST");
    expect(describeWhen({ ...candleQuality(two, 1), first: ist("2025-12-29T00:00:00"), last: ist("2026-12-24T00:00:00") }, now)).toBe("29 Dec 2025–24 Dec (daily candles)");
  });
  test("the withheld reason names the rule's own span: 2 hours below 2-hour bars, else the newest two candles", () => {
    const q = candleQuality([withMark(flat(1, ist("2026-12-24T12:14:00"), 1)[0], mark(ist("2026-12-24T12:14:00")))], 1);
    const now = ist("2026-12-24T13:00:00");
    expect(incompleteText(q, now, "5")).toMatch(/Results that use the last 2 hours of trading are withheld\.$/);
    expect(incompleteText(q, now, "60")).toMatch(/Results that use the last 2 hours of trading are withheld\.$/);
    expect(incompleteText(q, now, "240")).toMatch(/Results that use the newest two 4-hour candles are withheld\.$/);
    expect(incompleteText(q, now, "1D")).toMatch(/Results that use the newest two daily candles are withheld\.$/);
    const d = { ...q, first: ist("2026-12-18T00:00:00"), last: ist("2026-12-18T00:00:00") };
    expect(describeWhen(d, now)).toBe("18 Dec (daily candle)");
    expect(describeRows(d, now)).toBe("1 malformed Upstox candle row (18 Dec (daily candle): 1 with no readable time or price)");
  });
  test("qualitySince: bars starting at or after the cut-off only", () => {
    const from = ist("2026-12-23T09:00:00");
    const a = withMark(flat(1, from, 1)[0], mark(from));
    const b = withMark(flat(1, from - 60_000, 1)[0], mark(from - 60_000));
    expect(qualitySince([[a, b]], from)).toMatchObject({ rows: 1, bars: 1, first: from, last: from });
    expect(qualitySince([[b], undefined, null], from)).toMatchObject({ rows: 0, inForce: false });
  });
  test("resampling adds marks into the bar and never changes a minute's own mark; clean bars have no mark at all", () => {
    const m = flat(10, ist("2026-12-24T10:00:00"), 1);
    m[1] = withMark(m[1], mark(ist("2026-12-24T10:01:00")));
    m[3] = withMark(m[3], mark(ist("2026-12-24T10:03:00"), "repeated", 2));
    const before = JSON.stringify(m);
    const r = resampleCandles(m, 5);
    expect(r[0].rowCheck).toEqual({ missing: 1, invalid: 0, repeated: 2, first: ist("2026-12-24T10:01:00"), last: ist("2026-12-24T10:03:00") });
    expect("rowCheck" in r[1]).toBe(false);
    expect(JSON.stringify(m)).toBe(before);
    expect(addRowCheck(undefined, undefined)).toBeUndefined();
  });
});

// ---- AI-Happy: unchanged rule, counts the marks --------------------------------------------------------------------

describe("AI-Happy keeps its own 2-hour NO TRADE stop, now also for rows the server excluded", () => {
  const now = ist("2026-12-24T13:02:00");
  const c5 = flat(48, ist("2026-12-24T09:00:00"), 5);
  test.each([
    ["missing", "1 candle with missing prices in the last 2 hours (the server excluded 1 malformed Upstox row)"],
    ["invalid", "1 impossible candle in the last 2 hours (the server excluded 1 Upstox row with prices that do not fit, or a volume / OI that is not a count)"],
    ["repeated", "1 duplicate candle in the last 2 hours (the server excluded 2 repeated Upstox rows)"],
  ] as const)("%s, 50 minutes ago: stop, with the reason", (kind, text) => {
    const i = c5.findIndex((c) => Date.parse(c.date) === ist("2026-12-24T12:10:00"));
    const bars = c5.map((c, j) => (j === i ? withMark(c, mark(Date.parse(c.date) + 120_000, kind, kind === "repeated" ? 2 : 1)) : c));
    const h = candleHealth("CRUDEOIL", bars, now, true);
    expect(h.intact).toBe(false);
    expect(h.integrity).toContain(text);
  });
  test("a candle that itself does not fit keeps today's wording exactly (no server note)", () => {
    const i = c5.findIndex((c) => Date.parse(c.date) === ist("2026-12-24T12:10:00"));
    const bars = c5.map((c, j) => (j === i ? { ...c, high: 98 } : c)); // high below the low
    expect(candleHealth("CRUDEOIL", bars, now, true).integrity).toEqual(["1 impossible candle (high/low/close don't fit) in the last 2 hours"]);
  });
  test("withheld daily candles: the daily trend gives no reading, with the real reason (not 'history too short')", () => {
    const tf = Number(Object.keys(HIGHER_TF).find((k) => HIGHER_TF[Number(k)] === 1440));
    const reason = "DATA INCOMPLETE — the server excluded 1 malformed Upstox candle row (18 Dec (daily candle): 1 with no readable time or price); nothing was repaired or filled in. Results that use the newest two daily candles are withheld.";
    expect(higherBars({ c5, daily: [], dailyWithheld: reason, now }, tf)).toEqual({ bars: null, short: `Daily trend: ${reason}` });
    // Unchanged: an empty daily history for any other reason keeps its old wording.
    expect(higherBars({ c5, daily: [], now }, tf).short).toMatch(/^Daily trend needs \d+ daily candles of history — only 0 available$/);
  });
  test("3 hours ago: a warning only; clean bars: exactly the old result", () => {
    const i = c5.findIndex((c) => Date.parse(c.date) === ist("2026-12-24T10:00:00"));
    const h = candleHealth("CRUDEOIL", c5.map((c, j) => (j === i ? withMark(c, mark(Date.parse(c.date))) : c)), now, true);
    expect(h.intact).toBe(true);
    expect(h.issues.map((x) => x.text)).toContain("Earlier today/yesterday: 1 missing, 0 impossible, 0 duplicate candles");
    const clean = candleHealth("CRUDEOIL", c5, now, true);
    expect(clean.intact).toBe(true);
    expect(clean.issues.filter((x) => /Earlier|missing|impossible|duplicate/.test(x.text))).toEqual([]);
  });
});

// ---- AI-BEST: any mark in today's or the previous session stops all three views ------------------------------------

const NOW = Date.parse("2026-12-22T08:30:00Z"); // Tuesday 14:00 IST
function chain(F: number, step: number): OptionsAnalytics {
  const rows = Array.from({ length: 11 }, (_, i) => {
    const K = Math.round(F / step) * step + (i - 5) * step;
    const leg = (call: boolean) => {
      const p = b76(F, K, 15 / 252, 0.35, call);
      return { ltp: p, oi: 8000, iv: 35, volume: 5000, change: 0, changePercent: 0, bid: p * 0.998, ask: p * 1.002 };
    };
    return { strike: K, call: leg(true), put: leg(false) };
  });
  return { symbol: "CRUDEOIL", tradingSymbol: "CRUDEOIL FUT", expiry: "2027-01-15", spot: F, atmStrike: null, pcr: null, bias: "neutral", support: null, resistance: null, maxPain: null, rows } as unknown as OptionsAnalytics;
}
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
      out.push({ date: new Date(t).toISOString(), open: o, high: Math.max(o, p) + rnd(), low: Math.min(o, p) - rnd(), close: p, volume: 100 + Math.round(rnd() * 400) });
    }
  }
  return out;
}

describe("AI-BEST: Upstox rows excluded from today's or the previous session", () => {
  const all = market(6, NOW);
  // 13:40 IST: on the clean candles the existing engine shows TRIGGERED with a decision and an option, V2 shows
  // opportunities and the radar shows items -- each must disappear when the candles it reads are incomplete.
  const AT = NOW - 20 * 60_000;
  const upTo = (c: Candle[]) => c.filter((x) => Date.parse(x.date) + 60_000 <= AT);
  const m1 = upTo(all).slice(-1800);
  const base = { sym: "CRUDEOIL" as const, now: AT, m1, m1FetchedAt: AT, c5: resampleCandles(upTo(all), 5), c5FetchedAt: AT, c30: resampleCandles(upTo(all), 30), chain: chain(m1[m1.length - 1].close, 50), chainAt: AT - 20_000, news: [], lot: 100, settings: DEFAULT_SETTINGS, day: EMPTY_DAY };
  /** Marks the 1-minute bar at `when` (and, like the server, the 5-minute bar it falls in). */
  const marked = (when: string, kind: "missing" | "invalid" | "repeated" = "missing") => {
    const t = ist(when);
    const b5 = t - ((t + IST) % 300_000);
    return {
      ...base,
      m1: base.m1.map((c) => (Date.parse(c.date) === t ? withMark(c, mark(t, kind)) : c)),
      c5: base.c5.map((c) => (Date.parse(c.date) === b5 ? withMark(c, mark(t, kind)) : c)),
    };
  };
  const today = marked("2026-12-22T12:14:00");
  const prevSession = marked("2026-12-21T22:40:00", "repeated");
  const twoBack = { ...base, c5: base.c5.map((c) => (Date.parse(c.date) === ist("2026-12-18T15:00:00") ? withMark(c, mark(ist("2026-12-18T15:02:00"))) : c)) };

  test("the clean fixture shows a full picture at 13:40 IST (so the empty views below mean something)", () => {
    const r = buildRadar(base);
    expect(r.status).toBe("LIVE");
    expect(r.items.length).toBeGreaterThan(0);
    expect(bestV2(base).all.length).toBeGreaterThan(0);
    const v1 = bestEngine(base);
    expect(v1.verdict).toBe("TRIGGERED");
    expect(v1.decision).not.toBeNull();
    expect(v1.option).not.toBeNull();
  });

  test("the window: today and the previous session count; two sessions back does not; one row in both feeds counts once", () => {
    expect(m1.some((c) => Date.parse(c.date) === ist("2026-12-21T22:40:00"))).toBe(true); // the fixture reaches it
    expect(bestDataQuality(today.m1, today.c5, today.c30, AT)).toMatchObject({ rows: 1, atLeast: true, first: ist("2026-12-22T12:14:00"), last: ist("2026-12-22T12:14:00") });
    expect(bestDataQuality(prevSession.m1, prevSession.c5, prevSession.c30, AT)).toMatchObject({ rows: 1, repeated: 1 });
    expect(bestDataQuality(twoBack.m1, twoBack.c5, twoBack.c30, AT).rows).toBe(0);
    expect(bestDataQuality(base.m1, base.c5, base.c30, AT).rows).toBe(0);
    expect(bestDataQuality(today.m1, base.c5, base.c30, AT)).toMatchObject({ rows: 1, atLeast: false });
  });

  test("radar: DATA INCOMPLETE with no items (so no lifecycle, no paper-log moment); closed market unchanged", () => {
    for (const x of [today, prevSession]) {
      const v = buildRadar(x);
      expect(v.status).toBe("DATA INCOMPLETE");
      expect(v.items).toEqual([]);
      expect(v.manual).toEqual({});
      expect(v.rel.find((r) => r.label === EXCLUDED_ROWS_LABEL)).toMatchObject({ ok: false, critical: true });
    }
    expect(buildRadar({ ...today, now: Date.parse("2026-12-26T08:30:00Z") }).status).toBe("MCX CLOSED");
  });

  test("V2: DATA INCOMPLETE, no opportunity or plan", () => {
    for (const x of [today, prevSession]) {
      const v = bestV2(x);
      expect(v.status).toBe("DATA INCOMPLETE");
      expect(v.headline).toBe("DATA INCOMPLETE — no opportunity or plan from incomplete candles");
      expect(v.reasons[0]).toMatch(/^DATA INCOMPLETE — the server excluded at least 1 malformed Upstox candle row/);
      expect(v.all).toEqual([]);
    }
  });

  test("existing engine: NO TRADE — DATA INCOMPLETE, no set-ups, decision or option", () => {
    for (const x of [today, prevSession]) {
      const v = bestEngine(x);
      expect(v.verdict).toBe("NO TRADE");
      expect(v.headline).toBe("NO TRADE — DATA INCOMPLETE");
      expect(v.setups).toEqual([]);
      expect(v.decision).toBeNull();
      expect(v.option).toBeNull();
      expect(v.data.find((r) => r.label === "Upstox candle rows")).toMatchObject({ ok: false });
    }
  });

  test("a mark two sessions back changes nothing in any of the three views", () => {
    const strip = (o: unknown) => JSON.stringify(o, (k, v) => (k === "rel" || k === "data" ? undefined : v));
    expect(strip(buildRadar(twoBack))).toBe(strip(buildRadar(base)));
    expect(strip(bestV2(twoBack))).toBe(strip(bestV2(base)));
    expect(strip(bestEngine(twoBack))).toBe(strip(bestEngine(base)));
  }, 30_000);

  test("clean candles: the new reliability row passes", () => {
    const rows = reliability({ now: AT, sessionOpen: true, sessionStart: AT - 5 * 3600_000, m1, m1FetchedAt: AT, m1Error: null, c5: base.c5, c30: base.c30, last5End: AT - 60_000, chain: base.chain, chainAt: AT - 20_000, lotFromExchange: true, weatherAt: undefined, newsKnown: null });
    expect(rows[0]).toEqual({ label: EXCLUDED_ROWS_LABEL, ok: true, detail: "every row Upstox sent was a valid candle", critical: true });
  });
});

describe("AI-BEST paper outcomes: an excluded minute inside a signal's life makes it 'unknown', never guessed", () => {
  const T = ist("2026-12-22T13:00:00");
  const sig = (over: Partial<BestSignal> = {}): BestSignal => ({ id: "x", sym: "CRUDEOIL", side: "CE", setup: "breakout", tf: 1, at: T, score: 80, option: "", strike: 6000, expiry: "2027-01-15", fut: 6000, futStop: 5990, futT1: 6015, futTarget: 6030, buy: 150, target: 172, stop: 140, qty: 100, netTargetRs: 2000, maxLossRs: 1100, timeExitAt: T + 20 * 60_000, sigma: 0.35, T: 15 / 252, basis: 0, half: 0.002, slip: 0, costs: DEFAULT_COSTS, validated: false, status: "open", ...over });
  const bar = (min: number, l: number, h: number) => ({ t: T + min * 60_000, o: (l + h) / 2, h, l, c: (l + h) / 2, v: 1 });
  const span = (min: number) => [{ first: T + min * 60_000, last: T + min * 60_000 }];
  const quiet = [bar(0, 5998, 6002), bar(1, 5998, 6002), bar(2, 5998, 6002), bar(3, 5998, 6002)];
  const now = T + 10 * 60_000;
  test.each([
    ["excluded minute, then a target-sized bar", [...quiet, bar(4, 5999, 6031)], span(2), "unknown"],
    ["target before the excluded minute", [bar(0, 5999, 6031), ...quiet.slice(1)], span(2), "target"],
    ["excluded minute before the signal", [...quiet, bar(4, 5999, 6031)], span(-5), "target"],
    ["the bar at the marked minute itself still counts (an unreadable row sits after it)", [bar(0, 5998, 6002), bar(1, 5999, 6031)], span(1), "target"],
    ["no excluded minutes: as before", [...quiet, bar(4, 5989, 6002)], [], "stop"],
  ] as const)("%s", (_name, bars, ex, status) => {
    expect(resolveSignal(sig(), [...bars], now, ex).status).toBe(status);
    expect(resolveV2(sig({ v2: { engine: "B", id: "rejection", label: "x" } }), [...bars], now, ex).status).toBe(status);
  });
  test("after the time exit, a later excluded minute changes nothing", () => {
    const bars = Array.from({ length: 25 }, (_, i) => bar(i, 5998, 6002));
    expect(resolveSignal(sig(), bars, T + 30 * 60_000, span(22)).status).toBe("time");
  });
  test("spans come from the 1-minute candles' marks", () => {
    const c = flat(3, T, 1);
    c[1] = withMark(c[1], { missing: 1, invalid: 0, repeated: 0, first: T + 60_000, last: T + 60_000 });
    expect(excludedSpans(c)).toEqual([{ first: T + 60_000, last: T + 60_000 }]);
    expect(excludedSpans(undefined)).toEqual([]);
  });
});

// ---- The page-wide banner -------------------------------------------------------------------------------------------

describe("banner: every feed with a mark is listed; red only for withheld feeds with a mark in force", () => {
  const q = (key: unknown[], candles: Candle[] | undefined) => ({ queryKey: key, state: { data: candles ? { candles } : { error: "x" } } }) as never;
  const c = flat(60, ist("2026-12-24T09:00:00"), 5);
  const recent = c.map((x, i) => (i === 55 ? withMark(x, mark(Date.parse(x.date))) : x));
  const old = c.map((x, i) => (i === 3 ? withMark(x, mark(Date.parse(x.date))) : x));
  test("classification", () => {
    const notes = feedNotes([
      q(["candles", "CRUDEOIL", "5"], recent),
      q(["candles", "NATURALGAS", "5"], old),
      q(["history-30m", "CRUDEOIL"], recent),
      q(["ai-best-bars", "CRUDEOIL"], recent),
      q(["candles", "CRUDEOIL", "15"], c),
      q(["options-analytics", "CRUDEOIL"], recent),
      q(["history-5m", "CRUDEOIL"], undefined),
    ]);
    expect(notes.map((n) => [n.feed, n.red])).toEqual([
      ["CRUDEOIL 5-minute candles", true],
      ["CRUDEOIL 90-day 30-minute history", false],
      ["CRUDEOIL AI-BEST 1-minute candles", false],
      ["NATURALGAS 5-minute candles", false],
    ]);
    expect(feedNotes([q(["candles", "CRUDEOIL", "5"], c)])).toEqual([]);
    // What a red line says is withheld is the rule's own span for that feed.
    expect(notes[0].span).toBe("the last 2 hours of trading");
    const days = flat(60, ist("2026-10-01T00:00:00"), 1440).map((x, i) => (i === 59 ? withMark(x, mark(Date.parse(x.date))) : x));
    expect(feedNotes([q(["candles", "CRUDEOIL", "1D"], days)]).map((n) => [n.feed, n.red, n.span])).toEqual([["CRUDEOIL daily candles", true, "the newest two daily candles"]]);
  });
});
