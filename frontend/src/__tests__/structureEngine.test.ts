import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Candle } from "../types";
import { structureEngine, conflictOf } from "../utils/structure/engine";
import { WEIGHTS } from "../utils/structure/score";

// The structure engine end to end on hand-made 5-minute candles (made-up prices, never results).
const T0 = Date.parse("2026-11-02T03:30:00Z");
function candles(points: number[], per = 6, v = 100): Candle[] {
  const out: Candle[] = [];
  let prev = points[0];
  for (let k = 1; k < points.length; k++)
    for (let j = 1; j <= per; j++) {
      const c = points[k - 1] + ((points[k] - points[k - 1]) * j) / per;
      out.push({ date: new Date(T0 + out.length * 300_000).toISOString(), open: prev, high: Math.max(prev, c) + 0.3, low: Math.min(prev, c) - 0.3, close: c, volume: v });
      prev = c;
    }
  return out;
}
const more = (c: Candle[], rows: number[][], v = 100) => rows.reduce<Candle[]>((acc, [o, h, l, cl]) => [...acc, { date: new Date(Date.parse(acc[acc.length - 1].date) + 300_000).toISOString(), open: o, high: h, low: l, close: cl, volume: v }], c);
const SHAPE = [103, 100, 106, 100.2, 105.8, 100.1, 106, 106, 103, 100.6, 104, 100.4, 105.5, 100.3, 106.2, 103, 100.6];
const C5 = more(candles([...SHAPE, ...SHAPE.map((x) => x + 0.2)]), [[100.6, 100.9, 99.7, 100.8], [100.8, 101.6, 100.6, 101.5]]);
const closeOf = (c: Candle[]) => Date.parse(c[c.length - 1].date) + 300_000;
const run = (c5: Candle[], now = closeOf(c5), marketOpen = true) => structureEngine({ sym: "CRUDEOIL", now, c5, marketOpen });

describe("structure engine", () => {
  test("a candle still forming is never used", () => {
    const now = Date.parse(C5[C5.length - 1].date) + 120_000;
    const v = run(C5, now);
    expect(v.asOf).toBe(Date.parse(C5[C5.length - 2].date) + 300_000);
    expect(v.price).toBe(C5[C5.length - 2].close);
  });
  test("a stale live feed pauses it; after the bell old data is not stale", () => {
    const v = run(C5, closeOf(C5) + 13 * 60_000);
    expect(v.stale).toBe(true);
    expect(v.items).toEqual([]);
    expect(v.note).toMatch(/paused/);
    expect(run(C5, closeOf(C5) + 13 * 60_000, false).stale).toBe(false);
  });
  test("no candles: DATA UNAVAILABLE, nothing shown", () => {
    const v = run([], T0);
    expect(v.note).toMatch(/DATA UNAVAILABLE/);
    expect(v.items).toEqual([]);
  });
  test("every reading is an observation (WATCH or CONFIRMED structure), NOT VALIDATED, with no approval or signal field", () => {
    const v = run(C5);
    expect(v.all.length).toBeGreaterThan(0);
    for (const x of v.all) {
      expect(x.category).toBe(x.stage === "CANDIDATE" ? "CONFIRMED" : "WATCH");
      expect(x.evidence.status).toBe("NOT VALIDATED");
      expect("approved" in x).toBe(false);
      expect(x.score.total).toBeGreaterThanOrEqual(0);
      expect(x.score.total).toBeLessThanOrEqual(100);
    }
  });
  test("bullish and bearish lists keep their own direction, one per structure, support rallies / resistance reversals first", () => {
    const v = run(C5);
    const rank = { CANDIDATE: 4, EARLY: 3, WATCH: 2, EXTENDED: 1 } as const;
    for (const [list, d, lead] of [[v.bullish, 1, "supportReversal"], [v.bearish, -1, "resistanceReversal"]] as const) {
      expect(list.length).toBeLessThanOrEqual(3);
      for (const x of list) expect(x.dir).toBe(d);
      for (let i = 1; i < list.length; i++) {
        const p = list[i - 1];
        const q = list[i];
        expect(rank[p.stage]).toBeGreaterThanOrEqual(rank[q.stage]);
        if (rank[p.stage] === rank[q.stage] && q.family === lead) expect(p.family).toBe(lead);
      }
    }
    expect(v.bullish.length + v.bearish.length).toBeGreaterThan(0);
  });
  test("key levels against the LATEST price: strong supports below, resistances above, zones it is inside apart", () => {
    const v = run(C5);
    const price = v.price!;
    for (const z of v.levels.supports) expect(z.upper).toBeLessThan(price);
    for (const z of v.levels.resistances) expect(z.lower).toBeGreaterThan(price);
    for (const z of v.levels.inside) expect(z.lower <= price && z.upper >= price).toBe(true);
    const s = v.levels.supports;
    if (s.length === 2) expect(s[0].upper).toBeGreaterThanOrEqual(s[1].upper);
    expect(v.levels.supports.length + v.levels.resistances.length + v.levels.inside.length).toBeGreaterThan(0);
  });
  test("one card per structure: no two shown cards point the same way from overlapping zones", () => {
    const { items } = run(C5);
    expect(items.length).toBeLessThanOrEqual(4);
    for (const p of items) for (const q of items) if (p !== q && p.dir === q.dir) expect(p.zone.upper < q.zone.lower - 0.25 * p.atr || q.zone.upper < p.zone.lower - 0.25 * p.atr).toBe(true);
  });
  test("no volume data scores the volume part as unavailable (null, adds nothing)", () => {
    const v = run(C5.map((c) => ({ ...c, volume: 0 })));
    expect(v.all.length).toBeGreaterThan(0);
    for (const x of v.all) expect(x.score.parts.volume).toBeNull();
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBe(100);
  });
  test("all six timeframes are reported; too little history is 'unknown', not guessed", () => {
    const v = run(C5);
    expect(v.rows.map((r) => r.tf)).toEqual([5, 10, 15, 30, 60, 240]);
    for (const r of v.rows) if (r.bars < 60) expect(r.trend).toBe("unknown");
  });
  test("a higher-timeframe conflict is shown, not used to hide the setup", () => {
    expect(conflictOf(1, [{ tf: 60, trend: "up" }, { tf: 240, trend: "down" }])).toMatch(/Partly counter-trend: 4h/);
    expect(conflictOf(-1, [{ tf: 240, trend: "up" }])).toMatch(/^Counter-trend/);
    expect(conflictOf(1, [{ tf: 240, trend: "up" }])).toBeNull();
  });
  test("independent of the validated engine: no structure file reads validated.ts, records, pushes or fetches", () => {
    const dir = join(__dirname, "../utils/structure");
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src).not.toMatch(/from\s+"[^"]*(strategy\/validated|happyRecord|push|optionIntel|approved)[^"]*"/);
      expect(src).not.toMatch(/\b(sendPush|notify|fetch)\s*\(/);
    }
  });
  test("the validated strategy engine and the server never read the structure engine", () => {
    const strat = join(__dirname, "../utils/strategy");
    const files = [...readdirSync(strat).map((f) => join(strat, f)), join(__dirname, "../../../src/happyCron.ts"), join(__dirname, "../../../src/cron.ts"), join(__dirname, "../../../src/routes.ts")];
    for (const f of files) expect(readFileSync(f, "utf8")).not.toMatch(/utils\/structure/);
  });
  test("the panel never shows a CALL or PUT signal, an option strike or a paper signal", () => {
    for (const f of ["StructureBox.tsx", "StructureCard.tsx", "structureLook.ts", "StructureAudit.tsx"]) {
      const src = readFileSync(join(__dirname, "../components/happy", f), "utf8");
      expect(src).not.toMatch(/(CALL|PUT) (setup|signal)"|VALIDATED PAPER SIGNAL|optionIntel|\bCE\b|\bPE\b|Stop \$|Reward\/risk/);
    }
    expect(readFileSync(join(__dirname, "../components/happy/structureLook.ts"), "utf8")).toMatch(/NOT VALIDATED – OBSERVATION ONLY/);
  });
});
