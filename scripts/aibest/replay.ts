// AI-BEST backtest replay (audit only; nothing here changes the app). Walks every finished 1-minute candle of the
// history, month by month, and at each minute runs the PAGE'S OWN code: the fast scan on 1m / 3m / 5m, the levels,
// the EIA report as a catalyst, the option pick, the Rs 2,000 plan, the score and the mandatory checks (decide.ts),
// and the risk manager. The option chain is MODELLED (Black-76 at a realized-volatility IV, the tested spread,
// assumed liquid): there is no history of MCX option quotes. News and weather have no usable history either, so the
// catalyst score is the neutral one except after EIA reports. A TRIGGERED signal is entered at the NEXT minute's
// open and managed on 1-minute candles: the stop at the invalidation, the planned target level, the time exit, and
// 15 minutes before the close. Every input is known at the signal minute (no look-ahead).

import type { OptionsAnalytics } from "../../frontend/src/types";
import { sessionBucketStart } from "../../frontend/src/utils/candleResample";
import { mcxCloseInstant } from "../../frontend/src/utils/mcxSession";
import { makeSeries, trendAt, type Series } from "../../frontend/src/utils/radar/series";
import { b76 } from "../../frontend/src/utils/strategy/black76";
import { DEFAULT_COSTS, TICK_SIZE } from "../../frontend/src/utils/strategy/costs";
import type { Bar } from "../../frontend/src/utils/strategy/series";
import { tradingYears } from "../../frontend/src/utils/strategy/black76";
import { decide, sessionBlocks, type DecideCtx, type Decision } from "../../frontend/src/utils/aiBest/decide";
import { slotRelVol, type BestFrames, type Trend } from "../../frontend/src/utils/aiBest/frames";
import type { BestSym, FastFrame, Setup, Side } from "../../frontend/src/utils/aiBest/kit";
import { allLevels, istDay, sessionVwap, zoneLevels } from "../../frontend/src/utils/aiBest/levels";
import { pickOption, type OptionPick } from "../../frontend/src/utils/aiBest/options";
import { DEFAULT_SETTINGS, riskBlocks, type DayState } from "../../frontend/src/utils/aiBest/risk";
import { bestFirst, scanFrame } from "../../frontend/src/utils/aiBest/scan";
import { bestSession, eiaCatalyst } from "../../frontend/src/utils/aiBest/session";
import { netRs } from "../../frontend/src/utils/aiBest/target";
import { mcxOptionExpiryAfter } from "../audit/expiry";
import { HALF_SPREAD, ivSeries, LOT, STRIKE_STEP } from "../audit/model";

const MIN = 60_000;
const DAY = 86_400_000;
const IST = 5.5 * 3600_000;

export function resampleBars(bars: Bar[], tf: number): Bar[] {
  const out: Bar[] = [];
  let cur: Bar | null = null;
  let key = NaN;
  for (const b of bars) {
    const k = sessionBucketStart(b.t, tf);
    if (k !== key) {
      if (cur) out.push(cur);
      key = k;
      cur = { t: k, o: b.o, h: b.h, l: b.l, c: b.c, v: b.v };
    } else {
      cur!.h = Math.max(cur!.h, b.h);
      cur!.l = Math.min(cur!.l, b.l);
      cur!.c = b.c;
      cur!.v += b.v;
    }
  }
  if (cur) out.push(cur);
  return out;
}

/** Index of the last bar finished by `ms` (bars sorted; -1 if none). */
export function lastDone(bars: Bar[], tf: number, ms: number): number {
  let lo = 0;
  let hi = bars.length - 1;
  let k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].t + tf * MIN <= ms) {
      k = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return k;
}

const istDate = (ms: number) => new Date(ms + IST).toISOString().slice(0, 10);

/** A modelled option chain at `now`: 11 strikes around F, Black-76 at `iv`, the tested half-spread, assumed liquid. */
export function modelChain(sym: BestSym, F: number, iv: number, now: number): OptionsAnalytics {
  let exp = mcxOptionExpiryAfter(now, sym);
  if (exp - now < 1.2 * DAY) exp = mcxOptionExpiryAfter(exp + 3600_000, sym);
  const expiry = istDate(exp);
  const T = tradingYears(now, expiry) ?? 0;
  const step = STRIKE_STEP[sym];
  const tick = TICK_SIZE[sym];
  const rows = Array.from({ length: 11 }, (_, i) => {
    const K = Math.round(F / step) * step + (i - 5) * step;
    const leg = (call: boolean) => {
      const p = b76(F, K, T, iv, call);
      const h = Math.max(tick, HALF_SPREAD[sym] * p);
      return { ltp: p, oi: 10_000, iv: iv * 100, volume: 10_000, change: 0, changePercent: 0, bid: Math.max(tick, p - h), ask: p + h };
    };
    return { strike: K, call: leg(true), put: leg(false) };
  });
  return { symbol: sym, tradingSymbol: sym, expiry, spot: F, atmStrike: null, pcr: null, bias: "neutral", support: null, resistance: null, maxPain: null, rows } as unknown as OptionsAnalytics;
}

export interface Exec {
  spreadMult: number;
  delay: number;
  exitIvMult: number;
}
export const BASE: Exec = { spreadMult: 1, delay: 1, exitIvMult: 1 };
export const STRESS: Exec = { spreadMult: 2, delay: 2, exitIvMult: 0.9 };

export interface Fill {
  entryAt: number;
  exitAt: number;
  exit: "target" | "stop" | "time" | "eod";
  netRs: number;
  holdMin: number;
}

export interface Trade {
  sym: BestSym;
  at: number;
  side: Side;
  setup: Setup["id"];
  tf: number;
  score: number;
  moveAtr5: number;
  iv: number;
  eia: boolean;
  base: Fill;
  stress: Fill | null;
  random: Fill | null;
}

/** Enters at bar e's open and manages the option on 1-minute futures candles (gaps fill at the open). */
export function simulate(sym: BestSym, bars: Bar[], e: number, side: Side, K: number, sigma: number, expiry: string, futStop: number, futTarget: number, timeExitMin: number, x: Exec): Fill | null {
  if (e >= bars.length) return null;
  const d = side === "CE" ? 1 : -1;
  const call = side === "CE";
  const tick = TICK_SIZE[sym];
  const lot = LOT[sym];
  const tIn = bars[e].t;
  const day = istDay(tIn);
  const ist = new Date(tIn + IST);
  const eod = mcxCloseInstant(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 15 * MIN;
  if (tIn >= eod) return null;
  const half = (p: number) => Math.max(tick, HALF_SPREAD[sym] * x.spreadMult * p);
  const midIn = b76(bars[e].o, K, tradingYears(tIn, expiry) ?? 0, sigma, call);
  const buy = midIn + half(midIn);
  const out = (F: number, at: number, exit: Fill["exit"]): Fill => {
    const mid = b76(F, K, tradingYears(at, expiry) ?? 0, sigma * x.exitIvMult, call);
    const sell = Math.max(0, mid - half(mid));
    return { entryAt: tIn, exitAt: at, exit, netRs: Math.round(netRs(buy, sell, lot, DEFAULT_COSTS)), holdMin: Math.round((at - tIn) / MIN) };
  };
  for (let k = e; k < bars.length; k++) {
    const b = bars[k];
    if (istDay(b.t) !== day) return out(bars[k - 1].c, bars[k - 1].t + MIN, "eod");
    const end = b.t + MIN;
    const hitStop = d === 1 ? b.l <= futStop : b.h >= futStop;
    const hitTarget = d === 1 ? b.h >= futTarget : b.l <= futTarget;
    if (hitStop) return out(d * (b.o - futStop) <= 0 ? b.o : futStop, end, "stop");
    if (hitTarget) return out(d * (b.o - futTarget) >= 0 ? b.o : futTarget, end, "target");
    if (end >= eod) return out(b.c, end, "eod");
    if (end >= tIn + timeExitMin * MIN) return out(b.c, end, "time");
  }
  return null;
}

export interface Detect {
  t: number;
  side: Side;
}
export interface Leg {
  start: number;
  half: number;
  end: number;
  dir: 1 | -1;
}
export interface MarketRun {
  trades: Trade[];
  /** Descriptive only, NOT the live rule: the same checks with a score of 65+ (the backtest has no news / weather). */
  tradesLow: Trade[];
  detects: Detect[];
  legs: Leg[];
  fails: Map<string, number>;
  /** Best score of each minute with a TRIGGERED setup (5-point bins) and the average points per score part. */
  scoreBins: Map<number, number>;
  parts: Map<string, [number, number]>;
  minutes: number;
  sessions: number;
}

/** One trading book: its own score floor, open trade, taken ids and day state. */
interface Book {
  min: number;
  trades: Trade[];
  taken: Set<string>;
  openUntil: number;
  day: DayState & { d: number; pnl: number };
  rnd: () => number;
}
function newBook(min: number, trades: Trade[]): Book {
  let seed = 20261224 + min;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  return { min, trades, taken: new Set(), openUntil: 0, day: { trades: 0, lossRs: 0, open: [], lastStop: {}, d: -1, pnl: 0 }, rnd };
}

/** Big moves: zig-zag legs of 3+ five-minute ATRs on 1-minute closes, with the time they reached half their size. */
function legsOf(w1: Bar[], from: number, atr5At: (ms: number) => number): Leg[] {
  const out: Leg[] = [];
  let dir: 1 | -1 = 1;
  let ext = 0;
  let extAt = -1;
  let piv = 0;
  let pivAt = -1;
  for (let i = 0; i < w1.length; i++) {
    if (w1[i].t < from) continue;
    const c = w1[i].c;
    if (pivAt < 0) {
      piv = ext = c;
      pivAt = extAt = i;
      continue;
    }
    const a = atr5At(w1[i].t + MIN);
    if (!(a > 0)) continue;
    if (dir * (c - ext) > 0) {
      ext = c;
      extAt = i;
    } else if (dir * (ext - c) >= 3 * a) {
      if (Math.abs(ext - piv) >= 3 * a && istDay(w1[pivAt].t) === istDay(w1[extAt].t)) {
        let h = pivAt;
        while (h < extAt && dir * (w1[h].c - (piv + (ext - piv) / 2)) < 0) h++;
        out.push({ start: w1[pivAt].t + MIN, half: w1[h].t + MIN, end: w1[extAt].t + MIN, dir });
      }
      piv = ext;
      pivAt = extAt;
      dir = dir === 1 ? -1 : 1;
      ext = c;
      extAt = i;
    }
  }
  return out;
}

export function replayMarket(sym: BestSym, bars: Bar[], from: number, to: number, log: (s: string) => void): MarketRun {
  const all5 = resampleBars(bars, 5);
  const days = new Set(all5.map((b) => istDay(b.t))).size;
  const iv5 = ivSeries(
    all5.map((b) => b.c),
    (all5.length / Math.max(1, days)) * 252,
    sym,
  );
  const ivAt = (ms: number) => {
    const j = lastDone(all5, 5, ms);
    return j >= 0 && Number.isFinite(iv5[j]) ? iv5[j] : NaN;
  };
  const tIndex = (ms: number) => {
    let lo = 0;
    let hi = bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].t < ms) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const run: MarketRun = { trades: [], tradesLow: [], detects: [], legs: [], fails: new Map(), scoreBins: new Map(), parts: new Map(), minutes: 0, sessions: 0 };
  const books = [newBook(75, run.trades), newBook(65, run.tradesLow)];
  for (let m0 = Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth(), 1); m0 < to; ) {
    const m1 = Date.UTC(new Date(m0).getUTCFullYear(), new Date(m0).getUTCMonth() + 1, 1);
    const lo = Math.max(m0, from);
    const pick = (back: number) => bars.slice(tIndex(lo - back * DAY), tIndex(Math.min(m1, to)));
    const w1 = pick(5);
    const src = pick(40);
    if (!w1.some((b) => b.t >= lo)) {
      m0 = m1;
      continue;
    }
    const b5 = resampleBars(src, 5);
    const b3 = resampleBars(w1, 3);
    const s1: Series = { ...makeSeries(w1, 1), relVol: slotRelVol(w1, 1, b5) };
    const s3: Series = { ...makeSeries(b3, 3), relVol: slotRelVol(b3, 3, b5) };
    const s5 = makeSeries(b5, 5);
    const b15 = resampleBars(src, 15);
    const s15 = makeSeries(b15, 15);
    const ctxSrc = pick(150);
    const ctxTf = [30, 60, 240].map((tf) => {
      const b = resampleBars(ctxSrc, tf);
      return { tf, b, s: makeSeries(b, tf) };
    });
    const vw = sessionVwap(w1);
    const vwapAt = (ms: number) => {
      const k = lastDone(w1, 1, ms);
      return k >= 0 ? vw[k] : NaN;
    };
    const atr5At = (ms: number) => {
      const j = lastDone(b5, 5, ms);
      return j >= 0 ? s5.atr[j] : NaN;
    };
    run.legs.push(...legsOf(w1, lo, atr5At));
    const zoneMemo = new Map<number, ReturnType<typeof zoneLevels>>();
    let hi = -Infinity;
    let lw = Infinity;
    let pdh: number | null = null;
    let pdl: number | null = null;
    let cur = -1;
    for (let i = 0; i < w1.length; i++) {
      const b = w1[i];
      const d = istDay(b.t);
      if (d !== cur) {
        if (cur >= 0) {
          pdh = hi;
          pdl = lw;
        }
        cur = d;
        hi = -Infinity;
        lw = Infinity;
        if (b.t >= lo) run.sessions++;
      }
      hi = Math.max(hi, b.h);
      lw = Math.min(lw, b.l);
      if (b.t < lo || i < 60) continue;
      const now = b.t + MIN;
      run.minutes++;
      for (const bk of books) if (bk.day.d !== d) Object.assign(bk.day, { trades: 0, lossRs: 0, open: [], lastStop: {}, d, pnl: 0 });
      const sess = bestSession(sym, now);
      if (!sess.open) continue;
      const j3 = lastDone(b3, 3, now);
      const j5 = lastDone(b5, 5, now);
      const j15 = lastDone(b15, 15, now);
      const atr5 = j5 >= 0 ? s5.atr[j5] : NaN;
      if (!(atr5 > 0) || j15 < 30) continue;
      if (!zoneMemo.has(j15)) zoneMemo.set(j15, zoneLevels(s15, j15));
      const levels = allLevels(zoneMemo.get(j15)!, { dayHigh: hi, dayLow: lw, pdh, pdl, dayStart: 0 }, vw[i]);
      const catalyst = eiaCatalyst(sym, sess, now);
      const frames: FastFrame[] = [{ tf: 1, s: s1, t: i }];
      if (j3 >= 40) frames.push({ tf: 3, s: s3, t: j3 });
      if (j5 >= 40) frames.push({ tf: 5, s: s5, t: j5 });
      const ctx = { levels, vwapAt, atr5, catalyst };
      const setups = frames.flatMap((f) => scanFrame(f, ctx)).sort(bestFirst);
      if (!setups.some((s) => s.stage === "TRIGGERED")) continue;
      const iv = ivAt(now);
      if (!Number.isFinite(iv)) continue;
      const F = b.c;
      const chain = modelChain(sym, F, iv, now);
      const picks = new Map<Side, OptionPick>();
      const option = (side: Side) => {
        if (!picks.has(side)) picks.set(side, pickOption(sym, side, chain, now, F, now));
        return picks.get(side)!;
      };
      const context: { tf: number; trend: Trend }[] = [{ tf: 15, trend: trendAt(s15, j15) }, ...ctxTf.map((c) => ({ tf: c.tf, trend: ((k) => (k >= 30 ? trendAt(c.s, k) : "unknown"))(lastDone(c.b, c.tf, now)) as Trend }))];
      const fr: BestFrames = { fast: frames, s15, context, bars1: w1, bars5: b5, vwapAt, asOf1: now, asOf5: j5 >= 0 ? b5[j5].t + 5 * MIN : null };
      const dctx: DecideCtx = { sym, now, price: F, atr5, fr, all: setups, levels, catalyst, backdrop: 0, backdropLabel: "no news / weather history in the backtest", option, lot: LOT[sym], tick: TICK_SIZE[sym], costs: DEFAULT_COSTS, settings: DEFAULT_SETTINGS, minutesToClose: sess.minutesToClose ?? 0, blocks: sessionBlocks(sess, true, []) };
      const ds = setups
        .filter((s) => s.stage === "TRIGGERED")
        .map((s) => decide(s, dctx))
        .sort((p, q) => q.score.total - p.score.total);
      const top = ds[0];
      const bin = Math.floor(top.score.total / 5) * 5;
      run.scoreBins.set(bin, (run.scoreBins.get(bin) ?? 0) + 1);
      for (const p of top.score.parts) {
        const x = run.parts.get(p.label) ?? [0, 0];
        run.parts.set(p.label, [x[0] + p.got, x[1] + 1]);
      }
      const go = ds.find((x) => x.pass);
      if (go) run.detects.push({ t: now, side: go.setup.side });
      else {
        const why = top.checks.find((k) => k.ok !== true)?.label.replace(/[\d.,]+/g, "#").slice(0, 60) ?? "?";
        run.fails.set(why, (run.fails.get(why) ?? 0) + 1);
      }
      const e = tIndex(now);
      if (e >= bars.length || bars[e].t - now > 5 * MIN) continue;
      // Each book: every check except the score must pass, and the score must reach the book's floor (75 = live rule).
      for (const bk of books) {
        const pickD = ds.find((x) => x.score.total >= bk.min && x.checks.every((k) => k.ok === true || k.label.startsWith("Score ")));
        if (!pickD) continue;
        const id = `${pickD.setup.id}|${pickD.setup.side}|${pickD.setup.tf}|${pickD.setup.triggerAt}`;
        if (now < bk.openUntil || bk.taken.has(id) || riskBlocks(sym, DEFAULT_SETTINGS, bk.day, now).length) continue;
        bk.taken.add(id);
        const t = trade(sym, bars, e, pickD, option(pickD.setup.side), iv, sess.eiaAt !== null, bk.rnd, atr5, atr5At, tIndex);
        if (!t) continue;
        bk.trades.push(t);
        bk.openUntil = t.base.exitAt;
        bk.day.trades++;
        bk.day.pnl += t.base.netRs;
        bk.day.lossRs = Math.max(0, -bk.day.pnl);
        if (t.base.exit === "stop") bk.day.lastStop = { [sym]: t.base.exitAt };
      }
    }
    log(`${sym} ${new Date(lo).toISOString().slice(0, 7)}: ${run.trades.length} trades (live rule), ${run.tradesLow.length} (score 65+) so far`);
    m0 = m1;
  }
  return run;
}

function trade(sym: BestSym, bars: Bar[], e: number, go: Decision, pick: OptionPick, iv: number, eia: boolean, rnd: () => number, atr5: number, atr5At: (ms: number) => number, tIndex: (ms: number) => number): Trade | null {
  const o = pick.chosen!;
  const p = go.plan!;
  const side = go.setup.side;
  const sigma = o.ivPct! / 100;
  const expiry = pick.expiry!;
  const base = simulate(sym, bars, e, side, o.strike, sigma, expiry, p.futStop, p.futTarget, p.timeExitMin, BASE);
  if (!base) return null;
  const stress = simulate(sym, bars, e + 1, side, o.strike, sigma, expiry, p.futStop, p.futTarget, p.timeExitMin, STRESS);
  // A matched random-timing twin: same day, same side, same distances in five-minute ATRs, same time exit.
  const t0 = bars[e].t;
  const dayStart = tIndex(Math.floor((t0 + IST) / 86_400_000) * 86_400_000 - IST + 9.25 * 3600_000);
  let k = dayStart;
  while (k < bars.length && istDay(bars[k].t) === istDay(t0)) k++;
  let random: Fill | null = null;
  const last = k - 45;
  if (last > dayStart + 5) {
    const r = dayStart + Math.floor(rnd() * (last - dayStart));
    const a = atr5At(bars[r].t);
    const F = bars[r].c;
    const d = side === "CE" ? 1 : -1;
    const stopAtr = Math.abs(bars[e].o - p.futStop) / atr5;
    const tgtAtr = Math.abs(p.futTarget - bars[e].o) / atr5;
    const K = Math.round(F / STRIKE_STEP[sym]) * STRIKE_STEP[sym] - d * (o.moneyness === "ATM" ? 0 : o.moneyness === "ITM 1" ? 1 : 2) * STRIKE_STEP[sym];
    if (a > 0) random = simulate(sym, bars, r + 1, side, K, iv, expiry, F - d * stopAtr * a, F + d * tgtAtr * a, p.timeExitMin, BASE);
  }
  return { sym, at: bars[e].t, side, setup: go.setup.id, tf: go.setup.tf, score: go.score.total, moveAtr5: p.moveAtr5, iv, eia, base, stress, random };
}
