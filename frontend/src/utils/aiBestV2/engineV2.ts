// AI-BEST V2 for one market at one moment (the page). Uses only candles that had finished when they were fetched,
// AI-BEST's frames, the V2 zones, the three engines on 1m / 3m / 5m, then for every opportunity the score, the
// plan and the execution check. The result keeps detection and execution apart: the best opportunity per engine,
// the combined one, and -- when it cannot be executed -- exactly why.

import type { Candle, OptionsAnalytics } from "../../types";
import type { ScoredNewsArticle } from "../newsScoring";
import { DEFAULT_COSTS, TICK_SIZE, type CostModel } from "../strategy/costs";
import { DEFAULT_LOT } from "../aiBest/engine";
import { buildFrames } from "../aiBest/frames";
import type { BestSym, Side } from "../aiBest/kit";
import { dayLevels, istDay } from "../aiBest/levels";
import { newsCatalyst, newsEvents } from "../aiBest/news";
import { pickOption, type OptionPick } from "../aiBest/options";
import { riskBlocks, type BestSettings, type DayState } from "../aiBest/risk";
import { bestSession } from "../aiBest/session";
import { weatherCatalyst, weatherView, type BestWxPayload } from "../aiBest/weather";
import { OPP_LABEL, type EngineId } from "./kit";
import { completeCandles, EXCLUDED_ROWS_LABEL, reliability, type RelRow } from "./reliability";
import { bestDecision, dayBeforeFn, decideV2, openingRanges, scanV2, type OppDecision } from "./scanV2";
import { THRESHOLDS } from "./thresholds";
import { zonesV2, type ZoneV2 } from "./zones";

export interface V2Input {
  sym: BestSym;
  now: number;
  m1?: Candle[];
  m1FetchedAt: number | null;
  /** True when m1FetchedAt is the server's own data time. */
  m1TimeKnown?: boolean;
  m1Error?: string | null;
  c5?: Candle[];
  c5FetchedAt: number | null;
  c30?: Candle[];
  chain?: OptionsAnalytics | null;
  chainAt: number | null;
  news?: ScoredNewsArticle[];
  wx?: BestWxPayload | null;
  lot: number | null;
  costs?: CostModel;
  settings: BestSettings;
  day: DayState;
  thresholds?: Record<EngineId, number | null>;
}

export type V2Status = "EXECUTABLE PAPER SIGNAL" | "PRICE CONFIRMED — EXECUTION BLOCKED" | "WATCH" | "EXTENDED — DO NOT CHASE" | "NO OPPORTUNITY" | "MCX CLOSED" | "DATA UNAVAILABLE" | "DATA INCOMPLETE";
export interface V2View {
  sym: BestSym;
  now: number;
  price: number | null;
  atr5: number | null;
  status: V2Status;
  headline: string;
  reasons: string[];
  byEngine: Record<EngineId, OppDecision | null>;
  combined: OppDecision | null;
  all: OppDecision[];
  zones: ZoneV2[];
  rel: RelRow[];
}

const IST = 5.5 * 3600_000;

export function bestV2(x: V2Input): V2View {
  const { sym, now } = x;
  const sess = bestSession(sym, now);
  const m1 = completeCandles(x.m1, 1, x.m1FetchedAt, now);
  const c5 = completeCandles(x.c5, 5, x.c5FetchedAt, now);
  const fr = buildFrames(m1, c5, x.c30, now);
  const f5 = fr.fast.find((f) => f.tf === 5);
  const atr5 = f5 && f5.s.atr[f5.t] > 0 ? f5.s.atr[f5.t] : NaN;
  const last1 = fr.bars1[fr.bars1.length - 1];
  const last5 = fr.bars5[fr.bars5.length - 1];
  const price = last1?.c ?? last5?.c ?? NaN;
  const news = newsEvents(x.news, sym, now, fr.bars1, atr5);
  const wx = sym === "NATURALGAS" ? weatherView(x.wx) : null;
  const rel = reliability({ now, sessionOpen: sess.open, sessionStart: istDay(now) * 86_400_000 - IST + 9 * 3600_000, m1: x.m1, m1FetchedAt: x.m1FetchedAt, m1TimeKnown: x.m1TimeKnown, m1Error: x.m1Error ?? null, c5: x.c5, c30: x.c30, last5End: fr.asOf5, chain: x.chain, chainAt: x.chainAt, lotFromExchange: !!x.lot, weatherAt: wx ? wx.latestAt : undefined, newsKnown: { known: news.filter((e) => e.known).length, total: news.length } });
  const empty: V2View = { sym, now, price: Number.isFinite(price) ? price : null, atr5: Number.isFinite(atr5) ? atr5 : null, status: sess.open ? "DATA UNAVAILABLE" : "MCX CLOSED", headline: sess.open ? "DATA UNAVAILABLE — no complete MCX candles" : "MCX closed", reasons: [], byEngine: { A: null, B: null, C: null }, combined: null, all: [], zones: [], rel };
  // Upstox rows excluded from today's or the previous session: no opportunity is shown at all (not only blocked).
  const excluded = sess.open ? rel.find((r) => r.label === EXCLUDED_ROWS_LABEL && r.ok === false) : undefined;
  if (excluded) return { ...empty, status: "DATA INCOMPLETE", headline: "DATA INCOMPLETE — no opportunity or plan from incomplete candles", reasons: [excluded.detail] };
  if (!f5 || !(atr5 > 0) || !Number.isFinite(price)) return empty;
  const t15 = fr.s15 ? fr.s15.bars.length - 1 : -1;
  const zones = zonesV2(f5.s, f5.t, fr.s15, t15, atr5);
  const d5 = dayLevels(fr.bars5, fr.bars5.length - 1);
  const newsCat = newsCatalyst(news, now);
  const wxCat = wx ? weatherCatalyst(wx, now) : null;
  const opps = scanV2(fr.fast, { a: { atr5, ranges: openingRanges(fr.bars1, now), pdh: d5.pdh, pdl: d5.pdl, dayBefore: dayBeforeFn(fr.bars1) }, b: { atr5, zones }, c: { atr5, news: newsCat, weather: wxCat, eiaAt: sess.eiaAt } });
  const picks = new Map<Side, OptionPick>();
  const option = (side: Side) => {
    if (!picks.has(side)) picks.set(side, pickOption(sym, side, x.chain, x.chainAt, price, now));
    return picks.get(side)!;
  };
  const recent = news.filter((e) => !e.recycled && e.dir !== 0 && e.impact >= 30 && now - e.at <= 6 * 3600_000).reduce((s, e) => s + e.dir * e.impact, 0);
  const backdrop: 1 | -1 | 0 = wx ? wx.dir : recent >= 60 ? 1 : recent <= -60 ? -1 : 0;
  const th = x.thresholds ?? THRESHOLDS[sym];
  const all = opps
    .map((o) =>
      decideV2(o, {
        price,
        atr5,
        frames: fr.fast,
        trend15: fr.context.find((c) => c.tf === 15)?.trend ?? "unknown",
        catalyst: newsCat ?? wxCat,
        backdrop,
        option,
        zones,
        lot: x.lot && x.lot > 0 ? x.lot : DEFAULT_LOT[sym],
        tick: TICK_SIZE[sym],
        costs: x.costs ?? DEFAULT_COSTS,
        settings: x.settings,
        minutesToClose: sess.minutesToClose ?? 0,
        session: sess,
        rel,
        risk: riskBlocks(sym, x.settings, x.day, now),
        threshold: (e) => th[e],
      }),
    )
    .sort(bestDecision);
  const byEngine = { A: all.find((d) => d.opp.engine === "A") ?? null, B: all.find((d) => d.opp.engine === "B") ?? null, C: all.find((d) => d.opp.engine === "C") ?? null };
  const top = all[0] ?? null;
  if (!sess.open) return { ...empty, status: "MCX CLOSED", headline: "MCX closed", byEngine, combined: top, all, zones };
  if (!top) return { ...empty, status: "NO OPPORTUNITY", headline: "No fast opportunity forming on 1m / 3m / 5m", reasons: ["No breakout, reversal, sweep, ignition, continuation or catalyst reaction right now."], zones };
  const o = top.opp;
  const what = `${OPP_LABEL[o.id]} ${o.side} (${o.tf}m)`;
  const headline =
    top.exec.status === "EXECUTABLE PAPER SIGNAL"
      ? `PAPER SIGNAL — ${top.pick?.chosen?.label ?? o.side}: ${what}`
      : top.exec.status === "PRICE CONFIRMED — EXECUTION BLOCKED"
        ? `${what} CONFIRMED — execution blocked: ${top.exec.blockedBy[0]}`
        : top.exec.status === "WATCH"
          ? `WATCH — ${what}: ${o.trigger}`
          : `${what} already ran — do not chase`;
  return { ...empty, status: top.exec.status, headline, reasons: top.exec.blockedBy, byEngine, combined: top, all, zones };
}
