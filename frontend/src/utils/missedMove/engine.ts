// MISSED MOVE INTELLIGENCE -- OBSERVATION ONLY. A separate module beside the Opportunity Radar, the Structure
// Engine and the Base engine (it changes none of them). Six detector systems, each with a bullish and a bearish
// side -- supportReversal.ts and resistanceRejection.ts (1, 5), impulseMomentum.ts (2), stairStep.ts (3),
// fastBreakdown.ts (4), failedBreakRecovery.ts (6) -- run on all six timeframes, each judged only on its own
// finished candles (never forced to agree). It NEVER makes a CALL or PUT: no approval path, no option prices, and
// it never reads strategy/validated.ts. The page and the server recorder (src/missedMoveCron.ts) call this same
// function on the same candles, so both see the same readings. A stale feed pauses it.

import type { Candle } from "../../types";
import { finishedBars } from "../strategy/live";
import { makeSeries, trendAt, type Series } from "../radar/series";
import { mtfFor, RADAR_STALE_MIN, RADAR_TFS, type Mtf } from "../radar/opportunityRadar";
import { DETECTOR_NO, MOVE_LABEL, r2, type MoveSetup, type MoveStage } from "./kit";
import { levelsMemo, zonesOf, type LevelsAt } from "./levels";
import { supportReversal } from "./supportReversal";
import { resistanceRejection } from "./resistanceRejection";
import { impulse } from "./impulseMomentum";
import { stairStep } from "./stairStep";
import { fastBreak } from "./fastBreakdown";
import { failedBreak } from "./failedBreakRecovery";
import { cleanCandles, missingCandles, type DataHealth } from "./dataCheck";

export type MissedSym = "CRUDEOIL" | "NATURALGAS";
const MIN = 60_000;
const MIN_BARS = 60;
export const STAGE_RANK: Record<MoveStage, number> = { CONFIRMED: 4, EARLY: 3, WATCH: 2, EXTENDED: 1 };

/** Candles of warm-up: nothing that began before candle 40 is shown, so a reading's first stage is never before its series could judge it. */
export const WARM_UP = 40;
const firstIdx = (x: MoveSetup) => Math.min(...Object.values(x.idx).map((v) => v ?? Infinity));

/** Every detector, both directions, on one series at candle t: the single implementation page, server and audit share. */
export function scanMissedMove(s: Series, t: number, lv: LevelsAt): MoveSetup[] {
  if (t < WARM_UP || !(s.atr[t] > 0)) return [];
  return [
    ...supportReversal(s, t, lv),
    ...impulse(s, t, lv, 1),
    ...stairStep(s, t, lv, 1),
    ...fastBreak(s, t, lv, 1),
    ...failedBreak(s, t, lv, 1),
    ...resistanceRejection(s, t, lv),
    ...impulse(s, t, lv, -1),
    ...stairStep(s, t, lv, -1),
    ...fastBreak(s, t, lv, -1),
    ...failedBreak(s, t, lv, -1),
  ].filter((x) => firstIdx(x) >= WARM_UP);
}

export interface MissedItem extends MoveSetup {
  sym: MissedSym;
  label: string;
  detector: number;
  /** Higher timeframes' trends, how they line up with this reading, and any conflict said plainly. */
  mtf: Mtf;
  higher: { tf: number; trend: string }[];
  conflict: string | null;
  /** Nearest support below and resistance above the latest price on its own timeframe. */
  support: number | null;
  resistance: number | null;
  /** Close time of the latest finished candle on its own timeframe. */
  latest: number;
}
export interface MissedTfRow {
  tf: number;
  bars: number;
  trend: "up" | "down" | "range" | "unknown";
  latest: number | null;
  support: number | null;
  resistance: number | null;
  bull: MissedItem | null;
  bear: MissedItem | null;
}
export interface MissedView {
  sym: MissedSym;
  contract: string | null;
  asOf: number | null;
  price: number | null;
  /** The 1-hour ATR at the latest finished 1-hour candle: the yardstick paper outcomes are measured in. */
  atrH: number | null;
  stale: boolean;
  note: string | null;
  data: DataHealth;
  all: MissedItem[];
  bullish: MissedItem[];
  bearish: MissedItem[];
  rows: MissedTfRow[];
  warnings: string[];
}
export interface MissedInput {
  sym: MissedSym;
  now: number;
  c5: Candle[];
  c30?: Candle[];
  contract?: string | null;
  marketOpen: boolean;
}

const WORD: Record<string, string> = { up: "up", down: "down", range: "sideways", unknown: "unknown" };
const tfName = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
function conflictOf(dir: 1 | -1, higher: { tf: number; trend: string }[]): string | null {
  const against = higher.filter((h) => h.trend === (dir === 1 ? "down" : "up"));
  if (!against.length) return null;
  return `${against.map((h) => tfName(h.tf)).join(", ")} trend${against.length > 1 ? "s" : ""} ${dir === 1 ? "down" : "up"} — this may be a short-term move against the bigger trend.`;
}
const lastStageAt = (x: MoveSetup) => Math.max(...Object.values(x.at).map((v) => v ?? 0));
export const orderMoves = (p: MissedItem, q: MissedItem) => STAGE_RANK[q.stage] - STAGE_RANK[p.stage] || lastStageAt(q) - lastStageAt(p) || q.tf - p.tf;
const area = (x: MoveSetup): [number, number] => (x.zone ? [x.zone.lower, x.zone.upper] : [Math.min(x.confirm ?? 0, x.invalidation ?? 0), Math.max(x.confirm ?? 0, x.invalidation ?? 0)]);

/** One card per move: the same detector and direction over overlapping prices on several timeframes keeps the most advanced. */
export function dedupeMoves(items: MissedItem[]): MissedItem[] {
  const kept: MissedItem[] = [];
  for (const x of [...items].sort(orderMoves)) {
    const [lo, hi] = area(x);
    const pad = 0.25 * x.atr;
    if (kept.some((k) => k.family === x.family && area(k)[0] - pad <= hi && lo - pad <= area(k)[1])) continue;
    kept.push(x);
  }
  return kept;
}

export function missedMoveEngine(input: MissedInput): MissedView {
  const k5 = cleanCandles(input.c5);
  const k30 = cleanCandles(input.c30);
  const done5 = k5.candles.filter((c) => Date.parse(c.date) + 5 * MIN <= input.now);
  const last = done5[done5.length - 1];
  const asOf = last ? Date.parse(last.date) + 5 * MIN : null;
  const ageMin = asOf === null ? null : Math.max(0, Math.round((input.now - asOf) / MIN));
  const stale = asOf === null || (input.marketOpen && input.now - asOf > RADAR_STALE_MIN * MIN);
  const data: DataHealth = { duplicates: k5.duplicates + k30.duplicates, malformed: k5.malformed + k30.malformed, missing: missingCandles(done5, 5, input.now), shock: null, ageMin, stale };
  const head = { sym: input.sym, contract: input.contract ?? null, asOf, price: last ? last.close : null, data };
  if (!last) return { ...head, atrH: null, stale: true, note: "No MCX candles yet — DATA UNAVAILABLE.", all: [], bullish: [], bearish: [], rows: [], warnings: [] };
  const trends: Record<number, string> = {};
  const scans = new Map<number, { s: Series; t: number; lv: LevelsAt; setups: MoveSetup[] }>();
  let atrH: number | null = null;
  for (const tf of RADAR_TFS) {
    const bars = finishedBars(k5.candles, k30.candles, tf, input.now).filter((b) => b.t + tf * MIN <= input.now);
    if (bars.length < MIN_BARS) continue;
    const s = makeSeries(bars, tf);
    const t = bars.length - 1;
    const lv = levelsMemo(s);
    trends[tf] = trendAt(s, t);
    scans.set(tf, { s, t, lv, setups: stale ? [] : scanMissedMove(s, t, lv) });
    if (tf === 5 && s.atr[t - 1] > 0) data.shock = r2((bars[t].h - bars[t].l) / s.atr[t - 1]);
    if (tf === 60 && s.atr[t] > 0) atrH = r2(s.atr[t]);
  }
  const px = last.close;
  const near = (sc: { lv: LevelsAt; t: number }) => {
    const zones = zonesOf(sc.lv(sc.t));
    const below = zones.filter((z) => z.upper < px).map((z) => z.upper);
    const above = zones.filter((z) => z.lower > px).map((z) => z.lower);
    return { support: below.length ? r2(Math.max(...below)) : null, resistance: above.length ? r2(Math.min(...above)) : null };
  };
  const all: MissedItem[] = [];
  for (const sc of scans.values()) {
    const sr = near(sc);
    const latest = sc.s.bars[sc.t].t + sc.s.tf * MIN;
    for (const x of sc.setups) {
      const higher = [30, 60, 240].filter((h) => h > sc.s.tf).map((h) => ({ tf: h, trend: WORD[trends[h] ?? "unknown"] }));
      all.push({ ...x, sym: input.sym, label: MOVE_LABEL[x.family], detector: DETECTOR_NO[x.family], mtf: mtfFor(x.dir, sc.s.tf, trends), higher, conflict: conflictOf(x.dir, higher), ...sr, latest });
    }
  }
  all.sort(orderMoves);
  const rows: MissedTfRow[] = RADAR_TFS.map((tf) => {
    const sc = scans.get(tf);
    if (!sc) return { tf, bars: 0, trend: "unknown", latest: null, support: null, resistance: null, bull: null, bear: null };
    const mine = all.filter((x) => x.tf === tf);
    return { tf, bars: sc.s.bars.length, trend: trendAt(sc.s, sc.t), latest: sc.s.bars[sc.t].t + tf * MIN, ...near(sc), bull: mine.find((x) => x.dir === 1) ?? null, bear: mine.find((x) => x.dir === -1) ?? null };
  });
  const warnings: string[] = [];
  if (data.duplicates) warnings.push(`${data.duplicates} duplicate candle${data.duplicates > 1 ? "s" : ""} dropped from the feed.`);
  if (data.malformed) warnings.push(`${data.malformed} malformed candle${data.malformed > 1 ? "s" : ""} ignored.`);
  if (data.missing) warnings.push(`${data.missing} missing 5-minute candle${data.missing > 1 ? "s" : ""} in the last 24 hours — readings near the gap are less reliable.`);
  if (data.shock !== null && data.shock >= 3) warnings.push(`Sudden volatility: the last 5-minute candle was ${data.shock}× its usual size — levels can fail; nothing here is chased.`);
  if (stale) return { ...head, atrH, stale, note: `Live data is ${ageMin} min old — paused until fresh candles arrive.`, all: [], bullish: [], bearish: [], rows, warnings };
  return { ...head, atrH, stale, note: null, all, bullish: dedupeMoves(all.filter((x) => x.dir === 1)), bearish: dedupeMoves(all.filter((x) => x.dir === -1)), rows, warnings };
}
