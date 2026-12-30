import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import { FRESH_MS, freshness, mayRecord, staleText } from "../utils/aiBest/freshness";
import { liveBadge, type DataAgeReport } from "../utils/liveBadge";
import { V2Panel } from "../components/aiBest/V2Panel";
import { BestSignal } from "../components/aiBest/BestSignal";
import type { V2View } from "../utils/aiBestV2/engineV2";
import type { BestView } from "../utils/aiBest/engine";

// Stale data is never shown as live: one freshness rule, the STALE labels on AI-BEST, the header badge, and no paper
// signal from stale candles. Hand-made views (never results).
const NOW = Date.parse("2026-12-22T14:36:00Z"); // 8:06 pm IST
const LAST = Date.parse("2026-12-22T14:25:00Z"); // the newest 1-minute candle: 7:55 pm IST, ended 7:56 pm IST
const M = 60_000;

describe("one freshness rule (newest finished 1-minute candle ended within 3 minutes)", () => {
  test("fresh up to 3 minutes after the candle ended, stale after; no candles = stale", () => {
    expect(freshness(NOW - M - FRESH_MS, NOW).stale).toBe(false);
    expect(freshness(NOW - M - FRESH_MS - 1, NOW).stale).toBe(true);
    expect(freshness(null, NOW)).toEqual({ lastStart: null, lastEnd: null, ageMin: null, stale: true });
    const f = freshness(LAST, NOW);
    expect(f).toMatchObject({ lastStart: LAST, lastEnd: LAST + M, ageMin: 10, stale: true });
  });
  test("the text gives the candle's own time in IST and how old the data is", () => {
    expect(staleText(freshness(LAST, NOW))).toMatch(/^last 1-minute candle 7:55\spm IST \(closed 7:56\spm\), data 10 min old$/);
    expect(staleText(freshness(null, NOW))).toBe("no 1-minute candles received");
  });
  test("a paper signal may be recorded only from fresh candles", () => {
    expect(mayRecord([{ t: NOW - 2 * M }], NOW)).toBe(true);
    expect(mayRecord([{ t: LAST }], NOW)).toBe(false);
    expect(mayRecord([], NOW)).toBe(false);
  });
});

describe("header badge: MCX open is not the same as live prices", () => {
  const rep = (o: Partial<DataAgeReport>): DataAgeReport => ({ path: "/ai-best", label: "Crude Oil", lastStart: NOW - 2 * M, ageMin: 1, stale: false, ...o });
  test("closed market = CLOSED, whatever a page reported", () => {
    expect(liveBadge(false, rep({}), "/ai-best").label).toBe("CLOSED");
    expect(liveBadge(undefined, null, "/ai-happy").label).toBe("CLOSED");
  });
  test("open, but the page on screen does not report its price age = MCX OPEN, never LIVE", () => {
    expect(liveBadge(true, null, "/ai-happy")).toEqual({ label: "MCX OPEN", tone: "open", detail: null });
    expect(liveBadge(true, rep({}), "/ai-happy").label).toBe("MCX OPEN");
  });
  test("LIVE only with fresh prices reported by this page; stale or missing prices = STALE DATA with the age", () => {
    expect(liveBadge(true, rep({}), "/ai-best").label).toBe("LIVE");
    expect(liveBadge(true, rep({ lastStart: LAST, ageMin: 10, stale: true }), "/ai-best")).toEqual({ label: "STALE DATA", tone: "stale", detail: "10 min old" });
    expect(liveBadge(true, rep({ lastStart: null, ageMin: null, stale: true }), "/ai-best")).toEqual({ label: "STALE DATA", tone: "stale", detail: "no candles" });
  });
  test("the badge and its store send nothing and store nothing on the phone", () => {
    for (const f of ["utils/liveBadge.ts", "store/dataAgeStore.ts", "utils/aiBest/freshness.ts", "layout/Header.tsx"]) {
      const src = readFileSync(join(__dirname, "..", f), "utf8");
      expect(src).not.toMatch(/fetch\(|localStorage|sessionStorage|persist\(|navigator\.sendBeacon/);
    }
  });
});

// A V2 detection as it looks when the candles stopped coming: CONFIRMED on old data, execution blocked.
const opp = (engine: "A" | "B" | "C") => ({
  opp: { engine, id: "orb", side: "CE", tf: 1, stage: "CONFIRMED", extended: false, detectedAt: LAST - 3 * M, confirmedAt: LAST },
  exec: { executable: false, status: "PRICE CONFIRMED — EXECUTION BLOCKED", blockedBy: ["1-minute data fresh (≤ 3 min): last complete candle ended 10 min ago"], checks: [{ label: "1-minute data fresh (≤ 3 min)", ok: false }] },
  score: { opportunity: 71 },
});
const v2 = {
  status: "PRICE CONFIRMED — EXECUTION BLOCKED",
  headline: "Opening-range breakout CE (1m) CONFIRMED — execution blocked",
  combined: opp("A"),
  byEngine: { A: opp("A"), B: null, C: null },
  all: [opp("A"), opp("B")],
  rel: [{ label: "1-minute data fresh (≤ 3 min)", ok: false, detail: "last complete candle ended 10 min ago", critical: true }],
  atr5: 6,
} as unknown as V2View;
const v1Quiet = { verdict: "NO TRADE", decision: null, headline: "NO TRADE — 1-minute data stale or missing" } as unknown as BestView;
const html = (el: ReturnType<typeof createElement>) => renderToStaticMarkup(el).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("V2 with stale data: STALE — NOT A LIVE OPPORTUNITY, time and age shown, no trade plan", () => {
  const out = html(createElement(V2Panel, { sym: "CRUDEOIL", v1: v1Quiet, v: v2, stale: freshness(LAST, NOW) }));
  test("the old detection is labelled STALE with the last candle time in IST and the data age", () => {
    expect(out).toContain("STALE — NOT A LIVE OPPORTUNITY");
    expect(out).toMatch(/Last 1-minute candle 7:55\spm IST \(closed 7:56\spm\), data 10 min old/);
    expect(out).toMatch(/as of 7:56\spm IST, STALE/);
    expect(out).toContain("Last reading (old, not now)");
  });
  test("no current status anywhere: every reading says STALE · was …, execution says BLOCKED — stale data", () => {
    expect(out).toContain("BLOCKED — stale data");
    expect(out).toContain("REASON: stale data — the newest 1-minute candle closed 10 min ago");
    expect(out).toContain("STALE · was CONFIRMED · blocked");
    const count = (s: string) => out.split(s).length - 1;
    expect(count("CONFIRMED · blocked")).toBe(count("STALE · was CONFIRMED · blocked"));
    expect(out).toMatch(/All V2 readings at 7:56\spm IST — STALE/);
    expect(out).not.toContain("All V2 opportunities now");
  });
  test("the trade plan is hidden: no entry, stop, target, strike or premium, nothing executable", () => {
    for (const k of ["PAPER SIGNAL READY", "Entry range", "Stop (future)", "Final target", "Strike · expiry", "Bid / ask", "Net at target"]) expect(out).not.toContain(k);
    expect(out).toContain("Trade plan hidden");
  });
  test("with fresh data the panel is unchanged (no STALE wording)", () => {
    const fresh = html(createElement(V2Panel, { sym: "CRUDEOIL", v1: v1Quiet, v: { ...v2, combined: null, all: [] } as unknown as V2View, stale: null }));
    expect(fresh).not.toContain("STALE");
    expect(fresh).toContain(v2.headline);
  });
});

describe("V1 with stale data: the old setup is labelled STALE and its trade plan is hidden", () => {
  const plan = { buy: 120, stop: 96, futStop: 6150, t1: 140, futT1: 6185, target: 160, futTarget: 6210, netRs: 3500, grossRs: 4000, chargesRs: 300, slippageRs: 200, maxLossRs: 2600, rr: 1.35, movePts: 40, moveAtr5: 2.1, holdMin: 20, timeExitMin: 30, qty: 100, lots: 1, spreadRs: 150 };
  const v = {
    sym: "CRUDEOIL",
    verdict: "NO TRADE",
    headline: "NO TRADE — 1-minute data stale or missing",
    decision: { setup: { id: "supportReversal", side: "CE", tf: 1, stage: "TRIGGERED", trigger: "made-up", invalidation: 6150 }, score: { total: 78, cls: "good", parts: [] }, checks: [{ label: "1-minute data stale or missing", ok: false }], plan },
    option: { chosen: { label: "CRUDEOIL 6200 CE", moneyness: "ATM", delta: 0.5, ivPct: 34, spreadPct: 0.4 } },
    reasons: [],
    now: NOW,
    lot: 100,
    lotFromExchange: true,
  } as unknown as BestView;
  test("stale: STALE — NOT A LIVE OPPORTUNITY with time and age; no entry, stop or target shown", () => {
    const out = html(createElement(BestSignal, { v, stale: freshness(LAST, NOW) }));
    expect(out).toContain("STALE — NOT A LIVE OPPORTUNITY");
    expect(out).toMatch(/Last 1-minute candle 7:55\spm IST \(closed 7:56\spm\), data 10 min old/);
    expect(out).toContain("Last reading (old)");
    expect(out).toContain("STALE · was 📈 CALL (CE)");
    for (const k of ["Paper entry (ask)", "If triggered: entry at", "Stop (premium)", "Net profit at target", "CRUDEOIL 6200 CE"]) expect(out).not.toContain(k);
  });
  test("fresh: the same card still shows its plan (only stale data hides it)", () => {
    const out = html(createElement(BestSignal, { v, stale: null }));
    expect(out).not.toContain("STALE");
    expect(out).toContain("Stop (premium)");
  });

  test("simple view keeps the four useful levels and hides score / mathematics by default", () => {
    const out = html(createElement(BestSignal, { v, stale: null }));
    expect(out).toContain("If triggered · paper entry");
    expect(out).toContain("Stop (premium)");
    expect(out).toContain("T1");
    expect(out).toContain("Paper target (bid)");
    expect(out).not.toContain("Score 78/100");
    expect(out).not.toContain("reward : risk");
    expect(out).not.toContain("Future move needed");
  });

  test("expanded view restores the detailed score and execution checks", () => {
    const out = html(createElement(BestSignal, { v, stale: null, expanded: true }));
    expect(out).toContain("Score 78/100");
    expect(out).toContain("reward : risk");
    expect(out).toContain("1-minute data stale or missing");
  });
  test("simple view keeps the four useful levels and hides score / mathematics by default", () => {
    const out = html(createElement(BestSignal, { v, stale: null }));
    expect(out).toContain("Paper entry (ask)");
    expect(out).toContain("Stop (premium)");
    expect(out).toContain("T1");
    expect(out).toContain("Paper target (bid)");
    expect(out).not.toContain("Score 78/100");
    expect(out).not.toContain("reward : risk");
    expect(out).not.toContain("Future move needed");
  });

  test("expanded view restores the detailed score and execution checks", () => {
    const out = html(createElement(BestSignal, { v, stale: null, expanded: true }));
    expect(out).toContain("Score 78/100");
    expect(out).toContain("reward : risk");
    expect(out).toContain("1-minute data stale or missing");
  });

});

describe("AI-BEST page wiring", () => {
  const page = readFileSync(join(__dirname, "..", "pages", "AiBest.tsx"), "utf8");
  test("every panel that can show an old reading gets the stale state; the header gets this page's price age", () => {
    for (const p of ["BestSignal", "BestPulse", "V2Panel", "BestScanner"]) expect(page).toMatch(new RegExp(`<${p}[^>]*stale=\\{stale\\}`));
    // The radar shows nothing on stale data (its own DATA UNAVAILABLE message), under the page's STALE DATA banner.
    expect(page.indexOf("⚠️ STALE DATA")).toBeLessThan(page.indexOf("<RadarPanel "));
    expect(page).toMatch(/useReportAge\(MARKET_NAME\[sym\]/);
    expect(page).toMatch(/useEffect\(\(\) => \(\) => setReport\(null\)/);
    expect(page).toContain("SIMPLE VIEW");
    expect(page).toContain("Expand details");
    expect(page).toContain("Minimise");
    expect(page).toMatch(/<RadarPanel[^>]*expanded=\\{showDetails\\}/);
    expect(page).toMatch(/<BestSignal[^>]*expanded=\\{showDetails\\}/);
  });
});
