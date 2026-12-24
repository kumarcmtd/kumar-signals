// AI-BEST V2 audit runner (GitHub Actions; audit only). STAGE=train: 2023-24 only (the download stops at 31 Dec
// 2024), every engine x threshold book, the predeclared selection -> thresholds to freeze. STAGE=final: the FROZEN
// thresholds (frontend/src/utils/aiBestV2/thresholds.ts) against the existing engine on 2023-26 -- validation 2025,
// holdout 2026 -- the gate, big-move capture by event type, and dated per-move rows (no prices).

import type { BestSym } from "../../frontend/src/utils/aiBest/kit";
import { ENGINE_NAME, OPP_LABEL, type EngineId, type OppId } from "../../frontend/src/utils/aiBestV2/kit";
import { THRESHOLD_GRID, THRESHOLDS } from "../../frontend/src/utils/aiBestV2/thresholds";
import { minuteBars, synthMinutes } from "../aibest/data";
import type { Leg } from "./legs";
import { newBook, replayV2, type Book, type RunV2, type TradeV2 } from "./replayV2";
import { bootLowV2, capture50, captureRow, firstSeen, groupV2, pct, pfs, randomCapture50, selectThreshold, statsV2, tableV2, yearOf } from "./reportV2";

const STAGE = (process.env.STAGE ?? "train") as "train" | "final";
const sym = (process.env.LAB_MARKET ?? "CRUDEOIL") as BestSym;
const synth = process.env.LAB_SYNTH === "1";
const IST = 5.5 * 3600_000;
const TRAIN_END = Date.parse("2025-01-01T00:00:00+05:30");
const log = (s: string) => console.error(s);
const ENG: EngineId[] = ["A", "B", "C"];
const hm = (ms: number) => new Date(ms + IST).toISOString().slice(11, 16);
/** Every change made after looking at a training result is listed here (training data only, never 2025-26). */
const ROUNDS = "Training round 2. Round 1 (run 51542530019, rules 4462ad2) lost in every book and Engine B was 'confirmed' in about half of all session minutes. Round 2 noise fixes: Engine B uses only strong zones (60+), the nearest one each way, on 3m / 5m only; Engine A breaks need range expansion AND volume; stops at least 0.5 ATR5. No other change.";
const KINDS: [string, string][] = [
  ["old:raw", "Existing engine: any TRIGGERED setup (before its checks)"],
  ["old:pass", "Existing engine: passed every check (its real signals)"],
  ["A:conf", "V2 Engine A confirmed"],
  ["B:conf", "V2 Engine B confirmed"],
  ["C:conf", "V2 Engine C confirmed (EIA only in history)"],
  ["V2:conf", "V2 any engine confirmed"],
  ["V2:ready", "V2 confirmed AND option / plan checks passed"],
];

function captureTable(run: RunV2, legs: Leg[], title: string, minutes: number): string[] {
  const out = [`### ${title}`, "", `Big moves: ${legs.length}. "Chance" = a random detector switched on in the same share of session minutes (per side) as that detector.`, "", "| Detector | Before 25% | Before 50% | Before 75% | Never inside the move | Minutes on (per side) | Chance before 50% |", "|---|---|---|---|---|---|---|"];
  for (const [k, label] of KINDS) {
    const r = randomCapture50(run, legs, k, minutes);
    out.push(`| ${label} | ${captureRow(run, legs, k)} | ${pct(r.coverage * 1000, 1000)} | ${pct(r.chance * 1000, 1000)} |`);
  }
  out.push("", "| Event type | Moves | Existing engine before 50% | V2 confirmed before 50% | V2 ready before 50% |", "|---|---|---|---|---|");
  for (const ty of [...new Set(legs.map((g) => g.type))].sort()) {
    const gs = legs.filter((g) => g.type === ty);
    out.push(`| ${ty} | ${gs.length} | ${pct(capture50(run, gs, "old:pass") * gs.length, gs.length)} | ${pct(capture50(run, gs, "V2:conf") * gs.length, gs.length)} | ${pct(capture50(run, gs, "V2:ready") * gs.length, gs.length)} |`);
  }
  return [...out, ""];
}

const statRow = (name: string, ts: TradeV2[]) => {
  const s = statsV2(ts.map((t) => t.base));
  return `| ${name} | ${s.n} | ${s.winPct} | ${pfs(s.pf)} | ${s.net} | ${s.avg} | ${s.maxDd} | ${s.hold} | ${Object.entries(s.exits).map(([k, v]) => `${k} ${v}`).join(", ")} |`;
};
const STAT_HEAD = ["| Book | Trades | Win % | PF | Net Rs | Avg Rs | Max drawdown Rs | Avg hold min | Exits |", "|---|---|---|---|---|---|---|---|---|"];

async function main() {
  const t0 = Date.now();
  const end = STAGE === "train" ? "2024-12-31T23:59:00Z" : `${process.env.LAB_TO ?? "2026-12-24"}T23:59:00Z`;
  const bars = synth ? synthMinutes(process.env.LAB_FROM ?? "2024-09-01", Number(process.env.LAB_SYNTH_DAYS || 60), sym === "CRUDEOIL" ? 6000 : 300, sym === "CRUDEOIL" ? 4 : 0.4) : await minuteBars(sym === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", process.env.LAB_FROM ?? "2022-09-01", end, log);
  const from = Math.max(bars[0].t + 40 * 86_400_000, Date.parse(`${process.env.LAB_TRADE_FROM ?? "2023-01-01"}T00:00:00+05:30`));
  const to = STAGE === "train" ? Math.min(TRAIN_END, bars[bars.length - 1].t + 60_000) : bars[bars.length - 1].t + 60_000;
  const frozen = THRESHOLDS[sym];
  const mk = (): Book[] => {
    if (STAGE === "train") return ENG.flatMap((e, i) => THRESHOLD_GRID.map((th, j) => newBook(`${e}≥${th}`, { [e]: th }, 1000 + 10 * i + j)));
    const books = ENG.filter((e) => frozen[e] !== null).map((e, i) => newBook(`V2 ${e} (≥${frozen[e]})`, { [e]: frozen[e] as number }, 2000 + i));
    const th: Partial<Record<EngineId, number>> = {};
    for (const e of ENG) if (frozen[e] !== null) th[e] = frozen[e] as number;
    if (Object.keys(th).length) books.unshift(newBook("V2 combined", th, 3000));
    // No threshold passed training: the engines are DETECTION ONLY. Their unfiltered books are still replayed on
    // 2025-26 FOR INFORMATION (never for the gate, never for choosing anything).
    if (!Object.keys(th).length) books.push(newBook("INFO V2 all engines, no threshold", { A: 0, B: 0, C: 0 }, 4000), ...ENG.map((e, i) => newBook(`INFO V2 ${e}, no threshold`, { [e]: 0 }, 4100 + i)));
    return books;
  };
  const run = replayV2(sym, bars, from, to, mk, log);
  const out: string[] = [`## AI-BEST V2 audit — ${sym} — stage ${STAGE}${synth ? " (SYNTHETIC harness check — not a result)" : ""}`, ""];
  out.push(ROUNDS, "");
  out.push(`Rules: frontend/src/utils/aiBestV2 at commit ${(process.env.GITHUB_SHA ?? "local").slice(0, 7)}. ${run.sessions} sessions, ${run.minutes} minutes from ${new Date(from + IST).toISOString().slice(0, 10)} to ${new Date(to + IST).toISOString().slice(0, 10)}. Options MODELLED (Black-76, tested spread, liquidity assumed) — not MCX option quotes. Engine C: EIA reports only (no news / weather history).`, "");
  if (STAGE === "train") {
    out.push("### Training books (2023-24): every engine × score threshold", "", ...STAT_HEAD);
    const sel: Record<string, number | null> = {};
    const why: string[] = [];
    for (const e of ENG) {
      const byTh = THRESHOLD_GRID.map((th) => ({ th, trades: run.books.find((b) => b.name === `${e}≥${th}`)!.trades }));
      for (const x of byTh) out.push(statRow(`${e} ${ENGINE_NAME[e]} — score ≥ ${x.th}`, x.trades));
      const [th, reason] = selectThreshold(byTh);
      sel[e] = th;
      why.push(`- Engine ${e}: ${reason}`);
    }
    out.push("", "### Predeclared selection (to be frozen in thresholds.ts)", "", ...why, "");
    out.push("| Existing engine (training) | | | | | | | | |", "|---|---|---|---|---|---|---|---|---|", statRow("Existing engine (75+)", run.oldBook), "");
    out.push("### Timing edge: each engine (no threshold) vs a matched random-timing twin", "", "Same day, side, strike offset, stop / target distances in ATR5 and exits; only the entry minute is random.", "", "| Engine | Trades | Engine avg Rs | Random avg Rs | Engine PF | Random PF |", "|---|---|---|---|---|---|");
    for (const e of ENG) {
      const ts = run.books.find((b) => b.name === `${e}≥0`)!.trades.filter((t) => t.random);
      const se = statsV2(ts.map((t) => t.base));
      const sr = statsV2(ts.map((t) => t.random!));
      out.push(`| ${e} | ${ts.length} | ${se.avg} | ${sr.avg} | ${pfs(se.pf)} | ${pfs(sr.pf)} |`);
    }
    out.push("");
    for (const e of ENG) out.push(...tableV2(`Engine ${e} by setup, training, no threshold`, groupV2(run.books.find((b) => b.name === `${e}≥0`)!.trades, (t) => OPP_LABEL[t.id as OppId])));
    out.push(...captureTable(run, run.legs, "Big-move capture, training 2023-24", (run.minutesByYear.get(2023) ?? 0) + (run.minutesByYear.get(2024) ?? 0)), `Runtime ${Math.round((Date.now() - t0) / 1000)} s.`);
    console.log(out.join("\n"));
    console.log(`VJSON|${JSON.stringify({ sym, stage: "train", select: sel })}`);
    return;
  }
  // ---- final: frozen thresholds; validation 2025, holdout 2026
  out.push(`Frozen thresholds: ${ENG.map((e) => `${e} ${frozen[e] ?? "detection only"}`).join(", ")}.`, "");
  const per = (ts: TradeV2[], y: number[]) => ts.filter((t) => y.includes(yearOf(t.at)));
  for (const [label, ys] of [["Training 2023-24 (thresholds chosen here)", [2023, 2024]], ["VALIDATION 2025", [2025]], ["HOLDOUT 2026", [2026]]] as const) {
    out.push(`### ${label}`, "", ...STAT_HEAD, statRow("Existing engine", per(run.oldBook, [...ys])));
    for (const b of run.books) out.push(statRow(b.name, per(b.trades, [...ys])));
    out.push("");
  }
  const comb = run.books.find((b) => b.name === "V2 combined")?.trades ?? [];
  const val = statsV2(per(comb, [2025]).map((t) => t.base));
  const hold = statsV2(per(comb, [2026]).map((t) => t.base));
  const recent = per(comb, [2025, 2026]);
  const lb = bootLowV2(recent);
  const st = statsV2(recent.flatMap((t) => (t.stress ? [t.stress] : [])));
  const paired = recent.filter((t) => t.random);
  const eng = paired.length ? paired.reduce((s, t) => s + t.base.netRs, 0) / paired.length : NaN;
  const rnd = paired.length ? paired.reduce((s, t) => s + t.random!.netRs, 0) / paired.length : NaN;
  const legs26 = run.legs.filter((g) => yearOf(g.start) >= 2025);
  const capOld = capture50(run, legs26, "old:pass");
  const capV2 = capture50(run, legs26, "V2:conf");
  const gate = [
    { label: "Validation 2025: 30+ trades, PF ≥ 1.10, net > 0", ok: val.n >= 30 && val.pf >= 1.1 && val.net > 0, value: `${val.n} trades, PF ${pfs(val.pf)}, net Rs ${val.net}` },
    { label: "Holdout 2026: 20+ trades, PF ≥ 1.05, net > 0", ok: hold.n >= 20 && hold.pf >= 1.05 && hold.net > 0, value: `${hold.n} trades, PF ${pfs(hold.pf)}, net Rs ${hold.net}` },
    { label: "2025-26: 95% lower bound of net per trade > 0 (day bootstrap)", ok: lb > 0, value: `Rs ${lb}` },
    { label: "Stress 2025-26 (2× spread, 1 min later, exit IV −10%): PF ≥ 1.0", ok: st.pf >= 1, value: `PF ${pfs(st.pf)}, net Rs ${st.net}` },
    { label: "2025-26: beats matched random timing", ok: eng > rnd, value: `Rs ${Math.round(eng)} vs Rs ${Math.round(rnd)} random` },
    { label: "2025-26: more big moves confirmed before half their size than the existing engine", ok: capV2 > capOld, value: `${pct(capV2 * 1000, 1000)} vs ${pct(capOld * 1000, 1000)}` },
  ];
  const validated = comb.length > 0 && gate.every((g) => g.ok);
  out.push("### Predeclared gate — V2 combined book", "", "| Check | Result | Value |", "|---|---|---|", ...gate.map((g) => `| ${g.label} | ${g.ok ? "PASS" : "FAIL"} | ${g.value} |`), "", `**VERDICT ${sym} V2: ${validated ? "VALIDATED (paper, modelled options)" : "NOT VALIDATED"}**`, "");
  out.push(...captureTable(run, run.legs.filter((g) => yearOf(g.start) === 2025), "Big-move capture — VALIDATION 2025", run.minutesByYear.get(2025) ?? 0));
  out.push(...captureTable(run, run.legs.filter((g) => yearOf(g.start) === 2026), "Big-move capture — HOLDOUT 2026", run.minutesByYear.get(2026) ?? 0));
  if (recent.length) {
    out.push(...tableV2("V2 combined 2025-26 by engine / setup", groupV2(recent, (t) => `${t.engine} ${OPP_LABEL[t.id as OppId]}`)));
    out.push(...tableV2("V2 combined 2025-26 by timeframe", groupV2(recent, (t) => `${t.tf}m`)));
    out.push(...tableV2("V2 combined 2025-26 by session (IST hour)", groupV2(recent, (t) => (t.hour < 12 ? "09-12" : t.hour < 15 ? "12-15" : t.hour < 18 ? "15-18" : t.hour < 21 ? "18-21" : "21-close"))));
    const ivs = recent.map((t) => t.iv).sort((a, b) => a - b);
    const q = (p: number) => ivs[Math.floor(p * (ivs.length - 1))] ?? 0;
    out.push(...tableV2("V2 combined 2025-26 by volatility (implied-vol tercile)", groupV2(recent, (t) => (t.iv <= q(1 / 3) ? "1 calm" : t.iv <= q(2 / 3) ? "2 normal" : "3 wild"))));
    out.push(...tableV2("V2 combined 2025-26: EIA days vs others", groupV2(recent, (t) => (t.eia ? "EIA day" : "other day"))));
    const s = statsV2(recent.map((t) => t.base));
    out.push(`False signals (stopped out before T1): ${pct(s.exits.stop ?? 0, s.n)} of V2 trades; T1 reached in ${pct(recent.filter((t) => t.base.t1).length, s.n)}. Stress: PF ${pfs(st.pf)}. Random timing: Rs ${Math.round(rnd)} vs engine Rs ${Math.round(eng)} a trade.`, "");
  }
  // Dated rows for the holdout's big moves (no prices).
  const rows = run.legs.filter((g) => yearOf(g.start) === 2026 && !/^rally|^sell-off/.test(g.type)).slice(0, 45);
  for (const g of rows) {
    const old = firstSeen(run, "old:pass", g);
    const raw = firstSeen(run, "old:raw", g);
    const v2 = firstSeen(run, "V2:conf", g);
    const tr = comb.find((t) => t.side === (g.dir === 1 ? "CE" : "PE") && t.base.entryAt >= g.start && t.base.entryAt <= g.end);
    const q = (t: number) => (t <= g.q25 ? "<25%" : t <= g.q50 ? "25-50%" : t <= g.q75 ? "50-75%" : ">75%");
    const why = old ? "—" : raw ? raw.tag.split("|")[1] : "no setup of that side";
    console.log(`LROW|${new Date(g.start + IST).toISOString().slice(0, 10)} ${hm(g.start)}|${g.type}|${g.sizeAtr5.toFixed(1)} ATR5|detectable ${hm(g.detectable)}|old ${old ? `${hm(old.t)} ${q(old.t)}` : "missed"}|V2 ${v2 ? `${hm(v2.t)} ${q(v2.t)} ${v2.tag}` : "missed"}|${tr ? `entry slip ${tr.base.entrySlipAtr5} ATR5 (${Math.abs(tr.base.entrySlipAtr5) <= 0.25 ? "realistic" : "late"}), ${tr.base.exit}${tr.base.t1 ? ", T1 hit" : ""}, net Rs ${tr.base.netRs}` : "no V2 trade"}|old missed because: ${why}`);
  }
  out.push(`Runtime ${Math.round((Date.now() - t0) / 1000)} s.`);
  console.log(out.join("\n"));
  const yr = (ts: TradeV2[], y: number) => {
    const s = statsV2(ts.filter((t) => yearOf(t.at) === y).map((t) => t.base));
    return { n: s.n, pf: s.pf === Infinity ? 99 : s.pf, net: s.net, avg: s.avg };
  };
  console.log(`VJSON|${JSON.stringify({ sym, stage: "final", frozen, validated, gate: gate.map((g) => [g.ok, g.value]), comb: { y2025: yr(comb, 2025), y2026: yr(comb, 2026), all: (({ n, pf, net, avg, winPct }) => ({ n, pf: pf === Infinity ? 99 : pf, net, avg, winPct }))(statsV2(comb.map((t) => t.base))) }, old: { y2025: yr(run.oldBook, 2025), y2026: yr(run.oldBook, 2026) }, capture: { y2025: { old: capture50(run, run.legs.filter((g) => yearOf(g.start) === 2025), "old:pass"), v2: capture50(run, run.legs.filter((g) => yearOf(g.start) === 2025), "V2:conf") }, y2026: { old: capture50(run, run.legs.filter((g) => yearOf(g.start) === 2026), "old:pass"), v2: capture50(run, run.legs.filter((g) => yearOf(g.start) === 2026), "V2:conf") } } })}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
