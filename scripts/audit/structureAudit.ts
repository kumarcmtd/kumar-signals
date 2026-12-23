// Historical audit of the STRUCTURE ENGINE (GitHub Actions only; audit only -- it changes nothing in the app).
// The engine's own code (frontend/src/utils/structure) and the OLD Opportunity Radar are replayed candle by
// candle on the SAME 2017-2026 history: Dukascopy NYMEX CFD 5-minute candles in MCX hours (a stand-in -- no MCX
// history is available), rupees at a smooth USDINR, MCX's real option-expiry rule. Questions, kept apart:
//   A  DETECTION: major moves (predeclared: 3 one-hour ATRs within 12 hours from a swing point) seen early,
//      late, only watched, or missed -- new vs old vs a random detector with the same number of readings --
//      and the false-signal rate. Every move gets one of the trader's ten reasons.
//   B  TRADING: each detector x timeframe (side fixed by the detector) entered at its CANDIDATE as an
//      at-the-money option (Black-76 MODELLED premiums, every MCX charge, spread, 1 tick slippage, 5 min late),
//      by period: 2017-20 train, 2021-22 validation, 2023-24 out-of-sample, 2025-26 untouched test.
// HOLDOUT: a run with LAB_TO before 2023 never loads 2023-26 at all (sealed). The rules were frozen before the
// holdout was opened, once. Prints aggregates and dated rows WITHOUT prices (the logs are public).

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { makeSeries, type Series } from "../../frontend/src/utils/radar/series";
import { mtfFor, type Mtf } from "../../frontend/src/utils/radar/opportunityRadar";
import { zonesAt } from "../../frontend/src/utils/radar/zones";
import { majorMoves, type MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { FAMILY_LABEL, type SetupFamily } from "../../frontend/src/utils/structure/kit";
import { loadMarket } from "./load";
import { smoothFx } from "./fx";
import { buildMarket, stateLookup } from "./market";
import { dailyBars, tfBars } from "./existing";
import { mcxOptionExpiryAfter } from "./expiry";
import { dayOf, istText, regimeByDay, yearOf } from "./forensicLib";
import { autopsy, hitRate, lowerBound, randomLike, replayNew, replayOld, summary, WHYS, type AutopsyCtx, type Reading } from "./structureLib";
import { tradeCells, type Period } from "./structureTrade";
import type { Sym } from "./model";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
const SEALED = TO < "2023-01-01";
/** Where the rules were frozen before the holdout was opened. */
const FROZEN = { commit: "0d99684", run: 51422086469 };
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
  for (const tf of [30, 60, 240]) trends.set(tf, { ends: series.get(tf)!.bars.map((b) => b.t + tf * MIN), tr: trendSeries(series.get(tf)!) });
  const trendAt = (tf: number, at: number) => {
    const x = trends.get(tf)!;
    const i = lowerBound(x.ends, at + 1) - 1;
    return i >= 0 ? x.tr[i] : "unknown";
  };
  const mtfAt = (dir: 1 | -1, tf: number, at: number): Mtf => {
    const tmap: Record<number, string> = {};
    for (const h of [30, 60, 240]) if (h > tf) tmap[h] = trendAt(h, at);
    return mtfFor(dir, tf, tmap);
  };
  say(`# Structure engine historical audit — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}${SEALED ? " — SEALED RUN (2023–26 not loaded)" : ""}`);
  say();
  if (!SEALED) say(`HOLDOUT OPENED ONCE: the rules were frozen at commit ${FROZEN.commit} (sealed run ${FROZEN.run}, 2017–22 only); the detector, score and audit code are unchanged since, so 2023–24 and 2025–26 are a true out-of-sample and untouched test.`);
  if (!SEALED) say();
  say(`Data: Dukascopy NYMEX CFD 5-minute candles in MCX hours (a stand-in: no MCX history is available), rupees at a smooth USDINR, ${bars5.length.toLocaleString("en-IN")} candles, ${FROM} to ${TO}. The engine code is the app's own (frontend/src/utils/structure), replayed on finished candles only, on 5m, 10m, 15m, 30m, 1h and 4h; the old Opportunity Radar is replayed on exactly the same candles. Constants were fixed before this run; nothing is tuned on its results.`);
  say();

  const news: Reading[] = [];
  const olds: Reading[] = [];
  for (const tf of TFS) {
    const s = series.get(tf)!;
    // Appended one by one: spreading hundreds of thousands of readings as arguments overflows the call stack.
    for (const r of replayNew(s, mtfAt)) news.push(r);
    for (const r of replayOld(s)) olds.push(r);
    log(`replayed ${tfName(tf)}: ${s.bars.length} candles`);
  }
  const sessions = new Set(bars5.map((b) => dayOf(b.t))).size;
  const conf = (r: Reading[]) => r.filter((x) => x.stage === "confirmed" || x.stage === "retest");

  // ---------- A. detection ----------
  const ev = series.get(EVENT_TF)!;
  const events = majorMoves(ev.bars, ev.atr, EVENT_TF).filter((e) => e.s >= 40);
  const t5 = bars5.map((b) => b.t);
  const day5 = bars5.map((b) => dayOf(b.t));
  const ctx: AutopsyCtx = {
    dataGap: (e) => lowerBound(t5, e.endT) - lowerBound(t5, e.startT) < 0.8 * ((e.e - e.s + 1) * (EVENT_TF / 5)),
    sessionGap: (e) => {
      if (dayOf(e.startT) === dayOf(e.halfT - MIN)) return false;
      const k = lowerBound(t5, dayOf(e.halfT - MIN) * 86_400_000 - IST_MS + 9 * 3600_000);
      if (k <= 0 || k >= bars5.length) return false;
      return e.dir * (bars5[k].o - bars5[k - 1].c) >= 0.75 * ev.atr[e.s];
    },
    entryOk: (at) => {
      const e = lowerBound(t5, at) + 1;
      if (e <= 0 || e >= bars5.length || day5[e] !== day5[e - 1]) return false;
      return bars5[e].t <= m.closeAt[e] - 60 * MIN && !m.eventBlock[e] && mcxOptionExpiryAfter(bars5[e].t, SYM) - bars5[e].t >= 86_400_000;
    },
    zoneNear: (e) => zonesAt(ev.bars, ev.r, ev.piv, ev.atr[e.s], e.s).some((z) => z.role === (e.dir === 1 ? "support" : "resistance") && Math.abs((e.dir === 1 ? z.upper : z.lower) - e.startPrice) <= ev.atr[e.s]),
    levelExisted: (e) => ev.piv.filter((p) => p.i < e.s && p.i >= e.s - 300 && Math.abs(p.price - e.startPrice) <= ev.atr[e.s]).length >= 2,
  };
  const rowsNew = autopsy(events, news, ev, ctx);
  const rowsOld = autopsy(events, olds, ev, ctx);
  const rnd = (rs: Reading[]) => {
    const acc = { recall: 0, early: 0, hit: 0 };
    for (let k = 0; k < 10; k++) {
      const r = randomLike(rs, bars5, 100 + k);
      const st = summary(autopsy(events, r, ev, ctx));
      acc.recall += (st.recall ?? 0) / 10;
      acc.early += (st.earlyRate ?? 0) / 10;
      acc.hit += (hitRate(r, bars5, ev).rate ?? 0) / 10;
    }
    return { recall: Math.round(acc.recall * 10) / 10, early: Math.round(acc.early * 10) / 10, hit: Math.round(acc.hit * 10) / 10 };
  };
  const rndNew = rnd(news);
  const rndOld = rnd(olds);
  log("A matched");
  const everyHour = ev.bars.slice(40).flatMap((b) => [1, -1].map((dir) => ({ at: b.t + EVENT_TF * MIN, dir: dir as 1 | -1 })));
  const chance = hitRate(everyHour, bars5, ev);
  say("## A. Detection — new engine vs old radar vs a random detector, same candles");
  say();
  say("| Engine | Moves | Early | Late | Watched only | Missed | Recall | Early rate | Share of move left at confirmation | Confirmed readings / session | Hit rate (right ÷ readings) |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  const line = (name: string, rows: typeof rowsNew, rs: Reading[]) => {
    const s = summary(rows);
    const h = hitRate(conf(rs), bars5, ev);
    say(`| ${name} | ${s.n} | ${s.early} | ${s.late} | ${s.watch} | ${s.missed} | ${s.recall}% | ${s.earlyRate}% | ${s.medianLeft === null ? "—" : `${Math.round(s.medianLeft * 100)}%`} | ${(conf(rs).length / sessions).toFixed(1)} | ${h.rate ?? "—"}% |`);
    return { ...s, hit: h.rate, perSession: Math.round((conf(rs).length / sessions) * 10) / 10 };
  };
  const detNew = line("New structure engine (CANDIDATE)", rowsNew, news);
  const detOld = line("Old radar (confirmed / retest)", rowsOld, olds);
  say(`| Random, same count as new | ${events.length} | | | | | ${rndNew.recall}% | ${rndNew.early}% | | ${detNew.perSession} | ${rndNew.hit}% |`);
  say(`| Random, same count as old | ${events.length} | | | | | ${rndOld.recall}% | ${rndOld.early}% | | ${detOld.perSession} | ${rndOld.hit}% |`);
  say(`| Chance (every hourly close, both directions) | | | | | | | | | | ${chance.rate}% |`);
  say();
  const watchNew = news.filter((x) => x.stage === "watch");
  const hw = hitRate(watchNew, bars5, ev);
  say(`New engine WATCH/EARLY readings: ${(watchNew.length / sessions).toFixed(1)} a session, hit rate ${hw.rate ?? "—"}% (a watch is not an entry). False-signal rate = 100% − hit rate.`);
  say();
  for (const [label, rows] of [["rallies", 1], ["sell-offs", -1]] as const) {
    const a = summary(rowsNew.filter((x) => x.ev.dir === rows));
    const b = summary(rowsOld.filter((x) => x.ev.dir === rows));
    say(`- ${label}: new early ${a.earlyRate ?? "—"}% / recall ${a.recall ?? "—"}% · old early ${b.earlyRate ?? "—"}% / recall ${b.recall ?? "—"}%`);
  }
  for (const [name, y0, y1] of PERIODS) {
    const a = summary(rowsNew.filter((x) => yearOf(x.ev.startT) >= y0 && yearOf(x.ev.startT) <= y1));
    const b = summary(rowsOld.filter((x) => yearOf(x.ev.startT) >= y0 && yearOf(x.ev.startT) <= y1));
    say(`- ${name}: ${a.n} moves · new early ${a.earlyRate ?? "—"}% (recall ${a.recall ?? "—"}%) · old early ${b.earlyRate ?? "—"}% (recall ${b.recall ?? "—"}%)`);
  }
  say();
  say("### Hit rate of new CANDIDATE readings by detector, timeframe and structural score");
  say();
  say("| Group | Readings | Right | Hit rate |\n|---|---:|---:|---:|");
  const hitRows: unknown[] = [];
  const groups: [string, Reading[]][] = [
    ...(Object.keys(FAMILY_LABEL) as SetupFamily[]).map((f) => [FAMILY_LABEL[f], conf(news).filter((x) => x.family === f)] as [string, Reading[]]),
    ...TFS.map((tf) => [`Timeframe ${tfName(tf)}`, conf(news).filter((x) => x.tf === tf)] as [string, Reading[]]),
    ...([[0, 40], [40, 60], [60, 80], [80, 101]] as const).map(([lo, hi]) => [`Score ${lo}–${hi === 101 ? 100 : hi - 1}`, conf(news).filter((x) => (x.score ?? -1) >= lo && (x.score ?? -1) < hi)] as [string, Reading[]]),
  ];
  for (const [g, rs] of groups) {
    const h = hitRate(rs, bars5, ev);
    say(`| ${g} | ${h.n} | ${h.good} | ${h.rate ?? "—"}% |`);
    hitRows.push([g, h]);
  }
  say();

  // ---------- autopsy ----------
  say("## Missed-opportunity autopsy — every major move, one reason each (new engine; old in brackets)");
  say();
  const sn = summary(rowsNew);
  const so = summary(rowsOld);
  say("| Reason | New | Old |\n|---|---:|---:|");
  for (const w of WHYS) say(`| ${w}${w === "Higher timeframe filter blocked" ? " (neither engine hides a setup for a higher-timeframe conflict)" : w === "Strategy not validated" ? " (seen early with an entry, but no approved strategy to trade it)" : ""} | ${w === "Strategy not validated" ? rowsNew.filter((x) => x.status === "early" && x.entry).length : sn.why[w] ?? 0} | ${w === "Strategy not validated" ? rowsOld.filter((x) => x.status === "early" && x.entry).length : so.why[w] ?? 0} |`);
  say();
  say(`New engine: early ${sn.early} (entry available ${sn.entry}), late ${sn.late}, watched only ${sn.watch}, missed ${sn.missed}. Old: early ${so.early} (entry ${so.entry}), late ${so.late}, watched ${so.watch}, missed ${so.missed}.`);
  say();
  // Move by move on the same events: which engine was early, and by how much when both were.
  const cross = { both: 0, newOnly: 0, oldOnly: 0, neither: 0, medianDeltaMin: null as number | null };
  const deltas: number[] = [];
  rowsNew.forEach((a, i) => {
    const b = rowsOld[i];
    const ea = a.status === "early";
    const eb = b.status === "early";
    if (ea && eb) {
      cross.both++;
      deltas.push(Math.round((a.firstConf!.at - b.firstConf!.at) / MIN));
    } else if (ea) cross.newOnly++;
    else if (eb) cross.oldOnly++;
    else cross.neither++;
  });
  deltas.sort((x, y) => x - y);
  cross.medianDeltaMin = deltas.length ? deltas[Math.floor(deltas.length / 2)] : null;
  say(`Move by move (same ${events.length} moves): early by both ${cross.both} · ONLY the new engine ${cross.newOnly} (newly caught early) · only the old radar ${cross.oldOnly} · neither ${cross.neither}. When both were early, the new engine confirmed a median ${cross.medianDeltaMin === null ? "—" : `${Math.abs(cross.medianDeltaMin)} min ${cross.medianDeltaMin > 0 ? "later" : cross.medianDeltaMin < 0 ? "earlier" : "(same time)"}`}.`);
  say();
  const lag = (r: Reading | null, e: MoveEvent) => (r ? Math.round((r.at - e.startT) / MIN) : "");
  for (const x of rowsNew) say(`EROW|${x.ev.dir === 1 ? "rally" : "selloff"}|${istText(x.ev.startT)}|${x.firstConf?.tf ?? x.firstWatch?.tf ?? ""}|${x.mfeAtr}|${x.mfePct}|${lag(x.firstWatch, x.ev)}|${lag(x.firstConf, x.ev)}|${x.status}|${x.entry ? "yes" : "no"}|${x.why}`);
  log("autopsy done");

  // ---------- B. trading ----------
  const state = stateLookup(bars5);
  const regime = regimeByDay(dailyBars(bars5));
  const trade = tradeCells({ sym: SYM, m, news, periods: PERIODS, sealed: SEALED, bars5, releases: L.releases, state, regime, say, log, ev });
  const blob = JSON.stringify({ sym: SYM, to: TO, sealed: SEALED, synthetic: SYNTH, sessions, events: events.length, detNew, detOld, rndNew, rndOld, chance: chance.rate, watchHit: hw.rate, watchPerSession: Math.round((watchNew.length / sessions) * 10) / 10, hitRows, whyNew: sn.why, whyOld: so.why, cross, trade });
  const parts = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < parts; k++) say(`SJSON|${k + 1}|${parts}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

export type { Bar };
