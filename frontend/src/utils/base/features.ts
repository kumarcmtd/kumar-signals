// Base engine evidence score. Twelve facts about a reading, combined by weights FITTED on 2017-20 readings only
// (logistic regression in scripts/audit/baseAudit.ts) and shown as a RANK among those training readings (0-100)
// -- never as a win probability. No score is shown before the audit has run, or where the fitted weights did
// not separate better from worse readings on untouched years (baseFacts.ts says which).

import type { Series } from "../radar/series";
import type { BaseSetup } from "./kit";

export const FEATURES = ["evidence share", "strong zone", "zone tests", "room ahead", "extension", "higher TFs with", "higher TFs against", "volume", "volume missing", "volatility", "own trend with", "US session"] as const;

export interface ScoreModel {
  /** Intercept, then one weight per feature. */
  w: number[];
  /** Training-reading logits at the 0th, 5th, ..., 100th percentile. */
  q: number[];
}

const IST_MS = 5.5 * 3600_000;
const clip = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));

/** The twelve features of a reading at candle t (every one known at t), each scaled to 0..1. */
export function featuresOf(s: Series, t: number, x: BaseSetup, trends: Record<number, string>): number[] {
  const known = x.evidence.filter((e) => e.ok !== null);
  const share = known.length ? known.filter((e) => e.ok).length / known.length : 0;
  const up = x.dir === 1 ? "up" : "down";
  const dn = x.dir === 1 ? "down" : "up";
  const higher = [30, 60, 240].filter((h) => h > s.tf).map((h) => trends[h] ?? "unknown");
  const rv = s.relVol[x.idx];
  const own = trends[s.tf];
  const hour = new Date(s.bars[t].t + IST_MS).getUTCHours();
  return [
    share,
    x.grade?.grade === "STRONG" ? 1 : 0,
    x.zone ? Math.min(x.zone.tests, 6) / 6 : 0,
    x.spaceAtr === null ? 1 : clip(x.spaceAtr, 0, 4) / 4,
    x.extAtr === null ? 0.25 : (clip(x.extAtr, -1, 3) + 1) / 4,
    higher.length ? higher.filter((h) => h === up).length / higher.length : 0,
    higher.length ? higher.filter((h) => h === dn).length / higher.length : 0,
    rv === null || rv === undefined ? 0 : clip(rv, 0, 3) / 3,
    rv === null || rv === undefined ? 1 : 0,
    s.atr20[t] > 0 ? (clip(s.atr5[t] / s.atr20[t], 0.5, 2) - 0.5) / 1.5 : 1 / 3,
    own === up ? 1 : own === dn ? 0 : 0.5,
    hour >= 18 ? 1 : 0,
  ];
}

export const logitOf = (m: ScoreModel, f: number[]) => f.reduce((z, v, i) => z + v * m.w[i + 1], m.w[0]);

/** The reading's rank among the training readings, 0-100 in steps of 5. */
export function rankOf(m: ScoreModel, f: number[]): number {
  const z = logitOf(m, f);
  let k = 0;
  while (k < m.q.length && m.q[k] <= z) k++;
  return clip((k - 1) * 5, 0, 100);
}
