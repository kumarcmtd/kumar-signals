// AI-BEST Radar replay (audit only). Every finished minute, month by month, the page's own scanRadar on 1m / 3m /
// 5m candles. Prices: Dukascopy 1-minute (USD x a smoothed USDINR), not MCX quotes. Options are MODELLED (Black-76
// at a realized-volatility IV, the tested half-spread, liquidity assumed). News and weather have no usable history:
// only the EIA report is a catalyst here. Nothing is tuned: the radar's rules were fixed before this replay.
//   alerts   an opportunity appears (or reaches a new stage): the next minute's open is the reference; the move
//            that follows is measured over 60 minutes -- furthest for / against (MFE / MAE, in five-minute ATRs)
//            and whether +1 / +2 ATR5 came before the stop -- next to a matched random minute (same day, same side,
//            same stop distance in ATR5)
//   capture  for every big move (3+ ATR5), when the radar first flagged its side, by stage
//   trades   CONFIRMED (and STRONG) alerts traded with the modelled option, one at a time, with the daily limits

import { makeSeries, trendAt, type Series } from "../../frontend/src/utils/radar/series";
import type { Bar } from "../../frontend/src/utils/strategy/series";
import { mcxCloseInstant } from "../../frontend/src/utils/mcxSession";
import { slotRelVol } from "../../frontend/src/utils/aiBest/frames";
import type { BestSym, FastFrame, Side } from "../../frontend/src/utils/aiBest/kit";
import { allLevels, istDay, sessionVwap, zoneLevels } from "../../frontend/src/utils/aiBest/levels";
import { pickOption } from "../../frontend/src/utils/aiBest/options";
import { DEFAULT_SETTINGS, riskBlocks } from "../../frontend/src/utils/aiBest/risk";
import { bestSession, eiaCatalyst } from "../../frontend/src/utils/aiBest/session";
import { dayBeforeFn, openingRanges } from "../../frontend/src/utils/aiBestV2/scanV2";
import { zonesV2, type ZoneV2 } from "../../frontend/src/utils/aiBestV2/zones";
import type { RadarGroup, RadarHeadline, RadarItem, RadarKind, RadarStatus } from "../../frontend/src/utils/aiBestRadar/kit";
import { retestLines, scanRadar } from "../../frontend/src/utils/aiBestRadar/scan";
import { releaseTimes } from "../audit/existing";
import { ivSeries, STRIKE_STEP } from "../audit/model";
import { lastDone, modelChain, resampleBars } from "../aibest/replay";
import { classify, legsOf, type Leg } from "../aibestV2/legs";
import { newBook, simulateV2, type Book, type ExecX, type FillV2, type TradeV2 } from "../aibestV2/replayV2";

const MIN = 60_000;
const DAY = 86_400_000;
const IST = 5.5 * 3600_000;
const BASE_X: ExecX = { spreadMult: 1, delay: 1, exitIvMult: 1 };
/** One alert per side, setup group and stage when it appears; the same again only after 15 minutes. */
const COOLDOWN = 15 * MIN;

export interface Fwd {
  t1: boolean;
  t2: boolean;
  stopped: boolean;
  mfe30: number;
  mae30: number;
  mfe60: number;
  mae60: number;
  minsToT1: number | null;
}
export interface Alert {
  t: number;
  side: Side;
  kind: RadarKind;
  group: RadarGroup;
  status: RadarStatus;
  headline: RadarHeadline;
  strength: number;
  stopAtr5: number;
  fwd: Fwd | null;
  rnd: Fwd | null;
}
export interface RunRadar {
  alerts: Alert[];
  legs: Leg[];
  books: Book[];
  sessions: number;
  minutesByYear: Map<number, number>;
}

/** The move after `e` (the next minute's open): stop checked before the targets inside a minute. */
function forward(bars: Bar[], e: number, d: 1 | -1, stop: number, a5: number): Fwd | null {
  if (e >= bars.length || !(a5 > 0)) return null;
  const entry = bars[e].o;
  const t0 = bars[e].t;
  const day = istDay(t0);
  const ist = new Date(t0 + IST);
  const eod = mcxCloseInstant(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 15 * MIN;
  if (t0 >= eod) return null;
  const f: Fwd = { t1: false, t2: false, stopped: false, mfe30: 0, mae30: 0, mfe60: 0, mae60: 0, minsToT1: null };
  let done = false;
  for (let k = e; k < bars.length; k++) {
    const b = bars[k];
    const mins = (b.t - t0) / MIN;
    if (istDay(b.t) !== day || b.t >= eod || mins >= 60) break;
    const fav = d === 1 ? b.h - entry : entry - b.l;
    const adv = d === 1 ? entry - b.l : b.h - entry;
    if (!done) {
      if (adv >= stop) {
        f.stopped = true;
        done = true;
      } else {
        if (!f.t1 && fav >= a5) {
          f.t1 = true;
          f.minsToT1 = mins + 1;
        }
        if (fav >= 2 * a5) {
          f.t2 = true;
          done = true;
        }
      }
    }
    f.mfe60 = Math.max(f.mfe60, fav / a5);
    f.mae60 = Math.max(f.mae60, adv / a5);
    if (mins < 30) {
      f.mfe30 = f.mfe60;
      f.mae30 = f.mae60;
    }
  }
  return f;
}

const stopOf = (it: RadarItem, price: number, a5: number) => Math.min(1.5, Math.max(0.5, ((it.side === "CE" ? 1 : -1) * (price - it.invalidation)) / a5 || 0.5));

export function replayRadar(sym: BestSym, bars: Bar[], from: number, to: number, log: (s: string) => void): RunRadar {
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
  let seed = 42;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const eia = releaseTimes(sym, from, to);
  const run: RunRadar = { alerts: [], legs: [], books: [newBook("CONFIRMED", { A: 0 }, 11), newBook("STRONG", { A: 0 }, 12)], sessions: 0, minutesByYear: new Map() };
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
    const vw = sessionVwap(w1);
    const vwapAt = (ms: number) => {
      const k = lastDone(w1, 1, ms);
      return k >= 0 ? vw[k] : NaN;
    };
    const atr5At = (ms: number) => {
      const j = lastDone(b5, 5, ms);
      return j >= 0 ? s5.atr[j] : NaN;
    };
    const zOld = new Map<number, ReturnType<typeof zoneLevels>>();
    const zoneAt = (j15: number) => {
      if (!zOld.has(j15)) zOld.set(j15, zoneLevels(s15, j15));
      return zOld.get(j15)!;
    };
    const v2Zones = new Map<number, ZoneV2[]>();
    const dayBefore = dayBeforeFn(w1);
    const rangesMemo = new Map<number, ReturnType<typeof openingRanges>>();
    for (const g of legsOf(w1, lo, atr5At)) {
      const j15 = lastDone(b15, 15, g.start);
      g.type = classify(g, w1, allLevels(j15 >= 30 ? zoneAt(j15) : [], dayStats(w1, g.i0), vw[g.i0]), atr5At(g.start), eia);
      run.legs.push(g);
    }
    let hi = -Infinity;
    let lw = Infinity;
    let pdh: number | null = null;
    let pdl: number | null = null;
    let cur = -1;
    let prev = new Set<string>();
    const lastAlert = new Map<string, number>();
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
        prev = new Set();
        if (b.t >= lo) run.sessions++;
      }
      hi = Math.max(hi, b.h);
      lw = Math.min(lw, b.l);
      if (b.t < lo || i < 60) continue;
      const now = b.t + MIN;
      for (const bk of run.books) if (bk.day.d !== dd) Object.assign(bk.day, { trades: 0, lossRs: 0, open: [], lastStop: {}, d: dd, pnl: 0 });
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
      if (!v2Zones.has(j5)) v2Zones.set(j5, zonesV2(s5, j5, s15, j15, atr5));
      // The last instant of IST day dd (before this fix it was the first instant of dd + 1, so openingRanges looked at the
      // NEXT day and returned no ranges: opening-range breakouts and their retests were never replayed).
      if (!rangesMemo.has(dd)) rangesMemo.set(dd, openingRanges(w1.filter((x) => istDay(x.t) === dd), (dd + 1) * DAY - IST - 1));
      const ranges = rangesMemo.get(dd)!.filter((r) => r.end <= now);
      const catalyst = eiaCatalyst(sym, sess, now);
      const items = scanRadar(frames, {
        atr5,
        v1: { levels: allLevels(zoneAt(j15), { dayHigh: hi, dayLow: lw, pdh, pdl, dayStart: 0 }, vw[i]), vwapAt, atr5, catalyst },
        v2: { a: { atr5, ranges, pdh, pdl, dayBefore }, b: { atr5, zones: v2Zones.get(j5)! }, c: { atr5, news: null, weather: null, eiaAt: sess.eiaAt } },
        lines: retestLines(pdh, pdl, ranges),
        trend15: trendAt(s15, j15),
        catalystKind: catalyst ? "eia" : null,
      });
      const F = b.c;
      const e = tIndex(now);
      const enterable = e < bars.length && bars[e].t - now <= 5 * MIN;
      const nowKeys = new Set<string>();
      const fresh: RadarItem[] = [];
      for (const it of items) {
        // One alert per side, setup group and stage (levels shift by a few ticks minute to minute).
        const k = `${it.side}|${it.group}|${it.status}`;
        nowKeys.add(k);
        if (prev.has(k) || now - (lastAlert.get(k) ?? -Infinity) < COOLDOWN) continue;
        lastAlert.set(k, now);
        fresh.push(it);
        const d = it.side === "CE" ? 1 : -1;
        const stopAtr5 = stopOf(it, F, atr5);
        let rf: Fwd | null = null;
        const day0 = tIndex(dd * DAY - IST + 9.25 * 3600_000);
        let dayEnd = day0;
        while (dayEnd < bars.length && istDay(bars[dayEnd].t) === dd) dayEnd++;
        if (dayEnd - 45 > day0 + 5) {
          const r = day0 + Math.floor(rnd() * (dayEnd - 45 - day0));
          const ar = atr5At(bars[r].t);
          if (ar > 0) rf = forward(bars, r + 1, d, stopAtr5 * ar, ar);
        }
        run.alerts.push({ t: now, side: it.side, kind: it.kind, group: it.group, status: it.status, headline: it.headline, strength: it.strength, stopAtr5, fwd: enterable ? forward(bars, e, d, stopAtr5 * atr5, atr5) : null, rnd: rf });
      }
      prev = nowKeys;
      // Trades (information only): the first fresh CONFIRMED (and STRONG) opportunity, modelled option, one at a time.
      const iv = ivAt(now);
      if (!enterable || !Number.isFinite(iv)) continue;
      for (const bk of run.books) {
        const it = fresh.find((x) => x.status === "CONFIRMED" && (bk.name === "CONFIRMED" || x.headline.startsWith("STRONG")));
        if (!it || now < bk.openUntil || riskBlocks(sym, DEFAULT_SETTINGS, bk.day, now).length) continue;
        const d = it.side === "CE" ? 1 : -1;
        const dist = d * (F - it.invalidation);
        if (dist > 1.5 * atr5) continue; // a wide stop is flagged on the page; the book skips it
        const stopD = Math.max(0.5 * atr5, dist > 0 ? dist : 0.5 * atr5);
        const chain = modelChain(sym, F, iv, now);
        const pk = pickOption(sym, it.side, chain, now, F, now);
        const op = pk.chosen;
        if (!op || op.ivPct === null || !pk.expiry) continue;
        const plan = { entry: F, stop: F - d * stopD, t1: F + d * atr5, target: F + d * 2 * atr5, timeExitMin: Math.max(0, Math.min(30, (sess.minutesToClose ?? 0) - 15)) };
        const base = simulateV2(sym, bars, e, it.side, op.strike, op.ivPct / 100, pk.expiry, plan, atr5, BASE_X);
        if (!base) continue;
        let random: FillV2 | null = null;
        const day0 = tIndex(dd * DAY - IST + 9.25 * 3600_000);
        let dayEnd = day0;
        while (dayEnd < bars.length && istDay(bars[dayEnd].t) === dd) dayEnd++;
        if (dayEnd - 45 > day0 + 5) {
          const r = day0 + Math.floor(bk.rnd() * (dayEnd - 45 - day0));
          const ar = atr5At(bars[r].t);
          if (ar > 0) {
            const Fr = bars[r].c;
            const sc = ar / atr5;
            random = simulateV2(sym, bars, r + 1, it.side, op.strike + Math.round((Fr - F) / STRIKE_STEP[sym]) * STRIKE_STEP[sym], op.ivPct / 100, pk.expiry, { entry: Fr, stop: Fr - d * stopD * sc, t1: Fr + d * atr5 * sc, target: Fr + d * 2 * atr5 * sc, timeExitMin: plan.timeExitMin }, ar, BASE_X);
          }
        }
        const tr: TradeV2 = { at: now, side: it.side, engine: "A", id: it.kind, tf: it.tf, score: it.strength, iv, eia: sess.eiaAt !== null, hour: new Date(now + IST).getUTCHours(), base, stress: null, random };
        bk.trades.push(tr);
        bk.openUntil = base.exitAt;
        bk.day.trades++;
        bk.day.pnl += base.netRs;
        bk.day.lossRs = Math.max(0, -bk.day.pnl);
        if (base.exit === "stop") bk.day.lastStop = { [sym]: base.exitAt };
      }
    }
    log(`${sym} ${new Date(lo).toISOString().slice(0, 7)}: legs ${run.legs.length}, alerts ${run.alerts.length}, trades ${run.books.map((bk) => `${bk.name} ${bk.trades.length}`).join(", ")}`);
    m0 = m1;
  }
  return run;
}

/** Today's high / low up to 1-minute candle i and the previous session's -- the same event labels as the V2 audit. */
function dayStats(w1: Bar[], i: number) {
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
  return { dayHigh, dayLow, pdh, pdl, dayStart: 0 };
}
