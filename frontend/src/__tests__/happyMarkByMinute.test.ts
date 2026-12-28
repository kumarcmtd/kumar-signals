import { expect, test } from "vitest";
import { candleHealth } from "../utils/strategy/guards";
import { liveDecision, type LiveInput } from "../utils/strategy/live";
import type { ValidatedConfig } from "../utils/strategy/validated";
import type { Candle, OptionLeg, RowCheck } from "../types";

// AI-Happy's 2-hour NO TRADE stop reads a data-quality mark (rows the server excluded, src/candleRows.ts) by the
// MINUTES it covers, not by the candle that carries it: a 5-minute block whose rows were all excluded has no candle of
// its own, and its mark rides on the next candle -- which may still be forming. Thresholds are unchanged: the last 24
// finished candles are the "last 2 hours", the last 120 the window, as before.

const IST = 5.5 * 3600_000;
const FIVE = 5 * 60_000;
/** A seeded walk with trending spells, 9:00-23:30 IST on weekdays (as strategyLive.test.ts). */
function candles(days: number): Candle[] {
  let s = 11;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let p = 6000;
  let drift = 0;
  const out: Candle[] = [];
  for (let d = 0, n = 0; n < days; d++) {
    const day = Date.UTC(2026, 10, 2) + d * 86_400_000;
    const wd = new Date(day).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    n++;
    for (let m = 540; m < 1410; m += 5) {
      if (rnd() < 0.02) drift = (rnd() - 0.5) * 6;
      const o = p;
      const c = o + drift + (rnd() - 0.5) * 12;
      out.push({ date: new Date(day + m * 60_000 - IST).toISOString(), open: o, high: Math.max(o, c) + rnd() * 4, low: Math.min(o, c) - rnd() * 4, close: c, volume: 500 + Math.round(rnd() * 3000) });
      p = c;
    }
  }
  return out;
}
const C = candles(30);
const mark = (first: number, last: number, over: Partial<RowCheck> = {}): RowCheck => ({ missing: 1, invalid: 0, repeated: 0, first, last, ...over });
const withMark = (c: Candle, rc: RowCheck): Candle => ({ ...c, rowCheck: rc });
const tOf = (c: Candle) => Date.parse(c.date);

// A moment in the middle of a session: 13:02 IST on the 20th day, the 13:00 candle forming.
const iNow = C.findIndex((c, i) => i > 3000 && ((tOf(c) + IST) / 60_000) % 1440 === 13 * 60);
const NOW = tOf(C[iNow]) + 2 * 60_000;
const FINISHED = C.slice(0, iNow); // up to the 12:55 candle
const FORMING = C[iNow]; // 13:00, still forming at 13:02
const OLDEST_RECENT = FINISHED[FINISHED.length - 24]; // the oldest of the last 24 finished candles (11:00)

test("clean bars: no stop, as before (the forming candle's own values are still not read)", () => {
  const h = candleHealth("CRUDEOIL", [...FINISHED, FORMING], NOW, true);
  expect(h.intact).toBe(true);
  expect(h.issues.filter((i) => i.level === "critical")).toEqual([]);
  const odd = candleHealth("CRUDEOIL", [...FINISHED, { ...FORMING, close: Number.NaN }], NOW, true);
  expect(odd.intact).toBe(true);
});

test("a whole newest finished block excluded: its mark on the FORMING candle stops signals at once", () => {
  const newest = FINISHED[FINISHED.length - 1]; // 12:55, all its rows excluded -> no candle
  const h = candleHealth("CRUDEOIL", [...FINISHED.slice(0, -1), withMark(FORMING, mark(tOf(newest), tOf(newest) + 4 * 60_000, { missing: 5 }))], NOW, true);
  expect(h.intact).toBe(false);
  expect(h.integrity[0]).toBe("1 candle with missing prices in the last 2 hours (the server excluded 5 malformed Upstox rows)");
});

test("an excluded row inside the forming candle's own period stops signals at once", () => {
  const h = candleHealth("CRUDEOIL", [...FINISHED, withMark(FORMING, mark(tOf(FORMING) + 60_000, tOf(FORMING) + 60_000, { missing: 0, invalid: 1 }))], NOW, true);
  expect(h.intact).toBe(false);
  expect(h.integrity[0]).toMatch(/^1 impossible candle in the last 2 hours \(the server excluded 1 Upstox row with prices that do not fit/);
});

test("the 2-hour boundary is the oldest of the last 24 finished candles, by the excluded minute", () => {
  const inside = candleHealth("CRUDEOIL", [...FINISHED, withMark(FORMING, mark(tOf(OLDEST_RECENT), tOf(OLDEST_RECENT)))], NOW, true);
  expect(inside.intact).toBe(false);
  // One minute earlier is outside, even though the candle carrying the mark is the newest one: a warning, no stop
  // (as a bad candle just outside the last 24 has always been).
  const outside = candleHealth("CRUDEOIL", [...FINISHED, withMark(FORMING, mark(tOf(OLDEST_RECENT) - 60_000, tOf(OLDEST_RECENT) - 60_000))], NOW, true);
  expect(outside.intact).toBe(true);
  expect(outside.issues.map((i) => i.text)).toContain("Earlier today/yesterday: 1 missing, 0 impossible, 0 duplicate candles");
  // A mark that spans the boundary (its newest minute inside) is in force.
  const spans = candleHealth("CRUDEOIL", [...FINISHED, withMark(FORMING, mark(tOf(OLDEST_RECENT) - 3_600_000, tOf(OLDEST_RECENT) + 60_000, { missing: 2 }))], NOW, true);
  expect(spans.intact).toBe(false);
});

test("a mark carried by an OLDER finished candle still counts by its own minute", () => {
  // The last block of a period whose next candle does not exist yet rides on the previous candle of the day.
  const carrier = FINISHED[FINISHED.length - 30]; // well outside the last 24
  const minute = tOf(FINISHED[FINISHED.length - 1]) + 60_000; // inside
  const list = FINISHED.map((c) => (c === carrier ? withMark(c, mark(minute, minute)) : c));
  expect(candleHealth("CRUDEOIL", list, NOW, true).intact).toBe(false);
});

test("a mark whose minutes cannot be read is in force, never treated as old", () => {
  const list = [...FINISHED.slice(0, 10).map((c, i) => (i === 0 ? withMark(c, mark(Number.NaN, Number.NaN)) : c)), ...FINISHED.slice(10)];
  expect(candleHealth("CRUDEOIL", list, NOW, true).intact).toBe(false);
});

test("older than the 120-candle window: ignored, as an old bad candle always was", () => {
  const old = FINISHED[FINISHED.length - 200];
  const list = FINISHED.map((c) => (c === old ? withMark(c, mark(tOf(old), tOf(old))) : c));
  const h = candleHealth("CRUDEOIL", list, NOW, true);
  expect(h.intact).toBe(true);
  expect(h.issues).toEqual(candleHealth("CRUDEOIL", FINISHED, NOW, true).issues);
});

test("a candle with a bad value of its own AND a mark of the same kind is counted once", () => {
  const i = FINISHED.length - 3;
  const c = FINISHED[i];
  const list = FINISHED.map((x, k) => (k === i ? withMark({ ...c, high: c.low - 5 }, mark(tOf(c) + 60_000, tOf(c) + 60_000, { missing: 0, invalid: 1 })) : x));
  const h = candleHealth("CRUDEOIL", list, NOW, true);
  expect(h.integrity[0]).toBe("1 impossible candle (high/low/close don't fit) in the last 2 hours (the server excluded 1 Upstox row with prices that do not fit, or a volume / OI that is not a count)");
});

// ---- The whole decision: a real validated setup that fires, blocked by a mark on the forming candle ----
const leg = (ltp: number): OptionLeg => ({ ltp, oi: 5000, iv: 0.35, volume: 2000, change: null, changePercent: null, delta: 0.5 });
const evidence = { calls: 120, winPct: 41, pf: 1.3, avgRs: 250, netRs: 30000, maxDD: 9000 };
const cfg = (over: Partial<ValidatedConfig> = {}): ValidatedConfig => ({ sym: "CRUDEOIL", id: "ema_momentum", tf: 15, stopAtr: 1.5, targetR: 3, inSample: evidence, outOfSample: evidence, exitNote: "Tested exit: the close.", ...over });
function input(now: number, c5: Candle[]): LiveInput {
  return { sym: "CRUDEOIL", now, c5, marketOpen: true, minutesToClose: 300, event: null, daysToExpiry: 9, chain: { strike: 6000, ce: leg(180), pe: leg(175) }, running: false, configs: [cfg()] };
}

test("a setup that fires on clean bars makes NO call while an excluded row of the last 2 hours rides on the forming candle", () => {
  // The first moment the validated config fires, one minute after a 15-minute close (as strategyLive.test.ts).
  let at: number | null = null;
  for (let i = 2500; i < C.length && at === null; i++) {
    const t = tOf(C[i]);
    if (((t + IST) / 60_000) % 15 !== 0) continue;
    const now = t + 60_000;
    if (liveDecision(input(now, C.filter((c) => tOf(c) + FIVE <= now))).kind === "SIGNAL") at = now;
  }
  expect(at).not.toBeNull();
  const now = at!;
  const finished = C.filter((c) => tOf(c) + FIVE <= now);
  const forming = C.find((c) => tOf(c) <= now && now < tOf(c) + FIVE)!;
  // Clean: the forming candle changes nothing.
  const clean = liveDecision(input(now, [...finished, forming]));
  expect(clean.kind).toBe("SIGNAL");
  // An excluded row in the forming candle's own minute: NO TRADE at once, for data quality.
  const marked = liveDecision(input(now, [...finished, withMark(forming, mark(tOf(forming), tOf(forming)))]));
  expect(marked.kind).toBe("NO_TRADE");
  expect(marked.checks.find((c) => c.key === "quality")).toMatchObject({ ok: false, text: "1 candle with missing prices in the last 2 hours (the server excluded 1 malformed Upstox row) — signals off until the feed is clean" });
  // The same mark for a minute outside the last 2 hours: the call as on clean bars.
  const oldest = finished[finished.length - 24];
  const outside = liveDecision(input(now, [...finished, withMark(forming, mark(tOf(oldest) - 60_000, tOf(oldest) - 60_000))]));
  expect(outside.kind).toBe("SIGNAL");
  if (outside.kind === "SIGNAL" && clean.kind === "SIGNAL") expect(outside.signal).toEqual(clean.signal);
  // The newest finished block excluded altogether, its mark on the forming candle: the quality check stops it.
  const newest = finished[finished.length - 1];
  const gone = liveDecision(input(now, [...finished.slice(0, -1), withMark(forming, mark(tOf(newest), tOf(newest) + 4 * 60_000, { missing: 5 }))]));
  expect(gone.kind).toBe("NO_TRADE");
  expect(gone.checks.find((c) => c.key === "quality")?.ok).toBe(false);
});
