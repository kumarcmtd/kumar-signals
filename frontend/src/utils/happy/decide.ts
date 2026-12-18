// Ai Happy, step 2: ONE answer per market, from every page at once.
//
//   BUY CE / BUY PE  the Trade Card (the chart check: trend, candles, strength,
//                    news, zone, OI) says TRADE on that side AND a page with a
//                    running call agrees, nobody with a proven record says the
//                    opposite, and a fresh entry is there -- copied only from a
//                    page that made money lately (or the card's own plan),
//                    with a stop no more than 20% below the entry
//   GET READY        pages and the chart agree on the side, but the chart
//                    says wait (wrong moment) -- buy when it turns TRADE
//   WAIT             anything less -- with the one reason that matters most
//   RUNNING          Ai Happy's own call is open: how it is doing, next step
//   CLOSED / DONE    market shut, or two stop-losses today (rest)
// Rules tightened after the first three calls (17 Dec 2026) all hit their
// stop: two were bought while the chart said avoid, one carried a 38% stop.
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
/** The stop may sit at most this share below the entry premium. */
export const MAX_RISK = 0.2;
/** A page's levels are copied only if it won at least this often (and made money). */
export const SOURCE_MIN_PCT = 40;
/** No new call on a market for this long (minutes) after Ai Happy's stop-loss there. */
export const COOL_OFF_MIN = 60;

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
  /** After Ai Happy's stop-loss on this market: no new call before this time. */
  coolOffUntil: number | null;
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
const pct = (v: Trust) => (v.proven && v.winPct !== null ? `${v.winPct}%${v.profitable ? "" : ", losing"}` : "new");
const names = (vs: PageVote[]) => vs.map((v) => `${v.page} (${pct(v)})`).join(", ");

/** Weighted support for one side: each page by its record (older calls count less), the Trade Card by Ai-Trust's record. */
export function support(votes: PageVote[], card: CardRead | null, side: Side): number {
  let s = 0;
  for (const v of votes) if (v.side === side) s += v.trust * (v.ageMin <= FRESH_MIN ? 1 : v.ageMin <= 120 ? 0.75 : 0.5);
  if (tradeOf(card, side)) s += card!.trust.trust;
  else if (leanOf(card, side)) s += card!.trust.trust / 2;
  return Math.round(s * 100) / 100;
}

/** A stop no more than MAX_RISK below the entry, and at least as much to gain at T2 as there is to lose. */
export const safeRisk = (entry: number, stop: number, t2: number) => stop < entry && stop >= entry * (1 - MAX_RISK) && t2 - entry >= entry - stop;

/**
 * The entry: the most trusted fresh call (not run away, not gone wrong, safe
 * stop) from a page that is proven AND made money lately -- else the Trade
 * Card's own option plan, if its stop is safe too.
 */
export function entryPlan(agree: PageVote[], card: CardRead | null, side: Side, ltp: HappyInput["ltp"]): HappyPlan | null {
  const fresh = agree
    .filter((v) => v.profitable && (v.winPct ?? 0) >= SOURCE_MIN_PCT && v.ageMin <= FRESH_MIN && !v.call.targetsHit[0])
    .map((v) => ({ v, live: ltp(v.call.strike, v.side) }))
    .filter(({ v, live }) => {
      const c = v.call;
      if (live === null) return v.ageMin <= 10 && safeRisk(c.entry, c.stop, c.targets[1]);
      return live > c.entry - 0.5 * (c.entry - c.stop) && live <= c.entry + CHASE * (c.targets[0] - c.entry) && safeRisk(live, c.stop, c.targets[1]);
    })
    .sort((a, b) => b.v.trust - a.v.trust || b.v.call.openedAt - a.v.call.openedAt);
  if (fresh[0]) {
    const { v, live } = fresh[0];
    return { strike: v.call.strike, side, entry: live ?? v.call.entry, stop: v.call.stop, targets: v.call.targets, from: v.page, fromCode: v.code };
  }
  const p = card?.pick;
  if (tradeOf(card, side) && p && p.side === side && p.ltp !== null && p.atStop !== null && p.atT1 !== null && p.atT1 > p.ltp) {
    const t2 = p.atT2 !== null && p.atT2 > p.atT1 ? p.atT2 : p.atT1;
    if (safeRisk(p.ltp, p.atStop, t2)) return { strike: p.strike, side, entry: p.ltp, stop: p.atStop, targets: [p.atT1, t2, t2], from: "Trade Card", fromCode: "TC" };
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
  const hh = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
  if (x.coolOffUntil !== null && x.now < x.coolOffUntil) return wait(`Cooling off after a stop-loss here — no new call before ${hh(x.coolOffUntil)}.`);
  if (!lead) return wait("No page has a call running right now. Ai Happy waits until pages and the chart agree.");

  const other: Side = lead === "CE" ? "PE" : "CE";
  const card = x.card;
  const provenAgainst = against.filter((v) => v.proven && v.trust >= 0.4);
  if (provenAgainst.length || tradeOf(card, other) || leanOf(card, other) || Math.min(ce, pe) >= 0.6 * Math.max(ce, pe)) {
    const list = (s: Side) => [...x.votes.filter((v) => v.side === s).map((v) => v.page), ...(tradeOf(card, s) || leanOf(card, s) ? ["Trade Card"] : [])].join(", ") || "—";
    return wait(`Pages and chart disagree — CE: ${list("CE")} · PE: ${list("PE")}. Sit out till they agree.`);
  }
  // The chart check is the referee: no BUY unless it says TRADE on this side.
  if (!card || card.action === "AVOID" || card.action === "CLOSED" || card.action === "NO_DATA") return wait(`The chart check says no trade${card?.reason ? `: ${card.reason}` : "."}`, agree.length ? [`Pages on ${lead}: ${names(agree)}`] : []);
  if (leanOf(card, lead)) return { ...wait(`Pages and the chart agree on ${lead}, but the chart says wait: ${card.reason} Ai Happy buys when it turns TRADE.`, agree.length ? [`Pages on ${lead}: ${names(agree)}`] : []), title: `GET READY · ${lead}` };
  if (!agree.length) return wait(`The chart check says TRADE ${lead} — waiting for a page to agree.`);
  if (x.news?.[lead] === "strongly_against") return wait(`News is strongly against ${lead} — one headline can turn it. Wait.`);
  const plan = entryPlan(agree, card, lead, x.ltp);
  if (!plan) return wait(`TRADE ${lead} on the chart, but no money-making page has a fresh entry with a safe stop (at most ${Math.round(MAX_RISK * 100)}% risk) — waiting.`, [`Pages on ${lead}: ${names(agree)}`]);

  const families = new Set(agree.map((v) => v.family));
  const stars = 2 + (agree.length >= 2 ? 1 : 0) + (families.size >= 2 ? 1 : 0) + (agree.some((v) => v.profitable && (v.winPct ?? 0) >= 50) ? 1 : 0) - (x.news?.[lead] === "against" ? 1 : 0);
  const src = agree.find((v) => v.page === plan.from);
  const why: string[] = [`Chart check: TRADE ${lead} — all 6 checks pass ✓`, `${agree.length} page${agree.length > 1 ? "s" : ""} agree: ${names(agree)}`];
  why.push(src ? `Levels from ${src.page}: ${src.winPct}% success, ${src.netRs !== null && src.netRs >= 0 ? "+" : "−"}₹${Math.abs(src.netRs ?? 0).toLocaleString("en-IN")} a lot in 30 days` : "Levels from the Trade Card's own plan");
  if (x.news) why.push(x.news[lead] === "with" ? `News supports ${lead}` : x.news[lead] === "against" ? `News is against ${lead} — keep the stop tight` : "News is quiet");
  if (against.length) why.push(`${names(against)} say${against.length > 1 ? "" : "s"} ${other} — weaker record, counts for less`);
  return { ...base, action: "BUY", side: lead, title: `BUY ${lead}`, reason: `Buy ${plan.strike} ${lead} near ${rs(plan.entry)} — ${plan.from}'s levels.`, why, stars: Math.max(1, Math.min(5, stars)), plan };
}
