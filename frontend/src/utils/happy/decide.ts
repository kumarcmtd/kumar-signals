// Ai Happy, step 2: ONE answer per market, from every page at once.
//
//   BUY CE / BUY PE  two or more sources agree (pages with a running call, or
//                    the Trade Card), nobody with a proven record says the
//                    opposite, news is not strongly against, and there is a
//                    fresh entry that has not run away
//   WAIT             anything less -- with the one reason that matters most
//   RUNNING          Ai Happy's own call is open: how it is doing, next step
//   CLOSED / DONE    market shut, or two stop-losses today (rest)
// Not a forecast: the weights are the pages' own recorded results.

import { effectiveStopFor, type TradeLogEntry } from "../tradeLogCore";
import type { TradeAction } from "../tradeVerdict";
import type { newsVsSide } from "../newsPulse";
import type { PageVote, Trust } from "./votes";

export type NewsSide = ReturnType<typeof newsVsSide>;
type Side = "CE" | "PE";

/** A page call younger than this (minutes) can still be followed... */
export const FRESH_MIN = 45;
/** ...if its premium is at most this far (share of the way) to T1. */
export const CHASE = 0.3;
/** No new call this many minutes before an EIA report, or this many after. */
export const EVENT_BEFORE = 20;
export const EVENT_AFTER = 10;
/** No new call in the last half hour of MCX. */
export const CLOSE_BUFFER = 30;
/** Two stop-losses in a day = done for the day. */
export const MAX_STOPS = 2;
/** Ai Happy's own new call reads "BUY" this long (minutes), while the entry is still fair. */
export const NEW_CALL_MIN = 10;

export interface CardRead {
  action: TradeAction;
  side: Side | null;
  reason: string;
  /** Ai-Trust's record -- the Trade Card's own calls. */
  trust: Trust;
  pick: { strike: number; side: Side; ltp: number | null; atStop: number | null; atT1: number | null; atT2: number | null } | null;
}

export interface HappyInput {
  now: number;
  /** The Trade Card has a reading -- no BUY on half-loaded data. */
  ready: boolean;
  marketOpen: boolean;
  minutesToClose: number | null;
  votes: PageVote[];
  card: CardRead | null;
  news: Record<Side, NewsSide> | null;
  event: { name: string; istLabel: string; minutesAway: number; minutesSince: number } | null;
  expiryToday: boolean;
  /** Ai Happy stop-losses today, both markets. */
  stopsToday: number;
  /** Ai Happy's own open call on this market. */
  running: TradeLogEntry | null;
  ltp: (strike: number, side: Side) => number | null;
}

export interface HappyPlan {
  strike: number;
  side: Side;
  entry: number;
  stop: number;
  targets: [number, number, number];
  /** Whose levels these are. */
  from: string;
  fromCode: string;
  /** RUNNING only: which targets the call has reached. */
  hits?: [boolean, boolean, boolean];
}

export type HappyAction = "BUY" | "WAIT" | "RUNNING" | "CLOSED" | "DONE";

export interface HappyDecision {
  action: HappyAction;
  /** The BUY / RUNNING side, or which way it leans. */
  side: Side | null;
  title: string;
  reason: string;
  why: string[];
  /** Strength 0..5 (BUY only). */
  stars: number;
  /** RUNNING only: Ai Happy's call is new and still a fair buy -- shown as BUY. */
  fresh?: boolean;
  plan: HappyPlan | null;
  agree: PageVote[];
  against: PageVote[];
  ce: number;
  pe: number;
}

const tradeOf = (c: CardRead | null, side: Side) => !!c && c.side === side && (c.action === "TRADE_CE" || c.action === "TRADE_PE");
const leanOf = (c: CardRead | null, side: Side) => !!c && c.side === side && (c.action === "WAIT_CE" || c.action === "WAIT_PE");
const rs = (n: number) => `₹${n.toFixed(2)}`;
const pct = (v: Trust) => (v.proven && v.winPct !== null ? `${v.winPct}%` : "new");
const names = (vs: PageVote[]) => vs.map((v) => `${v.page} (${pct(v)})`).join(", ");

/** Weighted support for one side: each page by its record (older calls count less), the Trade Card by Ai-Trust's record. */
export function support(votes: PageVote[], card: CardRead | null, side: Side): number {
  let s = 0;
  for (const v of votes) if (v.side === side) s += v.trust * (v.ageMin <= FRESH_MIN ? 1 : v.ageMin <= 120 ? 0.75 : 0.5);
  if (tradeOf(card, side)) s += card!.trust.trust;
  else if (leanOf(card, side)) s += card!.trust.trust / 2;
  return Math.round(s * 100) / 100;
}

/** The entry: the most trusted fresh page call that has not run away (or gone wrong), else the Trade Card's own option plan. */
export function entryPlan(agree: PageVote[], card: CardRead | null, side: Side, ltp: HappyInput["ltp"]): HappyPlan | null {
  const fresh = agree
    .filter((v) => v.ageMin <= FRESH_MIN && !v.call.targetsHit[0])
    .map((v) => ({ v, live: ltp(v.call.strike, v.side) }))
    .filter(({ v, live }) => {
      const c = v.call;
      if (live === null) return v.ageMin <= 10;
      return live > c.entry - 0.5 * (c.entry - c.stop) && live <= c.entry + CHASE * (c.targets[0] - c.entry);
    })
    .sort((a, b) => b.v.trust - a.v.trust || b.v.call.openedAt - a.v.call.openedAt);
  if (fresh[0]) {
    const { v, live } = fresh[0];
    return { strike: v.call.strike, side, entry: live ?? v.call.entry, stop: v.call.stop, targets: v.call.targets, from: v.page, fromCode: v.code };
  }
  const p = card?.pick;
  if (tradeOf(card, side) && p && p.side === side && p.ltp !== null && p.atStop !== null && p.atT1 !== null && p.ltp > p.atStop && p.atT1 > p.ltp) {
    const t2 = p.atT2 !== null && p.atT2 > p.atT1 ? p.atT2 : p.atT1;
    return { strike: p.strike, side, entry: p.ltp, stop: p.atStop, targets: [p.atT1, t2, t2], from: "Trade Card", fromCode: "TC" };
  }
  return null;
}

function runningCall(x: HappyInput, base: HappyDecision): HappyDecision {
  const e = x.running!;
  const live = x.ltp(e.strike, e.optSide);
  const stop = effectiveStopFor(e);
  const [t1, t2, t3] = e.targets;
  const why = [
    e.targetsHit[1]
      ? `T2 done ✓ — stop moved up to ${rs(stop)}. Last target T3 ${rs(t3)}.`
      : e.targetsHit[0]
        ? `T1 done ✓ — stop moved to your entry ${rs(stop)}: a no-loss trade now. Next T2 ${rs(t2)}.`
        : `Next: T1 ${rs(t1)} — book half there and move the stop to entry.`,
  ];
  const opp: Side = e.optSide === "CE" ? "PE" : "CE";
  if (base.side === opp && (opp === "CE" ? base.ce : base.pe) >= 0.6) why.push(`⚠️ Pages now lean ${opp} — think about booking early.`);
  if (x.event && x.event.minutesAway <= EVENT_BEFORE) why.push(`⚠️ ${x.event.name} at ${x.event.istLabel} — book some profit before it.`);
  // Just called and the premium has not run away: it is still a BUY for you.
  const fairUpTo = e.entry + CHASE * (t1 - e.entry);
  const fresh = x.now - e.openedAt <= NEW_CALL_MIN * 60_000 && !e.targetsHit[0] && (live === null || (live <= fairUpTo && live > stop));
  if (fresh) {
    const saved = /(\d)\/5/.exec(e.meta?.label ?? "");
    return {
      ...base,
      action: "RUNNING",
      fresh: true,
      side: e.optSide,
      title: `BUY ${e.optSide}`,
      reason: `New call — buy ${e.strike} ${e.optSide} near ${rs(e.entry)} (fair up to ${rs(fairUpTo)}).`,
      why: [...(e.meta?.reasons.slice(1) ?? []), ...why.slice(1)],
      stars: saved ? Number(saved[1]) : 0,
      plan: { strike: e.strike, side: e.optSide, entry: e.entry, stop, targets: e.targets, from: "Ai Happy", fromCode: "H", hits: e.targetsHit },
    };
  }
  return {
    ...base,
    action: "RUNNING",
    side: e.optSide,
    title: `RUNNING ${e.optSide}`,
    reason: `${e.strike} ${e.optSide} bought at ${rs(e.entry)}${live !== null ? ` · now ${rs(live)}` : ""} · stop ${rs(stop)}`,
    why,
    plan: { strike: e.strike, side: e.optSide, entry: e.entry, stop, targets: e.targets, from: "Ai Happy", fromCode: "H", hits: e.targetsHit },
  };
}

export function decideHappy(x: HappyInput): HappyDecision {
  const ce = support(x.votes, x.card, "CE");
  const pe = support(x.votes, x.card, "PE");
  const lead: Side | null = ce === 0 && pe === 0 ? null : ce >= pe ? "CE" : "PE";
  const agree = lead ? x.votes.filter((v) => v.side === lead) : [];
  const against = lead ? x.votes.filter((v) => v.side !== lead) : [];
  const base: HappyDecision = { action: "WAIT", side: lead, title: "WAIT", reason: "", why: [], stars: 0, plan: null, agree, against, ce, pe };
  const wait = (reason: string, why: string[] = []): HappyDecision => ({ ...base, title: lead ? `WAIT · leaning ${lead}` : "WAIT", reason, why });

  if (x.running) return runningCall(x, base);
  if (!x.marketOpen) return { ...base, action: "CLOSED", title: "MARKET CLOSED", reason: "MCX is closed — Ai Happy starts again when it opens at 9:00 AM." };
  if (x.stopsToday >= MAX_STOPS) return { ...base, action: "DONE", title: "DONE FOR TODAY", reason: `${x.stopsToday} stop-losses today — protect your money. Fresh start tomorrow.` };
  if (!x.ready) return wait("Reading the live market — one moment. No call is made on half-loaded data.");
  const ev = x.event;
  if (ev && ev.minutesAway <= EVENT_BEFORE) return wait(`${ev.name} at ${ev.istLabel} (in ${ev.minutesAway} min) — price can jump either way. Wait till it is out.`);
  if (ev && ev.minutesSince <= EVENT_AFTER) return wait(`${ev.name} just came out — let the first spike settle for ${EVENT_AFTER} minutes.`);
  if (x.minutesToClose !== null && x.minutesToClose < CLOSE_BUFFER) return wait("Under 30 minutes to MCX close — no new trade now.");
  if (x.expiryToday) return wait("The option expires today — premium melts fastest. No new call today.");
  if (!lead) return wait("No page has a call running right now. Ai Happy waits until pages agree.");

  const other: Side = lead === "CE" ? "PE" : "CE";
  const cardSays = tradeOf(x.card, lead) || leanOf(x.card, lead);
  const sources = agree.length + (cardSays ? 1 : 0);
  const provenAgainst = against.filter((v) => v.proven && v.trust >= 0.4);
  if (provenAgainst.length || tradeOf(x.card, other) || Math.min(ce, pe) >= 0.6 * Math.max(ce, pe)) {
    const list = (s: Side) => [...x.votes.filter((v) => v.side === s).map((v) => v.page), ...(tradeOf(x.card, s) || leanOf(x.card, s) ? ["Trade Card"] : [])].join(", ") || "—";
    return wait(`Pages disagree — CE: ${list("CE")} · PE: ${list("PE")}. Sit out till they agree.`);
  }
  if (sources < 2) return wait(`Only ${agree[0] ? `${agree[0].page} (${pct(agree[0])})` : "the Trade Card"} says ${lead} — waiting for a second page to agree.`);
  if (x.news?.[lead] === "strongly_against") return wait(`News is strongly against ${lead} — one headline can turn it. Wait.`);
  const plan = entryPlan(agree, x.card, lead, x.ltp);
  if (!plan) return wait(`${lead} side, but those calls have already moved — don't chase. Wait for a fresh call.`, agree.length ? [`On ${lead}: ${names(agree)}`] : []);

  const families = new Set([...agree.map((v) => v.family), ...(cardSays ? ["card"] : [])]);
  const stars =
    Math.min(3, sources) +
    (families.size >= 2 ? 1 : 0) +
    (tradeOf(x.card, lead) ? 1 : 0) +
    (agree.some((v) => v.proven && (v.winPct ?? 0) >= 50) ? 1 : 0) -
    (x.card?.action === "AVOID" ? 1 : 0) -
    (x.news?.[lead] === "against" ? 1 : 0);
  const why: string[] = [];
  if (agree.length) why.push(`${agree.length} page${agree.length > 1 ? "s" : ""} say ${lead}: ${names(agree)}`);
  if (tradeOf(x.card, lead)) why.push("Trade Card: all 6 checks pass ✓");
  else if (leanOf(x.card, lead)) why.push(`Trade Card leans ${lead} too`);
  else if (x.card?.action === "AVOID") why.push(`Trade Card says careful (${x.card.reason}) — trade small`);
  if (x.news) why.push(x.news[lead] === "with" ? `News supports ${lead}` : x.news[lead] === "against" ? `News is against ${lead} — keep the stop tight` : "News is quiet");
  if (against.length) why.push(`${names(against)} say${against.length > 1 ? "" : "s"} ${other} — weaker record, counts for less`);
  return { ...base, action: "BUY", side: lead, title: `BUY ${lead}`, reason: `Buy ${plan.strike} ${lead} near ${rs(plan.entry)} — ${plan.from}'s levels.`, why, stars: Math.max(1, Math.min(5, stars)), plan };
}
