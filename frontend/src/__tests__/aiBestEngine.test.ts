import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import type { Candle, OptionsAnalytics } from "../types";
import type { ScoredNewsArticle } from "../utils/newsScoring";
import { b76 } from "../utils/strategy/black76";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import { resampleCandles } from "../utils/candleResample";
import { pickOption } from "../utils/aiBest/options";
import { chargesFor, netRs, sellForNet, tradePlan } from "../utils/aiBest/target";
import { bestScore, scoreClass } from "../utils/aiBest/score";
import { newsCatalyst, newsEvents, usableNews } from "../utils/aiBest/news";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BestIntel } from "../components/aiBest/BestIntel";
import { weatherView, weatherCatalyst, type WxSnapshot } from "../utils/aiBest/weather";
import { DEFAULT_SETTINGS, EMPTY_DAY, riskBlocks, sanitizeSettings } from "../utils/aiBest/risk";
import { dayStateOf, resolveSignal, type BestSignal } from "../utils/aiBest/history";
import { bestEngine, type BestView } from "../utils/aiBest/engine";
import type { Setup } from "../utils/aiBest/kit";

// Made-up prices and quotes throughout -- never results.
const NOW = Date.parse("2026-12-22T08:30:00Z"); // Tuesday 14:00 IST, MCX open
const EXPIRY = "2027-01-15";

function chain(F: number, step: number, opts: { spread?: number; volume?: number; at?: number } = {}): OptionsAnalytics {
  const T = 15 / 252;
  const rows = Array.from({ length: 11 }, (_, i) => {
    const K = Math.round(F / step) * step + (i - 5) * step;
    const leg = (call: boolean) => {
      const p = b76(F, K, T, 0.35, call);
      const h = (opts.spread ?? 0.4) / 200;
      return { ltp: p, oi: 8000, iv: 35, volume: opts.volume ?? 5000, change: 0, changePercent: 0, bid: p * (1 - h), ask: p * (1 + h) };
    };
    return { strike: K, call: leg(true), put: leg(false) };
  });
  return { symbol: "CRUDEOIL", tradingSymbol: "CRUDEOIL FUT", expiry: EXPIRY, spot: F, atmStrike: null, pcr: null, bias: "neutral", support: null, resistance: null, maxPain: null, rows } as unknown as OptionsAnalytics;
}

describe("option selection uses the real chain only", () => {
  test("ATM / ITM with delta 0.45-0.75, exact contract label; nothing without a chain", () => {
    const p = pickOption("CRUDEOIL", "CE", chain(6000, 50), NOW - 30_000, 6000, NOW);
    expect(p.chosen).not.toBeNull();
    expect(p.chosen!.delta!).toBeGreaterThanOrEqual(0.45);
    expect(p.chosen!.delta!).toBeLessThanOrEqual(0.75);
    expect(p.chosen!.label).toMatch(/^CRUDEOIL \d+ CE · 15 Jan 2027$/);
    expect(p.chosen!.strike).toBeLessThanOrEqual(6000);
    const none = pickOption("CRUDEOIL", "CE", null, null, 6000, NOW);
    expect(none.chosen).toBeNull();
    expect(none.reasons[0]).toMatch(/NO TRADE/);
  });
  test("a stale chain, a wide spread or thin volume blocks the pick", () => {
    expect(pickOption("CRUDEOIL", "PE", chain(6000, 50), NOW - 5 * 60_000, 6000, NOW).chosen).toBeNull();
    expect(pickOption("CRUDEOIL", "PE", chain(6000, 50, { spread: 5 }), NOW, 6000, NOW).chosen).toBeNull();
    expect(pickOption("CRUDEOIL", "PE", chain(6000, 50, { volume: 10 }), NOW, 6000, NOW).chosen).toBeNull();
  });
});

describe("Rs 2,000 target engine", () => {
  test("the solved sell price makes exactly the net target after every charge, for both lot sizes", () => {
    for (const [buy, qty] of [
      [180, 100],
      [18, 1250],
    ]) {
      const sell = sellForNet(buy, qty, 2000, DEFAULT_COSTS);
      expect(netRs(buy, sell, qty, DEFAULT_COSTS)).toBeCloseTo(2000, 6);
      expect(chargesFor(buy, sell, qty, DEFAULT_COSTS)).toBeGreaterThan(40);
    }
  });
  test("plan: net Rs 2,000, gross above it, a stop below the buy, the future's move to the target", () => {
    const pick = pickOption("CRUDEOIL", "CE", chain(6000, 50), NOW, 6000, NOW);
    const base = { side: "CE" as const, opt: pick.chosen!, futures: 6000, F: pick.F!, T: pick.T!, invalidation: 5985, atr5: 12, pace: 1.5, lot: 100, tick: 0.1, minutesToClose: 500, costs: DEFAULT_COSTS };
    const p = tradePlan({ ...base, s: { targetRs: 2000, mode: "net", lots: 1 } })!;
    expect(p.netRs).toBe(2000);
    expect(p.grossRs).toBeGreaterThan(2000);
    expect(p.stop).toBeLessThan(p.buy);
    expect(p.futTarget).toBeGreaterThan(6000);
    expect(p.maxLossRs).toBeGreaterThan(0);
    expect(p.timeExitMin).toBeGreaterThanOrEqual(15);
    const g = tradePlan({ ...base, s: { targetRs: 2000, mode: "gross", lots: 1 } })!;
    expect(g.grossRs).toBe(2000);
    expect(g.netRs).toBeLessThan(2000);
    const two = tradePlan({ ...base, s: { targetRs: 2000, mode: "net", lots: 2 } })!;
    expect(two.qty).toBe(200);
    expect(two.netRs).toBe(4000);
  });
});

describe("score and classes", () => {
  const setup: Setup = { id: "breakout", side: "CE", tf: 3, stage: "TRIGGERED", watchAt: 0, triggerAt: 0, trigger: "", price: 100, confirm: 100, invalidation: 99, level: { price: 100, kind: "resistance", tests: 3, label: "resistance" }, atr: 1, evidence: [{ label: "a", ok: true }], relVol: 1.6 };
  const base = { setup, catalyst: null, backdrop: 0 as const, backdropLabel: "", agreeTfs: 1, contextWith: 3, contextAgainst: 0, vwapSide: true, roomAtr: null, needAtr: 2, expansion: 1.4, rocAtr: 1.2, opt: null, maxSpread: 2 };
  test("classes and the 100-point ceiling; no catalyst can be Good but never Strong", () => {
    expect([scoreClass(90), scoreClass(80), scoreClass(70), scoreClass(50)]).toEqual(["Strong", "Good", "Watch only", "No trade"]);
    const opt = { strike: 0, side: "CE" as const, moneyness: "ATM" as const, label: "", ltp: 1, bid: 1, ask: 1, spreadPct: 0.4, volume: 9000, oi: 9000, ivPct: 30, delta: 0.55, gamma: 0, thetaSession: 0, ok: true, reasons: [] };
    const s = bestScore({ ...base, opt });
    expect(s.total).toBeLessThanOrEqual(85);
    expect(s.cls).not.toBe("Strong");
    expect(s.parts.reduce((x, p) => x + p.max, 0)).toBe(100);
    const withNews = bestScore({ ...base, opt, catalyst: { at: 0, dir: 1, label: "x", strength: 100 } });
    expect(withNews.total).toBeGreaterThan(s.total);
    expect(bestScore({ ...base, opt, catalyst: { at: 0, dir: -1, label: "x", strength: 100 } }).parts[0].got).toBe(0);
  });
});

const art = (h: string, minAgo: number, extra: Partial<ScoredNewsArticle> = {}): ScoredNewsArticle =>
  ({ headline: h, summary: "", source: "Reuters", url: "u", publishedAt: new Date(NOW - minAgo * 60_000).toISOString(), affectedMarket: "CRUDE", importance: 90, bullishScore: 0, bearishScore: 0, confidence: 80, expectedMove: "bullish", timeImpact: "1h", matchedRules: [], sourceTier: 1, relevancePct: 0, sourceQualityPct: 0, recencyPct: 0, marketImpactPct: 0, impactScale: 3, ...extra }) as ScoredNewsArticle;

describe("news intelligence", () => {
  test("recycled copies merge into one story with the first time; rumours are marked; only fresh material news is a catalyst", () => {
    const ev = newsEvents([art("OPEC agrees deeper output cut - Reuters", 10), art("OPEC agrees deeper output cut", 400)], "CRUDEOIL", NOW, [], 10);
    expect(ev).toHaveLength(1);
    expect(ev[0].copies).toBe(2);
    expect(ev[0].recycled).toBe(true);
    expect(newsCatalyst(ev, NOW)).toBeNull();
    const fresh = newsEvents([art("Pipeline outage cuts supply sharply", 5)], "CRUDEOIL", NOW, [], 10);
    expect(fresh[0].tags).toContain("supply");
    expect(newsCatalyst(fresh, NOW)?.dir).toBe(1);
    const rumour = newsEvents([art("Iran reportedly considering export halt", 5)], "CRUDEOIL", NOW, [], 10);
    expect(rumour[0].confirmed).toBe("unconfirmed");
    expect(newsEvents([art("Gas storage rises", 5, { affectedMarket: "NG" })], "CRUDEOIL", NOW, [], 10)).toHaveLength(0);
  });
});

describe("weather revisions", () => {
  const days = (start: number, hdd: number) => Array.from({ length: 15 }, (_, i) => ({ date: new Date(Math.floor(start / 86_400_000) * 86_400_000 + i * 86_400_000).toISOString().slice(0, 10), hdd, cdd: 0 }));
  const snap = (at: number, g: number, e: number): WxSnapshot => ({ at, models: { gfs: days(at - 86_400_000, g), ecmwf: days(at - 86_400_000, e) } });
  test("both models colder than a day earlier = bullish demand; disagreement or one model = no direction", () => {
    const v = weatherView({ snapshots: [snap(NOW - 24 * 3600_000, 20, 20), snap(NOW - 3600_000, 21, 21.5)], basket: "", source: "" });
    expect(v.dir).toBe(1);
    expect(v.agree).toBe(true);
    expect(weatherCatalyst(v, NOW)?.dir).toBe(1);
    const mixed = weatherView({ snapshots: [snap(NOW - 24 * 3600_000, 20, 20), snap(NOW - 3600_000, 21, 19)], basket: "", source: "" });
    expect(mixed.dir).toBe(0);
    expect(weatherView({ snapshots: [], basket: "", source: "" }).summary).toMatch(/DATA UNAVAILABLE/);
  });
});

describe("risk manager and history", () => {
  const sig = (over: Partial<BestSignal> = {}): BestSignal => ({ id: "x", sym: "CRUDEOIL", side: "CE", setup: "breakout", tf: 1, at: NOW - 20 * 60_000, score: 80, option: "", strike: 6000, expiry: EXPIRY, fut: 6000, futStop: 5990, futT1: 6015, futTarget: 6030, buy: 150, target: 172, stop: 140, qty: 100, netTargetRs: 2000, maxLossRs: 1100, timeExitAt: NOW + 20 * 60_000, sigma: 0.35, T: 15 / 252, basis: 0, half: 0.002, slip: 0, costs: DEFAULT_COSTS, validated: false, status: "open", ...over });
  const bar = (min: number, l: number, h: number) => ({ t: NOW - min * 60_000, o: (l + h) / 2, h, l, c: (l + h) / 2, v: 1 });
  test("stop, target, same-candle = stop, and the day's limits", () => {
    expect(resolveSignal(sig(), [bar(19, 5995, 6005), bar(18, 5989, 6000)], NOW).status).toBe("stop");
    expect(resolveSignal(sig(), [bar(19, 5995, 6031)], NOW).status).toBe("target");
    expect(resolveSignal(sig(), [bar(19, 5989, 6031)], NOW).status).toBe("stop");
    expect(resolveSignal(sig(), [bar(19, 5995, 6005)], NOW).status).toBe("open");
    const day = dayStateOf([sig({ status: "stop", pnlRs: -1100, exitAt: NOW - 5 * 60_000 }), sig({ id: "y", sym: "NATURALGAS" })], NOW);
    expect(day.trades).toBe(2);
    expect(day.lossRs).toBe(1100);
    expect(day.open).toEqual(["NATURALGAS"]);
    expect(riskBlocks("CRUDEOIL", DEFAULT_SETTINGS, day, NOW).join(" ")).toMatch(/Cool-down/);
    expect(riskBlocks("NATURALGAS", DEFAULT_SETTINGS, day, NOW).join(" ")).toMatch(/already open/);
    expect(riskBlocks("CRUDEOIL", DEFAULT_SETTINGS, EMPTY_DAY, NOW)).toEqual([]);
    expect(sanitizeSettings({ targetRs: -5, lots: 999 } as never)).toMatchObject({ targetRs: 200, lots: 20, mode: "net" });
  });
});

// A synthetic market: 1-minute candles over 20 weekday sessions (09:00-23:30 IST), random walk with volume.
function market(sessions: number, endMs: number): Candle[] {
  let seed = 11;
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

describe("engine", () => {
  const m1 = market(20, NOW);
  const input = { sym: "CRUDEOIL" as const, now: NOW, m1: m1.slice(-1800), c5: resampleCandles(m1, 5), c30: resampleCandles(m1, 30), chain: chain(m1[m1.length - 1].close, 50), chainAt: NOW - 20_000, news: [], lot: 100, settings: DEFAULT_SETTINGS, day: EMPTY_DAY };
  test("no candles = DATA UNAVAILABLE; a weekend = CLOSED", () => {
    expect(bestEngine({ ...input, m1: [], c5: [], c30: [] }).headline).toMatch(/DATA UNAVAILABLE/);
    const sat = Date.parse("2026-12-26T08:30:00Z");
    expect(bestEngine({ ...input, now: sat }).verdict).toBe("CLOSED");
  });
  test("candles after `now` change nothing (no look-ahead), and every verdict carries its reasons", () => {
    const cut = (c: Candle[]) => c.filter((x) => Date.parse(x.date) < NOW);
    const a = bestEngine(input);
    const b = bestEngine({ ...input, m1: cut(input.m1), c5: cut(input.c5), c30: cut(input.c30) });
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.data.map((r) => r.label)).toContain("Option chain");
    if (a.verdict !== "TRIGGERED") expect(a.reasons.length).toBeGreaterThan(0);
    expect(a.price).not.toBeNull();
  });
  test("without an option chain it can never be TRIGGERED", () => {
    for (let k = 0; k < 40; k++) {
      const now = NOW - k * 7 * 60_000;
      expect(bestEngine({ ...input, now, chain: null, chainAt: null }).verdict).not.toBe("TRIGGERED");
    }
  });
});

describe("news feed down = nothing was checked (never 'no news')", () => {
  const m1 = market(20, NOW);
  const input = { sym: "CRUDEOIL" as const, now: NOW, m1: m1.slice(-1800), c5: resampleCandles(m1, 5), c30: resampleCandles(m1, 30), chain: chain(m1[m1.length - 1].close, 50), chainAt: NOW - 20_000, news: [] as ScoredNewsArticle[], lot: 100, settings: DEFAULT_SETTINGS, day: EMPTY_DAY };
  const text = (v: BestView) => renderToStaticMarkup(createElement(BestIntel, { v })).replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  test("the news service's { available: false } answer becomes 'no feed'; a working feed passes its stories on", () => {
    expect(usableNews(undefined)).toBeUndefined();
    expect(usableNews({ available: false, articles: [] })).toBeUndefined();
    expect(usableNews({ available: true, articles: [] })).toEqual([]);
    const a = [art("Pipeline outage cuts supply sharply", 5)];
    expect(usableNews({ available: true, articles: a })).toBe(a);
  });
  test("no feed: DATA UNAVAILABLE in the backdrop, the story list and the data rows; an empty working feed keeps its wording", () => {
    const down = bestEngine({ ...input, news: undefined });
    const empty = bestEngine(input);
    expect(down.newsFeed).toBe("unavailable");
    expect(empty.newsFeed).toBe("ok");
    expect(down.backdrop).toEqual({ dir: 0, label: "news feed unavailable — DATA UNAVAILABLE (nothing was checked)" });
    expect(empty.backdrop.label).toMatch(/no material news in the last 6 h/);
    expect(text(down)).toMatch(/News feed unavailable — no stories were checked \(DATA UNAVAILABLE\)/);
    expect(text(down)).not.toMatch(/No crude stories|no material news/);
    expect(text(empty)).toMatch(/No crude stories in the feed right now/);
    expect(down.data.find((r) => r.label === "News feed")).toMatchObject({ ok: null, detail: "unavailable" });
    expect(empty.data.find((r) => r.label === "News feed")).toMatchObject({ ok: true });
  });
  test("the trading result is identical either way: only the wording changes", () => {
    const trade = (v: BestView) => JSON.stringify({ verdict: v.verdict, headline: v.headline, reasons: v.reasons, setups: v.setups, decision: v.decision, option: v.option, catalyst: v.catalyst, dir: v.backdrop.dir });
    let compared = 0;
    for (let k = 0; k < 30; k++) {
      const now = NOW - k * 11 * 60_000;
      expect(trade(bestEngine({ ...input, now, news: undefined }))).toBe(trade(bestEngine({ ...input, now })));
      compared++;
    }
    expect(compared).toBe(30);
  });
});

describe("independence from Ai Happy", () => {
  test("no AI-BEST engine file imports Ai Happy's engines, stores or trade logs", () => {
    const dir = join(__dirname, "../utils/aiBest");
    for (const f of readdirSync(dir)) {
      const imports = readFileSync(join(dir, f), "utf8")
        .split("\n")
        .filter((l) => l.startsWith("import"));
      for (const l of imports) expect(l).not.toMatch(/happy|appStore|tradeLog|validated|costStore/);
    }
  });
});
