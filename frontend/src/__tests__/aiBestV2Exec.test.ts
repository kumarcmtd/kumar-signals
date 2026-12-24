import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Candle, OptionsAnalytics } from "../types";
import { resampleCandles } from "../utils/candleResample";
import { b76 } from "../utils/strategy/black76";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import { pickOption } from "../utils/aiBest/options";
import { DEFAULT_SETTINGS, EMPTY_DAY } from "../utils/aiBest/risk";
import type { BestSignal } from "../utils/aiBest/history";
import { bestV2, type V2View } from "../utils/aiBestV2/engineV2";
import { executeV2, type ExecInput } from "../utils/aiBestV2/execute";
import { dayOf, resolveV2, signalV2Of } from "../utils/aiBestV2/historyV2";
import type { Opp } from "../utils/aiBestV2/kit";
import { completeCandles, reliability } from "../utils/aiBestV2/reliability";
import { THRESHOLDS } from "../utils/aiBestV2/thresholds";
import { FEATURES } from "../config/features";

// Made-up prices and quotes throughout -- never results.
const NOW = Date.parse("2026-12-22T08:30:00Z"); // Tuesday 14:00 IST, MCX open
const EXPIRY = "2027-01-15";

function chain(F: number, step: number, spread = 0.4): OptionsAnalytics {
  const rows = Array.from({ length: 11 }, (_, i) => {
    const K = Math.round(F / step) * step + (i - 5) * step;
    const leg = (call: boolean) => {
      const p = b76(F, K, 15 / 252, 0.35, call);
      return { ltp: p, oi: 8000, iv: 35, volume: 5000, change: 0, changePercent: 0, bid: p * (1 - spread / 200), ask: p * (1 + spread / 200) };
    };
    return { strike: K, call: leg(true), put: leg(false) };
  });
  return { symbol: "CRUDEOIL", tradingSymbol: "CRUDEOIL FUT", expiry: EXPIRY, spot: F, atmStrike: null, pcr: null, bias: "neutral", support: null, resistance: null, maxPain: null, rows } as unknown as OptionsAnalytics;
}
function market(sessions: number, endMs: number): Candle[] {
  let seed = 7;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = [];
  let p = 6000;
  const IST = 5.5 * 3600_000;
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
      if (t + 60_000 > endMs + 30 * 60_000) break;
      const o = p;
      p += (rnd() - 0.5) * 6;
      out.push({ date: new Date(t).toISOString(), open: o, high: Math.max(o, p) + rnd() * 2, low: Math.min(o, p) - rnd() * 2, close: p, volume: 100 + Math.round(rnd() * 400) });
    }
  }
  return out;
}

const opp: Opp = { engine: "B", id: "rejection", side: "CE", tf: 5, stage: "CONFIRMED", detectedAt: NOW - 600_000, confirmedAt: NOW - 60_000, trigger: "5m close above 6010", triggerPrice: 6010, price: 6012, invalidation: 5995, origin: 5998, level: null, evidence: [], risks: ["made-up"], relVol: 1.5, extended: false, body: 0.8, loc: 0.9 };
const okPick = () => pickOption("CRUDEOIL", "CE", chain(6012, 50), NOW - 20_000, 6012, NOW);
const base = (over: Partial<ExecInput> = {}): ExecInput => ({
  opp,
  score: { opportunity: 80, parts: [], catalyst: { key: "catalyst", label: "Catalyst", value: 50, why: [] }, liquidity: { key: "liquidity", label: "Option liquidity", value: 80, why: [] } },
  plan: { entry: 6012, stop: 5995, t1: 6022, target: 6032, stopAtr5: 1.7, targetAtr5: 2, targetKind: "atr", holdMin: 20, timeExitMin: 30, opt: null, ok: true, problems: [], notes: [] },
  pick: okPick(),
  session: { open: true, lastEntryPassed: false, eiaBlock: false },
  rel: [{ label: "1-minute data fresh (≤ 3 min)", ok: true, detail: "ok", critical: true }],
  risk: [],
  threshold: 0,
  catalystAgainst: null,
  ...over,
});

describe("execution is separate from detection", () => {
  test("with everything in order (and a trained threshold) it is an EXECUTABLE PAPER SIGNAL", () => {
    expect(okPick().chosen).not.toBeNull();
    expect(executeV2(base()).status).toBe("EXECUTABLE PAPER SIGNAL");
  });
  test("an untrained engine is DETECTION ONLY: confirmed, but execution blocked with the reason", () => {
    const x = executeV2(base({ threshold: null }));
    expect(x.status).toBe("PRICE CONFIRMED — EXECUTION BLOCKED");
    expect(x.blockedBy[0]).toMatch(/not validated/);
  });
  test("stale candles block execution, never the detection", () => {
    const x = executeV2(base({ rel: [{ label: "1-minute data fresh (≤ 3 min)", ok: false, detail: "last complete candle ended 6 min ago", critical: true }] }));
    expect(x.executable).toBe(false);
    expect(x.status).toBe("PRICE CONFIRMED — EXECUTION BLOCKED");
  });
  test("a missing chain or a wide spread blocks the option, and says so", () => {
    const none = executeV2(base({ pick: pickOption("CRUDEOIL", "CE", null, null, 6012, NOW) }));
    expect(none.blockedBy.join(" ")).toMatch(/Option execution blocked/);
    const wide = pickOption("CRUDEOIL", "CE", chain(6012, 50, 6), NOW - 20_000, 6012, NOW);
    expect(wide.chosen).toBeNull();
    expect(executeV2(base({ pick: wide })).status).toBe("PRICE CONFIRMED — EXECUTION BLOCKED");
  });
  test("market closed, last 30 minutes, a catalyst against it or the daily limits each block execution", () => {
    expect(executeV2(base({ session: { open: false, lastEntryPassed: false, eiaBlock: false } })).executable).toBe(false);
    expect(executeV2(base({ session: { open: true, lastEntryPassed: true, eiaBlock: false } })).executable).toBe(false);
    expect(executeV2(base({ catalystAgainst: "made-up headline" })).executable).toBe(false);
    expect(executeV2(base({ risk: ["Daily loss limit reached"] })).executable).toBe(false);
  });
  test("a WATCH or an EXTENDED move is never executable", () => {
    expect(executeV2(base({ opp: { ...opp, stage: "WATCH", confirmedAt: null } })).status).toBe("WATCH");
    expect(executeV2(base({ opp: { ...opp, extended: true } })).status).toBe("EXTENDED — DO NOT CHASE");
  });
});

describe("live data: finished candles only", () => {
  const c = (min: number): Candle => ({ date: new Date(NOW - min * 60_000).toISOString(), open: 1, high: 1, low: 1, close: 1, volume: 1 });
  test("a candle still forming when the feed answered is not used, even after its end time passes", () => {
    const fetched = NOW - 30_000; // the 14:00 candle ends at 14:01; the feed answered at 13:59:30
    const got = completeCandles([c(3), c(2), c(1)], 1, fetched, NOW + 60_000);
    expect(got.map((x) => x.date)).toEqual([c(3).date, c(2).date]);
  });
  test("stale 1-minute data and an inverted quote are critical failures", () => {
    const rows = reliability({ now: NOW, sessionOpen: true, sessionStart: NOW - 5 * 3600_000, m1: [c(10)], m1FetchedAt: NOW, m1Error: null, last5End: NOW - 60_000, chain: chain(6000, 50), chainAt: NOW - 30_000, lotFromExchange: true, weatherAt: undefined, newsKnown: null });
    expect(rows.find((r) => r.label.startsWith("1-minute data fresh"))!.ok).toBe(false);
    const bad = chain(6000, 50);
    bad.rows[5].call.bid = 200;
    bad.rows[5].call.ask = 150;
    const r2 = reliability({ now: NOW, sessionOpen: true, sessionStart: NOW - 5 * 3600_000, m1: [c(2)], m1FetchedAt: NOW, m1Error: null, last5End: NOW - 60_000, chain: bad, chainAt: NOW - 30_000, lotFromExchange: true, weatherAt: undefined, newsKnown: null });
    expect(r2.find((r) => r.label.startsWith("Option chain"))!.ok).toBe(false);
  });
});

describe("bestV2 on a synthetic market", () => {
  const m1 = market(20, NOW);
  const input = { sym: "CRUDEOIL" as const, now: NOW, m1: m1.slice(-1800), m1FetchedAt: NOW, c5: resampleCandles(m1, 5), c5FetchedAt: NOW, c30: resampleCandles(m1, 30), chain: chain(m1[m1.length - 1].close, 50), chainAt: NOW - 20_000, news: [], lot: 100, settings: DEFAULT_SETTINGS, day: EMPTY_DAY };
  test("no candles = DATA UNAVAILABLE; a weekend = MCX CLOSED", () => {
    expect(bestV2({ ...input, m1: [], c5: [], c30: [] }).status).toBe("DATA UNAVAILABLE");
    expect(bestV2({ ...input, now: Date.parse("2026-12-26T08:30:00Z") }).status).toBe("MCX CLOSED");
  });
  test("no look-ahead: candles after `now` change nothing", () => {
    const cut = (c: Candle[]) => c.filter((x) => Date.parse(x.date) < NOW);
    expect(JSON.stringify(bestV2(input))).toBe(JSON.stringify(bestV2({ ...input, m1: cut(input.m1), c5: cut(input.c5), c30: cut(input.c30) })));
  });
  test("with the frozen thresholds nothing is ever executable, and no headline says BUY", () => {
    for (let k = 0; k < 30; k++) {
      const v = bestV2({ ...input, now: NOW - k * 9 * 60_000, m1FetchedAt: NOW - k * 9 * 60_000, c5FetchedAt: NOW - k * 9 * 60_000 });
      expect(v.all.some((d) => d.exec.executable)).toBe(false);
      expect(v.headline).not.toMatch(/^BUY/);
    }
  });
});

describe("history: one record per opportunity, separate books", () => {
  const view = (now: number, confirmedAt: number, executable = true) =>
    ({
      sym: "CRUDEOIL",
      now,
      price: 6012,
      combined: {
        opp: { ...opp, confirmedAt },
        exec: { executable },
        score: { opportunity: 80 },
        pick: { chosen: { label: "CRUDEOIL 6000 CE · 15 Jan 2027", strike: 6000, ivPct: 35, spreadPct: 0.4 }, expiry: EXPIRY, T: 15 / 252, F: 6012 },
        plan: { entry: 6012, stop: 5995, t1: 6022, target: 6032, timeExitMin: 30, opt: { buy: 150, targetPrem: 170, stopPrem: 140, qty: 100, netTarget: 1800, maxLoss: 1100 } },
      },
    }) as unknown as V2View;
  test("the same confirmed opportunity at a later tick gets the same id (recorded once); a new one gets a new id", () => {
    const a = signalV2Of(view(NOW, NOW - 60_000), false, DEFAULT_COSTS, 0)!;
    const b = signalV2Of(view(NOW + 15_000, NOW - 60_000), false, DEFAULT_COSTS, 0)!;
    expect(a.id).toBe(b.id);
    expect(signalV2Of(view(NOW, NOW), false, DEFAULT_COSTS, 0)!.id).not.toBe(a.id);
    expect(signalV2Of(view(NOW, NOW, false), false, DEFAULT_COSTS, 0)).toBeNull();
    expect(a.v2?.engine).toBe("B");
  });
  test("replay: stop, stop moved to cost after T1, target, time exit", () => {
    const s = signalV2Of(view(NOW, NOW - 60_000), false, DEFAULT_COSTS, 0)!;
    const bar = (min: number, l: number, h: number) => ({ t: NOW + min * 60_000, o: (l + h) / 2, h, l, c: (l + h) / 2, v: 1 });
    expect(resolveV2(s, [bar(0, 5994, 6010)], NOW + 120_000).status).toBe("stop");
    expect(resolveV2(s, [bar(0, 6008, 6023), bar(1, 6011, 6015)], NOW + 180_000).status).toBe("breakeven");
    expect(resolveV2(s, [bar(0, 6008, 6033)], NOW + 120_000).status).toBe("target");
    expect(resolveV2(s, [bar(0, 6008, 6015)], NOW + 120_000).status).toBe("open");
  });
  test("the existing engine's day and V2's day never share limits", () => {
    const old = { id: "o", sym: "CRUDEOIL", at: NOW - 600_000, status: "stop", pnlRs: -1000, exitAt: NOW - 300_000 } as unknown as BestSignal;
    const v2 = { ...old, id: "v", v2: { engine: "A", id: "orb", label: "x" } } as unknown as BestSignal;
    expect(dayOf([old, v2], NOW, false).trades).toBe(1);
    expect(dayOf([old, v2], NOW, true).trades).toBe(1);
  });
});

describe("rollback and independence", () => {
  test("V2 has its own switch, and the frozen thresholds keep every engine detection-only", () => {
    expect(typeof FEATURES.AI_BEST_V2).toBe("boolean");
    for (const sym of ["CRUDEOIL", "NATURALGAS"] as const) expect(Object.values(THRESHOLDS[sym]).every((t) => t === null)).toBe(true);
  });
  test("no V2 file imports Ai Happy's engines, stores or trade logs", () => {
    const dir = join(__dirname, "../utils/aiBestV2");
    for (const f of readdirSync(dir)) {
      const imports = readFileSync(join(dir, f), "utf8")
        .split("\n")
        .filter((l) => l.startsWith("import"));
      for (const l of imports) expect(l).not.toMatch(/happy|appStore|tradeLog|costStore/i);
    }
  });
});
