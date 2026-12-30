// AI-BEST V2 release safety: all six engine-market thresholds stay null, a confirmed underlying opportunity is shown
// while execution stays blocked and nothing is recorded, V1 is independent of V2, AI-BEST is isolated from Ai
// Happy, no broker order exists, and every V2 entry point sits behind FEATURES.AI_BEST_V2. Made-up prices only.
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Candle, OptionsAnalytics } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { b76 } from "../utils/strategy/black76";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import { DEFAULT_SETTINGS, EMPTY_DAY } from "../utils/aiBest/risk";
import { bestEngine } from "../utils/aiBest/engine";
import { dayStateOf, type BestSignal } from "../utils/aiBest/history";
import { bestV2 } from "../utils/aiBestV2/engineV2";
import { dayOf, signalV2Of } from "../utils/aiBestV2/historyV2";
import { THRESHOLDS } from "../utils/aiBestV2/thresholds";
import { AI_BEST_V2_FACTS } from "../utils/aiBestV2/factsV2";
import { FEATURES } from "../config/features";
import { completeCandles, dataTime, SERVER_CACHE_MARGIN_MS } from "../utils/aiBestV2/reliability";

const ROOT = join(__dirname, "../../..");
const NOW = Date.parse("2026-12-22T08:30:00Z");
function chain(F: number, step: number, sym: string): OptionsAnalytics {
  const rows = Array.from({ length: 13 }, (_, i) => {
    const K = Math.round(F / step) * step + (i - 6) * step;
    const leg = (call: boolean) => { const p = b76(F, K, 15 / 252, 0.35, call); return { ltp: p, oi: 9000, iv: 35, volume: 6000, change: 0, changePercent: 0, bid: p * 0.998, ask: p * 1.002 }; };
    return { strike: K, call: leg(true), put: leg(false) };
  });
  return { symbol: sym, tradingSymbol: `${sym} FUT`, expiry: "2027-01-15", spot: F, atmStrike: null, pcr: null, bias: "neutral", support: null, resistance: null, maxPain: null, rows } as unknown as OptionsAnalytics;
}
function market(sessions: number, endMs: number, base: number, step: number, seed0: number): Candle[] {
  let seed = seed0; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = []; let p = base; const IST = 5.5 * 3600_000;
  let day = Math.floor((endMs + IST) / 86_400_000); const days: number[] = [];
  while (days.length < sessions) { const wd = new Date(day * 86_400_000).getUTCDay(); if (wd !== 0 && wd !== 6) days.unshift(day); day--; }
  let vel = 0;
  for (const d of days) {
    const open = d * 86_400_000 - IST + 9 * 3600_000;
    for (let m = 0; m < 870; m++) {
      const t = open + m * 60_000; if (t + 60_000 > endMs) break;
      const o = p; vel = 0.85 * vel + (rnd() - 0.5) * step; p += vel;
      out.push({ date: new Date(t).toISOString(), open: o, high: Math.max(o, p) + rnd() * step * 0.3, low: Math.min(o, p) - rnd() * step * 0.3, close: p, volume: 100 + Math.round(rnd() * 400) });
    }
  }
  return out;
}

const SYMS = [
  { sym: "CRUDEOIL" as const, base: 6000, step: 4, strike: 50, lot: 100 },
  { sym: "NATURALGAS" as const, base: 330, step: 0.4, strike: 5, lot: 1250 },
];

describe("thresholds: all six engine-market combinations are null", () => {
  test("Crude A/B/C and Natural Gas A/B/C", () => {
    const six = SYMS.flatMap(({ sym }) => (["A", "B", "C"] as const).map((e) => [sym, e, THRESHOLDS[sym][e]] as const));
    expect(six).toHaveLength(6);
    for (const [, , th] of six) expect(th).toBeNull();
    for (const { sym } of SYMS) expect(AI_BEST_V2_FACTS.markets[sym].validated).toBe(false);
  });
});

describe("a confirmed underlying opportunity is displayed, but execution stays blocked and nothing is recorded", () => {
  for (const s of SYMS) {
    test(`${s.sym}: 100 ticks over a session`, () => {
      const m1 = market(25, NOW + 6 * 3600_000, s.base, s.step, s.sym === "CRUDEOIL" ? 3 : 9);
      let confirmed = 0;
      let controlPassed = 0;
      for (let k = 0; k < 100; k++) {
        const now = NOW - 4 * 3600_000 + k * 6 * 60_000;
        const upto = m1.filter((c) => Date.parse(c.date) + 60_000 <= now + 30_000); // includes the forming minute
        const c5 = resampleCandles(upto, 5);
        const F = upto[upto.length - 1].close;
        const input = { sym: s.sym, now, m1: upto.slice(-1800), m1FetchedAt: now, c5, c5FetchedAt: now, c30: resampleCandles(upto, 30), chain: chain(F, s.strike, s.sym), chainAt: now - 10_000, news: [], lot: s.lot, settings: DEFAULT_SETTINGS, day: EMPTY_DAY };
        const v = bestV2(input);
        for (const d of v.all) expect(d.exec.executable).toBe(false);
        expect(v.status).not.toBe("EXECUTABLE PAPER SIGNAL");
        expect(v.headline).not.toMatch(/\b(BUY|SELL)\b/);
        expect(signalV2Of(v, false, DEFAULT_COSTS, 0)).toBeNull();
        const c = v.combined;
        if (c && c.opp.stage === "CONFIRMED" && !c.opp.extended) {
          confirmed++;
          expect(v.status).toBe("PRICE CONFIRMED — EXECUTION BLOCKED");
          expect(c.exec.blockedBy.join(" | ")).toMatch(/not validated for execution/);
          // Control: with a (test-only) threshold of 0 the "not validated" check is the one that goes away.
          const ctl = bestV2({ ...input, thresholds: { A: 0, B: 0, C: 0 } });
          const same = ctl.all.find((d) => d.opp.engine === c.opp.engine && d.opp.id === c.opp.id && d.opp.side === c.opp.side && d.opp.tf === c.opp.tf);
          if (same && !same.exec.blockedBy.some((b) => /not validated/.test(b))) controlPassed++;
        }
      }
      expect(confirmed).toBeGreaterThan(0); // the test is not vacuous
      expect(controlPassed).toBeGreaterThan(0);
    }, 120_000);
  }
});

describe("V1 is independent of V2", () => {
  test("running V2 changes nothing in V1's output (no shared state)", () => {
    const m1 = market(25, NOW, 6000, 4, 5);
    const input = { sym: "CRUDEOIL" as const, now: NOW, m1: m1.slice(-1800), c5: resampleCandles(m1, 5), c30: resampleCandles(m1, 30), chain: chain(m1[m1.length - 1].close, 50, "CRUDEOIL"), chainAt: NOW - 10_000, news: [], lot: 100, settings: DEFAULT_SETTINGS, day: EMPTY_DAY };
    const before = JSON.stringify(bestEngine(input));
    for (let k = 0; k < 20; k++) bestV2({ ...input, now: NOW - k * 60_000, m1FetchedAt: NOW, c5FetchedAt: NOW });
    expect(JSON.stringify(bestEngine(input))).toBe(before);
  });
  test("V1's day book ignores V2 records entirely", () => {
    const v1 = { id: "a", sym: "CRUDEOIL", at: NOW - 3600_000, status: "stop", pnlRs: -1500, exitAt: NOW - 3000_000 } as unknown as BestSignal;
    const v2 = { id: "b", sym: "CRUDEOIL", at: NOW - 1800_000, status: "open", v2: { engine: "A", id: "orb", label: "x" } } as unknown as BestSignal;
    expect(JSON.stringify(dayOf([v1, v2], NOW, false))).toBe(JSON.stringify(dayStateOf([v1], NOW)));
  });
});

describe("isolation and the switch (static checks of the source)", () => {
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
  const AIBEST = ["frontend/src/utils/aiBest", "frontend/src/utils/aiBestV2", "frontend/src/components/aiBest", "frontend/src/hooks/aiBest"].flatMap((d) => files(join(ROOT, d))).concat(["frontend/src/store/aiBestStore.ts", "frontend/src/pages/AiBest.tsx", "src/aiBest.ts"].map((f) => join(ROOT, f)));
  test("no AI-BEST file imports Ai Happy code, the shared app store, trade logs, the ledger or the cost store", () => {
    for (const f of AIBEST) for (const l of readFileSync(f, "utf8").split("\n").filter((x) => /^import /.test(x))) expect(l, f).not.toMatch(/happy|appStore|tradeLog|ledger|costStore|useStore\b/i);
  });
  test("AI-BEST persists under its own key only", () => {
    expect(readFileSync(join(ROOT, "frontend/src/store/aiBestStore.ts"), "utf8")).toMatch(/name: "ai-best-v1"/);
    expect(readFileSync(join(ROOT, "frontend/src/store/appStore.ts"), "utf8")).toMatch(/name: "kumar-signals-pro-store"/);
  });
  test("the app has no broker order placement anywhere (worker or frontend)", () => {
    const all = [...files(join(ROOT, "src")), ...files(join(ROOT, "frontend/src")).filter((f) => !f.includes("__tests__"))].filter((f) => /\.(ts|tsx)$/.test(f));
    for (const f of all) expect(readFileSync(f, "utf8"), f).not.toMatch(/order\/place|placeOrder|place_order|\/v[23]\/order|orders\/place/i);
  });
  test("every V2 entry point is behind FEATURES.AI_BEST_V2", () => {
    const hook = readFileSync(join(ROOT, "frontend/src/hooks/aiBest/useAiBest.ts"), "utf8");
    expect(hook).toMatch(/FEATURES\.AI_BEST_V2 && includeExtras \? bestV2\(/);
    expect(hook.match(/bestV2\(/g)?.length).toBe(1);
    expect(hook).toMatch(/const sig2 = v2 \? signalV2Of\(/);
    const page = readFileSync(join(ROOT, "frontend/src/pages/AiBest.tsx"), "utf8");
    const gate = page.indexOf("{FEATURES.AI_BEST_V2 && m.v2 && (");
    const end = page.indexOf("\n      )}", gate);
    expect(gate).toBeGreaterThan(0);
    expect(page.match(/<V2Panel /g)?.length).toBe(1);
    const at = page.indexOf("<V2Panel ");
    expect(at > gate && at < end).toBe(true);
    // The other V2 mentions on the page (header chip, "how it decides" lines) are each behind the same switch.
    expect(page).toMatch(/\{FEATURES\.AI_BEST_V2 && <span[^\n]*V2 engines/);
    expect(page).toMatch(/\{FEATURES\.AI_BEST_V2 && \(\n\s*<>\n\s*<li>• V2 runs beside it/);
    expect(typeof FEATURES.AI_BEST_V2).toBe("boolean");
  });
});

describe("data time: a candle counts as finished only if it ended by the time the exchange data was taken", () => {
  const c = (startMs: number): Candle => ({ date: new Date(startMs).toISOString(), open: 1, high: 1, low: 1, close: 1, volume: 1 });
  test("the server's data time wins; without it, the time received minus the cache margin", () => {
    expect(dataTime(NOW - 9_000, NOW)).toBe(NOW - 9_000);
    expect(dataTime(null, NOW)).toBe(NOW - SERVER_CACHE_MARGIN_MS);
    expect(dataTime(undefined, null)).toBeNull();
  });
  test("a minute still forming at the server is not taken as finished, even if the phone received it after its end", () => {
    const serverAt = NOW - 5_000; // the server's copy: 5 s before the minute ended
    const received = NOW + 2_000; // reached the phone 2 s after the minute's end
    const list = [c(NOW - 120_000), c(NOW - 60_000)]; // the second minute ends at NOW
    expect(completeCandles(list, 1, received, NOW + 2_000)).toHaveLength(2); // the old rule (receive time) took it
    expect(completeCandles(list, 1, dataTime(serverAt, received), NOW + 2_000)).toHaveLength(1);
    expect(completeCandles(list, 1, dataTime(null, received), NOW + 2_000)).toHaveLength(1); // margin, no server time
    expect(completeCandles(list, 1, dataTime(NOW + 1_000, received), NOW + 2_000)).toHaveLength(2); // server saw it end
  });
});
