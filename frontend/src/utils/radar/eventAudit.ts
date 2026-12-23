// Opportunity Radar event audit: did the radar see important moves EARLY? Major moves are defined BEFORE
// looking at any detection (EVENTS): from a swing low (high), the price travels EVENTS.moveAtr ATRs within
// EVENTS.horizon candles. Each move is matched with the radar's confirmed readings in the same direction:
// early (before half the move), late (after half), or missed -- and every miss gets a reason. Detection
// quality only; whether an option trade would have made money is measured separately (scripts/audit).
// Shared by the historical audit (scripts/audit/radarAudit.ts) and the page's recent-miss report.

import type { Bar } from "../strategy/series";

export const EVENTS = { moveAtr: 3, horizon: 12, swing: 4 } as const;
/** A reading counts as right when price goes 1.5 ATR its way before 1 ATR against, within 12 candles. */
export const PRECISION = { win: 1.5, loss: 1.0, horizon: 12 } as const;

export interface MoveEvent {
  dir: 1 | -1;
  startT: number;
  startPrice: number;
  halfT: number;
  endT: number;
  /** ATRs travelled by the end (at least EVENTS.moveAtr). */
  size: number;
  s: number;
  e: number;
}

/** Major moves on a candle series (event timeframe). Non-overlapping per direction. */
export function majorMoves(bars: Bar[], atr: number[], tf: number): MoveEvent[] {
  const out: MoveEvent[] = [];
  const busy = { 1: -1, [-1]: -1 } as Record<1 | -1, number>;
  for (let s = EVENTS.swing; s + 1 < bars.length; s++) {
    const a = atr[s];
    if (!(a > 0)) continue;
    for (const dir of [1, -1] as const) {
      if (s <= busy[dir]) continue;
      let extreme = true;
      for (let k = Math.max(0, s - EVENTS.swing); k <= Math.min(bars.length - 1, s + EVENTS.swing); k++) if (k !== s && (dir === 1 ? bars[k].l < bars[s].l : bars[k].h > bars[s].h)) extreme = false;
      if (!extreme) continue;
      const p0 = dir === 1 ? bars[s].l : bars[s].h;
      let half = -1;
      let end = -1;
      for (let k = s + 1; k <= Math.min(bars.length - 1, s + EVENTS.horizon); k++) {
        const mv = dir === 1 ? bars[k].h - p0 : p0 - bars[k].l;
        if (half < 0 && mv >= 0.5 * EVENTS.moveAtr * a) half = k;
        if (mv >= EVENTS.moveAtr * a) {
          end = k;
          break;
        }
      }
      if (end < 0) continue;
      const mv = dir === 1 ? bars[end].h - p0 : p0 - bars[end].l;
      out.push({ dir, startT: bars[s].t, startPrice: p0, halfT: bars[half].t + tf * 60_000, endT: bars[end].t + tf * 60_000, size: Math.round((mv / a) * 10) / 10, s, e: end });
      busy[dir] = end;
    }
  }
  return out;
}

export interface Detection {
  at: number;
  dir: 1 | -1;
  family: string;
  state: string;
  stage: "watch" | "confirmed" | "retest" | "extended";
  tf: number;
}

export type MissReason =
  | "Data missing during the move"
  | "Move began between sessions (opening gap)"
  | "Seen only after the move was already extended"
  | "Confirmation came too late"
  | "Seen early, but the confirmation rule was too strict"
  | "No support/resistance zone near the start"
  | "Fast move without a recognised structure";

export interface EventMatch {
  ev: MoveEvent;
  status: "early" | "late" | "missed";
  first: Detection | null;
  /** Minutes from the detection to the end of the move (how early it was). */
  leadMin: number | null;
  reason: MissReason | null;
}

export interface MissContext {
  /** True when a candle gap or missing data covers the move. */
  dataGap?: (ev: MoveEvent) => boolean;
  /** True when most of the move's first half happened across a session break. */
  sessionGap?: (ev: MoveEvent) => boolean;
  /** True when a tested zone sat within 1 ATR of the move's start. */
  zoneNear?: (ev: MoveEvent) => boolean;
}

export function matchEvents(events: MoveEvent[], detections: Detection[], tf: number, ctx: MissContext = {}): EventMatch[] {
  const sorted = [...detections].sort((a, b) => a.at - b.at);
  return events.map((ev) => {
    const same = sorted.filter((d) => d.dir === ev.dir);
    const inMove = same.filter((d) => d.at >= ev.startT && d.at <= ev.endT);
    const conf = inMove.find((d) => d.stage === "confirmed" || d.stage === "retest");
    if (conf) return { ev, status: conf.at <= ev.halfT ? "early" : "late", first: conf, leadMin: Math.round((ev.endT - conf.at) / 60_000), reason: null };
    let reason: MissReason;
    if (ctx.dataGap?.(ev)) reason = "Data missing during the move";
    else if (ctx.sessionGap?.(ev)) reason = "Move began between sessions (opening gap)";
    else if (inMove.some((d) => d.stage === "extended")) reason = "Seen only after the move was already extended";
    else if (same.some((d) => (d.stage === "confirmed" || d.stage === "retest") && d.at > ev.endT && d.at <= ev.endT + 6 * tf * 60_000)) reason = "Confirmation came too late";
    else if (same.some((d) => d.stage === "watch" && d.at >= ev.startT - 6 * tf * 60_000 && d.at <= ev.endT)) reason = "Seen early, but the confirmation rule was too strict";
    else if (ctx.zoneNear && !ctx.zoneNear(ev)) reason = "No support/resistance zone near the start";
    else reason = "Fast move without a recognised structure";
    return { ev, status: "missed", first: null, leadMin: null, reason };
  });
}

/** Confirmed readings followed by PRECISION.win ATRs their way before PRECISION.loss against (on the event series). */
export function precisionOf(detections: Detection[], bars: Bar[], atr: number[]): { n: number; good: number; precision: number | null } {
  let n = 0;
  let good = 0;
  const times = bars.map((b) => b.t);
  for (const d of detections) {
    if (d.stage !== "confirmed" && d.stage !== "retest") continue;
    let i = times.findIndex((t) => t >= d.at);
    if (i < 1) continue;
    const a = atr[i - 1];
    const p0 = bars[i - 1].c;
    if (!(a > 0)) continue;
    n++;
    for (const end = Math.min(bars.length - 1, i + PRECISION.horizon); i <= end; i++) {
      const fav = d.dir === 1 ? bars[i].h - p0 : p0 - bars[i].l;
      const adv = d.dir === 1 ? p0 - bars[i].l : bars[i].h - p0;
      if (adv >= PRECISION.loss * a) break;
      if (fav >= PRECISION.win * a) {
        good++;
        break;
      }
    }
  }
  return { n, good, precision: n ? Math.round((good / n) * 1000) / 10 : null };
}

/** Summary of matched events. */
export function eventStats(rows: EventMatch[]) {
  const n = rows.length;
  const early = rows.filter((r) => r.status === "early").length;
  const late = rows.filter((r) => r.status === "late").length;
  const leads = rows.filter((r) => r.leadMin !== null).map((r) => r.leadMin!).sort((a, b) => a - b);
  const reasons: Record<string, number> = {};
  for (const r of rows) if (r.reason) reasons[r.reason] = (reasons[r.reason] ?? 0) + 1;
  return { n, early, late, missed: n - early - late, recall: n ? Math.round(((early + late) / n) * 1000) / 10 : null, earlyRate: n ? Math.round((early / n) * 1000) / 10 : null, medianLeadMin: leads.length ? leads[Math.floor(leads.length / 2)] : null, reasons };
}
