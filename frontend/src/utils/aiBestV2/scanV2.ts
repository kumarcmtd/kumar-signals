// AI-BEST V2 scan and decision -- the ONE implementation the page and the backtest share. scanV2 runs the three
// engines on every fast frame and both sides; decideV2 adds the score, the plan and the execution check to one
// opportunity. Helpers build the opening ranges and "today's high / low before this candle" without look-ahead.

import type { OptionPick } from "../aiBest/options";
import type { Catalyst } from "../aiBest/impulse";
import type { FastFrame, Side } from "../aiBest/kit";
import { istDay } from "../aiBest/levels";
import type { BestSettings } from "../aiBest/risk";
import { WINDOWS } from "../sessionClock";
import type { CostModel } from "../strategy/costs";
import type { Bar } from "../strategy/series";
import { engineA, type CtxA } from "./engineA";
import { engineB, type CtxB } from "./engineB";
import { engineC, type CtxC } from "./engineC";
import { executeV2, type ExecV2 } from "./execute";
import { V2, type EngineId, type Opp } from "./kit";
import { planV2, type PlanV2 } from "./planV2";
import type { RelRow } from "./reliability";
import { scoreV2, type ScoreV2 } from "./scoreV2";
import type { ZoneV2 } from "./zones";

const IST = 5.5 * 3600_000;
const MIN = 60_000;

export interface V2Ctx {
  a: CtxA;
  b: CtxB;
  c: CtxC;
}

const rankStage = (o: Opp) => (o.stage === "CONFIRMED" && !o.extended ? 3 : o.stage === "WATCH" ? 2 : 1);

export function scanV2(frames: FastFrame[], ctx: V2Ctx): Opp[] {
  const out: Opp[] = [];
  for (const f of frames)
    for (const side of ["CE", "PE"] as Side[]) {
      out.push(...engineA(f, side, ctx.a));
      if (V2.bFrames.includes(f.tf)) out.push(...engineB(f, side, ctx.b));
      if (f.tf === 1) out.push(...engineC(f, side, ctx.c));
    }
  // One reading per setup, side, timeframe and candle: the strongest level wins.
  const by = new Map<string, Opp>();
  for (const o of out) {
    const k = `${o.engine}|${o.id}|${o.side}|${o.tf}|${o.confirmedAt ?? `w${o.detectedAt}`}`;
    const old = by.get(k);
    if (!old || (o.level?.strength ?? 0) > (old.level?.strength ?? 0)) by.set(k, o);
  }
  return [...by.values()].sort((p, q) => rankStage(q) - rankStage(p) || (q.confirmedAt ?? q.detectedAt) - (p.confirmedAt ?? p.detectedAt));
}

/** The morning (9:00-9:15 IST) and US-open opening ranges of today, once complete. */
export function openingRanges(bars1: Bar[], now: number): CtxA["ranges"] {
  const day = istDay(now);
  const date = new Date(day * 86_400_000).toISOString().slice(0, 10);
  const dayStart = day * 86_400_000 - IST;
  const us = WINDOWS.find((w) => w.id === "nymex_open")?.startFor(date) ?? null;
  const out: CtxA["ranges"] = [];
  for (const [label, startMin] of [
    ["morning opening range", 9 * 60],
    ["US-open range", us],
  ] as const) {
    if (startMin === null) continue;
    const start = dayStart + startMin * MIN;
    const end = start + 15 * MIN;
    if (end > now) continue;
    let hi = -Infinity;
    let lo = Infinity;
    let n = 0;
    for (const b of bars1) {
      if (b.t < start || b.t + MIN > end) continue;
      hi = Math.max(hi, b.h);
      lo = Math.min(lo, b.l);
      n++;
    }
    if (n >= 10) out.push({ label, hi, lo, end });
  }
  return out;
}

/** Today's high / low from 1-minute candles that ended by `ms` (null before the session's first candle). */
export function dayBeforeFn(bars1: Bar[]): CtxA["dayBefore"] {
  const memo = new Map<number, { ts: number[]; hi: number[]; lo: number[]; open: number }>();
  return (ms) => {
    const day = istDay(ms);
    if (!memo.has(day)) {
      const own = bars1.filter((b) => istDay(b.t) === day);
      const ts: number[] = [];
      const hi: number[] = [];
      const lo: number[] = [];
      for (const b of own) {
        ts.push(b.t + MIN);
        hi.push(Math.max(hi.length ? hi[hi.length - 1] : -Infinity, b.h));
        lo.push(Math.min(lo.length ? lo[lo.length - 1] : Infinity, b.l));
      }
      memo.set(day, { ts, hi, lo, open: own.length ? own[0].t : NaN });
    }
    const x = memo.get(day)!;
    let lo = 0;
    let hi = x.ts.length - 1;
    let k = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (x.ts[mid] <= ms) {
        k = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return k >= 0 ? { hi: x.hi[k], lo: x.lo[k], open: x.open } : null;
  };
}

export interface OppDecision {
  opp: Opp;
  score: ScoreV2;
  plan: PlanV2;
  pick: OptionPick | null;
  exec: ExecV2;
}

export interface DecideEnvV2 {
  price: number;
  atr5: number;
  frames: FastFrame[];
  trend15: "up" | "down" | "range" | "unknown";
  catalyst: Catalyst | null;
  backdrop: 1 | -1 | 0;
  option: (side: Side) => OptionPick | null;
  zones: ZoneV2[];
  lot: number;
  tick: number;
  costs: CostModel;
  settings: BestSettings;
  minutesToClose: number;
  session: { open: boolean; lastEntryPassed: boolean; eiaBlock: boolean };
  rel: RelRow[];
  risk: string[];
  threshold: (e: EngineId) => number | null;
}

/** The nearest strong zone the move would run into (its facing edge), within 3 ATR5. */
function opposing(side: Side, price: number, zones: ZoneV2[], a5: number): number | null {
  const d = side === "CE" ? 1 : -1;
  const edges = zones.filter((z) => z.strength >= 40).map((z) => (d === 1 ? z.lower : z.upper)).filter((e) => d * (e - price) > 0.1 * a5 && d * (e - price) <= 3 * a5);
  return edges.length ? edges.sort((p, q) => d * (p - q))[0] : null;
}

export function decideV2(opp: Opp, env: DecideEnvV2): OppDecision {
  const pick = env.option(opp.side);
  const plan = planV2({ opp, entry: env.price, atr5: env.atr5, opposing: opposing(opp.side, env.price, env.zones, env.atr5), pick, lot: env.lot, tick: env.tick, costs: env.costs, targetRs: env.settings.targetRs, mode: env.settings.mode, lots: env.settings.lots, minutesToClose: env.minutesToClose });
  const frame = env.frames.find((f) => f.tf === opp.tf) ?? env.frames[0];
  const score = scoreV2({ opp, frame, atr5: env.atr5, trend15: env.trend15, catalyst: env.catalyst, backdrop: env.backdrop, opt: pick?.chosen ?? null, stopAtr5: plan.stopAtr5 });
  const d = opp.side === "CE" ? 1 : -1;
  const against = env.catalyst && env.catalyst.dir === -d && env.catalyst.strength >= 50 ? env.catalyst.label : null;
  const exec = executeV2({ opp, score, plan, pick, session: env.session, rel: env.rel, risk: env.risk, threshold: env.threshold(opp.engine), catalystAgainst: against });
  return { opp, score, plan, pick, exec };
}

const statusRank = (x: OppDecision) => (x.exec.executable ? 4 : x.exec.status === "PRICE CONFIRMED — EXECUTION BLOCKED" ? 3 : x.exec.status === "WATCH" ? 2 : 1);
/** Executable first, then confirmed-but-blocked, then watching, then extended; within each, the higher score. */
export const bestDecision = (p: OppDecision, q: OppDecision) => statusRank(q) - statusRank(p) || q.score.opportunity - p.score.opportunity;
