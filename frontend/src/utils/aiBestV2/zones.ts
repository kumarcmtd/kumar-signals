// AI-BEST V2 dynamic support / resistance zones, built from real swing points: the 5-minute chart's last two
// sessions and the 15-minute chart's last ~7 sessions (swing points only once their right-hand candles have closed).
// Nearby swing points (within 0.4 ATR5) merge into one zone, at most 0.8 ATR5 wide. Each zone is scored 0-100 on
// what the brief asks for: genuine tests, how strongly price reacted from it, recency, volume at the level, sweeps
// that were reclaimed (strength) versus clean breaks (weakness), and how tight it is relative to volatility.

import type { Series } from "../radar/series";

export interface ZoneV2 {
  lower: number;
  upper: number;
  /** Swing points that turned there (genuine tests), and how they reacted. */
  tests: number;
  reactAtr: number;
  /** 5-minute candles since the latest test. */
  ageBars: number;
  relVol: number | null;
  reclaims: number;
  breaks: number;
  strength: number;
  role: "support" | "resistance" | "inside";
  why: string[];
}

interface Point {
  price: number;
  react: number;
  vol: number | null;
  t: number;
}

const LOOK5 = 348;
const LOOK15 = 400;

/** Reaction of a swing point within 12 of its own candles (in that series' ATR), using only candles up to `t`. */
function react(s: Series, i: number, kind: "high" | "low", t: number): number {
  const end = Math.min(t, i + 12);
  if (end <= i) return 0;
  const a = s.atr[i] > 0 ? s.atr[i] : NaN;
  if (!(a > 0)) return 0;
  const move = kind === "low" ? s.r.h.max(i + 1, end) - s.bars[i].l : s.bars[i].h - s.r.l.min(i + 1, end);
  return Math.min(4, Math.max(0, move / a));
}

function points(s: Series, t: number, look: number): (Point & { kind: "high" | "low" })[] {
  const out: (Point & { kind: "high" | "low" })[] = [];
  for (const p of s.piv) {
    if (p.known > t || p.i < t - look) continue;
    out.push({ price: p.price, kind: p.kind, react: react(s, p.i, p.kind, t), vol: s.relVol[p.i] ?? null, t: s.bars[p.i].t });
  }
  return out;
}

/** Zones known at the 5-minute candle t5 (and 15-minute candle t15), scored against the latest price. */
export function zonesV2(s5: Series, t5: number, s15: Series | null, t15: number, atr5: number): ZoneV2[] {
  if (!(atr5 > 0) || t5 < 20) return [];
  const pts = [...points(s5, t5, LOOK5), ...(s15 && t15 >= 20 ? points(s15, t15, LOOK15) : [])].sort((a, b) => a.price - b.price);
  const groups: (typeof pts)[] = [];
  for (const p of pts) {
    const g = groups[groups.length - 1];
    if (g && p.price - g[g.length - 1].price <= 0.4 * atr5 && p.price - g[0].price <= 0.8 * atr5) g.push(p);
    else groups.push([p]);
  }
  const price = s5.bars[t5].c;
  const from = Math.max(1, t5 - LOOK5);
  const out: ZoneV2[] = [];
  for (const g of groups) {
    let lower = g[0].price;
    let upper = g[g.length - 1].price;
    if (upper - lower < 0.15 * atr5) {
      const mid = (upper + lower) / 2;
      lower = mid - 0.075 * atr5;
      upper = mid + 0.075 * atr5;
    }
    // Break-and-reclaim behaviour on the 5-minute closes of the last two sessions.
    let reclaims = 0;
    let breaks = 0;
    for (let k = from; k <= t5; k++) {
      const c = s5.bars[k].c;
      const prev = s5.bars[k - 1].c;
      const downBreak = prev >= lower && c < lower - 0.25 * atr5;
      const upBreak = prev <= upper && c > upper + 0.25 * atr5;
      if (!downBreak && !upBreak) continue;
      let back = false;
      for (let j = k + 1; j <= Math.min(t5, k + 6); j++) if (downBreak ? s5.bars[j].c > lower : s5.bars[j].c < upper) back = true;
      if (back) reclaims++;
      else if (k + 6 <= t5) breaks++;
    }
    const tests = g.length;
    const reactAtr = g.reduce((s, p) => s + p.react, 0) / tests;
    const latest = Math.max(...g.map((p) => p.t));
    const ageBars = Math.max(0, Math.round((s5.bars[t5].t - latest) / 300_000));
    const vols = g.map((p) => p.vol).filter((v): v is number => v !== null);
    const relVol = vols.length ? vols.reduce((a, b) => a + b, 0) / vols.length : null;
    const width = (upper - lower) / atr5;
    const strength = Math.round(
      Math.max(
        0,
        Math.min(
          100,
          10 + 30 * Math.min(1, tests / 4) + 20 * Math.min(1, reactAtr / 2) + 15 * Math.max(0, 1 - ageBars / LOOK5) + 10 * Math.min(1, (relVol ?? 1) / 1.5) + 10 * Math.min(1, reclaims / 2) - 15 * Math.min(1, breaks / 2) + 5 * Math.max(0, 1 - width),
        ),
      ),
    );
    out.push({
      lower,
      upper,
      tests,
      reactAtr: Math.round(reactAtr * 10) / 10,
      ageBars,
      relVol: relVol === null ? null : Math.round(relVol * 100) / 100,
      reclaims,
      breaks,
      strength,
      role: price > upper ? "support" : price < lower ? "resistance" : "inside",
      why: [`${tests} test${tests > 1 ? "s" : ""}`, `reactions ${reactAtr.toFixed(1)} ATR`, `last test ${ageBars} five-minute candles ago`, relVol === null ? "volume unknown" : `volume ${relVol.toFixed(1)}× at the level`, `${reclaims} sweep${reclaims === 1 ? "" : "s"} reclaimed, ${breaks} clean break${breaks === 1 ? "" : "s"}`],
    });
  }
  return out;
}
