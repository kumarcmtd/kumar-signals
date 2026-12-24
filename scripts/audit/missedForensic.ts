// MISSED-MOVE FORENSIC AUDIT (GitHub Actions only; audit only -- it changes nothing in the app). Before any new
// detector exists: every major move (3 one-hour ATRs within 12 hours from a swing point) is put in one category
// A-J (missedLib.ts) and, per category, the three live engines -- Base engine, Structure Engine, Opportunity
// Radar, replayed candle by candle on the same Dukascopy history -- are scored: caught before 25% / 50% of the
// move, late, watch only or missed; why not early; the delay to the first confirmation; whether an entry was
// still possible; the movement after that first confirmation; and that confirmation bought as a modelled
// at-the-money option after every cost. Plus the smaller "regular move" benchmark (1.5 ATR within 6 hours).
// The DESIGN run loads 2017-22 only (missed-holdout.txt), so 2023-26 never shapes the new detectors.
// Prints aggregates and dated rows WITHOUT prices (the logs are public).

import { makeSeries, type Series } from "../../frontend/src/utils/radar/series";
import { mtfFor, type Mtf } from "../../frontend/src/utils/radar/opportunityRadar";
import { zonesAt } from "../../frontend/src/utils/radar/zones";
import { majorMoves, type MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { loadMarket } from "./load";
import { smoothFx } from "./fx";
import { buildMarket } from "./market";
import { tfBars } from "./existing";
import { mcxOptionExpiryAfter } from "./expiry";
import { dayOf, istText, stats } from "./forensicLib";
import { autopsy, lowerBound, replayNew, replayOld, type AutopsyCtx, type Reading } from "./structureLib";
import { asClasses, firstConf, marks, outcomes, replayBase, type BaseReading } from "./baseLib";
import { simulate, type LabSignal } from "./sim";
import { CAT_LABEL, CATS, SHOULD, classify, movesOf, type Cat, type MoveFacts } from "./missedLib";
import type { Sym } from "./model";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
const TFS = [5, 10, 15, 30, 60, 240];
const MIN = 60_000;
const IST_MS = 5.5 * 3600_000;
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);
const pc = (n: number, d: number) => (d ? `${Math.round((1000 * n) / d) / 10}%` : "—");
const rs = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`);
const med = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : null);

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
  const mtfAt = (dir: 1 | -1, tf: number, at: number): Mtf => mtfFor(dir, tf, Object.fromEntries([30, 60, 240].filter((h) => h > tf).map((h) => [h, trendAt(h, at)])));
  say(`# Missed-move forensic audit — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}${TO < "2023-01-01" ? " — DESIGN RUN (2017–22 only; 2023–26 not loaded)" : ""}`);
  say();
  say(`Data: Dukascopy NYMEX CFD 5-minute candles in MCX hours (a stand-in: no MCX history is available), ${bars5.length.toLocaleString("en-IN")} candles, ${FROM} to ${TO}. The three live engines are the app's own code, replayed on finished candles on 5m–4h. Categories describe what happened around each move; they do not say a move was predictable.`);
  say();

  const base: BaseReading[] = [];
  const news: Reading[] = [];
  const olds: Reading[] = [];
  for (const tf of TFS) {
    const s = series.get(tf)!;
    for (const r of replayBase(s, trendsAt)) base.push(r);
    for (const r of replayNew(s, mtfAt)) news.push(r);
    for (const r of replayOld(s)) olds.push(r);
    log(`replayed ${tf}m`);
  }
  const ev = series.get(60)!;
  const t5 = bars5.map((b) => b.t);
  const day5 = bars5.map((b) => dayOf(b.t));
  const entryOk = (at: number) => {
    const e = lowerBound(t5, at) + 1;
    if (e <= 0 || e >= bars5.length || day5[e] !== day5[e - 1]) return false;
    return bars5[e].t <= m.closeAt[e] - 60 * MIN && !m.eventBlock[e] && mcxOptionExpiryAfter(bars5[e].t, SYM) - bars5[e].t >= 86_400_000;
  };
  const ctx: AutopsyCtx = {
    dataGap: (e) => lowerBound(t5, e.endT) - lowerBound(t5, e.startT) < 0.8 * ((e.e - e.s + 1) * 12),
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
  const lastHour = (e: MoveEvent) => {
    const k = Math.min(bars5.length - 1, lowerBound(t5, e.startT));
    return m.closeAt[k] - e.startT <= 60 * MIN;
  };
  const events = majorMoves(ev.bars, ev.atr, 60).filter((e) => e.s >= 40);
  const facts: MoveFacts[] = events.map((e) => classify(ev, e, ctx.dataGap(e) || ctx.sessionGap(e) || lastHour(e)));
  const mk = marks(events, bars5, ev);
  const engines: [string, Reading[]][] = [["Base engine (EARLY or CONFIRMED)", asClasses(base, true)], ["Structure engine", news], ["Opportunity Radar", olds]];
  log("classified");

  // Everything per engine, once.
  const per = engines.map(([name, rs0]) => {
    const rows = autopsy(events, rs0, ev, ctx);
    const first = firstConf(events, rs0);
    const outs = outcomes(first.map((r, i) => r ?? { at: events[i].startT, dir: events[i].dir }), bars5, ev);
    // Each first confirmation bought alone as a modelled ATM option (5 min late, 1 tick slippage, every cost).
    const trade = (idx: number[]) => {
      const sigs: LabSignal[] = idx
        .map((i) => first[i])
        .filter((r): r is Reading => !!r && r.stop !== null && !!r.targets)
        .map((r) => ({ at: r.at, side: r.dir === 1 ? "CE" : "PE", tag: name, tf: r.tf, ref: r.price, stop: r.stop!, target: r.targets![1], breakevenR: 1 }));
      return stats(simulate(m, sigs, { expiryFn: (ms) => mcxOptionExpiryAfter(ms, SYM), entryDelayBars: 1, slipTicks: 1 }).map((t) => t.net));
    };
    return { name, rows, first, outs, trade };
  });

  say("## Categories — every major move, one category each");
  say();
  say(`${events.length.toLocaleString("en-IN")} major moves. Flags (a move can have several): at a graded level ${facts.filter((f) => f.atLevel).length} · sideways before ${facts.filter((f) => f.tight).length} · displacement candle ${facts.filter((f) => f.disp).length} · V-shape ${facts.filter((f) => f.vShape).length} · stair-step ${facts.filter((f) => f.stair).length} · trend already its way ${facts.filter((f) => f.trendWith).length} · false break first ${facts.filter((f) => f.falseBreak).length} · restricted ${facts.filter((f) => f.restricted).length}.`);
  say();
  say("| Category | Moves | Rallies | Sell-offs | New detector meant for it | Base: before 50% | Structure: before 50% | Radar: before 50% |\n|---|---:|---:|---:|---|---:|---:|---:|");
  const out: Record<string, unknown> = {};
  for (const c of CATS) {
    const idx = events.map((_, i) => i).filter((i) => facts[i].cat === c);
    if (!idx.length) continue;
    const early = (k: number) => idx.filter((i) => per[k].rows[i].status === "early").length;
    say(`| ${c}. ${CAT_LABEL[c]} | ${idx.length} | ${idx.filter((i) => events[i].dir === 1).length} | ${idx.filter((i) => events[i].dir === -1).length} | ${SHOULD[c]} | ${pc(early(0), idx.length)} | ${pc(early(1), idx.length)} | ${pc(early(2), idx.length)} |`);
  }
  say();
  for (const c of CATS) {
    const idx = events.map((_, i) => i).filter((i) => facts[i].cat === c);
    if (!idx.length) continue;
    say(`### ${c}. ${CAT_LABEL[c]} — ${idx.length} moves · meant for: ${SHOULD[c]}`);
    say();
    say("| Engine | Before 25% | Before 50% | Late | Watch only | Missed | Median delay to first confirmation | Entry still possible | After first confirmation: MFE / MAE (ATR) | First confirmation as an option: trades · won · PF · ₹/trade | Main reasons when not early |\n|---|---:|---:|---:|---:|---:|---:|---:|---:|---|---|");
    const rowsOut: unknown[] = [];
    per.forEach((p) => {
      const st = (x: string) => idx.filter((i) => p.rows[i].status === x).length;
      const q25 = idx.filter((i) => p.first[i] && p.first[i]!.at <= mk[i][0]).length;
      const delays = idx.filter((i) => p.first[i]).map((i) => Math.round((p.first[i]!.at - events[i].startT) / MIN));
      const entry = idx.filter((i) => p.rows[i].status === "early" && p.rows[i].entry).length;
      const o = idx.filter((i) => p.first[i] && p.outs[i]).map((i) => p.outs[i]!);
      const mfe = o.length ? Math.round((o.reduce((a, x) => a + x.mfe, 0) / o.length) * 100) / 100 : null;
      const mae = o.length ? Math.round((o.reduce((a, x) => a + x.mae, 0) / o.length) * 100) / 100 : null;
      const tr = p.trade(idx);
      const why: Record<string, number> = {};
      for (const i of idx) if (p.rows[i].status !== "early") why[p.rows[i].why] = (why[p.rows[i].why] ?? 0) + 1;
      const top = Object.entries(why).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([w, n]) => `${w} (${n})`).join("; ") || "—";
      const md = med(delays);
      say(`| ${p.name} | ${pc(q25, idx.length)} | ${pc(st("early"), idx.length)} | ${st("late")} | ${st("watch only")} | ${st("missed")} | ${md === null ? "—" : `${md} min`} | ${pc(entry, idx.length)} | ${mfe ?? "—"} / ${mae ?? "—"} | ${tr.n} · ${tr.wr ?? "—"}% · ${tr.pf ?? "—"} · ${rs(tr.avg)} | ${top} |`);
      rowsOut.push({ engine: p.name, q25, early: st("early"), late: st("late"), watch: st("watch only"), missed: st("missed"), delay: md, entry, mfe, mae, trades: { n: tr.n, wr: tr.wr, pf: tr.pf, avg: tr.avg, net: tr.net }, why });
    });
    say();
    out[c] = { n: idx.length, rallies: idx.filter((i) => events[i].dir === 1).length, rows: rowsOut };
  }

  // The smaller, more regular moves: 1.5 ATR within 6 hours.
  const reg = movesOf(ev.bars, ev.atr, 60, 1.5, 6).filter((e) => e.s >= 40);
  const mkReg = marks(reg, bars5, ev);
  say(`## Regular moves (1.5 one-hour ATRs within 6 hours) — ${reg.length.toLocaleString("en-IN")} moves`);
  say();
  say("| Engine | Before 25% | Before 50% | Before 75% | Seen at all |\n|---|---:|---:|---:|---:|");
  const regOut: unknown[] = [];
  for (const [name, rs0] of engines) {
    const f = firstConf(reg, rs0);
    const q = [0, 1, 2].map((j) => f.filter((r, i) => r && r.at <= mkReg[i][j]).length);
    say(`| ${name} | ${pc(q[0], reg.length)} | ${pc(q[1], reg.length)} | ${pc(q[2], reg.length)} | ${pc(f.filter(Boolean).length, reg.length)} |`);
    regOut.push({ name, q, seen: f.filter(Boolean).length });
  }
  say();
  // One row per move the BASE engine did not catch early (no prices).
  say("## Moves the base engine did not catch early (FROW: direction | start IST | size ATR | category | flags | base status | base reason | structure status | radar status)");
  say();
  events.forEach((e, i) => {
    const r = per[0].rows[i];
    if (r.status === "early") return;
    const f = facts[i];
    const flags = [f.atLevel && `level ${f.levelGrade} ${f.levelDist} ATR`, f.tight && "sideways", f.disp && "displacement", f.vShape && "V", f.stair && "stairs", f.trendWith && "trend", f.falseBreak && "false break"].filter(Boolean).join(", ") || "—";
    say(`FROW|${e.dir === 1 ? "rally" : "selloff"}|${istText(e.startT)}|${e.size}|${f.cat}|${flags}|${r.status}|${r.why}|${per[1].rows[i].status}|${per[2].rows[i].status}`);
  });
  const blob = JSON.stringify({ sym: SYM, to: TO, synthetic: SYNTH, events: events.length, cats: out, regular: { n: reg.length, engines: regOut } });
  const parts = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < parts; k++) say(`FJSON|${k + 1}|${parts}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});

export type { Cat };
