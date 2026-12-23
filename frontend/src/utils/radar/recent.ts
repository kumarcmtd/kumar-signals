// The recent-miss report on LIVE MCX candles: the same major-move rule and the same radar (replayed candle by
// candle on the 30-minute and 1-hour candles the page already has), so the biggest recent rally and sell-off
// it failed to confirm in time are named with a reason. Finished candles only.

import type { Candle } from "../../types";
import { finishedBars } from "../strategy/live";
import { makeSeries } from "./series";
import { scanSeries } from "./opportunityRadar";
import { zonesAt } from "./zones";
import { eventStats, majorMoves, matchEvents, type Detection, type EventMatch } from "./eventAudit";

export interface RecentMisses {
  stats: ReturnType<typeof eventStats>;
  biggestRally: EventMatch | null;
  biggestSelloff: EventMatch | null;
  days: number;
}

export function recentMisses(c5: Candle[], c30: Candle[] | undefined, now: number): RecentMisses | null {
  const h1 = finishedBars(c5, c30, 60, now).filter((b) => b.t + 3_600_000 <= now);
  if (h1.length < 120) return null;
  const s60 = makeSeries(h1, 60);
  const dets: Detection[] = [];
  for (const tf of [30, 60]) {
    const bars = tf === 60 ? h1 : finishedBars(c5, c30, 30, now).filter((b) => b.t + 1_800_000 <= now);
    const s = tf === 60 ? s60 : makeSeries(bars, 30);
    const seen = new Map<string, string>();
    for (let t = 40; t < bars.length; t++) {
      const now2 = new Map<string, string>();
      for (const o of scanSeries(s, t).obs) {
        if (!o.bias) continue;
        const k = `${o.family}|${o.zone?.id ?? o.bias}`;
        now2.set(k, o.stage);
        if (seen.get(k) !== o.stage) dets.push({ at: bars[t].t + tf * 60_000, dir: o.bias === "CE" ? 1 : -1, family: o.family, state: o.state, stage: o.stage, tf });
      }
      seen.clear();
      for (const [k, v] of now2) seen.set(k, v);
    }
  }
  const events = majorMoves(h1, s60.atr, 60).filter((e) => e.s >= 40);
  const rows = matchEvents(events, dets, 60, { zoneNear: (e) => zonesAt(h1, s60.r, s60.piv, s60.atr[e.s], e.s).some((z) => Math.abs(z.centre - e.startPrice) <= s60.atr[e.s] && z.tests >= 2) });
  const missed = rows.filter((r) => r.status === "missed").sort((a, b) => b.ev.size - a.ev.size);
  return { stats: eventStats(rows), biggestRally: missed.find((r) => r.ev.dir === 1) ?? null, biggestSelloff: missed.find((r) => r.ev.dir === -1) ?? null, days: Math.round((h1[h1.length - 1].t - h1[0].t) / 86_400_000) };
}
