// Historical audit of the Opportunity Radar (GitHub Actions only; audit only -- it changes nothing in the app).
// The SAME radar code the page and server use (frontend/src/utils/radar) is replayed candle by candle on
// 2017-2026 history: Dukascopy NYMEX CFD 5-minute candles in MCX hours, rupees at a smooth USDINR (no 1 January
// jump), with MCX's real expiry rule for the option model. Global CFD data stands in for MCX history (none is
// available) and is labelled so. Two separate questions:
//   A  DETECTION: did the radar see major moves (predeclared: 3 one-hour ATRs within 12 hours from a swing
//      point) early, late or not at all -- and why not;
//   B  TRADING: would the confirmed readings, entered 5 min later as at-the-money options with every MCX charge,
//      have made money? (Black-76 MODELLED premiums -- no MCX option history exists.)
// One predeclared configuration, nothing tuned; every family x timeframe x side cell is reported with a
// search-size correction. Prints aggregates and dated rows without prices (the logs are public).

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { makeSeries, type Series } from "../../frontend/src/utils/radar/series";
import { mtfFor, qualityOf, scanSeries } from "../../frontend/src/utils/radar/opportunityRadar";
import { zonesAt } from "../../frontend/src/utils/radar/zones";
import { DETECT } from "../../frontend/src/utils/radar/detectors";
import { EVENTS, eventStats, majorMoves, matchEvents, precisionOf, PRECISION, type Detection, type MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { loadMarket } from "./load";
import { smoothFx } from "./fx";
import { buildMarket } from "./market";
import { tfBars } from "./existing";
import { simulate, type LabSignal, type LabTrade } from "./sim";
import { mcxOptionExpiryAfter } from "./expiry";
import { maxT, type DayCell } from "./selection";
import { dayOf, istText, stats, yearOf } from "./forensicLib";
import type { Sym } from "./model";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
const TFS = [15, 30, 60, 240];
const EVENT_TF = 60;
const MIN = 60_000;
const IST_MS = 5.5 * 3600_000;
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);
const PERIODS: [string, number, number][] = [
  ["2017–20 train", 2017, 2020],
  ["2021–22 validation", 2021, 2022],
  ["2023–26 test", 2023, 2026],
];
const rs = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`);
const inYears = <T extends { openAt: number }>(x: T[], y0: number, y1: number) => x.filter((q) => yearOf(q.openAt) >= y0 && yearOf(q.openAt) <= y1);
const line = (t: { net: number }[]) => {
  const s = stats(t.map((x) => x.net));
  return !s.n ? "0" : `${s.n} · ${s.wr}% · PF ${s.pf ?? (s.net > 0 ? "∞" : "—")} · ${rs(s.avg)} · ${rs(s.net)} · DD ${rs(s.dd)}`;
};

/** Market structure (up / down / range) at every candle of a series, from swing points known by then. */
function trendSeries(s: Series): string[] {
  const out: string[] = [];
  const highs: number[] = [];
  const lows: number[] = [];
  let k = 0;
  for (let t = 0; t < s.bars.length; t++) {
    while (k < s.piv.length && s.piv[k].known <= t) {
      (s.piv[k].kind === "high" ? highs : lows).push(s.piv[k].price);
      k++;
    }
    if (highs.length < 2 || lows.length < 2) out.push("unknown");
    else {
      const hh = highs[highs.length - 1] > highs[highs.length - 2];
      const hl = lows[lows.length - 1] > lows[lows.length - 2];
      out.push(hh && hl ? "up" : !hh && !hl ? "down" : "range");
    }
  }
  return out;
}

interface Det extends Detection {
  quality: string;
  mtf: string;
  trigger: number | null;
  invalidation: number | null;
  targets: [number, number, number] | null;
  price: number;
}

async function main() {
  log(`loading ${SYM}`);
  const L = await loadMarket(SYM, FROM, TO, SYNTH, log);
  const bars5 = smoothFx(L.bars);
  const m = buildMarket(SYM, bars5, L.releases);
  m.eventBlock = L.m.eventBlock;
  const series = new Map<number, Series>();
  for (const tf of TFS) series.set(tf, makeSeries(tfBars(bars5, tf), tf));
  const out: Record<string, unknown> = { sym: SYM, synthetic: SYNTH, to: TO, candles: bars5.length };
  say(`# Opportunity Radar historical audit — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}`);
  say();
  say(`Data: Dukascopy NYMEX CFD 5-minute candles in MCX hours (a stand-in: no MCX history is available), rupees at a smooth USDINR, ${bars5.length.toLocaleString("en-IN")} candles to ${TO}. The radar code is the app's own (frontend/src/utils/radar), replayed on finished candles only; timeframes ${TFS.map((x) => (x >= 60 ? `${x / 60}h` : `${x}m`)).join(", ")} (5m and 10m are live early-warning only and not audited). One predeclared configuration: nothing was tuned on these results.`);
  say();

  // ---------- replay: every candle of every timeframe ----------
  const trends = new Map<number, { ends: number[]; tr: string[] }>();
  for (const tf of TFS) trends.set(tf, { ends: series.get(tf)!.bars.map((b) => b.t + tf * MIN), tr: trendSeries(series.get(tf)!) });
  const trendAtTime = (tf: number, at: number) => {
    const x = trends.get(tf)!;
    let lo = 0;
    let hi = x.ends.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (x.ends[mid] <= at) lo = mid + 1;
      else hi = mid;
    }
    return lo > 0 ? x.tr[lo - 1] : "unknown";
  };
  const dets: Det[] = [];
  for (const tf of TFS) {
    const s = series.get(tf)!;
    const lastStage = new Map<string, string>();
    for (let t = 40; t < s.bars.length; t++) {
      const at = s.bars[t].t + tf * MIN;
      const { obs } = scanSeries(s, t);
      const now = new Map<string, string>();
      for (const o of obs) {
        if (!o.bias) continue;
        const key = `${o.family}|${o.zone?.id ?? o.bias}`;
        now.set(key, o.stage);
        if (lastStage.get(key) === o.stage) continue;
        const tmap: Record<number, string> = {};
        for (const h of [30, 60, 240]) if (h > tf) tmap[h] = trendAtTime(h, at);
        const mtf = mtfFor(o.bias === "CE" ? 1 : -1, tf, tmap);
        dets.push({ at, dir: o.bias === "CE" ? 1 : -1, family: o.family, state: o.state, stage: o.stage, tf, trigger: o.trigger, invalidation: o.invalidation, targets: o.targets, price: s.bars[t].c, quality: qualityOf(o.evidence, mtf), mtf });
      }
      lastStage.clear();
      for (const [k, v] of now) lastStage.set(k, v);
    }
    log(`replayed ${tf}m: ${s.bars.length} candles`);
  }
  const conf = dets.filter((d) => d.stage === "confirmed" || d.stage === "retest");
  say(`Readings recorded (first appearance of each stage): ${dets.length.toLocaleString("en-IN")}; confirmed or retest: ${conf.length.toLocaleString("en-IN")} (CE ${conf.filter((d) => d.dir === 1).length}, PE ${conf.filter((d) => d.dir === -1).length}); extended (do not chase): ${dets.filter((d) => d.stage === "extended").length.toLocaleString("en-IN")}.`);
  say();

  // ---------- A. detection quality ----------
  const ev = series.get(EVENT_TF)!;
  const events = majorMoves(ev.bars, ev.atr, EVENT_TF);
  const t5 = bars5.map((b) => b.t);
  const lb = (xs: number[], v: number) => {
    let lo = 0;
    let hi = xs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (xs[mid] < v) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const ctx = {
    dataGap: (e: MoveEvent) => {
      const n = lb(t5, e.endT) - lb(t5, e.startT);
      return n < 0.8 * ((e.e - e.s + 1) * (EVENT_TF / 5));
    },
    sessionGap: (e: MoveEvent) => {
      if (dayOf(e.startT) === dayOf(e.halfT - MIN)) return false;
      const k = lb(t5, Date.UTC(1970, 0, 1) + (dayOf(e.halfT - MIN) * 86_400_000 - IST_MS + 9 * 3600_000));
      if (k <= 0 || k >= bars5.length) return false;
      const gap = e.dir * (bars5[k].o - bars5[k - 1].c);
      return gap >= 0.5 * Math.abs((e.dir === 1 ? 1 : -1) * EVENTS.moveAtr * 0.5 * ev.atr[e.s]);
    },
    zoneNear: (e: MoveEvent) => {
      const zs = zonesAt(ev.bars, ev.r, ev.piv, ev.atr[e.s], e.s);
      return zs.some((z) => Math.abs(z.centre - e.startPrice) <= ev.atr[e.s] && z.tests >= 2);
    },
  };
  const rows = matchEvents(events, dets, EVENT_TF, ctx);
  const st = eventStats(rows);
  say("## A. Detection quality (major moves: ≥ 3 one-hour ATRs within 12 hours from a swing point)");
  say();
  say("| Period | Moves | Early (before half) | Late | Missed | Recall | Median lead |\n|---|---:|---:|---:|---:|---:|---:|");
  const per: unknown[] = [];
  for (const [n, y0, y1] of [...PERIODS, ["All years", 2017, 2026] as [string, number, number]]) {
    for (const dir of [1, -1] as const) {
      const r = rows.filter((x) => x.ev.dir === dir && yearOf(x.ev.startT) >= y0 && yearOf(x.ev.startT) <= y1);
      const s = eventStats(r);
      say(`| ${n} ${dir === 1 ? "rallies" : "sell-offs"} | ${s.n} | ${s.early} | ${s.late} | ${s.missed} | ${s.recall ?? "—"}% | ${s.medianLeadMin ?? "—"} min |`);
      per.push([n, dir, s]);
    }
  }
  say();
  say(`Why moves were missed (all years): ${Object.entries(st.reasons).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${k} ${v}`).join(" · ")}.`);
  say();
  // Precision: confirmed readings that went 1.5 ATR their way before 1 ATR against (12 one-hour candles).
  say(`### False alerts — confirmed readings that went ${PRECISION.win} ATR their way before ${PRECISION.loss} ATR against within ${PRECISION.horizon} hours`);
  say();
  say("| Family · timeframe | Readings | Right | Precision |\n|---|---:|---:|---:|");
  const fams = [...new Set(conf.map((d) => `${d.family}|${d.tf}`))].sort();
  const prec: unknown[] = [];
  for (const k of fams) {
    const [fam, tf] = k.split("|");
    const p = precisionOf(conf.filter((d) => d.family === fam && d.tf === Number(tf)), ev.bars, ev.atr);
    say(`| ${fam} · ${Number(tf) >= 60 ? `${Number(tf) / 60}h` : `${tf}m`} | ${p.n} | ${p.good} | ${p.precision ?? "—"}% |`);
    prec.push([fam, Number(tf), p]);
  }
  const pAll = precisionOf(conf, ev.bars, ev.atr);
  say(`| All confirmed readings | ${pAll.n} | ${pAll.good} | ${pAll.precision ?? "—"}% |`);
  // Chance baseline: the same test at EVERY hourly close, in both directions.
  const every: Detection[] = ev.bars.slice(40).flatMap((b) => [1, -1].map((dir) => ({ at: b.t + EVENT_TF * MIN, dir: dir as 1 | -1, family: "any", state: "any", stage: "confirmed" as const, tf: EVENT_TF })));
  const base = precisionOf(every, ev.bars, ev.atr);
  say(`| Chance baseline (every hourly close, both directions) | ${base.n} | ${base.good} | ${base.precision ?? "—"}% |`);
  for (const [label, key] of [["Setup quality", "quality"], ["Higher timeframes", "mtf"]] as const) {
    for (const v of [...new Set(conf.map((d) => d[key]))].sort()) {
      const p = precisionOf(conf.filter((d) => d[key] === v), ev.bars, ev.atr);
      say(`| ${label}: ${v} | ${p.n} | ${p.good} | ${p.precision ?? "—"}% |`);
      prec.push([`${key}:${v}`, 0, p]);
    }
  }
  const sessions = new Set(bars5.map((b) => dayOf(b.t))).size;
  say();
  say(`Confirmed readings per session: ${(conf.length / Math.max(1, sessions)).toFixed(1)} (all timeframes together; the page shows at most 4 per market).`);
  say();
  out.detection = { events: events.length, stats: st, per, precision: prec, precisionAll: pAll, baseline: base, perSession: conf.length / Math.max(1, sessions) };
  log("A done");

  // ---------- missed-opportunity report ----------
  const missed = rows.filter((r) => r.status === "missed").sort((a, b) => b.ev.size - a.ev.size);
  const expDay = (ms: number) => mcxOptionExpiryAfter(ms, SYM) - ms < 86_400_000;
  say("## Missed-opportunity report — the biggest moves the radar did not confirm in time");
  say();
  for (const dir of [1, -1] as const) {
    const top = missed.filter((r) => r.ev.dir === dir).slice(0, 10);
    say(`### Biggest missed ${dir === 1 ? "rallies" : "sell-offs"}`);
    say();
    say("| Start (IST) | Size (ATR) | Hours | Reason | Option tradable at the start |\n|---|---:|---:|---|---|");
    for (const r of top) say(`| ${istText(r.ev.startT)} | ${r.ev.size} | ${Math.round((r.ev.endT - r.ev.startT) / 3_600_000)} | ${r.reason} | ${expDay(r.ev.startT) ? "no — expiry day" : "yes (by the expiry rule)"} |`);
    say();
  }
  const late = rows.filter((r) => r.status === "late");
  say(`Late detections (after half the move): ${late.length}; detected only when extended: ${missed.filter((r) => r.reason === "Seen only after the move was already extended").length}.`);
  say();
  out.missed = missed.slice(0, 40).map((r) => ({ at: r.ev.startT, dir: r.ev.dir, size: r.ev.size, hours: Math.round((r.ev.endT - r.ev.startT) / 3_600_000), reason: r.reason, expiryDay: expDay(r.ev.startT) }));
  for (const r of missed.slice(0, 200)) say(`MROW|${r.ev.dir === 1 ? "rally" : "selloff"}|${istText(r.ev.startT)}|${r.ev.size}|${Math.round((r.ev.endT - r.ev.startT) / 3_600_000)}|${r.reason}`);
  log("missed done");

  // ---------- B. trading quality: every family x timeframe x side cell ----------
  say("## B. Trading quality — confirmed readings as at-the-money options (MODELLED premiums)");
  say();
  say(`Entry 5 min after the reading (next candle), stop at the reading's invalidation, target its T2, stop to cost at 1R, out 15 min before the close; MCX expiry rule; spread both ways and every charge. Readings flagged "do not chase" are not traded. Cells: calls · won % · PF · ₹/call · net · max DD.`);
  say();
  say(`| Cell | ${PERIODS.map(([n]) => n).join(" | ")} | All years |\n|---|---|---|---|---|`);
  const cells: { key: string; trades: LabTrade[] }[] = [];
  for (const k of fams) {
    const [fam, tf] = k.split("|");
    for (const dir of [1, -1] as const) {
      const sigs: LabSignal[] = conf
        .filter((d) => d.family === fam && d.tf === Number(tf) && d.dir === dir && d.trigger !== null && d.invalidation !== null && d.targets)
        .map((d) => ({ at: d.at, side: (dir === 1 ? "CE" : "PE") as "CE" | "PE", tag: k, tf: d.tf, ref: d.price, stop: d.invalidation!, target: d.targets![1], breakevenR: 1 }));
      if (sigs.length < 10) continue;
      const tr = simulate(m, sigs, { expiryFn: (ms) => mcxOptionExpiryAfter(ms, SYM), entryDelayBars: 1 });
      const key = `${fam} ${Number(tf) >= 60 ? `${Number(tf) / 60}h` : `${tf}m`} ${dir === 1 ? "CE" : "PE"}`;
      cells.push({ key, trades: tr });
      say(`| ${key} | ${PERIODS.map(([, y0, y1]) => line(inYears(tr, y0, y1))).join(" | ")} | ${line(tr)} |`);
    }
  }
  say();
  // Search-size correction over every cell (daily net, 2021-26).
  const days = [...new Set(bars5.filter((b) => yearOf(b.t) >= 2021).map((b) => dayOf(b.t)))].sort((a, b) => a - b);
  const dc: DayCell[] = cells.map((c) => {
    const byDay = new Map<number, number>();
    for (const t of c.trades) if (yearOf(t.openAt) >= 2021) byDay.set(dayOf(t.openAt), (byDay.get(dayOf(t.openAt)) ?? 0) + t.net);
    return { key: c.key, approved: false, byDay };
  });
  const mt = maxT(dc, days);
  say(`Search-size correction (max-t over all ${cells.length} cells, daily net 2021–26): best ${mt[0]?.key ?? "—"} t = ${mt[0]?.t ?? "—"}, single p ${mt[0]?.pSingle ?? "—"}, adjusted p **${mt[0]?.pAdj ?? "—"}**. Cells with single p ≤ 0.05: ${mt.filter((r) => r.pSingle <= 0.05).length}.`);
  say();
  out.trading = cells.map((c) => ({ key: c.key, periods: PERIODS.map(([, y0, y1]) => stats(inYears(c.trades, y0, y1).map((x) => x.net))), all: stats(c.trades.map((x) => x.net)) }));
  out.maxT = mt.slice(0, 10);
  // By year for the cells that made money in all three periods (if any).
  const steady = cells.filter((c) => PERIODS.every(([, y0, y1]) => stats(inYears(c.trades, y0, y1).map((x) => x.net)).net > 0));
  say(`Cells that made money in all three periods: ${steady.length ? steady.map((c) => c.key).join(", ") : "none"}.`);
  for (const c of steady.slice(0, 5)) {
    const ys = [...new Set(c.trades.map((t) => yearOf(t.openAt)))].sort();
    say(`- ${c.key} by year: ${ys.map((y) => `${y} ${rs(stats(inYears(c.trades, y, y).map((x) => x.net)).net)}`).join(" · ")}`);
  }
  say();
  say(`Constants (predeclared): zone merge ${0.35} ATR, distinct test ${1} ATR away, break ${0.25} ATR; defence window ${DETECT.window}, retest within ${DETECT.retestBars} candles, do-not-chase ${DETECT.extAfter} ATR after the confirming close or ${DETECT.extCandle} ATR candle; major move ${EVENTS.moveAtr} ATR within ${EVENTS.horizon} candles.`);
  const blob = JSON.stringify(out);
  const parts = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < parts; k++) say(`RJSON|${k + 1}|${parts}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
