// AI-BEST Radar audit runner (GitHub Actions; audit only). The radar's rules were fixed before this run and nothing
// is tuned on its results: training 2023-24, validation 2025 and out-of-sample 2026 are reported side by side as a
// consistency check. Prints only aggregates (no prices). Options are MODELLED; news and weather have no history.

import type { BestSym } from "../../frontend/src/utils/aiBest/kit";
import { kindLabel } from "../../frontend/src/utils/aiBestRadar/kit";
import { minuteBars, synthMinutes } from "../aibest/data";
import { pfs, statsV2, yearOf } from "../aibestV2/reportV2";
import { replayRadar, type Alert } from "./replayRadar";
import { bookRows, capture, captureTable, CLASSES, groupBy, quality, qualityTable } from "./reportRadar";

const sym = (process.env.LAB_MARKET ?? "CRUDEOIL") as BestSym;
const synth = process.env.LAB_SYNTH === "1";
const log = (s: string) => console.error(s);
const STAGES = ["EARLY", "DEVELOPING", "CONFIRMED", "EXTENDED"];
const PERIODS: [string, number[]][] = [
  ["TRAINING 2023-24", [2023, 2024]],
  ["VALIDATION 2025", [2025]],
  ["OUT-OF-SAMPLE 2026", [2026]],
];

async function main() {
  const t0 = Date.now();
  const end = `${process.env.LAB_TO ?? "2026-12-24"}T23:59:00Z`;
  const bars = synth ? synthMinutes(process.env.LAB_FROM ?? "2024-09-01", Number(process.env.LAB_SYNTH_DAYS || 80), sym === "CRUDEOIL" ? 6000 : 300, sym === "CRUDEOIL" ? 4 : 0.4) : await minuteBars(sym === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", process.env.LAB_FROM ?? "2022-09-01", end, log);
  const from = Math.max(bars[0].t + 40 * 86_400_000, Date.parse(`${process.env.LAB_TRADE_FROM ?? "2023-01-01"}T00:00:00+05:30`));
  const to = bars[bars.length - 1].t + 60_000;
  const run = replayRadar(sym, bars, from, to, log);
  const out: string[] = [`## AI-BEST Opportunity Radar audit — ${sym}${synth ? " (SYNTHETIC harness check — not a result)" : ""}`, ""];
  out.push(`Rules: frontend/src/utils/aiBestRadar at commit ${(process.env.GITHUB_SHA ?? "local").slice(0, 7)}, fixed before this run (nothing tuned on it). ${run.sessions} sessions, ${run.alerts.length} alerts. Prices: Dukascopy 1-minute (USD × smoothed USDINR), not MCX quotes. Options MODELLED (Black-76, tested spread, liquidity assumed) — not exchange fills. News and weather have no usable history: only the EIA report is a catalyst here.`, "");
  out.push("Alert = an opportunity of one side and setup group (reversal, breakout, momentum, continuation, catalyst) appears or reaches a new stage — the same side, group and stage again only after 15 minutes. Reference = the next minute's open. Stop = the opportunity's invalidation, kept between 0.5 and 1.5 ATR5. T1 = +1 ATR5, T2 = +2 ATR5 (before the stop; a stop and a target in the same minute count as the stop). Random = the same day, side and stop distance at a random minute.", "");
  const per = (xs: Alert[], ys: number[]) => xs.filter((a) => ys.includes(yearOf(a.t)));
  const summary: Record<string, unknown> = { sym, alerts: run.alerts.length, sessions: run.sessions };
  for (const [label, ys] of PERIODS) {
    const al = per(run.alerts, ys);
    const legs = run.legs.filter((g) => ys.includes(yearOf(g.start)));
    const minutes = ys.reduce((a, y) => a + (run.minutesByYear.get(y) ?? 0), 0);
    const sessions = Math.max(1, Math.round(minutes / 870));
    out.push(`## ${label}`, "");
    out.push(...qualityTable(`Alert quality by stage — ${label}`, STAGES.map((s) => [s, al.filter((a) => a.status === s)] as [string, Alert[]])));
    out.push(...qualityTable(`Alert quality by radar headline — ${label}`, groupBy(al, (a) => a.headline)));
    out.push(...captureTable(`Big-move capture — ${label}`, legs, al, minutes, sessions));
    out.push(`### Trading the alerts (information only) — ${label}`, "", ...bookRows(run.books, ys));
    const q = Object.fromEntries(STAGES.map((s) => [s, quality(al.filter((a) => a.status === s))]));
    const c = Object.fromEntries(CLASSES.map(([k, ok]) => [k, capture(legs, al, ok, minutes, sessions)]));
    const b = Object.fromEntries(run.books.map((bk) => {
      const ts = bk.trades.filter((t) => ys.includes(yearOf(t.at)));
      const s = statsV2(ts.map((t) => t.base));
      const rs = ts.filter((t) => t.random).map((t) => t.random!.netRs);
      return [bk.name, { n: s.n, pf: s.pf === Infinity ? 99 : s.pf, avg: s.avg, net: s.net, win: s.winPct, ravg: rs.length ? Math.round(rs.reduce((x, y) => x + y, 0) / rs.length) : null }];
    }));
    summary[label] = { quality: q, capture: c, books: b, legs: legs.length };
  }
  const recent = per(run.alerts, [2025, 2026]);
  const legsRecent = run.legs.filter((g) => yearOf(g.start) >= 2025);
  const minRecent = (run.minutesByYear.get(2025) ?? 0) + (run.minutesByYear.get(2026) ?? 0);
  out.push("## Detail, 2025-26 (validation + out-of-sample)", "");
  out.push(...qualityTable("CONFIRMED alerts by setup", groupBy(recent.filter((a) => a.status === "CONFIRMED"), (a) => kindLabel(a.kind, a.side))));
  out.push(...qualityTable("EARLY + DEVELOPING alerts by setup", groupBy(recent.filter((a) => a.status === "EARLY" || a.status === "DEVELOPING"), (a) => kindLabel(a.kind, a.side))));
  out.push("### Big moves by event type, 2025-26 — first flagged before half the move", "", "| Event type | Moves | Any live stage | CONFIRMED | Chance (any stage) |", "|---|---|---|---|---|");
  for (const ty of [...new Set(legsRecent.map((g) => g.type))].sort()) {
    const gs = legsRecent.filter((g) => g.type === ty);
    const any = capture(gs, recent, CLASSES[0][1], minRecent, 1);
    const conf = capture(gs, recent, CLASSES[2][1], minRecent, 1);
    out.push(`| ${ty} | ${gs.length} | ${(any.q50 * 100).toFixed(1)}% | ${(conf.q50 * 100).toFixed(1)}% | ${(any.chance * 100).toFixed(1)}% |`);
  }
  out.push("", `Books: CONFIRMED = the first fresh CONFIRMED alert, STRONG = the first fresh STRONG alert; one position at a time, at most 3 a day, Rs 4,000 daily loss limit, 15-minute cool-down after a stop; stop as above (a wider one than 1.5 ATR5 is skipped), T1 +1 ATR5 moves the stop to the entry, T2 +2 ATR5, 30-minute time exit. PF: ${run.books.map((bk) => `${bk.name} ${pfs(statsV2(bk.trades.map((t) => t.base)).pf)}`).join(", ")} over 2023-26.`, "");
  out.push(`Runtime ${Math.round((Date.now() - t0) / 1000)} s.`);
  console.log(out.join("\n"));
  console.log(`VJSON|${JSON.stringify(summary)}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
