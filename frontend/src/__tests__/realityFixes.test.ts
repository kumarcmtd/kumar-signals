import { describe, expect, test } from "vitest";
import { futuresExit, type FuturesPlan } from "../utils/strategy/futuresExit";
import { dailyBarsFrom, MIN_DAILY_FOR_TREND } from "../utils/strategy/dailyTrend";
import { higherBars, liveDecision, type LiveInput } from "../utils/strategy/live";
import { addTick, quoteSnap, spreadPct } from "../utils/strategy/quotes";
import { futuresPlanOf, happyEntry } from "../utils/strategy/record";
import { boundAt, configTag, isPricedExit, liveMonitor } from "../utils/strategy/liveMonitor";
import { VALIDATED, type ValidatedConfig } from "../utils/strategy/validated";
import { advanceOpenEntry, openNewEntry, type TradeLogEntry } from "../utils/tradeLogCore";
import type { Bar } from "../utils/strategy/series";
import type { Candle, OptionLeg } from "../types";

const IST = 5.5 * 3600_000;
const MIN = 60_000;
const at = (hhmm: string, day = "2026-12-22") => Date.parse(`${day}T${hhmm}:00+05:30`);
/** 5-minute bars from a list of [open, high, low, close], starting at `start`. */
const bars = (start: number, ohlc: [number, number, number, number][]): Bar[] => ohlc.map(([o, h, l, c], k) => ({ t: start + k * 5 * MIN, o, h, l, c, v: 1 }));
const plan = (over: Partial<FuturesPlan> = {}): FuturesPlan => ({ side: "CE", entryU: 6000, stopU: 5950, oneRU: 6050, targetU: 6075, openedAt: at("13:05"), ...over });
const close = at("23:30");

describe("fix 1: the tested futures exits", () => {
  test("stop, stop to cost after 1R, target and the timed exit -- as the backtest", () => {
    const flat: [number, number, number, number] = [6000, 6010, 5990, 6000];
    expect(futuresExit(plan(), bars(at("13:05"), [flat, [6000, 6005, 5948, 5960]]), close, at("14:00")).exit).toEqual({ kind: "stop", at: at("13:10") });
    // 1R reached on one candle, back to the entry price on the next: out at cost.
    const be = futuresExit(plan(), bars(at("13:05"), [[6000, 6052, 5995, 6040], [6040, 6041, 5999, 6001]]), close, at("14:00"));
    expect(be.exit).toEqual({ kind: "breakeven", at: at("13:10") });
    expect(be.atCost).toBe(true);
    expect(futuresExit(plan(), bars(at("13:05"), [flat, [6000, 6080, 5995, 6070]]), close, at("14:00")).exit).toEqual({ kind: "target", at: at("13:10") });
    // Nothing hit: out 15 minutes before the close.
    expect(futuresExit(plan(), bars(at("13:05"), [flat, flat]), close, at("23:16")).exit).toEqual({ kind: "time", at: at("23:15") });
    expect(futuresExit(plan(), bars(at("13:05"), [flat, flat]), close, at("14:00")).exit).toBeNull();
  });

  test("a candle touching stop and target counts the stop; a gap through the stop exits at that candle", () => {
    expect(futuresExit(plan(), bars(at("13:05"), [[6000, 6080, 5940, 6000]]), close, at("14:00")).exit?.kind).toBe("stop");
    expect(futuresExit(plan(), bars(at("13:05"), [[6000, 6010, 5990, 6000], [5940, 5945, 5930, 5935]]), close, at("14:00")).exit).toEqual({ kind: "stop", at: at("13:10") });
  });

  test("a still-forming candle and candles before the entry are ignored; PUTs mirror", () => {
    const st = futuresExit(plan(), bars(at("13:00"), [[6000, 6100, 5900, 6000], [6000, 6010, 5990, 6000], [6000, 6005, 5940, 5945]]), close, at("13:14"));
    expect(st.exit).toBeNull(); // the 13:10 candle (through the stop) is not finished at 13:14
    expect(futuresExit(plan({ side: "PE", stopU: 6050, oneRU: 5950, targetU: 5925 }), bars(at("13:05"), [[6000, 6010, 5920, 5930]]), close, at("14:00")).exit?.kind).toBe("target");
  });

  test("a futures-tracked entry is never moved by the premium steps", () => {
    const e: TradeLogEntry = { ...openNewEntry({ strike: 6000, optSide: "CE", entry: 150, targets: [180, 200, 200], stop: 120 }, at("13:05")), manage: "futures" };
    expect(advanceOpenEntry(e, 90, at("13:30"))).toBe(e);
    expect(advanceOpenEntry(e, 250, at("13:30"))).toBe(e);
  });
});

describe("fix 2: the daily trend from the long daily history", () => {
  const day = (d: string, c: number): Candle => ({ date: `${d}T00:00:00+05:30`, open: c, high: c + 5, low: c - 5, close: c, volume: 1 });
  test("one bar per finished IST day, keyed at 09:00 IST; today and repeats left out", () => {
    const b = dailyBarsFrom([day("2026-12-21", 101), day("2026-12-18", 100), day("2026-12-21", 999), day("2026-12-22", 102)], at("13:05"))!;
    expect(b.map((x) => x.c)).toEqual([100, 101]);
    expect(b[0].t).toBe(Date.parse("2026-12-18T09:00:00+05:30"));
    expect(dailyBarsFrom(undefined, at("13:05"))).toBeNull();
  });

  test("enough daily candles: used; too few: no bars and the reason; none given: the older window", () => {
    const many = Array.from({ length: MIN_DAILY_FOR_TREND + 5 }, (_, k) => day(new Date(Date.UTC(2026, 5, 1) + k * 86_400_000).toISOString().slice(0, 10), 100 + k));
    const now = Date.parse("2026-12-22T13:05:00+05:30");
    expect(higherBars({ c5: [], daily: many, now }, 240).bars?.length).toBe(MIN_DAILY_FOR_TREND + 5);
    const few = higherBars({ c5: [], daily: many.slice(0, 40), now }, 240);
    expect(few.bars).toBeNull();
    expect(few.short).toMatch(new RegExp(`needs ${MIN_DAILY_FOR_TREND} daily candles .* only 40`));
    expect(higherBars({ c5: [], now }, 240).bars).toEqual([]);
  });
});

// ---- Live decisions on a seeded walk (15-minute config) ----
function walk(days: number): Candle[] {
  let s = 11;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  let p = 6000;
  let drift = 0;
  const out: Candle[] = [];
  for (let d = 0, n = 0; n < days; d++) {
    const t0 = Date.UTC(2026, 10, 2) + d * 86_400_000;
    const wd = new Date(t0).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    n++;
    for (let m = 540; m < 1410; m += 5) {
      if (rnd() < 0.02) drift = (rnd() - 0.5) * 6;
      const o = p;
      const c = o + drift + (rnd() - 0.5) * 12;
      out.push({ date: new Date(t0 + m * MIN - IST).toISOString(), open: o, high: Math.max(o, c) + rnd() * 4, low: Math.min(o, c) - rnd() * 4, close: c, volume: 500 + Math.round(rnd() * 3000) });
      p = c;
    }
  }
  return out;
}
const C = walk(30);
const leg = (ltp: number, extra: Partial<OptionLeg> = {}): OptionLeg => ({ ltp, oi: 5000, iv: 35, volume: 2000, change: null, changePercent: null, delta: 0.5, ...extra });
const evidence = { calls: 120, winPct: 41, pf: 1.3, avgRs: 250, netRs: 30000, maxDD: 9000 };
const cfg: ValidatedConfig = { sym: "CRUDEOIL", id: "ema_momentum", tf: 15, stopAtr: 1.5, targetR: 3, inSample: evidence, outOfSample: evidence, exitNote: "x" };
const input = (now: number, over: Partial<LiveInput> = {}): LiveInput => ({ sym: "CRUDEOIL", now, c5: C.filter((c) => Date.parse(c.date) + 5 * MIN <= now), marketOpen: true, minutesToClose: 300, event: null, daysToExpiry: 9, chain: { strike: 6000, ce: leg(180, { bid: 179.5, ask: 180.5 }), pe: leg(175, { bid: 174.5, ask: 175.5 }) }, running: false, configs: [cfg], ...over });
function firstSignal() {
  for (let i = 2500; i < C.length; i++) {
    const t = Date.parse(C[i].date);
    if (((t + IST) / MIN) % 15 !== 0) continue;
    const d = liveDecision(input(t + MIN));
    if (d.kind === "SIGNAL") return { now: t + MIN, d };
  }
  return null;
}
const hit = firstSignal();

describe("fix 5, fix 8 and the recorded call", () => {
  test("a candle is read only once its last 5-minute candle has arrived", () => {
    expect(hit).not.toBeNull();
    const s = hit!.d.kind === "SIGNAL" ? hit!.d.signal : null;
    const last5 = s!.at - 5 * MIN;
    const d = liveDecision(input(hit!.now, { c5: C.filter((c) => Date.parse(c.date) + 5 * MIN <= hit!.now && Date.parse(c.date) !== last5) }));
    expect(d.kind).toBe("NO_TRADE");
    expect(d.checks.find((c) => c.key === "setup")?.text).toMatch(/last 5 minutes have not arrived yet/);
  });

  test("the call keeps the futures entry price and the live quote with the model's premium", () => {
    const s = hit!.d.kind === "SIGNAL" ? hit!.d.signal : null;
    expect(s!.entryU).toBeGreaterThan(0);
    const ltp = s!.side === "CE" ? 180 : 175;
    expect(s!.quote).toMatchObject({ ltp, bid: ltp - 0.5, ask: ltp + 0.5 });
    expect(s!.quote!.F).toBeCloseTo(s!.entryU!, 1);
    const e = happyEntry(s!, hit!.now)!;
    expect(e.manage).toBe("futures");
    expect(e.signal).toMatchObject({ entryU: s!.entryU, quoteIn: s!.quote });
    expect(futuresPlanOf(e)).toEqual({ side: s!.side, entryU: s!.entryU, stopU: s!.stop, oneRU: s!.levels!.futures[0], targetU: s!.levels!.futures[2], openedAt: hit!.now });
    // The risk line no longer suggests trading real money.
    expect(s!.risks.join(" ")).toMatch(/paper forward test, not a real-money signal/);
  });

  test("quotes: spread, model premium and tracker statistics", () => {
    expect(spreadPct(99, 101)).toBe(2);
    expect(spreadPct(0, 101)).toBeNull();
    expect(spreadPct(101, 99)).toBeNull();
    const q = quoteSnap({ at: 1, ltp: 150, bid: 149, ask: 151, ivPct: 35, F: 6000, K: 6000, T: 10 / 252, modelIv: 0.35, call: true });
    expect(q.modelPremium).toBeGreaterThan(100);
    expect(q.modelIv).toBe(35);
    let st = addTick(undefined, 150, 149, 151);
    st = addTick(st, 152, null, null);
    st = addTick(st, null, 149, 151);
    expect(st).toEqual({ n: 2, withQuote: 1, spreadSum: spreadPct(149, 151)!, spreadMax: spreadPct(149, 151)! });
  });
});

describe("fix 3 and fix 7: the live record", () => {
  const c = VALIDATED[0];
  const tag = configTag(c);
  let n = 0;
  const call = (exit: number | null, over: Partial<TradeLogEntry> = {}): TradeLogEntry => {
    n++;
    return { id: `y${n}`, strike: 6000, optSide: "CE", entry: 150, targets: [180, 195, 195], stop: 130, targetsHit: [false, false, false], status: exit !== null && exit >= 150 ? "target3_hit" : "sl_hit", closed: true, openedAt: n * 3600_000, closedAt: n * 3600_000 + 1800_000, ...(exit !== null ? { exitPrice: exit } : {}), practice: true, signal: { strategy: "EMA momentum", tf: 240, at: n * 3600_000, dataAt: null, regime: null, testedWinPct: 51, testedCalls: 53, underlying: 6000, stopU: 5950, targetsU: [6050, 6062, 6075], premiumRatio: 1, netRr: 1.3, config: tag }, ...over };
  };

  test("an exit with no real price is left out and counted as unknown", () => {
    const noPrice = call(null, { status: "closed_eod" });
    expect(isPricedExit(noPrice)).toBe(false);
    expect(isPricedExit(call(160, { status: "closed_manual" }))).toBe(false);
    const r = liveMonitor(c, [call(180), noPrice, call(130)]);
    expect(r).toMatchObject({ closed: 2, unknown: 1, status: "proving" });
    expect(r.reason).toMatch(/1 with no exit price left out/);
  });

  test("calibrated bounds: a clearly losing record is suspended; an ordinary one is inside the tested range", () => {
    expect(c.monitor).toBeDefined();
    expect(boundAt(c.monitor!.n, c.monitor!.minNet, 25)).toBeCloseTo((c.monitor!.minNet[0] + c.monitor!.minNet[1]) / 2, 0);
    const losing = liveMonitor(c, Array.from({ length: 20 }, () => call(130)));
    expect(losing.status).toBe("suspended");
    expect(losing.reason).toMatch(/fell below the .* floor/);
    const mixed = liveMonitor(c, [...Array.from({ length: 10 }, () => call(175)), ...Array.from({ length: 10 }, () => call(130))]);
    expect(mixed.status).toBe("proving");
    expect(mixed.reason).toMatch(/inside the range its test allows/);
  });

  test("calibrated bounds: a drawdown past the limit suspends even with the net above the floor", () => {
    const r = liveMonitor(c, [...Array.from({ length: 5 }, () => call(210)), ...Array.from({ length: 15 }, () => call(120))]);
    expect(r.status).toBe("suspended");
    expect(r.reason).toMatch(/drawdown .* rose above the .* limit/);
  });

  test("a suspension holds once crossed, even if a later close lifts the record", () => {
    const log = [...Array.from({ length: 20 }, () => call(130)), call(900)];
    expect(liveMonitor(c, log).status).toBe("suspended");
  });
});
