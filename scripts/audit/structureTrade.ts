// Trading half of the structure-engine audit (scripts/audit/structureAudit.ts), audit only. Each detector x
// timeframe cell: its CANDIDATE readings entered 5 minutes later as at-the-money options (Black-76 MODELLED
// premiums -- no MCX option history exists), stop at the setup's stop, target T2, stop to cost at 1R, out 15
// minutes before the close, MCX expiry rule, spread both ways, 1 tick slippage each way, every charge. The
// approval GATE below was written before any result was seen; a cell must pass every line, and even then it is
// only "awaiting approval" -- nothing is switched on.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import type { Series } from "../../frontend/src/utils/radar/series";
import { FAMILY_LABEL, type SetupFamily } from "../../frontend/src/utils/structure/kit";
import { simulate, type LabSignal, type LabTrade, type Market } from "./sim";
import { mcxOptionExpiryAfter } from "./expiry";
import { maxT, selectionWalkForward, type DayCell, type YearAgg } from "./selection";
import { boot, dayOf, stats, wilson, yearOf, type Regime, type Stats } from "./forensicLib";
import type { MarketState } from "./market";
import type { Sym } from "./model";
import { lowerBound, type Reading } from "./structureLib";

export type Period = [string, number, number];
export const GATE = { trainN: 30, trainPf: 1.1, valN: 15, valPf: 1.1, oosN: 15, oosPf: 1.0, testN: 10, testPf: 1.0, pAdj: 0.1, topShare: 0.05, stressPf: 1.0 } as const;
const SIDE: Record<SetupFamily, "CE" | "PE"> = { supportReversal: "CE", resistanceBreakout: "CE", failedBreakdown: "CE", resistanceReversal: "PE", supportBreakdown: "PE", failedBreakout: "PE" };
const TFS = [5, 10, 15, 30, 60, 240];
const tfName = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
const rs = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`);
const fmt = (s: Stats) => (!s.n ? "0" : `${s.n} · ${s.wr}% · PF ${s.pf ?? (s.net > 0 ? "∞" : "—")} · ${rs(s.avg)}`);
const nets = (t: LabTrade[]) => t.map((x) => x.net);
const pfOk = (s: Stats, min: number) => s.n > 0 && s.net > 0 && (s.pf === null || s.pf >= min);

/** A detector to trade: its family key, its label and the option side its readings are bought as. */
export interface TradeFamily {
  key: string;
  label: string;
  side: "CE" | "PE";
}

interface Input {
  sym: Sym;
  m: Market;
  news: Reading[];
  /** Defaults: the structure engine's six detectors, entered at CANDIDATE (the base-engine audit passes its own). */
  families?: TradeFamily[];
  entryRaw?: string;
  periods: Period[];
  sealed: boolean;
  bars5: Bar[];
  releases: number[];
  state: (ms: number) => MarketState;
  regime: Map<number, Regime>;
  ev: Series;
  say: (s?: string) => void;
  log: (s: string) => void;
}

export function tradeCells(x: Input) {
  const { sym, m, news, periods, sealed, say, log } = x;
  const fams: TradeFamily[] = x.families ?? (Object.keys(FAMILY_LABEL) as SetupFamily[]).map((f) => ({ key: f, label: FAMILY_LABEL[f], side: SIDE[f] }));
  const entryRaw = x.entryRaw ?? "CANDIDATE";
  const opts = { expiryFn: (ms: number) => mcxOptionExpiryAfter(ms, sym), entryDelayBars: 1, slipTicks: 1 };
  const inYears = (t: LabTrade[], y0: number, y1: number) => t.filter((q) => yearOf(q.openAt) >= y0 && yearOf(q.openAt) <= y1);
  const cells = fams.flatMap((F) =>
    TFS.map((tf) => {
      const fam = F.key;
      const sigs: LabSignal[] = news
        .filter((r) => r.family === fam && r.tf === tf && r.raw === entryRaw && r.stop !== null && r.targets)
        .map((r) => ({ at: r.at, side: F.side, tag: `${fam}|${tf}`, tf, ref: r.price, stop: r.stop!, target: r.targets![1], breakevenR: 1 }));
      const base = simulate(m, sigs, opts);
      return { fam, tf, side: F.side, key: `${fam}|${sym}|${tf}`, label: `${F.label} ${tfName(tf)} ${F.side === "CE" ? "CALL" : "PUT"}`, sigs: sigs.length, base, delay: simulate(m, sigs, { ...opts, entryDelayBars: 3 }), iv: simulate(m, sigs, { ...opts, exitIvMult: 0.9 }), spread: simulate(m, sigs, { ...opts, spreadMult: 2 }) };
    }),
  );
  log("cells simulated");
  // Search-size correction over every cell with 10+ trades: daily net over every visible year.
  const days = [...new Set(x.bars5.map((b) => dayOf(b.t)))].sort((a, b) => a - b);
  const dc: DayCell[] = cells.filter((c) => c.base.length >= 10).map((c) => {
    const byDay = new Map<number, number>();
    for (const t of c.base) byDay.set(dayOf(t.openAt), (byDay.get(dayOf(t.openAt)) ?? 0) + t.net);
    return { key: c.key, approved: false, byDay };
  });
  const mt = maxT(dc, days);
  const pAdjOf = new Map(mt.map((r) => [r.key, r.pAdj]));
  const out = cells.map((c) => {
    const per = periods.map(([, y0, y1]) => stats(nets(inYears(c.base, y0, y1))));
    const all = stats(nets(c.base));
    const sorted = nets(c.base).sort((a, b) => b - a);
    const exTop = stats(sorted.slice(Math.max(1, Math.ceil(GATE.topShare * sorted.length))));
    const bt = boot(nets(c.base), 2000, 7);
    const pAdj = pAdjOf.get(c.key) ?? null;
    const sD = stats(nets(c.delay));
    const sI = stats(nets(c.iv));
    const sS = stats(nets(c.spread));
    const checks: [string, boolean | null][] = [
      [`train 2017–20: ${GATE.trainN}+ trades, PF ≥ ${GATE.trainPf}, net > 0`, !!per[0] && per[0].n >= GATE.trainN && pfOk(per[0], GATE.trainPf)],
      [`validation 2021–22: ${GATE.valN}+ trades, PF ≥ ${GATE.valPf}, net > 0`, !!per[1] && per[1].n >= GATE.valN && pfOk(per[1], GATE.valPf)],
      [`out-of-sample 2023–24: ${GATE.oosN}+ trades, PF ≥ ${GATE.oosPf}, net > 0`, sealed ? null : !!per[2] && per[2].n >= GATE.oosN && pfOk(per[2], GATE.oosPf)],
      [`untouched test 2025–26: ${GATE.testN}+ trades, PF ≥ ${GATE.testPf}, net > 0`, sealed ? null : !!per[3] && per[3].n >= GATE.testN && pfOk(per[3], GATE.testPf)],
      [`search-corrected (max-t over ${dc.length} cells) p ≤ ${GATE.pAdj}`, pAdj !== null && pAdj <= GATE.pAdj],
      ["bootstrap 95% lower bound of ₹/trade above 0", bt !== null && bt.meanLo > 0],
      ["still profitable without its best 5% of trades", exTop.n > 0 && exTop.net > 0],
      ["entry 15 minutes late: PF ≥ 1.0", pfOk(sD, GATE.stressPf)],
      ["exit IV 10% lower: PF ≥ 1.0", pfOk(sI, GATE.stressPf)],
      ["spread doubled: PF ≥ 1.0", pfOk(sS, GATE.stressPf)],
    ];
    const failed = checks.filter(([, ok]) => ok === false);
    const verdict = failed.length === 0 && !sealed ? "PASSED — awaiting approval" : "NOT VALIDATED";
    const why = failed.length ? `fails: ${failed[0][0]}${failed.length > 1 ? ` (and ${failed.length - 1} more)` : ""}` : sealed ? "holdout sealed — not judged yet" : "passed every predeclared test";
    return { key: c.key, label: c.label, fam: c.fam, tf: c.tf, side: c.side, sigs: c.sigs, per, all, ci: wilson(all.wins, all.n), boot: bt, exTop: exTop.net, pAdj, stress: { delay: sD.pf, iv: sI.pf, spread: sS.pf }, passed: checks.filter(([, ok]) => ok === true).length, checks: checks.length, verdict, why, trades: c.base };
  });

  say("## B. Trading — each detector × timeframe as at-the-money options (MODELLED premiums, after every cost)");
  say();
  say(`Entry 5 min after the ${entryRaw} candle closes, stop at the setup's stop, target T2, stop to cost at 1R, out 15 min before the close; spread both ways, 1 tick slippage each way, every MCX charge; MCX expiry rule; EIA-report windows and expiry days take no entry. Cells: trades · won % · PF · ₹/trade.${sealed ? " SEALED: 2023–26 not loaded." : ""}`);
  say();
  say(`| Cell | Signals | ${periods.map(([n]) => n).join(" | ")} | All | Tests passed | Verdict |\n|---|---:|${periods.map(() => "---").join("|")}|---|---:|---|`);
  for (const c of out) say(`| ${c.label} | ${c.sigs} | ${c.per.map(fmt).join(" | ")} | ${fmt(c.all)} | ${c.passed}/${c.checks} | ${c.verdict} — ${c.why} |`);
  say();
  say(`Search-size correction (max-t over ${dc.length} cells with 10+ trades, daily net): best ${mt[0]?.key ?? "—"} t = ${mt[0]?.t ?? "—"}, single p ${mt[0]?.pSingle ?? "—"}, adjusted p **${mt[0]?.pAdj ?? "—"}**. Cells with single p ≤ 0.05: ${mt.filter((r) => r.pSingle <= 0.05).length} (chance alone gives about ${Math.round(0.05 * dc.length)}).`);
  say();
  const pass = out.filter((c) => c.verdict.startsWith("PASSED"));
  say(`**Approved for paper testing (awaiting the trader's approval): ${pass.length ? pass.map((c) => c.label).join(", ") : "NONE"}.**`);
  say();

  // Pooled views (trades overlap in time across cells: descriptive only).
  const pool = (f: (c: (typeof out)[number]) => boolean) => out.filter(f).flatMap((c) => c.trades);
  say("### CALL vs PUT, by timeframe and by detector (all cells pooled)");
  say();
  say(`| Group | ${periods.map(([n]) => n).join(" | ")} | All · max DD |\n|---|${periods.map(() => "---").join("|")}|---|`);
  const pooled: Record<string, unknown> = {};
  const row = (g: string, t: LabTrade[]) => {
    const all = stats(nets(t.sort((a, b) => a.openAt - b.openAt)));
    say(`| ${g} | ${periods.map(([, y0, y1]) => fmt(stats(nets(inYears(t, y0, y1))))).join(" | ")} | ${fmt(all)} · DD ${rs(all.dd)} |`);
    pooled[g] = { all, per: periods.map(([, y0, y1]) => stats(nets(inYears(t, y0, y1)))) };
  };
  row("All CALL setups", pool((c) => c.side === "CE"));
  row("All PUT setups", pool((c) => c.side === "PE"));
  for (const tf of TFS) row(`Timeframe ${tfName(tf)}`, pool((c) => c.tf === tf));
  for (const F of fams) row(F.label, pool((c) => c.fam === F.key));
  say();

  // Walk-forward selection: each year, cells profitable on the past (enough trades), checked on the year before.
  const years = new Map<string, Map<number, YearAgg>>();
  for (const c of out) {
    const ym = new Map<number, YearAgg>();
    for (const t of c.trades) {
      const y = yearOf(t.openAt);
      const a = ym.get(y) ?? { n: 0, net: 0, gp: 0, gl: 0 };
      a.n++;
      a.net += t.net;
      if (t.net > 0) a.gp += t.net;
      else a.gl -= t.net;
      ym.set(y, a);
    }
    years.set(c.key, ym);
  }
  const last = periods[periods.length - 1][2];
  const wf = selectionWalkForward(out.map((c) => c.key), ["base"], (cell, _s, y) => years.get(cell)?.get(y), 2017, 2019, Math.min(last, new Date().getUTCFullYear()));
  say("### Walk-forward selection (pick on past years, check on the year before, trade the next year)");
  say();
  say(`${wf.map((w) => `${w.year}: ${w.pick ?? "nothing passed"}${w.pick ? ` → ${w.pickN} trades, ${rs(w.pickNet)}` : ""}`).join(" · ")}. Total of the picks: ${rs(wf.reduce((a, w) => a + w.pickNet, 0))}.`);
  say();

  // Market conditions (pooled per side): volatility, trend, 60-day regime, gap days, EIA days, expiry week.
  const gap = new Set<number>();
  const firstOf = new Map<number, number>();
  x.bars5.forEach((b, i) => {
    if (!firstOf.has(dayOf(b.t))) firstOf.set(dayOf(b.t), i);
  });
  const evEnds = x.ev.bars.map((b) => b.t + x.ev.tf * 60_000);
  for (const [d, i] of firstOf) {
    if (i < 1) continue;
    const j = lowerBound(evEnds, x.bars5[i].t + 1) - 1;
    if (j >= 0 && Math.abs(x.bars5[i].o - x.bars5[i - 1].c) >= 0.5 * x.ev.atr[j]) gap.add(d);
  }
  const eia = new Set(x.releases.map((r) => dayOf(r)));
  const conds: [string, (t: LabTrade) => boolean][] = [
    ["Volatility calm", (t) => x.state(t.openAt).vol === "calm"],
    ["Volatility normal", (t) => x.state(t.openAt).vol === "normal"],
    ["Volatility wild", (t) => x.state(t.openAt).vol === "wild"],
    ["Trending (1h ADX ≥ 25)", (t) => x.state(t.openAt).trend === "trending"],
    ["Sideways (1h ADX < 18)", (t) => x.state(t.openAt).trend === "sideways"],
    ["60-day bull", (t) => x.regime.get(dayOf(t.openAt)) === "bull"],
    ["60-day bear", (t) => x.regime.get(dayOf(t.openAt)) === "bear"],
    ["60-day sideways", (t) => x.regime.get(dayOf(t.openAt)) === "sideways"],
    ["Gap day (open ≥ 0.5 ATR away)", (t) => gap.has(dayOf(t.openAt))],
    ["EIA report day", (t) => eia.has(dayOf(t.openAt))],
    ["Expiry within 5 days", (t) => t.daysToExpiry <= 5],
  ];
  say("### By market condition (all cells pooled; trades · won % · PF · ₹/trade)");
  say();
  say("| Condition | CALL setups | PUT setups |\n|---|---|---|");
  const condOut: unknown[] = [];
  const calls = pool((c) => c.side === "CE");
  const puts = pool((c) => c.side === "PE");
  for (const [n, f] of conds) {
    const a = stats(nets(calls.filter(f)));
    const b = stats(nets(puts.filter(f)));
    say(`| ${n} | ${fmt(a)} | ${fmt(b)} |`);
    condOut.push([n, a, b]);
  }
  say();
  return { gate: GATE, cells: out.map(({ trades: _t, ...rest }) => rest), maxT: mt.slice(0, 10), pooled, walkForward: wf, conditions: condOut };
}
