// AI CALL PERFORMANCE REPORT (utils/callReport/report.ts): every recorded call gets exactly one result, rupees come
// only from a recorded option entry AND exit price, and nothing is guessed, re-priced or written. Made-up records
// (OFFLINE) -- they test the rules, they are not results.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { BestSignal } from "../utils/aiBest/history";
import { chargesRs, DEFAULT_COSTS } from "../utils/strategy/costs";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import {
  ALL_PAGES,
  bestRow,
  buildReport,
  bestCallRows,
  cardRow,
  dayRange,
  filterRows,
  groupSummaries,
  istDateTime,
  istDayStart,
  logRow,
  moneyOf,
  periodRange,
  RESULTS,
  rupees,
  summarize,
  type CallRow,
} from "../utils/callReport/report";
import { CallReportView, type ReportSources } from "../components/callReport/CallReportView";

import { best, card, closedLog, HAPPY, ist, log, MIN, mixedInput, T0, T2020 } from "./callReportFixtures";

describe("money: one lot at the recorded premiums, MCX charges from the app's cost model", () => {
  test("Crude Oil: bought 100, sold 130 -- worked by hand", () => {
    // Turnover (100+130)*100 = 23,000. Brokerage 2*20 = 40; exchange 0.05% = 11.5; SEBI 10/crore = 0.023;
    // CTT 0.05% of the 13,000 sell = 6.5; stamp 0.003% of the 10,000 buy = 0.3; GST 18% of 51.523 = 9.27414.
    // Total 67.597 -> 68.
    const m = moneyOf("CRUDEOIL", 100, 130);
    expect(m).toEqual({ lotSize: 100, grossRs: 3000, chargesRs: 68, netRs: 2932 });
    expect(m.chargesRs).toBe(Math.round(chargesRs(100, 130, "CRUDEOIL", DEFAULT_COSTS)));
  });
  test("Natural Gas: bought 20, sold 15 -- worked by hand", () => {
    // Turnover 35*1250 = 43,750. 40 + 21.875 + 0.04375 + CTT 9.375 + stamp 0.75 + GST 11.145375 = 83.189 -> 83.
    expect(moneyOf("NATURALGAS", 20, 15)).toEqual({ lotSize: 1250, grossRs: -6250, chargesRs: 83, netRs: -6333 });
  });
});

describe("trade-log calls (option premium recorded at entry and exit)", () => {
  test("still running = OPEN, no rupees", () => {
    const r = logRow(HAPPY, log({ manage: "futures" }), false)!;
    expect(r.result).toBe("OPEN");
    expect(r.money).toBeNull();
    expect(r.page).toBe("Ai Happy");
    expect(r.sym).toBe("CRUDEOIL");
  });

  test("Target 3 with a recorded exit premium = TARGET HIT with rupees", () => {
    const r = logRow("BEST-CRUDEOIL-15", closedLog({ status: "target3_hit", targetsHit: [true, true, true], exitPrice: 130 }), false)!;
    expect(r.result).toBe("TARGET HIT");
    expect(r.decidedOn).toBe("premium");
    expect(r.money).toEqual({ lotSize: 100, grossRs: 3000, chargesRs: 68, netRs: 2932 });
    expect(r.exitPremium).toBe(130);
    expect(r.reached).toEqual([true, true, true]);
    expect(r.tf).toBe("15m");
    expect(r.page).toBe("Best Call");
    expect(r.expiry).toBeNull();
  });

  test("original stop = STOP LOSS HIT, with or without an exit premium (no premium = no rupees)", () => {
    const priced = logRow("BEST-CRUDEOIL-15", closedLog({ status: "sl_hit", exitPrice: 78 }), false)!;
    expect(priced.result).toBe("STOP LOSS HIT");
    expect(priced.money!.grossRs).toBe(-2200);
    const unpriced = logRow("BEST-CRUDEOIL-15", closedLog({ status: "sl_hit" }), false)!;
    expect(unpriced.result).toBe("STOP LOSS HIT");
    expect(unpriced.money).toBeNull();
    expect(unpriced.evidence).toMatch(/no exit premium was recorded/i);
  });

  test("trailing stop / day end: PROFIT or LOSS only from the recorded exit premium, net of charges", () => {
    const up = logRow(T2020, closedLog({ status: "stopped_after_t1", exitPrice: 120 }), false)!;
    expect(up.result).toBe("PROFIT");
    // Out at the entry price: gross 0, so the charges make it a LOSS.
    const flat = logRow(T2020, closedLog({ status: "stopped_breakeven", exitPrice: 100 }), false)!;
    expect(flat.money!.grossRs).toBe(0);
    expect(flat.money!.netRs).toBeLessThan(0);
    expect(flat.result).toBe("LOSS");
    const eod = logRow(T2020, closedLog({ status: "closed_eod", exitPrice: 90 }), false)!;
    expect(eod.result).toBe("LOSS");
    expect(eod.page).toBe("Ai20-20");
    expect(eod.sym).toBe("NATURALGAS");
    expect(eod.money!.lotSize).toBe(1250);
  });

  test("no exit premium, closed by hand or excluded data = UNVERIFIED, never a win or loss", () => {
    expect(logRow(T2020, closedLog({ status: "closed_eod" }), false)!.result).toBe("UNVERIFIED");
    expect(logRow(T2020, closedLog({ status: "stopped_breakeven", exitPrice: 0 }), false)!.result).toBe("UNVERIFIED");
    // Old pages book a close by hand at the entry; the report does not, even if a price were somehow present.
    const manual = logRow(T2020, closedLog({ status: "closed_manual", exitPrice: 150 }), false)!;
    expect(manual.result).toBe("UNVERIFIED");
    expect(manual.money).toBeNull();
    expect(manual.exitPremium).toBeNull();
    const unknown = logRow(T2020, closedLog({ status: "data_unknown" }), false)!;
    expect(unknown.result).toBe("UNVERIFIED");
    expect(unknown.money).toBeNull();
    const odd = logRow(T2020, closedLog({ status: "weird" as TradeLogEntry["status"], exitPrice: 150 }), false)!;
    expect(odd.result).toBe("UNVERIFIED");
  });

  test("Ai Happy futures-tracked stop: decided on the futures, warns that a tie is booked as a stop", () => {
    const e = closedLog({
      manage: "futures",
      status: "sl_hit",
      exitPrice: 70,
      signal: { strategy: "s", tf: 60, at: T0, dataAt: T0, regime: null, testedWinPct: 50, testedCalls: 40, underlying: 5600, entryU: 5600, stopU: 5570, targetsU: [5630, 5660, 5690], premiumRatio: null, netRr: null, exitRuleAt: T0 + 25 * MIN },
    });
    const r = logRow(HAPPY, e, true)!;
    expect(r.result).toBe("STOP LOSS HIT");
    expect(r.decidedOn).toBe("futures");
    expect(r.reason).toBe("Futures stop hit");
    expect(r.evidence).toMatch(/books it as a stop/);
    expect(r.tf).toBe("1h");
    expect(r.alt).toMatchObject({ unit: "futures", entry: 5600, stop: 5570, t1: 5630, t2: 5660, t3: 5690 });
    expect(r.money!.grossRs).toBe(-3000);
    expect(r.archived).toBe(true);
  });

  test("Ai Happy: the futures-exit wording only when the record shows the futures rule fired", () => {
    const signal = { strategy: "s", tf: 60, at: T0, dataAt: T0, regime: null, testedWinPct: 50, testedCalls: 40, underlying: 5600, stopU: 5570, targetsU: [5630, 5660, 5690] as [number, number, number], premiumRatio: null, netRr: null };
    const timed = logRow(HAPPY, closedLog({ manage: "futures", status: "closed_eod", exitPrice: 104, signal: { ...signal, exitRuleAt: T0 + 20 * MIN } }), false)!;
    expect(timed.reason).toBe("Timed exit before the MCX close");
    expect(timed.result).toBe("PROFIT");
    // Swept closed at the session end with no exit rule and no exit premium: plain wording, no result.
    const swept = logRow(HAPPY, closedLog({ manage: "futures", status: "closed_eod", signal }), false)!;
    expect(swept.reason).toBe("Closed at the end of the MCX session");
    expect(swept.result).toBe("UNVERIFIED");
  });

  test("a key no page report counts is not a row", () => {
    expect(logRow("TWENTY20-CRUDEOIL-15", log(), false)).toBeNull();
    expect(logRow("SOMETHING-ELSE", log(), false)).toBeNull();
  });
});

describe("Trade Card / Ai-Trust calls (decided on the futures; option exit only estimated)", () => {
  test("target = TARGET HIT, never rupees (the delta estimate is not evidence)", () => {
    const r = cardRow(card({ closed: true, result: "target", exit: 5640, pnlPts: 40, bestPts: 40, closedAt: new Date(T0 + 20 * MIN).toISOString() }), false);
    expect(r.result).toBe("TARGET HIT");
    expect(r.money).toBeNull();
    expect(r.exitPremium).toBeNull();
    expect(r.futPts).toBe(40);
    expect(r.page).toBe("Ai-Trust");
    expect(r.decidedOn).toBe("futures");
    expect(r.strike).toBe(5600);
    expect(r.alt?.unit).toBe("premium");
  });

  test("stop with the target never touched = STOP LOSS HIT", () => {
    const r = cardRow(card({ closed: true, result: "stop", exit: 5580, pnlPts: -20, bestPts: 39 }), false);
    expect(r.result).toBe("STOP LOSS HIT");
    expect(r.reached).toEqual([false, false, false]);
  });

  test("stop whose best move reached the target = AMBIGUOUS (both touched in the exit candle)", () => {
    const ce = cardRow(card({ closed: true, result: "stop", exit: 5580, pnlPts: -20, bestPts: 40 }), false);
    expect(ce.result).toBe("AMBIGUOUS");
    const pe = cardRow(card({ side: "PE", entry: 5600, stop: 5620, t1: 5560, closed: true, result: "stop", exit: 5620, pnlPts: -20, bestPts: 41 }), false);
    expect(pe.result).toBe("AMBIGUOUS");
    const peClean = cardRow(card({ side: "PE", entry: 5600, stop: 5620, t1: 5560, closed: true, result: "stop", exit: 5620, pnlPts: -20, bestPts: 39 }), false);
    expect(peClean.result).toBe("STOP LOSS HIT");
  });

  test("day end, timed exit and unknown = UNVERIFIED (futures move kept, no rupees); open = OPEN", () => {
    const de = cardRow(card({ closed: true, result: "day_end", exit: 5610, pnlPts: 10, bestPts: 25 }), false);
    expect(de.result).toBe("UNVERIFIED");
    expect(de.futPts).toBe(10);
    expect(cardRow(card({ closed: true, result: "time_exit", exit: 5595, pnlPts: -5 }), false).result).toBe("UNVERIFIED");
    expect(cardRow(card({ closed: true, result: "unknown", unknownAt: new Date(T0).toISOString() }), false).result).toBe("UNVERIFIED");
    expect(cardRow(card(), false).result).toBe("OPEN");
  });
});

describe("AI-BEST signals (this phone; decided on 1-minute futures candles)", () => {
  test("target = TARGET HIT; the modelled rupee result is never used", () => {
    const r = bestRow(best({ status: "target", exitAt: T0 + 40 * MIN, exitFut: 329, pnlRs: 3100 }));
    expect(r.result).toBe("TARGET HIT");
    expect(r.money).toBeNull();
    expect(r.futPts).toBe(6); // PE: 335 -> 329
    expect(r.expiry).toBe("2027-01-26");
    expect(r.strike).toBe(330);
    expect(r.page).toBe("AI-BEST");
    expect(r.tf).toBe("15m");
  });
  test("stop = STOP LOSS HIT with the tie warning; time / breakeven / unknown = UNVERIFIED", () => {
    const s = bestRow(best({ status: "stop", exitAt: T0 + 9 * MIN, exitFut: 338, pnlRs: -1900 }));
    expect(s.result).toBe("STOP LOSS HIT");
    expect(s.futPts).toBe(-3);
    expect(s.evidence).toMatch(/books it as a stop/);
    for (const status of ["time", "breakeven", "unknown"] as const) expect(bestRow(best({ status, exitAt: T0 + MIN, exitFut: 334 })).result).toBe("UNVERIFIED");
  });
  test("V2 signals are their own page", () => {
    expect(bestRow(best({ v2: { engine: "A", id: "A", label: "Engine A" } } as Partial<BestSignal>)).page).toBe("AI-BEST V2");
  });
});

function deepFreeze<T>(o: T): T {
  if (o && typeof o === "object" && !Object.isFrozen(o)) {
    Object.freeze(o);
    for (const v of Object.values(o as Record<string, unknown>)) deepFreeze(v);
  }
  return o;
}

describe("buildReport: merging the sources without double counting or guessing", () => {
  test("ledger copy wins, duplicates and converted card lines dropped, old logs and bad records listed", () => {
    const input = deepFreeze(mixedInput());
    const before = JSON.stringify(input);
    const b = buildReport(input);
    expect(JSON.stringify(input)).toBe(before); // nothing written back
    const ids = b.rows.map((r) => r.uid);
    expect(ids).toEqual(["card:CRUDEOIL:C10", `log:${T2020}:N1`, "log:BEST-CRUDEOIL-15:L3", "best:B1", "card:CRUDEOIL:C9", "log:BEST-CRUDEOIL-15:L2"].sort((x, y) => {
      const at = (u: string) => b.rows.find((r) => r.uid === u)!.at;
      return at(y) - at(x) || x.localeCompare(y);
    }));
    const l2 = b.rows.find((r) => r.uid === "log:BEST-CRUDEOIL-15:L2")!;
    expect(l2.result).toBe("TARGET HIT");
    expect(l2.archived).toBe(true);
    const c9 = b.rows.find((r) => r.uid === "card:CRUDEOIL:C9")!;
    expect(c9.result).toBe("TARGET HIT");
    expect(c9.archived).toBe(true);
    expect(b.rows.find((r) => r.uid === "card:CRUDEOIL:C10")!.result).toBe("AMBIGUOUS");
    expect(b.duplicates).toBe(1);
    expect(b.unattributed).toEqual([{ key: "TWENTY20-CRUDEOIL-15", calls: 1 }]);
    expect(b.unreadable).toBe(3);
    expect(b.rows.some((r) => r.uid.includes("TRUST-"))).toBe(false);
  });

  test("newest first", () => {
    const { rows } = buildReport(mixedInput());
    for (let i = 1; i < rows.length; i++) expect(rows[i - 1].at).toBeGreaterThanOrEqual(rows[i].at);
  });

  test("a source that could not be read gives no rows from it, never made-up ones", () => {
    const b = buildReport({ ledger: null, logs: {}, cards: null, best: [] });
    expect(b.rows).toEqual([]);
    expect(summarize(b.rows).winPct).toBeNull();
  });
});

describe("summary: open, unverified and ambiguous calls are never wins, losses or rupees", () => {
  const { rows } = buildReport(mixedInput());
  const s = summarize(rows);

  test("counts add up and each result is counted once", () => {
    expect(RESULTS.reduce((n, r) => n + s.counts[r], 0)).toBe(s.total);
    expect(s.total).toBe(6);
    expect(s.counts).toMatchObject({ "TARGET HIT": 3, "STOP LOSS HIT": 1, PROFIT: 1, LOSS: 0, AMBIGUOUS: 1, OPEN: 0, UNVERIFIED: 0 });
    expect(s.targetPremium).toBe(1);
    expect(s.targetFutures).toBe(2);
    expect(s.stopPremium).toBe(1);
    expect(s.stopFutures).toBe(0);
  });

  test("rupees only from priced calls; net = gross profit + gross loss - charges", () => {
    // Priced: L2 (100 -> 130), L3 (100 -> 70), N1 (NG 100 -> 150). The futures-decided target hits have no rupees.
    expect(s.priced).toBe(3);
    expect(s.profitable).toBe(2);
    expect(s.lossMaking).toBe(1);
    expect(s.winPct).toBe(66.7);
    const l2 = moneyOf("CRUDEOIL", 100, 130);
    const l3 = moneyOf("CRUDEOIL", 100, 70);
    const n1 = moneyOf("NATURALGAS", 100, 150);
    expect(s.grossProfitRs).toBe(l2.grossRs + n1.grossRs);
    expect(s.grossLossRs).toBe(l3.grossRs);
    expect(s.chargesRs).toBe(l2.chargesRs + l3.chargesRs + n1.chargesRs);
    expect(s.netRs).toBe(s.grossProfitRs + s.grossLossRs - s.chargesRs);
    // Target vs stop on levels leaves the ambiguous call out: 3 / (3 + 1).
    expect(s.targetVsStopPct).toBe(75);
  });

  test("open and unverified calls never move a rupee or a win count", () => {
    const extra: CallRow[] = [
      logRow(T2020, log({ id: "O1", entry: 100 }), false)!,
      logRow(T2020, closedLog({ id: "U1", status: "closed_eod" }), false)!,
    ];
    const s2 = summarize([...rows, ...extra]);
    expect(s2.counts.OPEN).toBe(1);
    expect(s2.counts.UNVERIFIED).toBe(1);
    expect(s2.priced).toBe(s.priced);
    expect(s2.netRs).toBe(s.netRs);
    expect(s2.winPct).toBe(s.winPct);
  });

  test("by commodity and by page", () => {
    const bySym = groupSummaries(rows, (r) => r.sym);
    expect(bySym.map((g) => [g.key, g.s.total])).toEqual([["CRUDEOIL", 4], ["NATURALGAS", 2]]);
    const byPage = groupSummaries(rows, (r) => r.page);
    expect(Object.fromEntries(byPage.map((g) => [g.key, g.s.total]))).toEqual({ "Best Call": 2, "Ai-Trust": 2, "Ai20-20": 1, "AI-BEST": 1 });
    expect(byPage.reduce((n, g) => n + g.s.total, 0)).toBe(rows.length);
  });
});

describe("filters (IST calendar days)", () => {
  const now = ist("2026-12-29T21:00:00");
  test("today starts at midnight IST", () => {
    expect(istDayStart(now)).toBe(ist("2026-12-29T00:00:00"));
    expect(periodRange("today", now).from).toBe(ist("2026-12-29T00:00:00"));
    expect(periodRange("7d", now).from).toBe(ist("2026-12-23T00:00:00"));
    expect(periodRange("all", now)).toEqual({ from: null, to: null });
  });
  test("custom dates include both days; a bad date leaves that end open", () => {
    expect(dayRange("2026-12-28", "2026-12-28")).toEqual({ from: ist("2026-12-28T00:00:00"), to: ist("2026-12-29T00:00:00") });
    expect(dayRange("", "2026-12-28")).toEqual({ from: null, to: ist("2026-12-29T00:00:00") });
    expect(dayRange("28/12/2026", "x")).toEqual({ from: null, to: null });
  });
  test("market and page filters", () => {
    const { rows } = buildReport(mixedInput());
    expect(filterRows(rows, { from: null, to: null, sym: "NATURALGAS", page: ALL_PAGES }).every((r) => r.sym === "NATURALGAS")).toBe(true);
    expect(filterRows(rows, { from: null, to: null, sym: "ALL", page: "Ai-Trust" }).map((r) => r.uid).sort()).toEqual(["card:CRUDEOIL:C10", "card:CRUDEOIL:C9"]);
    const day = dayRange("2026-12-28", "2026-12-28");
    const midnight = filterRows([{ ...rows[0], at: ist("2026-12-29T00:00:00") }, { ...rows[0], uid: "x", at: ist("2026-12-28T23:59:00") }], { ...day, sym: "ALL", page: ALL_PAGES });
    expect(midnight.map((r) => r.uid)).toEqual(["x"]);
  });
});

describe("formatting", () => {
  test("IST time and rupees", () => {
    expect(istDateTime(ist("2026-12-28T09:05:00"))).toBe("28 Dec 2026, 09:05 IST");
    expect(rupees(2932)).toBe("+₹2,932");
    expect(rupees(-6333)).toBe("−₹6,333");
    expect(rupees(0)).toBe("₹0");
  });
});

const okSources: ReportSources = {
  ledger: { state: "ok", calls: 2, since: ist("2026-12-01T09:00:00") },
  cards: { state: "ok", calls: 2 },
  logs: { keys: 6, calls: 8 },
  best: { calls: 2 },
};

describe("the report screen", () => {
  const now = ist("2026-12-29T21:00:00");
  test("shows every result, both markets, each page and the evidence notes; no NaN or undefined", () => {
    const html = renderToStaticMarkup(createElement(CallReportView, { built: buildReport(mixedInput()), sources: okSources, now }));
    expect(html).toContain("AI CALL PERFORMANCE REPORT");
    for (const r of ["TARGET HIT", "STOP LOSS HIT", "PROFIT", "AMBIGUOUS"]) expect(html).toContain(`data-result="${r}"`);
    for (const t of ["Crude Oil", "Natural Gas", "Best Call", "Ai-Trust", "Ai20-20", "AI-BEST", "Win rate", "Gross profit", "Gross loss", "Net P&amp;L after charges"]) expect(html).toContain(t);
    expect(html).toContain("Expiry: not recorded");
    expect(html).toContain("Expiry: 2027-01-26");
    expect(html).toContain("UNVERIFIED — no recorded option entry and exit price pair");
    expect(html).toContain("1 duplicate line");
    expect(html).toContain("1 call in 1 older log no page report counts (TWENTY20-CRUDEOIL-15)");
    // Every result category, adding up to the total.
    expect(html).toContain("TARGET HIT 3 · STOP LOSS HIT 1 · PROFIT 1 · LOSS 0 · AMBIGUOUS 1 · OPEN 0 · UNVERIFIED 0 — together 6");
    // Futures points carry a real minus sign.
    expect(html).toContain("(−20 pts in the call&#x27;s favour)");
    expect(html).toContain("3 malformed records skipped");
    // The Trade Card has no Target 3: shown as "—", not as a miss. A trade-log call's T3 is a real level.
    expect(html).toContain("T1 ✓ · T2 ✗ · T3 —");
    expect(html).toContain("T1 ✗ · T2 ✗ · T3 ✗");
    // AI-BEST keeps no record of which levels were touched.
    expect(html).toContain("Targets reached:</span> not recorded");
    expect(html).not.toMatch(/NaN|undefined|Infinity/);
  });

  test("a source the phone cannot read says so (e.g. the ledger without the app key)", () => {
    const sources: ReportSources = { ...okSources, ledger: { state: "error", message: "This needs your app access key." } };
    const html = renderToStaticMarkup(createElement(CallReportView, { built: buildReport({ ...mixedInput(), ledger: null }), sources, now }));
    expect(html).toContain("not available — This needs your app access key.");
  });

  test("no calls in range", () => {
    const html = renderToStaticMarkup(createElement(CallReportView, { built: buildReport(mixedInput()), sources: okSources, now, initial: { period: "today" } }));
    expect(html).toContain("No recorded calls match these filters.");
    expect(html).toContain("Calls (0)");
  });

  test("a page filter narrows the summary and the list to that page", () => {
    const html = renderToStaticMarkup(createElement(CallReportView, { built: buildReport(mixedInput()), sources: okSources, now, initial: { page: "Ai-Trust" } }));
    expect(html).toContain("Calls (2)");
    expect(html).not.toContain("Best Call · Crude Oil");
  });
});



describe("best calls: only verified positive recorded option P&L, strongest net first", () => {
  test("excludes futures-only target hits, stops, unverified and zero/negative net; ranks positive net descending", () => {
    const premiumTarget = logRow("BEST-CRUDEOIL-15", closedLog({ status: "target3_hit", targetsHit: [true, true, true], exitPrice: 130 }), false)!;
    const biggerProfit = logRow(T2020, closedLog({ status: "closed_eod", exitPrice: 150 }), false)!;
    const stop = logRow(T2020, closedLog({ status: "sl_hit", exitPrice: 70 }), false)!;
    const noExit = logRow(T2020, closedLog({ status: "closed_eod" }), false)!;
    const futuresOnly = cardRow(card({ closed: true, result: "target", exit: 5640, pnlPts: 40, bestPts: 40, closedAt: new Date(T0 + 20 * MIN).toISOString() }), false);
    const winners = bestCallRows([premiumTarget, stop, noExit, futuresOnly, biggerProfit]);
    expect(winners.map((r) => r.uid)).toEqual([biggerProfit.uid, premiumTarget.uid]);
    expect(winners.every((r) => r.money !== null && r.money.netRs > 0)).toBe(true);
  });
});
