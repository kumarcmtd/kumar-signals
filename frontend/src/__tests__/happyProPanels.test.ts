import { describe, expect, test } from "vitest";
import { readTimeframes } from "../utils/happy/mtf";
import { optionsIntel, liquidityOf, NOT_IN_FEED } from "../utils/happy/optionsIntel";
import { tradePlan } from "../utils/happy/tradePlan";
import { happySignals, sideScores } from "../utils/audit/signals";
import { equityCurve, groupStats, hourLabel, proStats, weekLabel } from "../utils/audit/perfPro";
import { categorize, freshnessOf, newsItems, upcoming } from "../utils/happy/newsPro";
import { b76, tradingYears } from "../utils/strategy/black76";
import { DEFAULT_PLAN } from "../utils/twentyV3/riskPlan";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import { PRO_FACTS } from "../utils/audit/proFacts";
import { VALIDATED } from "../utils/strategy/validated";
import type { AuditCall } from "../utils/audit/performance";
import type { LiveSignal } from "../utils/strategy/live";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import type { Candle, OptionsAnalytics } from "../types";
import type { ScoredNewsArticle } from "../utils/newsScoring";

const IST = 5.5 * 3600_000;
function feed(days: number, drift = 0): Candle[] {
  let s = 3;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let p = 6000;
  const out: Candle[] = [];
  for (let d = 0, n = 0; n < days; d++) {
    const day = Date.UTC(2026, 9, 1) + d * 86_400_000;
    const wd = new Date(day).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    n++;
    for (let m = 540; m < 1410; m += 5) {
      const o = p;
      const c = o + drift + (rnd() - 0.5) * 8;
      out.push({ date: new Date(day + m * 60_000 - IST).toISOString(), open: o, high: Math.max(o, c) + rnd() * 3, low: Math.min(o, c) - rnd() * 3, close: c, volume: 1000 + Math.round(rnd() * 500) });
      p = c;
    }
  }
  return out;
}

describe("multi-timeframe read", () => {
  test("a steady climb reads up on every timeframe, with momentum, strength and S/R", () => {
    const c5 = feed(70, 1.2);
    const now = Date.parse(c5[c5.length - 1].date) + 6 * 60_000;
    const m = readTimeframes(c5, undefined, now);
    expect(m.tfs.map((t) => t.label)).toEqual(["5m", "10m", "15m", "30m", "1h", "4h"]);
    expect(m.bias).toBe(1);
    expect(m.up).toBeGreaterThanOrEqual(5);
    const h1 = m.tfs.find((t) => t.tf === 60)!;
    expect(h1.rsi).toBeGreaterThan(50);
    expect(h1.support).toBeLessThan(h1.resistance!);
    expect(m.regime1h?.trend).toMatch(/bull/);
  });
  test("too little history: no trend and no regime are invented", () => {
    const c5 = feed(2);
    const m = readTimeframes(c5, undefined, Date.parse(c5[c5.length - 1].date) + 6 * 60_000);
    expect(m.tfs.find((t) => t.tf === 240)!.trend).toBeNull();
    expect(m.regime1h).toBeNull();
  });
});

const now = Date.parse("2026-12-22T15:00:00+05:30");
function chain(F: number, spot: number): OptionsAnalytics {
  const T = tradingYears(now, "2027-01-15")!;
  const rows = [];
  for (let k = 5800; k <= 6400; k += 50) {
    const leg = (call: boolean) => ({ ltp: Math.round(b76(F, k, T, 0.35, call) * 10) / 10, oi: k === 6100 ? 50 : 5000, iv: 30, volume: 2000, change: null, changePercent: 4, delta: 0.5 });
    rows.push({ strike: k, call: leg(true), put: leg(false) });
  }
  return { symbol: "CRUDEOIL", tradingSymbol: "X", expiry: "2027-01-15", spot, atmStrike: Math.round(spot / 50) * 50, pcr: 0.9, bias: "neutral", support: 5900, resistance: 6300, maxPain: 6050, rows };
}

describe("options intelligence", () => {
  test("ATM +-2 at the live price, rupee Greeks, liquidity, and what the feed lacks", () => {
    const x = optionsIntel("CRUDEOIL", chain(6012, 5900), 6010, undefined, now)!;
    expect(x.atm).toBe(6000);
    expect(x.staleSpot).toBe(true);
    expect(x.rows.map((r) => r.strike)).toEqual([5900, 5950, 6000, 6050, 6100]);
    const atm = x.rows.find((r) => r.atm)!;
    expect(atm.ce.thetaRs).toBeLessThan(0);
    expect(atm.ce.vegaRs).toBeGreaterThan(0);
    expect(x.rows.find((r) => r.strike === 6100)!.ce.liquidity).toBe("poor"); // OI 50
    expect(x.unavailable).toEqual(NOT_IN_FEED);
    expect(x.premium.ce).toBeNull(); // no candles to compare with: never guessed
    expect(optionsIntel("CRUDEOIL", undefined, 6010, undefined, now)).toBeNull();
    expect(liquidityOf({ ltp: 10, oi: 5000, iv: null, volume: 500, change: null, changePercent: null })).toBe("thin");
  });
});

const signal = (): LiveSignal => ({
  config: VALIDATED[0],
  sym: "CRUDEOIL",
  side: "CE",
  strategy: "EMA momentum",
  regime: "trend",
  tf: 240,
  at: now,
  underlying: 6000,
  entryZone: [5990, 6015],
  stop: 5900,
  t1: 6100,
  t2: 6300,
  rr: 3,
  option: { strike: 6000, premium: 180, delta: 0.5, stop: 130, t1: 230, t2: 330 },
  reasons: [],
  higher: "",
  risks: [],
  levels: { futures: [6100, 6200, 6300], premium: [230, 280, 330], t2Locks: true },
  reward: { riskRs: 5200, rewardRs: 14700, costRs: 300, rr: 2.83 },
  premiumCheck: null,
  regime1h: "Strong bullish trend (ADX 31)",
  dataAt: now - 60_000,
});

describe("trade plan", () => {
  test("every field, sized by the plan, never more than it allows", () => {
    const p = tradePlan("CRUDEOIL", signal(), DEFAULT_PLAN)!;
    expect(p.direction).toMatch(/CALL/);
    expect(p.entryPremium[0]).toBeLessThan(p.entryPremium[1]);
    expect(p.targets.map((t) => t.name)).toEqual(["T1", "T2", "T3"]);
    expect(p.targets[1].action).toMatch(/stop moves up to T1/);
    expect(p.rrNet).toBe(2.83);
    // Rs 1,00,000 at 1% = Rs 1,000 a trade; one lot risks (180-130) x 100 + costs ~ Rs 5,197 -> no lots, said plainly.
    expect(p.lots.lots).toBe(0);
    expect(p.riskPerLotRs).toBeGreaterThan(5000);
    expect(p.riskPerLotRs).toBeLessThan(5300);
    expect(p.maxLossRs).toBe(p.riskPerLotRs);
    const rich = tradePlan("CRUDEOIL", signal(), { ...DEFAULT_PLAN, capitalRs: 10_00_000, riskPct: 2, maxLots: 2 })!;
    expect(rich.lots.lots).toBe(2); // capped by max lots, never sized up to win back losses
    expect(rich.maxLossRs).toBe(2 * rich.riskPerLotRs);
    // Dearer costs (a trader's own settings) make the same call riskier, never cheaper.
    const dear = tradePlan("CRUDEOIL", signal(), DEFAULT_PLAN, { ...DEFAULT_COSTS, slipTicks: 3 })!;
    expect(dear.riskPerLotRs).toBeGreaterThan(p.riskPerLotRs);
    expect(p.invalidation.length).toBe(3);
  });
});

const entry = (id: string, side: "CE" | "PE", status: TradeLogEntry["status"], openedAt: number, exit?: number, extra: Partial<TradeLogEntry> = {}): TradeLogEntry => ({
  id,
  strike: 6000,
  optSide: side,
  entry: 180,
  targets: [230, 280, 330],
  stop: 130,
  targetsHit: [status === "target3_hit", status === "target3_hit", status === "target3_hit"],
  status,
  closed: status !== "running",
  openedAt,
  closedAt: status === "running" ? null : openedAt + 3600_000,
  exitPrice: exit,
  practice: true,
  ...extra,
});

describe("signal audit", () => {
  test("ledger first, live log for the rest; outcomes, CALL and PUT scored apart", () => {
    const t = now - 5 * 86_400_000;
    const archived = [
      { k: "HAPPY-CRUDEOIL", e: entry("a", "CE", "target3_hit", t, 330) },
      { k: "HAPPY-CRUDEOIL", e: entry("b", "PE", "sl_hit", t + 86_400_000, 130) },
      { k: "TWENTY-CRUDEOIL", e: entry("z", "CE", "sl_hit", t) },
    ];
    const logs = {
      "HAPPY-CRUDEOIL": [entry("a", "CE", "running", t), entry("c", "CE", "running", t + 2 * 86_400_000, undefined, { signal: { strategy: "EMA momentum", tf: 240, at: t, dataAt: t - 60_000, regime: "Sideways (ADX 15)", testedWinPct: 45, testedCalls: 152, underlying: 6000, stopU: 5900, targetsU: [6100, 6200, 6300], premiumRatio: 1.1, netRr: 2.8 } })],
    };
    const rows = happySignals(archived, logs);
    expect(rows.map((r) => r.id)).toEqual(["c", "b", "a"]);
    expect(rows.find((r) => r.id === "a")!.outcome).toBe("T3 HIT"); // the archived close wins over a stale running copy
    expect(rows.find((r) => r.id === "b")!.outcome).toBe("SL HIT");
    expect(rows[0]).toMatchObject({ outcome: "ACTIVE", regime: "Sideways (ADX 15)", tf: "4h", testedWinPct: 45, netRs: null, paper: true });
    const s = sideScores(rows);
    expect(s.CALL).toMatchObject({ signals: 2, closed: 1, wins: 1, winPct: 100 });
    expect(s.PUT).toMatchObject({ signals: 1, closed: 1, wins: 0, winPct: 0 });
  });
});

describe("performance extras", () => {
  const call = (id: string, at: number, net: number | null): AuditCall => ({ key: "HAPPY-CRUDEOIL", id, page: "Ai Happy", sym: "CRUDEOIL", tf: "4h", side: "CE", openedAt: at, closedAt: net === null ? null : at + 3600_000, state: net === null ? "active" : net > 0 ? "target" : "stop", netRs: net, archived: true });
  test("profit factor, equity curve and drawdown from recorded calls only", () => {
    const t = Date.parse("2026-12-14T10:15:00+05:30"); // a Monday
    const calls = [call("1", t, 1000), call("2", t + 3600_000, -500), call("3", t + 7200_000, -300), call("4", t + 86_400_000, 900), call("5", t + 2 * 86_400_000, null)];
    const s = proStats(calls);
    expect(s.pf).toBe(2.38);
    expect(s.maxDD).toBe(800);
    expect(s.closed).toBe(4);
    expect(s.active).toBe(1);
    const eq = equityCurve(calls);
    expect(eq.map((p) => p.eq)).toEqual([1000, 500, 200, 1100]);
    expect(eq.map((p) => p.dd)).toEqual([0, -500, -800, 0]);
    expect(hourLabel(calls[0])).toBe("10:00–11:00");
    expect(weekLabel(calls[3])).toBe("wk of 2026-12-14");
    expect(groupStats(calls, () => "x")[0][1].calls).toBe(5);
  });
});

describe("news filter", () => {
  test("categories, freshness that never calls old or undated news breaking, and the calendar", () => {
    expect(categorize("OPEC+ agrees to extend production cut")).toContain("OPEC");
    expect(categorize("EIA reports surprise crude inventory draw")).toContain("EIA");
    expect(categorize("Cold snap to lift US heating demand")).toContain("Weather");
    expect(categorize("Something unrelated")).toEqual(["Other"]);
    expect(freshnessOf(30)).toBe("BREAKING");
    expect(freshnessOf(2000)).toBe("OLD");
    expect(freshnessOf(null)).toBe("TIME UNKNOWN");
    const a = (h: string, at: number, dateKnown = true, impactScale = 2): ScoredNewsArticle => ({ headline: h, summary: "", source: "Reuters", publishedAt: new Date(at).toISOString(), url: h, dateKnown, affectedMarket: "CRUDE", importance: 50, bullishScore: 0, bearishScore: 0, confidence: 50, expectedMove: "small" as never, timeImpact: "1h", matchedRules: [], sourceTier: 1 as never, relevancePct: 50, sourceQualityPct: 50, recencyPct: 50, marketImpactPct: 50, impactScale });
    const items = newsItems([a("old story", now - 3 * 86_400_000), a("fresh OPEC cut", now - 10 * 60_000), a("no date", now - 5 * 60_000, false, -3)], now);
    expect(items[0]).toMatchObject({ headline: "fresh OPEC cut", freshness: "BREAKING", lean: "bullish" });
    expect(items.find((i) => i.headline === "no date")).toMatchObject({ freshness: "TIME UNKNOWN", lean: "bearish" });
    const ev = upcoming([{ name: "EIA crude", date: new Date(now + 3600_000).toISOString(), actual: null, previous: null, affects: "CRUDE", impact: "HIGH" }, { name: "past", date: new Date(now - 86_400_000).toISOString(), actual: null, previous: null, affects: "NG", impact: "LOW" }], now);
    expect(ev.map((e) => e.name)).toEqual(["EIA crude"]);
    expect(ev[0].minutesAway).toBe(60);
  });
});

describe("Pro audit facts", () => {
  test("the facts are the run's: four autopsy groups, five arena strategies, four add-ons; the live config is the quant re-audit's pass", () => {
    for (const sym of ["CRUDEOIL", "NATURALGAS"] as const) {
      expect(PRO_FACTS[sym].arena).toHaveLength(5);
      expect(PRO_FACTS[sym].variants).toHaveLength(4);
      for (const side of ["CE", "PE"] as const) expect(PRO_FACTS[sym].pooled[side].n).toBeGreaterThan(30_000);
    }
    expect(PRO_FACTS.CRUDEOIL.arena.some((a) => a.approved)).toBe(false);
    // The live config is the quant re-audit's only pass: Crude EMA momentum 4h, CALL only, no untested add-ons.
    const v = VALIDATED[0];
    expect(v).toMatchObject({ sym: "CRUDEOIL", id: "ema_momentum", tf: 240, stopAtr: 1, targetR: 1.5, sides: ["CE"] });
    expect(v.lockR).toBeUndefined();
    expect(v.skipShock).toBeUndefined();
    expect(v.skipSideways1h).toBeUndefined();
    expect(VALIDATED.some((c) => c.sym === "NATURALGAS")).toBe(false);
  });
});
