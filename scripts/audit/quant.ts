// The quantitative re-audit of every Ai Happy strategy (GitHub Actions only:
// it needs years of price history). For each strategy x timeframe x CALL/PUT
// x market, SEPARATELY:
//   * the exit setting chosen on 2017-20 only, checked on 2021-22, judged on
//     2023-26; a rolling walk-forward (choose on three years, test the next);
//     results by calendar year;
//   * a strict gate (GATE) with a bootstrap confidence bound, a random-timing
//     Monte Carlo, execution stress (spread, slippage, late entry and exit),
//     drawdown, regimes and no reliance on one year;
//   * a loss autopsy of every losing trade, CALL and PUT apart;
//   * a look-ahead check, an independent re-simulation of the validated
//     strategy, and the delta shortcut measured against Black-76.
// Prints ONLY aggregates (the Actions logs are public; no price rows).
//   LAB_MARKET CRUDEOIL | NATURALGAS · LAB_FROM / LAB_TO · LAB_SYNTH=1 (harness test only)

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { atrSeries } from "../../frontend/src/utils/strategy/series";
import { buildCtx, type StratCtx } from "../../frontend/src/utils/strategy/context";
import { regimeAt } from "../../frontend/src/utils/strategy/regime";
import { STRATEGIES, type StrategyId, type StratParams } from "../../frontend/src/utils/strategy/strategies";
import { VALIDATED } from "../../frontend/src/utils/strategy/validated";
import { mcxCloseMinutes } from "../../frontend/src/utils/mcxSession";
import { dukascopyStrict } from "./data";
import { simulate, type LabSignal, type LabTrade, type SimOpts } from "./sim";
import { metrics, istYear, type Metrics } from "./metrics";
import { dailyBars, releaseTimes, tfBars, toBar } from "./existing";
import { buildMarket, istDay } from "./market";
import { configKey, configSignals, contexts, GRID, HIGHER, TFS, type Config } from "./candidates";
import { synthBars } from "./synth";
import { atmStrike, black76, chargesRs, expiryAfter, halfSpread, LOT, TICK, tradingClock, type Sym } from "./model";
import { smoothFx } from "./fx";
import { mcxOptionExpiryAfter } from "./expiry";
import { maxT, selectionWalkForward, type DayCell } from "./selection";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
// Forensic audit options (defaults = the recorded run): LAB_EXPIRY=exact (MCX expiry rule), LAB_FX=smooth (no
// 1 January USDINR step, scripts/audit/fx.ts), LAB_FORENSIC=1 (search-size correction, selection walk-forward).
const EXPIRY_EXACT = process.env.LAB_EXPIRY === "exact";
const FX_SMOOTH = process.env.LAB_FX === "smooth";
const FORENSIC = process.env.LAB_FORENSIC === "1";
const BASE: SimOpts = EXPIRY_EXACT ? { expiryFn: (ms) => mcxOptionExpiryAfter(ms, SYM) } : {};
const expOf = (ms: number) => (BASE.expiryFn ? BASE.expiryFn(ms) : expiryAfter(ms, SYM));
const MODE = EXPIRY_EXACT || FX_SMOOTH ? ` — CORRECTED DATA (${[EXPIRY_EXACT && "exact MCX expiry", FX_SMOOTH && "smooth USDINR"].filter(Boolean).join(", ")})` : "";
const IST_MS = 5.5 * 3600_000;
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);

type Side = "CE" | "PE";
type Variant = "base" | "regime";
const SIDES: Side[] = ["CE", "PE"];
const VARIANTS: Variant[] = ["base", "regime"];
const IDS = Object.keys(STRATEGIES) as StrategyId[];
/** Trend strategies skip a sideways 1-hour market; reversion strategies skip a strong trend. */
const REVERSION = new Set<StrategyId>(["vwap_reversion", "exhaustion_reversal"]);
const SPLIT = { train: [2017, 2020], val: [2021, 2022], oos: [2023, 2026] } as const;
const WF_FIRST = 2020;

// The gate, written down before any result was seen. Every line must hold, per side.
export const GATE = {
  trainMin: 30, // trades on 2017-20 for a setting to be chosen (most money made)
  valMin: 15, valPf: 1.1, // 2021-22: money made, profit factor
  oosMin: 30, oosPf: 1.2, // 2023-26: positive expectancy, profit factor
  // drawdown: 2023-26 net >= its max drawdown; one year: 2023-26 still positive without its best year
  regimeMin: 10, regimePf: 0.9, // trend and sideways 2023-26 subsets (when 10+ trades) not losing badly
  // costs: 2023-26 net > 0 in every execution stress scenario
  wfMin: 20, wfPf: 1.1, // rolling walk-forward 2020-26
  bootstrap: 2000, // 5th percentile of the 2023-26 mean trade > 0 (one-sided 95%)
  mcRuns: 200, pMax: 0.05, bonferroniMax: 0.1, // random-timing Monte Carlo
};
const STRESS: [string, SimOpts][] = [
  ["poor liquidity (2× spread, 1 tick slip)", { spreadMult: 2, slipTicks: 1 }],
  ["high volatility (1.5× spread, 2 ticks slip)", { spreadMult: 1.5, slipTicks: 2 }],
  ["wide spreads (3×)", { spreadMult: 3 }],
  ["entry 5 min late", { entryDelayBars: 1 }],
  ["exit 5 min late", { exitDelayBars: 1 }],
];

// ---------- small helpers ----------
const inYears = (t: LabTrade[], y0: number, y1: number) => t.filter((x) => istYear(x.openAt) >= y0 && istYear(x.openAt) <= y1);
function lastClosed(ends: number[], t: number): number {
  let lo = 0;
  let hi = ends.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (ends[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo - 1;
}
function firstAt(bars: Bar[], t: number): number {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function firstNum(xs: number[], t: number): number {
  let lo = 0;
  let hi = xs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (xs[mid] < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pf = (m: Metrics) => m.pf ?? (m.n > 0 && m.net > 0 ? Infinity : 0);
const fmtPf = (m: Metrics | null) => (!m || !m.n ? "—" : m.pf === null ? (m.net > 0 ? "∞" : "0") : String(m.pf));
const brief = (m: Metrics) => ({ n: m.n, win: m.winRate, net: m.net, pf: m.pf, exp: m.expectancy, avgW: m.avgWin, avgL: m.avgLoss, dd: m.maxDD, streak: m.maxLossStreak, gross: m.beforeCosts, costs: m.costs });

/** Sorted, one candle per time; incomplete or mostly flat sessions take no new trades. */
function clean(raw: Bar[]) {
  const sorted = [...raw].sort((a, b) => a.t - b.t);
  const dupes = new Map<number, number>();
  const bars: Bar[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i].t === sorted[i - 1].t) {
      const y = istYear(sorted[i].t);
      dupes.set(y, (dupes.get(y) ?? 0) + 1);
      continue;
    }
    bars.push(sorted[i]);
  }
  const per = new Map<number, { n: number; flat: number; t: number }>();
  for (const b of bars) {
    const d = istDay(b.t);
    const x = per.get(d) ?? { n: 0, flat: 0, t: b.t };
    x.n++;
    if (b.h === b.l) x.flat++;
    per.set(d, x);
  }
  const bad = new Set<number>();
  const rows = new Map<number, { sessions: number; bad: number; candles: number; missing: number; flat: number; dupes: number }>();
  for (const [d, x] of per) {
    const ist = new Date(x.t + IST_MS);
    const expected = (mcxCloseMinutes(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 540) / 5;
    const isBad = x.n < 0.7 * expected || x.flat > 0.3 * x.n;
    if (isBad) bad.add(d);
    const y = ist.getUTCFullYear();
    const r = rows.get(y) ?? { sessions: 0, bad: 0, candles: 0, missing: 0, flat: 0, dupes: dupes.get(y) ?? 0 };
    r.sessions++;
    r.candles += x.n;
    r.flat += x.flat;
    if (isBad) r.bad++;
    else r.missing += Math.max(0, Math.round(expected) - x.n);
    rows.set(y, r);
  }
  return { bars, bad, quality: [...rows.entries()].sort((a, b) => a[0] - b[0]) };
}

async function main() {
  log(`loading ${SYM} ${FROM}..${TO}${SYNTH ? " (SYNTHETIC)" : ""}`);
  const raw = SYNTH ? synthBars(SYM, FROM, Number(process.env.LAB_SYNTH_DAYS || 160)) : (await dukascopyStrict(SYM === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", FROM, TO, log)).map(toBar);
  const { bars, bad, quality } = clean(FX_SMOOTH ? smoothFx(raw) : raw);
  if (bars.length < 3000) throw new Error(`only ${bars.length} candles`);
  const releases = releaseTimes(SYM, bars[0].t, bars[bars.length - 1].t).sort((a, b) => a - b);
  const m = buildMarket(SYM, bars, releases);
  for (let i = 0; i < bars.length; i++) if (bad.has(m.day[i])) m.eventBlock[i] = 1;
  const daily = dailyBars(bars);
  const from = bars[0].t + 30 * 86_400_000;
  const lastYear = istYear(bars[bars.length - 1].t);
  const ctxs = contexts(bars, daily);
  const x60 = ctxs.get(60)!;
  const e60 = x60.bars.map((b) => b.t + 3600_000);
  const reg60 = x60.bars.map((_, k) => regimeAt(x60, k)?.trend ?? null);
  const regimeAtTime = (t: number) => reg60[lastClosed(e60, t)] ?? null;
  const regimeOk = (id: StrategyId, trend: string | null) => (REVERSION.has(id) ? trend !== "strong_bull" && trend !== "strong_bear" : trend !== "sideways");
  const atr5 = atrSeries(bars, 14);
  const dayIv = new Map<number, number>();
  for (let i = 0; i < bars.length; i++) if (!dayIv.has(m.day[i]) && Number.isFinite(m.iv[i])) dayIv.set(m.day[i], m.iv[i]);
  const ivDays = [...dayIv.keys()].sort((a, b) => a - b);
  const ivRank = new Map<number, number>();
  ivDays.forEach((d, k) => {
    if (k < 60) return;
    const past = ivDays.slice(Math.max(0, k - 120), k).map((q) => dayIv.get(q)!);
    ivRank.set(d, past.filter((v) => v < dayIv.get(d)!).length / past.length);
  });
  const summary: Record<string, unknown> = { sym: SYM, synthetic: SYNTH, candles: bars.length, gate: GATE, split: SPLIT, expiry: EXPIRY_EXACT ? "exact" : "approx", fx: FX_SMOOTH ? "smooth" : "yearly" };

  say(`# Quant re-audit — ${SYM}${MODE}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}`);
  say();
  say(`${bars.length.toLocaleString("en-IN")} five-minute candles (Dukascopy CFDs on the front NYMEX contract, cut to MCX hours, ₹ at each year's average USDINR). Entry at the next candle's open; Black-76 option prices with trading-hours decay (IV = recent realized volatility × 1.15); spread both ways and every MCX charge (₹20 an order, exchange 0.05%, CTT 0.05% sell, stamp 0.003% buy, SEBI, GST 18%); no overnight holds; no entry in the last hour, on expiry day or 30 min before to 15 min after an EIA report. CALL and PUT are simulated separately. A win = money made after costs.`);
  say();

  // ---------- 0. data quality ----------
  say("## 0. Data quality by year");
  say();
  say("| Year | Sessions | Incomplete sessions (no trades) | Candles | Missing candles in complete sessions | Duplicates removed | Flat candles |\n|---|---:|---:|---:|---:|---:|---:|");
  for (const [y, r] of quality) say(`| ${y} | ${r.sessions} | ${r.bad} | ${r.candles} | ${r.missing} | ${r.dupes} | ${r.flat} |`);
  say();
  summary.quality = quality;

  // ---------- 1. the grid: per config, per side, per variant -> yearly aggregates ----------
  type Agg = Map<number, { n: number; net: number; gp: number; gl: number }>;
  const aggs = new Map<string, Agg>();
  const key = (id: StrategyId, tf: number, p: StratParams, side: Side, v: Variant) => `${configKey(id, tf, p)}|${side}|${v}`;
  const signalsFor = (id: StrategyId, tf: number, p: StratParams, side: Side, v: Variant): LabSignal[] => {
    const c: Config = { key: configKey(id, tf, p), id, tf, p };
    const s = configSignals(ctxs.get(tf)!, c, from).filter((x) => x.side === side);
    return v === "base" ? s : s.filter((x) => regimeOk(id, regimeAtTime(x.at)));
  };
  for (const id of IDS)
    for (const tf of TFS)
      for (const p of GRID)
        for (const side of SIDES)
          for (const v of VARIANTS) {
            const tr = simulate(m, signalsFor(id, tf, p, side, v), BASE);
            const a: Agg = new Map();
            for (const t of tr) {
              const y = istYear(t.openAt);
              const r = a.get(y) ?? { n: 0, net: 0, gp: 0, gl: 0 };
              r.n++;
              r.net += t.net;
              if (t.net > 0) r.gp += t.net;
              else r.gl -= t.net;
              a.set(y, r);
            }
            aggs.set(key(id, tf, p, side, v), a);
          }
  log("grid simulated");
  const sumAgg = (a: Agg, y0: number, y1: number) => {
    let n = 0;
    let net = 0;
    let gp = 0;
    let gl = 0;
    for (const [y, r] of a) if (y >= y0 && y <= y1) (n += r.n), (net += r.net), (gp += r.gp), (gl += r.gl);
    return { n, net, pf: gl > 0 ? gp / gl : gp > 0 ? Infinity : 0 };
  };
  /** The setting that made the most money on [y0, y1] with at least `min` trades -- or none. */
  const choose = (id: StrategyId, tf: number, side: Side, v: Variant, y0: number, y1: number, min: number): StratParams | null => {
    let best: StratParams | null = null;
    let bm: { n: number; net: number; pf: number } | null = null;
    for (const p of GRID) {
      const s = sumAgg(aggs.get(key(id, tf, p, side, v))!, y0, y1);
      if (s.n < min || s.net <= 0) continue;
      if (!bm || s.net > bm.net || (s.net === bm.net && s.pf > bm.pf)) (best = p), (bm = s);
    }
    return best;
  };

  // ---------- 2. every cell through the gate ----------
  interface Cell {
    id: StrategyId;
    tf: number;
    side: Side;
    v: Variant;
    p: StratParams | null;
    train: Metrics | null;
    val: Metrics | null;
    oos: Metrics | null;
    years: [number, number, number][];
    regimes: { trend: Metrics; sideways: Metrics } | null;
    stress: [string, number][];
    wf: { n: number; net: number; pf: number; years: [number, number, number][] };
    lower5: number | null;
    p_: number | null;
    pAdj: number | null;
    gates: Record<string, boolean>;
    verdict: string;
    trades: LabTrade[];
  }
  const bootstrapLow = (nets: number[], seed: number): number | null => {
    if (nets.length < 10) return null;
    const r = rng(seed);
    const means: number[] = [];
    for (let k = 0; k < GATE.bootstrap; k++) {
      let s = 0;
      for (let q = 0; q < nets.length; q++) s += nets[Math.floor(r() * nets.length)];
      means.push(s / nets.length);
    }
    means.sort((a, b) => a - b);
    return Math.round(means[Math.floor(0.05 * GATE.bootstrap)]);
  };
  const regimeSplit = (t: LabTrade[]) => {
    const trend: LabTrade[] = [];
    const side: LabTrade[] = [];
    for (const x of t) {
      const g = regimeAtTime(x.sigAt ?? x.openAt);
      if (g === "sideways") side.push(x);
      else if (g) trend.push(x);
    }
    return { trend: metrics(trend), sideways: metrics(side) };
  };
  const walkForward = (id: StrategyId, tf: number, side: Side, v: Variant) => {
    let n = 0;
    let net = 0;
    let gp = 0;
    let gl = 0;
    const years: [number, number, number][] = [];
    for (let y = WF_FIRST; y <= lastYear; y++) {
      const p = choose(id, tf, side, v, y - 3, y - 1, GATE.wfMin);
      const r = p ? aggs.get(key(id, tf, p, side, v))!.get(y) : undefined;
      years.push([y, r?.n ?? 0, Math.round(r?.net ?? 0)]);
      if (r) (n += r.n), (net += r.net), (gp += r.gp), (gl += r.gl);
    }
    return { n, net: Math.round(net), pf: gl > 0 ? Math.round((gp / gl) * 100) / 100 : gp > 0 ? Infinity : 0, years };
  };
  /** Random-timing Monte Carlo: the same calls (side, risk in ATRs, target in R) at random 2023-26 candle closes. */
  const randomTiming = (tf: number, sigs: LabSignal[], actualExp: number, seed: number): number | null => {
    const x = ctxs.get(tf)!;
    const ends = x.bars.map((b) => b.t + tf * 60_000);
    const pool: number[] = [];
    for (let i = 0; i < x.bars.length; i++) {
      const y = istYear(ends[i]);
      if (y >= SPLIT.oos[0] && y <= SPLIT.oos[1] && Number.isFinite(x.atr[i]) && x.atr[i] > 0) pool.push(i);
    }
    const shapes = sigs
      .filter((s) => istYear(s.at) >= SPLIT.oos[0])
      .map((s) => {
        const i = lastClosed(ends, s.at);
        const R = Math.abs(s.ref! - s.stop!);
        return i >= 0 && x.atr[i] > 0 && R > 0 ? { ...s, kR: R / x.atr[i], tR: Math.abs(s.target! - s.ref!) / R } : null;
      })
      .filter((s): s is LabSignal & { kR: number; tR: number } => s !== null);
    if (!pool.length || shapes.length < 10) return null;
    const r = rng(seed);
    let beat = 0;
    for (let k = 0; k < GATE.mcRuns; k++) {
      const rs: LabSignal[] = shapes.map((s) => {
        const j = pool[Math.floor(r() * pool.length)];
        const dir = s.side === "CE" ? 1 : -1;
        const ref = x.close[j];
        const R = s.kR * x.atr[j];
        return { ...s, at: ends[j], ref, stop: ref - dir * R, target: ref + dir * s.tR * R };
      });
      const tr = simulate(m, rs, BASE);
      const e = tr.length ? tr.reduce((a, t) => a + t.net, 0) / tr.length : -Infinity;
      if (e >= actualExp) beat++;
    }
    return (beat + 1) / (GATE.mcRuns + 1);
  };

  const cells: Cell[] = [];
  for (const id of IDS)
    for (const tf of TFS)
      for (const side of SIDES)
        for (const v of VARIANTS) {
          const p = choose(id, tf, side, v, SPLIT.train[0], SPLIT.train[1], GATE.trainMin);
          const wf = walkForward(id, tf, side, v);
          if (!p) {
            cells.push({ id, tf, side, v, p: null, train: null, val: null, oos: null, years: [], regimes: null, stress: [], wf, lower5: null, p_: null, pAdj: null, gates: { training: false }, verdict: "✗ training", trades: [] });
            continue;
          }
          const sigs = signalsFor(id, tf, p, side, v);
          const tr = simulate(m, sigs, BASE);
          const train = metrics(inYears(tr, ...SPLIT.train));
          const val = metrics(inYears(tr, ...SPLIT.val));
          const oosT = inYears(tr, ...SPLIT.oos);
          const oos = metrics(oosT);
          const ys = [...new Set(tr.map((t) => istYear(t.openAt)))].sort();
          const years = ys.map((y) => {
            const t = inYears(tr, y, y);
            return [y, t.length, t.reduce((a, x) => a + x.net, 0)] as [number, number, number];
          });
          const oosYears = years.filter(([y]) => y >= SPLIT.oos[0]);
          const bestYear = oosYears.length ? Math.max(...oosYears.map(([, , net]) => net)) : 0;
          const regimes = regimeSplit(oosT);
          const gates: Record<string, boolean> = {
            training: true,
            validation: val.n >= GATE.valMin && val.net > 0 && pf(val) >= GATE.valPf,
            "out of sample": oos.n >= GATE.oosMin && (oos.expectancy ?? 0) > 0 && pf(oos) >= GATE.oosPf,
            drawdown: oos.net > 0 && oos.net >= oos.maxDD,
            "one year": oos.net - Math.max(0, bestYear) > 0,
            regimes: [regimes.trend, regimes.sideways].every((r) => r.n < GATE.regimeMin || pf(r) >= GATE.regimePf),
            "walk-forward": wf.n >= GATE.wfMin && wf.net > 0 && wf.pf >= GATE.wfPf,
          };
          // Execution stress and the confidence bound only for cells still standing (they cost time).
          let stress: [string, number][] = [];
          let lower5: number | null = null;
          if (Object.values(gates).every(Boolean)) {
            stress = STRESS.map(([name, o]) => [name, metrics(inYears(simulate(m, sigs, { ...BASE, ...o }), ...SPLIT.oos)).net]);
            gates["costs & slippage"] = stress.every(([, net]) => net > 0);
            lower5 = bootstrapLow(oosT.map((t) => t.net), 7);
            gates.confidence = lower5 !== null && lower5 > 0;
          }
          const failed = Object.entries(gates).find(([, ok]) => !ok);
          cells.push({ id, tf, side, v, p, train, val, oos, years, regimes, stress, wf, lower5, p_: null, pAdj: null, gates, verdict: failed ? `✗ ${failed[0]}` : "pending random test", trades: v === "base" || FORENSIC ? tr : [] });
        }
  log("cells evaluated");
  // The random-timing test, only for cells that passed everything else; Bonferroni across them.
  const finalists = cells.filter((c) => c.verdict === "pending random test");
  for (const c of finalists) {
    const sigs = signalsFor(c.id, c.tf, c.p!, c.side, c.v);
    c.p_ = randomTiming(c.tf, sigs, c.oos!.expectancy ?? 0, 11);
  }
  for (const c of finalists) {
    c.pAdj = c.p_ === null ? null : Math.min(1, c.p_ * finalists.length);
    c.gates.random = c.p_ !== null && c.p_ <= GATE.pMax && (c.pAdj ?? 1) <= GATE.bonferroniMax;
    c.verdict = c.gates.random ? "APPROVED" : "✗ random";
  }
  log(`random test done (${finalists.length} finalists)`);

  const name = (id: StrategyId) => STRATEGIES[id].name;
  const tfl = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
  say(`## 1. Every strategy × timeframe, CALL and PUT apart (${IDS.length} × ${TFS.length} × 2 sides × 2 variants = ${cells.length} cells)`);
  say();
  say("Setting = stop ATR · target R, chosen on 2017–20 only. Train / validation / out-of-sample = calls · profit factor; OOS also win % and ₹ a call after costs. WF = rolling walk-forward 2020–26 (calls · PF). Verdict = first gate failed.");
  say();
  for (const v of VARIANTS) {
    say(`### ${v === "base" ? "As designed" : "With the regime filter (trend strategies skip a sideways 1h market; reversion skips a strong trend)"}`);
    say();
    say("| Strategy · TF | Side | Setting | Train | Validation | Out of sample | WF | Verdict |\n|---|---|---|---|---|---|---|---|");
    for (const c of cells.filter((x) => x.v === v)) {
      const o = c.oos;
      say(`| ${name(c.id)} · ${tfl(c.tf)} | ${c.side === "CE" ? "CALL" : "PUT"} | ${c.p ? `${c.p.stopAtr} · ${c.p.targetR}` : "—"} | ${c.train ? `${c.train.n} · ${fmtPf(c.train)}` : "—"} | ${c.val ? `${c.val.n} · ${fmtPf(c.val)}` : "—"} | ${o ? `${o.n} · ${o.winRate ?? "—"}% · ${fmtPf(o)} · ${o.expectancy ?? "—"}` : "—"} | ${c.wf.n} · ${c.wf.pf === Infinity ? "∞" : c.wf.pf} | ${c.verdict} |`);
    }
    say();
  }
  const count = (f: (c: Cell) => boolean) => cells.filter(f).length;
  const gateNames = ["training", "validation", "out of sample", "drawdown", "one year", "regimes", "walk-forward", "costs & slippage", "confidence", "random"];
  say("### Where cells stopped");
  say();
  say(`| Gate | Cells stopped here |\n|---|---:|\n${gateNames.map((g) => `| ${g} | ${count((c) => c.verdict === `✗ ${g}`)} |`).join("\n")}\n| APPROVED | ${count((c) => c.verdict === "APPROVED")} |`);
  say();
  const approved = cells.filter((c) => c.verdict === "APPROVED");
  for (const c of [...approved, ...finalists.filter((f) => f.verdict !== "APPROVED")]) {
    say(`### ${c.verdict === "APPROVED" ? "✅ APPROVED" : "Finalist (failed the random test)"}: ${name(c.id)} ${tfl(c.tf)} ${c.side === "CE" ? "CALL" : "PUT"} (${c.v}, stop ${c.p!.stopAtr} ATR, target ${c.p!.targetR}R)`);
    say();
    say(`Out of sample: ${JSON.stringify(brief(c.oos!))}`);
    say(`By year: ${c.years.map(([y, n, net]) => `${y} ${n} calls ${Math.round(net)}`).join(" · ")}`);
    say(`Trend ${JSON.stringify(brief(c.regimes!.trend))} · sideways ${JSON.stringify(brief(c.regimes!.sideways))}`);
    say(`Stress (2023–26 net): ${c.stress.map(([s, net]) => `${s} ${net}`).join(" · ")}`);
    say(`Bootstrap 5th percentile of the mean trade: ${c.lower5} · random-timing p = ${c.p_} (Bonferroni ${c.pAdj})`);
    say();
  }

  // ---------- 3. the validated strategy, reproduced and re-judged per side ----------
  const v0 = VALIDATED.find((c) => c.sym === SYM);
  const shockBefore = (t: number) => {
    const e = firstAt(bars, t);
    for (let k = Math.max(0, e - 3); k < e; k++) if (Number.isFinite(atr5[k]) && bars[k].h - bars[k].l > 4 * atr5[k]) return true;
    return false;
  };
  if (v0) {
    const p0 = { stopAtr: v0.stopAtr, targetR: v0.targetR };
    const c0: Config = { key: configKey(v0.id, v0.tf, p0), id: v0.id, tf: v0.tf, p: p0 };
    let sigs = configSignals(ctxs.get(v0.tf)!, c0, from).map((s) => ({ ...s, lockR: v0.lockR }));
    if (v0.skipShock) sigs = sigs.filter((s) => !shockBefore(s.at));
    const both = simulate(m, sigs, BASE);
    const is = metrics(both.filter((t) => istYear(t.openAt) < 2022));
    const oos = metrics(both.filter((t) => istYear(t.openAt) >= 2022));
    const same = (a: Metrics, e: { calls: number; pf: number; netRs: number }) => a.n === e.calls && a.pf === e.pf && Math.abs(a.net - e.netRs) <= 2;
    say(`## 2. The live strategy reproduced: ${name(v0.id)} ${tfl(v0.tf)} (stop ${v0.stopAtr} ATR, ${v0.targetR}R${v0.lockR ? ", T2 lock" : ""}${v0.skipShock ? ", shock skip" : ""})`);
    say();
    say(`2017–21: ${is.n} calls, ${is.winRate}% won, net ${is.net}, PF ${is.pf} — recorded ${v0.inSample.calls} / ${v0.inSample.netRs} / ${v0.inSample.pf}: ${same(is, v0.inSample) ? "REPRODUCED" : "DIFFERENT"}`);
    say(`2022–26: ${oos.n} calls, ${oos.winRate}% won, net ${oos.net}, PF ${oos.pf} — recorded ${v0.outOfSample.calls} / ${v0.outOfSample.netRs} / ${v0.outOfSample.pf}: ${same(oos, v0.outOfSample) ? "REPRODUCED" : "DIFFERENT"}`);
    // An independent re-simulation (separate code, same rules) of the same signals.
    const re = reSim(sigs);
    const byOpen = new Map(both.map((t) => [t.openAt, t]));
    let match = 0;
    for (const r of re) {
      const t = byOpen.get(r.openAt);
      if (t && t.closeAt === r.closeAt && Math.abs(t.net - r.net) <= 1) match++;
    }
    say(`Independent re-simulation: ${re.length} trades vs ${both.length}; ${match} identical (open, close and net within ₹1); total ${re.reduce((a, r) => a + r.net, 0)} vs ${both.reduce((a, t) => a + t.net, 0)}.`);
    say();
    say("| Side (simulated alone) | 2017–20 | 2021–22 | 2023–26 calls · win % · PF · ₹/call · max DD | without best year | trend / sideways PF | stress nets | bootstrap low | random p |\n|---|---|---|---|---|---|---|---|---|");
    const v0Sides: Record<string, unknown> = {};
    for (const side of SIDES) {
      const ss = sigs.filter((s) => s.side === side);
      const tr = simulate(m, ss, BASE);
      const a = metrics(inYears(tr, ...SPLIT.train));
      const b = metrics(inYears(tr, ...SPLIT.val));
      const oT = inYears(tr, ...SPLIT.oos);
      const o = metrics(oT);
      const ys = [2023, 2024, 2025, 2026].map((y) => inYears(tr, y, y).reduce((q, x) => q + x.net, 0));
      const rg = regimeSplit(oT);
      const st = STRESS.map(([nm, op]) => [nm, metrics(inYears(simulate(m, ss, { ...BASE, ...op }), ...SPLIT.oos)).net] as [string, number]);
      const lo = bootstrapLow(oT.map((t) => t.net), 7);
      const pr = randomTiming(v0.tf, ss, o.expectancy ?? 0, 11);
      const yearsAll = [...new Set(tr.map((t) => istYear(t.openAt)))].sort().map((y) => [y, inYears(tr, y, y).length, inYears(tr, y, y).reduce((q, x) => q + x.net, 0)]);
      say(`| ${side === "CE" ? "CALL" : "PUT"} | ${a.n} · ${fmtPf(a)} · ${a.net} | ${b.n} · ${fmtPf(b)} · ${b.net} | ${o.n} · ${o.winRate}% · ${fmtPf(o)} · ${o.expectancy} · ${o.maxDD} | ${o.net - Math.max(0, ...ys)} | ${fmtPf(rg.trend)} / ${fmtPf(rg.sideways)} | ${st.map(([, n]) => n).join(" / ")} | ${lo} | ${pr === null ? "—" : pr.toFixed(3)} |`);
      v0Sides[side] = { train: brief(a), val: brief(b), oos: brief(o), withoutBestYear: o.net - Math.max(0, ...ys), trend: brief(rg.trend), sideways: brief(rg.sideways), stress: st, lower5: lo, pRandom: pr, years: yearsAll };
    }
    say();
    summary.validated = { is: brief(is), oos: brief(oos), reproducedIs: same(is, v0.inSample), reproducedOos: same(oos, v0.outOfSample), reSim: { trades: re.length, sim: both.length, identical: match }, sides: v0Sides };

    // ---------- 4. delta shortcut vs Black-76 on these trades ----------
    const err = { now: [[], [], [], []] as number[][], end: [[], [], [], []] as number[][] };
    for (const t of both) {
      if (!t.R) continue;
      const e = firstAt(bars, t.openAt);
      const exp = expOf(t.openAt);
      const clock = tradingClock(m.closeAt[e], exp);
      const call = t.side === "CE";
      const dir = call ? 1 : -1;
      const T0 = clock(t.openAt);
      const Te = clock(m.closeAt[e] - 15 * 60_000);
      const P0 = black76(t.F0, t.K, T0, t.iv, call);
      const h = t.F0 * 1e-4;
      const delta = Math.abs((black76(t.F0 + h, t.K, T0, t.iv, call) - black76(t.F0 - h, t.K, T0, t.iv, call)) / (2 * h));
      [-1, 1, 2, 3].forEach((k, q) => {
        const F = t.F0 + dir * k * t.R!;
        const approx = Math.max(0.05, P0 + k * delta * t.R!);
        const now = black76(F, t.K, T0, t.iv, call);
        const end = black76(F, t.K, Te, t.iv, call);
        if (now > 0) err.now[q].push(approx / now - 1);
        if (end > 0) err.end[q].push(approx / end - 1);
      });
    }
    const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 1000) / 10 : null);
    say("## 3. Option targets: the delta shortcut (premium + delta × move) against Black-76");
    say();
    say("Average error of the shortcut, % of the Black-76 premium, on the live strategy's trades (positive = the shortcut promises more than the option would be worth):");
    say();
    say("| Level | If reached at once | If reached at the day's exit time |\n|---|---:|---:|");
    ["Stop (−1R)", "T1 (1R)", "T2 (2R)", "T3 (3R)"].forEach((lbl, q) => say(`| ${lbl} | ${avg(err.now[q])}% | ${avg(err.end[q])}% |`));
    say();
    summary.deltaError = { now: err.now.map(avg), end: err.end.map(avg) };
  }

  // ---------- 5. loss autopsy: every losing trade of every chosen cell, CALL and PUT apart ----------
  const HOW: Record<string, string> = {
    costs: "Costs turned a gain into a loss",
    event: "EIA report during the trade",
    reversal: "Went 1R our way, then reversed",
    quickStop: "Stopped within 15 min (noise)",
    falseBreakout: "False breakout (stopped after a breakout entry)",
    decay: "Time decay — price flat or our way, option still lost",
    stop: "Stopped, never reached 1R",
    wrongWay: "Wrong direction, held to the exit time",
  };
  const COND: Record<string, string> = {
    late: "Late entry (over 1.5 ATR past EMA20)",
    near: "Near 1h resistance (CALL) / support (PUT), within 0.5 ATR",
    expansion: "Signal candle over 2 ATR (excessive expansion)",
    weak: "Weak momentum (ADX under 20)",
    sideways: "Sideways 1h market",
    counter: "Against the higher-timeframe trend",
    hiIv: "High volatility (top-20% IV rank)",
    breakout: "Breakout entry (close beyond the 20-candle range)",
    opening: "First hour (09:00–10:00 IST)",
    usOpen: "US open (18:00–20:00 IST)",
  };
  const autopsy: Record<string, unknown> = {};
  say("## 4. Loss autopsy — every trade of every chosen setting (as designed), 2017–2026");
  say();
  for (const side of SIDES) {
    const how = new Map<string, { n: number; rs: number }>();
    const cond = new Map<string, { win: number; loss: number; netWith: number; nWith: number }>();
    let total = 0;
    let losers = 0;
    let lossRs = 0;
    let allNet = 0;
    let invalidStops = 0;
    let targets = 0;
    for (const c of cells.filter((x) => x.side === side && x.v === "base" && x.p)) {
      const x = ctxs.get(c.tf)!;
      const ends = x.bars.map((b) => b.t + c.tf * 60_000);
      for (const t of c.trades) {
        const i = lastClosed(ends, t.sigAt ?? t.openAt);
        if (i < 1) continue;
        total++;
        allNet += t.net;
        const dir = side === "CE" ? 1 : -1;
        const a = x.atr[i];
        const k60 = lastClosed(e60, t.sigAt ?? t.openAt);
        const hour = new Date(t.openAt + IST_MS).getUTCHours();
        if (!t.R || t.R <= 0) invalidStops++;
        if (t.outcome === "target") targets++;
        const flags: Record<string, boolean> = {
          late: a > 0 && dir * (x.close[i] - x.ema20[i]) > 1.5 * a,
          near: k60 >= 0 && x60.atr[k60] > 0 && (side === "CE" ? (x60.dcHi[k60] - x.close[i]) / x60.atr[k60] < 0.5 : (x.close[i] - x60.dcLo[k60]) / x60.atr[k60] < 0.5),
          expansion: a > 0 && x.bars[i].h - x.bars[i].l > 2 * a,
          weak: Number.isFinite(x.adx[i]) && x.adx[i] < 20,
          sideways: k60 >= 0 && reg60[k60] === "sideways",
          counter: dir * x.htf[i] < 0,
          hiIv: (ivRank.get(istDay(t.openAt)) ?? 0) >= 0.8,
          breakout: side === "CE" ? x.close[i] > x.dcHi[i] : x.close[i] < x.dcLo[i],
          opening: hour === 9,
          usOpen: hour === 18 || hour === 19,
        };
        const lost = t.net <= 0;
        for (const [k, on] of Object.entries(flags)) {
          if (!on) continue;
          const r = cond.get(k) ?? { win: 0, loss: 0, netWith: 0, nWith: 0 };
          if (lost) r.loss++;
          else r.win++;
          r.netWith += t.net;
          r.nWith++;
          cond.set(k, r);
        }
        if (!lost) continue;
        losers++;
        lossRs += t.net;
        const ri = firstNum(releases, t.openAt);
        const event = ri < releases.length && releases[ri] <= t.closeAt;
        const k: string =
          t.gross > 0 ? "costs" : event ? "event" : t.R && t.bestF >= t.R ? "reversal" : t.outcome === "stop" && t.bars <= 3 ? "quickStop" : flags.breakout && t.outcome === "stop" ? "falseBreakout" : (t.outcome === "eod" || t.outcome === "time") && dir * (t.exitF - t.F0) >= 0 ? "decay" : t.outcome === "eod" || t.outcome === "time" ? "wrongWay" : "stop";
        const h = how.get(k) ?? { n: 0, rs: 0 };
        h.n++;
        h.rs += t.net;
        how.set(k, h);
      }
    }
    const lossRate = total ? losers / total : 0;
    say(`### ${side === "CE" ? "CALL" : "PUT"} — ${total.toLocaleString("en-IN")} trades, ${losers.toLocaleString("en-IN")} lost (${Math.round(lossRate * 100)}%), net ₹${Math.round(allNet).toLocaleString("en-IN")}`);
    say();
    say("| How the losing trades lost | Share of losers | ₹ lost |\n|---|---:|---:|");
    for (const [k, h] of [...how.entries()].sort((a, b) => a[1].rs - b[1].rs)) say(`| ${HOW[k]} | ${Math.round((h.n / Math.max(1, losers)) * 1000) / 10}% | ${Math.round(h.rs).toLocaleString("en-IN")} |`);
    say();
    say("| Condition at entry | Share of trades | Loss rate with / without | ₹ a trade with / without |\n|---|---:|---:|---:|");
    const condRows: unknown[] = [];
    for (const [k, r] of [...cond.entries()].sort((a, b) => b[1].nWith - a[1].nWith)) {
      const nWo = total - r.nWith;
      const lossWo = losers - r.loss;
      const lrW = r.nWith ? r.loss / r.nWith : 0;
      const lrWo = nWo ? lossWo / nWo : 0;
      const perW = r.nWith ? r.netWith / r.nWith : 0;
      const perWo = nWo ? (allNet - r.netWith) / nWo : 0;
      say(`| ${COND[k]} | ${Math.round((r.nWith / Math.max(1, total)) * 1000) / 10}% | ${Math.round(lrW * 1000) / 10}% / ${Math.round(lrWo * 1000) / 10}% | ${Math.round(perW)} / ${Math.round(perWo)} |`);
      condRows.push([k, r.nWith, Math.round(lrW * 1000) / 10, Math.round(lrWo * 1000) / 10, Math.round(perW), Math.round(perWo)]);
    }
    say();
    say(`Not causes in this test: poor delta selection (always the ATM strike, delta ≈ 0.5), gamma swings (exits follow the futures price), poor liquidity (no MCX option order-book history). Stops checked: ${invalidStops} with no valid risk. Targets reached: ${Math.round((targets / Math.max(1, total)) * 1000) / 10}% of trades.`);
    say();
    autopsy[side] = { total, losers, lossRs: Math.round(lossRs), net: Math.round(allNet), how: [...how.entries()].map(([k, h]) => [k, h.n, Math.round(h.rs)]), cond: condRows, invalidStops, targetPct: Math.round((targets / Math.max(1, total)) * 1000) / 10 };
  }
  summary.autopsy = autopsy;
  log("autopsy done");

  // ---------- 6. look-ahead check ----------
  let checked = 0;
  let mismatches = 0;
  let indicatorMismatches = 0;
  const p0: StratParams = { stopAtr: 1.5, targetR: 2 };
  for (const tf of TFS) {
    const x = ctxs.get(tf)!;
    const htf = HIGHER[tf];
    const hb = htf === 1440 ? daily : tfBars(bars, htf);
    const hits: number[] = [];
    for (let i = 300; i < x.bars.length; i++) if (IDS.some((id) => STRATEGIES[id].fn(x, i, p0))) hits.push(i);
    const cuts = hits.length <= 10 ? hits : Array.from({ length: 10 }, (_, k) => hits[Math.floor(((k + 0.5) * hits.length) / 10)]);
    for (const cIdx of cuts) {
      const closeAt = x.bars[cIdx].t + tf * 60_000;
      const xt: StratCtx = buildCtx(x.bars.slice(0, cIdx + 1), tf, { bars: hb.filter((b) => b.t + htf * 60_000 <= closeAt), tf: htf });
      for (const id of IDS) {
        checked++;
        const a = STRATEGIES[id].fn(x, cIdx, p0);
        const b = STRATEGIES[id].fn(xt, cIdx, p0);
        if (JSON.stringify(a && [a.side, a.stop, a.target]) !== JSON.stringify(b && [b.side, b.stop, b.target])) mismatches++;
      }
      for (const f of ["ema20", "ema50", "ema200", "atr", "rsi", "adx", "vwap", "stLine", "dcHi", "dcLo", "htf", "volRank"] as const) {
        const u = x[f][cIdx];
        const w = xt[f][cIdx];
        if (!(Number.isNaN(u) && Number.isNaN(w)) && Math.abs(u - w) > 1e-9 * Math.max(1, Math.abs(u))) indicatorMismatches++;
      }
    }
  }
  say("## 5. Look-ahead check");
  say();
  say(`At 10 signal candles per timeframe the indicators and every strategy were recomputed from the candles up to that candle only (later candles cut off). Strategy calls compared: ${checked}; different: ${mismatches}. Indicator values compared: ${TFS.length * 10 * 12}; different: ${indicatorMismatches}.`);
  say();
  summary.lookAhead = { checked, mismatches, indicatorMismatches };

  // ---------- 6. forensic: search-size correction and selection walk-forward (LAB_FORENSIC=1) ----------
  if (FORENSIC) {
    const isLive = (c: Cell) => !!v0 && c.id === v0.id && c.tf === v0.tf && c.side === "CE" && c.v === "base";
    const trained = cells.filter((c) => c.p);
    say("## 6. Search-size correction and selection walk-forward");
    say();
    say("Max-t (White's reality check): the cells that passed training compete on daily net over the years they were judged on; a stationary bootstrap of de-meaned days (5-day blocks, 5,000 runs) gives the chance the best looks this good with no edge anywhere. Single p = the same test for one cell alone.");
    say();
    const mt: Record<string, unknown> = {};
    for (const [y0, y1] of [[2021, 2026], [2023, 2026]] as const) {
      const dayList = [...new Set(m.day.filter((_, i) => istYear(bars[i].t) >= y0 && istYear(bars[i].t) <= y1))].sort((a, b) => a - b);
      const mk = (cs: Cell[]): DayCell[] =>
        cs.map((c) => {
          const byDay = new Map<number, number>();
          for (const t of c.trades) {
            const y = istYear(t.openAt);
            if (y >= y0 && y <= y1) byDay.set(istDay(t.openAt), (byDay.get(istDay(t.openAt)) ?? 0) + t.net);
          }
          return { key: `${name(c.id)} ${tfl(c.tf)} ${c.side === "CE" ? "CALL" : "PUT"} ${c.v}`, approved: isLive(c) || c.verdict === "APPROVED", byDay };
        });
      const groups: [string, Cell[]][] = [["both sides", trained], ["CALL only", trained.filter((c) => c.side === "CE")], ["PUT only", trained.filter((c) => c.side === "PE")]];
      for (const [label, cs] of groups) {
        const rows = maxT(mk(cs), dayList);
        if (!rows.length) continue;
        const best = rows[0];
        const mine = rows.filter((r) => r.approved);
        say(`- ${y0}–${y1}, ${cs.length} cells (${label}): best ${best.key} t = ${best.t}, single p ${best.pSingle}, search-adjusted p **${best.pAdj}**.${mine.map((r) => ` Live / approved (${r.key}): t = ${r.t}, single p ${r.pSingle}, search-adjusted p **${r.pAdj}**.`).join("")} Cells with single p ≤ 0.05: ${rows.filter((r) => r.pSingle <= 0.05).length}.`);
        mt[`${y0}-${y1}|${label}`] = rows.slice(0, 8);
      }
    }
    say();
    const settings = GRID.map((p) => `${p.stopAtr}|${p.targetR}`);
    const sel: Record<string, unknown> = {};
    for (const side of SIDES) {
      const cellKeys: string[] = [];
      for (const id of IDS) for (const tf of TFS) for (const v of VARIANTS) cellKeys.push(`${id}|${tf}|${side}|${v}`);
      const agg = (cell: string, s: string, y: number) => {
        const [id, tf, sd, v] = cell.split("|");
        const [sa, tr] = s.split("|");
        return aggs.get(`${id}|${tf}|${sa}|${tr}|${sd}|${v}`)?.get(y);
      };
      const ys = selectionWalkForward(cellKeys, settings, agg, SPLIT.train[0], WF_FIRST, lastYear);
      const tot = (from: number) => {
        const x = ys.filter((r) => r.year >= from);
        const gp = x.reduce((a, r) => a + r.pickGp, 0);
        const gl = x.reduce((a, r) => a + r.pickGl, 0);
        return { n: x.reduce((a, r) => a + r.pickN, 0), net: x.reduce((a, r) => a + r.pickNet, 0), pf: gl > 0 ? Math.round((gp / gl) * 100) / 100 : null, all: x.reduce((a, r) => a + r.allNet, 0) };
      };
      say(`### Selection walk-forward — ${side === "CE" ? "CALL" : "PUT"} (chosen on earlier years only, traded the next year)`);
      say();
      say("| Year | Cells passing | Chosen (cell @ stop·target) | Its calls · net ₹ | All passing, net per cell ₹ |\n|---|---:|---|---|---:|");
      for (const r of ys) say(`| ${r.year} | ${r.passing} | ${r.pick ?? "NO TRADE"} | ${r.pickN} · ${r.pickNet} | ${r.allNet} |`);
      const a = tot(WF_FIRST);
      const b = tot(SPLIT.oos[0]);
      say(`| ${WF_FIRST}–${lastYear} | | | ${a.n} · ${a.net} (PF ${a.pf ?? "—"}) | ${a.all} |`);
      say(`| ${SPLIT.oos[0]}–${lastYear} | | | ${b.n} · ${b.net} (PF ${b.pf ?? "—"}) | ${b.all} |`);
      say();
      sel[side] = { years: ys, total: a, oos: b };
    }
    summary.forensic = { maxT: mt, selection: sel };
  }

  summary.cells = cells.map((c) => ({
    id: c.id,
    tf: c.tf,
    side: c.side,
    v: c.v,
    p: c.p,
    train: c.train && brief(c.train),
    val: c.val && brief(c.val),
    oos: c.oos && brief(c.oos),
    years: c.years.map(([y, n, net]) => [y, n, Math.round(net)]),
    trend: c.regimes && brief(c.regimes.trend),
    sideways: c.regimes && brief(c.regimes.sideways),
    wf: { n: c.wf.n, net: c.wf.net, pf: c.wf.pf === Infinity ? null : c.wf.pf, years: c.wf.years },
    stress: c.stress,
    lower5: c.lower5,
    p_: c.p_,
    pAdj: c.pAdj,
    verdict: c.verdict,
  }));
  // The machine-readable summary, in 16 KB lines (very long log lines can be cut): QJSON|part|of|text.
  const blob = JSON.stringify(summary);
  const parts = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < parts; k++) say(`QJSON|${k + 1}|${parts}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");

  // An independent re-simulation (written apart from sim.ts, same rules): entry at the next candle's open in
  // the same session, ATM Black-76 with the same volatility and trading clock, futures stop / target, stop to
  // cost at 1R, to +1R at lockR, exit 15 min before the close; spread both ways and MCX charges.
  function reSim(sigs: LabSignal[]) {
    const out: { openAt: number; closeAt: number; net: number }[] = [];
    let free = -Infinity;
    for (const s of [...sigs].sort((a, b) => a.at - b.at)) {
      if (s.at < free) continue;
      const e = firstAt(bars, s.at);
      if (e <= 0 || e >= bars.length || m.day[e] !== m.day[e - 1] || bars[e].t - s.at > 15 * 60_000) continue;
      if (bars[e].t > m.closeAt[e] - 3600_000 || m.eventBlock[e]) continue;
      const exp = expOf(bars[e].t);
      if (exp - bars[e].t < 86_400_000) continue;
      const vol = m.iv[e - 1];
      if (!Number.isFinite(vol)) continue;
      const call = s.side === "CE";
      const dir = call ? 1 : -1;
      const F0 = bars[e].o;
      const K = atmStrike(F0, SYM);
      const clock = tradingClock(m.closeAt[e], exp);
      const px = (F: number, j: number) => black76(F, K, clock(bars[j].t), vol, call);
      const P0 = px(F0, e);
      if (P0 < 10 * TICK[SYM]) continue;
      if (dir * (F0 - s.stop!) <= 0 || dir * (F0 - s.target!) >= 0) continue;
      const R = Math.abs(s.ref! - s.stop!);
      let be = false;
      let lock = false;
      let exitMid = NaN;
      let j = e;
      for (; j < bars.length; j++) {
        const b = bars[j];
        if (m.day[j] !== m.day[e]) {
          j -= 1;
          exitMid = px(bars[j].c, j);
          break;
        }
        if (b.t >= m.closeAt[j] - 15 * 60_000) {
          exitMid = px(b.o, j);
          break;
        }
        const cur = lock ? F0 + dir * R : be ? F0 : s.stop!;
        if (j > e && dir * (b.o - cur) <= 0) {
          exitMid = px(b.o, j);
          break;
        }
        if (dir * ((call ? b.l : b.h) - cur) <= 0) {
          exitMid = px(cur, j);
          break;
        }
        if (dir * ((call ? b.h : b.l) - s.target!) >= 0) {
          exitMid = px(s.target!, j);
          break;
        }
        if (!be && dir * ((call ? b.h : b.l) - (s.ref! + dir * R)) >= 0) be = true;
        if (s.lockR && !lock && dir * ((call ? b.h : b.l) - (s.ref! + dir * R * s.lockR)) >= 0) lock = true;
      }
      if (j >= bars.length) {
        j = bars.length - 1;
        exitMid = px(bars[j].c, j);
      }
      const buy = P0 + halfSpread(P0, SYM);
      const sell = Math.max(TICK[SYM], exitMid - halfSpread(exitMid, SYM));
      out.push({ openAt: bars[e].t, closeAt: bars[j].t + 5 * 60_000, net: Math.round((sell - buy) * LOT[SYM] - chargesRs(buy, sell, SYM)) });
      free = bars[j].t + 5 * 60_000;
    }
    return out;
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
