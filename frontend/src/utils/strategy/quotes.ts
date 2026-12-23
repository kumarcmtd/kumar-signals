// Live option quotes kept with each Ai Happy paper call (reality audit, 23 Dec 2026, fix 8), so the
// backtest's option model can be checked against real prices: bid, ask and IV at entry and at exit, the
// model's own premium at the same moment (Black-76 at the volatility the backtest would have used:
// realized x 1.15), and the bid-ask spread seen at every tracker check. Nothing is filled in when the
// exchange gives no quote.

import { b76 } from "./black76";

export interface QuoteSnap {
  at: number;
  ltp: number | null;
  bid: number | null;
  ask: number | null;
  /** Live IV, %. */
  iv: number | null;
  /** The underlying price used. */
  F: number | null;
  /** The volatility the backtest would have used (%), and its Black-76 premium at this moment. */
  modelIv: number | null;
  modelPremium: number | null;
}

/** Spread statistics over the tracker's checks while the call ran. */
export interface QuoteStats {
  /** Checks with a live premium. */
  n: number;
  /** Checks that also had a real bid and ask. */
  withQuote: number;
  /** Sum and largest of the spread, % of the mid. */
  spreadSum: number;
  spreadMax: number;
}

const real = (x: number | null | undefined): number | null => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null);
const r2 = (n: number) => Math.round(n * 100) / 100;

/** The bid-ask spread as % of the mid; null unless both sides are real and in order. */
export function spreadPct(bid: number | null | undefined, ask: number | null | undefined): number | null {
  const b = real(bid);
  const a = real(ask);
  if (b === null || a === null || a < b) return null;
  return r2(((a - b) / ((a + b) / 2)) * 100);
}

export function quoteSnap(x: { at: number; ltp: number | null; bid?: number | null; ask?: number | null; ivPct?: number | null; F: number | null; K: number; T: number | null; modelIv: number | null; call: boolean }): QuoteSnap {
  const F = real(x.F);
  const model = x.modelIv !== null && x.modelIv > 0 && F !== null && x.T !== null && x.T > 0 ? r2(b76(F, x.K, x.T, x.modelIv, x.call)) : null;
  return {
    at: x.at,
    ltp: real(x.ltp),
    bid: real(x.bid),
    ask: real(x.ask),
    iv: real(x.ivPct) !== null ? r2(x.ivPct!) : null,
    F: F !== null ? r2(F) : null,
    modelIv: x.modelIv !== null && x.modelIv > 0 ? r2(x.modelIv * 100) : null,
    modelPremium: model,
  };
}

/** One tracker check added to the spread statistics. */
export function addTick(s: QuoteStats | undefined, ltp: number | null, bid: number | null | undefined, ask: number | null | undefined): QuoteStats {
  const cur = s ?? { n: 0, withQuote: 0, spreadSum: 0, spreadMax: 0 };
  if (real(ltp) === null) return cur;
  const sp = spreadPct(bid, ask);
  return sp === null ? { ...cur, n: cur.n + 1 } : { n: cur.n + 1, withQuote: cur.withQuote + 1, spreadSum: r2(cur.spreadSum + sp), spreadMax: Math.max(cur.spreadMax, sp) };
}
