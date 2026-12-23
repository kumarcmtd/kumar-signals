import { describe, expect, test } from "vitest";
import { liveDecision, type LiveInput } from "../utils/strategy/live";
import { VALIDATED, type Evidence, type ValidatedConfig } from "../utils/strategy/validated";
import { qualityView } from "../utils/audit/quality";
import { FORENSIC } from "../utils/audit/forensicFacts";
import { configTag, type LiveRecord } from "../utils/strategy/liveMonitor";
import { resampleCandles } from "../utils/candleResample";
import type { Candle } from "../types";

// Second-level forensic audit (23 Dec 2026): the Crude CALL setting failed independent validation and is
// withdrawn -- no call, never replaced; the quality report keeps backtest, validation and live paper apart.
const now = Date.parse("2026-12-22T13:05:00+05:30");
const input = (over: Partial<LiveInput> = {}): LiveInput => ({ sym: "CRUDEOIL", now, c5: [], marketOpen: true, minutesToClose: 300, event: null, daysToExpiry: 9, chain: null, running: false, ...over });
const ev: Evidence = { calls: 40, winPct: 50, pf: 1.5, avgRs: 500, netRs: 20000, maxDD: 9000 };
const cfg: ValidatedConfig = { sym: "CRUDEOIL", id: "ema_momentum", tf: 240, stopAtr: 1, targetR: 1.5, inSample: ev, outOfSample: ev, exitNote: "x" };

describe("withdrawn strategy", () => {
  test("Crude: no strategy qualified, with the withdrawal reason; Natural Gas: none either", () => {
    const d = liveDecision(input());
    expect(d.kind).toBe("NO_TRADE");
    const s = d.checks.find((c) => c.key === "strategy")!;
    expect(s.ok).toBe(false);
    expect(s.text).toMatch(/^No strategy is currently qualified for live trading — the last one was withdrawn on 2026-12-23: it failed the independent forensic validation/);
    const g = liveDecision(input({ sym: "NATURALGAS" })).checks.find((c) => c.key === "strategy")!;
    expect(g).toMatchObject({ ok: false, text: "No strategy is currently qualified for live trading" });
  });

  test("a withdrawn setting is left out; the same setting without the mark is still listed", () => {
    expect(liveDecision(input({ configs: [cfg] })).checks.find((c) => c.key === "strategy")!.ok).toBe(true);
    const d = liveDecision(input({ configs: [{ ...cfg, withdrawn: { on: "2026-12-23", reason: "failed" } }] }));
    expect(d.kind).toBe("NO_TRADE");
    expect(d.checks.find((c) => c.key === "strategy")!.ok).toBe(false);
    // Never swapped for another setting: nothing else is listed for the market.
    expect(d.checks.find((c) => c.key === "live")).toBeUndefined();
  });

  test("the record of the withdrawn setting is kept for the history", () => {
    const c = VALIDATED.find((x) => x.sym === "CRUDEOIL")!;
    expect([c.inSample.calls, c.validation?.calls, c.outOfSample.calls]).toEqual([85, 48, 53]);
    expect(c.withdrawn?.reason).toMatch(/failed the independent forensic validation/);
  });
});

describe("quality report data", () => {
  test("no live call yet: live numbers are unavailable, never filled from the backtest", () => {
    const q = qualityView({});
    expect(q.status).toBe("WITHDRAWN — NO TRADE");
    expect(q.historical?.calls).toBe(186);
    expect(q.independent.passed).toBe(false);
    expect(q.independent.gate).toMatchObject({ crude: 0, gas: 0, cells: 192 });
    expect(q.live).toMatchObject({ available: false, calls: 0, pf: null, netRs: null, maxDD: null });
  });

  test("live paper numbers come only from the live record", () => {
    const c = VALIDATED.find((x) => x.sym === "CRUDEOIL")!;
    const rec: LiveRecord = { tag: configTag(c), calls: 4, closed: 3, unknown: 1, wins: 2, winPct: 67, netRs: 1234, expRs: 411, pf: 1.8, maxDD: 700, status: "proving", reason: "3 of 20 closed live calls needed" };
    const q = qualityView({ [configTag(c)]: rec });
    expect(q.live).toMatchObject({ available: true, calls: 4, closed: 3, unknown: 1, pf: 1.8, netRs: 1234, maxDD: 700, status: "PROVING" });
    // The backtest and the validation are unchanged by live calls.
    expect(q.historical?.oosNetRs).toBe(67572);
    expect(q.independent.corrected.all.net).toBe(FORENSIC.corrected.all.net);
  });
});

describe("4-hour candle boundaries", () => {
  test("4-hour candles start at 09:00, 13:00, 17:00 and 21:00 IST; the last one ends at the close", () => {
    const day: Candle[] = [];
    for (let t = Date.parse("2026-12-22T09:00:00+05:30"); t < Date.parse("2026-12-22T23:55:00+05:30"); t += 5 * 60_000) day.push({ date: new Date(t).toISOString(), open: 6000, high: 6001, low: 5999, close: 6000, volume: 1 });
    const c4 = resampleCandles(day, 240);
    const hhmm = (iso: string) => new Date(Date.parse(iso) + 5.5 * 3600_000).toISOString().slice(11, 16);
    expect(c4.map((c) => hhmm(c.date))).toEqual(["09:00", "13:00", "17:00", "21:00"]);
  });
});
