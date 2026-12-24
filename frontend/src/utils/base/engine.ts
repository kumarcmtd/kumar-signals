// BASE ACCUMULATION & EARLY RALLY ENGINE -- OBSERVATION ONLY. A separate module beside the Opportunity Radar and
// the Structure Engine (it changes neither). Six detectors -- zoneDefense.ts (A, C), earlyMove.ts (B, D),
// recovery.ts (E, F) -- on all six timeframes, each timeframe judged on its own (never forced to agree). Stages
// WATCH -> EARLY -> CONFIRMED -> EXTENDED. The time shown is the close of the candle that completed the stage,
// judged only on what was known then (WATCH: the first candle of the current, unbroken watch). It NEVER makes a
// CALL or PUT signal: no approval path, no option prices, it never reads strategy/validated.ts and never records,
// pushes or calls. Its input is cleaned first (duplicates dropped, missing candles counted); a stale feed pauses it.

import type { Candle } from "../../types";
import { finishedBars } from "../strategy/live";
import { makeSeries, trendAt, type Series } from "../radar/series";
import { mtfFor, RADAR_STALE_MIN, RADAR_TFS, type Mtf } from "../radar/opportunityRadar";
import { levelsMemo, r2, STAGE_RANK, type BaseSetup, type LevelsAt } from "./kit";
import { zoneDefense } from "./zoneDefense";
import { earlyBreakdown, earlyRally } from "./earlyMove";
import { recovery } from "./recovery";
import { featuresOf, rankOf } from "./features";
import { BASE_AUDIT, baseCell, type BaseCell } from "./baseFacts";
import { cleanCandles, missingCandles, type DataCheck } from "./dataCheck";

export type BaseSym = "CRUDEOIL" | "NATURALGAS";
const MIN_BARS = 60;
const MIN = 60_000;
/** WATCH "since" is looked for at most this many candles back. */
export const SINCE_BARS = 8;

/** All six detectors on one series at candle t: the single implementation the page and the audit share. */
export function scanBase(s: Series, t: number, lv: LevelsAt): BaseSetup[] {
  if (t < 40 || !(s.atr[t] > 0)) return [];
  return [...zoneDefense(s, t, lv, 1), ...earlyRally(s, t, lv), ...recovery(s, t, lv, 1), ...zoneDefense(s, t, lv, -1), ...earlyBreakdown(s, t, lv), ...recovery(s, t, lv, -1)];
}

export interface BaseItem extends BaseSetup {
  sym: BaseSym;
  /** When it could first be seen; seenBefore = a WATCH older than the look-back (seenAt is then a lower bound). */
  seenAt: number;
  seenBefore: boolean;
  mtf: Mtf;
  higher: { tf: number; trend: string }[];
  conflict: string | null;
  /** forming = WATCH; early = EARLY or CONFIRMED still near its level; late = EXTENDED (do not chase). */
  timing: "forming" | "early" | "late";
  /** Rank among the 2017-20 training readings (0-100), only where the fitted score held up on untouched years. */
  rank: number | null;
  history: BaseCell | null;
}
export interface BaseTfRow {
  tf: number;
  bars: number;
  trend: "up" | "down" | "range" | "unknown";
  /** Nearest zone below / above the latest price. */
  support: number | null;
  resistance: number | null;
  bull: BaseItem | null;
  bear: BaseItem | null;
}
export interface BaseView {
  sym: BaseSym;
  contract: string | null;
  asOf: number | null;
  price: number | null;
  stale: boolean;
  note: string | null;
  data: DataCheck;
  all: BaseItem[];
  bullish: BaseItem[];
  bearish: BaseItem[];
  rows: BaseTfRow[];
  warnings: string[];
}
export interface BaseInput {
  sym: BaseSym;
  now: number;
  c5: Candle[];
  c30?: Candle[];
  contract?: string | null;
  marketOpen: boolean;
}

const WORD: Record<string, string> = { up: "up", down: "down", range: "sideways", unknown: "unknown" };
const tfName = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
/** Higher timeframes trending the other way, said plainly (shown, never used to hide a reading). */
export function conflictOf(dir: 1 | -1, higher: { tf: number; trend: string }[]): string | null {
  const against = higher.filter((h) => h.trend === (dir === 1 ? "down" : "up"));
  if (!against.length) return null;
  return `${against.map((h) => tfName(h.tf)).join(", ")} trend${against.length > 1 ? "s" : ""} ${dir === 1 ? "down" : "up"} — this may be a short-term move against the bigger trend.`;
}
const area = (x: BaseSetup): [number, number] => (x.zone ? [x.zone.lower, x.zone.upper] : [Math.min(x.confirm ?? 0, x.invalidation ?? 0), Math.max(x.confirm ?? 0, x.invalidation ?? 0)]);
const LEAD: Record<1 | -1, string> = { 1: "supportBase", [-1]: "resistanceRejection" };
const order = (p: BaseItem, q: BaseItem) => STAGE_RANK[q.stage] - STAGE_RANK[p.stage] || Number(q.family === LEAD[q.dir]) - Number(p.family === LEAD[p.dir]) || (q.rank ?? 0) - (p.rank ?? 0) || q.tf - p.tf;

export function baseEngine(input: BaseInput): BaseView {
  const k5 = cleanCandles(input.c5);
  const k30 = cleanCandles(input.c30);
  const done5 = k5.candles.filter((c) => Date.parse(c.date) + 5 * MIN <= input.now);
  const last = done5[done5.length - 1];
  const asOf = last ? Date.parse(last.date) + 5 * MIN : null;
  const data: DataCheck = { duplicates: k5.duplicates + k30.duplicates, malformed: k5.malformed + k30.malformed, missing: missingCandles(done5, 5, input.now), shock: null };
  const head = { sym: input.sym, contract: input.contract ?? null, asOf, price: last ? last.close : null, data };
  if (!last) return { ...head, stale: true, note: "No MCX candles yet — DATA UNAVAILABLE.", all: [], bullish: [], bearish: [], rows: [], warnings: [] };
  const stale = input.marketOpen && input.now - asOf! > RADAR_STALE_MIN * MIN;
  const trends: Record<number, string> = {};
  const scans = new Map<number, { s: Series; t: number; lv: LevelsAt; setups: BaseSetup[] }>();
  for (const tf of RADAR_TFS) {
    const bars = finishedBars(k5.candles, k30.candles, tf, input.now).filter((b) => b.t + tf * MIN <= input.now);
    if (bars.length < MIN_BARS) continue;
    const s = makeSeries(bars, tf);
    const t = bars.length - 1;
    const lv = levelsMemo(s);
    trends[tf] = trendAt(s, t);
    scans.set(tf, { s, t, lv, setups: scanBase(s, t, lv) });
    if (tf === 5 && s.atr[t - 1] > 0) data.shock = r2((bars[t].h - bars[t].l) / s.atr[t - 1]);
  }
  const all: BaseItem[] = [];
  for (const { s, t, setups } of scans.values()) {
    for (const x of setups) {
      const higher = [30, 60, 240].filter((h) => h > s.tf).map((h) => ({ tf: h, trend: WORD[trends[h] ?? "unknown"] }));
      const model = BASE_AUDIT.model[input.sym];
      const rank = model && BASE_AUDIT.scoreOk ? rankOf(model, featuresOf(s, t, x, trends)) : null;
      const timing = x.stage === "WATCH" ? "forming" : x.stage === "EXTENDED" ? "late" : "early";
      all.push({ ...x, sym: input.sym, seenAt: x.at, seenBefore: false, mtf: mtfFor(x.dir, s.tf, trends), higher, conflict: conflictOf(x.dir, higher), timing, rank, history: baseCell(`${x.family}|${input.sym}|${s.tf}`) });
    }
  }
  // One card per structure: the same direction over overlapping price areas keeps the most advanced reading.
  const kept: BaseItem[] = [];
  for (const x of [...all].sort(order)) {
    const [lo, hi] = area(x);
    const pad = 0.25 * x.atr;
    if (kept.some((k) => k.dir === x.dir && area(k)[0] - pad <= hi && lo - pad <= area(k)[1])) continue;
    kept.push(x);
  }
  const bullish = kept.filter((x) => x.dir === 1).slice(0, 3);
  const bearish = kept.filter((x) => x.dir === -1).slice(0, 3);
  const px = last.close;
  const rows: BaseTfRow[] = RADAR_TFS.map((tf) => {
    const sc = scans.get(tf);
    if (!sc) return { tf, bars: 0, trend: "unknown", support: null, resistance: null, bull: null, bear: null };
    const zones = sc.lv(sc.t).zones;
    const below = zones.filter((z) => z.upper < px).map((z) => z.upper);
    const above = zones.filter((z) => z.lower > px).map((z) => z.lower);
    const mine = all.filter((x) => x.tf === tf).sort(order);
    return { tf, bars: sc.s.bars.length, trend: trendAt(sc.s, sc.t), support: below.length ? r2(Math.max(...below)) : null, resistance: above.length ? r2(Math.min(...above)) : null, bull: mine.find((x) => x.dir === 1) ?? null, bear: mine.find((x) => x.dir === -1) ?? null };
  });
  // WATCH since: scanned back candle by candle (each scan point in time) while the same watch was present.
  const shown = new Set([...bullish, ...bearish, ...rows.flatMap((r) => [r.bull, r.bear])]);
  for (const x of shown) {
    const sc = x && scans.get(x.tf);
    if (!x || !sc || x.stage !== "WATCH") continue;
    let k = sc.t;
    while (k > sc.t - SINCE_BARS && scanBase(sc.s, k - 1, sc.lv).some((y) => y.family === x.family && y.anchor === x.anchor && y.stage === "WATCH")) k--;
    x.seenAt = sc.s.bars[k].t + x.tf * MIN;
    x.seenBefore = k === sc.t - SINCE_BARS;
  }
  const warnings: string[] = [];
  if (data.duplicates) warnings.push(`${data.duplicates} duplicate candle${data.duplicates > 1 ? "s" : ""} dropped from the feed.`);
  if (data.malformed) warnings.push(`${data.malformed} malformed candle${data.malformed > 1 ? "s" : ""} ignored.`);
  if (data.missing) warnings.push(`${data.missing} missing 5-minute candle${data.missing > 1 ? "s" : ""} in the last 24 hours — readings near the gap are less reliable.`);
  if (data.shock !== null && data.shock >= 3) warnings.push(`Sudden volatility: the last 5-minute candle was ${data.shock}× its usual size — levels can fail; nothing here is chased.`);
  if (stale) return { ...head, stale, note: `Live data is ${Math.round((input.now - asOf!) / MIN)} min old — paused until fresh candles arrive.`, all: [], bullish: [], bearish: [], rows, warnings };
  return { ...head, stale, note: null, all, bullish, bearish, rows, warnings };
}
