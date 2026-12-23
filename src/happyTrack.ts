// The server's step for futures-tracked Ai Happy paper calls (reality audit, 23 Dec 2026: fix 1, with
// fix 8's quotes). On every trade-log tick the call's tested futures exits are replayed on the futures'
// finished 5-minute candles since entry (frontend/src/utils/strategy/futuresExit.ts). Once a rule has
// fired, the call is closed at the option's live premium on that tick -- a real price; with no live
// premium it waits for the next tick, and with no futures candles nothing is decided. The spread seen at
// each tick and the quote at exit are kept with the call, so the option model can be checked later.

import type { Candle } from "../frontend/src/types";
import { impliedVol, tradingYears } from "../frontend/src/utils/strategy/black76";
import { futuresExit } from "../frontend/src/utils/strategy/futuresExit";
import { addTick, quoteSnap } from "../frontend/src/utils/strategy/quotes";
import { futuresPlanOf } from "../frontend/src/utils/strategy/record";
import type { Bar } from "../frontend/src/utils/strategy/series";
import { sessionCloseFor, type TradeLogEntry } from "../frontend/src/utils/tradeLogCore";

const STATUS = { stop: "sl_hit", breakeven: "stopped_breakeven", target: "target3_hit", time: "closed_eod" } as const;

export interface LegQuote {
  ltp: number | null;
  bid: number | null;
  ask: number | null;
}

type QuotedLeg = { ltp: number | null; bid?: number | null; ask?: number | null };
type QuotedChain = { rows: { strike: number; call: QuotedLeg; put: QuotedLeg }[] };

/** The live quote of one option leg from a fetched chain; null when the strike is not in it. */
export function legQuote(o: QuotedChain | null, strike: number, side: "CE" | "PE"): LegQuote | null {
  const row = o?.rows.find((r) => r.strike === strike);
  if (!row) return null;
  const leg = side === "CE" ? row.call : row.put;
  return { ltp: leg.ltp ?? null, bid: leg.bid ?? null, ask: leg.ask ?? null };
}

const toBar = (c: Candle): Bar => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 });

/** One tick of a futures-tracked call. Returns the same entry when nothing changed. */
export function trackFuturesCall(e: TradeLogEntry, c5: Candle[] | null, quote: LegQuote | null, expiry: string | null, now: number): TradeLogEntry {
  const plan = futuresPlanOf(e);
  if (!plan || e.closed || !e.signal) return e;
  const ltp = typeof quote?.ltp === "number" && quote.ltp > 0 ? quote.ltp : null;
  let next = e;
  if (ltp !== null) next = { ...next, highWaterMark: Math.max(next.highWaterMark ?? next.entry, ltp), signal: { ...next.signal!, quotes: addTick(next.signal!.quotes, ltp, quote!.bid, quote!.ask) } };
  if (!c5?.length) return next;
  const st = futuresExit(plan, c5.map(toBar), sessionCloseFor(e.openedAt), now);
  if (st.atCost && !next.targetsHit[0]) next = { ...next, targetsHit: [true, next.targetsHit[1], next.targetsHit[2]] };
  if (!st.exit || ltp === null) return next;
  const F = c5[c5.length - 1].close;
  const T = tradingYears(now, expiry);
  const call = e.optSide === "CE";
  const iv = T !== null && T > 0 ? impliedVol(ltp, F, e.strike, T, call) : null;
  const modelIv = e.signal.quoteIn?.modelIv != null ? e.signal.quoteIn.modelIv / 100 : null;
  const quoteOut = quoteSnap({ at: now, ltp, bid: quote!.bid, ask: quote!.ask, ivPct: iv !== null ? iv * 100 : null, F, K: e.strike, T, modelIv, call });
  const k = st.exit.kind;
  const targetsHit: [boolean, boolean, boolean] = k === "target" ? [true, true, true] : k === "breakeven" ? [true, next.targetsHit[1], next.targetsHit[2]] : next.targetsHit;
  return { ...next, targetsHit, status: STATUS[k], closed: true, closedAt: now, exitPrice: ltp, signal: { ...next.signal!, quoteOut, exitRuleAt: st.exit.at } };
}
