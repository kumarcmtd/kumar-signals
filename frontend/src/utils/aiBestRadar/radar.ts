// AI-BEST Radar for one market at one moment (the page). Finished candles only (a candle counts once it ended by
// the time its data came from the exchange), AI-BEST's frames and levels, the V2 zones, then scanRadar on 1m / 3m /
// 5m and, for each opportunity, the manual trading information. Detection only: nothing here is recorded, nothing
// is executed, and a missing option chain never removes an opportunity.

import type { Candle, OptionsAnalytics } from "../../types";
import type { ScoredNewsArticle } from "../newsScoring";
import { DEFAULT_COSTS, TICK_SIZE, type CostModel } from "../strategy/costs";
import { DEFAULT_LOT } from "../aiBest/engine";
import { buildFrames, framesMemo, type FramesMemo, type Trend } from "../aiBest/frames";
import type { BestSym, Side } from "../aiBest/kit";
import { allLevels, dayLevels, istDay, zoneLevels } from "../aiBest/levels";
import { newsCatalyst, newsEvents } from "../aiBest/news";
import { pickOption, type OptionPick } from "../aiBest/options";
import type { BestSettings } from "../aiBest/risk";
import { bestSession, eiaCatalyst } from "../aiBest/session";
import { weatherCatalyst, weatherView, type BestWxPayload } from "../aiBest/weather";
import { completeCandles, EXCLUDED_ROWS_LABEL, reliability, type RelRow } from "../aiBestV2/reliability";
import { dayBeforeFn, openingRanges } from "../aiBestV2/scanV2";
import { zonesV2 } from "../aiBestV2/zones";
import type { RadarItem } from "./kit";
import { manualTrade, type ManualTrade } from "./manual";
import { retestLines, scanRadar } from "./scan";

export interface RadarInput {
  sym: BestSym;
  now: number;
  m1?: Candle[];
  m1FetchedAt: number | null;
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
  /** Reuse between passes over the same feeds (the replay makes one per minute; see RadarMemo). */
  memo?: RadarMemo;
}

/** What a caller making many passes over the same candle arrays can reuse: the finished 5-minute candles (they change
 *  only when one more has finished) and the 5-minute side of the frames (FramesMemo). The arrays must not be changed
 *  in place while it is in use. Results are the same as without it. */
export interface RadarMemo {
  frames: FramesMemo;
  c5: { src: Candle[]; t: number[]; n: number; v: Candle[] } | null;
}
export const radarMemo = (): RadarMemo => ({ frames: framesMemo(), c5: null });

/** completeCandles(x.c5, 5, x.c5FetchedAt, now), reused while the same candles have finished: for one array, the
 *  candles that finished by a cut-off are fixed by their number (a later cut-off only adds candles). */
function finished5(x: RadarInput, now: number): Candle[] {
  const memo = x.memo;
  if (!memo || !x.c5) return completeCandles(x.c5, 5, x.c5FetchedAt, now);
  const cut = Math.min(now, x.c5FetchedAt ?? now);
  const same = memo.c5 !== null && memo.c5.src === x.c5;
  const t = same ? memo.c5!.t : x.c5.map((c) => Date.parse(c.date));
  let n = 0;
  for (const ti of t) if (ti + 5 * 60_000 <= cut) n++;
  if (same && memo.c5!.n === n) return memo.c5!.v;
  const v = completeCandles(x.c5, 5, x.c5FetchedAt, now);
  memo.c5 = { src: x.c5, t, n, v };
  return v;
}

export interface RadarView {
  sym: BestSym;
  now: number;
  /** DATA INCOMPLETE: Upstox rows excluded from today's or the previous session (reliability.ts bestDataQuality) --
   *  nothing is listed, and the lifecycle and the paper log pause (they run only while LIVE). */
  status: "LIVE" | "MCX CLOSED" | "DATA UNAVAILABLE" | "DATA INCOMPLETE";
  price: number | null;
  atr5: number | null;
  items: RadarItem[];
  manual: Record<string, ManualTrade>;
  context: { tf: number; trend: Trend }[];
  /** The catalyst (news, weather revision, EIA) and the market's move since it became known (five-minute ATRs,
   *  + = its way). It adds context only; it never makes an opportunity by itself. */
  catalyst: { kind: "news" | "weather" | "eia"; label: string; dir: 1 | -1 | 0; at: number; reactionAtr5: number | null } | null;
  rel: RelRow[];
}

const IST = 5.5 * 3600_000;

export function buildRadar(x: RadarInput): RadarView {
  const { sym, now } = x;
  const sess = bestSession(sym, now);
  const m1 = completeCandles(x.m1, 1, x.m1FetchedAt, now);
  const c5 = finished5(x, now);
  const fr = buildFrames(m1, c5, x.c30, now, x.memo?.frames);
  const f5 = fr.fast.find((f) => f.tf === 5);
  const atr5 = f5 && f5.s.atr[f5.t] > 0 ? f5.s.atr[f5.t] : NaN;
  const last1 = fr.bars1[fr.bars1.length - 1];
  const last5 = fr.bars5[fr.bars5.length - 1];
  const price = last1?.c ?? last5?.c ?? NaN;
  const news = newsEvents(x.news, sym, now, fr.bars1, atr5);
  const wx = sym === "NATURALGAS" ? weatherView(x.wx) : null;
  const rel = reliability({ now, sessionOpen: sess.open, sessionStart: istDay(now) * 86_400_000 - IST + 9 * 3600_000, m1: x.m1, m1FetchedAt: x.m1FetchedAt, m1TimeKnown: x.m1TimeKnown, m1Error: x.m1Error ?? null, c5: x.c5, c30: x.c30, last5End: fr.asOf5, chain: x.chain, chainAt: x.chainAt, lotFromExchange: !!x.lot, weatherAt: wx ? wx.latestAt : undefined, newsKnown: { known: news.filter((e) => e.known).length, total: news.length } });
  const empty: RadarView = { sym, now, status: sess.open ? "DATA UNAVAILABLE" : "MCX CLOSED", price: Number.isFinite(price) ? price : null, atr5: Number.isFinite(atr5) ? atr5 : null, items: [], manual: {}, context: fr.context, catalyst: null, rel };
  if (sess.open && rel.some((r) => r.label === EXCLUDED_ROWS_LABEL && r.ok === false)) return { ...empty, status: "DATA INCOMPLETE" };
  if (!sess.open || !f5 || !(atr5 > 0) || !Number.isFinite(price)) return empty;
  // Stale feed: the newest finished 1-minute candle ended more than 3 minutes ago -> nothing is scanned (old setups
  // are never shown as live).
  if (!last1 || now - (last1.t + 60_000) > 3 * 60_000) return empty;
  // Catalysts (they add context; they never create a confirmed opportunity by themselves).
  const newsCat = newsCatalyst(news, now);
  const wxCat = wx ? weatherCatalyst(wx, now) : null;
  const eiaCat = eiaCatalyst(sym, sess, now);
  const catalyst = wxCat ?? newsCat ?? eiaCat;
  const catalystKind = wxCat ? "weather" : newsCat ? "news" : eiaCat ? "eia" : null;
  // V1 levels (15-minute zones, the day's and previous day's high / low, VWAP) and V2 zones / ranges.
  const t15 = fr.s15 ? fr.s15.bars.length - 1 : -1;
  const d5 = dayLevels(fr.bars5, fr.bars5.length - 1);
  const asOf = fr.asOf1 ?? fr.asOf5;
  const vwapNow = asOf !== null ? fr.vwapAt(asOf) : NaN;
  const levels = allLevels(fr.s15 ? zoneLevels(fr.s15, t15) : [], d5, vwapNow);
  const zones = zonesV2(f5.s, f5.t, fr.s15, t15, atr5);
  const ranges = openingRanges(fr.bars1, now);
  const trend15 = fr.context.find((c) => c.tf === 15)?.trend ?? "unknown";
  const items = scanRadar(fr.fast, {
    atr5,
    v1: { levels, vwapAt: fr.vwapAt, atr5, catalyst },
    v2: { a: { atr5, ranges, pdh: d5.pdh, pdl: d5.pdl, dayBefore: dayBeforeFn(fr.bars1) }, b: { atr5, zones }, c: { atr5, news: newsCat, weather: wxCat, eiaAt: sess.eiaAt } },
    lines: retestLines(d5.pdh, d5.pdl, ranges),
    trend15,
    catalystKind,
    f15: fr.s15 && t15 >= 40 ? { tf: 15, s: fr.s15, t: t15 } : null,
    sym,
  });
  const picks = new Map<Side, OptionPick>();
  const option = (side: Side) => {
    if (!picks.has(side)) picks.set(side, pickOption(sym, side, x.chain, x.chainAt, price, now));
    return picks.get(side)!;
  };
  const manual: Record<string, ManualTrade> = {};
  for (const it of items)
    manual[it.key] = manualTrade(it, { price, atr5, pick: option(it.side), zones, lot: x.lot && x.lot > 0 ? x.lot : DEFAULT_LOT[sym], tick: TICK_SIZE[sym], costs: x.costs ?? DEFAULT_COSTS, settings: x.settings, minutesToClose: sess.minutesToClose ?? 0, session: sess, rel });
  // The market's reaction since the catalyst became known: from the last finished minute at or before it.
  let reactionAtr5: number | null = null;
  if (catalyst) {
    const before = fr.bars1.filter((b) => b.t + 60_000 <= catalyst.at).pop();
    if (before && catalyst.dir !== 0) reactionAtr5 = Math.round(((catalyst.dir * (price - before.c)) / atr5) * 100) / 100;
  }
  return { ...empty, status: "LIVE", items, manual, catalyst: catalyst && catalystKind ? { kind: catalystKind, label: catalyst.label, dir: catalyst.dir, at: catalyst.at, reactionAtr5 } : null };
}
