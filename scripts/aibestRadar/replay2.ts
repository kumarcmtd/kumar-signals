// AI-BEST Radar audit v2 (audit only; the app never uses this). Every finished minute of one period, month by month,
// the NEW radar (frontend/src/utils/aiBestRadar) and the OLD one (scripts/aibestRadar/old = commit d12a69f) on the
// same candles, each followed by the page's own lifecycle tracker (lasting opportunity IDs), plus two simple
// price-action baselines. Prices: Dukascopy 1-minute (USD x smoothed USDINR), not MCX quotes. Options MODELLED.
// News and weather have no usable history: only EIA report times are catalysts here.
//   alert      an opportunity (tracker ID) reaches a stage for the first time; reference = the next minute's open;
//              the 60 minutes after: furthest for / against (MFE / MAE, ATR5), +1 / +2 ATR5 before the stop, and a
//              bracket result (stop / +2 ATR5 / 60-minute exit, ATR5, before costs) -- next to a matched random minute
//   opps       each ID: first stage, confirmation, how it ended (INVALIDATED / COMPLETED / faded)
//   screen     items on screen per minute, and near-identical pairs shown at once (possible duplicates)
//   books      first fresh CONFIRMED (and STRONG) alert -> a modelled option, one at a time, the page's daily limits
//   repaint    sampled minutes re-scanned on candles cut at that minute: the items must be identical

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
import { anchorOf, type RadarItem } from "../../frontend/src/utils/aiBestRadar/kit";
import { retestLines, scanRadar, type RadarScanCtx } from "../../frontend/src/utils/aiBestRadar/scan";
import { trackOpportunities, type TrackedOpp } from "../../frontend/src/utils/aiBestRadar/lifecycle";
import { scanRadar as scanOld } from "./old/scan";
import { releaseTimes } from "../audit/existing";
import { ivSeries, STRIKE_STEP } from "../audit/model";
import { lastDone, modelChain, resampleBars } from "../aibest/replay";
import { classify, legsOf, type Leg } from "../aibestV2/legs";
import { newBook, simulateV2, type Book, type ExecX, type FillV2, type TradeV2 } from "../aibestV2/replayV2";

const MIN = 60_000;
const DAY = 86_400_000;
const IST = 5.5 * 3600_000;
const BASE_X: ExecX = { spreadMult: 1, delay: 1, exitIvMult: 1 };
const REPAINT_EVERY = 997;

export type Eng = "new" | "old" | "brk" | "rev";
export const ENG_LABEL: Record<Eng, string> = { new: "Radar NEW (this fix)", old: "Radar OLD (deployed d12a69f)", brk: "Baseline: 1-hour breakout (5m close beyond the last 12 candles)", rev: "Baseline: 1-hour-extreme reversal candle (5m)" };

export interface Fwd {
  t1: boolean;
  t2: boolean;
  stopped: boolean;
  mfe60: number;
  mae60: number;
  /** Bracket result in ATR5 (stop / +2 ATR5 / exit after 60 minutes or 15 minutes before the close), before costs. */
  res: number;
}
export interface Alert2 {
  eng: Eng;
  t: number;
  side: Side;
  kind: string;
  group: string;
  status: string;
  headline: string;
  strength: number;
  low: boolean;
  phase: string;
  stopAtr5: number;
  fwd: Fwd | null;
  rnd: Fwd | null;
}
export interface Opp2 {
  eng: Eng;
  side: Side;
  kind: string;
  low: boolean;
  firstAt: number;
  firstStage: string;
  confAt: number | null;
  end: "INVALIDATED" | "COMPLETED" | "faded";
  t1Hit: boolean;
}
export interface Screen {
  mins: number;
  live: number;
  main: number;
  dups: number;
}
export interface Run2 {
  alerts: Alert2[];
  opps: Opp2[];
  legs: Leg[];
  books: Book[];
  sessions: number;
  minutesByYear: Map<number, number>;
  screen: Record<"new" | "old", Screen>;
  repaint: { n: number; diff: number };
}

/** The move after `e` (the next minute's open): stop checked before the targets inside a minute. */
function forward(bars: Bar[], e: number, d: 1 | -1, stop: number, a5: number): Fwd | null {
  if (e >= bars.length || !(a5 > 0) || !(stop > 0)) return null;
  const entry = bars[e].o;
  const t0 = bars[e].t;
  const day = istDay(t0);
  const ist = new Date(t0 + IST);
  const eod = mcxCloseInstant(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 15 * MIN;
  if (t0 >= eod) return null;
  const f: Fwd = { t1: false, t2: false, stopped: false, mfe60: 0, mae60: 0, res: 0 };
  let done = false;
  let last = entry;
  for (let k = e; k < bars.length; k++) {
    const b = bars[k];
    if (istDay(b.t) !== day || b.t >= eod || b.t - t0 >= 60 * MIN) break;
    const fav = d === 1 ? b.h - entry : entry - b.l;
    const adv = d === 1 ? entry - b.l : b.h - entry;
    if (!done) {
      if (adv >= stop) {
        f.stopped = true;
        f.res = -stop / a5;
        done = true;
      } else {
        if (fav >= a5) f.t1 = true;
        if (fav >= 2 * a5) {
          f.t2 = true;
          f.res = 2;
          done = true;
        }
      }
    }
    f.mfe60 = Math.max(f.mfe60, fav / a5);
    f.mae60 = Math.max(f.mae60, adv / a5);
    last = b.c;
  }
  if (!done) f.res = (d * (last - entry)) / a5;
  return f;
}

const clampStop = (x: number) => Math.min(1.5, Math.max(0.5, Number.isFinite(x) && x > 0 ? x : 0.5));
const pad = (it: RadarItem): RadarItem => ({ ...it, phase: it.phase ?? "BREAKOUT", lowEvidence: it.lowEvidence ?? false });
const terminal = (t: TrackedOpp) => t.life === "INVALIDATED" || t.life === "COMPLETED";

interface Cand {
  side: Side;
  kind: string;
  strength: number;
  invalidation: number;
  tf: number;
}

export function replay2(sym: BestSym, bars: Bar[], from: number, to: number, log: (s: string) => void): Run2 {
  const all5 = resampleBars(bars, 5);
  const ndays = new Set(all5.map((b) => istDay(b.t))).size;
  const iv5 = ivSeries(all5.map((b) => b.c), (all5.length / Math.max(1, ndays)) * 252, sym);
  const ivAt = (ms: number) => {
    const j = lastDone(all5, 5, ms);
    return j >= 0 && Number.isFinite(iv5[j]) ? iv5[j] : NaN;
  };
  const tIndex = (ms: number) => {
    let lo = 0;
    let hi = bars.length;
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
  const run: Run2 = {
    alerts: [],
    opps: [],
    legs: [],
    books: [newBook("NEW CONFIRMED", { A: 0 }, 11), newBook("NEW STRONG", { A: 0 }, 12), newBook("OLD CONFIRMED", { A: 0 }, 13), newBook("OLD STRONG", { A: 0 }, 14), newBook("BASELINE 1-hour breakout", { A: 0 }, 15)],
    sessions: 0,
    minutesByYear: new Map(),
    screen: { new: { mins: 0, live: 0, main: 0, dups: 0 }, old: { mins: 0, live: 0, main: 0, dups: 0 } },
    repaint: { n: 0, diff: 0 },
  };
  let counter = 0;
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
    const build = (w: Bar[], sr: Bar[]) => {
      const b5 = resampleBars(sr, 5);
      const b3 = resampleBars(w, 3);
      const b15 = resampleBars(sr, 15);
      const s5 = makeSeries(b5, 5);
      const s15 = makeSeries(b15, 15);
      return { b5, b3, b15, s5, s15, s1: { ...makeSeries(w, 1), relVol: slotRelVol(w, 1, b5) } as Series, s3: { ...makeSeries(b3, 3), relVol: slotRelVol(b3, 3, b5) } as Series, vw: sessionVwap(w), dayBefore: dayBeforeFn(w) };
    };
    const F = build(w1, src);
    const atr5At = (ms: number) => {
      const j = lastDone(F.b5, 5, ms);
      return j >= 0 ? F.s5.atr[j] : NaN;
    };
    const zOld = new Map<number, ReturnType<typeof zoneLevels>>();
    const zoneAt = (j15: number) => {
      if (!zOld.has(j15)) zOld.set(j15, zoneLevels(F.s15, j15));
      return zOld.get(j15)!;
    };
    const v2Zones = new Map<number, ZoneV2[]>();
    const rangesMemo = new Map<number, ReturnType<typeof openingRanges>>();
    for (const g of legsOf(w1, lo, atr5At)) {
      const j15 = lastDone(F.b15, 15, g.start);
      g.type = classify(g, w1, allLevels(j15 >= 30 ? zoneAt(j15) : [], dayStats(w1, g.i0), F.vw[g.i0]), atr5At(g.start), eia);
      run.legs.push(g);
    }
    let hi = -Infinity;
    let lw = Infinity;
    let pdh: number | null = null;
    let pdl: number | null = null;
    let cur = -1;
    let tracked: Record<"new" | "old", TrackedOpp[]> = { new: [], old: [] };
    let stageSeen = new Set<string>();
    const recs = new Map<string, Opp2>();
    const lastBase: Record<string, number> = {};
    let lastJ5 = -1;
    const finalize = (keep: Set<string>) => {
      for (const [k, r] of recs)
        if (!keep.has(k)) {
          run.opps.push(r);
          recs.delete(k);
        }
    };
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
        tracked = { new: [], old: [] };
        stageSeen = new Set();
        finalize(new Set());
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
      const j3 = lastDone(F.b3, 3, now);
      const j5 = lastDone(F.b5, 5, now);
      const j15 = lastDone(F.b15, 15, now);
      const atr5 = j5 >= 0 ? F.s5.atr[j5] : NaN;
      if (!(atr5 > 0) || j15 < 30) continue;
      if (!v2Zones.has(j5)) v2Zones.set(j5, zonesV2(F.s5, j5, F.s15, j15, atr5));
      // The last instant of IST day dd (before this fix it was the first instant of dd + 1, so openingRanges looked at the
      // NEXT day and returned no ranges: opening-range breakouts and their retests were never replayed).
      if (!rangesMemo.has(dd)) rangesMemo.set(dd, openingRanges(w1.filter((x) => istDay(x.t) === dd), (dd + 1) * DAY - IST - 1));
      const ranges = rangesMemo.get(dd)!.filter((r) => r.end <= now);
      const catalyst = eiaCatalyst(sym, sess, now);
      const ctxOf = (S: typeof F, ii: number, zl: ReturnType<typeof zoneLevels>, zones: ZoneV2[], rr: typeof ranges): RadarScanCtx => ({
        atr5,
        v1: { levels: allLevels(zl, { dayHigh: hi, dayLow: lw, pdh, pdl, dayStart: 0 }, S.vw[ii]), vwapAt: (ms: number) => S.vw[lastDone(w1, 1, ms)] ?? NaN, atr5, catalyst },
        v2: { a: { atr5, ranges: rr, pdh, pdl, dayBefore: S.dayBefore }, b: { atr5, zones }, c: { atr5, news: null, weather: null, eiaAt: sess.eiaAt } },
        lines: retestLines(pdh, pdl, rr),
        trend15: trendAt(S.s15, j15),
        catalystKind: catalyst ? "eia" : null,
      });
      const framesOf = (S: typeof F, ii: number): FastFrame[] => {
        const fr: FastFrame[] = [{ tf: 1, s: S.s1, t: ii }];
        if (j3 >= 40) fr.push({ tf: 3, s: S.s3, t: j3 });
        if (j5 >= 40) fr.push({ tf: 5, s: S.s5, t: j5 });
        return fr;
      };
      const base = ctxOf(F, i, zoneAt(j15), v2Zones.get(j5)!, ranges);
      const frames = framesOf(F, i);
      const f15: FastFrame | null = j15 >= 40 ? { tf: 15, s: F.s15, t: j15 } : null;
      const itemsNew = scanRadar(frames, { ...base, f15, sym });
      const itemsOld = scanOld(frames, base) as unknown as RadarItem[];
      // Repaint / look-ahead check: the same minute on candles cut at `now` must give identical items.
      if (++counter % REPAINT_EVERY === 0) {
        const w1t = w1.slice(0, i + 1);
        const srt = src.filter((x) => x.t < now);
        const S = build(w1t, srt);
        const zt = zonesV2(S.s5, j5, S.s15, j15, atr5);
        const rt = openingRanges(w1t.filter((x) => istDay(x.t) === dd), now).filter((r) => r.end <= now);
        const cut = scanRadar(framesOf(S, i), { ...ctxOf(S, i, zoneLevels(S.s15, j15), zt, rt), f15: j15 >= 40 ? { tf: 15, s: S.s15, t: j15 } : null, sym });
        const sig = (xs: RadarItem[]) => xs.map((x) => `${x.side}|${x.kind}|${x.status}|${x.triggerPrice.toFixed(3)}|${x.invalidation.toFixed(3)}`).sort().join(";");
        run.repaint.n++;
        if (sig(cut) !== sig(itemsNew)) {
          run.repaint.diff++;
          if (process.env.REPAINT_DEBUG) {
            const A = new Set(sig(itemsNew).split(";"));
            const B = new Set(sig(cut).split(";"));
            log(`REPAINT ${new Date(now).toISOString()} replay-only: ${[...A].filter((x) => !B.has(x)).join(" ; ")} || cut-only: ${[...B].filter((x) => !A.has(x)).join(" ; ")}`);
          }
        }
      }
      const recent = w1.slice(Math.max(0, i - 5), i + 1);
      tracked = { new: trackOpportunities(tracked.new, itemsNew, recent, now, atr5, sym), old: trackOpportunities(tracked.old, itemsOld.map(pad), recent, now, atr5, sym) };
      const Fp = b.c;
      const e = tIndex(now);
      const enterable = e < bars.length && bars[e].t - now <= 5 * MIN;
      const day0 = tIndex(dd * DAY - IST + 9.25 * 3600_000);
      let dayEnd = day0;
      while (dayEnd < bars.length && istDay(bars[dayEnd].t) === dd) dayEnd++;
      const twin = (d: 1 | -1, stopAtr5: number): Fwd | null => {
        if (dayEnd - 45 <= day0 + 5) return null;
        const r = day0 + Math.floor(rnd() * (dayEnd - 45 - day0));
        const ar = atr5At(bars[r].t);
        return ar > 0 ? forward(bars, r + 1, d, stopAtr5 * ar, ar) : null;
      };
      const fresh: Record<Eng, (Cand & { headline: string; low: boolean })[]> = { new: [], old: [], brk: [], rev: [] };
      const keep = new Set<string>();
      for (const eng of ["new", "old"] as const) {
        const scr = run.screen[eng];
        const live = tracked[eng].filter((t) => t.lastSeen === now && !terminal(t));
        scr.mins++;
        scr.live += live.length;
        scr.main += live.filter((t) => !t.item.lowEvidence && t.life !== "EXTENDED").length;
        for (let x = 0; x < live.length; x++)
          for (let y = x + 1; y < live.length; y++) {
            const p = live[x].item;
            const q = live[y].item;
            if (p.side === q.side && p.group === q.group && Math.abs(anchorOf(p) - anchorOf(q)) <= 0.25 * atr5 && Math.abs(p.triggerPrice - q.triggerPrice) <= 0.25 * atr5) scr.dups++;
          }
        for (const t of tracked[eng]) {
          const rk = `${eng}|${t.id}`;
          keep.add(rk);
          let r = recs.get(rk);
          if (!r) {
            r = { eng, side: t.item.side, kind: t.item.kind, low: t.item.lowEvidence, firstAt: now, firstStage: t.life, confAt: null, end: "faded", t1Hit: false };
            recs.set(rk, r);
          }
          if (r.confAt === null && (t.life === "CONFIRMED" || t.life === "EXTENDED")) r.confAt = now;
          if (terminal(t)) r.end = t.life as Opp2["end"];
          r.t1Hit = t.t1Hit;
          if (terminal(t) || t.lastSeen !== now) continue;
          const k = `${rk}|${t.life}`;
          if (stageSeen.has(k)) continue;
          stageSeen.add(k);
          const it = t.item;
          const d = it.side === "CE" ? 1 : -1;
          const stopAtr5 = clampStop((d * (Fp - t.invalidation)) / atr5);
          run.alerts.push({ eng, t: now, side: it.side, kind: it.kind, group: it.group, status: t.life, headline: it.headline, strength: it.strength, low: it.lowEvidence, phase: it.phase, stopAtr5, fwd: enterable ? forward(bars, e, d, stopAtr5 * atr5, atr5) : null, rnd: twin(d, stopAtr5) });
          if (t.life === "CONFIRMED") fresh[eng].push({ side: it.side, kind: it.kind, strength: it.strength, invalidation: t.invalidation, tf: it.tf, headline: it.headline, low: it.lowEvidence });
        }
      }
      finalize(keep);
      // Baselines, once per finished 5-minute candle.
      if (j5 !== lastJ5 && j5 >= 13) {
        lastJ5 = j5;
        const c = F.b5[j5];
        const prev = F.b5.slice(j5 - 12, j5);
        const hh = Math.max(...prev.map((x) => x.h));
        const ll = Math.min(...prev.map((x) => x.l));
        const loc = c.h > c.l ? (c.c - c.l) / (c.h - c.l) : 0.5;
        const sigs: [Eng, Side, number][] = [];
        if (c.c > hh) sigs.push(["brk", "CE", 1]);
        if (c.c < ll) sigs.push(["brk", "PE", 1]);
        if (c.l <= ll && loc >= 2 / 3 && c.c > c.o) sigs.push(["rev", "CE", clampStop((c.c - c.l) / atr5 + 0.1)]);
        if (c.h >= hh && loc <= 1 / 3 && c.c < c.o) sigs.push(["rev", "PE", clampStop((c.h - c.c) / atr5 + 0.1)]);
        for (const [eng, side, stopAtr5] of sigs) {
          const k = `${eng}|${side}`;
          if (now - (lastBase[k] ?? -Infinity) < 15 * MIN) continue;
          lastBase[k] = now;
          const d = side === "CE" ? 1 : -1;
          run.alerts.push({ eng, t: now, side, kind: eng, group: eng === "brk" ? "breakout" : "reversal", status: "CONFIRMED", headline: "", strength: 0, low: false, phase: "", stopAtr5, fwd: enterable ? forward(bars, e, d, stopAtr5 * atr5, atr5) : null, rnd: twin(d, stopAtr5) });
          fresh[eng].push({ side, kind: eng, strength: 0, invalidation: Fp - d * stopAtr5 * atr5, tf: 5, headline: "", low: false });
        }
      }
      // Books (information only): the first fresh candidate of each, a modelled option, one at a time.
      const iv = ivAt(now);
      if (!enterable || !Number.isFinite(iv)) continue;
      const pickFor: Record<string, Cand | undefined> = {
        "NEW CONFIRMED": fresh.new.find((x) => !x.low),
        "NEW STRONG": fresh.new.find((x) => x.headline.startsWith("STRONG")),
        "OLD CONFIRMED": fresh.old[0],
        "OLD STRONG": fresh.old.find((x) => x.headline.startsWith("STRONG")),
        "BASELINE 1-hour breakout": fresh.brk[0],
      };
      for (const bk of run.books) {
        const it = pickFor[bk.name];
        if (!it || now < bk.openUntil || riskBlocks(sym, DEFAULT_SETTINGS, bk.day, now).length) continue;
        const d = it.side === "CE" ? 1 : -1;
        const dist = d * (Fp - it.invalidation);
        if (dist > 1.5 * atr5) continue;
        const stopD = Math.max(0.5 * atr5, dist > 0 ? dist : 0.5 * atr5);
        const chain = modelChain(sym, Fp, iv, now);
        const pk = pickOption(sym, it.side, chain, now, Fp, now);
        const op = pk.chosen;
        if (!op || op.ivPct === null || !pk.expiry) continue;
        const plan = { entry: Fp, stop: Fp - d * stopD, t1: Fp + d * atr5, target: Fp + d * 2 * atr5, timeExitMin: Math.max(0, Math.min(30, (sess.minutesToClose ?? 0) - 15)) };
        const fill = simulateV2(sym, bars, e, it.side, op.strike, op.ivPct / 100, pk.expiry, plan, atr5, BASE_X);
        if (!fill) continue;
        let random: FillV2 | null = null;
        if (dayEnd - 45 > day0 + 5) {
          const r = day0 + Math.floor(bk.rnd() * (dayEnd - 45 - day0));
          const ar = atr5At(bars[r].t);
          if (ar > 0) {
            const Fr = bars[r].c;
            const sc = ar / atr5;
            random = simulateV2(sym, bars, r + 1, it.side, op.strike + Math.round((Fr - Fp) / STRIKE_STEP[sym]) * STRIKE_STEP[sym], op.ivPct / 100, pk.expiry, { entry: Fr, stop: Fr - d * stopD * sc, t1: Fr + d * atr5 * sc, target: Fr + d * 2 * atr5 * sc, timeExitMin: plan.timeExitMin }, ar, BASE_X);
          }
        }
        const tr: TradeV2 = { at: now, side: it.side, engine: "A", id: it.kind, tf: it.tf, score: it.strength, iv, eia: sess.eiaAt !== null, hour: new Date(now + IST).getUTCHours(), base: fill, stress: null, random };
        bk.trades.push(tr);
        bk.openUntil = fill.exitAt;
        bk.day.trades++;
        bk.day.pnl += fill.netRs;
        bk.day.lossRs = Math.max(0, -bk.day.pnl);
        if (fill.exit === "stop") bk.day.lastStop = { [sym]: fill.exitAt };
      }
    }
    finalize(new Set());
    log(`${sym} ${new Date(lo).toISOString().slice(0, 7)}: legs ${run.legs.length}, alerts ${run.alerts.length}, opps ${run.opps.length}, repaint ${run.repaint.diff}/${run.repaint.n}`);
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
