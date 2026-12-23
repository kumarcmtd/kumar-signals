// Independent reality audit of the live Ai Happy strategy (GitHub Actions only; audit-only -- the app never
// imports this). Prints aggregates and per-trade classifications WITHOUT prices (the logs are public).
//   A  the live setting reproduced with the shared harness, CALL and PUT apart, per period, twice
//   B  an independent re-implementation (indep.ts) compared candle by candle, signal by signal, trade by trade
//   C  live-window replay: the LIVE code on the windows the server holds (20 days of 5-min + 90 days of 30-min)
//   D  where the profit came from: years, best trades, regimes, signal hour, volatility
//   E  every losing CALL, classified
//   F  the live gates on the tested CALLs (reward after costs at Black-76 levels; price still near entry)
//   G  the LIVE tracker (premium levels, 5-minute checks, day end at the bell) on modelled premium paths
//   H  sensitivity: expiry, IV, spread, slippage, entry delay, exit time
//   I  the live suspension rules: false alarms and detection power, by bootstrap
//   J  random-timing test with 10,000 runs, and the size of the search
//   LAB_MARKET CRUDEOIL | NATURALGAS · LAB_FROM / LAB_TO · LAB_SYNTH=1 (harness test only)

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { buildCtx } from "../../frontend/src/utils/strategy/context";
import { regimeAt } from "../../frontend/src/utils/strategy/regime";
import { STRATEGIES } from "../../frontend/src/utils/strategy/strategies";
import { VALIDATED } from "../../frontend/src/utils/strategy/validated";
import { finishedBars, minNetRr } from "../../frontend/src/utils/strategy/live";
import { optionLevels } from "../../frontend/src/utils/strategy/optionLevels";
import { netReward, roundTripRs } from "../../frontend/src/utils/strategy/costs";
import { advanceOpenEntry, openNewEntry, type TradeLogEntry } from "../../frontend/src/utils/tradeLogCore";
import { resampleCandles } from "../../frontend/src/utils/candleResample";
import { mcxCloseMinutes } from "../../frontend/src/utils/mcxSession";
import { dukascopyStrict } from "./data";
import { simulate, type LabSignal, type LabTrade } from "./sim";
import { metrics, istYear, type Metrics } from "./metrics";
import { dailyBars, releaseTimes, toBar, toCandle } from "./existing";
import { buildMarket, istDay } from "./market";
import { configKey, configSignals, contexts } from "./candidates";
import { synthBars } from "./synth";
import { black76, LOT, TICK, tradingClock, type Sym } from "./model";
import { daily, emaMomentum, fourHour, lowerBound, realizedIv, replay, type Own, type ReplayOpt } from "./indep";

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
type Side = "CE" | "PE";
const PERIODS: [string, number, number][] = [
  ["2017–20", 2017, 2020],
  ["2021–22", 2021, 2022],
  ["2023–26", 2023, 2026],
];
const LIVE = VALIDATED.find((c) => c.sym === "CRUDEOIL")!;
const P = { stopAtr: LIVE.stopAtr, targetR: LIVE.targetR };
const r2 = (n: number) => Math.round(n * 100) / 100;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : 0);
const rs = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;
type Money = { net: number; gross: number; costs: number; openAt: number; closeAt: number };
const M = (x: Money[]) => metrics(x as unknown as LabTrade[]);
const pfTxt = (m: Metrics) => (!m.n || m.pf === null ? "—" : m.pf === 99 ? "∞" : String(m.pf));
const line = (m: Metrics) => (!m.n ? "0 calls" : `${m.n} calls · won ${m.winRate}% · PF ${pfTxt(m)} · ${rs(m.expectancy ?? 0)}/call · net ${rs(m.net)} · max DD ${rs(m.maxDD)} · worst run ${m.maxLossStreak}`);
const inYears = <T extends { openAt: number }>(t: T[], y0: number, y1: number) => t.filter((x) => istYear(x.openAt) >= y0 && istYear(x.openAt) <= y1);
const periodOf = (ms: number) => PERIODS.find(([, y0, y1]) => istYear(ms) >= y0 && istYear(ms) <= y1)?.[0] ?? "—";
const hhmm = (ms: number) => new Date(ms + IST_MS).toISOString().slice(11, 16);
const ymd = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 10);
const median = (x: number[]) => x[Math.floor(x.length / 2)] ?? 0;
const q = (x: number[], f: number) => x[Math.min(x.length - 1, Math.floor(x.length * f))] ?? 0;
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

/** As quant.ts: sorted, one candle per time; incomplete or mostly flat sessions take no new trades. */
function clean(raw: Bar[]) {
  const bars = [...raw].sort((a, b) => a.t - b.t).filter((b, i, a) => i === 0 || b.t !== a[i - 1].t);
  const per = new Map<number, { n: number; flat: number; t: number }>();
  for (const b of bars) {
    const x = per.get(istDay(b.t)) ?? { n: 0, flat: 0, t: b.t };
    x.n++;
    if (b.h === b.l) x.flat++;
    per.set(istDay(b.t), x);
  }
  const bad = new Set<number>();
  for (const [d, x] of per) {
    const ist = new Date(x.t + IST_MS);
    const expected = (mcxCloseMinutes(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 540) / 5;
    if (x.n < 0.7 * expected || x.flat > 0.3 * x.n) bad.add(d);
  }
  return { bars, bad };
}

async function main() {
  log(`loading ${SYM} ${FROM}..${TO}`);
  const raw = SYNTH ? synthBars(SYM, FROM, Number(process.env.LAB_SYNTH_DAYS || 160)) : (await dukascopyStrict(SYM === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", FROM, TO, log)).map(toBar);
  const { bars, bad } = clean(raw);
  const releases = releaseTimes(SYM, bars[0].t, bars[bars.length - 1].t).sort((a, b) => a - b);
  const m = buildMarket(SYM, bars, releases);
  for (let i = 0; i < bars.length; i++) if (bad.has(m.day[i])) m.eventBlock[i] = 1;
  const ts = bars.map((b) => b.t);
  const from = bars[0].t + 30 * DAY;
  const ctxs = contexts(bars, dailyBars(bars));
  const x240 = ctxs.get(240)!;
  const x60 = ctxs.get(60)!;
  const e60 = x60.bars.map((b) => b.t + 60 * MIN);
  const reg60 = x60.bars.map((_, k) => regimeAt(x60, k)?.trend ?? null);
  const regimeAtT = (t: number) => reg60[lowerBound(e60, t + 1) - 1] ?? null;
  const dayIv = new Map<number, number>();
  for (let i = 0; i < bars.length; i++) if (!dayIv.has(m.day[i]) && Number.isFinite(m.iv[i])) dayIv.set(m.day[i], m.iv[i]);
  const ivDays = [...dayIv.keys()].sort((a, b) => a - b);
  const ivRank = new Map<number, number>();
  ivDays.forEach((d, k) => {
    if (k < 60) return;
    const past = ivDays.slice(Math.max(0, k - 120), k).map((x) => dayIv.get(x)!);
    ivRank.set(d, past.filter((x) => x < dayIv.get(d)!).length / past.length);
  });
  const out: Record<string, unknown> = { sym: SYM, synthetic: SYNTH, to: TO, candles: bars.length, live: { id: LIVE.id, tf: LIVE.tf, ...P, sides: LIVE.sides } };

  say(`# Reality audit — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}`);
  say();
  say(`Setting under audit: ${STRATEGIES[LIVE.id].name}, ${LIVE.tf / 60}-hour candles, stop ${P.stopAtr} ATR, target ${P.targetR}R, approved for Crude CALL only.${SYM === "NATURALGAS" ? " Natural Gas: the same rule, run for the record (it is NOT approved there)." : ""} ${bars.length.toLocaleString("en-IN")} five-minute candles to ${TO}. Option prices are MODELLED (Black-76); no MCX option history exists.`);
  say();

  // ================= A. reproduction with the shared harness =================
  const c0 = { key: configKey(LIVE.id, LIVE.tf, P), id: LIVE.id, tf: LIVE.tf, p: P };
  const sigs = configSignals(x240, c0, from);
  const ref: Record<Side, LabTrade[]> = { CE: simulate(m, sigs.filter((s) => s.side === "CE")), PE: simulate(m, sigs.filter((s) => s.side === "PE")) };
  const deterministic = (["CE", "PE"] as Side[]).every((side) => JSON.stringify(simulate(m, sigs.filter((s) => s.side === side))) === JSON.stringify(ref[side]));
  say("## A. Reproduction with the shared harness (CALL and PUT simulated separately)");
  say();
  const evidence = [LIVE.inSample, LIVE.validation!, LIVE.outOfSample];
  const repro: unknown[] = [];
  for (const side of ["CE", "PE"] as Side[]) {
    for (const [k, [name, y0, y1]] of PERIODS.entries()) {
      const mm = metrics(inYears(ref[side], y0, y1));
      const ev = evidence[k];
      const same = side === "CE" && SYM === "CRUDEOIL" ? mm.n === ev.calls && Math.abs(mm.net - ev.netRs) <= 2 && mm.pf === ev.pf : null;
      say(`- ${side === "CE" ? "CALL" : "PUT"} ${name}: ${line(mm)}${same === null ? "" : same ? " — **matches the recorded evidence**" : ` — **DIFFERS** from the record (${ev.calls} calls, PF ${ev.pf}, net ${rs(ev.netRs)})`}`);
      repro.push({ side, period: name, n: mm.n, win: mm.winRate, pf: mm.pf, exp: mm.expectancy, net: mm.net, dd: mm.maxDD, streak: mm.maxLossStreak, gross: mm.beforeCosts, costs: mm.costs, avgW: mm.avgWin, avgL: mm.avgLoss, matches: same });
    }
  }
  say(`- The same replay run twice: ${deterministic ? "identical (deterministic)" : "**DIFFERENT**"}`);
  say();
  out.reproduction = { rows: repro, deterministic };
  log("A done");

  // ================= B. independent re-implementation =================
  const c4 = fourHour(bars);
  const { sigs: ownSigs, s: S } = emaMomentum(c4, daily(bars), from, P.stopAtr, P.targetR);
  const iv2 = realizedIv(bars, SYM);
  const cal = { ts, closeAt: m.closeAt, day: m.day, eventBlock: m.eventBlock };
  const own: Record<Side, Own[]> = { CE: replay(bars, cal, iv2, SYM, ownSigs.filter((s) => s.side === "CE")), PE: replay(bars, cal, iv2, SYM, ownSigs.filter((s) => s.side === "PE")) };
  const sameBars = c4.length === x240.bars.length && c4.every((b, i) => b.t === x240.bars[i].t && b.o === x240.bars[i].o && b.h === x240.bars[i].h && b.l === x240.bars[i].l && b.c === x240.bars[i].c);
  let ivDiff = 0;
  for (let i = 0; i < bars.length; i++) if (Number.isFinite(m.iv[i]) !== Number.isFinite(iv2[i]) || (Number.isFinite(iv2[i]) && Math.abs(m.iv[i] - iv2[i]) > 1e-9)) ivDiff++;
  const sigKey = (at: number, side: string, stop: number, target: number) => `${at}|${side}|${stop}|${target}`;
  const hs = new Set(sigs.map((s) => sigKey(s.at, s.side, s.stop!, s.target!)));
  const os = new Set(ownSigs.map((s) => sigKey(s.at, s.side, s.stop, s.target)));
  const sigOnlyOwn = [...os].filter((k) => !hs.has(k)).length;
  const sigOnlyHarness = [...hs].filter((k) => !os.has(k)).length;
  say("## B. Independent re-implementation (own candles, indicators, rule, volatility, Black-76, clock, expiry, costs and replay)");
  say();
  say(`- 4-hour candles: ${sameBars ? `identical to the harness (${c4.length})` : `**DIFFERENT** (${c4.length} vs ${x240.bars.length})`}. Option volatility per candle: ${ivDiff ? `**${ivDiff} candles differ**` : "identical"}.`);
  say(`- Signals (time, side, stop, target): ${ownSigs.length} own vs ${sigs.length} harness — ${sigOnlyOwn} only in the independent code, ${sigOnlyHarness} only in the harness.`);
  const indep: unknown[] = [];
  for (const side of ["CE", "PE"] as Side[]) {
    const byOpen = new Map(ref[side].map((t) => [t.openAt, t]));
    let same = 0;
    let maxGap = 0;
    for (const t of own[side]) {
      const r = byOpen.get(t.openAt);
      if (r && r.closeAt === t.closeAt && r.outcome === t.outcome && Math.abs(r.net - t.net) <= 1) same++;
      if (r) maxGap = Math.max(maxGap, Math.abs(r.net - t.net));
    }
    const pm = PERIODS.map(([, y0, y1]) => M(inYears(own[side], y0, y1)));
    say(`- ${side === "CE" ? "CALL" : "PUT"}: ${own[side].length} trades vs ${ref[side].length} in the harness; **${same} identical** (entry, exit time, exit type, net within ₹1); largest net gap on a shared entry ${rs(maxGap)}. ${PERIODS.map(([n], k) => `${n}: ${pm[k].n} calls, PF ${pfTxt(pm[k])}, ${rs(pm[k].net)}`).join(" · ")}`);
    indep.push({ side, trades: own[side].length, harness: ref[side].length, identical: same, maxGap, periods: pm.map((x, k) => ({ period: PERIODS[k][0], n: x.n, pf: x.pf, net: x.net })) });
  }
  say();
  out.independent = { sameBars, ivDiff, signals: { own: ownSigs.length, harness: sigs.length, onlyOwn: sigOnlyOwn, onlyHarness: sigOnlyHarness }, sides: indep };
  log("B done");

  if (SYM !== "CRUDEOIL") return finish(out);

  // ================= C. live-window replay =================
  {
    const c5all = bars.map(toCandle);
    const c30all = resampleCandles(c5all, 30);
    const t30 = c30all.map((c) => Date.parse(c.date));
    const cnt = { checked: 0, agree: 0, short: 0, misaligned: 0, htfDiff: 0, flips: 0 };
    const missed: Record<Side, number> = { CE: 0, PE: 0 };
    const extra: Record<Side, number> = { CE: 0, PE: 0 };
    const both: Record<Side, number> = { CE: 0, PE: 0 };
    const missedCe: string[] = [];
    const extraCe: string[] = [];
    for (let i = 0; i < x240.bars.length; i++) {
      const T = x240.bars[i].t + 240 * MIN;
      if (T < from + 120 * DAY) continue;
      const k = lowerBound(ts, T);
      if (k <= 0 || k >= ts.length || m.day[k] !== m.day[k - 1] || ts[k] - T > 15 * MIN) continue; // only closes a call could follow
      const now = T + 5 * MIN + 5_000; // the first server tick that reads this candle
      const c5 = c5all.slice(lowerBound(ts, now - 20 * DAY), lowerBound(ts, now));
      const c30 = c30all.slice(lowerBound(t30, now - 90 * DAY), lowerBound(t30, now));
      const lb = finishedBars(c5, c30, 240, now);
      if (lb.length < 80) {
        cnt.short++;
        continue;
      }
      const il = lb.length - 1;
      if (lb[il].t !== x240.bars[i].t) {
        cnt.misaligned++;
        continue;
      }
      const xl = buildCtx(lb, 240, { bars: finishedBars(c5, c30, 1440, now), tf: 1440 });
      cnt.checked++;
      if (xl.htf[il] !== x240.htf[i]) cnt.htfDiff++;
      const a = STRATEGIES.ema_momentum.fn(x240, i, P);
      const b = STRATEGIES.ema_momentum.fn(xl, il, P);
      const tag = `${ymd(T)} ${hhmm(T)} (daily trend: full history ${x240.htf[i]}, live window ${xl.htf[il]})`;
      if (!a && !b) cnt.agree++;
      else if (a && b && a.side === b.side) {
        cnt.agree++;
        both[a.side]++;
      } else if (a && !b) {
        missed[a.side]++;
        if (a.side === "CE") missedCe.push(tag);
      } else if (!a && b) {
        extra[b.side]++;
        if (b.side === "CE") extraCe.push(tag);
      } else cnt.flips++;
    }
    say("## C. Live-window replay — the LIVE code on the data the server actually holds");
    say();
    say("At every 4-hour close a call could follow (after a warm-up), the live functions (finishedBars + buildCtx + the rule) were run on the last 20 days of 5-minute and 90 days of 30-minute candles, as the server loads them, 5 minutes after the close, and compared with the full-history backtest.");
    say();
    say(`- ${cnt.checked} closes compared; ${cnt.agree} agree (CALL on both: ${both.CE}, PUT on both: ${both.PE}).`);
    say(`- CALLs the backtest took that live would **miss**: ${missed.CE}; **extra** live CALLs the backtest never took: ${extra.CE}. PUT: ${missed.PE} missed, ${extra.PE} extra (PUT is not approved). Side flips: ${cnt.flips}.`);
    say(`- The daily-trend reading differs on ${cnt.htfDiff} of ${cnt.checked} closes (${pct(cnt.htfDiff, cnt.checked)}%).`);
    if (missedCe.length) say(`- Missed CALL signals: ${missedCe.slice(0, 40).join("; ")}${missedCe.length > 40 ? " …" : ""}`);
    if (extraCe.length) say(`- Extra CALL signals: ${extraCe.slice(0, 40).join("; ")}${extraCe.length > 40 ? " …" : ""}`);
    say(`- Skipped: ${cnt.misaligned} misaligned, ${cnt.short} with too little history.`);
    say();
    out.liveWindow = { ...cnt, missed, extra, both, missedCe, extraCe };
    log("C done");
  }

  // ================= D. where the CALL profit came from =================
  const ce = own.CE;
  const yr = [...new Set(ce.map((t) => istYear(t.openAt)))].sort().map((y) => {
    const t = ce.filter((x) => istYear(x.openAt) === y);
    return { y, n: t.length, net: t.reduce((s, x) => s + x.net, 0), won: t.filter((x) => x.net > 0).length };
  });
  const total = yr.reduce((s, x) => s + x.net, 0);
  const best = [...yr].sort((a, b) => b.net - a.net);
  const b0 = best[0] ?? { y: 0, n: 0, net: 0 };
  const b1 = best[1] ?? { y: 0, n: 0, net: 0 };
  const topTrades = [...ce].sort((a, b) => b.net - a.net);
  const sumTop = (k: number) => topTrades.slice(0, k).reduce((s, t) => s + t.net, 0);
  const bucket = (f: (t: Own) => string) => {
    const mp = new Map<string, Own[]>();
    for (const t of ce) mp.set(f(t), [...(mp.get(f(t)) ?? []), t]);
    return [...mp.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => ({ k, m: M(v) }));
  };
  const regName = (t: Own) => {
    const r = regimeAtT(t.at);
    return r === "sideways" ? "sideways" : r === "strong_bull" || r === "bull" ? "bull" : r === "strong_bear" || r === "bear" ? "bear" : "unknown";
  };
  const ivName = (t: Own) => {
    const v = ivRank.get(istDay(t.openAt));
    return v === undefined ? "unknown" : v >= 0.8 ? "high IV rank (top 20%)" : v <= 0.2 ? "low IV rank (bottom 20%)" : "normal IV rank";
  };
  const htfName = (t: Own) => (S.htfAt(t.at) > 0 ? "daily trend up" : S.htfAt(t.at) < 0 ? "daily trend down" : "daily trend flat");
  const groups: [string, { k: string; m: Metrics }[]][] = [
    ["1-hour regime at the signal", bucket((t) => `1h ${regName(t)}`)],
    ["Signal candle close (IST)", bucket((t) => `signal ${hhmm(t.at)}`)],
    ["Volatility", bucket(ivName)],
    ["Daily trend", bucket(htfName)],
    ["Half of year", bucket((t) => (new Date(t.openAt + IST_MS).getUTCMonth() < 6 ? "Jan–Jun" : "Jul–Dec"))],
  ];
  say("## D. Where the CALL profit came from (independent replay, all years)");
  say();
  say(`| Year | Calls | Won | Net ₹ |\n|---|---:|---:|---:|\n${yr.map((x) => `| ${x.y} | ${x.n} | ${x.n ? Math.round((x.won / x.n) * 100) : 0}% | ${Math.round(x.net).toLocaleString("en-IN")} |`).join("\n")}\n| All | ${ce.length} | ${pct(ce.filter((t) => t.net > 0).length, ce.length)}% | ${Math.round(total).toLocaleString("en-IN")} |`);
  say();
  say(`- Best year ${b0.y} = ${pct(b0.net, total)}% of the total; best two (${b0.y}, ${b1.y}) = ${pct(b0.net + b1.net, total)}%. Without those two years: ${rs(total - b0.net - b1.net)} from ${ce.length - b0.n - b1.n} calls.`);
  say(`- Best 5 calls = ${pct(sumTop(5), total)}% of the total net; best 10 = ${pct(sumTop(10), total)}%. Without the best 10 calls: ${rs(total - sumTop(10))}.`);
  for (const [title, rows] of groups) say(`- ${title}: ${rows.map((r) => `${r.k} ${r.m.n} calls PF ${pfTxt(r.m)} ${rs(r.m.net)}`).join(" · ")}`);
  say();
  out.concentration = { years: yr, total, best: [b0.y, b1.y], withoutBestTwo: total - b0.net - b1.net, top5: sumTop(5), top10: sumTop(10), groups: groups.map(([g, rows]) => [g, rows.map((r) => [r.k, r.m.n, r.m.winRate, r.m.pf, r.m.net])]) };

  // ================= E. every losing CALL, classified =================
  const eia = (t: Own) => {
    const k = lowerBound(releases, t.openAt);
    return k < releases.length && releases[k] < t.closeAt;
  };
  const extOf = (t: Own) => (S.atr[t.sig.i] > 0 ? r2((c4[t.sig.i].c - S.e20[t.sig.i]) / S.atr[t.sig.i]) : null);
  const classify = (t: Own) => {
    if (t.gross > 0) return "Small gain, costs made it a loss";
    if (t.outcome === "stop" && t.closeAt - t.openAt <= 15 * MIN) return "Stopped within 15 min (wrong at once)";
    if (t.outcome === "breakeven") return "Reached 1R, came back to entry (theta + costs lost)";
    if (t.outcome === "stop" && t.mfeR >= 0.5) return "Went 0.5–1R our way, then reversed to the stop";
    if (t.outcome === "stop") return "Never went 0.5R our way, stopped";
    if (t.exitF >= t.F0) return "Day end: price flat/up, premium decayed";
    return "Day end: price drifted down, stop not hit";
  };
  const losers = ce.filter((t) => t.net <= 0);
  const reasons = new Map<string, { n: number; rs: number }>();
  const rows: unknown[] = [];
  say(`## E. Every losing CALL — ${losers.length} of ${ce.length} (independent replay; no prices shown)`);
  say();
  say("| # | Date | Signal | Period | Exit | Held | Best R | Worst R | Net ₹ | 1h regime | Daily | IV rank | ATRs past EMA20 | EIA in trade | Reason |\n|---:|---|---|---|---|---|---:|---:|---:|---|---|---:|---:|---|---|");
  losers.forEach((t, n) => {
    const reason = classify(t);
    const rr = reasons.get(reason) ?? { n: 0, rs: 0 };
    rr.n++;
    rr.rs += t.net;
    reasons.set(reason, rr);
    const held = Math.round((t.closeAt - t.openAt) / MIN);
    const ivr = ivRank.get(istDay(t.openAt));
    const h = S.htfAt(t.at);
    say(`| ${n + 1} | ${ymd(t.openAt)} | ${hhmm(t.at)} | ${periodOf(t.openAt)} | ${t.outcome} | ${Math.floor(held / 60)}h${String(held % 60).padStart(2, "0")} | ${t.mfeR} | ${t.maeR} | ${t.net.toLocaleString("en-IN")} | ${regName(t)} | ${h > 0 ? "up" : h < 0 ? "down" : "flat"} | ${ivr === undefined ? "—" : Math.round(ivr * 100)} | ${extOf(t) ?? "—"} | ${eia(t) ? "yes" : ""} | ${reason} |`);
    rows.push([ymd(t.openAt), hhmm(t.at), periodOf(t.openAt), t.outcome, held, t.mfeR, t.maeR, t.net, regName(t), h, ivr === undefined ? null : Math.round(ivr * 100), extOf(t), eia(t), reason]);
  });
  say();
  say(`| Reason | Losing CALLs | ₹ lost |\n|---|---:|---:|\n${[...reasons.entries()].sort((a, b) => a[1].rs - b[1].rs).map(([k, v]) => `| ${k} | ${v.n} | ${Math.round(v.rs).toLocaleString("en-IN")} |`).join("\n")}`);
  say();
  const cond = (name: string, f: (t: Own) => boolean) => {
    const w = ce.filter(f);
    const wo = ce.filter((t) => !f(t));
    const lr = (x: Own[]) => (x.length ? Math.round((x.filter((t) => t.net <= 0).length / x.length) * 100) : null);
    const avg = (x: Own[]) => (x.length ? Math.round(x.reduce((s, t) => s + t.net, 0) / x.length) : null);
    return { name, n: w.length, lossWith: lr(w), lossWithout: lr(wo), avgWith: avg(w), avgWithout: avg(wo) };
  };
  const conds = [
    cond("Daily trend flat (allowed by the rule)", (t) => S.htfAt(t.at) === 0),
    cond("1-hour market sideways", (t) => regName(t) === "sideways"),
    cond("High IV rank (top 20%)", (t) => (ivRank.get(istDay(t.openAt)) ?? 0) >= 0.8),
    cond("Late entry (over 1.5 ATR past EMA20)", (t) => (extOf(t) ?? 0) > 1.5),
    cond("EIA report during the trade", eia),
    cond("Signal at the 21:00 close (short day left)", (t) => hhmm(t.at) === "21:00"),
    cond("Signal at the 13:00 close", (t) => hhmm(t.at) === "13:00"),
    cond("Monday", (t) => new Date(t.openAt + IST_MS).getUTCDay() === 1),
    cond("Friday", (t) => new Date(t.openAt + IST_MS).getUTCDay() === 5),
    cond("Under 3 days to expiry", (t) => (t.exp - t.openAt) / DAY < 3),
  ];
  say("| Condition, among ALL CALLs | Calls | Loss rate with / without | ₹ a call with / without |\n|---|---:|---:|---:|");
  for (const c of conds) say(`| ${c.name} | ${c.n} | ${c.lossWith ?? "—"}% / ${c.lossWithout ?? "—"}% | ${c.avgWith ?? "—"} / ${c.avgWithout ?? "—"} |`);
  say();
  say("These conditions are DESCRIBED, not tested: picking any of them as a new filter from this table would be fitting to the same data (2023–26 included) and is not a validated change.");
  say();
  out.losers = { count: losers.length, of: ce.length, rows, reasons: [...reasons.entries()].map(([k, v]) => [k, v.n, Math.round(v.rs)]), conditions: conds };
  log("E done");

  // ================= F. live gates on the tested CALLs =================
  const need = minNetRr(LIVE);
  type Gate = { t: Own; rr: number | null; chaseOk: boolean; tick: number | null };
  const levelsAt = (t: Own, j: number, F: number, K: number) => {
    const clock = tradingClock(m.closeAt[j], t.exp);
    const T = clock(bars[j].t);
    const R = t.R;
    const ol = optionLevels({ side: "CE", strike: K, ivPct: t.sigma * 100, T, Fopt: F, Ffut: F, minutesToExit: (m.closeAt[j] - 15 * MIN - bars[j].t) / MIN, levels: { stop: t.sig.stop, t1: t.sig.ref + R, t2: t.sig.ref + ((1 + P.targetR) / 2) * R, t3: t.sig.target }, tick: TICK[SYM] });
    return { T, clock, ol };
  };
  const gates: Gate[] = ce.map((t) => {
    // The server reads a candle once it is a minute old, for 15 minutes: its 5- and 10-minute ticks.
    const e0 = lowerBound(ts, t.at);
    let rrSeen: number | null = null;
    let chaseSeen = false;
    for (const k of [1, 2]) {
      const j = e0 + k;
      if (j >= bars.length || m.day[j] !== m.day[e0]) break;
      const price = bars[j - 1].c;
      const chaseOk = price - t.sig.ref <= 0.3 * S.atr[t.sig.i] && price - t.sig.stop > 0;
      const K = Math.round(price / 50) * 50;
      const { T, ol } = levelsAt(t, j, price, K);
      const rw = ol ? netReward(SYM, black76(price, K, T, t.sigma, true), ol.stop.base, ol.t3.base) : null;
      rrSeen = rw ? rw.rr : rrSeen;
      chaseSeen = chaseSeen || chaseOk;
      if (chaseOk && rw && rw.rr >= need) return { t, rr: rw.rr, chaseOk: true, tick: k };
    }
    return { t, rr: rrSeen, chaseOk: chaseSeen, tick: null };
  });
  const passed = gates.filter((g) => g.tick !== null).map((g) => g.t);
  const rrBlocked = gates.filter((g) => g.tick === null && g.chaseOk).map((g) => g.t);
  const chaseBlocked = gates.filter((g) => g.tick === null && !g.chaseOk).map((g) => g.t);
  const rrs = gates.map((g) => g.rr).filter((x): x is number => x !== null).sort((a, b) => a - b);
  say("## F. The live gates, applied to the tested CALLs");
  say();
  say(`Live needs, at the server's 5- or 10-minute check: price within 0.3 ATR of the signal and above the stop, AND reward : risk after costs of at least 1 : ${need} (from the tested ${LIVE.outOfSample.winPct}% win rate) with Black-76 premium levels at mid-horizon. The backtest had neither check.`);
  say();
  say(`- Would be called live: ${line(M(passed))}`);
  say(`- Blocked by the reward check: ${line(M(rrBlocked))}`);
  say(`- Blocked by the chase check: ${line(M(chaseBlocked))}`);
  say(`- Reward : risk after costs: median 1 : ${median(rrs)}, 10th–90th percentile 1 : ${q(rrs, 0.1)} … 1 : ${q(rrs, 0.9)}.`);
  for (const [name, y0, y1] of PERIODS) say(`- ${name}: called ${line(M(inYears(passed, y0, y1)))} | blocked ${line(M(inYears([...rrBlocked, ...chaseBlocked], y0, y1)))}`);
  say();
  out.liveGates = { need, passed: M(passed), rrBlocked: M(rrBlocked), chaseBlocked: M(chaseBlocked), rrMedian: median(rrs), rr10: q(rrs, 0.1), rr90: q(rrs, 0.9), byPeriod: PERIODS.map(([n, y0, y1]) => ({ period: n, passed: M(inYears(passed, y0, y1)), blocked: M(inYears([...rrBlocked, ...chaseBlocked], y0, y1)) })) };
  log("F done");

  // ================= G. the live tracker on premium paths =================
  type LiveRes = Money & { t: Own; status: string };
  const liveTrack = (t: Own, j0: number, F: number): LiveRes | null => {
    const K = Math.round(F / 50) * 50;
    const { clock, ol } = levelsAt(t, j0, F, K);
    if (!ol) return null;
    const P0 = r2(black76(F, K, clock(bars[j0].t), t.sigma, true));
    let e: TradeLogEntry = openNewEntry({ strike: K, optSide: "CE", entry: P0, targets: [ol.t1.base, ol.t3.base, ol.t3.base], stop: ol.stop.base }, bars[j0].t);
    let dayEnd = j0;
    while (dayEnd + 1 < bars.length && m.day[dayEnd + 1] === m.day[j0]) dayEnd++;
    for (let j = j0; j <= dayEnd && !e.closed; j++) e = advanceOpenEntry(e, r2(black76(bars[j].c, K, clock(bars[j].t + 5 * MIN), t.sigma, true)), bars[j].t + 5 * MIN);
    // Still open at the bell: closed after it at the last premium (closeRunningAtSessionEnd).
    const exit = e.closed && e.exitPrice !== undefined ? e.exitPrice : r2(black76(bars[dayEnd].c, K, clock(bars[dayEnd].t + 5 * MIN), t.sigma, true));
    const costs = roundTripRs(P0, exit, SYM);
    const gross = Math.round((exit - P0) * LOT[SYM]);
    return { t, status: e.closed ? e.status : "closed_eod", net: gross - costs, gross, costs, openAt: bars[j0].t, closeAt: e.closedAt ?? m.closeAt[dayEnd] };
  };
  const g1 = ce.map((t) => liveTrack(t, t.e, t.F0)).filter((x): x is LiveRes => x !== null);
  const g2: LiveRes[] = [];
  let busy = -Infinity;
  for (const g of gates) {
    if (g.tick === null || g.t.at < busy) continue;
    const j0 = lowerBound(ts, g.t.at) + g.tick;
    const r = liveTrack(g.t, j0, bars[j0 - 1].c);
    if (r) {
      g2.push(r);
      busy = r.closeAt;
    }
  }
  const futClass = (o: Own["outcome"]) => (o === "target" ? "target3_hit" : o === "stop" ? "sl_hit" : o === "breakeven" ? "stopped_breakeven" : "closed_eod");
  const sameType = g1.filter((r) => futClass(r.t.outcome) === r.status).length;
  const statusCount = (x: LiveRes[]) => [...x.reduce((mp, r) => mp.set(r.status, (mp.get(r.status) ?? 0) + 1), new Map<string, number>())].map(([k, v]) => `${k} ${v}`).join(" · ");
  const diffs = g1.map((r) => r.net - r.t.net).sort((a, b) => a - b);
  say("## G. The LIVE tracker on modelled premium paths (exits on premium levels, checked every 5 min, day end at the bell)");
  say();
  say(`- All tested CALLs, same entries, tracked the live way: same exit type as the backtest on ${sameType} of ${g1.length}. Live outcomes: ${statusCount(g1)}. Backtest outcomes: ${["stop", "breakeven", "target", "eod"].map((o) => `${o} ${ce.filter((t) => t.outcome === o).length}`).join(" · ")}.`);
  for (const [name, y0, y1] of PERIODS) say(`  - ${name}: live tracker ${line(M(inYears(g1, y0, y1)))} | backtest ${line(M(inYears(ce, y0, y1)))}`);
  say(`- Per-call difference (live tracker − backtest): median ${rs(median(diffs))}, 10th–90th percentile ${rs(q(diffs, 0.1))} … ${rs(q(diffs, 0.9))}.`);
  say(`- **Live-equivalent** (only the CALLs the live gates pass, entered at the server's check, tracked the live way, one at a time): ${statusCount(g2)}.`);
  for (const [name, y0, y1] of PERIODS) say(`  - ${name}: ${line(M(inYears(g2, y0, y1)))}`);
  say();
  out.liveTracking = { sameType, n: g1.length, g1: PERIODS.map(([n, y0, y1]) => ({ period: n, live: M(inYears(g1, y0, y1)), backtest: M(inYears(ce, y0, y1)) })), g2: PERIODS.map(([n, y0, y1]) => ({ period: n, m: M(inYears(g2, y0, y1)) })), medianDiff: median(diffs), g1Status: statusCount(g1), g2Status: statusCount(g2) };
  log("G done");

  // ================= H. sensitivity =================
  const ceSigs = ownSigs.filter((s) => s.side === "CE");
  const variants: [string, ReplayOpt][] = [
    ["as tested", {}],
    ["expiry 3 days earlier", { expShift: -3 }],
    ["expiry 1 day earlier", { expShift: -1 }],
    ["expiry 1 day later", { expShift: 1 }],
    ["expiry 3 days later", { expShift: 3 }],
    ["IV 20% lower", { ivMult: 0.8 }],
    ["IV 20% higher", { ivMult: 1.2 }],
    ["IV fixed at 30%", { ivFlat: 0.3 }],
    ["IV fixed at 45%", { ivFlat: 0.45 }],
    ["2× spread", { spreadMult: 2 }],
    ["3× spread", { spreadMult: 3 }],
    ["1 tick slippage each side", { slip: 1 }],
    ["3 ticks slippage each side", { slip: 3 }],
    ["entry 5 min late (the live check)", { entryDelay: 1 }],
    ["entry 10 min late", { entryDelay: 2 }],
    ["exit at the bell (as the live tracker)", { exitAtBell: true }],
    ["5 min late + bell + 2× spread", { entryDelay: 1, exitAtBell: true, spreadMult: 2 }],
  ];
  say("## H. Sensitivity of the CALL results (independent replay; one assumption changed at a time)");
  say();
  say("| Assumption | 2017–20 net | 2021–22 net | 2023–26 calls · PF · net | All years net |\n|---|---:|---:|---|---:|");
  const sens: unknown[] = [];
  for (const [name, o] of variants) {
    const tr = replay(bars, cal, iv2, SYM, ceSigs, o);
    const [a, b, c] = PERIODS.map(([, y0, y1]) => M(inYears(tr, y0, y1)));
    const all = M(tr);
    say(`| ${name} | ${rs(a.net)} | ${rs(b.net)} | ${c.n} · ${pfTxt(c)} · ${rs(c.net)} | ${rs(all.net)} |`);
    sens.push([name, a.net, b.net, c.n, c.pf, c.net, all.net]);
  }
  say();
  out.sensitivity = sens;
  log("H done");

  // ================= I. the live suspension rules =================
  const nets = (y0: number, y1: number) => inYears(ce, y0, y1).map((t) => t.net);
  const allN = nets(2017, 2026);
  const mean = allN.reduce((s, x) => s + x, 0) / Math.max(1, allN.length);
  const dists: [string, number[]][] = [
    ["2023–26 as tested", nets(2023, 2026)],
    ["all years 2017–26", allN],
    ["2017–20 (thin edge)", nets(2017, 2020)],
    ["no edge (all years, mean removed)", allN.map((x) => x - mean)],
    ["losing ₹500 a call", allN.map((x) => x - mean - 500)],
  ];
  const ddLimit = 1.5 * LIVE.outOfSample.maxDD;
  say(`## I. The live suspension rules (20+ closed calls and profit factor under 0.8, or drawdown over 1.5 × ${rs(LIVE.outOfSample.maxDD)} = ${rs(ddLimit)}), by bootstrap`);
  say();
  say("| If live calls behave like | Suspended by call 20 | by 50 | by 100 | Not suspended after 100 | Of suspensions, by the drawdown rule |\n|---|---:|---:|---:|---:|---:|");
  const susp: unknown[] = [];
  const rnd = rng(17);
  for (const [name, d] of dists) {
    if (d.length < 10) continue;
    const runs = 20_000;
    let at20 = 0;
    let by50 = 0;
    let by100 = 0;
    let byDd = 0;
    for (let r = 0; r < runs; r++) {
      let won = 0;
      let lost = 0;
      let eq = 0;
      let peak = 0;
      let dd = 0;
      let hit = 0;
      for (let n = 1; n <= 100 && !hit; n++) {
        const x = d[Math.floor(rnd() * d.length)];
        if (x > 0) won += x;
        else lost -= x;
        eq += x;
        peak = Math.max(peak, eq);
        dd = Math.max(dd, peak - eq);
        if (n >= 20 && lost > 0 && won / lost < 0.8) hit = n;
        else if (n >= 20 && dd > ddLimit) {
          hit = n;
          byDd++;
        }
      }
      if (hit === 20) at20++;
      if (hit && hit <= 50) by50++;
      if (hit) by100++;
    }
    const p = (k: number) => `${Math.round((k / runs) * 1000) / 10}%`;
    say(`| ${name} | ${p(at20)} | ${p(by50)} | ${p(by100)} | ${p(runs - by100)} | ${by100 ? `${Math.round((byDd / by100) * 100)}%` : "—"} |`);
    susp.push([name, at20 / runs, by50 / runs, by100 / runs, by100 ? byDd / by100 : null]);
  }
  const perYear = ce.length / Math.max(1, new Set(ce.map((t) => istYear(t.openAt))).size);
  say();
  say(`At the tested pace (${r2(perYear)} CALLs a year) the first verdict (20 closed calls) takes about ${r2(20 / perYear)} years and the "holding up" verdict (30) about ${r2(30 / perYear)} years.`);
  say();
  out.suspension = { rows: susp, perYear, ddLimit };
  log("I done");

  // ================= J. random timing, 10,000 runs =================
  const ends = x240.bars.map((b) => b.t + 240 * MIN);
  const shapes = sigs
    .filter((s) => s.side === "CE" && istYear(s.at) >= 2023)
    .map((s) => {
      const i = lowerBound(ends, s.at);
      const R = Math.abs(s.ref! - s.stop!);
      return i < ends.length && ends[i] === s.at && x240.atr[i] > 0 && R > 0 ? { s, kR: R / x240.atr[i], tR: Math.abs(s.target! - s.ref!) / R } : null;
    })
    .filter((x): x is { s: LabSignal; kR: number; tR: number } => x !== null);
  const pool: number[] = [];
  for (let i = 0; i < x240.bars.length; i++) if (istYear(ends[i]) >= 2023 && x240.atr[i] > 0) pool.push(i);
  const actual = metrics(inYears(ref.CE, 2023, 2026)).expectancy ?? 0;
  const RUNS = Number(process.env.LAB_MC_RUNS || 10_000);
  let beat = 0;
  const rr = rng(23);
  const exps: number[] = [];
  for (let k = 0; k < RUNS; k++) {
    const rsig: LabSignal[] = shapes.map(({ s, kR, tR }) => {
      const j = pool[Math.floor(rr() * pool.length)];
      const R = kR * x240.atr[j];
      return { ...s, at: ends[j], ref: x240.close[j], stop: x240.close[j] - R, target: x240.close[j] + tR * R };
    });
    const tr = simulate(m, rsig);
    const e = tr.length ? tr.reduce((a, t) => a + t.net, 0) / tr.length : -Infinity;
    exps.push(e);
    if (e >= actual) beat++;
  }
  exps.sort((a, b) => a - b);
  const pval = (beat + 1) / (RUNS + 1);
  say(`## J. Random-timing test (${RUNS.toLocaleString("en-IN")} runs) and the size of the search`);
  say();
  say(`2023–26 CALL expectancy ${rs(actual)} a call. The same ${shapes.length} CALL signals (same side, risk in ATRs, target in R) placed at random 2023–26 four-hour closes did as well or better in ${beat} of ${RUNS.toLocaleString("en-IN")} runs: **p = ${pval.toFixed(5)}** (random runs: median ${rs(median(exps))}, 95th percentile ${rs(q(exps, 0.95))}, 99th ${rs(q(exps, 0.99))} a call).`);
  say(`The re-audit tried 192 versions per market (384 in all). A Bonferroni bar for that search: p ≤ ${(0.05 / 192).toFixed(5)} (one market) or ${(0.05 / 384).toFixed(5)} (both). Result: ${pval <= 0.05 / 384 ? "passes even the strictest bar" : pval <= 0.05 / 192 ? "passes the one-market bar only" : "does NOT survive a correction for the whole search"}.`);
  say();
  out.randomTiming = { runs: RUNS, beat, p: pval, median: median(exps), p95: q(exps, 0.95), p99: q(exps, 0.99), actual, calls: shapes.length };
  log("J done");
  finish(out);
}

function finish(out: Record<string, unknown>) {
  const blob = JSON.stringify(out);
  const n = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < n; k++) say(`RJSON|${k + 1}|${n}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
