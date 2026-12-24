// AI-BEST backtest runner (GitHub Actions; audit only). One market per job (LAB_MARKET). Rules: the AI-BEST code at
// the commit this runs (frontend/src/utils/aiBest) -- nothing is tuned here. Prints ONLY aggregates and the gate
// (these logs are public): no prices, no rows of candles.

import type { BestSym } from "../../frontend/src/utils/aiBest/kit";
import { SETUP_LABEL } from "../../frontend/src/utils/aiBest/kit";
import { minuteBars, synthMinutes } from "./data";
import { replayMarket, type Trade } from "./replay";
import { detection, gate, groupBy, pfs, stats, table, yearOf } from "./report";

const IST = 5.5 * 3600_000;
const sym = (process.env.LAB_MARKET ?? "CRUDEOIL") as BestSym;
const fromIso = process.env.LAB_FROM ?? "2023-01-01";
const toIso = process.env.LAB_TO ?? "2026-12-24";
const synth = process.env.LAB_SYNTH === "1";
const log = (s: string) => console.error(s);

async function main() {
  const t0 = Date.now();
  const bars = synth ? synthMinutes(fromIso, Number(process.env.LAB_SYNTH_DAYS || 60), sym === "CRUDEOIL" ? 6000 : 300, sym === "CRUDEOIL" ? 4 : 0.4) : await minuteBars(sym === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", fromIso, `${toIso}T23:59:00Z`, log);
  if (bars.length < 10_000) throw new Error(`only ${bars.length} one-minute candles -- not enough to test`);
  // Trades start after at least 40 days of warm-up (and not before LAB_TRADE_FROM).
  const from = Math.max(bars[0].t + 40 * 86_400_000, process.env.LAB_TRADE_FROM ? Date.parse(`${process.env.LAB_TRADE_FROM}T00:00:00Z`) : 0);
  const run = replayMarket(sym, bars, from, bars[bars.length - 1].t + 60_000, log);
  const tr = run.trades;
  const out: string[] = [];
  out.push(`## AI-BEST backtest — ${sym}${synth ? " (SYNTHETIC harness check — not a result)" : ""}`, "");
  out.push(`Rules: frontend/src/utils/aiBest at commit ${(process.env.GITHUB_SHA ?? "local").slice(0, 7)} (nothing tuned here). Data: Dukascopy 1-minute (CFD on the front NYMEX contract) in MCX hours, rupees at a smoothed USDINR; ${run.sessions} sessions, ${run.minutes} minutes replayed from ${new Date(from + IST).toISOString().slice(0, 10)} to ${toIso}.`);
  out.push("Options are MODELLED (Black-76 at realized-volatility IV, tested half-spread, assumed liquid). News and weather have no usable history: the catalyst score is neutral except after EIA reports. Entry at the next minute's open; stop / target / time exit / 15 min before the close on 1-minute candles; every MCX charge.", "");
  const all = stats(tr.map((t) => t.base));
  out.push("### All trades (base execution)", "", "| Trades | Win % | PF | Net Rs | Avg Rs | Avg win | Avg loss | Max drawdown Rs | Avg hold min | Exits |", "|---|---|---|---|---|---|---|---|---|---|");
  out.push(`| ${all.n} | ${all.winPct} | ${pfs(all.pf)} | ${all.net} | ${all.avg} | ${all.avgWin} | ${all.avgLoss} | ${all.maxDd} | ${all.hold} | ${Object.entries(all.exits).map(([k, v]) => `${k} ${v}`).join(", ")} |`, "");
  out.push(`Trades per session: ${(all.n / Math.max(1, run.sessions)).toFixed(2)}. Passing detections (before the one-open-trade and daily limits): ${run.detects.length}.`, "");
  out.push(...table("By year (walk-forward: 2025 = validation, 2026 = test)", groupBy(tr, (t) => yearOf(t.at))));
  out.push(...table("By setup (descriptive only)", groupBy(tr, (t) => SETUP_LABEL[t.setup])));
  out.push(...table("By timeframe", groupBy(tr, (t) => `${t.tf}m`)));
  out.push(...table("By side", groupBy(tr, (t) => t.side)));
  out.push(...table("By entry hour (IST)", groupBy(tr, (t) => { const h = new Date(t.at + IST).getUTCHours(); return h < 12 ? "09-12" : h < 15 ? "12-15" : h < 18 ? "15-18" : h < 21 ? "18-21" : "21-close"; })));
  const ivs = tr.map((t) => t.iv).sort((a, b) => a - b);
  const q = (p: number) => ivs[Math.floor(p * (ivs.length - 1))] ?? 0;
  out.push(...table("By volatility (implied-vol tercile of these trades)", groupBy(tr, (t) => (t.iv <= q(1 / 3) ? "1 calm" : t.iv <= q(2 / 3) ? "2 normal" : "3 wild"))));
  out.push(...table("EIA report days vs other days", groupBy(tr, (t) => (t.eia ? "EIA day" : "other day"))));
  out.push(...table("By score", groupBy(tr, (t) => (t.score >= 85 ? "85+ Strong" : "75-84 Good"))));
  const recent = tr.filter((t) => yearOf(t.at) >= 2025);
  const st = stats(recent.flatMap((t) => (t.stress ? [t.stress] : [])));
  const rd = stats(recent.flatMap((t) => (t.random ? [t.random] : [])));
  out.push("### Execution stress and random timing (2025-26)", "", "| Run | Trades | Win % | PF | Net Rs | Avg Rs |", "|---|---|---|---|---|---|");
  const bs = stats(recent.map((t) => t.base));
  for (const [k, s] of [["Engine (base)", bs], ["Stress: 2× spread, 1 min later, exit IV −10%", st], ["Matched random timing", rd]] as const) out.push(`| ${k} | ${s.n} | ${s.winPct} | ${pfs(s.pf)} | ${s.net} | ${s.avg} |`);
  out.push("");
  const det = detection(run);
  out.push("### Early detection of big moves (zig-zag legs of 3+ five-minute ATRs within a session)", "", `Legs: ${det.legs}. Caught before half the move: ${det.early}%. Caught after half: ${det.late}%. Missed: ${det.missed}%. False signals (stopped out): ${all.n ? Math.round(((all.exits.stop ?? 0) / all.n) * 1000) / 10 : 0}% of trades.`, "");
  out.push("### Why TRIGGERED setups were not taken (first failed check, minutes)", "");
  for (const [k, v] of [...run.fails.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8)) out.push(`- ${k}: ${v}`);
  out.push("");
  const g = gate(tr);
  out.push("### Predeclared gate", "", "| Check | Result | Value |", "|---|---|---|");
  for (const l of g.lines) out.push(`| ${l.label} | ${l.ok ? "PASS" : "FAIL"} | ${l.value} |`);
  out.push("", `**VERDICT ${sym}: ${g.validated ? "VALIDATED (paper, modelled options)" : "NOT VALIDATED"}**`, "");
  out.push("### Score of TRIGGERED setups (best one each minute)", "", "| Score | Minutes |", "|---|---|");
  for (const [b, n] of [...run.scoreBins.entries()].sort((x, y) => y[0] - x[0])) out.push(`| ${b}-${b + 4} | ${n} |`);
  out.push("", `Average points: ${[...run.parts.entries()].map(([k, [s, n]]) => `${k} ${(s / Math.max(1, n)).toFixed(1)}`).join(", ")}.`, "");
  const low = run.tradesLow;
  const ls = stats(low.map((t) => t.base));
  const lg = gate(low);
  out.push("### Descriptive only — NOT the live rule: every check the same, score 65+ instead of 75+", "", "The backtest has no news or weather history, so the catalyst part sits at its neutral 8 of 25 and a setup needs 67 of the other 75 points to reach 75. This book shows whether the price-action layer alone has an edge. It is never used to validate the live rule.", "");
  out.push(`All: ${ls.n} trades, win ${ls.winPct}%, PF ${pfs(ls.pf)}, net Rs ${ls.net}, avg Rs ${ls.avg}, avg hold ${ls.hold} min.`, "");
  out.push(...table("Score 65+ by year", groupBy(low, (t) => yearOf(t.at))));
  out.push(...table("Score 65+ by setup", groupBy(low, (t) => SETUP_LABEL[t.setup])));
  out.push("| Same gate, applied to the score 65+ book (descriptive) | Result | Value |", "|---|---|---|");
  for (const l of lg.lines) out.push(`| ${l.label} | ${l.ok ? "pass" : "fail"} | ${l.value} |`);
  out.push("", `Runtime ${Math.round((Date.now() - t0) / 1000)} s.`);
  console.log(out.join("\n"));
  const yr = (y: number) => { const s = stats(tr.filter((t: Trade) => yearOf(t.at) === y).map((t) => t.base)); return { n: s.n, pf: s.pf === Infinity ? 99 : s.pf, net: s.net }; };
  console.log(`BJSON|${JSON.stringify({ sym, synth, sessions: run.sessions, n: all.n, winPct: all.winPct, pf: all.pf === Infinity ? 99 : all.pf, net: all.net, avg: all.avg, hold: all.hold, y2023: yr(2023), y2024: yr(2024), y2025: yr(2025), y2026: yr(2026), stressPf: st.pf === Infinity ? 99 : st.pf, randomAvg: rd.avg, engineAvg: bs.avg, early: det.early, late: det.late, missed: det.missed, stopPct: all.n ? Math.round(((all.exits.stop ?? 0) / all.n) * 1000) / 10 : 0, gate: g.lines.map((l) => [l.ok, l.value]), validated: g.validated, low: { n: ls.n, winPct: ls.winPct, pf: ls.pf === Infinity ? 99 : ls.pf, net: ls.net, avg: ls.avg, gate: lg.lines.map((l) => l.ok) } })}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
