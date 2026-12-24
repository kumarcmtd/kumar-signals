// AI-BEST risk manager, shared by both engines. Settings are the trader's own (kept on this device, namespaced);
// the limits count AI-BEST's own signals of the day -- never Ai Happy's. No averaging down: one open signal per
// market. No revenge trading: a cool-down after a stop. Daily loss and trade limits stop new signals for the day.

import type { BestSym } from "./kit";

export interface BestSettings {
  targetRs: number;
  mode: "net" | "gross";
  lots: number;
  dailyLossRs: number;
  maxTrades: number;
  cooldownMin: number;
}
export const DEFAULT_SETTINGS: BestSettings = { targetRs: 2000, mode: "net", lots: 1, dailyLossRs: 4000, maxTrades: 3, cooldownMin: 15 };

const num = (x: unknown, lo: number, hi: number, d: number) => {
  const n = typeof x === "number" ? x : Number(x);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
export function sanitizeSettings(x: Partial<BestSettings> | null | undefined): BestSettings {
  const d = DEFAULT_SETTINGS;
  return {
    targetRs: Math.round(num(x?.targetRs, 200, 50_000, d.targetRs)),
    mode: x?.mode === "gross" ? "gross" : "net",
    lots: Math.round(num(x?.lots, 1, 20, d.lots)),
    dailyLossRs: Math.round(num(x?.dailyLossRs, 500, 500_000, d.dailyLossRs)),
    maxTrades: Math.round(num(x?.maxTrades, 1, 20, d.maxTrades)),
    cooldownMin: Math.round(num(x?.cooldownMin, 0, 120, d.cooldownMin)),
  };
}

export interface DayState {
  /** AI-BEST signals triggered today (both markets), paper losses booked today (positive rupees). */
  trades: number;
  lossRs: number;
  /** Markets with a signal still open, and the time of the latest stop per market. */
  open: BestSym[];
  lastStop: Partial<Record<BestSym, number>>;
}
export const EMPTY_DAY: DayState = { trades: 0, lossRs: 0, open: [], lastStop: {} };

export function riskBlocks(sym: BestSym, s: BestSettings, day: DayState, now: number): string[] {
  const out: string[] = [];
  if (day.open.includes(sym)) out.push("A signal is already open in this market — no averaging, no second entry.");
  if (day.trades >= s.maxTrades) out.push(`Daily trade limit reached (${day.trades} of ${s.maxTrades}).`);
  if (day.lossRs >= s.dailyLossRs) out.push(`Daily loss limit reached (Rs ${day.lossRs.toLocaleString("en-IN")} of Rs ${s.dailyLossRs.toLocaleString("en-IN")}).`);
  const stopAt = day.lastStop[sym];
  if (stopAt !== undefined && now - stopAt < s.cooldownMin * 60_000) out.push(`Cool-down after a stop: ${Math.ceil((s.cooldownMin * 60_000 - (now - stopAt)) / 60_000)} min left.`);
  return out;
}
