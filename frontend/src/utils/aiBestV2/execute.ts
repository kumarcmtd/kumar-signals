// AI-BEST V2 execution check -- runs AFTER detection and never hides it. Stages:
//   1 UNDERLYING OPPORTUNITY DETECTED (WATCH) -> 2 PRICE CONFIRMED -> 3 OPTION EXECUTION CHECK ->
//   4 EXECUTABLE PAPER SIGNAL, or "PRICE CONFIRMED — EXECUTION BLOCKED" with the exact reasons.
// An engine is executable in a market only once training data gave it a threshold (thresholds.ts); otherwise its
// confirmed setups are shown as DETECTION ONLY.

import type { Check } from "../aiBest/kit";
import type { OptionPick } from "../aiBest/options";
import type { Opp } from "./kit";
import type { PlanV2 } from "./planV2";
import type { RelRow } from "./reliability";
import type { ScoreV2 } from "./scoreV2";

export type ExecStatus = "EXECUTABLE PAPER SIGNAL" | "PRICE CONFIRMED — EXECUTION BLOCKED" | "WATCH" | "EXTENDED — DO NOT CHASE";
export interface ExecV2 {
  executable: boolean;
  status: ExecStatus;
  checks: Check[];
  blockedBy: string[];
}

export interface ExecInput {
  opp: Opp;
  score: ScoreV2;
  plan: PlanV2;
  pick: OptionPick | null;
  session: { open: boolean; lastEntryPassed: boolean; eiaBlock: boolean };
  rel: RelRow[];
  risk: string[];
  /** The engine's frozen score threshold in this market; null = not validated for execution (detection only). */
  threshold: number | null;
  catalystAgainst: string | null;
}

export function executeV2(x: ExecInput): ExecV2 {
  const checks: Check[] = [
    { label: x.opp.stage === "CONFIRMED" ? "Price confirmed on a finished candle" : `Not confirmed yet: ${x.opp.trigger}`, ok: x.opp.stage === "CONFIRMED" },
    { label: x.opp.extended ? "Too far past the trigger — do not chase" : "Not extended", ok: !x.opp.extended },
    { label: x.session.open ? "MCX open" : "MCX closed", ok: x.session.open },
    { label: x.session.lastEntryPassed ? "Last 30 minutes — no new entry" : "Before the last 30 minutes", ok: !x.session.lastEntryPassed },
    { label: x.session.eiaBlock ? "EIA report in under 5 minutes" : "Not just before the EIA report", ok: !x.session.eiaBlock },
    ...x.rel.filter((r) => r.critical).map((r) => ({ label: `${r.label}: ${r.detail}`, ok: r.ok === true })),
    { label: x.threshold === null ? "Engine not validated for execution in this market (training) — detection only" : `Opportunity score ${x.score.opportunity} (trained threshold ${x.threshold})`, ok: x.threshold !== null && x.score.opportunity >= x.threshold },
    { label: x.pick?.chosen ? `Liquid option: ${x.pick.chosen.label}` : `Option execution blocked: ${x.pick?.reasons[0] ?? x.pick?.cands.map((c) => `${c.moneyness} ${c.reasons[0]}`).join("; ") ?? "no option chain"}`, ok: !!x.pick?.chosen },
    ...(x.plan.problems.length ? x.plan.problems.map((p) => ({ label: p, ok: false })) : [{ label: "Stop, room and reward : risk acceptable", ok: true }]),
    { label: x.catalystAgainst ? `Fresh catalyst against it: ${x.catalystAgainst}` : "No fresh catalyst against it", ok: !x.catalystAgainst },
    ...(x.risk.length ? x.risk.map((r) => ({ label: r, ok: false })) : [{ label: "Within the daily risk limits", ok: true }]),
  ];
  const blockedBy = checks.filter((c) => c.ok !== true).map((c) => c.label);
  const status: ExecStatus = x.opp.stage !== "CONFIRMED" ? "WATCH" : x.opp.extended ? "EXTENDED — DO NOT CHASE" : blockedBy.length ? "PRICE CONFIRMED — EXECUTION BLOCKED" : "EXECUTABLE PAPER SIGNAL";
  return { executable: status === "EXECUTABLE PAPER SIGNAL", status, checks, blockedBy };
}
