import { describe, expect, test } from "vitest";
import { b76, greeks76, impliedVol, parityForward, tradingYears } from "../utils/strategy/black76";
import { liveChain } from "../utils/strategy/liveChain";
import { atmLegs, happyEntry } from "../utils/strategy/record";
import { candleHealth, premiumVsTested, realizedVol, volatilityShock } from "../utils/strategy/guards";
import { netReward, roundTripRs } from "../utils/strategy/costs";
import { liveDecision, minNetRr, type LiveInput } from "../utils/strategy/live";
import { optionLevels } from "../utils/strategy/optionLevels";
import type { ValidatedConfig } from "../utils/strategy/validated";
import type { Candle, OptionLeg, OptionsAnalytics } from "../types";

const IST = 5.5 * 3600_000;
const at = (iso: string) => Date.parse(`${iso}+05:30`);

describe("Black-76 at the live price", () => {
  test("price and implied volatility round-trip; parity holds", () => {
    const T = 10 / 252;
    for (const call of [true, false]) {
      const p = b76(6000, 6100, T, 0.35, call);
      expect(impliedVol(p, 6000, 6100, T, call)).toBeCloseTo(0.35, 4);
    }
    const c = b76(6000, 6100, T, 0.35, true);
    const p = b76(6000, 6100, T, 0.35, false);
    expect(c - p).toBeCloseTo(Math.exp(-0.065 * T) * (6000 - 6100), 6);
    expect(impliedVol(1, 6000, 5000, T, true)).toBeNull(); // below intrinsic
    const g = greeks76(6000, 6000, T, 0.35, true)!;
    expect(g.delta).toBeGreaterThan(0.45);
    expect(g.delta).toBeLessThan(0.55);
    expect(g.thetaSession).toBeLessThan(0);
    expect(g.vega).toBeGreaterThan(0);
  });

  test("trading years count weekday sessions only, plus what is left of today", () => {
    // Tuesday 22 Dec 2026, 16:15 IST; expiry Saturday 26 Dec (Wed-Fri = 3 full sessions + half of today's).
    const T = tradingYears(at("2026-12-22T16:15:00"), "2026-12-26")!;
    expect(T * 252).toBeGreaterThan(3.4);
    expect(T * 252).toBeLessThan(3.6);
    // Saturday: no part-session; Mon-Fri next week to a Friday expiry = 5 sessions.
    expect(tradingYears(at("2026-12-26T12:00:00"), "2027-01-01")! * 252).toBeCloseTo(5, 6);
    expect(tradingYears(at("2026-12-22T12:00:00"), "2026-12-20")).toBe(0);
    expect(tradingYears(Date.now(), undefined)).toBeNull();
  });
});

/** A chain priced by Black-76 at `F` (vol 35%), but reporting the server's stale `spot`. */
function chain(F: number, spot: number, now: number, expiry = "2027-01-15"): OptionsAnalytics {
  const T = tradingYears(now, expiry)!;
  const rows = [];
  for (let k = 5600; k <= 6600; k += 50) {
    const leg = (call: boolean): OptionLeg => ({ ltp: Math.round(b76(F, k, T, 0.35, call) * 10) / 10, oi: 4000, iv: 30, volume: 1500, change: null, changePercent: null, delta: 0.5 });
    rows.push({ strike: k, call: leg(true), put: leg(false) });
  }
  return { symbol: "CRUDEOIL", tradingSymbol: "CRUDEOIL JAN FUT", expiry, spot, atmStrike: Math.round(spot / 50) * 50, pcr: 1, bias: "neutral", support: null, resistance: null, maxPain: null, rows };
}

describe("the chain re-read at the live price", () => {
  const now = at("2026-12-22T15:00:00");
  test("option-implied price, the real ATM strike and a stale-spot flag", () => {
    const o = chain(6120, 6000, now);
    expect(parityForward(o.rows, tradingYears(now, o.expiry)!)).toBeCloseTo(6120, -1);
    const lc = liveChain(o, 6118, now)!;
    expect(lc.source).toBe("options");
    expect(lc.atmStrike).toBe(6100);
    expect(lc.serverAtm).toBe(6000);
    expect(lc.staleSpot).toBe(true);
    const atm = lc.rows.find((r) => r.strike === 6100)!;
    expect(atm.call.iv).toBeGreaterThan(33);
    expect(atm.call.iv).toBeLessThan(37);
    expect(atm.call.delta).toBeGreaterThan(0.45);
  });

  test("atmLegs: with the live price -> live ATM and its meta; without -> the chain's own, as before", () => {
    const o = chain(6120, 6000, now);
    const live = atmLegs(o, { price: 6118, now })!;
    expect(live.strike).toBe(6100);
    expect(live.live?.staleSpot).toBe(true);
    const old = atmLegs(o)!;
    expect(old.strike).toBe(6000);
    expect("live" in old).toBe(false);
    // No expiry -> no live pricing -> no chain at all (never stale numbers).
    expect(atmLegs({ ...o, expiry: "" }, { price: 6118, now })).toBeNull();
  });
});

/** Clean 5-minute candles, 9:00-23:30 IST on weekdays. */
function feed(days: number, start = Date.UTC(2026, 10, 2), vol = 6): Candle[] {
  let s = 7;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let p = 6000;
  const out: Candle[] = [];
  for (let d = 0, n = 0; n < days; d++) {
    const day = start + d * 86_400_000;
    const wd = new Date(day).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    n++;
    for (let m = 540; m < 1410; m += 5) {
      const o = p;
      const c = o + (rnd() - 0.5) * vol;
      out.push({ date: new Date(day + m * 60_000 - IST).toISOString(), open: o, high: Math.max(o, c) + rnd() * 2, low: Math.min(o, c) - rnd() * 2, close: c, volume: 1000 });
      p = c;
    }
  }
  return out;
}

describe("data health", () => {
  const C = feed(8);
  const now = Date.parse(C[C.length - 1].date) + 6 * 60_000;
  test("clean candles pass", () => {
    const h = candleHealth("CRUDEOIL", C, now, true);
    expect(h.intact).toBe(true);
    expect(h.fresh).toBe(true);
    expect(h.issues.filter((i) => i.level === "critical")).toHaveLength(0);
  });
  test("missing, impossible, duplicate and missing-candle problems disable; a stale feed is flagged", () => {
    const bad = (f: (c: Candle[]) => Candle[]) => candleHealth("CRUDEOIL", f(C.map((c) => ({ ...c }))), now, true);
    expect(bad((c) => (c[c.length - 3].close = NaN, c)).intact).toBe(false);
    expect(bad((c) => (c[c.length - 3].high = c[c.length - 3].low - 5, c)).intact).toBe(false);
    expect(bad((c) => [...c.slice(0, -2), c[c.length - 2], ...c.slice(-2)]).intact).toBe(false);
    expect(bad((c) => [...c.slice(0, -12), ...c.slice(-6)]).intact).toBe(false); // 6 candles missing
    expect(bad((c) => [...c.slice(0, -4), ...c.slice(-3)]).intact).toBe(true); // 1 missing: a warning only
    const stale = candleHealth("CRUDEOIL", C, now + 30 * 60_000, true);
    expect(stale.fresh).toBe(false);
    expect(stale.intact).toBe(true);
    expect(candleHealth("CRUDEOIL", C, now + 30 * 60_000, false).fresh).toBe(true); // market shut: old is fine
  });
  test("realized volatility, the premium against the tested level, and a volatility shock", () => {
    const r = realizedVol(C, now)!;
    expect(r.candles).toBe(870);
    expect(r.rv).toBeGreaterThan(0.05);
    const tested = Math.max(0.22, r.rv * 1.15);
    expect(premiumVsTested("CRUDEOIL", tested, C, now)!.verdict).toBe("as tested");
    expect(premiumVsTested("CRUDEOIL", tested * 2, C, now)!.verdict).toBe("far dearer than tested");
    expect(premiumVsTested("CRUDEOIL", null, C, now)).toBeNull();
    expect(volatilityShock(C, now).shock).toBe(false);
    const jolt = C.map((c) => ({ ...c }));
    const k = jolt.length - 2;
    jolt[k].high = jolt[k].close + 60;
    expect(volatilityShock(jolt, now).shock).toBe(true);
  });
});

describe("costs and reward", () => {
  test("round trip and reward after costs, per lot", () => {
    expect(roundTripRs(200, 200, "CRUDEOIL")).toBeGreaterThan(150);
    const r = netReward("CRUDEOIL", 200, 150, 350)!;
    expect(r.riskRs).toBeGreaterThan(5000);
    expect(r.rewardRs).toBeLessThan(15000);
    expect(r.rr).toBeGreaterThan(2.5);
    expect(netReward("CRUDEOIL", 200, 210, 350)).toBeNull();
  });
});

// ---- The live decision with the Pro checks ----
const C = feed(30, Date.UTC(2026, 10, 2), 14);
const leg = (ltp: number): OptionLeg => ({ ltp, oi: 5000, iv: 35, volume: 2000, change: null, changePercent: null, delta: 0.5 });
const evidence = { calls: 120, winPct: 41, pf: 1.3, avgRs: 250, netRs: 30000, maxDD: 9000 };
const cfg = (over: Partial<ValidatedConfig> = {}): ValidatedConfig => ({ sym: "CRUDEOIL", id: "ema_momentum", tf: 15, stopAtr: 1.5, targetR: 3, inSample: evidence, outOfSample: evidence, exitNote: "x", ...over });
const input = (now: number, over: Partial<LiveInput> = {}): LiveInput => ({
  sym: "CRUDEOIL",
  now,
  c5: C.filter((c) => Date.parse(c.date) + 5 * 60_000 <= now),
  marketOpen: true,
  minutesToClose: 300,
  event: null,
  daysToExpiry: 9,
  chain: { strike: 6000, ce: leg(180), pe: leg(175) },
  running: false,
  configs: [cfg()],
  ...over,
});
function firstSignal(over: Partial<LiveInput> = {}) {
  for (let i = 2500; i < C.length; i++) {
    const t = Date.parse(C[i].date);
    if (((t + IST) / 60_000) % 15 !== 0) continue;
    const d = liveDecision(input(t + 60_000, over));
    if (d.kind === "SIGNAL") return { now: t + 60_000, d };
  }
  return null;
}

describe("live decision: Pro checks", () => {
  const hit = firstSignal();
  test("a full call carries T1/T2/T3, the reward after costs, the 1h regime and the data time", () => {
    expect(hit).not.toBeNull();
    const s = hit!.d.kind === "SIGNAL" ? hit!.d.signal : null;
    const R = Math.abs(s!.underlying - s!.stop);
    const dir = s!.side === "CE" ? 1 : -1;
    expect(dir * (s!.levels!.futures[1] - s!.underlying)).toBeCloseTo(2 * R, 1);
    expect(s!.levels!.premium[2]).toBe(s!.option!.t2);
    expect(s!.levels!.t2Locks).toBe(false);
    expect(s!.reward!.rr).toBeGreaterThanOrEqual(1.5);
    expect(s!.dataAt).toBeLessThanOrEqual(hit!.now);
    expect(hit!.d.checks.map((c) => c.key)).toContain("quality");
    expect(hit!.d.checks.map((c) => c.key)).not.toContain("regime"); // only where its own test passed
  });

  test("blocked: thin reward after costs, bad candles, a far-too-dear option", () => {
    const { now } = hit!;
    const two = liveDecision(input(now, { configs: [cfg({ targetR: 2 })] }));
    expect(two.kind).toBe("NO_TRADE");
    expect(two.checks.find((c) => c.key === "rr")?.ok).toBe(false);
    const c5 = C.filter((c) => Date.parse(c.date) + 5 * 60_000 <= now).map((c) => ({ ...c }));
    c5[c5.length - 2].low = c5[c5.length - 2].high + 3;
    const broken = liveDecision(input(now, { c5 }));
    expect(broken.kind).toBe("NO_TRADE");
    expect(broken.checks.find((c) => c.key === "quality")?.ok).toBe(false);
    const live = { F: 6000, source: "options" as const, staleSpot: false, T: 0.03 };
    const dear = liveDecision(input(now, { chain: { strike: 6000, ce: { ...leg(180), iv: 300 }, pe: { ...leg(175), iv: 300 }, live } }));
    expect(dear.checks.find((c) => c.key === "premium")?.ok).toBe(false);
  });

  test("the recorded call: tested targets by default, the T2 lock only when configured, with its signal facts", () => {
    const s = hit!.d.kind === "SIGNAL" ? hit!.d.signal : null;
    const e = happyEntry(s!, hit!.now)!;
    expect(e.targets).toEqual([s!.option!.t1, s!.option!.t2, s!.option!.t2]);
    expect(e.signal).toMatchObject({ strategy: s!.strategy, tf: 15, testedWinPct: 41 });
    const locked = happyEntry({ ...s!, levels: { ...s!.levels!, t2Locks: true } }, hit!.now)!;
    expect(locked.targets).toEqual(s!.levels!.premium);
  });
});

describe("quant re-audit rules in the live engine", () => {
  test("a setup on a side that did not pass is NOT a call", () => {
    const hit = firstSignal();
    expect(hit).not.toBeNull();
    const side = hit!.d.kind === "SIGNAL" ? hit!.d.signal.side : "CE";
    const other = side === "CE" ? "PE" : "CE";
    const d = liveDecision(input(hit!.now, { configs: [cfg({ sides: [other] })] }));
    expect(d.kind).toBe("NO_TRADE");
    expect(d.checks.find((c) => c.key === "setup")?.text).toMatch(/passed the audit/);
  });

  test("the reward rule follows the tested win rate", () => {
    expect(minNetRr(cfg({ outOfSample: { ...evidence, winPct: 51 } }))).toBeCloseTo(1.16, 2);
    expect(minNetRr(cfg({ outOfSample: { ...evidence, winPct: 41 } }))).toBeCloseTo(1.68, 2);
    expect(minNetRr(cfg({ outOfSample: { ...evidence, winPct: 80 } }))).toBe(1);
  });
});

describe("Black-76 option levels", () => {
  const base = { side: "CE" as const, strike: 6000, ivPct: 35, T: 10 / 252, Fopt: 6010, Ffut: 6000, minutesToExit: 300, levels: { stop: 5940, t1: 6060, t2: 6075, t3: 6090 }, tick: 0.1 };
  test("every level has low <= base <= high; targets above the entry, the stop below; IV and time widen the range", () => {
    const o = optionLevels(base)!;
    const P = b76(6010, 6000, base.T, 0.35, true);
    for (const k of ["stop", "t1", "t2", "t3"] as const) {
      expect(o[k].low).toBeLessThanOrEqual(o[k].base);
      expect(o[k].base).toBeLessThanOrEqual(o[k].high);
    }
    expect(o.stop.base).toBeLessThan(P);
    expect(o.t3.base).toBeGreaterThan(o.t1.base);
    expect(o.basis).toBe(10);
    // Convexity: a 1.5R move is worth more than delta x move at once.
    const h = 0.01;
    const delta = (b76(6010 + h, 6000, base.T, 0.35, true) - b76(6010 - h, 6000, base.T, 0.35, true)) / (2 * h);
    expect(o.t3.high).toBeGreaterThan(P + delta * 90);
  });
  test("missing IV, time or price: no levels (never a guess)", () => {
    expect(optionLevels({ ...base, ivPct: 0 })).toBeNull();
    expect(optionLevels({ ...base, T: 0 })).toBeNull();
    expect(optionLevels({ ...base, Fopt: NaN })).toBeNull();
  });
  test("a PUT gains when the futures fall", () => {
    const o = optionLevels({ ...base, side: "PE", levels: { stop: 6060, t1: 5940, t2: 5925, t3: 5910 } })!;
    expect(o.t3.base).toBeGreaterThan(o.t1.base);
    expect(o.stop.base).toBeLessThan(o.t1.base);
  });
});

describe("live paper record in the decision", () => {
  test("a suspended setting makes no call, and says why", () => {
    const hit = firstSignal();
    const tag = `${cfg().id}|${cfg().tf}|${cfg().stopAtr}|${cfg().targetR}`;
    const d = liveDecision(input(hit!.now, { records: { [tag]: { status: "suspended", reason: "live profit factor 0.6 after 22 calls (tested 1.3) — below 0.8" } } }));
    expect(d.kind).toBe("NO_TRADE");
    expect(d.checks.find((c) => c.key === "live")).toMatchObject({ ok: false });
    expect(d.checks.find((c) => c.key === "live")?.text).toMatch(/SUSPENDED/);
    const ok = liveDecision(input(hit!.now, { records: { [tag]: { status: "proving", reason: "3 of 20 closed live calls needed" } } }));
    expect(ok.kind).toBe("SIGNAL");
    if (ok.kind === "SIGNAL") expect(ok.signal.snapshot?.rsi).not.toBeNull();
  });
});
