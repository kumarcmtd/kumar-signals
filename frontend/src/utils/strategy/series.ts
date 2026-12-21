// Indicator series for the strategy engine: one value per candle, computed in
// a single pass, using only candles up to and including that one (no look-
// ahead). NaN until enough candles exist. Shared by the app and the lab, so
// a strategy runs on exactly the numbers it was tested on.

export interface Bar {
  /** Candle start, ms. */
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
}

export function emaSeries(v: number[], p: number): number[] {
  const out = new Array<number>(v.length).fill(NaN);
  const k = 2 / (p + 1);
  let e = NaN;
  let sum = 0;
  for (let i = 0; i < v.length; i++) {
    if (i < p) {
      sum += v[i];
      if (i === p - 1) e = sum / p;
    } else e = v[i] * k + e * (1 - k);
    out[i] = i >= p - 1 ? e : NaN;
  }
  return out;
}

/** Wilder's ATR. */
export function atrSeries(b: Bar[], p = 14): number[] {
  const out = new Array<number>(b.length).fill(NaN);
  let a = NaN;
  let sum = 0;
  for (let i = 0; i < b.length; i++) {
    const tr = i === 0 ? b[i].h - b[i].l : Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
    if (i < p) {
      sum += tr;
      if (i === p - 1) a = sum / p;
    } else a = (a * (p - 1) + tr) / p;
    out[i] = i >= p - 1 ? a : NaN;
  }
  return out;
}

/** Wilder's RSI. */
export function rsiSeries(v: number[], p = 14): number[] {
  const out = new Array<number>(v.length).fill(NaN);
  let up = 0;
  let dn = 0;
  for (let i = 1; i < v.length; i++) {
    const d = v[i] - v[i - 1];
    const u = Math.max(0, d);
    const w = Math.max(0, -d);
    if (i <= p) {
      up += u / p;
      dn += w / p;
    } else {
      up = (up * (p - 1) + u) / p;
      dn = (dn * (p - 1) + w) / p;
    }
    if (i >= p) out[i] = dn === 0 ? 100 : 100 - 100 / (1 + up / dn);
  }
  return out;
}

/** Wilder's ADX with +DI / -DI. */
export function adxSeries(b: Bar[], p = 14): { adx: number[]; pdi: number[]; mdi: number[] } {
  const n = b.length;
  const adx = new Array<number>(n).fill(NaN);
  const pdi = new Array<number>(n).fill(NaN);
  const mdi = new Array<number>(n).fill(NaN);
  let tr14 = 0;
  let p14 = 0;
  let m14 = 0;
  let dxSum = 0;
  let a = NaN;
  for (let i = 1; i < n; i++) {
    const up = b[i].h - b[i - 1].h;
    const dn = b[i - 1].l - b[i].l;
    const pdm = up > dn && up > 0 ? up : 0;
    const mdm = dn > up && dn > 0 ? dn : 0;
    const tr = Math.max(b[i].h - b[i].l, Math.abs(b[i].h - b[i - 1].c), Math.abs(b[i].l - b[i - 1].c));
    if (i <= p) {
      tr14 += tr;
      p14 += pdm;
      m14 += mdm;
    } else {
      tr14 = tr14 - tr14 / p + tr;
      p14 = p14 - p14 / p + pdm;
      m14 = m14 - m14 / p + mdm;
    }
    if (i < p) continue;
    const pd = tr14 > 0 ? (100 * p14) / tr14 : 0;
    const md = tr14 > 0 ? (100 * m14) / tr14 : 0;
    pdi[i] = pd;
    mdi[i] = md;
    const dx = pd + md > 0 ? (100 * Math.abs(pd - md)) / (pd + md) : 0;
    if (i < 2 * p) {
      dxSum += dx;
      if (i === 2 * p - 1) a = dxSum / p;
    } else a = (a * (p - 1) + dx) / p;
    if (i >= 2 * p - 1) adx[i] = a;
  }
  return { adx, pdi, mdi };
}

const IST_MS = 5.5 * 3600_000;
const istDayOf = (t: number) => Math.floor((t + IST_MS) / 86_400_000);

/** Session VWAP, reset each IST day (typical price weighted by volume; equal weights when volume is missing). */
export function vwapSeries(b: Bar[]): number[] {
  const out = new Array<number>(b.length).fill(NaN);
  let day = NaN;
  let pv = 0;
  let vol = 0;
  for (let i = 0; i < b.length; i++) {
    const d = istDayOf(b[i].t);
    if (d !== day) {
      day = d;
      pv = 0;
      vol = 0;
    }
    const w = b[i].v > 0 ? b[i].v : 1;
    pv += ((b[i].h + b[i].l + b[i].c) / 3) * w;
    vol += w;
    out[i] = pv / vol;
  }
  return out;
}

/** Highest high / lowest low of the `p` candles BEFORE each candle (the candle itself excluded). */
export function donchianSeries(b: Bar[], p: number): { hi: number[]; lo: number[] } {
  const hi = new Array<number>(b.length).fill(NaN);
  const lo = new Array<number>(b.length).fill(NaN);
  for (let i = p; i < b.length; i++) {
    let h = -Infinity;
    let l = Infinity;
    for (let k = i - p; k < i; k++) {
      if (b[k].h > h) h = b[k].h;
      if (b[k].l < l) l = b[k].l;
    }
    hi[i] = h;
    lo[i] = l;
  }
  return { hi, lo };
}

/** Simple moving average of a series. */
export function smaSeries(v: number[], p: number): number[] {
  const out = new Array<number>(v.length).fill(NaN);
  let s = 0;
  for (let i = 0; i < v.length; i++) {
    s += v[i];
    if (i >= p) s -= v[i - p];
    if (i >= p - 1) out[i] = s / p;
  }
  return out;
}

/** Supertrend (ATR period, multiplier): line and direction (1 up, -1 down). */
export function supertrendSeries(b: Bar[], p = 10, mult = 3): { line: number[]; dir: number[] } {
  const atr = atrSeries(b, p);
  const line = new Array<number>(b.length).fill(NaN);
  const dir = new Array<number>(b.length).fill(0);
  let upper = NaN;
  let lower = NaN;
  let d = 1;
  for (let i = 0; i < b.length; i++) {
    if (!Number.isFinite(atr[i])) continue;
    const mid = (b[i].h + b[i].l) / 2;
    const bu = mid + mult * atr[i];
    const bl = mid - mult * atr[i];
    const prevClose = i > 0 ? b[i - 1].c : b[i].c;
    upper = !Number.isFinite(upper) || bu < upper || prevClose > upper ? bu : upper;
    lower = !Number.isFinite(lower) || bl > lower || prevClose < lower ? bl : lower;
    if (d === 1 && b[i].c < lower) d = -1;
    else if (d === -1 && b[i].c > upper) d = 1;
    dir[i] = d;
    line[i] = d === 1 ? lower : upper;
  }
  return { line, dir };
}

/** Percentile rank (0..1) of each value within the previous `p` values of the same series. */
export function pctRankSeries(v: number[], p: number): number[] {
  const out = new Array<number>(v.length).fill(NaN);
  for (let i = p; i < v.length; i++) {
    if (!Number.isFinite(v[i])) continue;
    let below = 0;
    let seen = 0;
    for (let k = i - p; k < i; k++) {
      if (!Number.isFinite(v[k])) continue;
      seen++;
      if (v[k] < v[i]) below++;
    }
    if (seen >= p / 2) out[i] = below / seen;
  }
  return out;
}
