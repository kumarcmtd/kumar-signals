// Base-engine audit, part 2 (scripts/audit/baseAudit.ts): the matched random detector, the evidence score
// (fitted on 2017-20 only, judged on later years by a gate written before any run) and the move-by-move
// missed-rally autopsy against the live structure engine. Audit only; prints no prices (the logs are public).

import type { Bar } from "../../frontend/src/utils/strategy/series";
import type { Series } from "../../frontend/src/utils/radar/series";
import type { MoveEvent } from "../../frontend/src/utils/radar/eventAudit";
import { zonesAt } from "../../frontend/src/utils/radar/zones";
import { gradeAll } from "../../frontend/src/utils/structure/grade";
import { BASE_LABEL, type BaseFamily } from "../../frontend/src/utils/base/kit";
import { FEATURES } from "../../frontend/src/utils/base/features";
import { istText, rng, wilson, yearOf } from "./forensicLib";
import type { AutopsyRow, Reading } from "./structureLib";
import { auc, fitLogit, quantiles, type BaseReading, type Outcome } from "./baseLib";

const MIN = 60_000;
export type Period = [string, number, number];

/** A detector that knows nothing: each confirmed reading moved to a random 5-minute close IN THE SAME YEAR (same count per year and direction). */
export function randomByYear(rs: Reading[], bars5: Bar[], seed: number): Reading[] {
  const r = rng(seed);
  const byYear = new Map<number, number[]>();
  bars5.forEach((b, i) => {
    const y = yearOf(b.t);
    if (!byYear.has(y)) byYear.set(y, []);
    byYear.get(y)!.push(i);
  });
  return rs
    .filter((x) => x.stage === "confirmed")
    .map((x) => {
      const pool = byYear.get(yearOf(x.at)) ?? [];
      const b = bars5[pool[Math.floor(r() * pool.length)] ?? 0];
      return { ...x, at: b.t + 5 * MIN, stage: "confirmed" as const, raw: "random" };
    });
}

/** Predeclared before any run: the score is shown only if, on untouched years, it separates readings this well. */
export const SCORE_GATE = { auc: 0.55, spread: 5 } as const;

export function scoreStudy(rs: BaseReading[], out: (Outcome | null)[], periods: Period[], chance: number | null, sealed: boolean, say: (s?: string) => void) {
  const rows = rs.map((r, i) => ({ r, o: out[i] })).filter((x) => x.o && x.r.feat && (x.r.raw === "EARLY" || x.r.raw === "CONFIRMED"));
  const train = rows.filter((x) => yearOf(x.r.at) <= 2020);
  if (train.length < 200) {
    say(`Score: too few training readings (${train.length}) to fit — no score.`);
    return { model: null, ok: false, note: "too few training readings" };
  }
  const w = fitLogit(train.map((x) => x.r.feat!), train.map((x) => (x.o!.hit ? 1 : 0)));
  const logit = (f: number[]) => f.reduce((z, v, j) => z + v * w[j + 1], w[0]);
  const trainZ = train.map((x) => logit(x.r.feat!));
  const q = quantiles(trainZ);
  const cut = [q[7], q[13]]; // training terciles (35th / 65th percentiles of the 21-point table)
  say("## C. Evidence score — fitted on 2017–20 readings only, judged on later years");
  say();
  say(`Logistic regression of "went 1.5 ATR its way before 1 ATR against" on ${FEATURES.length} facts known at the reading (EARLY and CONFIRMED readings, ${train.length.toLocaleString("en-IN")} in 2017–20). Weights: ${["intercept", ...FEATURES].map((n, j) => `${n} ${w[j]}`).join(" · ")}.`);
  say();
  say("| Period | Readings | AUC (0.5 = coin) | Bottom third hit | Middle third hit | Top third hit |\n|---|---:|---:|---:|---:|---:|");
  const res: Record<string, { n: number; auc: number | null; bands: (number | null)[]; top: [number, number] | null }> = {};
  for (const [name, y0, y1] of periods) {
    const p = rows.filter((x) => yearOf(x.r.at) >= y0 && yearOf(x.r.at) <= y1);
    const z = p.map((x) => logit(x.r.feat!));
    const y = p.map((x) => (x.o!.hit ? 1 : 0));
    const band = (lo: number, hi: number) => {
      const k = p.filter((_, i) => z[i] >= lo && z[i] < hi);
      return { n: k.length, good: k.filter((x) => x.o!.hit).length };
    };
    const b = [band(-Infinity, cut[0]), band(cut[0], cut[1]), band(cut[1], Infinity)];
    const rate = (x: { n: number; good: number }) => (x.n ? Math.round((x.good / x.n) * 1000) / 10 : null);
    res[name] = { n: p.length, auc: auc(z, y), bands: b.map(rate), top: wilson(b[2].good, b[2].n) };
    say(`| ${name}${y1 <= 2020 ? " (fitted here — in-sample)" : ""} | ${p.length} | ${res[name].auc ?? "—"} | ${b.map((x) => (x.n ? `${rate(x)}% (${x.n})` : "—")).join(" | ")} |`);
  }
  say();
  const untouched = rows.filter((x) => yearOf(x.r.at) >= 2023);
  let ok = false;
  let note: string;
  if (sealed) note = "holdout sealed — the score is judged only on 2023–26";
  else {
    const z = untouched.map((x) => logit(x.r.feat!));
    const y = untouched.map((x) => (x.o!.hit ? 1 : 0));
    const a = auc(z, y);
    const lo = untouched.filter((_, i) => z[i] < cut[0]);
    const hi = untouched.filter((_, i) => z[i] >= cut[1]);
    const rLo = lo.length ? (100 * lo.filter((x) => x.o!.hit).length) / lo.length : 0;
    const rHi = hi.length ? (100 * hi.filter((x) => x.o!.hit).length) / hi.length : 0;
    const ci = wilson(hi.filter((x) => x.o!.hit).length, hi.length);
    ok = a !== null && a >= SCORE_GATE.auc && rHi - rLo >= SCORE_GATE.spread && ci !== null && chance !== null && ci[0] > chance;
    note = `2023–26: AUC ${a ?? "—"} (needs ≥ ${SCORE_GATE.auc}), top third ${rHi.toFixed(1)}% vs bottom ${rLo.toFixed(1)}% (needs +${SCORE_GATE.spread} points), top-third 95% low ${ci?.[0] ?? "—"}% vs chance ${chance ?? "—"}%`;
  }
  say(`Score gate (predeclared): ${ok ? "PASSED — the rank may be shown, labelled as a rank, never a probability" : "NOT PASSED — no score is shown on the page"}. ${note}.`);
  say();
  return { model: { w, q }, ok, note, res };
}

/** Nearest zone to the move's start on the event timeframe, as known at its start: distance in ATRs and grade (no price printed). */
function levelAt(ev: Series, e: MoveEvent) {
  const a = ev.atr[e.s];
  const zones = zonesAt(ev.bars, ev.r, ev.piv, a, e.s);
  const g = gradeAll(ev, e.s, zones);
  const role = e.dir === 1 ? "support" : "resistance";
  const near = zones.filter((z) => z.role === role).map((z) => ({ z, d: Math.abs((e.dir === 1 ? z.upper : z.lower) - e.startPrice) / a })).sort((p, q) => p.d - q.d)[0];
  const lo = ev.r.l.min(e.s - 8, e.s - 1);
  const hi = ev.r.h.max(e.s - 8, e.s - 1);
  const range = ev.atr20[e.s - 1] > 0 && hi - lo <= 2.5 * ev.atr20[e.s - 1];
  return { role, dist: near ? Math.round(near.d * 10) / 10 : null, grade: near ? g.get(near.z.id)!.grade : null, range };
}

const BULL: BaseFamily[] = ["supportBase", "earlyRally", "breakdownRecovery"];
export function moveAutopsy(events: MoveEvent[], ev: Series, structRows: AutopsyRow[], baseRows: AutopsyRow[], baseFirst: (Reading | null)[], structFirst: (Reading | null)[], entryOk: (at: number) => boolean, say: (s?: string) => void) {
  let newly = 0;
  let still = 0;
  let lost = 0;
  const rows: string[] = [];
  events.forEach((e, i) => {
    const st = structRows[i];
    const bs = baseRows[i];
    if (st.status === "early" && bs.status !== "early") lost++;
    if (st.status === "early") return;
    if (bs.status === "early") newly++;
    else still++;
    const lv = levelAt(ev, e);
    const recognised = lv.dist !== null && lv.dist <= 1 && lv.grade !== "WEAK";
    const fam = (bs.firstConf?.family ?? bs.firstWatch?.family ?? "") as BaseFamily | "";
    const expected = lv.dist !== null && lv.dist <= 1 ? (e.dir === 1 ? "A or E (at support)" : "C or F (at resistance)") : lv.range ? (e.dir === 1 ? "B (tight range)" : "D (tight range)") : "none fits (no structure at the start)";
    const sf = structFirst[i];
    const bf = baseFirst[i];
    const lead = sf && bf ? Math.round((sf.at - bf.at) / MIN) : null;
    const tradable = bs.status === "early" && !!bs.firstConf && entryOk(bs.firstConf.at);
    rows.push(`MROW|${e.dir === 1 ? "rally" : "selloff"}|${istText(e.startT)}|${e.size}|${lv.role} ${lv.dist === null ? "none" : `${lv.dist} ATR`}|${lv.grade ?? "—"}|${recognised ? "yes" : "no"}|${st.status}|${st.why}|${expected}|${bs.status}|${fam ? `${BASE_LABEL[fam]}${BULL.includes(fam as BaseFamily) !== (e.dir === 1) ? " (other side)" : ""}` : "—"}|${bf ? Math.round((bf.at - e.startT) / MIN) : ""}|${lead === null ? "" : lead}|${tradable ? "yes" : "no"}`);
  });
  say("## D. Missed-rally autopsy — every move the live structure engine did NOT catch early");
  say();
  say(`Of ${newly + still} such moves, the base engine caught **${newly} early** (before half the move) and did not catch ${still}. It also LOST ${lost} moves the structure engine had caught early. One row per move below (MROW: direction | start IST | size ATR | nearest level at the start | its grade | level recognised | structure status | structure reason | detector that should fit | base status | first base detector | base minutes after start | base lead over structure, min | tradable).`);
  say();
  for (const r of rows) say(r);
  say();
  return { newly, still, lost };
}
