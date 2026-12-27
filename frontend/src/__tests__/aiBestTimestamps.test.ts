import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, test } from "vitest";
import type { Candle } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { istParts, mcxCloseInstant, mcxOpenInstant, sessionDayNumber } from "../utils/mcxSession";
import { completeCandles, duplicateCount, reliability } from "../utils/aiBestV2/reliability";
import { buildRadar } from "../utils/aiBestRadar/radar";
import { isCarried, sessionOpenOf } from "../utils/aiBestRadar/lifecycle";
import { DEFAULT_SETTINGS } from "../utils/aiBest/risk";
import { clock, dayTime } from "../components/aiBest/look";
import { useRadarLifecycle } from "../hooks/aiBest/useRadarLifecycle";
import { RadarPanel } from "../components/aiBest/RadarPanel";
import type { RadarFeeds } from "../utils/aiBestRadar/replay";

// Timestamps from Upstox to the screen: a candle's time carries +05:30 and is converted exactly once; sessions,
// midnight and the last 15-minute candle; 1-minute counts, repeats, gaps, stale and missing data. Made-up prices.
const M = 60_000;
const at = (s: string) => Date.parse(`${s}+05:30`);
const c1 = (t: number, px: number): Candle => ({ date: new Date(t).toISOString(), open: px, high: px + 1, low: px - 1, close: px + 0.5, volume: 100 });
/** Upstox's own form of a candle time: local IST with the +05:30 offset. */
const upstoxStamp = (t: number) => `${new Date(t + 5.5 * 3600_000).toISOString().slice(0, 19)}+05:30`;
const day = (open: number, close: number, px = 6000) => {
  const out: Candle[] = [];
  for (let t = open; t < close; t += M) out.push({ ...c1(t, px + ((t - open) / M) * 0.1), date: upstoxStamp(t) });
  return out;
};
const realTz = process.env.TZ;
afterEach(() => {
  if (realTz === undefined) delete process.env.TZ;
  else process.env.TZ = realTz;
});

describe("one conversion to IST", () => {
  test("an Upstox candle time (+05:30) is parsed once: 09:00 IST = 03:30 UTC, shown as 9:00 am — never shifted 5h30 again", () => {
    const t = Date.parse("2026-12-24T09:00:00+05:30");
    expect(new Date(t).toISOString()).toBe("2026-12-24T03:30:00.000Z");
    expect(clock(t)).toMatch(/^9:00\sam$/);
    expect(istParts(t)).toMatchObject({ date: "2026-12-24", minutes: 540 });
    expect(clock(t)).not.toMatch(/2:30/); // what a second +5:30 shift would show
  });
  test("the screen shows IST whatever the phone's own time zone is", () => {
    const t = at("2026-12-24T23:45:00");
    const want = [clock(t), dayTime(t)];
    for (const tz of ["America/Los_Angeles", "Europe/London", "Asia/Tokyo", "UTC"]) {
      process.env.TZ = tz;
      expect([clock(t), dayTime(t)], tz).toEqual(want);
      expect(Date.parse(upstoxStamp(t)), tz).toBe(t);
    }
    expect(want[0]).toMatch(/^11:45\spm$/);
    expect(want[1]).toMatch(/^Thu, 24 Dec, 11:45\spm$/);
  });
});

describe("sessions, midnight and the last 15-minute candle", () => {
  test("a full winter session has 895 one-minute candles (09:00-23:55), a summer one 870 (09:00-23:30)", () => {
    expect((mcxCloseInstant(2026, 12, 24) - mcxOpenInstant(2026, 12, 24)) / M).toBe(895);
    expect((mcxCloseInstant(2026, 7, 2) - mcxOpenInstant(2026, 7, 2)) / M).toBe(870);
    const thu = day(at("2026-12-24T09:00:00"), at("2026-12-24T23:55:00"));
    expect(thu).toHaveLength(895);
    expect(completeCandles(thu, 1, at("2026-12-25T00:10:00"), at("2026-12-25T00:10:00"))).toHaveLength(895);
  });
  test("winter: the last 15-minute candle is 23:45-00:00 (only 10 traded minutes), stamped 00:00 at its end, and belongs to that session", () => {
    const thu = day(at("2026-12-24T09:00:00"), at("2026-12-24T23:55:00"));
    const last = resampleCandles(thu, 15).at(-1)!;
    const start = Date.parse(last.date);
    expect(start).toBe(at("2026-12-24T23:45:00"));
    expect([last.open, last.close]).toEqual([thu[thu.length - 10].open, thu[thu.length - 1].close]);
    const end = start + 15 * M;
    expect(end).toBe(at("2026-12-25T00:00:00"));
    expect(dayTime(end)).toMatch(/^Fri, 25 Dec, 12:00\sam$/);
    expect(sessionDayNumber(end)).toBe(sessionDayNumber(at("2026-12-24T12:00:00")));
    expect(isCarried({ detectedAt: end }, sessionOpenOf(at("2026-12-25T09:05:00")))).toBe(true);
    expect(Date.parse(resampleCandles(thu, 5).at(-1)!.date) + 5 * M).toBe(at("2026-12-24T23:55:00"));
  });
  test("summer: the last 15-minute candle is 23:15-23:30 and ends on the same calendar day", () => {
    const jul = day(at("2026-07-02T09:00:00"), at("2026-07-02T23:30:00"));
    const last = resampleCandles(jul, 15).at(-1)!;
    expect(Date.parse(last.date) + 15 * M).toBe(at("2026-07-02T23:30:00"));
  });
  test("midnight and 09:00: before the open belongs to the previous session; the radar's session open follows", () => {
    expect(sessionDayNumber(at("2026-12-25T00:00:00"))).toBe(sessionDayNumber(at("2026-12-24T23:59:00")));
    expect(sessionDayNumber(at("2026-12-25T08:59:59"))).toBe(sessionDayNumber(at("2026-12-24T09:00:00")));
    expect(sessionDayNumber(at("2026-12-25T09:00:00"))).toBe(sessionDayNumber(at("2026-12-24T09:00:00")) + 1);
    expect(sessionOpenOf(at("2026-12-25T00:30:00"))).toBe(at("2026-12-24T09:00:00"));
    expect(sessionOpenOf(at("2026-12-25T09:00:00"))).toBe(at("2026-12-25T09:00:00"));
  });
});

describe("1-minute data quality", () => {
  const open = at("2026-12-24T09:00:00");
  const now = at("2026-12-24T10:00:30");
  const m1 = day(open, at("2026-12-24T10:00:00"));
  // two full previous sessions first, so the radar has the 5-minute history it needs to scan at all
  const hist = [...day(at("2026-12-22T09:00:00"), at("2026-12-22T23:55:00")), ...day(at("2026-12-23T09:00:00"), at("2026-12-23T23:55:00")), ...m1];
  const rel = (c: Candle[], n = now) => reliability({ now: n, sessionOpen: true, sessionStart: open, m1: c, m1FetchedAt: n, m1Error: null, last5End: n - M, chain: null, chainAt: null, lotFromExchange: true, weatherAt: undefined, newsKnown: null });
  const row = (c: Candle[], label: string, n = now) => rel(c, n).find((r) => r.label === label)!;
  test("a repeated minute is reported and only its latest copy is used", () => {
    const dup = [...m1.slice(0, 30), { ...m1[29], close: 1 }, ...m1.slice(30)];
    expect(duplicateCount(dup)).toBe(1);
    const clean = completeCandles(dup, 1, now, now);
    expect(clean).toHaveLength(60);
    expect(clean[29].close).toBe(1);
    expect(row(dup, "No repeated 1-minute candles").ok).toBe(false);
  });
  test("missing minutes are reported (3 gone in the last 30 minutes = not complete); one is tolerated", () => {
    const gap3 = m1.filter((_, i) => i < 40 || i > 42);
    expect(row(gap3, "No gaps in the last 30 minutes")).toMatchObject({ ok: false, detail: "3 missing minutes" });
    expect(row(m1.filter((_, i) => i !== 41), "No gaps in the last 30 minutes").ok).toBe(true);
  });
  test("a still-forming candle is never used, and the newest finished candle gives the price and its time", () => {
    const forming = [...hist, { ...c1(at("2026-12-24T10:00:00"), 9999), date: upstoxStamp(at("2026-12-24T10:00:00")) }];
    const done = completeCandles(forming, 1, now, now);
    expect(done).toHaveLength(hist.length);
    expect(Date.parse(done[done.length - 1].date)).toBe(at("2026-12-24T09:59:00"));
    const v = buildRadar({ sym: "CRUDEOIL", now, m1: forming, m1FetchedAt: now, m1TimeKnown: true, m1Error: null, c5: resampleCandles(hist, 5), c5FetchedAt: now, c30: resampleCandles(hist, 30), chain: null, chainAt: null, news: [], lot: 100, settings: DEFAULT_SETTINGS });
    expect(v.status).toBe("LIVE");
    expect(v.price).toBe(done[done.length - 1].close);
    expect(v.price).not.toBe(forming[forming.length - 1].close);
  });
  test("fresh for 3 minutes after the newest candle ended, then DATA UNAVAILABLE — and no candles at all is never live", () => {
    const last = at("2026-12-24T09:59:00");
    const input = (n: number, c: Candle[]) => ({ sym: "CRUDEOIL" as const, now: n, m1: c, m1FetchedAt: n, m1TimeKnown: true, m1Error: null, c5: resampleCandles(hist, 5), c5FetchedAt: n, c30: resampleCandles(hist, 30), chain: null, chainAt: null, news: [], lot: 100, settings: DEFAULT_SETTINGS });
    expect(buildRadar(input(last + M + 3 * M, hist)).status).toBe("LIVE");
    const stale = buildRadar(input(last + M + 3 * M + 1000, hist));
    expect(stale.status).toBe("DATA UNAVAILABLE");
    expect(stale.items).toHaveLength(0);
    expect(row(m1, "1-minute data fresh (≤ 3 min)", last + M + 3 * M + 1000).ok).toBe(false);
    const none = buildRadar(input(now, []));
    expect(none.status).toBe("DATA UNAVAILABLE");
    expect(row([], "1-minute data fresh (≤ 3 min)")).toMatchObject({ ok: false, detail: "no 1-minute candles" });
  });
  test("stale data: the radar panel shows DATA UNAVAILABLE and no tracked list, IDs or outcomes", () => {
    const n = at("2026-12-24T10:20:00"); // newest candle ended 10:00: 20 minutes old
    const feeds: RadarFeeds = { sym: "CRUDEOIL", contract: "CRUDEOIL FUT made-up", m1: hist, m1At: n, c5: resampleCandles(hist, 5), c5At: n, c30: resampleCandles(hist, 30), news: [], wx: null };
    const v = buildRadar({ sym: "CRUDEOIL", now: n, m1: hist, m1FetchedAt: n, m1TimeKnown: true, m1Error: null, c5: feeds.c5, c5FetchedAt: n, c30: feeds.c30, chain: null, chainAt: null, news: [], lot: 100, settings: DEFAULT_SETTINGS });
    expect(v.status).toBe("DATA UNAVAILABLE");
    let tracked: ReturnType<typeof useRadarLifecycle> | null = null;
    const Probe = () => {
      tracked = useRadarLifecycle("CRUDEOIL", feeds, v, n);
      return null;
    };
    renderToStaticMarkup(createElement(Probe));
    expect(tracked).toEqual({ list: [], asOf: null, building: null });
    const html = renderToStaticMarkup(createElement(RadarPanel, { v, tracked: tracked! }));
    expect(html).toContain("DATA UNAVAILABLE — no fresh MCX candles, so nothing is scanned.");
    expect(html).not.toMatch(/CR-\d{4}-|Rebuilding|Previous session —/);
  });
});
