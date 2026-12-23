// Evidence for the reality-audit fixes (GitHub Actions; audit only; aggregates, no prices).
//   1  the live tracker's futures exits (strategy/futuresExit.ts) against the backtest, trade by trade,
//      and the live-equivalent result with the fixed tracker
//   2  the live daily trend from long daily history (strategy/dailyTrend.ts + live.higherBars) against
//      full history, at every 4-hour close a call could follow
//   3  calibrated suspension bounds for liveMonitor (bootstrap of the tested 2023-26 CALLs): the bounds,
//      the false-alarm rate and the detection power -- copied into validated.ts by hand
//   9  the backtest with the real MCX expiry rule (expiry.ts): a robustness check, nothing is re-chosen
//   LAB_MARKET (CRUDEOIL) · LAB_FROM / LAB_TO · LAB_SYNTH=1 (harness test only)

import type { Candle } from "../../frontend/src/types";
import { buildCtx } from "../../frontend/src/utils/strategy/context";
import { STRATEGIES } from "../../frontend/src/utils/strategy/strategies";
import { VALIDATED } from "../../frontend/src/utils/strategy/validated";
import { finishedBars, higherBars, minNetRr } from "../../frontend/src/utils/strategy/live";
import { MIN_DAILY_FOR_TREND } from "../../frontend/src/utils/strategy/dailyTrend";
import { futuresExit, type FuturesExitKind } from "../../frontend/src/utils/strategy/futuresExit";
import { optionLevels } from "../../frontend/src/utils/strategy/optionLevels";
import { netReward, roundTripRs } from "../../frontend/src/utils/strategy/costs";
import { resampleCandles } from "../../frontend/src/utils/candleResample";
import { simulate, type LabTrade } from "./sim";
import { metrics, istYear, type Metrics } from "./metrics";
import { dailyBars, toCandle } from "./existing";
import { configKey, configSignals, contexts } from "./candidates";
import { black76, expiryAfter, LOT, TICK, tradingClock, type Sym } from "./model";
import { daily, emaMomentum, fourHour, lowerBound, realizedIv, replay } from "./indep";
import { KNOWN, mcxExpiryDates, mcxOptionExpiryAfter } from "./expiry";
import { loadMarket } from "./load";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
const IST_MS = 5.5 * 3600_000;
const MIN = 60_000;
const DAY = 86_400_000;
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);
const LIVE = VALIDATED.find((c) => c.sym === "CRUDEOIL")!;
const P = { stopAtr: LIVE.stopAtr, targetR: LIVE.targetR };
const PERIODS: [string, number, number][] = [
  ["2017–20", 2017, 2020],
  ["2021–22", 2021, 2022],
  ["2023–26", 2023, 2026],
];
type Money = { net: number; gross: number; costs: number; openAt: number; closeAt: number };
const M = (x: Money[]) => metrics(x as unknown as LabTrade[]);
const r2 = (n: number) => Math.round(n * 100) / 100;
const rs = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
const pfTxt = (m: Metrics) => (!m.n || m.pf === null ? "—" : m.pf === 99 ? "∞" : String(m.pf));
const line = (m: Metrics) => (!m.n ? "0 calls" : `${m.n} calls · won ${m.winRate}% · PF ${pfTxt(m)} · ${rs(m.expectancy ?? 0)}/call · net ${rs(m.net)} · max DD ${rs(m.maxDD)}`);
const inYears = <T extends { openAt: number }>(t: T[], y0: number, y1: number) => t.filter((x) => istYear(x.openAt) >= y0 && istYear(x.openAt) <= y1);
const pct = (k: number, n: number) => `${n ? Math.round((k / n) * 1000) / 10 : 0}%`;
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

async function main() {
  log(`loading ${SYM}`);
  const { bars, ts, m, from } = await loadMarket(SYM, FROM, TO, SYNTH, log);
  const ctxs = contexts(bars, dailyBars(bars));
  const x240 = ctxs.get(240)!;
  const ends = x240.bars.map((b) => b.t + 240 * MIN);
  const sigs = configSignals(x240, { key: configKey(LIVE.id, LIVE.tf, P), id: LIVE.id, tf: LIVE.tf, p: P }, from).filter((s) => s.side === "CE");
  const ce = simulate(m, sigs);
  const sigAt = new Map(sigs.map((s) => [s.at, s]));
  const dayEndOf = (e: number) => {
    let j = e;
    while (j + 1 < bars.length && m.day[j + 1] === m.day[e]) j++;
    return j;
  };
  const out: Record<string, unknown> = { sym: SYM, synthetic: SYNTH, to: TO };
  say(`# Fix evidence — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}`);
  say();

  // ================= 1. the futures tracker against the backtest =================
  const want = (o: LabTrade["outcome"]): FuturesExitKind => (o === "eod" ? "time" : (o as FuturesExitKind));
  let same = 0;
  const diffs: string[] = [];
  for (const t of ce) {
    const s = sigAt.get(t.sigAt!)!;
    const e = lowerBound(ts, t.openAt);
    const j = lowerBound(ts, t.closeAt - 5 * MIN);
    const st = futuresExit({ side: "CE", entryU: t.F0, stopU: s.stop!, oneRU: s.ref! + t.R!, targetU: s.target!, openedAt: t.openAt }, bars.slice(e, dayEndOf(e) + 1), m.closeAt[e], m.closeAt[e] + 3600_000);
    const ok = st.exit !== null && st.exit.kind === want(t.outcome) && (st.exit.kind === "time" || st.exit.at === bars[j].t);
    if (ok) same++;
    else diffs.push(`${new Date(t.openAt + IST_MS).toISOString().slice(0, 16)} backtest ${t.outcome} vs tracker ${st.exit?.kind ?? "open"}`);
  }
  say("## 1. The live tracker's futures exits against the backtest");
  say();
  say(`Same entries, exits worked out by the live tracker's function: **${same} of ${ce.length}** CALL trades end the same way on the same candle as the backtest.${diffs.length ? ` Different: ${diffs.slice(0, 20).join("; ")}` : ""}`);
  // The live-equivalent: live checks at the server's 5- and 10-minute ticks, entry there, tracked by the futures
  // rules, exit premium at the first tracker check after the rule fired, live P&L as liveMonitor books it.
  const need = minNetRr(LIVE);
  const liveTr: Money[] = [];
  const kinds = new Map<string, number>();
  let busy = -Infinity;
  for (const t of ce) {
    if (t.sigAt! < busy) continue;
    const s = sigAt.get(t.sigAt!)!;
    const e0 = lowerBound(ts, t.sigAt!);
    const sigma = m.iv[e0 - 1];
    const exp = expiryAfter(bars[e0].t, SYM);
    const atr4 = x240.atr[lowerBound(ends, s.at)];
    for (const k of [1, 2]) {
      const j0 = e0 + k;
      if (j0 >= bars.length || m.day[j0] !== m.day[e0]) break;
      const F = bars[j0 - 1].c;
      if (!(F - s.ref! <= 0.3 * atr4 && F - s.stop! > 0)) continue;
      const K = Math.round(F / 50) * 50;
      const clock = tradingClock(m.closeAt[j0], exp);
      const T = clock(bars[j0].t);
      const P0 = r2(black76(F, K, T, sigma, true));
      const R = t.R!;
      const ol = optionLevels({ side: "CE", strike: K, ivPct: sigma * 100, T, Fopt: F, Ffut: F, minutesToExit: (m.closeAt[j0] - 15 * MIN - bars[j0].t) / MIN, levels: { stop: s.stop!, t1: s.ref! + R, t2: s.ref! + ((1 + P.targetR) / 2) * R, t3: s.target! }, tick: TICK[SYM] });
      const rw = ol ? netReward(SYM, P0, ol.stop.base, ol.t3.base) : null;
      if (!rw || rw.rr < need) continue;
      const end = dayEndOf(j0);
      const cut = m.closeAt[j0] - 15 * MIN;
      const st = futuresExit({ side: "CE", entryU: F, stopU: s.stop!, oneRU: r2(s.ref! + R), targetU: s.target!, openedAt: bars[j0].t }, bars.slice(j0, end + 1), m.closeAt[j0], m.closeAt[j0] + 3600_000);
      const kind = st.exit!.kind;
      let at: number;
      let px: number;
      if (kind === "time") {
        let jc = j0;
        while (jc < end && bars[jc].t < cut) jc++;
        [px, at] = bars[jc].t >= cut ? [bars[jc].o, bars[jc].t] : [bars[jc].c, bars[jc].t + 5 * MIN];
      } else {
        const jr = lowerBound(ts, st.exit!.at);
        [px, at] = [bars[jr].c, bars[jr].t + 5 * MIN];
      }
      const Px = r2(black76(px, K, clock(at), sigma, true));
      const costs = roundTripRs(P0, Px, SYM);
      const gross = Math.round((Px - P0) * LOT[SYM]);
      liveTr.push({ net: gross - costs, gross, costs, openAt: bars[j0].t, closeAt: at });
      kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
      busy = at;
      break;
    }
  }
  say(`- **Live-equivalent with the fixed tracker** (live checks, entry at the server's check, futures exits, exit premium at the first check after the rule): ${[...kinds.entries()].map(([k, v]) => `${k} ${v}`).join(" · ")}.`);
  for (const [n, y0, y1] of PERIODS) say(`  - ${n}: fixed live tracker ${line(M(inYears(liveTr, y0, y1)))} | backtest ${line(metrics(inYears(ce, y0, y1)))}`);
  say();
  out.tracker = { same, of: ce.length, diffs, live: PERIODS.map(([n, y0, y1]) => ({ period: n, m: M(inYears(liveTr, y0, y1)) })), kinds: [...kinds.entries()] };
  log("1 done");

  // ================= 2. the live daily trend =================
  {
    const c5all = bars.map(toCandle);
    const c30all = resampleCandles(c5all, 30);
    const t30 = c30all.map((c) => Date.parse(c.date));
    const dayC: Candle[] = dailyBars(bars).map((b) => ({ date: new Date(Math.floor((b.t + IST_MS) / DAY) * DAY - IST_MS).toISOString(), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v }));
    const dayT = dayC.map((c) => Date.parse(c.date));
    type V = { agree: number; missed: number; extra: number; flips: number; htfDiff: number; short: number; missedAt: string[] };
    const mk = (): V => ({ agree: 0, missed: 0, extra: 0, flips: 0, htfDiff: 0, short: 0, missedAt: [] });
    const v: Record<"old" | "new" | "typ" | "min", V> = { old: mk(), new: mk(), typ: mk(), min: mk() };
    let checked = 0;
    for (let i = 0; i < x240.bars.length; i++) {
      const T = ends[i];
      if (T < from + 300 * DAY) continue;
      const k = lowerBound(ts, T);
      if (k <= 0 || k >= ts.length || m.day[k] !== m.day[k - 1] || ts[k] - T > 15 * MIN) continue;
      const now = T + 5 * MIN + 5_000;
      const c5 = c5all.slice(lowerBound(ts, now - 20 * DAY), lowerBound(ts, now));
      const c30 = c30all.slice(lowerBound(t30, now - 90 * DAY), lowerBound(t30, now));
      const lb = finishedBars(c5, c30, 240, now);
      const il = lb.length - 1;
      if (lb.length < 80 || lb[il].t !== x240.bars[i].t) continue;
      checked++;
      const a = STRATEGIES.ema_momentum.fn(x240, i, P);
      const upto = lowerBound(dayT, now);
      // The server's daily history covers one contract: about 105-125 sessions (MCX lists a contract ~6 months ahead).
      const last = (k: number) => dayC.slice(Math.max(0, upto - k - 1), upto);
      const variants: ["old" | "new" | "typ" | "min", ReturnType<typeof higherBars>][] = [
        ["old", higherBars({ c5, c30, now }, 240)],
        ["new", higherBars({ c5, c30, daily: dayC.slice(lowerBound(dayT, now - 270 * DAY), upto), now }, 240)],
        ["typ", higherBars({ c5, c30, daily: last(110), now }, 240)],
        ["min", higherBars({ c5, c30, daily: last(MIN_DAILY_FOR_TREND), now }, 240)],
      ];
      for (const [name, h] of variants) {
        const r = v[name];
        if (!h.bars) {
          r.short++;
          continue;
        }
        const xl = buildCtx(lb, 240, { bars: h.bars, tf: 1440 });
        if (xl.htf[il] !== x240.htf[i]) r.htfDiff++;
        const b = STRATEGIES.ema_momentum.fn(xl, il, P);
        if ((!a && !b) || (a && b && a.side === b.side)) r.agree++;
        else if (a && !b) {
          r.missed++;
          if (a.side === "CE") r.missedAt.push(new Date(T + IST_MS).toISOString().slice(0, 16));
        } else if (!a && b) r.extra++;
        else r.flips++;
      }
    }
    say("## 2. The live daily trend against full history (every 4-hour close a call could follow)");
    say();
    const row = (label: string, r: V) => say(`- ${label}: ${r.agree} of ${checked} agree; ${r.missed} signals missed, ${r.extra} extra, ${r.flips} side flips; daily trend different on ${r.htfDiff} (${pct(r.htfDiff, checked)}); no call for lack of history ${r.short}.${r.missedAt.length ? ` Missed CALLs: ${r.missedAt.slice(0, 15).join(", ")}` : ""}`);
    row("Before (90 days of 30-minute candles)", v.old);
    row("A full 270 days of daily candles (more than one contract can give)", v.new);
    row("110 daily candles (a typical nearest contract)", v.typ);
    row(`Shortest allowed (exactly ${MIN_DAILY_FOR_TREND} daily candles, right after a roll)`, v.min);
    say();
    out.dailyTrend = { checked, ...v };
    log("2 done");
  }

  // ================= 9. the real MCX expiry rule =================
  {
    const c4 = fourHour(bars);
    const { sigs: own } = emaMomentum(c4, daily(bars), from, P.stopAtr, P.targetR);
    const iv2 = realizedIv(bars, SYM);
    const cal = { ts, closeAt: m.closeAt, day: m.day, eventBlock: m.eventBlock };
    say("## 9. The backtest with the real MCX expiry rule (robustness only — nothing is re-chosen)");
    say();
    say(`Rule vs published dates: ${KNOWN.filter((k) => k.sym === SYM).map((k) => `${k.y}-${String(k.m).padStart(2, "0")} ${k.kind} ${k.d} → rule ${new Date(mcxExpiryDates(SYM, k.y, k.m)[k.kind]).getUTCDate()}`).join(" · ")}`);
    const rows: unknown[] = [];
    for (const side of ["CE", "PE"] as const) {
      const list = own.filter((s) => s.side === side);
      const base = replay(bars, cal, iv2, SYM, list);
      const rule = replay(bars, cal, iv2, SYM, list, { expiryFn: (ms) => mcxOptionExpiryAfter(ms, SYM) });
      for (const [n, y0, y1] of PERIODS) {
        const a = M(inYears(base, y0, y1));
        const b = M(inYears(rule, y0, y1));
        say(`- ${side === "CE" ? "CALL" : "PUT"} ${n}: approximate expiry ${line(a)} | real rule ${line(b)}`);
        rows.push([side, n, a.n, a.pf, a.net, b.n, b.pf, b.net]);
      }
    }
    say();
    out.expiry = rows;
    log("9 done");
  }

  // ================= 3. calibrated suspension bounds =================
  {
    const oos = inYears(ce, 2023, 2026).map((t) => t.net);
    const all = ce.map((t) => t.net);
    const mean = oos.reduce((s, x) => s + x, 0) / Math.max(1, oos.length);
    const GRID = Array.from({ length: 19 }, (_, k) => 20 + 10 * k);
    const N = 200;
    const B = 20_000;
    const paths = (d: number[], seed: number) => {
      const r = rng(seed);
      const S = new Float64Array(B * N);
      const D = new Float64Array(B * N);
      for (let p = 0; p < B; p++) {
        let eq = 0;
        let peak = 0;
        let dd = 0;
        for (let n = 0; n < N; n++) {
          eq += d[Math.floor(r() * d.length)];
          peak = Math.max(peak, eq);
          dd = Math.max(dd, peak - eq);
          S[p * N + n] = eq;
          D[p * N + n] = dd;
        }
      }
      return { S, D };
    };
    const fit = paths(oos, 101);
    const col = (A: Float64Array, n: number) => Float64Array.from({ length: B }, (_, p) => A[p * N + n - 1]).sort();
    const cols = GRID.map((n) => ({ s: col(fit.S, n), d: col(fit.D, n) }));
    const boundsFor = (q: number) => ({ minNet: cols.map((c) => c.s[Math.floor(q * B)]), maxDD: cols.map((c) => c.d[Math.min(B - 1, Math.ceil((1 - q) * B))]) });
    const at = (arr: number[], n: number) => {
      if (n >= GRID[GRID.length - 1]) return arr[arr.length - 1];
      const k = Math.floor((n - GRID[0]) / 10);
      const f = (n - GRID[k]) / 10;
      return arr[k] + f * (arr[k + 1] - arr[k]);
    };
    // The share of paths a rule suspends by each count (20, 50, 100, 200).
    const run = (b: { minNet: number[]; maxDD: number[] }, x: { S: Float64Array; D: Float64Array }) => {
      const hit = [0, 0, 0, 0];
      for (let p = 0; p < B; p++) {
        for (let n = 20; n <= N; n++) {
          if (x.S[p * N + n - 1] < at(b.minNet, n) || x.D[p * N + n - 1] > at(b.maxDD, n)) {
            [20, 50, 100, 200].forEach((lim, k) => {
              if (n <= lim) hit[k]++;
            });
            break;
          }
        }
      }
      return hit.map((h) => h / B);
    };
    const check = paths(oos, 202);
    let lo = 0.0001;
    let hi = 0.05;
    for (let k = 0; k < 18; k++) {
      const mid = (lo + hi) / 2;
      if (run(boundsFor(mid), fit)[3] <= 0.045) lo = mid;
      else hi = mid;
    }
    const raw = boundsFor(lo);
    // Rounded outward to ₹100 (a little more lenient), then judged on paths the calibration never saw.
    const bounds = { n: GRID, minNet: raw.minNet.map((x) => Math.floor(x / 100) * 100), maxDD: raw.maxDD.map((x) => Math.ceil(x / 100) * 100) };
    const fa = run(bounds, check);
    const others: [string, number[]][] = [
      ["all years 2017–26", all],
      ["2017–20 (thin edge)", inYears(ce, 2017, 2020).map((t) => t.net)],
      ["no edge (2023–26 shape, mean 0)", oos.map((x) => x - mean)],
      ["losing ₹500 a call", oos.map((x) => x - mean - 500)],
    ];
    say("## 3. Calibrated suspension bounds (for liveMonitor)");
    say();
    say(`Bootstrap of the ${oos.length} tested 2023–26 CALLs (mean ${rs(mean)}), ${B.toLocaleString("en-IN")} paths of ${N} calls; a pointwise tail of ${(lo * 100).toFixed(3)}% per checked count, set so a strategy exactly as good as its test is wrongly suspended within ${N} calls at most about 5% of the time (calibrated to 4.5%, then checked on fresh paths).`);
    say();
    say(`| Closed calls | ${GRID.join(" | ")} |\n|---|${GRID.map(() => "---:").join("|")}|\n| Suspend if live net below ₹ | ${bounds.minNet.join(" | ")} |\n| Suspend if drawdown above ₹ | ${bounds.maxDD.join(" | ")} |`);
    say();
    say("| If live calls behave like | Suspended by 20 | by 50 | by 100 | by 200 |\n|---|---:|---:|---:|---:|");
    say(`| 2023–26 as tested (false alarm) | ${fa.map((x) => pct(x, 1)).join(" | ")} |`);
    const power: unknown[] = [["as tested", fa]];
    others.forEach(([name, d], k) => {
      if (d.length < 10) return;
      const h = run(bounds, paths(d, 303 + k));
      say(`| ${name} | ${h.map((x) => pct(x, 1)).join(" | ")} |`);
      power.push([name, h]);
    });
    say();
    out.monitor = { ...bounds, falseAlarm: fa, power, q: lo };
    log("3 done");
  }

  const blob = JSON.stringify(out);
  const n = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < n; k++) say(`FJSON|${k + 1}|${n}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
