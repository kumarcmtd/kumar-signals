// Replays of the EXISTING engines on history, using only finished candles
// known at each moment (the live pages also read the still-forming candle,
// which a replay cannot reproduce -- so these replays are, if anything,
// kinder than live). Each returns signals with the engine's own exit levels.

import type { Candle } from "../../frontend/src/types";
import { atrSeries, type Bar } from "../../frontend/src/utils/strategy/series";
import { resampleCandles } from "../../frontend/src/utils/candleResample";
import { analyzeTimeframe } from "../../frontend/src/utils/timeframeEngine";
import { evaluateBuyDecision } from "../../frontend/src/utils/buyDecisionEngine";
import { tradeVerdict } from "../../frontend/src/utils/tradeVerdict";
import { liteBars, liteLevels, liteSignal } from "../../frontend/src/utils/lite/engine";
import { analyzeImmediate, scanForAiTwenty } from "../../frontend/src/utils/aiTwentyTwentyEngine";
import { mcxCloseMinutes } from "../../frontend/src/utils/mcxSession";
import { prepare, signalAt } from "../../frontend/src/utils/strategies";
import { testAll } from "../../frontend/src/utils/strategyBacktest";
import { easternToInstant } from "../../frontend/src/utils/timeProfileEngine";
import type { Sym } from "./model";
import type { LabSignal, LabTrade } from "./sim";

const IST_MS = 5.5 * 3600_000;
export const toCandle = (b: Bar): Candle => ({ date: new Date(b.t).toISOString(), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v });
export const toBar = (c: Candle): Bar => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 });

/** Candles of `tf` minutes built from 5-minute candles (session-aligned, like the app). */
export function tfBars(base: Bar[], tf: number): Bar[] {
  return tf === 5 ? base : resampleCandles(base.map(toCandle), tf).map(toBar);
}

/** One candle per MCX session (IST day). */
export function dailyBars(base: Bar[]): Bar[] {
  const out: Bar[] = [];
  let day = NaN;
  for (const b of base) {
    const d = Math.floor((b.t + IST_MS) / 86_400_000);
    if (d !== day) {
      day = d;
      out.push({ ...b });
    } else {
      const x = out[out.length - 1];
      x.h = Math.max(x.h, b.h);
      x.l = Math.min(x.l, b.l);
      x.c = b.c;
      x.v += b.v;
    }
  }
  return out;
}

const istDay = (ms: number) => Math.floor((ms + IST_MS) / 86_400_000);

/** The old pages' premium ladder from futures levels at delta 0.5 (AI-Test V2 / Ai-Today / AI-Shoot): stop never below 35% of entry. */
const ladder = (ue: number, us: number, ut: [number, number, number]) => (P0: number) => ({
  stop: Math.max(P0 * 0.35, P0 - 0.5 * Math.abs(ue - us)),
  targets: ut.map((x) => P0 + 0.5 * Math.abs(x - ue)) as [number, number, number],
});

/** AI-Test V2 / Ai-Today: the timeframe engine on one timeframe; every non-WAIT reading is a call (as the live log opens one). */
export function timeframeEngineSignals(base: Bar[], tf: number, daily: Bar[], from: number): LabSignal[] {
  const bars = tfBars(base, tf);
  const candles = bars.map(toCandle);
  const dailyC = daily.map(toCandle);
  const out: LabSignal[] = [];
  let d = 0;
  for (let i = 220; i < bars.length; i++) {
    const at = bars[i].t + tf * 60_000;
    if (at < from) continue;
    const today = istDay(bars[i].t);
    while (d < daily.length && istDay(daily[d].t) < today) d++;
    const a = analyzeTimeframe({ tf: String(tf), label: `${tf}m`, candles: candles.slice(i - 219, i + 1), dailyCandles: dailyC.slice(Math.max(0, d - 60), d) });
    if (a.decision === "WAIT" || !a.optSide || a.underlyingEntry === null || a.underlyingStop === null || !a.underlyingTargets) continue;
    out.push({ at, side: a.optSide, tag: "AI-Test V2 / Ai-Today engine", tf, prem: ladder(a.underlyingEntry, a.underlyingStop, a.underlyingTargets) });
  }
  return out;
}

/** Weekly EIA release instants (crude Wednesday, gas Thursday, 10:30 AM New York). Holiday shifts are not modelled. */
export function releaseTimes(sym: Sym, fromMs: number, toMs: number): number[] {
  const wd = sym === "CRUDEOIL" ? 3 : 4;
  const out: number[] = [];
  const start = Math.floor(fromMs / 86_400_000) * 86_400_000 - 8 * 86_400_000;
  for (let t = start; t < toMs + 8 * 86_400_000; t += 86_400_000) {
    const d = new Date(t);
    if (d.getUTCDay() !== wd) continue;
    out.push(easternToInstant(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 10, 30));
  }
  return out;
}

/**
 * The Trade Card (the chart referee): TRADE CE / PE on a finished 5-minute
 * candle -> a call with its own futures stop and T1, tracked like the server
 * does (a touch of the stop or T1, day end). News and option OI have no
 * history, so those two checks cannot fail here (kinder than live).
 * The slow trend read only changes when a 15m / 1h / 4h candle closes, so it
 * is worked out then and reused; the EIA hold-back (45 min before, 30 after)
 * is applied per 5-minute candle exactly as the engine does.
 */
export function tradeCardSignals(base: Bar[], releases: number[], from: number): LabSignal[] {
  const c5 = base.map(toCandle);
  const c15 = resampleCandles(c5, 15);
  const c60 = resampleCandles(c5, 60);
  const c240 = resampleCandles(c5, 240);
  const ends = (cs: Candle[], tf: number) => cs.map((c) => Date.parse(c.date) + tf * 60_000);
  const e15 = ends(c15, 15);
  const e60 = ends(c60, 60);
  const e240 = ends(c240, 240);
  let p15 = 0;
  let p60 = 0;
  let p240 = 0;
  let key = "";
  let result: ReturnType<typeof evaluateBuyDecision> = null;
  let r = 0;
  const out: LabSignal[] = [];
  for (let i = 300; i < base.length; i++) {
    const now = base[i].t + 5 * 60_000;
    if (now < from) continue;
    // Only candles that have fully closed by now.
    while (p15 < e15.length && e15[p15] <= now) p15++;
    while (p60 < e60.length && e60[p60] <= now) p60++;
    while (p240 < e240.length && e240[p240] <= now) p240++;
    const k = `${p15}:${p60}:${p240}`;
    if (k !== key) {
      key = k;
      result = evaluateBuyDecision({ c15: c15.slice(Math.max(0, p15 - 300), p15), c60: c60.slice(Math.max(0, p60 - 300), p60), c240: c240.slice(Math.max(0, p240 - 200), p240), now, marketOpen: true, eia: null });
    }
    if (!result || (result.verdict !== "BUY_CE" && result.verdict !== "BUY_PE")) continue; // TRADE needs a confirmed trend
    while (r < releases.length && releases[r] <= now) r++;
    const next = releases[r];
    const last = releases[r - 1];
    if ((next !== undefined && next - now <= 45 * 60_000) || (last !== undefined && now - last <= 30 * 60_000)) continue; // EVENT_WAIT
    const v = tradeVerdict({ result, c5: c5.slice(i - 299, i + 1), c15: c15.slice(Math.max(0, p15 - 300), p15), news: null, now, marketOpen: true });
    if ((v.action !== "TRADE_CE" && v.action !== "TRADE_PE") || !v.side || v.stop === null || v.t1 === null) continue;
    out.push({ at: now, side: v.side, tag: "Trade Card", tf: 5, ref: base[i].c, stop: v.stop, target: v.t1, breakevenR: 99 });
  }
  return out;
}

/** Ai Lite: its own 15-minute rules and rupee ladder. */
export function liteSignals(base: Bar[], sym: Sym, from: number): LabSignal[] {
  const c15 = resampleCandles(base.map(toCandle), 15);
  const b = liteBars(c15);
  const out: LabSignal[] = [];
  for (let i = 30; i < b.t.length; i++) {
    const at = b.t[i] + 15 * 60_000;
    if (at < from) continue;
    const ist = new Date(b.t[i] + IST_MS);
    const bell = mcxCloseMinutes(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate());
    const s = liteSignal(b, i, bell);
    if (!s.side) continue;
    out.push({ at, side: s.side, tag: "Ai Lite", tf: 15, prem: (P0) => liteLevels(P0, sym) });
  }
  return out;
}

/** Ai Lite's day rules on replayed trades: no new call after 2 stop-losses or once Rs 2,000 a lot is booked that day. */
export function liteDayRules(trades: LabTrade[]): LabTrade[] {
  const out: LabTrade[] = [];
  let day = NaN;
  let stops = 0;
  let booked = 0;
  for (const t of [...trades].sort((a, b) => a.openAt - b.openAt)) {
    const d = istDay(t.openAt);
    if (d !== day) {
      day = d;
      stops = 0;
      booked = 0;
    }
    if (stops >= 2 || booked >= 2000) continue;
    out.push(t);
    booked += t.net;
    if (t.outcome === "stop") stops++;
  }
  return out;
}

/** Ai20-20 WITHOUT its live option-premium momentum (no history of it): the fast read on finished 5-minute candles and its rupee ladder. An approximation, labelled so. */
export function ai2020Signals(base: Bar[], sym: Sym, from: number): LabSignal[] {
  const c5 = base.map(toCandle);
  const lot = sym === "CRUDEOIL" ? 100 : 1250;
  const t1 = 2000 / lot;
  const out: LabSignal[] = [];
  for (let i = 60; i < c5.length; i++) {
    const at = base[i].t + 5 * 60_000;
    if (at < from) continue;
    const a = analyzeImmediate(c5.slice(i - 59, i + 1), null, null);
    if (!scanForAiTwenty([{ symbol: sym, analysis: a }]).length || !a.optSide) continue;
    out.push({ at, side: a.optSide, tag: "Ai20-20 (approx.)", tf: 5, prem: (P0) => ({ stop: Math.max(P0 * 0.5, P0 - 0.6 * t1), targets: [P0 + t1, P0 + 1.6 * t1, P0 + 2.25 * t1] }) });
  }
  return out;
}

/** The baseline every strategy must beat: a seeded coin flip on 1 in 10 finished 15-minute candles, CE or PE at random, 1.5 ATR stop, 2R target. */
export function coinFlipSignals(base: Bar[], from: number, seed = 42): LabSignal[] {
  const bars = tfBars(base, 15);
  const atr = atrSeries(bars, 14);
  let s = seed >>> 0;
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const out: LabSignal[] = [];
  for (let i = 20; i < bars.length; i++) {
    const pick = rnd();
    const side = rnd() < 0.5 ? "CE" : "PE";
    const at = bars[i].t + 15 * 60_000;
    if (at < from || pick >= 0.1 || !Number.isFinite(atr[i])) continue;
    const d = side === "CE" ? 1 : -1;
    const ref = bars[i].c;
    out.push({ at, side, tag: "Coin flip (baseline)", tf: 15, ref, stop: ref - d * 1.5 * atr[i], target: ref + d * 3 * atr[i], breakevenR: 1, maxHoldMin: 360 });
  }
  return out;
}

/**
 * The Trade Card's "proven setup" tier, replayed the way the server runs it:
 * each day, the six 30-minute strategies x 3 targets are tested on the 90
 * calendar days before it; the ones that pass fire on that day's finished
 * 30-minute candles with the tested target (first one wins), tracked by
 * touch of stop / target, closed at day end.
 */
export function provenTierSignals(base: Bar[], from: number): LabSignal[] {
  const c30 = resampleCandles(base.map(toCandle), 30);
  const t30 = c30.map((c) => Date.parse(c.date));
  const all = prepare(c30);
  const out: LabSignal[] = [];
  let lo = 0;
  let i = 0;
  while (i < c30.length) {
    const day = istDay(t30[i]);
    let end = i;
    while (end < c30.length && istDay(t30[end]) === day) end++;
    const dayStart = t30[i];
    while (lo < i && t30[lo] < dayStart - 90 * 86_400_000) lo++;
    if (dayStart >= from && i - lo > 200) {
      const proven = testAll(c30.slice(lo, i)).best.filter((s) => s.proven);
      for (let k = i; k < end && proven.length; k++) {
        for (const st of proven) {
          const s = signalAt(all, k, st.strategy);
          if (!s) continue;
          const risk = Math.abs(s.entry - s.stop);
          const target = s.side === "CE" ? s.entry + st.targetR * risk : s.entry - st.targetR * risk;
          out.push({ at: t30[k] + 30 * 60_000, side: s.side, tag: "Proven 30-min tier", tf: 30, ref: s.entry, stop: s.stop, target, breakevenR: 99 });
          break;
        }
      }
    }
    i = end;
  }
  return out;
}
