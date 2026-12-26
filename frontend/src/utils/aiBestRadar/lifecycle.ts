// AI-BEST Radar lifecycle -- gives every opportunity a lasting ID and follows it until it ends. Pure function; the
// page keeps the list in memory only (nothing is stored or recorded; a reload starts afresh).
//   matched     a radar item that is the same move as a tracked opportunity (collect.ts sameMove: side, setup
//               group, anchor, trigger, time and stage) and was reported in the last 20 minutes keeps its ID
//   stages      EARLY / DEVELOPING / CONFIRMED / EXTENDED come from the detectors while it is reported
//   INVALIDATED a finished 1-minute candle, after the radar first showed it, traded through its invalidation level
//               (the level is frozen at confirmation)
//   COMPLETED   after confirmation, T2 (+2 five-minute ATRs from the price at confirmation) was reached first
//               (a candle that touches both counts as INVALIDATED); T1 (+1 ATR5) is noted on the way
//   fading      not reported for 20 minutes -> dropped; INVALIDATED / COMPLETED stay listed for 90 minutes

import type { Bar } from "../strategy/series";
import { eventAt, sameMove } from "./collect";
import { anchorOf, RADAR, STATUS_RANK, type RadarItem, type RadarLife } from "./kit";

const MIN = 60_000;
const IST = 5.5 * 3600_000;

export interface TrackedOpp {
  id: string;
  item: RadarItem;
  life: RadarLife;
  firstSeen: number;
  lastSeen: number;
  lifeAt: number;
  confirmedAt: number | null;
  refPrice: number | null;
  t1: number | null;
  t2: number | null;
  t1Hit: boolean;
  invalidation: number;
  checkedTo: number;
  note: string;
}

const hhmm = (ms: number) => new Date(ms + IST).toISOString().slice(11, 16).replace(":", "");
const fnv = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
};
/** e.g. "CR-1342-CE-7K2Q": market, first-seen time (IST), side, and a short code of the setup group and anchor. */
export function opportunityId(sym: string, it: RadarItem, a5: number): string {
  const code = (fnv(`${sym}|${it.side}|${it.group}|${Math.round(anchorOf(it) / Math.max(1e-9, 0.25 * a5))}|${Math.floor(it.detectedAt / MIN)}`) % 1679616).toString(36).toUpperCase().padStart(4, "0");
  return `${sym === "NATURALGAS" ? "NG" : "CR"}-${hhmm(it.detectedAt)}-${it.side}-${code}`;
}

const terminal = (l: RadarLife) => l === "INVALIDATED" || l === "COMPLETED";
const istDay = (ms: number) => Math.floor((ms + IST) / 86_400_000);

const matches = (t: TrackedOpp, it: RadarItem, a5: number, now: number) => now - t.lastSeen <= RADAR.fadeMinutes * MIN && sameMove(t.item, it, a5);

/** The next tracked list from the previous one, this moment's radar items and the finished 1-minute candles. */
export function trackOpportunities(prev: TrackedOpp[], items: RadarItem[], bars1: Bar[], now: number, a5: number, sym: string): TrackedOpp[] {
  const today = istDay(now);
  const list = prev.filter((t) => istDay(t.firstSeen) === today).map((t) => ({ ...t }));
  const taken = new Set<TrackedOpp>();
  for (const it of items) {
    const t = list.find((x) => !terminal(x.life) && !taken.has(x) && matches(x, it, a5, now));
    if (t) {
      taken.add(t);
      t.item = it;
      t.lastSeen = now;
      if (t.life !== it.status) {
        t.life = it.status;
        t.lifeAt = now;
      }
      if (t.confirmedAt === null) t.invalidation = it.invalidation;
    } else {
      // Already ended (INVALIDATED / COMPLETED) but a detector still shows that same setup (seen before it ended):
      // keep the ending, no second entry. A setup that appears after the end (e.g. a sweep and reclaim of a broken
      // support) is a new opportunity.
      if (list.some((x) => terminal(x.life) && sameMove(x.item, it, a5) && eventAt(it) <= x.lifeAt)) continue;
      const id = opportunityId(sym, it, a5);
      const fresh: TrackedOpp = { id, item: it, life: it.status, firstSeen: Math.min(it.detectedAt, now), lastSeen: now, lifeAt: now, confirmedAt: null, refPrice: null, t1: null, t2: null, t1Hit: false, invalidation: it.invalidation, checkedTo: now, note: "" };
      if (list.some((x) => x.id === fresh.id)) fresh.id = `${fresh.id}-${list.length + 1}`;
      list.push(fresh);
      taken.add(fresh);
    }
  }
  for (const t of list) {
    if (terminal(t.life)) continue;
    const d = t.item.side === "CE" ? 1 : -1;
    if (t.confirmedAt === null && (t.life === "CONFIRMED" || t.life === "EXTENDED")) {
      t.confirmedAt = now;
      t.refPrice = t.item.price;
      t.t1 = t.item.price + d * a5;
      t.t2 = t.item.price + d * 2 * a5;
    }
    for (const b of bars1) {
      if (b.t < t.checkedTo || b.t + MIN > now) continue;
      const end = b.t + MIN;
      if (d * ((d === 1 ? b.l : b.h) - t.invalidation) <= 0) {
        t.life = "INVALIDATED";
        t.lifeAt = end;
        t.note = `traded through ${t.invalidation.toFixed(2)}`;
        break;
      }
      if (t.confirmedAt !== null && b.t >= t.confirmedAt && t.t1 !== null && t.t2 !== null) {
        if (!t.t1Hit && d * ((d === 1 ? b.h : b.l) - t.t1) >= 0) {
          t.t1Hit = true;
          t.note = `T1 ${t.t1.toFixed(2)} reached`;
        }
        if (d * ((d === 1 ? b.h : b.l) - t.t2) >= 0) {
          t.life = "COMPLETED";
          t.lifeAt = end;
          t.note = `T2 ${t.t2.toFixed(2)} reached`;
          break;
        }
      }
      t.checkedTo = end;
    }
  }
  const kept = list.filter((t) => (terminal(t.life) ? now - t.lifeAt <= RADAR.keepMinutes * MIN : now - t.lastSeen <= RADAR.fadeMinutes * MIN));
  const order = (t: TrackedOpp) => (terminal(t.life) ? 0 : t.life === "EXTENDED" ? 1 : 1 + STATUS_RANK[t.life]);
  return kept.sort((p, q) => Number(p.item.lowEvidence) - Number(q.item.lowEvidence) || order(q) - order(p) || q.item.strength - p.item.strength || q.lifeAt - p.lifeAt);
}

/** The list before the first tracking pass (same IDs; no candles checked yet). */
export const provisional = (items: RadarItem[], sym: string, a5: number, now: number): TrackedOpp[] => trackOpportunities([], items, [], now, a5, sym);
