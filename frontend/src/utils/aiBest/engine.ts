// AI-BEST engine: one market at one moment. Data first (fresh 1-minute and 5-minute candles, a fresh option chain),
// then every fast setup on 1m / 3m / 5m, the catalyst (news for Crude, the weather-model revision for Natural Gas,
// the EIA report for both), the option, the Rs 2,000 plan, the score and the mandatory checks (decide.ts).
// TRIGGERED only when every check passes; otherwise WATCH (with its exact trigger) or NO TRADE (with the reasons).
// Independent of Ai Happy: it reads the app's shared data and writes nothing anywhere.

import type { Candle, OptionsAnalytics } from "../../types";
import type { ScoredNewsArticle } from "../newsScoring";
import { DEFAULT_COSTS, TICK_SIZE, type CostModel } from "../strategy/costs";
import { decide, GATE, sessionBlocks, type Decision } from "./decide";
import { buildFrames, type Trend } from "./frames";
import type { Catalyst } from "./impulse";
import { SETUP_LABEL, type BestSym, type Level, type Setup, type Side } from "./kit";
import { allLevels, dayLevels, istDay, zoneLevels } from "./levels";
import { newsCatalyst, newsEvents, type NewsEvent } from "./news";
import { pickOption, type OptionPick } from "./options";
import { riskBlocks, type BestSettings, type DayState } from "./risk";
import { bestFirst, scanFrame } from "./scan";
import { bestSession, eiaCatalyst, type BestSession } from "./session";
import { weatherCatalyst, weatherView, type BestWxPayload, type WxView } from "./weather";
import { bestDataQuality, bestIncompleteText } from "../aiBestV2/reliability";

export const DEFAULT_LOT: Record<BestSym, number> = { CRUDEOIL: 100, NATURALGAS: 1250 };

export interface BestInput {
  sym: BestSym;
  now: number;
  m1?: Candle[];
  m1Error?: string | null;
  c5?: Candle[];
  c30?: Candle[];
  chain?: OptionsAnalytics | null;
  chainAt: number | null;
  news?: ScoredNewsArticle[];
  wx?: BestWxPayload | null;
  /** Lot quantity from the exchange's instrument master (null = not loaded: the usual exchange lot is used, flagged). */
  lot: number | null;
  costs?: CostModel;
  settings: BestSettings;
  day: DayState;
}

export type Verdict = "TRIGGERED" | "WATCH" | "NO TRADE" | "CLOSED";
export interface DataRow {
  label: string;
  ok: boolean | null;
  detail: string;
}
export interface BestView {
  sym: BestSym;
  now: number;
  verdict: Verdict;
  headline: string;
  reasons: string[];
  price: number | null;
  asOf: number | null;
  vwap: number | null;
  atr1: number | null;
  atr5: number | null;
  day: { dayHigh: number; dayLow: number; pdh: number | null; pdl: number | null } | null;
  levels: Level[];
  context: { tf: number; trend: Trend }[];
  setups: Setup[];
  decision: Decision | null;
  /** Every triggered fast setup and its independent gate results, so a failed side is never hidden. */
  decisions?: Decision[];
  option: OptionPick | null;
  catalyst: Catalyst | null;
  backdrop: { dir: 1 | -1 | 0; label: string };
  news: NewsEvent[];
  /** "unavailable" = no news feed reached the engine (every source failed or it did not load): nothing was checked. */
  newsFeed: "ok" | "unavailable";
  weather: WxView | null;
  session: BestSession;
  data: DataRow[];
  lot: number;
  lotFromExchange: boolean;
}

const ago = (now: number, t: number | null) => (t === null ? "—" : `${Math.max(0, Math.round((now - t) / 60_000))} min ago`);

function crudeBackdrop(news: NewsEvent[], now: number): { dir: 1 | -1 | 0; label: string } {
  const recent = news.filter((e) => !e.recycled && e.dir !== 0 && e.impact >= 30 && now - e.at <= 6 * 3600_000);
  const sum = recent.reduce((s, e) => s + e.dir * e.impact, 0);
  const dir: 1 | -1 | 0 = sum >= 60 ? 1 : sum <= -60 ? -1 : 0;
  return { dir, label: recent.length ? `last 6 h news leans ${dir === 1 ? "bullish" : dir === -1 ? "bearish" : "neither way"} (${recent.length} stor${recent.length === 1 ? "y" : "ies"})` : "no material news in the last 6 h" };
}

export function bestEngine(x: BestInput): BestView {
  const { sym, now } = x;
  const sess = bestSession(sym, now);
  const fr = buildFrames(x.m1, x.c5, x.c30, now);
  const f1 = fr.fast.find((f) => f.tf === 1);
  const f5 = fr.fast.find((f) => f.tf === 5);
  const last1 = fr.bars1[fr.bars1.length - 1];
  const last5 = fr.bars5[fr.bars5.length - 1];
  const price = last1?.c ?? last5?.c ?? null;
  const asOf = fr.asOf1 ?? fr.asOf5;
  const atr5 = f5 && Number.isFinite(f5.s.atr[f5.t]) ? f5.s.atr[f5.t] : null;
  const atr1 = f1 && Number.isFinite(f1.s.atr[f1.t]) ? f1.s.atr[f1.t] : null;
  const d5 = fr.bars5.length ? dayLevels(fr.bars5, fr.bars5.length - 1) : null;
  const d1 = fr.bars1.length ? dayLevels(fr.bars1, fr.bars1.length - 1) : null;
  const same = d1 && d5 && last1 && last5 && istDay(last1.t) === istDay(last5.t);
  const day = d5 ? { ...d5, dayHigh: same ? Math.max(d5.dayHigh, d1!.dayHigh) : d5.dayHigh, dayLow: same ? Math.min(d5.dayLow, d1!.dayLow) : d5.dayLow } : d1;
  const vwapNow = asOf !== null ? fr.vwapAt(asOf) : NaN;
  const zones = fr.s15 ? zoneLevels(fr.s15, fr.s15.bars.length - 1) : [];
  const levels = day ? allLevels(zones, day, vwapNow) : zones;
  // Catalysts.
  const news = newsEvents(x.news, sym, now, fr.bars1, atr5 ?? NaN);
  const weather = sym === "NATURALGAS" ? weatherView(x.wx) : null;
  const catalyst = (weather ? weatherCatalyst(weather, now) : null) ?? newsCatalyst(news, now) ?? eiaCatalyst(sym, sess, now);
  const newsFeed: BestView["newsFeed"] = x.news ? "ok" : "unavailable";
  const backdrop = weather ? { dir: weather.dir, label: weather.summary } : x.news ? crudeBackdrop(news, now) : { dir: 0 as const, label: "news feed unavailable — DATA UNAVAILABLE (nothing was checked)" };
  // Data health.
  const fresh1 = fr.asOf1 !== null && now - fr.asOf1 <= GATE.m1StaleMin * 60_000;
  const fresh5 = fr.asOf5 !== null && now - fr.asOf5 <= 10 * 60_000;
  const lot = x.lot && x.lot > 0 ? x.lot : DEFAULT_LOT[sym];
  const data: DataRow[] = [
    { label: "1-minute candles", ok: fresh1, detail: fr.asOf1 === null ? `unavailable${x.m1Error ? `: ${x.m1Error}` : ""}` : `last candle closed ${ago(now, fr.asOf1)}` },
    { label: "5-minute candles", ok: fresh5, detail: fr.asOf5 === null ? "unavailable" : `last candle closed ${ago(now, fr.asOf5)}` },
    { label: "Option chain", ok: !!x.chain && !x.chain.error && x.chainAt !== null && now - x.chainAt <= 2 * 60_000, detail: !x.chain || x.chain.error ? `unavailable${x.chain?.error ? `: ${x.chain.error}` : ""}` : `updated ${ago(now, x.chainAt)}` },
    sym === "CRUDEOIL" ? { label: "News feed", ok: x.news ? true : null, detail: x.news ? `${news.length} crude stor${news.length === 1 ? "y" : "ies"} (duplicates merged)` : "unavailable" } : { label: "Weather models", ok: weather && weather.latestAt !== null ? now - weather.latestAt <= 8 * 3600_000 : null, detail: weather?.latestAt ? `latest snapshot ${ago(now, weather.latestAt)}; ${weather.models.map((m) => m.name).join(" + ") || "no model"}` : (weather?.summary ?? "unavailable") },
    { label: "Lot size", ok: !!x.lot, detail: x.lot ? `${lot} (exchange instrument master)` : `${lot} (usual exchange lot — instrument master not loaded)` },
  ];
  // Upstox rows excluded from today's or the previous session's candles (the same rule as V2 and the radar).
  const dq = bestDataQuality(x.m1, x.c5, x.c30, now);
  data.push({ label: "Upstox candle rows", ok: dq.rows === 0, detail: dq.rows ? bestIncompleteText(dq, now) : "every row Upstox sent was a valid candle" });
  const base = { sym, now, price, asOf, vwap: Number.isFinite(vwapNow) ? vwapNow : null, atr1, atr5, day: day ? { dayHigh: day.dayHigh, dayLow: day.dayLow, pdh: day.pdh, pdl: day.pdl } : null, levels, context: fr.context, catalyst, backdrop, news, newsFeed, weather, session: sess, data, lot, lotFromExchange: !!x.lot };
  if (price === null || atr5 === null || !(atr5 > 0)) return { ...base, verdict: sess.open ? "NO TRADE" : "CLOSED", headline: "DATA UNAVAILABLE — no live MCX candles", reasons: ["Without fresh candles nothing is scanned or suggested."], setups: [], decision: null, option: null };
  if (sess.open && dq.rows) return { ...base, verdict: "NO TRADE", headline: "NO TRADE — DATA INCOMPLETE", reasons: [bestIncompleteText(dq, now)], setups: [], decision: null, option: null };
  // Scan every fast frame.
  const setups = fr.fast.flatMap((f) => scanFrame(f, { levels, vwapAt: fr.vwapAt, atr5, catalyst })).sort(bestFirst);
  const picks = new Map<Side, OptionPick>();
  const option = (side: Side) => {
    if (!picks.has(side)) picks.set(side, pickOption(sym, side, x.chain, x.chainAt, price, now));
    return picks.get(side)!;
  };
  const risk = riskBlocks(sym, x.settings, x.day, now);
  const blocks = sessionBlocks(sess, fresh1, risk);
  const ctx = { sym, now, price, atr5, fr, all: setups, levels, catalyst, backdrop: backdrop.dir, backdropLabel: backdrop.label, option, lot, tick: TICK_SIZE[sym], costs: x.costs ?? DEFAULT_COSTS, settings: x.settings, minutesToClose: sess.minutesToClose ?? 0, blocks };
  const trig = setups.filter((s) => s.stage === "TRIGGERED").map((s) => decide(s, ctx));
  const go = trig.filter((d) => d.pass).sort((p, q) => q.score.total - p.score.total)[0];
  if (go) {
    const o = go.plan!;
    return { ...base, verdict: "TRIGGERED", headline: `BUY ${option(go.setup.side).chosen!.label} — ${SETUP_LABEL[go.setup.id]} (${go.setup.tf}m), score ${go.score.total} (${go.score.cls})`, reasons: [`Target Rs ${o.netRs.toLocaleString("en-IN")} net, max loss Rs ${o.maxLossRs.toLocaleString("en-IN")}, exit by ${o.timeExitMin} min.`], setups, decision: go, decisions: trig, option: option(go.setup.side) };
  }
  const best = trig.sort((p, q) => q.score.total - p.score.total)[0];
  if (best) {
    const failed = best.checks.filter((k) => k.ok !== true).map((k) => k.label);
    return { ...base, verdict: sess.open ? "NO TRADE" : "CLOSED", headline: sess.open ? `NO TRADE — ${failed[0]}` : "MCX closed", reasons: failed, setups, decision: best, decisions: trig, option: option(best.setup.side) };
  }
  const watch = setups.find((s) => s.stage === "WATCH");
  if (watch) {
    const w = decide(watch, ctx);
    return { ...base, verdict: sess.open ? "WATCH" : "CLOSED", headline: sess.open ? `WATCH — ${SETUP_LABEL[watch.id]} ${watch.side}: ${watch.trigger}` : "MCX closed", reasons: w.checks.filter((k) => k.ok !== true).map((k) => k.label), setups, decision: w, decisions: [...trig, w], option: option(watch.side) };
  }
  const ext = setups.find((s) => s.stage === "EXTENDED");
  return { ...base, verdict: sess.open ? "NO TRADE" : "CLOSED", headline: sess.open ? (ext ? "NO TRADE — the move already ran: do not chase" : "NO TRADE — no fast setup forming") : "MCX closed", reasons: ext ? [`${ext.tf}m ${ext.side} move is ${ext.stage.toLowerCase()} past its trigger.`] : ["No support reversal, rejection, breakout, VWAP cross, momentum expansion, rapid continuation or catalyst impulse on 1m / 3m / 5m."], setups, decision: null, decisions: trig, option: null };
}
