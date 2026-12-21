// The option money model for the strategy audit. No MCX option history is
// available, so every option price here is MODELLED -- and said so in every
// report:
//   * Black-76 (options on futures), at-the-money strike at entry;
//   * volatility = the futures' own realized volatility over the last ~5
//     sessions x 1.15 (options usually price above realized), floored/capped;
//   * days to expiry from an approximate MCX calendar (crude ~16th, gas ~24th
//     of each month), so time decay is real and grows near expiry;
//   * bid-ask spread paid on BOTH sides (half-spread each way, at least one
//     tick), and every MCX charge (brokerage, exchange fee, CTT, stamp duty,
//     SEBI fee, GST).
// It does not know real intraday IV changes (a crush after news, a spike in
// panic) -- a stated limit, not a hidden one.

export type Sym = "CRUDEOIL" | "NATURALGAS";

export const LOT: Record<Sym, number> = { CRUDEOIL: 100, NATURALGAS: 1250 };
export const STRIKE_STEP: Record<Sym, number> = { CRUDEOIL: 50, NATURALGAS: 5 };
export const TICK: Record<Sym, number> = { CRUDEOIL: 0.1, NATURALGAS: 0.05 };
/** Half the bid-ask spread, as a share of the premium, paid on entry AND on exit (base case). */
export const HALF_SPREAD: Record<Sym, number> = { CRUDEOIL: 0.004, NATURALGAS: 0.008 };
const IV_FLOOR: Record<Sym, number> = { CRUDEOIL: 0.22, NATURALGAS: 0.4 };
const IV_CAP: Record<Sym, number> = { CRUDEOIL: 1.0, NATURALGAS: 1.6 };
const IV_OVER_RV = 1.15;
const RATE = 0.065;
const YEAR_MS = 365 * 86_400_000;
const IST_MS = 5.5 * 3600_000;

/** Standard normal CDF (Abramowitz & Stegun 7.1.26, error < 1.5e-7). */
export function normCdf(x: number): number {
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

/** Black-76 price of a call / put on a future. T in years. */
export function black76(F: number, K: number, T: number, sigma: number, call: boolean): number {
  const df = Math.exp(-RATE * Math.max(T, 0));
  if (T <= 1e-6 || sigma <= 0) return df * Math.max(0, call ? F - K : K - F);
  const v = sigma * Math.sqrt(T);
  const d1 = (Math.log(F / K) + (v * v) / 2) / v;
  const d2 = d1 - v;
  return call ? df * (F * normCdf(d1) - K * normCdf(d2)) : df * (K * normCdf(-d2) - F * normCdf(-d1));
}

/** Approximate monthly option expiry (23:30 IST) at or after `ms`: crude around the 16th, gas around the 24th, moved back off weekends. */
export function expiryAfter(ms: number, sym: Sym): number {
  const day = sym === "CRUDEOIL" ? 16 : 24;
  const ist = new Date(ms + IST_MS);
  for (let k = 0; k < 3; k++) {
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + k, day));
    while (d.getUTCDay() === 0 || d.getUTCDay() === 6) d.setUTCDate(d.getUTCDate() - 1);
    const at = d.getTime() + (23 * 60 + 30) * 60_000 - IST_MS;
    if (at > ms) return at;
  }
  return ms + 30 * 86_400_000;
}

/** Calendar years from `ms` to the expiry (sensitivity check only -- see tradingClock). */
export const yearsTo = (ms: number, expiry: number) => Math.max(0, (expiry - ms) / YEAR_MS);

const DAY_MS = 86_400_000;
const istDayOf = (ms: number) => Math.floor((ms + IST_MS) / DAY_MS);

/**
 * Time to expiry in TRADING years (252 sessions a year), for a trade opened
 * on the session that closes at `closeToday`. Prices only move during the
 * session, so the option's time value must run out during the session too:
 * spreading the decay over all 24 hours would hand an intraday option buyer
 * a free gift (the harness's random-price check caught exactly that).
 * Weekdays count as sessions; exchange holidays are not modelled.
 */
export function tradingClock(closeToday: number, expiry: number): (ms: number) => number {
  const today = istDayOf(closeToday);
  const sessionMs = closeToday - (today * DAY_MS - IST_MS + 9 * 3600_000);
  let full = 0;
  for (let d = today + 1; d <= istDayOf(expiry); d++) {
    const wd = new Date(d * DAY_MS).getUTCDay();
    if (wd !== 0 && wd !== 6) full++;
  }
  return (ms) => Math.max(0, full + Math.max(0, closeToday - ms) / sessionMs) / 252;
}

/**
 * Realized volatility of the 5-minute futures prices over the previous `n`
 * candles (annualized with the data's own candles-per-year), per candle --
 * known before that candle opens.
 */
export function ivSeries(close: number[], barsPerYear: number, sym: Sym, n = 870): number[] {
  const out = new Array<number>(close.length).fill(NaN);
  let s = 0;
  let s2 = 0;
  const r: number[] = new Array(close.length).fill(0);
  for (let i = 1; i < close.length; i++) {
    r[i] = Math.log(close[i] / close[i - 1]);
    // Roll-overs and session gaps make the odd huge jump; cap one candle's move at 4%.
    if (Math.abs(r[i]) > 0.04) r[i] = Math.sign(r[i]) * 0.04;
    s += r[i];
    s2 += r[i] * r[i];
    if (i > n) {
      s -= r[i - n];
      s2 -= r[i - n] * r[i - n];
    }
    if (i >= n) {
      const m = s / n;
      const rv = Math.sqrt(Math.max(0, s2 / n - m * m) * barsPerYear);
      out[i] = Math.min(IV_CAP[sym], Math.max(IV_FLOOR[sym], rv * IV_OVER_RV));
    }
  }
  return out;
}

/** The at-the-money strike for a futures price. */
export const atmStrike = (F: number, sym: Sym) => Math.round(F / STRIKE_STEP[sym]) * STRIKE_STEP[sym];

/** Half-spread paid on one side, in premium points (at least one tick). */
export const halfSpread = (premium: number, sym: Sym, mult = 1) => Math.max(TICK[sym], HALF_SPREAD[sym] * mult * premium);

/**
 * MCX charges for one lot bought at `buy` and sold at `sell` (premium points):
 * brokerage Rs 20 an order, exchange transaction fee 0.05% of premium turnover,
 * CTT 0.05% of the sell premium, stamp duty 0.003% of the buy premium, SEBI fee
 * Rs 10 a crore, GST 18% on brokerage + exchange + SEBI fees.
 */
export function chargesRs(buy: number, sell: number, sym: Sym): number {
  const lot = LOT[sym];
  const turnover = (buy + sell) * lot;
  const brokerage = 40;
  const exchange = 0.0005 * turnover;
  const sebi = (10 / 1e7) * turnover;
  const ctt = 0.0005 * sell * lot;
  const stamp = 0.00003 * buy * lot;
  return brokerage + exchange + sebi + ctt + stamp + 0.18 * (brokerage + exchange + sebi);
}
