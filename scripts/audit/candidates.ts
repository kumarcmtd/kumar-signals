// The new candidate strategies on every timeframe and a small, fixed grid of
// exit settings -- no fine tuning. Each (strategy, timeframe, setting) is one
// "config"; the validation decides which, if any, survive.

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { buildCtx, type StratCtx } from "../../frontend/src/utils/strategy/context";
import { STRATEGIES, type StrategyId, type StratParams } from "../../frontend/src/utils/strategy/strategies";
import type { LabSignal } from "./sim";
import { tfBars } from "./existing";

export const TFS = [5, 10, 15, 30, 60, 240] as const;
/** The timeframe each one checks its trend against (240 -> the daily candle). */
export const HIGHER: Record<number, number> = { 5: 30, 10: 60, 15: 60, 30: 240, 60: 240, 240: 1440 };
export const GRID: StratParams[] = [1, 1.5, 2].flatMap((stopAtr) => [1.5, 2, 3].map((targetR) => ({ stopAtr, targetR })));
/** Short timeframes get a time stop (24 candles); the rest run to the target, stop or day end. */
export const holdMin = (tf: number) => (tf <= 15 ? tf * 24 : undefined);

export interface Config {
  key: string;
  id: StrategyId;
  tf: number;
  p: StratParams;
}

export const configKey = (id: string, tf: number, p: StratParams) => `${id}|${tf}|${p.stopAtr}|${p.targetR}`;

export function allConfigs(): Config[] {
  const out: Config[] = [];
  for (const id of Object.keys(STRATEGIES) as StrategyId[]) for (const tf of TFS) for (const p of GRID) out.push({ key: configKey(id, tf, p), id, tf, p });
  return out;
}

/** Indicator context per timeframe, each with its higher timeframe's trend. */
export function contexts(base: Bar[], daily: Bar[]): Map<number, StratCtx> {
  const bars = new Map<number, Bar[]>();
  const get = (tf: number) => {
    if (tf === 1440) return daily;
    let b = bars.get(tf);
    if (!b) bars.set(tf, (b = tfBars(base, tf)));
    return b;
  };
  const out = new Map<number, StratCtx>();
  for (const tf of TFS) out.set(tf, buildCtx(get(tf), tf, { bars: get(HIGHER[tf]), tf: HIGHER[tf] }));
  return out;
}

/** Calls of one config, known when their candle closed. */
export function configSignals(x: StratCtx, c: Config, from: number): LabSignal[] {
  const fn = STRATEGIES[c.id].fn;
  const out: LabSignal[] = [];
  for (let i = 1; i < x.bars.length; i++) {
    const at = x.bars[i].t + x.tf * 60_000;
    if (at < from) continue;
    const s = fn(x, i, c.p);
    if (!s) continue;
    out.push({ at, side: s.side, tag: c.key, tf: c.tf, ref: s.ref, stop: s.stop, target: s.target, breakevenR: 1, maxHoldMin: holdMin(c.tf), volRank: x.volRank[i] });
  }
  return out;
}
