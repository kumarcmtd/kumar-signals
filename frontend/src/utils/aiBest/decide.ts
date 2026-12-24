// AI-BEST decision for ONE setup: the option, the Rs 2,000 plan, the score and every mandatory check. A setup
// becomes TRIGGERED only when all checks pass; any failure is listed by name, so a NO TRADE always says why.

import { atrBefore } from "../radar/series";
import type { CostModel } from "../strategy/costs";
import type { Catalyst } from "./impulse";
import { type BestSym, type Check, type Level, type Setup } from "./kit";
import { OPT_RULES, type OptionPick } from "./options";
import { bestScore, type BestScore } from "./score";
import { tradePlan, type TradePlan } from "./target";
import type { BestFrames } from "./frames";
import type { BestSettings } from "./risk";

export const GATE = { minScore: 75, minRr: 1.2, maxMoveAtr5: 4, minTimeExit: 10, m1StaleMin: 3, catalystAgainst: 50 } as const;

export interface Decision {
  setup: Setup;
  score: BestScore;
  plan: TradePlan | null;
  checks: Check[];
  pass: boolean;
}

export interface DecideCtx {
  sym: BestSym;
  now: number;
  price: number;
  atr5: number;
  fr: BestFrames;
  all: Setup[];
  levels: Level[];
  catalyst: Catalyst | null;
  backdrop: 1 | -1 | 0;
  backdropLabel: string;
  option: (side: Setup["side"]) => OptionPick;
  lot: number;
  tick: number;
  costs: CostModel;
  settings: BestSettings;
  minutesToClose: number;
  /** Session, data and risk blocks that apply to every setup (empty = none). */
  blocks: { label: string; ok: boolean }[];
}

const OPP: Record<1 | -1, Level["kind"][]> = { 1: ["resistance", "pdh", "dayHigh"], [-1]: ["support", "pdl", "dayLow"] };

/** The session, data and risk blocks that apply to every setup (the page and the backtest use this one list). */
export function sessionBlocks(sess: { open: boolean; lastEntryPassed: boolean; eiaBlock: boolean }, fresh1: boolean, risk: string[]): { label: string; ok: boolean }[] {
  return [
    { label: sess.open ? "MCX open" : "MCX closed", ok: sess.open },
    { label: fresh1 ? "Fresh 1-minute data" : "1-minute data stale or missing", ok: fresh1 },
    { label: sess.lastEntryPassed ? "Last 30 minutes of the session — no new entry" : "Before the last 30 minutes", ok: !sess.lastEntryPassed },
    { label: sess.eiaBlock ? "EIA report in under 5 minutes — wait for it" : "Not just before the EIA report", ok: !sess.eiaBlock },
    ...(risk.length ? risk.map((r) => ({ label: r, ok: false })) : [{ label: "Within the daily risk limits", ok: true }]),
  ];
}

export function decide(x: Setup, c: DecideCtx): Decision {
  const d = x.side === "CE" ? 1 : -1;
  const f = c.fr.fast.find((y) => y.tf === x.tf)!;
  const { s, t } = f;
  const pick = c.option(x.side);
  const opt = pick.chosen;
  const f1 = c.fr.fast.find((y) => y.tf === 1);
  const a1 = f1 && Number.isFinite(f1.s.atr[f1.t]) ? f1.s.atr[f1.t] : c.atr5 / 5;
  const pace = f1 ? Math.max(Math.abs(f1.s.bars[f1.t].c - f1.s.bars[Math.max(0, f1.t - 10)].c) / 10, 0.3 * a1) : Math.max(Math.abs(s.bars[t].c - s.bars[Math.max(0, t - 3)].c) / (3 * x.tf), (0.3 * c.atr5) / 5);
  const plan = opt && pick.T !== null && pick.F !== null ? tradePlan({ side: x.side, opt, futures: c.price, F: pick.F, T: pick.T, invalidation: x.invalidation, atr5: c.atr5, pace, lot: c.lot, tick: c.tick, minutesToClose: c.minutesToClose, costs: c.costs, s: { targetRs: c.settings.targetRs, mode: c.settings.mode, lots: c.settings.lots } }) : null;
  const opp = c.levels.filter((l) => OPP[d].includes(l.kind) && d * (l.price - c.price) > 0.1 * c.atr5).sort((p, q) => d * (p.price - q.price));
  const vw = c.fr.vwapAt(c.now);
  const ctx = c.fr.context;
  const score = bestScore({
    setup: x,
    catalyst: c.catalyst,
    backdrop: c.backdrop,
    backdropLabel: c.backdropLabel,
    agreeTfs: new Set(c.all.filter((y) => y.side === x.side && y.tf !== x.tf && y.stage !== "EXTENDED").map((y) => y.tf)).size,
    contextWith: ctx.filter((y) => y.trend === (d === 1 ? "up" : "down")).length,
    contextAgainst: ctx.filter((y) => y.trend === (d === 1 ? "down" : "up")).length,
    vwapSide: Number.isFinite(vw) ? d * (c.price - vw) > 0 : null,
    roomAtr: opp.length && c.atr5 > 0 ? Math.abs(opp[0].price - c.price) / c.atr5 : null,
    needAtr: plan && Number.isFinite(plan.moveAtr5) ? plan.moveAtr5 : null,
    expansion: s.atr20[t] > 0 ? s.atr5[t] / s.atr20[t] : null,
    rocAtr: t >= 6 && atrBefore(s, t) > 0 ? (d * (s.bars[t].c - s.bars[t - 6].c)) / atrBefore(s, t) : null,
    opt,
    maxSpread: OPT_RULES.maxSpreadPct[c.sym],
  });
  const against = c.catalyst && c.catalyst.dir === -d && c.catalyst.strength >= GATE.catalystAgainst;
  const checks: Check[] = [
    ...c.blocks.map((b) => ({ label: b.label, ok: b.ok })),
    { label: x.stage === "EXTENDED" ? "Too far past the trigger — do not chase" : x.stage === "WATCH" ? `Price trigger not met yet: ${x.trigger}` : "Price trigger met on a finished candle", ok: x.stage === "TRIGGERED" },
    { label: `Score ${score.total} (needs ${GATE.minScore}+)`, ok: score.total >= GATE.minScore },
    { label: opt ? `Liquid option: ${opt.label}` : `No tradable option: ${pick.reasons[0] ?? pick.cands.map((y) => `${y.moneyness} ${y.reasons[0]}`).join("; ")}`, ok: !!opt },
    { label: plan ? `Rs ${c.settings.targetRs.toLocaleString("en-IN")} needs the future to move ${plan.movePts} (${plan.moveAtr5} five-minute ATR; limit ${GATE.maxMoveAtr5})` : "Target move unknown (no plan)", ok: plan ? plan.moveAtr5 <= GATE.maxMoveAtr5 : false },
    { label: plan ? `Reward : risk after costs ${plan.rr}:1 (needs ${GATE.minRr})` : "Reward : risk unknown", ok: plan ? plan.rr >= GATE.minRr : false },
    { label: plan ? `Time to work: exit after ${plan.timeExitMin} min (needs ${GATE.minTimeExit})` : "Time exit unknown", ok: plan ? plan.timeExitMin >= GATE.minTimeExit : false },
    { label: against ? `Fresh catalyst against it: ${c.catalyst!.label}` : "No fresh catalyst against it", ok: !against },
  ];
  return { setup: x, score, plan, checks, pass: checks.every((k) => k.ok === true) };
}
