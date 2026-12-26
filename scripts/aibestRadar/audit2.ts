// AI-BEST Radar audit v2 runner (GitHub Actions; audit only). One market x one period per job:
//   2021-22  UNTOUCHED out-of-sample -- never loaded or scored by any AI-BEST audit before this run (Sep-Dec 2022
//            was only indicator warm-up for the earlier audits, never scored)
//   2023-24  TRAINING -- the only period used to choose anything (the low-evidence list, evidence.ts)
//   2025-26  VALIDATION -- seen in earlier audits; nothing is chosen on it
// Stage (scripts/aibestRadar/stage.txt): "train" runs 2023-24 only and prints the low-evidence selection (the rule
// below, fixed before the run); "final" runs every period with the frozen list. Prints only aggregates (no prices).

import { readFileSync } from "node:fs";
import type { BestSym } from "../../frontend/src/utils/aiBest/kit";
import { kindLabel, type RadarKind, type RadarStatus } from "../../frontend/src/utils/aiBestRadar/kit";
import { familyOf, LOW_EVIDENCE, LOW_EVIDENCE_SOURCE } from "../../frontend/src/utils/aiBestRadar/evidence";
import { minuteBars, synthMinutes } from "../aibest/data";
import { replay2, ENG_LABEL, type Alert2, type Eng } from "./replay2";
import { beforeAfter, bookRows, captureTable, CLASSES, groupBy, oppRows, quality, qualityTable, screenRows, zT1, capture, precision } from "./report2";

const sym = (process.env.LAB_MARKET ?? "CRUDEOIL") as BestSym;
const period = process.env.LAB_PERIOD ?? "2023-24";
const stage = (process.env.AUDIT_STAGE ?? readFileSync("scripts/aibestRadar/stage.txt", "utf8")).trim();
const synth = process.env.LAB_SYNTH === "1";
const log = (s: string) => console.error(s);
const holdout = (() => {
  try {
    return readFileSync("scripts/aibest/holdout.txt", "utf8").trim();
  } catch {
    return "2026-12-24";
  }
})();
const PERIODS: Record<string, { label: string; from: string; to: string; years: number[] }> = {
  "2021-22": { label: "UNTOUCHED OUT-OF-SAMPLE 2021-22 (never scored by any AI-BEST audit before)", from: "2021-01-01", to: "2022-12-31", years: [2021, 2022] },
  "2023-24": { label: "TRAINING 2023-24 (the only period used to choose anything)", from: "2023-01-01", to: "2024-12-31", years: [2023, 2024] },
  "2025-26": { label: `VALIDATION 2025-26 to ${holdout} (seen in earlier audits; nothing chosen on it)`, from: "2025-01-01", to: holdout, years: [2025, 2026] },
};
/** Low-evidence rule, fixed before the training run. */
const RULE = { minAlerts: 300, maxZ: -2.5, maxMfeGap: -0.05 };

async function main() {
  const t0 = Date.now();
  const P = PERIODS[period];
  if (!P) throw new Error(`unknown period ${period}`);
  if (stage === "train" && period !== "2023-24") {
    console.log(`## ${sym} ${period}: skipped — training stage runs 2023-24 only`);
    return;
  }
  const from = Date.parse(`${P.from}T00:00:00+05:30`);
  const to = Date.parse(`${P.to}T23:59:00+05:30`);
  const loadFrom = new Date(from - 45 * 86_400_000).toISOString().slice(0, 10);
  const bars = synth ? synthMinutes(process.env.LAB_FROM ?? "2024-09-01", Number(process.env.LAB_SYNTH_DAYS || 60), sym === "CRUDEOIL" ? 6000 : 300, sym === "CRUDEOIL" ? 4 : 0.4) : await minuteBars(sym === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", loadFrom, `${P.to}T23:59:00Z`, log);
  const start = synth ? bars[0].t + 41 * 86_400_000 : from;
  const run = replay2(sym, bars, start, Math.min(to, bars[bars.length - 1].t + 60_000), log);
  const ys = synth ? [...new Set(run.alerts.map((a) => new Date(a.t + 19_800_000).getUTCFullYear()))] : P.years;
  const minutes = ys.reduce((a, y) => a + (run.minutesByYear.get(y) ?? 0), 0);
  const sessions = run.sessions;
  const A = (eng: Eng) => run.alerts.filter((a) => a.eng === eng);
  const out: string[] = [`## AI-BEST Radar audit v2 — ${sym} — ${P.label}${synth ? " (SYNTHETIC harness check — not a result)" : ""}`, ""];
  out.push(`Stage: **${stage}**. Rules: frontend/src/utils/aiBestRadar at commit ${(process.env.GITHUB_SHA ?? "local").slice(0, 7)} (NEW) and the frozen copy of d12a69f (OLD), fixed before this run. Low-evidence list: ${LOW_EVIDENCE_SOURCE}. ${sessions} sessions, ${minutes} scanned minutes.`, "");
  out.push("**What these numbers are:** SIMULATED on Dukascopy 1-minute prices (USD × smoothed USDINR), not MCX quotes. The futures bracket (stop / +2 ATR5 / 60-minute exit) is before costs. Option books are MODELLED (Black-76, tested spread, liquidity assumed) — not exchange fills. No result here is an actual MCX trading result. News and weather have no usable timestamped history: only EIA report times are catalysts here.", "");
  out.push("Alert = an opportunity (its lasting ID from the page's own lifecycle tracker) reaching a stage for the first time. Reference = the next minute's open. Stop = the invalidation, kept between 0.5 and 1.5 ATR5. A stop and a target in the same minute count as the stop. Random = the same day, side and stop distance at a random minute.", "");
  out.push(`### Look-ahead / repainting check`, "", `${run.repaint.n} sampled minutes re-scanned on candles cut at that minute: ${run.repaint.diff} differed from the replay${run.repaint.diff ? " — INVESTIGATE" : " (no look-ahead)"}.`, "");
  if (stage === "train") {
    const fam = groupBy(A("new"), (a) => familyOf(a.kind as RadarKind, a.status as RadarStatus));
    const sel: Record<string, string> = {};
    out.push("### Training: setup families vs random minutes (NEW radar, 2023-24)", "", `Rule (fixed before this run): ${RULE.minAlerts}+ alerts AND +1-ATR5-before-stop rate below random with z ≤ ${RULE.maxZ} AND median 60-minute MFE at least ${-RULE.maxMfeGap} ATR5 below random → LOW EVIDENCE in this market.`, "", "| Family | Alerts | +1 ATR5 before stop: alert / random | z | MFE 60m: alert / random | Selected |", "|---|---|---|---|---|---|");
    for (const [k, xs] of fam) {
      const q = quality(xs);
      const z = zT1(xs);
      const pick = q.n >= RULE.minAlerts && z <= RULE.maxZ && q.mfe - q.mfer <= RULE.maxMfeGap;
      if (pick) sel[k] = `2023-24 training: +1 ATR5 before the stop ${q.t1}% vs ${q.t1r}% at random minutes (z ${z.toFixed(1)}), median MFE ${q.mfe.toFixed(2)} vs ${q.mfer.toFixed(2)} ATR5, ${q.n} alerts`;
      out.push(`| ${k} | ${q.n} | ${q.t1}% / ${q.t1r}% | ${Number.isFinite(z) ? z.toFixed(1) : "—"} | ${q.mfe.toFixed(2)} / ${q.mfer.toFixed(2)} | ${pick ? "**LOW EVIDENCE**" : ""} |`);
    }
    out.push("", `Selected: ${Object.keys(sel).length ? Object.keys(sel).join(", ") : "none"}.`, "");
    out.push(...qualityTable("Training alert quality by stage (NEW, before any list)", ["EARLY", "DEVELOPING", "CONFIRMED", "EXTENDED"].map((s) => [s, A("new").filter((a) => a.status === s)] as [string, Alert2[]])));
    out.push(...captureTable("Training detection (NEW)", run.legs, A("new"), minutes, sessions), ...captureTable("Training detection (OLD)", run.legs, A("old"), minutes, sessions));
    out.push("### Training opportunities and noise", "", ...oppRows(run.opps, sessions), ...screenRows(run));
    out.push(...qualityTable("Training: NEW opportunities per setup (all stages) — how often each setup appears", groupBy(A("new"), (a) => kindLabel(a.kind as RadarKind, a.side))));
    console.log(out.join("\n"));
    console.log(`LOWEV|${JSON.stringify({ sym, families: sel })}`);
    console.log(`Runtime ${Math.round((Date.now() - t0) / 1000)} s.`);
    return;
  }
  out.push("## Detection — big moves", "");
  out.push(...captureTable(`NEW radar`, run.legs, A("new"), minutes, sessions));
  out.push(...captureTable(`OLD radar (deployed)`, run.legs, A("old"), minutes, sessions, CLASSES.filter(([k]) => !k.startsWith("CONFIRMED, main"))));
  out.push(...captureTable("Simple price-action baselines", run.legs, [...A("brk"), ...A("rev")], minutes, sessions, [[ENG_LABEL.brk, (a) => a.eng === "brk"], [ENG_LABEL.rev, (a) => a.eng === "rev"]]));
  out.push("### Before / after on the same big moves", "", ...beforeAfter(run.legs, run.alerts));
  out.push("## Alert quality (did the market follow?)", "");
  const stages = (eng: Eng) => ["EARLY", "DEVELOPING", "CONFIRMED", "EXTENDED"].map((s) => [`${eng.toUpperCase()} ${s}`, A(eng).filter((a) => a.status === s)] as [string, Alert2[]]);
  out.push(...qualityTable("By stage — NEW vs OLD, and the baselines", [...stages("new"), ["NEW CONFIRMED, main list", A("new").filter((a) => a.status === "CONFIRMED" && !a.low)], ["NEW CONFIRMED, low-evidence", A("new").filter((a) => a.status === "CONFIRMED" && a.low)], ["NEW STRONG headline", A("new").filter((a) => a.headline.startsWith("STRONG"))], ...stages("old"), ["OLD STRONG headline", A("old").filter((a) => a.headline.startsWith("STRONG"))], [ENG_LABEL.brk, A("brk")], [ENG_LABEL.rev, A("rev")]]));
  out.push(...qualityTable("NEW radar, CONFIRMED alerts by setup", groupBy(A("new").filter((a) => a.status === "CONFIRMED"), (a) => kindLabel(a.kind as RadarKind, a.side))));
  out.push(...qualityTable("NEW radar, CONFIRMED alerts by phase", groupBy(A("new").filter((a) => a.status === "CONFIRMED"), (a) => a.phase)));
  out.push(...qualityTable("NEW radar, EARLY + DEVELOPING alerts by setup", groupBy(A("new").filter((a) => a.status === "EARLY" || a.status === "DEVELOPING"), (a) => kindLabel(a.kind as RadarKind, a.side))));
  out.push("## Opportunities and noise", "", ...oppRows(run.opps, sessions), ...screenRows(run));
  out.push("## Trading the alerts (information only — MODELLED options)", "", ...bookRows(run.books, ys));
  out.push("Books: the first fresh CONFIRMED (main list) / STRONG alert, or the baseline's alert; one position at a time, at most 3 a day, Rs 4,000 daily loss limit, 15-minute cool-down after a stop; stop as above (wider than 1.5 ATR5 skipped), T1 +1 ATR5 moves the stop to the entry, T2 +2 ATR5, 30-minute time exit.", "");
  out.push("### Big moves by event type — CONFIRMED before halfway", "", "| Event type | Moves | NEW | OLD | Chance (NEW rate) |", "|---|---|---|---|---|");
  for (const ty of [...new Set(run.legs.map((g) => g.type))].sort()) {
    const gs = run.legs.filter((g) => g.type === ty);
    const n = capture(gs, A("new"), (a) => a.status === "CONFIRMED", minutes, 1);
    const o = capture(gs, A("old"), (a) => a.status === "CONFIRMED", minutes, 1);
    out.push(`| ${ty} | ${gs.length} | ${(n.q50 * 100).toFixed(1)}% | ${(o.q50 * 100).toFixed(1)}% | ${(n.chance * 100).toFixed(1)}% |`);
  }
  out.push("", `Runtime ${Math.round((Date.now() - t0) / 1000)} s.`);
  const sum = (eng: Eng, ok: (a: Alert2) => boolean) => {
    const al = A(eng).filter(ok);
    const q = quality(al);
    const c = capture(run.legs, al, () => true, minutes, sessions);
    const p = precision(run.legs, al, minutes);
    return { n: q.n, t1: q.t1, t1r: q.t1r, stop: q.stop, stopr: q.stopr, mfe: q.mfe, mfer: q.mfer, exp: q.b.exp, expr: q.br.exp, pf: q.b.pf, pfr: q.br.pf, dd: q.b.dd, q25: c.q25, q50: c.q50, chance: c.chance, lead: c.lead, lag: c.lag, perSession: c.perSession, prec: p.prec, base: p.base };
  };
  console.log(out.join("\n"));
  console.log(`VJSON|${JSON.stringify({ sym, period, sessions, legs: run.legs.length, repaint: run.repaint, newAny: sum("new", (a) => a.status !== "EXTENDED"), newConf: sum("new", (a) => a.status === "CONFIRMED"), newMain: sum("new", (a) => a.status === "CONFIRMED" && !a.low), newLow: sum("new", (a) => a.status === "CONFIRMED" && a.low), oldAny: sum("old", (a) => a.status !== "EXTENDED"), oldConf: sum("old", (a) => a.status === "CONFIRMED"), brk: sum("brk", () => true), rev: sum("rev", () => true) })}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
