// AI-BEST frames, finished candles only. Fast: 1-minute (AI-BEST's own light feed -- the previous session and
// today), 3-minute (from the 1-minute) and 5-minute (the app's shared feed, 20 sessions). Context only, never a
// blocker: 15m, 30m, 60m, 4h trends from the 5-minute candles and the 30-minute history. 1- and 3-minute volume
// is compared with the normal 5-minute volume of the same time of day (previous 10 sessions), scaled by duration.

import type { Candle } from "../../types";
import { resampleCandles } from "../candleResample";
import { makeSeries, trendAt, type Series } from "../radar/series";
import { finishedBars } from "../strategy/live";
import type { Bar } from "../strategy/series";
import { BEST, type FastFrame } from "./kit";
import { sessionVwap } from "./levels";

const IST_MS = 5.5 * 3600_000;
const toBar = (c: Candle): Bar => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 });
const dayOf = (t: number) => Math.floor((t + IST_MS) / 86_400_000);
const slot5 = (t: number) => {
  const d = new Date(t + IST_MS);
  return Math.floor((d.getUTCHours() * 60 + d.getUTCMinutes()) / 5) * 5;
};

/** Volume of each bar against the median 5-minute volume of its time slot over the 10 sessions before its day, x tf/5. */
export function slotRelVol(bars: Bar[], tf: number, b5: Bar[]): (number | null)[] {
  return relVolTable(b5)(bars, tf);
}

/** slotRelVol with the slot table of `b5` built once (the medians depend on `b5` only, never on `tf`). */
function relVolTable(b5: Bar[]): (bars: Bar[], tf: number) => (number | null)[] {
  const byDay = new Map<number, Map<number, number>>();
  for (const b of b5) {
    if (!(b.v > 0)) continue;
    const d = dayOf(b.t);
    if (!byDay.has(d)) byDay.set(d, new Map());
    byDay.get(d)!.set(slot5(b.t), b.v);
  }
  const days = [...byDay.keys()].sort((a, b) => a - b);
  const memo = new Map<string, number | null>();
  return (bars, tf) => bars.map((b) => {
    if (!(b.v > 0)) return null;
    const d = dayOf(b.t);
    const s = slot5(b.t);
    const key = `${d}:${s}`;
    if (!memo.has(key)) {
      const prev = days
        .filter((x) => x < d)
        .slice(-10)
        .map((x) => byDay.get(x)!.get(s))
        .filter((v): v is number => v !== undefined)
        .sort((x, y) => x - y);
      memo.set(key, prev.length >= 5 ? prev[Math.floor(prev.length / 2)] : null);
    }
    const med = memo.get(key);
    return med ? Math.round((b.v / ((med * tf) / 5)) * 100) / 100 : null;
  });
}

export type Trend = "up" | "down" | "range" | "unknown";
export interface BestFrames {
  fast: FastFrame[];
  s15: Series | null;
  context: { tf: number; trend: Trend }[];
  bars1: Bar[];
  bars5: Bar[];
  /** VWAP at a moment (the latest finished 1-minute candle by then; 5-minute when there is no 1-minute feed). */
  vwapAt: (ms: number) => number;
  /** Close time of the latest finished 1-minute and 5-minute candle. */
  asOf1: number | null;
  asOf5: number | null;
}

const MIN_FAST = 40;
const FIVE = 5 * 60_000;

/** The 5-minute side of the frames: the 5-minute series, the 15-minute to 4-hour context and the volume-slot table. */
interface Slow {
  bars5: Bar[];
  s5: Series | null;
  s15: Series | null;
  context: { tf: number; trend: Trend }[];
  relVol: (bars: Bar[], tf: number) => (number | null)[];
}

function slowSide(c5: Candle[] | undefined, c30: Candle[] | undefined, now: number): Slow {
  const bars5 = c5?.length ? finishedBars(c5, undefined, 5, now) : [];
  const context: { tf: number; trend: Trend }[] = [];
  let s15: Series | null = null;
  for (const tf of BEST.contextTfs) {
    const bars = c5?.length ? finishedBars(c5, c30, tf, now) : [];
    if (bars.length < 30) {
      context.push({ tf, trend: "unknown" });
      continue;
    }
    const s = makeSeries(bars, tf);
    if (tf === 15) s15 = s;
    context.push({ tf, trend: trendAt(s, bars.length - 1) });
  }
  return { bars5, s5: bars5.length >= MIN_FAST ? makeSeries(bars5, 5) : null, s15, context, relVol: relVolTable(bars5) };
}

/**
 * Reuse of the 5-minute side between calls, for a caller that makes many passes over the same feeds (the radar
 * replay makes one per minute). That side changes only when a 5-minute candle finishes: when every 5- and 30-minute
 * candle starts on a 5-minute boundary, each candle and each 15-minute to 4-hour bucket also ends on one, so nothing
 * in it can change inside a 5-minute step. It is then computed once per step (and per candle array); otherwise it is
 * computed every time. Results are the same as without the memo. The candle arrays must not be changed in place while
 * the memo is in use, and the shared results must not be changed by the caller.
 */
export interface FramesMemo {
  slow: { c5: Candle[]; c30: Candle[] | undefined; step: number; v: Slow } | null;
  aligned: WeakMap<Candle[], boolean>;
}
export const framesMemo = (): FramesMemo => ({ slow: null, aligned: new WeakMap() });

function onFiveMinuteGrid(memo: FramesMemo, c: Candle[] | undefined): boolean {
  if (!c) return true;
  let ok = memo.aligned.get(c);
  if (ok === undefined) {
    ok = c.every((x) => Date.parse(x.date) % FIVE === 0);
    memo.aligned.set(c, ok);
  }
  return ok;
}

function slowSideMemo(c5: Candle[] | undefined, c30: Candle[] | undefined, now: number, memo: FramesMemo | undefined): Slow {
  if (!memo || !c5?.length || !onFiveMinuteGrid(memo, c5) || !onFiveMinuteGrid(memo, c30)) return slowSide(c5, c30, now);
  const step = Math.floor(now / FIVE);
  const m = memo.slow;
  if (m && m.c5 === c5 && m.c30 === c30 && m.step === step) return m.v;
  const v = slowSide(c5, c30, now);
  memo.slow = { c5, c30, step, v };
  return v;
}

export function buildFrames(m1: Candle[] | undefined, c5: Candle[] | undefined, c30: Candle[] | undefined, now: number, memo?: FramesMemo): BestFrames {
  const slow = slowSideMemo(c5, c30, now, memo);
  const { bars5, s15 } = slow;
  const done1 = (m1 ?? []).filter((c) => Date.parse(c.date) + 60_000 <= now);
  const bars1 = done1.map(toBar);
  const bars3 = resampleCandles(done1, 3)
    .map(toBar)
    .filter((b) => b.t + 3 * 60_000 <= now);
  const fast: FastFrame[] = [];
  const add = (bars: Bar[], tf: number) => {
    if (bars.length < MIN_FAST) return;
    fast.push({ tf, s: { ...makeSeries(bars, tf), relVol: slow.relVol(bars, tf) }, t: bars.length - 1 });
  };
  add(bars1, 1);
  add(bars3, 3);
  if (slow.s5) fast.push({ tf: 5, s: slow.s5, t: bars5.length - 1 });
  const context = slow.context.map((c) => ({ ...c }));
  const vsrc = bars1.length ? bars1 : bars5;
  const step = bars1.length ? 60_000 : 5 * 60_000;
  const vw = sessionVwap(vsrc);
  const vwapAt = (ms: number) => {
    let lo = 0;
    let hi = vsrc.length - 1;
    let k = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (vsrc[mid].t + step <= ms) {
        k = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return k >= 0 ? vw[k] : NaN;
  };
  return {
    fast,
    s15,
    context,
    bars1,
    bars5,
    vwapAt,
    asOf1: bars1.length ? bars1[bars1.length - 1].t + 60_000 : null,
    asOf5: bars5.length ? bars5[bars5.length - 1].t + 5 * 60_000 : null,
  };
}
