// Ai Happy Pro audit (GitHub Actions only; prints AGGREGATES only -- the logs
// are public). Same data, costs and replay rules as run.ts.
//   1. AUTOPSY: why the old engines' calls lost, per market and side (CE / PE).
//   2. ARENA: five strategy families on identical data -- chosen on 2017-2020,
//      checked on 2021-2022, then judged on 2023-2026 (never seen before).
//   3. VARIANTS: safety add-ons for the validated Crude strategy, each tested
//      on its original split (2017-21 / 2022-26) before any is adopted.
//   LAB_MARKET  CRUDEOIL | NATURALGAS   LAB_FROM / LAB_TO   LAB_SYNTH=1 (harness test only)

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { atrSeries } from "../../frontend/src/utils/strategy/series";
import { buildCtx, type StratCtx } from "../../frontend/src/utils/strategy/context";
import { regimeAt } from "../../frontend/src/utils/strategy/regime";
import { ARENA, type ArenaId } from "../../frontend/src/utils/strategy/arena";
import { STRATEGIES, type StratParams } from "../../frontend/src/utils/strategy/strategies";
import { VALIDATED } from "../../frontend/src/utils/strategy/validated";
import { mcxCloseMinutes } from "../../frontend/src/utils/mcxSession";
import type { Sym } from "./model";
import { simulate, type LabSignal, type LabTrade } from "./sim";
import { metrics, istYear, type Metrics } from "./metrics";
import { ai2020Signals, coinFlipSignals, dailyBars, liteDayRules, liteSignals, provenTierSignals, releaseTimes, tfBars, timeframeEngineSignals, toBar, tradeCardSignals } from "./existing";
import { buildMarket, istDay } from "./market";
import { contexts, GRID, holdMin, TFS } from "./candidates";
import { dukascopyStrict } from "./data";
import { synthBars } from "./synth";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
const IST_MS = 5.5 * 3600_000;
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);

function clean(raw: Bar[]): { bars: Bar[]; bad: Set<number> } {
  const bars = [...raw].sort((a, b) => a.t - b.t).filter((b, i, a) => i === 0 || b.t !== a[i - 1].t);
  const per = new Map<number, { n: number; flat: number; t: number }>();
  for (const b of bars) {
    const d = istDay(b.t);
    const x = per.get(d) ?? { n: 0, flat: 0, t: b.t };
    x.n++;
    if (b.h === b.l) x.flat++;
    per.set(d, x);
  }
  const bad = new Set<number>();
  for (const [d, x] of per) {
    const ist = new Date(x.t + IST_MS);
    const expected = (mcxCloseMinutes(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 540) / 5;
    if (x.n < 0.7 * expected || x.flat > 0.3 * x.n) bad.add(d);
  }
  return { bars, bad };
}

/** Index of the last candle that had closed by `t` (ends = close times, ascending), or -1. */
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
const firstAt = (bars: Bar[], t: number) => {
  let lo = 0;
  let hi = bars.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (bars[mid].t < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
};
const r1 = (n: number) => Math.round(n * 10) / 10;
const perCall = (t: LabTrade[]) => (t.length ? Math.round(t.reduce((s, x) => s + x.net, 0) / t.length) : null);
const share = (a: number, b: number) => (b ? r1((a / b) * 100) : null);

async function main() {
  log(`loading ${SYM} ${FROM}..${TO}${SYNTH ? " (SYNTHETIC)" : ""}`);
  const raw = SYNTH ? synthBars(SYM, FROM, Number(process.env.LAB_SYNTH_DAYS || 160)) : (await dukascopyStrict(SYM === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", FROM, TO, log)).map(toBar);
  const { bars, bad } = clean(raw);
  const releases = releaseTimes(SYM, bars[0].t, bars[bars.length - 1].t);
  const m = buildMarket(SYM, bars, releases);
  for (let i = 0; i < bars.length; i++) if (bad.has(m.day[i])) m.eventBlock[i] = 1;
  const daily = dailyBars(bars);
  const from = bars[0].t + 30 * 86_400_000;
  const summary: Record<string, unknown> = { sym: SYM, synthetic: SYNTH, candles: bars.length };
  say(`# Ai Happy Pro audit — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}`);
  say();
  say("Same data, costs and replay rules as the strategy audit: finished candles only, entry at the next candle's open, modelled option prices with trading-hours time decay, spread both ways and every MCX charge, no overnight holds. A win = money made after costs.");
  say();

  // ---- shared context for the autopsy and the variants ----
  const x15 = buildCtx(tfBars(bars, 15), 15);
  const e15 = x15.bars.map((b) => b.t + 15 * 60_000);
  const x60 = buildCtx(tfBars(bars, 60), 60, { bars: tfBars(bars, 240), tf: 240 });
  const e60 = x60.bars.map((b) => b.t + 60 * 60_000);
  const atr5 = atrSeries(bars, 14);
  // One option volatility per session (its first candle), ranked against the 120 sessions before.
  const dayIv = new Map<number, number>();
  for (let i = 0; i < bars.length; i++) if (!dayIv.has(m.day[i]) && Number.isFinite(m.iv[i])) dayIv.set(m.day[i], m.iv[i]);
  const ivDays = [...dayIv.keys()].sort((a, b) => a - b);
  const ivRank = new Map<number, number>();
  ivDays.forEach((d, k) => {
    if (k < 60) return;
    const past = ivDays.slice(Math.max(0, k - 120), k).map((q) => dayIv.get(q)!);
    ivRank.set(d, past.filter((v) => v < dayIv.get(d)!).length / past.length);
  });
  const dayEndIdx = new Map<number, number>();
  for (let i = 0; i < bars.length; i++) dayEndIdx.set(m.day[i], i);

  // ======================= 1. AUTOPSY =======================
  const engines: { name: string; sig: LabSignal[]; post?: (t: LabTrade[]) => LabTrade[] }[] = [];
  for (const tf of TFS) engines.push({ name: `TF engine ${tf}m`, sig: timeframeEngineSignals(bars, tf, daily, from) });
  log("timeframe engine replayed");
  engines.push({ name: "Trade Card", sig: tradeCardSignals(bars, releases, from) });
  engines.push({ name: "Proven 30-min tier", sig: provenTierSignals(bars, from) });
  engines.push({ name: "Ai Lite", sig: liteSignals(bars, SYM, from), post: liteDayRules });
  engines.push({ name: "Ai20-20 (approx.)", sig: ai2020Signals(bars, SYM, from) });
  engines.push({ name: "Coin flip (baseline)", sig: coinFlipSignals(bars, from) });
  log("all old engines replayed");

  interface Tagged extends LabTrade {
    ext: number | null;
    regime: string | null;
    ivr: number | null;
    hour: number;
    repeat: boolean;
    quickStop: boolean;
    thenOurWay: boolean;
    rightByClose: boolean;
  }
  const tagAll = (trades: LabTrade[]): Tagged[] => {
    const sorted = [...trades].sort((a, b) => a.openAt - b.openAt);
    return sorted.map((t, k) => {
      const dir = t.side === "CE" ? 1 : -1;
      const k15 = lastClosed(e15, t.openAt);
      const a15 = k15 >= 0 ? x15.atr[k15] : NaN;
      const ext = k15 >= 0 && Number.isFinite(a15) && a15 > 0 && Number.isFinite(x15.ema20[k15]) ? (dir * (t.F0 - x15.ema20[k15])) / a15 : null;
      const k60 = lastClosed(e60, t.openAt);
      const reg = k60 >= 0 ? regimeAt(x60, k60) : null;
      const prev = sorted[k - 1];
      const repeat = !!prev && prev.side === t.side && prev.outcome === "stop" && t.openAt - prev.closeAt <= 60 * 60_000;
      let thenOurWay = false;
      if ((t.outcome === "stop" || t.net < 0) && Number.isFinite(a15)) {
        const j0 = firstAt(bars, t.closeAt);
        const end = dayEndIdx.get(istDay(t.openAt)) ?? j0;
        for (let j = j0; j <= end && j < bars.length; j++) {
          if (dir * ((dir > 0 ? bars[j].h : bars[j].l) - t.F0) >= a15) {
            thenOurWay = true;
            break;
          }
        }
      }
      return {
        ...t,
        ext,
        regime: reg?.trend ?? null,
        ivr: ivRank.get(istDay(t.openAt)) ?? null,
        hour: new Date(t.openAt + IST_MS).getUTCHours(),
        repeat,
        quickStop: t.outcome === "stop" && t.bars <= 3,
        thenOurWay,
        rightByClose: dir * (t.dayF - t.F0) > 0,
      };
    });
  };

  const autopsyOf = (t: Tagged[]) => {
    const n = t.length;
    const mm = metrics(t);
    const lost = t.filter((x) => x.net <= 0);
    const stopped = t.filter((x) => x.outcome === "stop" || (x.net < 0 && x.outcome !== "eod" && x.outcome !== "time"));
    const late = t.filter((x) => x.ext !== null && x.ext >= 1.5);
    const sideways = t.filter((x) => x.regime === "sideways");
    const trending = t.filter((x) => x.regime === "strong_bull" || x.regime === "strong_bear");
    const hiIv = t.filter((x) => x.ivr !== null && x.ivr >= 0.8);
    const reps = t.filter((x) => x.repeat);
    return {
      n,
      win: mm.winRate,
      net: mm.net,
      perCall: mm.expectancy,
      beforePerCall: n ? Math.round(mm.beforeCosts / n) : null,
      costsPerCall: n ? Math.round(mm.costs / n) : null,
      pf: mm.pf,
      rightByClose: share(t.filter((x) => x.rightByClose).length, n),
      lostThoughRight: share(lost.filter((x) => x.rightByClose).length, lost.length),
      quickStop: share(t.filter((x) => x.quickStop).length, n),
      thenOurWay: share(stopped.filter((x) => x.thenOurWay).length, stopped.length),
      late: { share: share(late.length, n), perCall: perCall(late), others: perCall(t.filter((x) => !(x.ext !== null && x.ext >= 1.5))) },
      sideways: { share: share(sideways.length, n), perCall: perCall(sideways), trending: perCall(trending) },
      hiIv: { share: share(hiIv.length, n), perCall: perCall(hiIv), others: perCall(t.filter((x) => !(x.ivr !== null && x.ivr >= 0.8))) },
      repeats: { share: share(reps.length, n), perCall: perCall(reps), others: perCall(t.filter((x) => !x.repeat)) },
      exits: Object.fromEntries(["stop", "eod", "breakeven", "after_t1", "t3", "target", "time"].map((o) => [o, share(t.filter((x) => x.outcome === o).length, n)])),
    };
  };

  const auto: Record<string, Record<string, ReturnType<typeof autopsyOf>>> = {};
  const pooled: Record<string, Tagged[]> = { CE: [], PE: [] };
  const byHour: Record<string, Tagged[]> = {};
  for (const e of engines) {
    const tr = tagAll((e.post ?? ((x: LabTrade[]) => x))(simulate(m, e.sig)));
    auto[e.name] = { CE: autopsyOf(tr.filter((x) => x.side === "CE")), PE: autopsyOf(tr.filter((x) => x.side === "PE")) };
    if (!e.name.startsWith("Coin")) {
      for (const x of tr) {
        pooled[x.side].push(x);
        const h = `${x.side} ${String(x.hour).padStart(2, "0")}:00`;
        (byHour[h] ??= []).push(x);
      }
    }
  }
  log("autopsy computed");
  say("## 1. CALL / PUT autopsy of the old engines");
  say();
  for (const side of ["CE", "PE"] as const) {
    say(`### ${side === "CE" ? "CALL (CE)" : "PUT (PE)"} — ${SYM}`);
    say();
    say("| Engine | Calls | Win % | ₹/call | Before costs ₹/call | Costs ₹/call | Right by close % | Losers that were right % | Stopped ≤15 min % | Stopped, then went our way % | Late entries % (₹/call vs rest) | Sideways % (₹/call vs strong trend) | High IV % (₹/call vs rest) | Repeat after stop % (₹/call vs rest) |");
    say("|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|---|---|");
    for (const [name, a] of Object.entries(auto)) {
      const s = a[side];
      say(`| ${name} | ${s.n} | ${s.win ?? "—"} | ${s.perCall ?? "—"} | ${s.beforePerCall ?? "—"} | ${s.costsPerCall ?? "—"} | ${s.rightByClose ?? "—"} | ${s.lostThoughRight ?? "—"} | ${s.quickStop ?? "—"} | ${s.thenOurWay ?? "—"} | ${s.late.share ?? "—"} (${s.late.perCall ?? "—"} vs ${s.late.others ?? "—"}) | ${s.sideways.share ?? "—"} (${s.sideways.perCall ?? "—"} vs ${s.sideways.trending ?? "—"}) | ${s.hiIv.share ?? "—"} (${s.hiIv.perCall ?? "—"} vs ${s.hiIv.others ?? "—"}) | ${s.repeats.share ?? "—"} (${s.repeats.perCall ?? "—"} vs ${s.repeats.others ?? "—"}) |`);
    }
    say();
  }
  const pooledAuto = { CE: autopsyOf(pooled.CE), PE: autopsyOf(pooled.PE) };
  const hourRows = Object.entries(byHour)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, t]) => ({ k, n: t.length, perCall: perCall(t), win: metrics(t).winRate }));
  say("### All old engines together (coin flip left out)");
  say();
  say(`CE: ${JSON.stringify(pooledAuto.CE)}`);
  say();
  say(`PE: ${JSON.stringify(pooledAuto.PE)}`);
  say();
  say("| Side · entry hour IST | Calls | Win % | ₹/call |\n|---|---:|---:|---:|");
  for (const h of hourRows) say(`| ${h.k} | ${h.n} | ${h.win ?? "—"} | ${h.perCall ?? "—"} |`);
  say();
  summary.autopsy = auto;
  summary.pooled = pooledAuto;
  summary.byHour = hourRows;

  // ======================= 2. ARENA =======================
  const ctxs = contexts(bars, daily);
  const SPLIT = { train: [2017, 2020], val: [2021, 2022], oos: [2023, 2026] } as const;
  const inYears = (t: LabTrade[], [a, b]: readonly [number, number]) => t.filter((x) => istYear(x.openAt) >= a && istYear(x.openAt) <= b);
  const signalsOf = (x: StratCtx, fn: (x: StratCtx, i: number, p: StratParams) => ReturnType<(typeof ARENA)[ArenaId]["fn"]>, tf: number, p: StratParams, tag: string): LabSignal[] => {
    const out: LabSignal[] = [];
    for (let i = 1; i < x.bars.length; i++) {
      const at = x.bars[i].t + tf * 60_000;
      if (at < from) continue;
      const s = fn(x, i, p);
      if (s) out.push({ at, side: s.side, tag, tf, ref: s.ref, stop: s.stop, target: s.target, breakevenR: 1, maxHoldMin: holdMin(tf), volRank: x.volRank[i] });
    }
    return out;
  };
  const full = (mm: Metrics) => ({ n: mm.n, wins: mm.wins, losses: mm.losses, win: mm.winRate, net: mm.net, pf: mm.pf, avgWin: mm.avgWin, avgLoss: mm.avgLoss, exp: mm.expectancy, dd: mm.maxDD, streak: mm.maxLossStreak });
  const arena: Record<string, unknown>[] = [];
  say("## 2. Strategy arena — chosen on 2017–2020, checked on 2021–2022, judged on 2023–2026");
  say();
  say("| Strategy | Chosen on 2017–20 (TF · stop ATR · target R) | Train calls · win % · net ₹ · PF | Validation calls · win % · net ₹ · PF | Out-of-sample calls · win % · net ₹ · PF | OOS avg win / avg loss / ₹ a call | OOS max DD · loss streak | OOS CE net (PF) | OOS PE net (PF) | OOS at 2× spread | Approved |");
  say("|---|---|---|---|---|---|---|---|---|---|---|");
  for (const id of Object.keys(ARENA) as ArenaId[]) {
    let best: { tf: number; p: StratParams; tr: LabTrade[]; sig: LabSignal[]; train: Metrics } | null = null;
    for (const tf of TFS) {
      const x = ctxs.get(tf)!;
      for (const p of GRID) {
        const sig = signalsOf(x, ARENA[id].fn, tf, p, id);
        const tr = simulate(m, sig);
        const train = metrics(inYears(tr, SPLIT.train));
        const score = (q: Metrics) => (q.n >= 40 ? q.net : -1e12 + q.n);
        if (!best || score(train) > score(best.train) || (score(train) === score(best.train) && (train.pf ?? 0) > (best.train.pf ?? 0))) best = { tf, p, tr, sig, train };
      }
    }
    const b = best!;
    const val = metrics(inYears(b.tr, SPLIT.val));
    const oosT = inYears(b.tr, SPLIT.oos);
    const oos = metrics(oosT);
    const x2 = metrics(inYears(simulate(m, b.sig, { spreadMult: 2 }), SPLIT.oos));
    const ce = metrics(oosT.filter((t) => t.side === "CE"));
    const pe = metrics(oosT.filter((t) => t.side === "PE"));
    const okVal = val.n >= 20 && val.net > 0 && (val.pf ?? 0) >= 1.1;
    const okOos = oos.n >= 30 && oos.net > 0 && (oos.pf ?? 0) >= 1.1 && x2.net > 0;
    const verdict = okVal && okOos ? "YES" : !okVal ? "no — failed validation" : "no — failed out-of-sample";
    say(`| ${ARENA[id].name} | ${b.tf}m · ${b.p.stopAtr} · ${b.p.targetR} | ${b.train.n} · ${b.train.winRate ?? "—"} · ${b.train.net} · ${b.train.pf ?? "—"} | ${val.n} · ${val.winRate ?? "—"} · ${val.net} · ${val.pf ?? "—"} | ${oos.n} · ${oos.winRate ?? "—"} · ${oos.net} · ${oos.pf ?? "—"} | ${oos.avgWin ?? "—"} / ${oos.avgLoss ?? "—"} / ${oos.expectancy ?? "—"} | ${oos.maxDD} · ${oos.maxLossStreak} | ${ce.net} (${ce.pf ?? "—"}) | ${pe.net} (${pe.pf ?? "—"}) | ${x2.net} | ${verdict} |`);
    arena.push({ id, name: ARENA[id].name, tf: b.tf, stopAtr: b.p.stopAtr, targetR: b.p.targetR, train: full(b.train), val: full(val), oos: full(oos), oosCE: full(ce), oosPE: full(pe), oosX2: full(x2), approved: okVal && okOos, verdict });
  }
  say();
  summary.arena = arena;
  log("arena done");

  // ======================= 3. VARIANTS of the validated strategy =======================
  const v = VALIDATED[0];
  const x = ctxs.get(v.tf)!;
  const baseSig = signalsOf(x, STRATEGIES[v.id].fn, v.tf, { stopAtr: v.stopAtr, targetR: v.targetR }, "validated");
  const regimeGate = baseSig.filter((s) => {
    const k = lastClosed(e60, s.at);
    return !(k >= 0 && regimeAt(x60, k)?.trend === "sideways");
  });
  const t2Lock = baseSig.map((s) => ({ ...s, lockR: 2 }));
  const shock = baseSig.filter((s) => {
    const e = firstAt(bars, s.at);
    for (let k = Math.max(0, e - 3); k < e; k++) if (Number.isFinite(atr5[k]) && bars[k].h - bars[k].l > 4 * atr5[k]) return false;
    return true;
  });
  const variants: Record<string, unknown>[] = [];
  say(`## 3. Safety add-ons tested on the validated strategy (${STRATEGIES[v.id].name} ${v.tf}m · stop ${v.stopAtr} ATR · target ${v.targetR}R), 2017–21 vs 2022–26`);
  say();
  say("| Variant | Calls 2017–21 | Net ₹ 2017–21 | PF | Calls 2022–26 | Win % | Net ₹ 2022–26 | PF | Max DD | 2022–26 at 2× spread |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (const [name, sig] of [["As validated", baseSig], ["+ skip when the 1h regime is sideways", regimeGate], ["+ T2 (2R) moves the stop to +1R", t2Lock], ["+ skip after a volatility shock (5-min range > 4 ATR)", shock]] as const) {
    const tr = simulate(m, sig as LabSignal[]);
    const is = metrics(tr.filter((t) => istYear(t.openAt) < 2022));
    const oos = metrics(tr.filter((t) => istYear(t.openAt) >= 2022));
    const x2 = metrics(simulate(m, sig as LabSignal[], { spreadMult: 2 }).filter((t) => istYear(t.openAt) >= 2022));
    say(`| ${name} | ${is.n} | ${is.net} | ${is.pf ?? "—"} | ${oos.n} | ${oos.winRate ?? "—"} | ${oos.net} | ${oos.pf ?? "—"} | ${oos.maxDD} | ${x2.net} |`);
    variants.push({ name, is: full(is), oos: full(oos), x2: x2.net });
  }
  say();
  summary.variants = variants;
  say(`<!-- PRO_JSON ${JSON.stringify(summary)} -->`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
