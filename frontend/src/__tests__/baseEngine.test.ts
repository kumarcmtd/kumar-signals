import { describe, expect, test } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Candle } from "../types";
import { baseEngine, conflictOf } from "../utils/base/engine";
import { cleanCandles, missingCandles } from "../utils/base/dataCheck";
import { FEATURES, rankOf } from "../utils/base/features";
import { BASE_AUDIT } from "../utils/base/baseFacts";

// The base engine end to end on made-up 5-minute candles (never results).
const DAY0 = Date.parse("2026-11-02T03:30:00Z");
let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const C5: Candle[] = [];
let p = 6000;
let drift = 0;
for (let d = 0; d < 12; d++)
  for (let i = 0; i < 174; i++) {
    if (i % 40 === 0) drift = (rnd() - 0.5) * 2;
    const o = p;
    const c = o + drift + (rnd() - 0.5) * 6;
    C5.push({ date: new Date(DAY0 + d * 86_400_000 + i * 300_000).toISOString(), open: o, high: Math.max(o, c) + rnd() * 2, low: Math.min(o, c) - rnd() * 2, close: c, volume: 500 + Math.floor(rnd() * 300) });
    p = c;
  }
const END = Date.parse(C5[C5.length - 1].date) + 300_000;
const run = (c5: Candle[], now = END + 30_000, marketOpen = true) => baseEngine({ sym: "CRUDEOIL", now, c5, marketOpen });
const V = run(C5);

describe("base engine", () => {
  test("every timeframe 5m to 4h gets its own row, judged on its own", () => {
    expect(V.rows.map((r) => r.tf)).toEqual([5, 10, 15, 30, 60, 240]);
    for (const r of V.rows) {
      if (r.bull) expect(r.bull.tf).toBe(r.tf);
      if (r.bear) expect(r.bear.tf).toBe(r.tf);
    }
  });
  test("a candle still forming is never used", () => {
    const mid = run(C5, END - 120_000);
    expect(mid.asOf).toBe(END - 300_000);
  });
  test("duplicate candles are dropped (same readings), malformed ones ignored -- and both are reported", () => {
    const messy = [...C5.slice(0, 500), ...C5.slice(400, 500), ...C5.slice(500), { ...C5[10], high: 1, low: 2 }];
    const v = run(messy);
    expect(v.data.duplicates).toBe(100);
    expect(v.data.malformed).toBe(1);
    expect(JSON.stringify(v.all)).toBe(JSON.stringify(V.all));
    expect(v.warnings.join(" ")).toMatch(/100 duplicate candles dropped/);
  });
  test("missing 5-minute candles are counted and warned about, never filled in", () => {
    const gap = C5.filter((_, i) => !(i > C5.length - 40 && i <= C5.length - 34));
    expect(run(gap).data.missing).toBe(6);
    expect(run(gap).warnings.join(" ")).toMatch(/6 missing 5-minute candles/);
    expect(missingCandles(C5, 5, END)).toBe(0);
    expect(cleanCandles(undefined).candles).toEqual([]);
  });
  test("a stale feed pauses it; no candles is DATA UNAVAILABLE", () => {
    const v = run(C5, END + 30 * 60_000);
    expect(v.stale).toBe(true);
    expect(v.all).toHaveLength(0);
    expect(v.note).toMatch(/paused/);
    expect(run([]).note).toMatch(/DATA UNAVAILABLE/);
    expect(run(C5, END + 30 * 60_000, false).stale).toBe(false);
  });
  test("a sudden-volatility candle is flagged", () => {
    const last = C5[C5.length - 1];
    const shock = [...C5.slice(0, -1), { ...last, high: last.close + 40, low: last.close - 40 }];
    expect(run(shock).warnings.join(" ")).toMatch(/Sudden volatility/);
  });
  test("the time shown is never later than the data and a WATCH says since when", () => {
    for (const x of V.all) {
      expect(x.seenAt).toBeLessThanOrEqual(V.asOf!);
      expect(x.at).toBeLessThanOrEqual(V.asOf!);
    }
  });
  test("a higher-timeframe conflict is said plainly, never used to hide a reading", () => {
    expect(conflictOf(1, [{ tf: 60, trend: "up" }, { tf: 240, trend: "down" }])).toMatch(/^4h trend down/);
    expect(conflictOf(1, [{ tf: 240, trend: "up" }])).toBeNull();
  });
  test("no score until the audit has fitted it and it held up on untouched years; a rank is not a probability", () => {
    expect(FEATURES).toHaveLength(12);
    if (!BASE_AUDIT.scoreOk) for (const x of V.all) expect(x.rank).toBeNull();
    const m = { w: [0, ...FEATURES.map(() => 1)], q: Array.from({ length: 21 }, (_, i) => i * 0.6) };
    expect(rankOf(m, FEATURES.map(() => 0))).toBe(0);
    expect(rankOf(m, FEATURES.map(() => 1))).toBe(100);
  });
  test("no CALL or PUT wording in anything it outputs", () => {
    expect(JSON.stringify(V)).not.toMatch(/\b(CALL|PUT|BUY|SELL|buy now|sell now)\b/);
  });
  test("independent: no base file reads the validated engine, records, pushes or fetches", () => {
    const dir = join(__dirname, "../utils/base");
    for (const f of readdirSync(dir)) {
      const src = readFileSync(join(dir, f), "utf8");
      expect(src).not.toMatch(/from\s+"[^"]*(strategy\/validated|happyRecord|push|optionIntel|approved|\/api)[^"]*"/);
      expect(src).not.toMatch(/\b(sendPush|notify|fetch)\s*\(/);
    }
  });
  test("the validated strategy engine, the radar, the structure engine and the server never read the base engine", () => {
    const dirs = ["../utils/strategy", "../utils/radar", "../utils/structure"].map((d) => join(__dirname, d));
    const files = [...dirs.flatMap((d) => readdirSync(d).map((f) => join(d, f))), ...["happyCron.ts", "cron.ts", "routes.ts", "radarCron.ts"].map((f) => join(__dirname, "../../../src", f))];
    for (const f of files) expect(readFileSync(f, "utf8")).not.toMatch(/utils\/base\//);
  });
  test("the panel is labelled NOT VALIDATED – OBSERVATION ONLY and never shows a CALL or PUT signal or an option strike", () => {
    for (const f of ["BaseBox.tsx", "BaseCard.tsx", "baseLook.ts"]) {
      const src = readFileSync(join(__dirname, "../components/happy", f), "utf8");
      expect(src).not.toMatch(/(CALL|PUT) (setup|signal)"|VALIDATED PAPER SIGNAL|optionIntel|\bCE\b|\bPE\b|Stop \$|Reward\/risk|[Bb]uy now|[Ss]ell now/);
    }
    expect(readFileSync(join(__dirname, "../components/happy/BaseBox.tsx"), "utf8")).toMatch(/NOT_VALIDATED/);
    const page = readFileSync(join(__dirname, "../pages/AiHappy.tsx"), "utf8");
    expect(page.indexOf("<BaseBox")).toBeGreaterThan(page.indexOf("<StructureBox"));
    expect(page).toMatch(/<ModuleGuard name="Base accumulation & early rally intelligence">\s*<BaseBox/);
  });
});
