import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Candle } from "../types";
import type { Bar } from "../utils/strategy/series";
import { finishedBars } from "../utils/strategy/live";
import { makeSeries } from "../utils/radar/series";
import { levelsMemo } from "../utils/missedMove/levels";
import { dedupeMoves, missedMoveEngine, scanMissedMove, type MissedItem, type MissedView } from "../utils/missedMove/engine";
import { cleanCandles, missingCandles } from "../utils/missedMove/dataCheck";
import { mergeMissed, missedId, OUTCOME, paperSummary, type MissedRecord } from "../utils/missedMove/lifecycle";
import { missedAutopsy } from "../utils/missedMove/autopsy";
import { MISSED_AUDIT } from "../utils/missedMove/facts";

// The missed-move engine end to end on made-up candles (never results).
const DAY0 = Date.parse("2026-11-02T03:30:00Z");
function candles(days: number, seed0: number): Candle[] {
  let seed = seed0;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const out: Candle[] = [];
  let p = 6000;
  let drift = 0;
  for (let d = 0; d < days; d++)
    for (let i = 0; i < 174; i++) {
      if (i % 40 === 0) drift = (rnd() - 0.5) * 2;
      const o = p;
      const c = o + drift + (rnd() - 0.5) * 6;
      out.push({ date: new Date(DAY0 + d * 86_400_000 + i * 300_000).toISOString(), open: o, high: Math.max(o, c) + rnd() * 2, low: Math.min(o, c) - rnd() * 2, close: c, volume: 500 + Math.floor(rnd() * 300) });
      p = c;
    }
  return out;
}
const C5 = candles(12, 5);
const END = Date.parse(C5[C5.length - 1].date) + 300_000;
const run = (c5: Candle[], now = END + 30_000, marketOpen = true) => missedMoveEngine({ sym: "CRUDEOIL", now, c5, marketOpen });
const V = run(C5);

function walk(n: number, seed: number): Bar[] {
  let x = seed;
  const r = () => {
    x ^= x << 13;
    x >>>= 0;
    x ^= x >> 17;
    x ^= x << 5;
    x >>>= 0;
    return x / 4294967296;
  };
  const out: Bar[] = [];
  let p = 100;
  let drift = 0;
  let vol = 0.25;
  for (let i = 0; i < n; i++) {
    if (r() < 0.02) drift = (r() - 0.5) * 0.12;
    if (r() < 0.02) vol = 0.12 + r() * 0.4;
    const gap = i > 0 && i % 174 === 0;
    const o = gap ? p + (r() - 0.5) * vol * 6 : p;
    const c = o + drift + (r() + r() + r() - 1.5) * vol * 1.2;
    out.push({ t: DAY0 + i * 300_000 + Math.floor(i / 174) * 9.5 * 3600_000, o, h: Math.max(o, c) + r() * vol * 0.8, l: Math.min(o, c) - r() * vol * 0.8, c, v: 100 + Math.floor(r() * 200) });
    p = c;
  }
  return out;
}

describe("missed-move engine view", () => {
  test("every timeframe 5m to 4h gets its own row and readings, each judged on its own finished candles", () => {
    expect(V.rows.map((r) => r.tf)).toEqual([5, 10, 15, 30, 60, 240]);
    for (const tf of [5, 15, 60]) {
      const bars = finishedBars(C5, undefined, tf, END + 30_000).filter((b) => b.t + tf * 60_000 <= END + 30_000);
      const s = makeSeries(bars, tf);
      const own = scanMissedMove(s, bars.length - 1, levelsMemo(s)).map((x) => x.key).sort();
      expect(V.all.filter((x) => x.tf === tf).map((x) => x.key).sort()).toEqual(own);
    }
    for (const x of V.all) {
      expect(x.latest).toBe(V.rows.find((r) => r.tf === x.tf)!.latest);
      expect(["Aligned", "Partially aligned", "Countertrend", "Conflicting", "Unknown"]).toContain(x.mtf);
    }
  });
  test("a candle still forming is never used", () => {
    const forming = [...C5, { date: new Date(END).toISOString(), open: 6000, high: 6100, low: 5900, close: 6050, volume: 900 }];
    expect(JSON.stringify(run(forming).all)).toBe(JSON.stringify(V.all));
    expect(run(C5, END - 120_000).asOf).toBe(END - 300_000);
  });
  test("duplicates dropped and malformed candles ignored (same readings), missing candles counted -- all reported", () => {
    const messy = [...C5.slice(0, 500), ...C5.slice(400, 500), ...C5.slice(500), { ...C5[10], high: 1, low: 2 }];
    const v = run(messy);
    expect(v.data.duplicates).toBe(100);
    expect(v.data.malformed).toBe(1);
    expect(JSON.stringify(v.all)).toBe(JSON.stringify(V.all));
    expect(v.warnings.join(" ")).toMatch(/100 duplicate candles dropped/);
    const gap = C5.filter((_, i) => !(i > C5.length - 40 && i <= C5.length - 34));
    expect(run(gap).data.missing).toBe(6);
    expect(missingCandles(C5, 5, END)).toBe(0);
    expect(cleanCandles(undefined).candles).toEqual([]);
  });
  test("a stale feed pauses it with the age shown; no candles is DATA UNAVAILABLE", () => {
    const v = run(C5, END + 30 * 60_000);
    expect(v.stale).toBe(true);
    expect(v.data.ageMin).toBe(30);
    expect(v.all).toHaveLength(0);
    expect(v.note).toMatch(/paused/);
    expect(run(C5, END + 30 * 60_000, false).stale).toBe(false);
    expect(run([]).note).toMatch(/DATA UNAVAILABLE/);
  });
  test("the bullish and bearish lists are kept apart and hold one card per move", () => {
    expect(V.bullish.every((x) => x.dir === 1)).toBe(true);
    expect(V.bearish.every((x) => x.dir === -1)).toBe(true);
    const x = V.all[0];
    if (x) {
      const copy: MissedItem = { ...x, tf: x.tf === 5 ? 10 : 5, stage: "WATCH" };
      expect(dedupeMoves([x, copy])).toHaveLength(1);
      expect(dedupeMoves([x, { ...copy, family: x.family === "stairUp" ? "bullImpulse" : "stairUp" }])).toHaveLength(2);
    }
  });
  test("it never makes a CALL or PUT and never reads the validated strategy", () => {
    expect(JSON.stringify(V)).not.toMatch(/\b(CALL|PUT|approved|strike)\b/);
    const dir = join(__dirname, "../utils/missedMove");
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src).not.toMatch(/import [^;]*(validated|from "\.\.\/base\/|from "\.\.\/structure\/)/);
      // From the strategy module it takes only the shared finished-candle builder.
      for (const m of src.matchAll(/import (.+) from "\.\.\/strategy\/live";/g)) expect(m[1]).toBe("{ finishedBars }");
    }
    expect(MISSED_AUDIT.verdict === "NOT YET AUDITED" || MISSED_AUDIT.verdict.startsWith("NOT VALIDATED") || MISSED_AUDIT.verdict.startsWith("DETECTION IMPROVED")).toBe(true);
  });
});

describe("no look-ahead, no repainting (random candles with session gaps)", () => {
  const bars = walk(1300, 7);
  const s = makeSeries(bars, 5);
  const lv = levelsMemo(s);
  const scans: { t: number; xs: ReturnType<typeof scanMissedMove> }[] = [];
  for (let t = 30; t < bars.length; t++) scans.push({ t, xs: scanMissedMove(s, t, lv) });
  test("the scan at candle t is the same on candles cut at t", () => {
    for (const t of [200, 431, 777, 1001, 1299]) {
      const cut = makeSeries(bars.slice(0, t + 1), 5);
      expect(JSON.stringify(scanMissedMove(cut, t, levelsMemo(cut)))).toBe(JSON.stringify(scans.find((x) => x.t === t)!.xs));
    }
  });
  test("a stage time never moves, a reading first appears at its first stage, and a reading that ended never comes back", () => {
    const seen = new Map<string, { idx: Record<string, number | null>; gone: boolean }>();
    let readings = 0;
    for (const { t, xs } of scans) {
      const now = new Set(xs.map((x) => x.key));
      for (const x of xs) {
        const prev = seen.get(x.key);
        if (!prev) {
          readings++;
          expect(Math.min(...Object.values(x.idx).map((v) => v ?? Infinity))).toBe(t);
          seen.set(x.key, { idx: { ...x.idx }, gone: false });
          continue;
        }
        expect(prev.gone).toBe(false);
        for (const [k, v] of Object.entries(prev.idx)) if (v !== null) expect(x.idx[k as keyof typeof x.idx]).toBe(v);
        for (const [k, v] of Object.entries(x.idx)) if (v !== null && prev.idx[k] === null) expect(v).toBe(t);
        prev.idx = { ...x.idx };
      }
      for (const [k, v] of seen) if (!now.has(k)) v.gone = true;
    }
    expect(readings).toBeGreaterThan(50);
  });
  test("replay: stage times seen candle by candle equal the ones a single scan reports at the end", () => {
    const last = scans[scans.length - 1].xs;
    for (const x of last)
      for (const [k, v] of Object.entries(x.idx))
        if (v !== null) {
          const first = scans.find((q) => q.xs.some((y) => y.key === x.key && y.idx[k as keyof typeof y.idx] !== null))!;
          expect(first.t).toBe(v);
        }
  });
});

describe("server paper records (same engine, append-only, idempotent)", () => {
  const view = (over: Partial<MissedItem>, price = 100, asOf = DAY0 + 3_600_000): MissedView => {
    const x = { ...V.all[0], sym: "CRUDEOIL", tf: 15, key: "bullImpulse|1", family: "bullImpulse", dir: 1, stage: "EARLY", at: { WATCH: null, EARLY: asOf, CONFIRMED: null, EXTENDED: null }, confirm: 101, invalidation: 99, zone: null, ...over } as MissedItem;
    return { ...V, contract: "CRUDEOIL FUT", asOf, price, atrH: 2, stale: false, all: [x] };
  };
  const bar = (t: number, h: number, l: number): Bar => ({ t, o: (h + l) / 2, h, l, c: (h + l) / 2, v: 1 });
  test("a reading becomes one record with its stage times; the same scan again changes nothing", () => {
    const a = mergeMissed([], view({}), [], DAY0 + 3_660_000, true);
    expect(a.created).toEqual(["CRUDEOIL|15|bullImpulse|1"]);
    expect(a.records[0].stages.EARLY).toBe(DAY0 + 3_600_000);
    expect(a.records[0].entry).toBe(100);
    expect(a.records[0].entryStage).toBe("EARLY");
    const b = mergeMissed(a.records, view({}), [], DAY0 + 3_720_000, true);
    expect(b.changed).toBe(false);
    expect(JSON.stringify(b.records)).toBe(JSON.stringify(a.records));
  });
  test("the entry is the price when the server first saw EARLY -- never back-dated -- and stage times are never rewritten", () => {
    const w = mergeMissed([], view({ stage: "WATCH", at: { WATCH: DAY0, EARLY: null, CONFIRMED: null, EXTENDED: null } }), [], DAY0 + 60_000, true);
    expect(w.records[0].entry).toBeNull();
    const e = mergeMissed(w.records, view({ at: { WATCH: DAY0 + 999, EARLY: DAY0 + 3_600_000, CONFIRMED: null, EXTENDED: null } }, 104), [], DAY0 + 3_700_000, true);
    expect(e.records[0].stages.WATCH).toBe(DAY0);
    expect(e.records[0].entry).toBe(104);
    expect(e.entered).toHaveLength(1);
  });
  test("first seen already EXTENDED: no entry (do not chase)", () => {
    const r = mergeMissed([], view({ stage: "EXTENDED", at: { WATCH: null, EARLY: DAY0, CONFIRMED: DAY0, EXTENDED: DAY0 } }), [], DAY0 + 60_000, true).records[0];
    expect(r.entry).toBeNull();
    expect(r.outcome).toBe("NO_ENTRY");
  });
  test("outcomes on the 5-minute candles after the entry: +1.5 ATR first, -1 ATR first (both in one candle = adverse), or neither in 144", () => {
    const start = mergeMissed([], view({}), [], DAY0 + 3_660_000, true).records;
    const t = DAY0 + 3_600_000;
    expect(mergeMissed(start, null, [bar(t, 101, 99.5), bar(t + 300_000, 103.1, 100)], t + 700_000, true).records[0].outcome).toBe("TARGET");
    expect(mergeMissed(start, null, [bar(t, 103.5, 97.9)], t + 400_000, true).records[0].outcome).toBe("STOP");
    const flat = Array.from({ length: OUTCOME.bars }, (_, i) => bar(t + i * 300_000, 100.5, 99.5));
    const done = mergeMissed(start, null, flat, t + 200 * 300_000, true).records[0];
    expect(done.outcome).toBe("TIMEOUT");
    expect(done.mfe).toBe(0.25);
    // Folding the same candles again adds nothing.
    expect(mergeMissed([done], null, flat, t + 201 * 300_000, true).changed).toBe(false);
  });
  test("a watch that ends closes as NO_ENTRY; a stale scan closes nothing; after the bell open watches close", () => {
    const w = mergeMissed([], view({ stage: "WATCH", at: { WATCH: DAY0, EARLY: null, CONFIRMED: null, EXTENDED: null } }), [], DAY0 + 60_000, true).records;
    expect(mergeMissed(w, { ...view({}), all: [], stale: true }, [], DAY0 + 120_000, true).records[0].outcome).toBeNull();
    expect(mergeMissed(w, { ...view({}), all: [] }, [], DAY0 + 120_000, true).records[0].outcome).toBe("NO_ENTRY");
    expect(mergeMissed(w, null, [], DAY0 + 120_000, false).records[0].reason).toMatch(/market closed/);
  });
  test("ids carry market, timeframe and episode; the summary gives no rate under 30 finished entries", () => {
    expect(missedId({ sym: "NATURALGAS", tf: 60, key: "stairUp|5" })).toBe("NATURALGAS|60|stairUp|5");
    const rec = (o: MissedRecord["outcome"], i: number) => ({ id: String(i), entry: 1, outcome: o }) as MissedRecord;
    expect(paperSummary(Array.from({ length: 29 }, (_, i) => rec("TARGET", i))).hit).toBeNull();
    expect(paperSummary(Array.from({ length: 30 }, (_, i) => rec(i % 3 ? "STOP" : "TARGET", i))).hit).toBe(33.3);
  });
});

describe("missed move autopsy", () => {
  test("too little history: nothing claimed", () => {
    expect(missedAutopsy(C5.slice(0, 300), undefined, END)).toBeNull();
  });
  test("each recent major move gets a status, a shape and measurable reasons -- never a claim it was predictable", () => {
    const long = candles(30, 11);
    const end = Date.parse(long[long.length - 1].date) + 300_000;
    const a = missedAutopsy(long, undefined, end + 1000)!;
    expect(a).not.toBeNull();
    expect(a.major.n).toBe(a.major.b75 + a.major.late + a.major.missed);
    expect(a.major.b25 <= a.major.b50 && a.major.b50 <= a.major.b75).toBe(true);
    for (const r of a.rows) {
      expect(["before 25%", "before 50%", "before 75%", "late", "missed"]).toContain(r.status);
      if (r.status === "missed" || r.status === "late") expect(r.why).toBeTruthy();
      if (r.first) expect(r.first.at).toBeGreaterThanOrEqual(r.startT);
    }
  });
});
