import { describe, expect, test } from "vitest";
import type { TradeLogEntry } from "../utils/tradeLogCore";
import type { PageScore } from "../utils/callMarks";
import { pageVotes, type Family, type PageVote } from "../utils/happy/votes";
import { decideHappy, type CardRead, type HappyInput } from "../utils/happy/decide";

const NOW = Date.parse("2026-12-16T20:00:00+05:30");
const MIN = 60_000;
let n = 0;
const call = (side: "CE" | "PE", ageMin: number, extra: Partial<TradeLogEntry> = {}): TradeLogEntry => ({
  id: `c${n++}`,
  strike: 7600,
  optSide: side,
  entry: 180,
  targets: [190, 196, 202],
  stop: 170,
  targetsHit: [false, false, false],
  status: "running",
  closed: false,
  openedAt: NOW - ageMin * MIN,
  closedAt: null,
  ...extra,
});
const score = (page: string, won: number, stopped: number, netRs = 1000): PageScore => ({ page, tag: page, code: "?", route: "/", won, stopped, closed: won + stopped, running: 0, winPct: won + stopped ? Math.round((won / (won + stopped)) * 100) : null, netRs });

describe("what every page says", () => {
  test("one vote per page with a running call; split pages, practice, old, closed and other-market calls do not vote", () => {
    const logs: Record<string, TradeLogEntry[]> = {
      "TODAY-CRUDEOIL-15": [call("CE", 30)],
      "TODAY-CRUDEOIL-60": [call("CE", 10)], // same page, newer: this is its vote
      "CRUDEOIL-15": [call("CE", 5)],
      "CRUDEOIL-60": [call("PE", 20)], // AI-Test V2 split between CE and PE
      "LITE-CRUDEOIL": [call("PE", 5, { practice: true })],
      "SHOOT-CRUDEOIL-15": [call("CE", 60 * 24)], // yesterday
      "BEST-CRUDEOIL": [call("CE", 40, { closed: true, status: "sl_hit", closedAt: NOW - 5 * MIN })],
      "HAPPY-CRUDEOIL": [call("CE", 3)], // Ai Happy never votes on itself
      "TWENTY20-CRUDEOIL-V3": [call("PE", 3)], // old Ai20-20 rules: not the page's calls
      "TWENTY20-NATURALGAS-LIVE": [call("PE", 3)],
      "TWENTY20-CRUDEOIL-LIVE": [call("PE", 12)],
    };
    const { votes, mixed } = pageVotes(logs, "CRUDEOIL", NOW, [score("Ai20-20", 6, 4)], []);
    expect(votes.map((v) => [v.code, v.side, v.trust, v.ageMin, v.proven])).toEqual([
      ["20", "PE", 0.6, 12, true],
      ["T", "CE", 0.35, 10, false],
    ]);
    expect(mixed).toEqual(["AI-Test V2"]);
  });

  test("a page's weight is its 30-day record, else all time, else the unproven weight", () => {
    const logs = { "BEST-CRUDEOIL": [call("CE", 5)] };
    // 5 finished calls in 30 days is too few; all time (20) is enough.
    const v = pageVotes(logs, "CRUDEOIL", NOW, [score("Best Call", 3, 2)], [score("Best Call", 9, 11)]).votes[0];
    expect(v).toMatchObject({ trust: 0.45, proven: true, winPct: 45, sample: 20, profitable: true });
  });

  test("a page that 'wins' often but lost money counts little, and is never copied", () => {
    const logs = { "BEST-CRUDEOIL": [call("CE", 5)] };
    const v = pageVotes(logs, "CRUDEOIL", NOW, [score("Best Call", 17, 1, -4200)], []).votes[0];
    expect(v).toMatchObject({ trust: 0.2, proven: true, winPct: 94, netRs: -4200, profitable: false });
  });
});

const vote = (page: string, code: string, side: "CE" | "PE", trust: number, ageMin: number, family: Family = "trend", extra: Partial<TradeLogEntry> = {}, money = 5000): PageVote => {
  const proven = trust !== 0.35;
  return { page, tag: page, code, route: "/", family, side, key: code, call: call(side, ageMin, extra), ageMin, trust, proven, winPct: proven ? Math.round(trust * 100) : null, sample: proven ? 12 : 2, netRs: proven ? money : null, profitable: proven && money > 0 };
};
const cardSays = (action: CardRead["action"], side: "CE" | "PE" | null, reason = "", pick: CardRead["pick"] = null): CardRead => ({ action, side, reason, trust: { trust: 0.5, proven: true, winPct: 50, sample: 10, netRs: 3000, profitable: true }, pick });
const TRADE_CE = cardSays("TRADE_CE", "CE", "All 6 checks pass.");
const input = (over: Partial<HappyInput>): HappyInput => ({
  now: NOW,
  ready: true,
  marketOpen: true,
  minutesToClose: 200,
  votes: [],
  card: TRADE_CE,
  news: null,
  event: null,
  expiryToday: false,
  stopsToday: 0,
  running: null,
  coolOffUntil: null,
  ltp: () => 182,
  ...over,
});
const twoForCE = [vote("Ai20-20", "20", "CE", 0.55, 8, "momentum"), vote("Best Call", "B", "CE", 0.35, 20)];

describe("one answer per market", () => {
  test("the chart check says TRADE and a money-making page agrees: BUY with that page's levels", () => {
    const d = decideHappy(input({ votes: twoForCE }));
    expect(d).toMatchObject({ action: "BUY", side: "CE", title: "BUY CE", plan: { strike: 7600, side: "CE", entry: 182, stop: 170, targets: [190, 196, 202], from: "Ai20-20", fromCode: "20" } });
    // Chart + 2 pages + two ways of reading the market + a money-making page with 50%+ = 5 of 5.
    expect(d.stars).toBe(5);
    expect(d.why.slice(0, 3)).toEqual(["Chart check: TRADE CE — all 6 checks pass ✓", "2 pages agree: Ai20-20 (55%), Best Call (new)", "Levels from Ai20-20: 55% success, +₹5,000 a lot in 30 days"]);
  });

  test("pages alone are not enough: the chart check must say TRADE on that side (17 Dec: bought while it said avoid)", () => {
    const avoid = decideHappy(input({ votes: twoForCE, card: cardSays("AVOID", "PE", "Only a weak PE lean. Wait until the trend confirms.") }));
    expect(avoid).toMatchObject({ action: "WAIT", plan: null, reason: "The chart check says no trade: Only a weak PE lean. Wait until the trend confirms." });
    const ready = decideHappy(input({ votes: twoForCE, card: cardSays("WAIT_CE", "CE", "Trend is up but price already ran.") }));
    expect(ready).toMatchObject({ action: "WAIT", title: "GET READY · CE" });
    expect(ready.reason).toMatch(/buys when it turns TRADE/);
    expect(decideHappy(input({ votes: [] })).reason).toBe("The chart check says TRADE CE — waiting for a page to agree.");
  });

  test("a proven page or the chart on the other side means sit out", () => {
    expect(decideHappy(input({ votes: [...twoForCE, vote("Ai-Today", "T", "PE", 0.45, 15)] })).reason).toBe("Pages and chart disagree — CE: Ai20-20, Best Call, Trade Card · PE: Ai-Today. Sit out till they agree.");
    expect(decideHappy(input({ votes: twoForCE, card: cardSays("WAIT_PE", "PE") })).reason).toMatch(/^Pages and chart disagree/);
  });

  test("levels are copied only from a page that made money, with a stop no more than 20% away", () => {
    // Ai20-20 wins often but lost money lately: not copied.
    const losing = [vote("Ai20-20", "20", "CE", 0.2, 8, "momentum", {}, -3000), vote("Best Call", "B", "CE", 0.35, 20)];
    expect(decideHappy(input({ votes: losing })).reason).toMatch(/no money-making page has a fresh entry with a safe stop/);
    // 17 Dec NG: a 38% stop (₹19.40 -> ₹12.09) is never copied...
    const wide = [vote("AI-Test V2", "V2", "CE", 0.55, 5, "trend", { strike: 360, entry: 19.4, stop: 12.09, targets: [26.71, 31.59, 38.9] }), vote("Ai Lite", "L", "CE", 0.35, 5, "rules")];
    expect(decideHappy(input({ votes: wide, ltp: () => 19.4 })).action).toBe("WAIT");
    // ...the Trade Card's own plan is used instead when its stop is safe.
    const card = cardSays("TRADE_CE", "CE", "", { strike: 360, side: "CE", ltp: 19.4, atStop: 17, atT1: 21.5, atT2: 23 });
    expect(decideHappy(input({ votes: wide, card, ltp: () => 19.4 }))).toMatchObject({ action: "BUY", plan: { strike: 360, entry: 19.4, stop: 17, targets: [21.5, 23, 23], from: "Trade Card" } });
  });

  test("calls that already ran are not chased", () => {
    const d = decideHappy(input({ votes: twoForCE, ltp: () => 186 })); // 60% of the way to T1
    expect(d.action).toBe("WAIT");
  });

  test("with no fresh page call, the Trade Card's own option plan is used when it says TRADE", () => {
    const card = cardSays("TRADE_CE", "CE", "", { strike: 7650, side: "CE", ltp: 150, atStop: 140, atT1: 158, atT2: 164 });
    const d = decideHappy(input({ votes: [vote("Ai20-20", "20", "CE", 0.55, 70, "momentum")], card, ltp: () => 195 }));
    expect(d).toMatchObject({ action: "BUY", side: "CE", plan: { strike: 7650, entry: 150, stop: 140, targets: [158, 164, 164], from: "Trade Card" } });
    expect(d.stars).toBe(3);
  });

  test("no new call near an EIA report, in the last half hour, on expiry day, after a stop here, after two stops, or when MCX is shut", () => {
    const ev = { name: "EIA Weekly Crude Inventories", istLabel: "9:00 PM IST", minutesAway: 15, minutesSince: 9000 };
    expect(decideHappy(input({ votes: twoForCE, event: ev })).reason).toMatch(/in 15 min/);
    expect(decideHappy(input({ votes: twoForCE, event: { ...ev, minutesAway: 9000, minutesSince: 5 } })).reason).toMatch(/just came out/);
    expect(decideHappy(input({ votes: twoForCE, minutesToClose: 20 })).action).toBe("WAIT");
    expect(decideHappy(input({ votes: twoForCE, expiryToday: true })).reason).toMatch(/expires today/);
    expect(decideHappy(input({ votes: twoForCE, coolOffUntil: NOW + 30 * MIN })).reason).toMatch(/^Cooling off after a stop-loss here/);
    expect(decideHappy(input({ votes: twoForCE, stopsToday: 2 })).action).toBe("DONE");
    expect(decideHappy(input({ votes: twoForCE, marketOpen: false })).action).toBe("CLOSED");
    // Nor before the Trade Card has a reading: no call on half-loaded data.
    expect(decideHappy(input({ votes: twoForCE, ready: false })).reason).toMatch(/Reading the live market/);
  });

  test("news strongly against the side holds it back", () => {
    const d = decideHappy(input({ votes: twoForCE, news: { CE: "strongly_against", PE: "with" } }));
    expect(d.action).toBe("WAIT");
    expect(d.reason).toMatch(/strongly against CE/);
  });

  test("Ai Happy's own running call shows the next step, and warns when the pages turn the other way", () => {
    const running = call("CE", 30, { targetsHit: [true, false, false] });
    const d = decideHappy(input({ running, votes: [vote("Ai-Today", "T", "PE", 0.7, 5)], ltp: () => 185 }));
    expect(d).toMatchObject({ action: "RUNNING", side: "CE", title: "RUNNING CE", reason: "7600 CE bought at ₹180.00 · now ₹185.00 · stop ₹180.00" });
    expect(d.why[0]).toMatch(/^T1 done ✓/);
    expect(d.why).toContain("⚠️ Pages now lean PE — think about booking early.");
  });

  test("a call Ai Happy just made still reads BUY while the entry is fair, with the strength it was called at", () => {
    const meta = { label: "Ai Happy · 4/5", reasons: ["Buy 7600 CE near ₹180.00 — Ai20-20's levels.", "2 pages say CE: Ai20-20 (55%), Best Call (new)"], confirmingTimeframes: ["Ai20-20", "Best Call"] };
    const fresh = decideHappy(input({ running: call("CE", 3, { meta }), ltp: () => 181 }));
    expect(fresh).toMatchObject({ action: "RUNNING", fresh: true, title: "BUY CE", stars: 4, reason: "New call — buy 7600 CE near ₹180.00 (fair up to ₹183.00)." });
    expect(fresh.why[0]).toBe("2 pages say CE: Ai20-20 (55%), Best Call (new)");
    // Run away (or older than 10 minutes): an ordinary running call again.
    expect(decideHappy(input({ running: call("CE", 3, { meta }), ltp: () => 186 })).fresh).toBeUndefined();
    expect(decideHappy(input({ running: call("CE", 12, { meta }), ltp: () => 181 })).fresh).toBeUndefined();
  });
});
