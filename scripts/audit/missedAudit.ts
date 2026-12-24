// Historical validation of the MISSED-MOVE engine (GitHub Actions only; audit only -- it changes nothing in the app,
// and the engine stays OBSERVATION ONLY whatever this finds). The engine's own code (frontend/src/utils/missedMove),
// the Base engine, the live Structure Engine and the live Opportunity Radar are replayed candle by candle on the
// SAME history (Dukascopy NYMEX CFD 5-minute candles in MCX hours -- a stand-in, no MCX history exists -- rupees at
// a smooth USDINR, MCX's real option-expiry rule). Kept apart, as the trader asked:
//   A  DETECTION: major moves (3 one-hour ATRs within 12 hours) and regular moves (1.5 within 6) seen before 25 /
//      50 / 75% of the move, late or missed; precision (right way first) against chance, false positives (wrong
//      way first), MFE / MAE, the delay to the first confirmation; a matched random detector (same readings per
//      year); by direction, period, timeframe, detector, regime, volatility and session; the A-J categories.
//   B  OPTIONS: each detector x timeframe bought at CONFIRMED as at-the-money options (Black-76 MODELLED premiums,
//      not real fills; every MCX charge, spread, slippage, 5 min late), through the predeclared gate.
// DATA RULE: the design used 2017-22 only (missed-holdout.txt). 2023-26 was already opened once for the base-engine
// verdict, so here it is OUT-OF-SAMPLE FOR THIS DESIGN but NOT a fresh, untouched holdout; the genuinely unseen test
// is the live paper record kept by the server. CRITERIA below were written before any run. No prices are printed.

import { makeSeries, type Series } from "../../frontend/src/utils/radar/series";
import { mtfFor, type Mtf } from "../../frontend/src/utils/radar/opportunityRadar";
import { zonesAt } from "../../frontend/src/utils/radar/zones";
import { majorMoves, type MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { MOVE_DIR, MOVE_LABEL, type MoveFamily } from "../../frontend/src/utils/missedMove/kit";
import { loadMarket } from "./load";
import { smoothFx } from "./fx";
import { buildMarket, stateLookup } from "./market";
import { dailyBars, tfBars } from "./existing";
import { mcxOptionExpiryAfter } from "./expiry";
import { dayOf, istText, regimeByDay, wilson, yearOf } from "./forensicLib";
import { autopsy, hitRate, lowerBound, replayNew, replayOld, summary, type AutopsyCtx, type Reading } from "./structureLib";
import { tradeCells, type Period } from "./structureTrade";
import { asClasses, firstConf, outcomes, replayBase, type BaseReading } from "./baseLib";
import { randomByYear } from "./baseMore";
import { CAT_LABEL, CATS, classify, movesOf } from "./missedLib";
import { earlyAndDelay, marksFor, missedClasses, outcome3, replayMissed, sessionOf, type MissedReading } from "./missedMore";
import type { Sym } from "./model";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
const SEALED = TO < "2023-01-01";
/** Filled in when the rules are frozen after the 2017-22 run, before 2023-26 is loaded. */
const FROZEN: { commit: string | null; run: number | null } = { commit: "a24b10f", run: 51509478848 };
/** PREDECLARED (before any run), judged on 2023-26. Passing would mean "detection improved" -- never a CALL or PUT. */
const CRITERIA = { skillOverRandom: 5, hitOverChance: 3, periodsWithSkill: 3 } as const;
const TFS = [5, 10, 15, 30, 60, 240];
const EVENT_TF = 60;
const MIN = 60_000;
const IST_MS = 5.5 * 3600_000;
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);
const lastYear = Number(TO.slice(0, 4));
const PERIODS: Period[] = ([["2017–20 train", 2017, 2020], ["2021–22 validation", 2021, 2022], ["2023–24 out-of-sample", 2023, 2024], ["2025–26 out-of-sample", 2025, 2026]] as Period[]).filter(([, y0]) => y0 <= lastYear);
const VERDICT: Period = ["2023–26 (out-of-sample for this design, not a fresh holdout)", 2023, 2026];
const tfName = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
const FAMS = Object.keys(MOVE_LABEL) as MoveFamily[];
const r1 = (n: number) => Math.round(n * 10) / 10;
const pc = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n}%`);
const pct = (n: number, d: number) => (d ? r1((100 * n) / d) : null);

function trendSeries(s: Series): string[] {
  const out: string[] = [];
  const highs: number[] = [];
  const lows: number[] = [];
  let k = 0;
  for (let t = 0; t < s.bars.length; t++) {
    while (k < s.piv.length && s.piv[k].known <= t) (s.piv[k].kind === "high" ? highs : lows).push(s.piv[k++].price);
    if (highs.length < 2 || lows.length < 2) out.push("unknown");
    else {
      const hh = highs[highs.length - 1] > highs[highs.length - 2];
      const hl = lows[lows.length - 1] > lows[lows.length - 2];
      out.push(hh && hl ? "up" : !hh && !hl ? "down" : "range");
    }
  }
  return out;
}

async function main() {
  log(`loading ${SYM} ${FROM}..${TO}`);
  const L = await loadMarket(SYM, FROM, TO, SYNTH, log);
  const bars5 = smoothFx(L.bars);
  const m = buildMarket(SYM, bars5, L.releases);
  m.eventBlock = L.m.eventBlock;
  const series = new Map<number, Series>(TFS.map((tf) => [tf, makeSeries(tfBars(bars5, tf), tf)]));
  const trends = new Map<number, { ends: number[]; tr: string[] }>();
  for (const tf of TFS) trends.set(tf, { ends: series.get(tf)!.bars.map((b) => b.t + tf * MIN), tr: trendSeries(series.get(tf)!) });
  const trendAt = (tf: number, at: number) => {
    const x = trends.get(tf)!;
    const i = lowerBound(x.ends, at + 1) - 1;
    return i >= 0 ? x.tr[i] : "unknown";
  };
  const trendsAt = (at: number) => Object.fromEntries(TFS.map((tf) => [tf, trendAt(tf, at)]));
  const mtfAt = (dir: 1 | -1, tf: number, at: number): Mtf => {
    const tmap: Record<number, string> = {};
    for (const h of [30, 60, 240]) if (h > tf) tmap[h] = trendAt(h, at);
    return mtfFor(dir, tf, tmap);
  };
  say(`# Missed-move engine — historical validation — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}${SEALED ? " — DESIGN-PERIOD RUN (2017–22 only; 2023–26 not loaded)" : ""}`);
  say();
  if (!SEALED) say(FROZEN.commit ? `Rules frozen at commit ${FROZEN.commit} after the 2017–22 run ${FROZEN.run}; detectors and audit code unchanged since. 2023–26 is out-of-sample for THIS design, but it was opened before for the base-engine verdict, so it is NOT a fresh untouched holdout. The genuinely unseen test is the live paper record.` : "⚠️ 2023–26 loaded but no freeze recorded — NOT a valid out-of-sample test.");
  if (!SEALED) say();
  say(`Data: Dukascopy NYMEX CFD 5-minute candles in MCX hours (a stand-in: no MCX history is available; CFD tick volume stands in for MCX volume), rupees at a smooth USDINR, ${bars5.length.toLocaleString("en-IN")} candles, ${FROM} to ${TO}. Every engine is the app's own code, replayed on finished candles only on 5m, 10m, 15m, 30m, 1h and 4h, on exactly the same candles. Option results use Black-76 MODELLED premiums, not real fills. Constants were fixed before this run.`);
  say();

  const mm: MissedReading[] = [];
  const base: BaseReading[] = [];
  const news: Reading[] = [];
  const olds: Reading[] = [];
  for (const tf of TFS) {
    const s = series.get(tf)!;
    const a = Date.now();
    for (const r of replayMissed(s)) mm.push(r);
    const b = Date.now();
    for (const r of replayBase(s, trendsAt)) base.push(r);
    for (const r of replayNew(s, mtfAt)) news.push(r);
    for (const r of replayOld(s)) olds.push(r);
    log(`replayed ${tfName(tf)}: ${s.bars.length} candles (missed-move ${Math.round((b - a) / 1000)}s)`);
  }
  const sessions = new Set(bars5.map((b) => dayOf(b.t))).size;
  const ev = series.get(EVENT_TF)!;
  const events = majorMoves(ev.bars, ev.atr, EVENT_TF).filter((e) => e.s >= 40);
  const regular = movesOf(ev.bars, ev.atr, EVENT_TF, 1.5, 6).filter((e) => e.s >= 40);
  const mk = marksFor(events, bars5, ev, 3);
  const mkReg = marksFor(regular, bars5, ev, 1.5);
  const t5 = bars5.map((b) => b.t);
  const day5 = bars5.map((b) => dayOf(b.t));
  const entryOk = (at: number) => {
    const e = lowerBound(t5, at) + 1;
    if (e <= 0 || e >= bars5.length || day5[e] !== day5[e - 1]) return false;
    return bars5[e].t <= m.closeAt[e] - 60 * MIN && !m.eventBlock[e] && mcxOptionExpiryAfter(bars5[e].t, SYM) - bars5[e].t >= 86_400_000;
  };
  const ctx: AutopsyCtx = {
    dataGap: (e) => lowerBound(t5, e.endT) - lowerBound(t5, e.startT) < 0.8 * ((e.e - e.s + 1) * (EVENT_TF / 5)),
    sessionGap: (e) => {
      if (dayOf(e.startT) === dayOf(e.halfT - MIN)) return false;
      const k = lowerBound(t5, dayOf(e.halfT - MIN) * 86_400_000 - IST_MS + 9 * 3600_000);
      if (k <= 0 || k >= bars5.length) return false;
      return e.dir * (bars5[k].o - bars5[k - 1].c) >= 0.75 * ev.atr[e.s];
    },
    entryOk,
    zoneNear: (e) => zonesAt(ev.bars, ev.r, ev.piv, ev.atr[e.s], e.s).some((z) => z.role === (e.dir === 1 ? "support" : "resistance") && Math.abs((e.dir === 1 ? z.upper : z.lower) - e.startPrice) <= ev.atr[e.s]),
    levelExisted: (e) => ev.piv.filter((p) => p.i < e.s && p.i >= e.s - 300 && Math.abs(p.price - e.startPrice) <= ev.atr[e.s]).length >= 2,
  };
  const mmE = missedClasses(mm, true);
  const mmC = missedClasses(mm, false);
  const conf = (rs: Reading[]) => rs.filter((x) => x.stage === "confirmed" || x.stage === "retest");
  const engines: [string, Reading[]][] = [["Missed-move — EARLY or CONFIRMED", mmE], ["Missed-move — CONFIRMED only", mmC], ["Base engine — EARLY or CONFIRMED", asClasses(base, true)], ["Structure engine — CANDIDATE", news], ["Opportunity Radar — confirmed / retest", olds]];
  const everyHour = ev.bars.slice(40).flatMap((b) => [1, -1].map((dir) => ({ at: b.t + EVENT_TF * MIN, dir: dir as 1 | -1 })));
  const inY = <T extends { at: number }>(xs: T[], y0: number, y1: number) => xs.filter((x) => yearOf(x.at) >= y0 && yearOf(x.at) <= y1);
  const chanceOf = (y0: number, y1: number, dir?: 1 | -1) => hitRate(inY(everyHour, y0, y1).filter((x) => !dir || x.dir === dir), bars5, ev).rate;
  const chance = chanceOf(0, 9999);

  // One line of detection numbers for a set of readings on a set of moves (marks given per move).
  const det = (rs: Reading[], evs: MoveEvent[], mks: [number, number, number][]) => {
    const rows = autopsy(evs, rs, ev, ctx);
    const s = summary(rows);
    const first = firstConf(evs, rs);
    const q = [0, 1, 2].map((j) => pct(first.filter((r, i) => r && r.at <= mks[i][j]).length, evs.length));
    const c = conf(rs);
    const o3 = outcome3(c, bars5, ev).filter((x) => x !== null);
    const o = outcomes(c, bars5, ev).filter((x) => x !== null);
    const wins = o3.filter((x) => x === 1).length;
    const ed = earlyAndDelay(evs, mks, first);
    return { ...s, q25: q[0], q50: q[1], q75: q[2], seen: pct(first.filter(Boolean).length, evs.length), hit: pct(wins, o3.length), ci: wilson(wins, o3.length), fp: pct(o3.filter((x) => x === -1).length, o3.length), fpPerSession: r1(o3.filter((x) => x === -1).length / sessions), mfe: o.length ? Math.round((o.reduce((a, x) => a + x!.mfe, 0) / o.length) * 100) / 100 : null, mae: o.length ? Math.round((o.reduce((a, x) => a + x!.mae, 0) / o.length) * 100) / 100 : null, n: c.length, delay: ed.delay, rows, first };
  };
  const rnd = (rs: Reading[], evs: MoveEvent[], mks: [number, number, number][]) => {
    const acc = { q25: 0, q50: 0, q75: 0, hit: 0 };
    for (let k = 0; k < 10; k++) {
      const d = det(randomByYear(rs, bars5, 100 + k), evs, mks);
      for (const f of Object.keys(acc) as (keyof typeof acc)[]) acc[f] += (d[f] ?? 0) / 10;
    }
    return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, r1(v)])) as typeof acc;
  };
  log("measuring detection");

  say("## A. Detection — same candles, same moves, four engines and a matched random detector");
  say();
  say(`${events.length} major moves (3 one-hour ATRs within 12 hours from a swing point). "Before 25 / 50 / 75%": the first confirmation came before the move reached that share of its size (5-minute precision). Precision: the reading went 1.5 ATR its way before 1 ATR against within 12 hours (chance, every hourly close both ways: ${pc(chance)}). False positives: 1 ATR against came first. Delay: median minutes from the move's start to its first confirmation. MFE / MAE: average favourable / adverse move in the 12 hours after a reading (one-hour ATRs).`);
  say();
  say("| Engine | Confirmations / session | Before 25% | Before 50% | Before 75% | Seen at all (recall) | Late | Missed | Precision (95% CI) | False positives · per session | Delay | MFE | MAE |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  const detAll: Record<string, ReturnType<typeof det>> = {};
  for (const [name, rs] of engines) {
    const d = det(rs, events, mk);
    detAll[name] = d;
    say(`| ${name} | ${(d.n / sessions).toFixed(1)} | ${pc(d.q25)} | ${pc(d.q50)} | ${pc(d.q75)} | ${pc(d.seen)} | ${d.late} | ${d.missed} | ${pc(d.hit)} (${d.ci?.join("–") ?? "—"}) | ${pc(d.fp)} · ${d.fpPerSession} | ${d.delay === null ? "—" : `${d.delay} min`} | ${d.mfe ?? "—"} | ${d.mae ?? "—"} |`);
  }
  const rndAll: Record<string, ReturnType<typeof rnd>> = {};
  for (const [name, rs] of [engines[0], engines[1], engines[2], engines[3], engines[4]]) {
    rndAll[name] = rnd(rs, events, mk);
    const d = rndAll[name];
    say(`| Random, same count per year as: ${name} | ${(detAll[name].n / sessions).toFixed(1)} | ${pc(d.q25)} | ${pc(d.q50)} | ${pc(d.q75)} | | | | ${pc(d.hit)} | | | | |`);
  }
  say();
  say("Skill (before half the move, minus its matched random): " + engines.map(([n]) => `${n} ${r1((detAll[n].q50 ?? 0) - rndAll[n].q50)} points`).join(" · ") + ".");
  say();
  for (const [label, dir] of [["Rallies", 1], ["Sell-offs", -1]] as const) {
    const idx = events.map((_, i) => i).filter((i) => events[i].dir === dir);
    const evs = idx.map((i) => events[i]);
    const mks = idx.map((i) => mk[i]);
    say(`- ${label} (${evs.length}): ` + engines.map(([n, rs]) => {
      const d = det(rs, evs, mks);
      return `${n.split(" — ")[0]}${n.includes("CONFIRMED only") ? " (confirmed only)" : ""} before 50% ${pc(d.q50)} · precision ${pc(d.hit)}`;
    }).join(" · ") + ` · chance on this side ${pc(chanceOf(0, 9999, dir))}`);
  }
  say();

  // The smaller, regular moves with the marks scaled to their own size.
  say(`### Regular moves (1.5 one-hour ATRs within 6 hours) — ${regular.length.toLocaleString("en-IN")} moves (25 / 50 / 75% of 1.5 ATR)`);
  say();
  say("| Engine | Before 25% | Before 50% | Before 75% | Seen at all | Random same count: before 50% |\n|---|---:|---:|---:|---:|---:|");
  const regOut: unknown[] = [];
  for (const [name, rs] of engines) {
    const d = det(rs, regular, mkReg);
    const rr = rnd(rs, regular, mkReg);
    say(`| ${name} | ${pc(d.q25)} | ${pc(d.q50)} | ${pc(d.q75)} | ${pc(d.seen)} | ${pc(rr.q50)} |`);
    regOut.push({ name, q25: d.q25, q50: d.q50, q75: d.q75, seen: d.seen, rq50: rr.q50 });
  }
  say();

  // By period.
  say("### By period");
  say();
  say("| Period | Moves | Chance | " + engines.map(([n]) => `${n}: before 50% · random · precision`).join(" | ") + " |\n|---|---:|---:|" + engines.map(() => "---").join("|") + "|");
  const perPeriod: Record<string, { moves: number; chance: number | null; engines: { q50: number | null; hit: number | null; ci: [number, number] | null; n: number }[]; random: { q50: number }[] }> = {};
  for (const [name, y0, y1] of [...PERIODS, ...(SEALED ? [] : [VERDICT])]) {
    const idx = events.map((_, i) => i).filter((i) => yearOf(events[i].startT) >= y0 && yearOf(events[i].startT) <= y1);
    const evs = idx.map((i) => events[i]);
    const mks = idx.map((i) => mk[i]);
    const ds = engines.map(([, rs]) => det(inY(rs, y0, y1), evs, mks));
    const rr = engines.map(([, rs]) => rnd(inY(rs, y0, y1), evs, mks));
    perPeriod[name] = { moves: evs.length, chance: chanceOf(y0, y1), engines: ds.map((d) => ({ q50: d.q50, hit: d.hit, ci: d.ci, n: d.n })), random: rr.map((r) => ({ q50: r.q50 })) };
    say(`| ${name} | ${evs.length} | ${pc(perPeriod[name].chance)} | ${ds.map((d, k) => `${pc(d.q50)} · ${pc(rr[k].q50)} · ${pc(d.hit)}`).join(" | ")} |`);
  }
  say();

  // By timeframe and by detector (missed-move, EARLY or CONFIRMED readings of that group alone).
  say("### Missed-move engine by timeframe and by detector (EARLY or CONFIRMED readings of that group alone)");
  say();
  say("| Group | Readings / session | Before 25% | Before 50% | Random same count: 25% · 50% | Precision | Chance (its side) | False positives / session | MFE | MAE |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  const groups: [string, Reading[], number | null][] = [...TFS.map((tf) => [`Timeframe ${tfName(tf)}`, mmE.filter((r) => r.tf === tf), chance] as [string, Reading[], number | null]), ...FAMS.map((f) => [`${MOVE_LABEL[f]} (${MOVE_DIR[f] === 1 ? "bullish" : "bearish"})`, mmE.filter((r) => r.family === f), chanceOf(0, 9999, MOVE_DIR[f])] as [string, Reading[], number | null])];
  const groupOut: unknown[] = [];
  for (const [g, rs, ch] of groups) {
    const d = det(rs, events, mk);
    const rr = rnd(rs, events, mk);
    groupOut.push([g, d.n, d.q25, d.q50, rr.q25, rr.q50, d.hit, ch, d.fpPerSession, d.mfe, d.mae]);
    say(`| ${g} | ${(d.n / sessions).toFixed(2)} | ${pc(d.q25)} | ${pc(d.q50)} | ${pc(rr.q25)} · ${pc(rr.q50)} | ${pc(d.hit)} (${d.ci?.join("–") ?? "—"}) | ${pc(ch)} | ${d.fpPerSession} | ${d.mfe ?? "—"} | ${d.mae ?? "—"} |`);
  }
  say(`One-sided chance over all years: bullish ${pc(chanceOf(0, 9999, 1))}, bearish ${pc(chanceOf(0, 9999, -1))} (two-sided ${pc(chance)}).`);
  say();

  // Conditions and sessions: precision of confirmations made in each.
  const state = stateLookup(bars5);
  const regime = regimeByDay(dailyBars(bars5));
  const conds: [string, (at: number) => boolean][] = [["Volatile (wild)", (at) => state(at).vol === "wild"], ["Calm", (at) => state(at).vol === "calm"], ["Trending (1h ADX ≥ 25)", (at) => state(at).trend === "trending"], ["Sideways (1h ADX < 18)", (at) => state(at).trend === "sideways"], ["60-day bull", (at) => regime.get(dayOf(at)) === "bull"], ["60-day bear", (at) => regime.get(dayOf(at)) === "bear"], ["60-day sideways", (at) => regime.get(dayOf(at)) === "sideways"], ["Morning session (to 17:00 IST)", (at) => sessionOf(at) === "morning"], ["Evening session (US hours)", (at) => sessionOf(at) === "evening"]];
  say("### Precision by market condition and session (confirmations made in it; chance = every hourly close in it, both ways)");
  say();
  say("| Condition | Chance | " + engines.map(([n]) => n).join(" | ") + " |\n|---|---:|" + engines.map(() => "---:").join("|") + "|");
  const condOut: Record<string, { chance: number | null; cells: (number | null)[]; bySide: Record<string, { hit: number | null; chance: number | null }> }> = {};
  for (const [c, f] of conds) {
    const ch = hitRate(everyHour.filter((x) => f(x.at)), bars5, ev).rate;
    const cells = engines.map(([, rs]) => hitRate(conf(rs).filter((r) => f(r.at)), bars5, ev));
    const bySide: Record<string, { hit: number | null; chance: number | null }> = {};
    for (const dir of [1, -1] as const) bySide[dir] = { hit: hitRate(conf(mmC).filter((r) => r.dir === dir && f(r.at)), bars5, ev).rate, chance: hitRate(everyHour.filter((x) => x.dir === dir && f(x.at)), bars5, ev).rate };
    condOut[c] = { chance: ch, cells: cells.map((h) => h.rate), bySide };
    say(`| ${c} | ${pc(ch)} | ${cells.map((h) => `${pc(h.rate)} (${h.n})`).join(" | ")} |`);
  }
  say();

  // Integrity: a stage's own time must be the moment it first appeared in the replay (never earlier).
  const stageReadings = mm.filter((r) => r.raw !== "WATCH" || r.shownAt !== null);
  const shifted = stageReadings.filter((r) => r.shownAt !== r.at).length;
  say(`Integrity: ${stageReadings.length.toLocaleString("en-IN")} stage readings; engine's stage time different from its first appearance in the replay: **${shifted}** (must be 0). Finished candles only; levels as known before each episode.`);
  say();

  // Categories A-J (what each move looked like), with each engine's before-50% share.
  const ev60 = ev;
  const lastHour = (e: MoveEvent) => m.closeAt[Math.min(bars5.length - 1, lowerBound(t5, e.startT))] - e.startT <= 60 * MIN;
  const facts = events.map((e) => classify(ev60, e, ctx.dataGap(e) || ctx.sessionGap(e) || lastHour(e)));
  say("### Categories A–J — every major move, one category each (before half the move)");
  say();
  say("| Category | Moves | " + engines.map(([n]) => n).join(" | ") + " | Random (missed-move count) |\n|---|---:|" + engines.map(() => "---:").join("|") + "|---:|");
  const catOut: Record<string, unknown> = {};
  for (const c of CATS) {
    const idx = events.map((_, i) => i).filter((i) => facts[i].cat === c);
    if (!idx.length) continue;
    const evs = idx.map((i) => events[i]);
    const mks = idx.map((i) => mk[i]);
    const cells = engines.map(([n]) => pct(idx.filter((i) => detAll[n].first[i] && detAll[n].first[i]!.at <= mk[i][1]).length, idx.length));
    const rr = rnd(mmE, evs, mks);
    catOut[c] = { n: idx.length, cells, random: rr.q50 };
    say(`| ${c}. ${CAT_LABEL[c]} | ${idx.length} | ${cells.map(pc).join(" | ")} | ${pc(rr.q50)} |`);
  }
  say();

  // Move by move against the existing engines.
  const cross = (k: number) => {
    const a = detAll[engines[0][0]].first;
    const b = detAll[engines[k][0]].first;
    const x = { both: 0, newOnly: 0, oldOnly: 0, neither: 0 };
    events.forEach((_, i) => {
      const ea = !!a[i] && a[i]!.at <= mk[i][1];
      const eb = !!b[i] && b[i]!.at <= mk[i][1];
      if (ea && eb) x.both++;
      else if (ea) x.newOnly++;
      else if (eb) x.oldOnly++;
      else x.neither++;
    });
    return x;
  };
  const crossOut = [2, 3, 4].map((k) => ({ vs: engines[k][0], ...cross(k) }));
  for (const c of crossOut) say(`Move by move vs ${c.vs}: before half by both ${c.both} · ONLY the missed-move engine ${c.newOnly} · only the other ${c.oldOnly} · neither ${c.neither}.`);
  say();
  // Rows: major moves the new engine did not catch before half (no prices).
  say("Moves the missed-move engine did not catch before half (NROW: direction | start IST | size ATR | category | status | reason | base before half | structure | radar):");
  events.forEach((e, i) => {
    const f = detAll[engines[0][0]].first[i];
    if (f && f.at <= mk[i][1]) return;
    const r = detAll[engines[0][0]].rows[i];
    const early = (k: number) => (detAll[engines[k][0]].first[i] && detAll[engines[k][0]].first[i]!.at <= mk[i][1] ? "yes" : "no");
    say(`NROW|${e.dir === 1 ? "rally" : "selloff"}|${istText(e.startT)}|${e.size}|${facts[i].cat}|${f ? "after half" : r.status}|${r.why}|${early(2)}|${early(3)}|${early(4)}`);
  });
  say();
  log("detection done");

  // B. Options trading, through the predeclared gate.
  const families = FAMS.map((f) => ({ key: f, label: MOVE_LABEL[f], side: (MOVE_DIR[f] === 1 ? "CE" : "PE") as "CE" | "PE" }));
  const trade = tradeCells({ sym: SYM, m, news: mm, families, entryRaw: "CONFIRMED", periods: PERIODS, sealed: SEALED, bars5, releases: L.releases, state, regime, say, log, ev });

  // Verdict against the predeclared criteria (2023-26).
  say("## Verdict against the predeclared criteria (2023–26: out-of-sample for this design, not a fresh holdout)");
  say();
  const v = perPeriod[VERDICT[0]];
  const skill = (p: { engines: { q50: number | null }[]; random: { q50: number }[] }, k: number) => (p.engines[k].q50 ?? 0) - p.random[k].q50;
  const periodsWithSkill = PERIODS.filter(([n]) => perPeriod[n] && perPeriod[n].moves > 0 && skill(perPeriod[n], 0) > 0).length;
  const regimesOk = ["60-day bull", "60-day bear", "60-day sideways"].every((c) => [1, -1].every((d) => {
    const x = condOut[c].bySide[d];
    return x.hit !== null && x.chance !== null && x.hit >= x.chance;
  }));
  const checks: [string, boolean | null][] = v
    ? [
        [`before half the move ≥ matched random + ${CRITERIA.skillOverRandom} points (EARLY or CONFIRMED)`, skill(v, 0) >= CRITERIA.skillOverRandom],
        ["more skill than the base engine (each against its own matched random)", skill(v, 0) > skill(v, 2)],
        [`confirmed precision ≥ chance + ${CRITERIA.hitOverChance} points, its 95% low above chance`, v.chance !== null && (v.engines[1].hit ?? 0) >= v.chance + CRITERIA.hitOverChance && (v.engines[1].ci?.[0] ?? 0) > v.chance],
        [`skill above random in at least ${CRITERIA.periodsWithSkill} of the ${PERIODS.length} periods`, periodsWithSkill >= CRITERIA.periodsWithSkill],
        ["confirmed precision at or above its side's chance in bull, bear and sideways regimes", regimesOk],
        ["integrity: no stage time earlier than its first appearance", shifted === 0],
        ["at least one detector × timeframe passes the full options gate", trade.cells.some((c) => c.verdict.startsWith("PASSED"))],
      ]
    : [];
  for (const [n, ok] of checks) say(`- ${ok ? "✅" : "❌"} ${n}`);
  const detOk = checks.length > 0 && checks.slice(0, 6).every(([, ok]) => ok);
  const label = SEALED ? null : detOk ? (checks[6][1] ? "DETECTION IMPROVED — a cell passed the options gate; still OBSERVATION ONLY (live paper record first)" : "DETECTION IMPROVED — OPTIONS NOT VALIDATED") : "NOT VALIDATED — OBSERVATION ONLY";
  say();
  say(SEALED ? "DESIGN-PERIOD RUN: no verdict — 2023–26 not loaded." : `**${label}**`);
  say();
  const cells: Record<string, unknown> = {};
  const y0c = SEALED ? 2021 : 2023;
  for (const f of FAMS)
    for (const tf of TFS) {
      const sel = mmE.filter((r) => r.stage === "confirmed" && r.family === f && r.tf === tf && yearOf(r.at) >= y0c);
      const o = outcomes(sel, bars5, ev).filter((x) => x !== null);
      if (o.length) cells[`${f}|${SYM}|${tf}`] = { n: o.length, hit: r1((100 * o.filter((x) => x!.hit).length) / o.length), chance: chanceOf(y0c, 9999, MOVE_DIR[f]), mfe: Math.round((o.reduce((a, x) => a + x!.mfe, 0) / o.length) * 100) / 100, mae: Math.round((o.reduce((a, x) => a + x!.mae, 0) / o.length) * 100) / 100 };
    }
  const blob = JSON.stringify({ sym: SYM, to: TO, sealed: SEALED, synthetic: SYNTH, sessions, events: events.length, regularN: regular.length, chance, det: Object.fromEntries(Object.entries(detAll).map(([k, { rows: _r, first: _f, ...x }]) => [k, x])), random: rndAll, regular: regOut, perPeriod, groups: groupOut, conditions: condOut, shifted, categories: catOut, cross: crossOut, checks, label, cells, trade: { cells: trade.cells.map((c) => ({ key: c.key, n: c.all.n, wr: c.all.wr, pf: c.all.pf, avg: c.all.avg, dd: c.all.dd, verdict: c.verdict, why: c.why })), maxT: trade.maxT.slice(0, 3), pooled: trade.pooled } });
  const parts = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < parts; k++) say(`MJSON|${k + 1}|${parts}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
