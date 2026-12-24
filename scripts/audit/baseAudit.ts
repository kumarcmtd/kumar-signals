// Historical audit of the BASE ACCUMULATION & EARLY RALLY ENGINE (GitHub Actions only; audit only -- it changes
// nothing in the app, and the engine stays OBSERVATION ONLY whatever this finds). The engine's own code
// (frontend/src/utils/base), the live Structure Engine and the live Opportunity Radar are replayed candle by candle
// on the SAME 2017-2026 history (Dukascopy NYMEX CFD 5-minute candles in MCX hours -- a stand-in, no MCX history
// exists -- rupees at a smooth USDINR, MCX's real option-expiry rule). Kept apart, as the trader asked:
//   A  DETECTION QUALITY: major moves (3 one-hour ATRs within 12 hours from a swing point) seen before 25 / 50 /
//      75% of the move, late, or missed; hit rate against chance; movement after detection; a random detector
//      with the same readings per year; by direction, period, timeframe, detector and market condition.
//   B  OPTIONS TRADING: each detector x timeframe bought at CONFIRMED as at-the-money options (Black-76 MODELLED
//      premiums, every MCX charge, spread, slippage, 5 min late), through the same predeclared gate.
//   C  the evidence score, D the missed-rally autopsy.
// HOLDOUT: a run with LAB_TO before 2023 never loads 2023-26 (sealed); the rules are frozen before it is opened,
// once. CRITERIA below were written before any run. Prints aggregates and dated rows WITHOUT prices.

import { makeSeries, type Series } from "../../frontend/src/utils/radar/series";
import { mtfFor, type Mtf } from "../../frontend/src/utils/radar/opportunityRadar";
import { zonesAt } from "../../frontend/src/utils/radar/zones";
import { majorMoves, type MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { BASE_LABEL, DIR_OF, type BaseFamily } from "../../frontend/src/utils/base/kit";
import { loadMarket } from "./load";
import { smoothFx } from "./fx";
import { buildMarket, stateLookup } from "./market";
import { dailyBars, tfBars } from "./existing";
import { mcxOptionExpiryAfter } from "./expiry";
import { dayOf, regimeByDay, wilson, yearOf } from "./forensicLib";
import { autopsy, hitRate, lowerBound, replayNew, replayOld, summary, type AutopsyCtx, type Reading } from "./structureLib";
import { tradeCells, type Period } from "./structureTrade";
import { asClasses, firstConf, marks, outcomes, quarters, replayBase, type BaseReading } from "./baseLib";
import { moveAutopsy, randomByYear, scoreStudy } from "./baseMore";
import type { Sym } from "./model";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
const SEALED = TO < "2023-01-01";
/** Filled in when the rules are frozen, before the holdout is opened. */
const FROZEN: { commit: string | null; run: number | null } = { commit: "f8fe97a", run: 51487911693 };
/** PREDECLARED (before any run). Judged on 2023-26 only. Passing them would mean "detection improved" -- never a CALL or PUT. */
const CRITERIA = { earlyOverRandom: 5, earlyOverStructure: 0, hitOverChance: 3 } as const;
const TFS = [5, 10, 15, 30, 60, 240];
const EVENT_TF = 60;
const MIN = 60_000;
const IST_MS = 5.5 * 3600_000;
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);
const lastYear = Number(TO.slice(0, 4));
const PERIODS: Period[] = ([["2017–20 train", 2017, 2020], ["2021–22 validation", 2021, 2022], ["2023–24 out-of-sample", 2023, 2024], ["2025–26 untouched test", 2025, 2026]] as Period[]).filter(([, y0]) => y0 <= lastYear);
const tfName = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
const FAMS = Object.keys(BASE_LABEL) as BaseFamily[];
const r1 = (n: number) => Math.round(n * 10) / 10;
const pc = (n: number | null | undefined) => (n === null || n === undefined ? "—" : `${n}%`);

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
  say(`# Base accumulation & early rally engine — historical audit — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}${SEALED ? " — SEALED RUN (2023–26 not loaded)" : ""}`);
  say();
  if (!SEALED) say(FROZEN.commit ? `HOLDOUT OPENED ONCE: rules frozen at commit ${FROZEN.commit} (sealed run ${FROZEN.run}, 2017–22 only); detectors, score features and audit code unchanged since.` : "⚠️ Holdout loaded but no freeze recorded — NOT a valid out-of-sample test.");
  if (!SEALED) say();
  say(`Data: Dukascopy NYMEX CFD 5-minute candles in MCX hours (a stand-in: no MCX history is available; CFD tick volume stands in for MCX volume), rupees at a smooth USDINR, ${bars5.length.toLocaleString("en-IN")} candles, ${FROM} to ${TO}. The engine code is the app's own, replayed on finished candles only on 5m, 10m, 15m, 30m, 1h and 4h; the live Structure Engine and Opportunity Radar are replayed on exactly the same candles. Constants were fixed before this run.`);
  say();

  const base: BaseReading[] = [];
  const news: Reading[] = [];
  const olds: Reading[] = [];
  for (const tf of TFS) {
    const s = series.get(tf)!;
    for (const r of replayBase(s, trendsAt)) base.push(r);
    for (const r of replayNew(s, mtfAt)) news.push(r);
    for (const r of replayOld(s)) olds.push(r);
    log(`replayed ${tfName(tf)}: ${s.bars.length} candles`);
  }
  const sessions = new Set(bars5.map((b) => dayOf(b.t))).size;
  const ev = series.get(EVENT_TF)!;
  const events = majorMoves(ev.bars, ev.atr, EVENT_TF).filter((e) => e.s >= 40);
  const mk = marks(events, bars5, ev);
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
  const baseE = asClasses(base, true);
  const baseC = asClasses(base, false);
  const conf = (rs: Reading[]) => rs.filter((x) => x.stage === "confirmed" || x.stage === "retest");
  const engines: [string, Reading[]][] = [["Base engine — EARLY or CONFIRMED", baseE], ["Base engine — CONFIRMED only", baseC], ["Structure engine (live) — CANDIDATE", news], ["Opportunity Radar (live) — confirmed / retest", olds]];
  const everyHour = ev.bars.slice(40).flatMap((b) => [1, -1].map((dir) => ({ at: b.t + EVENT_TF * MIN, dir: dir as 1 | -1 })));
  const chanceOf = (y0: number, y1: number) => hitRate(everyHour.filter((x) => yearOf(x.at) >= y0 && yearOf(x.at) <= y1), bars5, ev).rate;
  const chance = hitRate(everyHour, bars5, ev).rate;
  // One-sided chance: in a trending stretch, readings on one side win more often by luck alone.
  const chanceSide = (dir: 1 | -1, y0 = 0, y1 = 9999) => hitRate(everyHour.filter((x) => x.dir === dir && yearOf(x.at) >= y0 && yearOf(x.at) <= y1), bars5, ev).rate;

  // One line of detection numbers for a set of readings on a set of moves.
  const det = (rs: Reading[], evs: MoveEvent[], idx: number[]) => {
    const rows = autopsy(evs, rs, ev, ctx);
    const s = summary(rows);
    const q = quarters(evs, idx.map((i) => mk[i]), firstConf(evs, rs));
    const c = conf(rs);
    const o = outcomes(c, bars5, ev).filter((x) => x !== null);
    const hit = o.length ? r1((100 * o.filter((x) => x!.hit).length) / o.length) : null;
    return { ...s, ...q, hit, ci: wilson(o.filter((x) => x!.hit).length, o.length), mfe: o.length ? Math.round((o.reduce((a, x) => a + x!.mfe, 0) / o.length) * 100) / 100 : null, mae: o.length ? Math.round((o.reduce((a, x) => a + x!.mae, 0) / o.length) * 100) / 100 : null, n: c.length, rows };
  };
  const rnd = (rs: Reading[], evs: MoveEvent[], idx: number[]) => {
    const acc = { earlyRate: 0, q25: 0, q50: 0, q75: 0, hit: 0, recall: 0 };
    for (let k = 0; k < 10; k++) {
      const d = det(randomByYear(rs, bars5, 100 + k), evs, idx);
      for (const f of Object.keys(acc) as (keyof typeof acc)[]) acc[f] += ((d[f] as number | null) ?? 0) / 10;
    }
    return Object.fromEntries(Object.entries(acc).map(([k, v]) => [k, r1(v)])) as typeof acc;
  };
  const allIdx = events.map((_, i) => i);
  log("measuring detection");

  say("## A. Detection quality — same candles, same moves, four engines and a random detector");
  say();
  say(`${events.length} major moves (3 one-hour ATRs within 12 hours from a swing point). "Before 25 / 50 / 75%": the first confirmation came before the move reached that share of its size (5-minute precision). Hit rate: the reading went 1.5 ATR its way before 1 ATR against within 12 hours (chance, every hourly close both ways: ${chance}%). MFE / MAE: average favourable / adverse move in the 12 hours after a reading, in one-hour ATRs.`);
  say();
  say("| Engine | Confirmations / session | Before 25% | Before 50% | Before 75% | Seen at all | Late | Watch only | Missed | Hit rate (95% CI) | MFE | MAE |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  const detAll: Record<string, ReturnType<typeof det>> = {};
  for (const [name, rs] of engines) {
    const d = det(rs, events, allIdx);
    detAll[name] = d;
    say(`| ${name} | ${(d.n / sessions).toFixed(1)} | ${pc(d.q25)} | ${pc(d.q50)} | ${pc(d.q75)} | ${pc(d.seen)} | ${d.late} | ${d.watch} | ${d.missed} | ${pc(d.hit)} (${d.ci?.join("–") ?? "—"}) | ${d.mfe ?? "—"} | ${d.mae ?? "—"} |`);
  }
  const rndAll: Record<string, ReturnType<typeof rnd>> = {};
  for (const [name, rs] of [engines[0], engines[2], engines[3]]) {
    const d = rnd(rs, events, allIdx);
    rndAll[name] = d;
    say(`| Random, same count per year as: ${name} | ${(detAll[name].n / sessions).toFixed(1)} | ${pc(d.q25)} | ${pc(d.q50)} | ${pc(d.q75)} | | | | | ${pc(d.hit)} | | |`);
  }
  say();
  say("Early rate (the live panels' own yardstick — confirmed before half the move, on one-hour closes): " + engines.map(([n]) => `${n} ${detAll[n].earlyRate}%`).join(" · ") + ".");
  say();
  for (const [label, dir] of [["Rallies", 1], ["Sell-offs", -1]] as const) {
    const idx = allIdx.filter((i) => events[i].dir === dir);
    const evs = idx.map((i) => events[i]);
    say(`- ${label} (${evs.length}): ` + engines.map(([n, rs]) => {
      const d = det(rs, evs, idx);
      return `${n.split(" — ")[0]}${n.includes("CONFIRMED only") ? " (confirmed only)" : ""} before 25% ${pc(d.q25)} / 50% ${pc(d.q50)} · hit ${pc(d.hit)}`;
    }).join(" · "));
  }
  say();

  // By period: the verdict is read only on 2023-26.
  say("### By period");
  say();
  say("| Period | Moves | Chance | " + engines.map(([n]) => `${n}: before 25% · 50% · hit`).join(" | ") + " | Random (base count): 25% · 50% · hit |\n|---|---:|---:|" + engines.map(() => "---").join("|") + "|---|");
  const perPeriod: Record<string, unknown> = {};
  for (const [name, y0, y1] of [...PERIODS, ...(SEALED ? [] : ([["2023–26 untouched (verdict)", 2023, 2026]] as Period[]))]) {
    const idx = allIdx.filter((i) => yearOf(events[i].startT) >= y0 && yearOf(events[i].startT) <= y1);
    const evs = idx.map((i) => events[i]);
    const inP = (rs: Reading[]) => rs.filter((r) => yearOf(r.at) >= y0 && yearOf(r.at) <= y1);
    const ds = engines.map(([, rs]) => det(inP(rs), evs, idx));
    const rr = rnd(inP(engines[0][1]), evs, idx);
    const ch = chanceOf(y0, y1);
    perPeriod[name] = { moves: evs.length, chance: ch, engines: ds.map(({ rows: _r, ...x }) => x), random: rr };
    say(`| ${name} | ${evs.length} | ${pc(ch)} | ${ds.map((d) => `${pc(d.q25)} · ${pc(d.q50)} · ${pc(d.hit)}`).join(" | ")} | ${evs.length ? `${pc(rr.q25)} · ${pc(rr.q50)} · ${pc(rr.hit)}` : "—"} |`);
  }
  say();

  // By timeframe and by detector (base engine, EARLY or CONFIRMED).
  say("### Base engine by timeframe and by detector (EARLY or CONFIRMED readings of that group alone)");
  say();
  say("| Group | Readings / session | Before 25% | Before 50% | Random same count: 25% · 50% | Hit rate | Chance (its side) | MFE | MAE |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|");
  const groups: [string, Reading[], number | null][] = [...TFS.map((tf) => [`Timeframe ${tfName(tf)}`, baseE.filter((r) => r.tf === tf), chance] as [string, Reading[], number | null]), ...FAMS.map((f) => [`${BASE_LABEL[f]} (${DIR_OF[f] === 1 ? "bullish" : "bearish"})`, baseE.filter((r) => r.family === f), chanceSide(DIR_OF[f])] as [string, Reading[], number | null])];
  const groupOut: unknown[] = [];
  for (const [g, rs, ch] of groups) {
    const d = det(rs, events, allIdx);
    const rr = rnd(rs, events, allIdx);
    groupOut.push([g, d.n, d.q25, d.q50, rr.q25, rr.q50, d.hit, ch, d.mfe, d.mae]);
    say(`| ${g} | ${(d.n / sessions).toFixed(2)} | ${pc(d.q25)} | ${pc(d.q50)} | ${pc(rr.q25)} · ${pc(rr.q50)} | ${pc(d.hit)} (${d.ci?.join("–") ?? "—"}) | ${pc(ch)} | ${d.mfe ?? "—"} | ${d.mae ?? "—"} |`);
  }
  say(`One-sided chance over all years: bullish ${pc(chanceSide(1))}, bearish ${pc(chanceSide(-1))} (two-sided ${pc(chance)}).`);
  say();

  // Market conditions: hit rate of confirmations by the state when they were made.
  const state = stateLookup(bars5);
  const regime = regimeByDay(dailyBars(bars5));
  const conds: [string, (at: number) => boolean][] = [["Volatile (wild)", (at) => state(at).vol === "wild"], ["Calm", (at) => state(at).vol === "calm"], ["Trending (1h ADX ≥ 25)", (at) => state(at).trend === "trending"], ["Sideways (1h ADX < 18)", (at) => state(at).trend === "sideways"], ["60-day bull", (at) => regime.get(dayOf(at)) === "bull"], ["60-day bear", (at) => regime.get(dayOf(at)) === "bear"], ["60-day sideways", (at) => regime.get(dayOf(at)) === "sideways"]];
  say("### Hit rate by market condition (confirmations made in that condition)");
  say();
  say("| Condition | " + engines.map(([n]) => n).join(" | ") + " |\n|---|" + engines.map(() => "---:").join("|") + "|");
  const condOut: unknown[] = [];
  for (const [c, f] of conds) {
    const cells = engines.map(([, rs]) => {
      const sel = conf(rs).filter((r) => f(r.at));
      const h = hitRate(sel, bars5, ev);
      return `${pc(h.rate)} (${h.n})`;
    });
    condOut.push([c, cells]);
    say(`| ${c} | ${cells.join(" | ")} |`);
  }
  say();

  // Integrity: a stage's time must be the moment it first appeared (never earlier).
  const early = base.filter((r) => r.raw === "EARLY" || r.raw === "CONFIRMED");
  const shifted = early.filter((r) => r.shownAt !== r.at).length;
  say(`Integrity: ${early.length.toLocaleString("en-IN")} EARLY/CONFIRMED readings; shown time earlier than first appearance: **${shifted}** (must be 0). Finished candles only; zones as known before each stage's candle.`);
  say();

  // C. score, D. autopsy, B. trading.
  const out = outcomes(base, bars5, ev);
  const score = scoreStudy(base, out, PERIODS, chance, SEALED, say);
  log("score done");
  const sRows = detAll[engines[2][0]].rows;
  const bRows = detAll[engines[0][0]].rows;
  const oRows = detAll[engines[3][0]].rows;
  const cross = (a: typeof bRows, b: typeof bRows) => {
    const x = { both: 0, aOnly: 0, bOnly: 0, neither: 0, medianDeltaMin: null as number | null };
    const dl: number[] = [];
    a.forEach((ra, i) => {
      const ea = ra.status === "early";
      const eb = b[i].status === "early";
      if (ea && eb) {
        x.both++;
        dl.push(Math.round((ra.firstConf!.at - b[i].firstConf!.at) / MIN));
      } else if (ea) x.aOnly++;
      else if (eb) x.bOnly++;
      else x.neither++;
    });
    dl.sort((p, q) => p - q);
    x.medianDeltaMin = dl.length ? dl[Math.floor(dl.length / 2)] : null;
    return x;
  };
  const vsStruct = cross(bRows, sRows);
  const vsRadar = cross(bRows, oRows);
  for (const [n, x] of [["structure engine", vsStruct], ["Opportunity Radar", vsRadar]] as const) say(`Move by move vs the ${n}: early by both ${x.both} · ONLY the base engine ${x.aOnly} · only the ${n} ${x.bOnly} · neither ${x.neither}. When both were early the base engine was a median ${x.medianDeltaMin === null ? "—" : `${Math.abs(x.medianDeltaMin)} min ${x.medianDeltaMin < 0 ? "earlier" : x.medianDeltaMin > 0 ? "later" : "(same time)"}`}.`);
  say();
  const aut = moveAutopsy(events, ev, sRows, bRows, firstConf(events, baseE), firstConf(events, news), entryOk, say);
  log("autopsy done");
  const families = FAMS.map((f) => ({ key: f, label: BASE_LABEL[f], side: (DIR_OF[f] === 1 ? "CE" : "PE") as "CE" | "PE" }));
  const trade = tradeCells({ sym: SYM, m, news: base, families, entryRaw: "CONFIRMED", periods: PERIODS, sealed: SEALED, bars5, releases: L.releases, state, regime, say, log, ev });

  // Verdict against the predeclared criteria (2023-26 only).
  say("## Verdict against the predeclared criteria (2023–26 only)");
  say();
  // "Early" = confirmed before the move reached half its size, at 5-minute precision (EARLY or CONFIRMED readings).
  const v = perPeriod["2023–26 untouched (verdict)"] as { chance: number | null; engines: { q50: number | null; hit: number | null; ci: [number, number] | null }[]; random: { q50: number } } | undefined;
  const checks: [string, boolean | null][] = v ? [
    [`before half the move ≥ random + ${CRITERIA.earlyOverRandom} points`, (v.engines[0].q50 ?? 0) >= v.random.q50 + CRITERIA.earlyOverRandom],
    ["before half the move more often than the live structure engine", (v.engines[0].q50 ?? 0) > (v.engines[2].q50 ?? 0) + CRITERIA.earlyOverStructure],
    [`confirmed hit rate ≥ chance + ${CRITERIA.hitOverChance} with its 95% low above chance`, v.chance !== null && (v.engines[1].hit ?? 0) >= v.chance + CRITERIA.hitOverChance && (v.engines[1].ci?.[0] ?? 0) > v.chance],
    ["at least one detector × timeframe passes the full trading gate", trade.cells.some((c) => c.verdict.startsWith("PASSED"))],
  ] : [];
  for (const [n, ok] of checks) say(`- ${ok ? "✅" : "❌"} ${n}`);
  const detOk = checks.length > 0 && checks.slice(0, 3).every(([, ok]) => ok);
  say();
  say(SEALED ? "SEALED RUN: no verdict — 2023–26 not loaded." : `**${detOk ? (checks[3][1] ? "DETECTION IMPROVED and a cell passed the trading gate — still OBSERVATION ONLY until the trader decides." : "DETECTION IMPROVED, but no options cell passed the trading gate — detection is not profit; it stays OBSERVATION ONLY.") : "NOT VALIDATED — it stays an observation tool and its failures are shown on the page."}**`);
  say();
  const cells: Record<string, unknown> = {};
  const y0c = SEALED ? 2021 : 2023;
  const sideChance = { 1: chanceSide(1, y0c), [-1]: chanceSide(-1, y0c) } as Record<1 | -1, number | null>;
  for (const f of FAMS)
    for (const tf of TFS) {
      const sel = early.filter((r) => r.family === f && r.tf === tf && yearOf(r.at) >= y0c);
      const o = outcomes(sel, bars5, ev).filter((x) => x !== null);
      if (o.length) cells[`${f}|${SYM}|${tf}`] = { n: o.length, hit: r1((100 * o.filter((x) => x!.hit).length) / o.length), chance: sideChance[DIR_OF[f]], mfe: Math.round((o.reduce((a, x) => a + x!.mfe, 0) / o.length) * 100) / 100, mae: Math.round((o.reduce((a, x) => a + x!.mae, 0) / o.length) * 100) / 100 };
    }
  const blob = JSON.stringify({ sym: SYM, to: TO, sealed: SEALED, synthetic: SYNTH, sessions, events: events.length, chance, det: Object.fromEntries(Object.entries(detAll).map(([k, { rows: _r, ...x }]) => [k, x])), random: rndAll, perPeriod, groups: groupOut, conditions: condOut, shifted, score: { model: score.model, ok: score.ok, note: score.note }, cross: { vsStruct, vsRadar }, autopsy: aut, checks, detOk, cells, trade: { cells: trade.cells.map((c) => ({ key: c.key, n: c.all.n, wr: c.all.wr, pf: c.all.pf, avg: c.all.avg, dd: c.all.dd, verdict: c.verdict, why: c.why })), maxT: trade.maxT.slice(0, 3), pooled: trade.pooled } });
  const parts = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < parts; k++) say(`BJSON|${k + 1}|${parts}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
