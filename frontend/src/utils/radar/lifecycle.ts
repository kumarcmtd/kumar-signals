// Opportunity Radar lifecycle: each setup gets a stable id and a record of every state it passed through.
// WATCH -> CONFIRMED -> RETEST / CONTINUATION -> ACTIVE -> TARGET / STOP / INVALIDATED / EXPIRED.
// Append-only: the first detection time and the levels frozen at confirmation are never rewritten by a later
// candle; a scan that sees the same setup again adds nothing. Used by the server scan (src/radarCron.ts).

import type { Bar } from "../strategy/series";
import type { Family, RadarState, Stage, ZoneRef } from "./detectors";
import type { Quality, RadarItem, RadarView } from "./opportunityRadar";

export type Outcome = "TARGET" | "STOP" | "INVALIDATED" | "EXPIRED";

export interface RadarRecord {
  id: string;
  key: string;
  sym: "CRUDEOIL" | "NATURALGAS";
  tf: number;
  family: Family;
  bias: "CE" | "PE" | null;
  zone: ZoneRef | null;
  /** When the server first saw it, and the close time of the candle that made it. */
  firstSeen: number;
  firstBarAt: number;
  lastSeen: number;
  state: RadarState;
  stage: Stage;
  transitions: { at: number; state: RadarState }[];
  /** Frozen at the first confirmation. */
  confirmedAt: number | null;
  trigger: number | null;
  invalidation: number | null;
  targets: [number, number, number] | null;
  quality: Quality;
  contract: string | null;
  outcome: Outcome | null;
  outcomeAt: number | null;
}

/** Terminal records kept (newest first); open ones are always kept. */
export const KEEP_CLOSED = 150;
/** A watch that is not seen again for 3 of its candles has faded; a confirmed one runs at most 2 days. */
const WATCH_FADE_BARS = 3;
const CONFIRMED_MAX_MS = 2 * 86_400_000;

export const recordKey = (sym: string, x: Pick<RadarItem, "tf" | "family" | "zone" | "bias">) => `${sym}|${x.tf}|${x.family}|${x.zone?.id ?? x.bias ?? "-"}`;
const isConfirmed = (st: Stage) => st === "confirmed" || st === "retest";

/** Where a confirmed record stands on the 5-minute candles after its confirmation: target 1 or the invalidation level (both in one candle = the stop). */
function outcomeOf(r: RadarRecord, bars5: Bar[]): { outcome: Outcome; at: number } | null {
  if (r.confirmedAt === null || r.invalidation === null || !r.targets) return null;
  const up = r.bias !== "PE";
  for (const b of bars5) {
    if (b.t < r.confirmedAt) continue;
    const stop = up ? b.l <= r.invalidation : b.h >= r.invalidation;
    const hit = up ? b.h >= r.targets[0] : b.l <= r.targets[0];
    if (stop) return { outcome: "STOP", at: b.t + 5 * 60_000 };
    if (hit) return { outcome: "TARGET", at: b.t + 5 * 60_000 };
  }
  return null;
}

export interface MergeResult {
  records: RadarRecord[];
  changed: boolean;
  created: RadarRecord[];
  confirmed: RadarRecord[];
}

export function mergeRadar(prev: RadarRecord[], view: RadarView, bars5: Bar[], now: number, sessionOpen: boolean): MergeResult {
  const records = prev.map((r) => ({ ...r, transitions: [...r.transitions] }));
  const open = new Map(records.filter((r) => r.outcome === null).map((r) => [r.key, r]));
  const created: RadarRecord[] = [];
  const confirmed: RadarRecord[] = [];
  let changed = false;
  const seen = new Set<string>();
  for (const x of view.all) {
    const key = recordKey(view.sym, x);
    if (seen.has(key)) continue;
    seen.add(key);
    const r = open.get(key);
    if (!r) {
      const rec: RadarRecord = {
        id: `${key}|${x.at}`,
        key,
        sym: view.sym,
        tf: x.tf,
        family: x.family,
        bias: x.bias,
        zone: x.zone,
        firstSeen: now,
        firstBarAt: x.at,
        lastSeen: now,
        state: x.state,
        stage: x.stage,
        transitions: [{ at: now, state: x.state }],
        confirmedAt: isConfirmed(x.stage) ? x.at : null,
        trigger: isConfirmed(x.stage) ? x.trigger : null,
        invalidation: isConfirmed(x.stage) ? x.invalidation : null,
        targets: isConfirmed(x.stage) ? x.targets : null,
        quality: x.quality,
        contract: view.contract,
        outcome: null,
        outcomeAt: null,
      };
      records.push(rec);
      open.set(key, rec);
      created.push(rec);
      if (rec.confirmedAt !== null) confirmed.push(rec);
      changed = true;
      continue;
    }
    r.lastSeen = now;
    // Once confirmed, a later watch reading of the same setup changes nothing (it is ACTIVE until its outcome).
    if (r.confirmedAt !== null && x.stage === "watch") continue;
    if (r.state !== x.state) {
      r.transitions.push({ at: now, state: x.state });
      r.state = x.state;
      r.stage = x.stage;
      changed = true;
    }
    if (r.confirmedAt === null && isConfirmed(x.stage)) {
      r.confirmedAt = x.at;
      r.trigger = x.trigger;
      r.invalidation = x.invalidation;
      r.targets = x.targets;
      r.quality = x.quality;
      confirmed.push(r);
      changed = true;
    }
  }
  const lastClose = bars5.length ? bars5[bars5.length - 1].c : null;
  for (const r of records) {
    if (r.outcome !== null) continue;
    const end = (outcome: Outcome, at: number) => {
      r.outcome = outcome;
      r.outcomeAt = at;
      r.transitions.push({ at, state: outcome === "INVALIDATED" ? "INVALIDATED" : r.state });
      changed = true;
    };
    const o = outcomeOf(r, bars5);
    if (o) {
      end(o.outcome, o.at);
      continue;
    }
    if (r.confirmedAt !== null) {
      if (now - r.confirmedAt > CONFIRMED_MAX_MS) end("EXPIRED", now);
      continue;
    }
    if (seen.has(r.key)) continue;
    const broken = r.zone && lastClose !== null && (r.bias === "PE" ? lastClose > r.zone.upper : lastClose < r.zone.lower);
    if (broken) end("INVALIDATED", now);
    else if (!sessionOpen || now - r.lastSeen > WATCH_FADE_BARS * r.tf * 60_000) end("EXPIRED", now);
  }
  const openNow = records.filter((r) => r.outcome === null);
  const closed = records.filter((r) => r.outcome !== null).sort((a, b) => (b.outcomeAt ?? 0) - (a.outcomeAt ?? 0)).slice(0, KEEP_CLOSED);
  return { records: [...openNow, ...closed], changed, created, confirmed };
}

/** The lifecycle step a record is at, for display. */
export function lifecycleOf(r: RadarRecord): "WATCH" | "CONFIRMED" | "RETEST / CONTINUATION" | "ACTIVE" | Outcome {
  if (r.outcome) return r.outcome;
  if (r.confirmedAt === null) return "WATCH";
  if (r.stage === "retest") return "RETEST / CONTINUATION";
  return r.transitions.length > 1 ? "ACTIVE" : "CONFIRMED";
}
