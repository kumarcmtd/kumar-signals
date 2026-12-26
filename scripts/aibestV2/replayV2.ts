// AI-BEST V2 replay (audit only). Every finished minute, month by month: the EXISTING engine exactly as the page
// runs it, and V2 (the page's own scanV2 / decideV2) on the same candles. Options are MODELLED (Black-76 at a
// realized-volatility IV, the tested half-spread, assumed liquid); news and weather have no usable history, so
// Engine C is tested on the EIA reports only. Trades: entry at the next minute's open; V2 exits at the stop (moved
// to the entry once T1 is touched), the final target, the 30-minute time exit or 15 minutes before the close.

import { makeSeries, trendAt, type Series } from "../../frontend/src/utils/radar/series";
import { b76, tradingYears } from "../../frontend/src/utils/strategy/black76";
import { DEFAULT_COSTS, TICK_SIZE } from "../../frontend/src/utils/strategy/costs";
import type { Bar } from "../../frontend/src/utils/strategy/series";
import { mcxCloseInstant } from "../../frontend/src/utils/mcxSession";
import { decide, sessionBlocks, type DecideCtx } from "../../frontend/src/utils/aiBest/decide";
import { slotRelVol, type BestFrames, type Trend } from "../../frontend/src/utils/aiBest/frames";
import type { BestSym, FastFrame, Side } from "../../frontend/src/utils/aiBest/kit";
import { allLevels, istDay, sessionVwap, zoneLevels } from "../../frontend/src/utils/aiBest/levels";
import { pickOption, type OptionPick } from "../../frontend/src/utils/aiBest/options";
import { DEFAULT_SETTINGS, riskBlocks, type DayState } from "../../frontend/src/utils/aiBest/risk";
import { bestFirst, scanFrame } from "../../frontend/src/utils/aiBest/scan";
import { bestSession, eiaCatalyst } from "../../frontend/src/utils/aiBest/session";
import { netRs } from "../../frontend/src/utils/aiBest/target";
import type { EngineId } from "../../frontend/src/utils/aiBestV2/kit";
import { dayBeforeFn, decideV2, openingRanges, scanV2, type OppDecision } from "../../frontend/src/utils/aiBestV2/scanV2";
import { zonesV2, type ZoneV2 } from "../../frontend/src/utils/aiBestV2/zones";
import { releaseTimes } from "../audit/existing";
import { HALF_SPREAD, ivSeries, LOT, STRIKE_STEP } from "../audit/model";
import { lastDone, modelChain, resampleBars, simulate, BASE } from "../aibest/replay";
import { classify, legsOf, type Leg } from "./legs";

const MIN = 60_000;
const DAY = 86_400_000;
const IST = 5.5 * 3600_000;

export interface ExecX {
  spreadMult: number;
  delay: number;
  exitIvMult: number;
}
export const STRESS_X: ExecX = { spreadMult: 2, delay: 2, exitIvMult: 0.9 };
const BASE_X: ExecX = { spreadMult: 1, delay: 1, exitIvMult: 1 };

export interface FillV2 {
  entryAt: number;
  exitAt: number;
  exit: "target" | "stop" | "breakeven" | "time" | "eod";
  netRs: number;
  holdMin: number;
  t1: boolean;
  entrySlipAtr5: number;
}
export interface TradeV2 {
  at: number;
  side: Side;
  engine: EngineId | "old";
  id: string;
  tf: number;
  score: number;
  iv: number;
  eia: boolean;
  hour: number;
  base: FillV2;
  stress: FillV2 | null;
  random: FillV2 | null;
}
export interface Book {
  name: string;
  engines: EngineId[];
  /** Score floor per engine (undefined = the engine is not in this book). */
  th: Partial<Record<EngineId, number>>;
  trades: TradeV2[];
  taken: Set<string>;
  openUntil: number;
  day: DayState & { d: number; pnl: number };
  rnd: () => number;
}
export function newBook(name: string, th: Partial<Record<EngineId, number>>, seed: number): Book {
  let s = seed;
  return { name, engines: Object.keys(th) as EngineId[], th, trades: [], taken: new Set(), openUntil: 0, day: { trades: 0, lossRs: 0, open: [], lastStop: {}, d: -1, pnl: 0 }, rnd: () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31) };
}

export interface Seen {
  t: number;
  tag: string;
}
export interface RunV2 {
  legs: Leg[];
  /** First-seen lists by kind and side: "old:raw", "old:pass", "A:watch", "A:conf", "A:ready", ... "V2:conf", "V2:ready". */
  seen: Map<string, Seen[]>;
  oldBook: TradeV2[];
  books: Book[];
  sessions: number;
  minutes: number;
  /** Open-session minutes replayed, per IST year (for the chance baseline). */
  minutesByYear: Map<number, number>;
}

/** V2 trade on 1-minute futures candles: stop (to the entry once T1 is touched), target, time exit, the close. */
export function simulateV2(sym: BestSym, bars: Bar[], e: number, side: Side, K: number, sigma: number, expiry: string, plan: { entry: number; stop: number; t1: number; target: number; timeExitMin: number }, a5: number, x: ExecX): FillV2 | null {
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
  let stop = plan.stop;
  let t1 = false;
  const out = (F: number, at: number, exit: FillV2["exit"]): FillV2 => {
    const mid = b76(F, K, tradingYears(at, expiry) ?? 0, sigma * x.exitIvMult, call);
    const sell = Math.max(0, mid - half(mid));
    return { entryAt: tIn, exitAt: at, exit, netRs: Math.round(netRs(buy, sell, lot, DEFAULT_COSTS)), holdMin: Math.round((at - tIn) / MIN), t1, entrySlipAtr5: Math.round(((d * (bars[e].o - plan.entry)) / a5) * 100) / 100 };
  };
  for (let k = e; k < bars.length; k++) {
    const b = bars[k];
    if (istDay(b.t) !== day) return out(bars[k - 1].c, bars[k - 1].t + MIN, "eod");
    const end = b.t + MIN;
    if (d === 1 ? b.l <= stop : b.h >= stop) return out(d * (b.o - stop) <= 0 ? b.o : stop, end, t1 ? "breakeven" : "stop");
    if (d === 1 ? b.h >= plan.target : b.l <= plan.target) return out(d * (b.o - plan.target) >= 0 ? b.o : plan.target, end, "target");
    if (!t1 && (d === 1 ? b.h >= plan.t1 : b.l <= plan.t1)) {
      t1 = true;
      stop = plan.entry;
    }
    if (end >= eod) return out(b.c, end, "eod");
    if (end >= tIn + plan.timeExitMin * MIN) return out(b.c, end, "time");
  }
  return null;
}

const hourOf = (ms: number) => new Date(ms + IST).getUTCHours();

export function replayV2(sym: BestSym, bars: Bar[], from: number, to: number, mkBooks: () => Book[], log: (s: string) => void): RunV2 {
  const all5 = resampleBars(bars, 5);
  const ndays = new Set(all5.map((b) => istDay(b.t))).size;
  const iv5 = ivSeries(all5.map((b) => b.c), (all5.length / Math.max(1, ndays)) * 252, sym);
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
  const eia = releaseTimes(sym, from, to);
  const run: RunV2 = { legs: [], seen: new Map(), oldBook: [], books: mkBooks(), sessions: 0, minutes: 0, minutesByYear: new Map() };
  const seen = (k: string, t: number, tag: string) => {
    if (!run.seen.has(k)) run.seen.set(k, []);
    const l = run.seen.get(k)!;
    if (!l.length || l[l.length - 1].t !== t) l.push({ t, tag });
  };
  const oldB = newBook("old", {}, 7);
  for (let m0 = Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth(), 1); m0 < to; ) {
    const m1 = Math.min(Date.UTC(new Date(m0).getUTCFullYear(), new Date(m0).getUTCMonth() + 1, 1), to);
    const lo = Math.max(m0, from);
    const pick = (back: number) => bars.slice(tIndex(lo - back * DAY), tIndex(m1));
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
    const ctxTf = [30, 60, 240].map((tf) => {
      const b = resampleBars(pick(150), tf);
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
    const oldZones = new Map<number, ReturnType<typeof zoneLevels>>();
    const zOld = (j15: number) => {
      if (!oldZones.has(j15)) oldZones.set(j15, zoneLevels(s15, j15));
      return oldZones.get(j15)!;
    };
    const v2Zones = new Map<number, ZoneV2[]>();
    const dayBefore = dayBeforeFn(w1);
    const rangesMemo = new Map<number, ReturnType<typeof openingRanges>>();
    for (const g of legsOf(w1, lo, atr5At)) {
      const j15 = lastDone(b15, 15, g.start);
      const dl = { ...dayStats(w1, g.i0), dayStart: 0 };
      g.type = classify(g, w1, allLevels(j15 >= 30 ? zOld(j15) : [], dl, vw[g.i0]), atr5At(g.start), eia);
      run.legs.push(g);
    }
    let hi = -Infinity;
    let lw = Infinity;
    let pdh: number | null = null;
    let pdl: number | null = null;
    let cur = -1;
    for (let i = 0; i < w1.length; i++) {
      const b = w1[i];
      const dd = istDay(b.t);
      if (dd !== cur) {
        if (cur >= 0) {
          pdh = hi;
          pdl = lw;
        }
        cur = dd;
        hi = -Infinity;
        lw = Infinity;
        if (b.t >= lo) run.sessions++;
      }
      hi = Math.max(hi, b.h);
      lw = Math.min(lw, b.l);
      if (b.t < lo || i < 60) continue;
      const now = b.t + MIN;
      run.minutes++;
      for (const bk of [oldB, ...run.books]) if (bk.day.d !== dd) Object.assign(bk.day, { trades: 0, lossRs: 0, open: [], lastStop: {}, d: dd, pnl: 0 });
      const sess = bestSession(sym, now);
      if (!sess.open) continue;
      const yr = new Date(now + IST).getUTCFullYear();
      run.minutesByYear.set(yr, (run.minutesByYear.get(yr) ?? 0) + 1);
      const j3 = lastDone(b3, 3, now);
      const j5 = lastDone(b5, 5, now);
      const j15 = lastDone(b15, 15, now);
      const atr5 = j5 >= 0 ? s5.atr[j5] : NaN;
      if (!(atr5 > 0) || j15 < 30) continue;
      const frames: FastFrame[] = [{ tf: 1, s: s1, t: i }];
      if (j3 >= 40) frames.push({ tf: 3, s: s3, t: j3 });
      if (j5 >= 40) frames.push({ tf: 5, s: s5, t: j5 });
      const F = b.c;
      const iv = ivAt(now);
      const e = tIndex(now);
      const enterable = Number.isFinite(iv) && e < bars.length && bars[e].t - now <= 5 * MIN;
      const chain = Number.isFinite(iv) ? modelChain(sym, F, iv, now) : null;
      const picks = new Map<Side, OptionPick>();
      const option = (side: Side) => {
        if (!chain) return null;
        if (!picks.has(side)) picks.set(side, pickOption(sym, side, chain, now, F, now));
        return picks.get(side)!;
      };
      const context: { tf: number; trend: Trend }[] = [{ tf: 15, trend: trendAt(s15, j15) }, ...ctxTf.map((c) => ({ tf: c.tf, trend: ((k) => (k >= 30 ? trendAt(c.s, k) : "unknown"))(lastDone(c.b, c.tf, now)) as Trend }))];
      // ---- the EXISTING engine (score 75+, every check)
      const levels = allLevels(zOld(j15), { dayHigh: hi, dayLow: lw, pdh, pdl, dayStart: 0 }, vw[i]);
      const catalyst = eiaCatalyst(sym, sess, now);
      const oldSetups = frames.flatMap((f) => scanFrame(f, { levels, vwapAt, atr5, catalyst })).sort(bestFirst);
      const trig = oldSetups.filter((s) => s.stage === "TRIGGERED");
      if (trig.length && chain) {
        const fr: BestFrames = { fast: frames, s15, context, bars1: w1, bars5: b5, vwapAt, asOf1: now, asOf5: b5[j5].t + 5 * MIN };
        const dctx: DecideCtx = { sym, now, price: F, atr5, fr, all: oldSetups, levels, catalyst, backdrop: 0, backdropLabel: "none", option: (s) => option(s)!, lot: LOT[sym], tick: TICK_SIZE[sym], costs: DEFAULT_COSTS, settings: DEFAULT_SETTINGS, minutesToClose: sess.minutesToClose ?? 0, blocks: sessionBlocks(sess, true, []) };
        const ds = trig.map((s) => decide(s, dctx)).sort((p, q) => q.score.total - p.score.total);
        for (const side of ["CE", "PE"] as const) {
          const first = ds.find((x) => x.setup.side === side);
          if (!first) continue;
          seen(`old:raw:${side}`, now, `${first.setup.id}|${first.checks.find((k) => k.ok !== true)?.label.replace(/[\d.,]+/g, "#").replace(/: .*$/, "").slice(0, 50) ?? "passed"}`);
          if (ds.some((x) => x.setup.side === side && x.pass)) seen(`old:pass:${side}`, now, "pass");
        }
        const go = ds.find((x) => x.pass);
        if (go && enterable) {
          const id = `${go.setup.id}|${go.setup.side}|${go.setup.tf}|${go.setup.triggerAt}`;
          if (now >= oldB.openUntil && !oldB.taken.has(id) && !riskBlocks(sym, DEFAULT_SETTINGS, oldB.day, now).length) {
            oldB.taken.add(id);
            const o = option(go.setup.side)!.chosen!;
            const p = go.plan!;
            const f = simulate(sym, bars, e, go.setup.side, o.strike, o.ivPct! / 100, option(go.setup.side)!.expiry!, p.futStop, p.futTarget, p.timeExitMin, BASE);
            if (f) {
              const fill: FillV2 = { ...f, t1: false, entrySlipAtr5: 0 };
              run.oldBook.push({ at: now, side: go.setup.side, engine: "old", id: go.setup.id, tf: go.setup.tf, score: go.score.total, iv, eia: sess.eiaAt !== null, hour: hourOf(now), base: fill, stress: null, random: null });
              oldB.openUntil = f.exitAt;
              oldB.day.trades++;
              oldB.day.pnl += f.netRs;
              oldB.day.lossRs = Math.max(0, -oldB.day.pnl);
              if (f.exit === "stop") oldB.day.lastStop = { [sym]: f.exitAt };
            }
          }
        }
      }
      // ---- V2 (the page's scanV2 / decideV2)
      if (!v2Zones.has(j5)) v2Zones.set(j5, zonesV2(s5, j5, s15, j15, atr5));
      const zones = v2Zones.get(j5)!;
      // The last instant of IST day dd (before this fix it was the first instant of dd + 1, so openingRanges looked at the
      // NEXT day and returned no ranges: opening-range breakouts and their retests were never replayed).
      if (!rangesMemo.has(dd)) rangesMemo.set(dd, openingRanges(w1.filter((x) => istDay(x.t) === dd), (dd + 1) * DAY - IST - 1));
      const ranges = rangesMemo.get(dd)!.filter((r) => r.end <= now);
      const opps = scanV2(frames, { a: { atr5, ranges, pdh, pdl, dayBefore }, b: { atr5, zones }, c: { atr5, news: null, weather: null, eiaAt: sess.eiaAt } });
      for (const o of opps) {
        seen(`${o.engine}:${o.stage === "WATCH" ? "watch" : o.extended ? "ext" : "conf"}:${o.side}`, now, `${o.id}|${o.tf}`);
        if (o.stage === "CONFIRMED" && !o.extended) seen(`V2:conf:${o.side}`, now, `${o.engine}|${o.id}`);
      }
      const confirmed = opps.filter((o) => o.stage === "CONFIRMED" && !o.extended);
      if (!confirmed.length || !chain) continue;
      const decided: OppDecision[] = confirmed.map((o) =>
        decideV2(o, { price: F, atr5, frames, trend15: context[0].trend, catalyst: null, backdrop: 0, option, zones, lot: LOT[sym], tick: TICK_SIZE[sym], costs: DEFAULT_COSTS, settings: DEFAULT_SETTINGS, minutesToClose: sess.minutesToClose ?? 0, session: sess, rel: [], risk: [], threshold: () => 0 }),
      );
      const ready = decided.filter((x) => x.exec.executable).sort((p, q) => q.score.opportunity - p.score.opportunity);
      for (const x of ready) {
        seen(`${x.opp.engine}:ready:${x.opp.side}`, now, `${x.opp.id}|${x.score.opportunity}`);
        seen(`V2:ready:${x.opp.side}`, now, `${x.opp.engine}|${x.opp.id}`);
      }
      if (!enterable) continue;
      for (const bk of run.books) {
        const pickD = ready.find((x) => bk.th[x.opp.engine] !== undefined && x.score.opportunity >= (bk.th[x.opp.engine] as number));
        if (!pickD) continue;
        const o = pickD.opp;
        const id = `${o.engine}|${o.id}|${o.side}|${o.tf}|${o.confirmedAt}`;
        if (now < bk.openUntil || bk.taken.has(id) || riskBlocks(sym, DEFAULT_SETTINGS, bk.day, now).length) continue;
        bk.taken.add(id);
        const op = pickD.pick!.chosen!;
        const expiry = pickD.pick!.expiry!;
        const plan = { entry: F, stop: pickD.plan.stop, t1: pickD.plan.t1, target: pickD.plan.target, timeExitMin: pickD.plan.timeExitMin };
        const base = simulateV2(sym, bars, e, o.side, op.strike, op.ivPct! / 100, expiry, plan, atr5, BASE_X);
        if (!base) continue;
        const stress = simulateV2(sym, bars, e + 1, o.side, op.strike, op.ivPct! / 100, expiry, plan, atr5, STRESS_X);
        // Matched random-timing twin: same day, same side, same distances in ATR5, same exits.
        let random: FillV2 | null = null;
        const dayStart = tIndex(Math.floor((now + IST) / DAY) * DAY - IST + 9.25 * 3600_000);
        let k = dayStart;
        while (k < bars.length && istDay(bars[k].t) === dd) k++;
        if (k - 45 > dayStart + 5) {
          const r = dayStart + Math.floor(bk.rnd() * (k - 45 - dayStart));
          const ar = atr5At(bars[r].t);
          if (ar > 0) {
            const dsg = o.side === "CE" ? 1 : -1;
            const Fr = bars[r].c;
            const sc = ar / atr5;
            random = simulateV2(sym, bars, r + 1, o.side, op.strike + Math.round((Fr - F) / STRIKE_STEP[sym]) * STRIKE_STEP[sym], op.ivPct! / 100, expiry, { entry: Fr, stop: Fr - dsg * Math.abs(F - plan.stop) * sc, t1: Fr + dsg * Math.abs(plan.t1 - F) * sc, target: Fr + dsg * Math.abs(plan.target - F) * sc, timeExitMin: plan.timeExitMin }, ar, BASE_X);
          }
        }
        bk.trades.push({ at: now, side: o.side, engine: o.engine, id: o.id, tf: o.tf, score: pickD.score.opportunity, iv, eia: sess.eiaAt !== null, hour: hourOf(now), base, stress, random });
        bk.openUntil = base.exitAt;
        bk.day.trades++;
        bk.day.pnl += base.netRs;
        bk.day.lossRs = Math.max(0, -bk.day.pnl);
        if (base.exit === "stop") bk.day.lastStop = { [sym]: base.exitAt };
      }
    }
    log(`${sym} ${new Date(lo).toISOString().slice(0, 7)}: legs ${run.legs.length}, old trades ${run.oldBook.length}, ${run.books.map((b) => `${b.name} ${b.trades.length}`).slice(0, 4).join(", ")}`);
    m0 = m1;
  }
  return run;
}

/** Today's high / low up to 1-minute candle i, and the previous session's high / low. */
function dayStats(w1: Bar[], i: number): { dayHigh: number; dayLow: number; pdh: number | null; pdl: number | null } {
  const d = istDay(w1[i].t);
  let k = i;
  while (k > 0 && istDay(w1[k - 1].t) === d) k--;
  let dayHigh = -Infinity;
  let dayLow = Infinity;
  for (let j = k; j <= i; j++) {
    dayHigh = Math.max(dayHigh, w1[j].h);
    dayLow = Math.min(dayLow, w1[j].l);
  }
  let pdh: number | null = null;
  let pdl: number | null = null;
  if (k > 0) {
    const pd = istDay(w1[k - 1].t);
    let h = -Infinity;
    let l = Infinity;
    for (let j = k - 1; j >= 0 && istDay(w1[j].t) === pd; j--) {
      h = Math.max(h, w1[j].h);
      l = Math.min(l, w1[j].l);
    }
    pdh = h;
    pdl = l;
  }
  return { dayHigh, dayLow, pdh, pdl };
}
