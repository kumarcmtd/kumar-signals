// The strategy audit (GitHub Actions only: it needs years of price history).
// Prints ONLY aggregate results -- the repository and its Actions logs are
// public, so no price rows are ever written out.
//   LAB_MARKET  CRUDEOIL | NATURALGAS
//   LAB_FROM / LAB_TO  dates (default 2017-01-01 .. today)
//   LAB_SET     existing | new | all
//   LAB_SYNTH=1 made-up prices, to test the harness itself (never a result)

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { dukascopyStrict } from "./data";
import type { Sym } from "./model";
import { simulate, type LabSignal, type LabTrade } from "./sim";
import { metrics, table, istYear, groupBy, type Metrics } from "./metrics";
import { ai2020Signals, coinFlipSignals, dailyBars, provenTierSignals, liteDayRules, liteSignals, releaseTimes, timeframeEngineSignals, toBar, tradeCardSignals } from "./existing";
import { buildMarket, istDay, stateLookup } from "./market";
import { allConfigs, configSignals, contexts, TFS } from "./candidates";
import { evaluate, OOS_FROM_YEAR, walkForward, type ConfigResult } from "./validate";
import { synthBars } from "./synth";
import { mcxCloseMinutes } from "../../frontend/src/utils/mcxSession";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SET = process.env.LAB_SET || "all";
const SYNTH = process.env.LAB_SYNTH === "1";
const IST_MS = 5.5 * 3600_000;

const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);
const isTrade = (t: LabTrade) => istYear(t.openAt) < OOS_FROM_YEAR;

async function load(): Promise<Bar[]> {
  if (SYNTH) return synthBars(SYM, FROM, Number(process.env.LAB_SYNTH_DAYS || 160));
  const cs = await dukascopyStrict(SYM === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", FROM, TO, log);
  return cs.map(toBar);
}

/** Sorted, one candle per time; days with under 70% of their candles, or mostly flat candles, take no new trades. */
function clean(raw: Bar[]): { bars: Bar[]; badDays: Set<number>; days: number } {
  const bars = [...raw].sort((a, b) => a.t - b.t).filter((b, i, a) => i === 0 || b.t !== a[i - 1].t);
  const per = new Map<number, { n: number; flat: number; t: number }>();
  for (const b of bars) {
    const d = istDay(b.t);
    const x = per.get(d) ?? { n: 0, flat: 0, t: b.t };
    x.n++;
    if (b.h === b.l) x.flat++;
    per.set(d, x);
  }
  const badDays = new Set<number>();
  for (const [d, x] of per) {
    const ist = new Date(x.t + IST_MS);
    const expected = (mcxCloseMinutes(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 540) / 5;
    if (x.n < 0.7 * expected || x.flat > 0.3 * x.n) badDays.add(d);
  }
  return { bars, badDays, days: per.size };
}

const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");

function outcomes(t: LabTrade[]): string {
  const c = new Map<string, number>();
  for (const x of t) c.set(x.outcome, (c.get(x.outcome) ?? 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${pct(v, t.length)}`).join(", ");
}

function detail(name: string, t: LabTrade[], state: ReturnType<typeof stateLookup>): void {
  say(`#### ${name}: by year`);
  say(table(groupBy(t, (x) => String(istYear(x.openAt)))));
  say();
  say(`#### ${name}: CE vs PE, and market state when opened`);
  say(table([...groupBy(t, (x) => x.side), ...groupBy(t, (x) => `vol ${state(x.openAt).vol}`), ...groupBy(t, (x) => `trend ${state(x.openAt).trend}`)]));
  say();
  say(`How trades ended: ${outcomes(t)}`);
  say();
}

const brief = (m: Metrics) => ({ n: m.n, win: m.winRate, net: m.net, pf: m.pf, exp: m.expectancy, avgW: m.avgWin, avgL: m.avgLoss, dd: m.maxDD, streak: m.maxLossStreak, before: m.beforeCosts, costs: m.costs, mo: `${m.winMonths}/${m.months}` });

async function main() {
  log(`loading ${SYM} ${FROM}..${TO}${SYNTH ? " (SYNTHETIC)" : ""}`);
  const { bars, badDays, days } = clean(await load());
  if (bars.length < 5000) throw new Error(`only ${bars.length} candles -- not enough to test`);
  const releases = releaseTimes(SYM, bars[0].t, bars[bars.length - 1].t);
  const m = buildMarket(SYM, bars, releases);
  for (let i = 0; i < bars.length; i++) if (badDays.has(m.day[i])) m.eventBlock[i] = 1;
  const state = stateLookup(bars);
  const daily = dailyBars(bars);
  const from = bars[0].t + 30 * 86_400_000; // a month to warm the indicators up
  const span = `${new Date(bars[0].t).toISOString().slice(0, 10)} .. ${new Date(bars[bars.length - 1].t).toISOString().slice(0, 10)}`;
  const summary: Record<string, unknown> = { sym: SYM, span, candles: bars.length, days, badDays: badDays.size, synthetic: SYNTH };

  say(`# Strategy audit — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}`);
  say();
  say(`${bars.length.toLocaleString("en-IN")} five-minute candles, ${span}, ${days} sessions (${badDays.size} with missing / flat data take no new trades). Prices: Dukascopy CFDs on the front NYMEX contract, cut to MCX hours, in ₹ at each year's average USDINR.`);
  say();
  say("**Every option price is MODELLED** (no MCX option history exists to test on): Black-76, at-the-money strike, volatility = the last ~5 sessions' realized × 1.15, approximate monthly expiry, time value running out over trading hours. Costs on every trade: bid-ask spread both ways (Crude 0.4%, NG 0.8% of premium each side, at least a tick) and all MCX charges. One lot, one trade at a time per strategy, entry at the next candle's open after the signal candle CLOSES, no entry in the last hour, on expiry day, or from 30 min before to 15 min after an EIA report, every trade closed 15 min before the bell. A win = money made after costs.");
  say();

  if (SET === "existing" || SET === "all") {
    const engines: { name: string; sig: LabSignal[]; post?: (t: LabTrade[]) => LabTrade[] }[] = [];
    for (const tf of TFS) {
      engines.push({ name: `Timeframe engine ${tf}m`, sig: timeframeEngineSignals(bars, tf, daily, from) });
      log(`timeframe engine ${tf}m: ${engines[engines.length - 1].sig.length} signals`);
    }
    engines.push({ name: "Trade Card", sig: tradeCardSignals(bars, releases, from) });
    log("trade card done");
    engines.push({ name: "Ai Lite", sig: liteSignals(bars, SYM, from), post: liteDayRules });
    engines.push({ name: "Ai20-20 (approx.)", sig: ai2020Signals(bars, SYM, from) });
    engines.push({ name: "Proven 30-min tier", sig: provenTierSignals(bars, from) });
    log("proven tier done");
    engines.push({ name: "Coin flip (baseline)", sig: coinFlipSignals(bars, from) });
    log("lite + ai20-20 done");
    const runs = engines.map((e) => {
      const post = e.post ?? ((t: LabTrade[]) => t);
      return { ...e, trades: post(simulate(m, e.sig)), stress: post(simulate(m, e.sig, { spreadMult: 2 })), calendar: post(simulate(m, e.sig, { calendarTime: true })) };
    });
    say("## 1. The existing engines, replayed");
    say();
    say("The timeframe engine is what AI-Test V2, Ai-Today and AI-Shoot score with (every non-WAIT reading = a call, with its own futures levels turned into the page's premium ladder: stop at most 65% below entry, T1 moves the stop to cost, T2 to T1, T3 exits). The Trade Card uses its own stop and T1. Ai Lite uses its own rules, ₹ ladder and day rules. Ai20-20 runs WITHOUT its live premium check (no history of it).");
    say();
    say(table(runs.map((r) => [r.name, metrics(r.trades)])));
    say();
    say("### Signals each engine gave vs trades it could take (one at a time)");
    say();
    say("| | Signals | Per session | Trades |\n|---|---:|---:|---:|");
    for (const r of runs) say(`| ${r.name} | ${r.sig.length} | ${(r.sig.length / days).toFixed(1)} | ${r.trades.length} |`);
    say();
    say(`### 2017–${OOS_FROM_YEAR - 1} vs ${OOS_FROM_YEAR}–now`);
    say();
    say(table(runs.flatMap((r) => [[`${r.name} · to ${OOS_FROM_YEAR - 1}`, metrics(r.trades.filter(isTrade))], [`${r.name} · ${OOS_FROM_YEAR}+`, metrics(r.trades.filter((t) => !isTrade(t)))]] as [string, Metrics][])));
    say();
    say("### Twice the bid-ask spread");
    say();
    say(table(runs.map((r) => [r.name, metrics(r.stress)])));
    say();
    say("### Kinder option model: time value decaying over calendar time (24 h) instead of trading hours");
    say();
    say(table(runs.map((r) => [r.name, metrics(r.calendar)])));
    say();
    for (const r of runs) detail(r.name, r.trades, state);
    summary.existing = runs.map((r) => ({ name: r.name, signals: r.sig.length, all: brief(metrics(r.trades)), is: brief(metrics(r.trades.filter(isTrade))), oos: brief(metrics(r.trades.filter((t) => !isTrade(t)))), x2: brief(metrics(r.stress)), cal: brief(metrics(r.calendar)), ce: brief(metrics(r.trades.filter((t) => t.side === "CE"))), pe: brief(metrics(r.trades.filter((t) => t.side === "PE"))) }));
    log("existing set printed");
  }

  if (SET === "new" || SET === "all") {
    const ctxs = contexts(bars, daily);
    const configs = allConfigs();
    const trades = new Map<string, LabTrade[]>();
    const stress = new Map<string, LabTrade[]>();
    for (const c of configs) {
      const sig = configSignals(ctxs.get(c.tf)!, c, from);
      trades.set(c.key, simulate(m, sig));
      stress.set(c.key, simulate(m, sig, { spreadMult: 2 }));
    }
    log(`${configs.length} configs replayed`);
    const results = evaluate(configs, trades, stress);
    const row = (r: ConfigResult) =>
      `| ${r.key} | ${r.is.n} | ${r.is.winRate ?? "—"} | ${r.is.net} | ${r.is.pf ?? "—"} | ${r.oos.n} | ${r.oos.winRate ?? "—"} | ${r.oos.net} | ${r.oos.pf ?? "—"} | ${r.oosStress.net} | ${r.yearsPositive}/${r.yearsCounted} | ${r.neighbours}/9 | ${Object.values(r.gates).filter(Boolean).length}/6 |`;
    const head = "| Config (strategy · TF · stop ATR · target R) | IS calls | IS win % | IS net ₹ | IS PF | OOS calls | OOS win % | OOS net ₹ | OOS PF | OOS net at 2× spread | Years + | Settings + | Gates |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|";
    say(`## 2. New candidate strategies — ${configs.length} configs (8 strategies × 6 timeframes × 9 exit settings)`);
    say();
    say(`In-sample (IS) = to ${OOS_FROM_YEAR - 1}, used to choose. Out-of-sample (OOS) = ${OOS_FROM_YEAR} on, never used to choose. Gates: IS 40+ calls, money made, PF 1.15+ · OOS 30+ calls, money made, PF 1.1+ · still makes money at 2× spread · 60%+ of years (5+ calls) make money · 5 of the 9 exit settings make money OOS (not one lucky setting) · OOS drawdown no bigger than OOS profit.`);
    say();
    const isRank = results.filter((r) => r.gates.inSample).sort((a, b) => (b.is.pf ?? 0) - (a.is.pf ?? 0));
    say(`### 2a. The 25 best in-sample configs, and what they did next`);
    say();
    say(head);
    for (const r of isRank.slice(0, 25)) say(row(r));
    say();
    const withOos = results.filter((r) => r.oos.n >= 30);
    const isThenOos = isRank.filter((r) => r.oos.n >= 30);
    say(`### 2b. Did choosing on in-sample predict out-of-sample?`);
    say();
    say(`${isRank.length} of ${results.length} configs passed the in-sample gate. Of those with 30+ OOS calls, ${isThenOos.filter((r) => r.oos.net > 0).length} of ${isThenOos.length} (${pct(isThenOos.filter((r) => r.oos.net > 0).length, isThenOos.length)}) made money OOS — against ${withOos.filter((r) => r.oos.net > 0).length} of ${withOos.length} (${pct(withOos.filter((r) => r.oos.net > 0).length, withOos.length)}) of ALL configs. If the two shares are close, the in-sample winners were luck.`);
    say();
    // Best setting per strategy x timeframe, chosen on IS only.
    const best = new Map<string, ConfigResult>();
    for (const r of results) {
      const k = `${r.id}|${r.tf}`;
      const b = best.get(k);
      const score = (x: ConfigResult) => (x.is.n >= 20 ? x.is.net : -Infinity);
      if (!b || score(r) > score(b)) best.set(k, r);
    }
    const picks = [...best.values()];
    say("### 2c. Each strategy on each timeframe (exit setting chosen on in-sample)");
    say();
    say(head);
    for (const r of picks) say(row(r));
    say();
    say("#### By strategy (all timeframes, OOS)");
    say();
    say(table(groupBy(picks.flatMap((r) => r.trades.filter((t) => !isTrade(t))), (t) => t.tag.split("|")[0])));
    say();
    say("#### By timeframe (all strategies, OOS)");
    say();
    say(table(groupBy(picks.flatMap((r) => r.trades.filter((t) => !isTrade(t))), (t) => `${t.tf}m`)));
    say();
    say("#### CE vs PE (all, OOS)");
    say();
    say(table(groupBy(picks.flatMap((r) => r.trades.filter((t) => !isTrade(t))), (t) => t.side)));
    say();
    const years = [...new Set(bars.map((b) => istYear(b.t)))].sort();
    const wf = walkForward(results, years[0], years[years.length - 1]);
    say("### 2d. Walk-forward: each year, the top 3 configs of the two years before it");
    say();
    say(table(wf.rows.map((w) => [`${w.year} (${w.picked.join(", ") || "none qualified"})`, w.test] as [string, Metrics])));
    say();
    say(table([["All walk-forward years", wf.total]]));
    say();
    const qualified = results.filter((r) => r.qualified);
    say(`### 2e. Qualified: ${qualified.length} config${qualified.length === 1 ? "" : "s"} passed all six gates`);
    say();
    if (!qualified.length) say("**No strategy qualified.** The honest output is NO TRADE.");
    else {
      say(head);
      for (const r of qualified) say(row(r));
      say();
      for (const r of qualified) detail(r.key, r.trades, state);
      say("#### Qualified, with the kinder option model (calendar-time decay), out-of-sample");
      say();
      say(table(qualified.map((r) => [r.key, metrics(simulate(m, configSignals(ctxs.get(r.tf)!, r, from), { calendarTime: true }).filter((t) => !isTrade(t)))] as [string, Metrics])));
      say();
    }
    summary.new = {
      configs: results.length,
      passIS: isRank.length,
      isThenOosPositive: `${isThenOos.filter((r) => r.oos.net > 0).length}/${isThenOos.length}`,
      allOosPositive: `${withOos.filter((r) => r.oos.net > 0).length}/${withOos.length}`,
      wf: { rows: wf.rows.map((w) => ({ y: w.year, picked: w.picked, ...brief(w.test) })), total: brief(wf.total) },
      picks: picks.map((r) => ({ key: r.key, is: brief(r.is), oos: brief(r.oos), x2: r.oosStress.net, years: `${r.yearsPositive}/${r.yearsCounted}`, nb: r.neighbours, gates: r.gates })),
      qualified: qualified.map((r) => ({ key: r.key, is: brief(r.is), oos: brief(r.oos), x2: brief(r.oosStress), years: r.years.map(([y, mm]) => [y, mm.n, mm.net]), ce: brief(metrics(r.trades.filter((t) => t.side === "CE" && !isTrade(t)))), pe: brief(metrics(r.trades.filter((t) => t.side === "PE" && !isTrade(t)))) })),
    };
    log("new set printed");
  }
  say();
  say(`<!-- AUDIT_JSON ${JSON.stringify(summary)} -->`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
