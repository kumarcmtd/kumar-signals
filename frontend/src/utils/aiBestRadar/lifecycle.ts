// AI-BEST Radar lifecycle -- gives every opportunity a lasting ID and follows it until it ends. Pure functions; the
// page keeps the result in memory only (nothing is stored or recorded). The page rebuilds each session the same way
// every time (replay.ts: one pass per finished minute from the 09:00 open), so a reload or a market-tab switch gives
// the same IDs and the same endings as an unbroken session.
//   matched     a radar item that is the same move as a tracked opportunity (collect.ts sameMove: side, setup
//               group, anchor, trigger, time and stage), on the same side of the session open, and was reported in
//               the last 20 minutes keeps its ID
//   ID          market, detection time (IST), side and a short code of the setup group, the anchor price at the
//               exchange's price step (Crude Oil 1 rupee, Natural Gas 0.10) and the detection minute -- never the
//               ATR, so it cannot change while the opportunity lives
//   stages      EARLY / DEVELOPING / CONFIRMED / EXTENDED come from the detectors while it is reported
//   checks      start at the END of its detection candle, not at the moment the page first showed it
//   INVALIDATED a finished 1-minute candle after its detection candle traded through its invalidation level
//               (the level is frozen at confirmation)
//   COMPLETED   after confirmation, T2 (+2 five-minute ATRs from the close of the confirmation minute) was reached
//               first (a candle that touches both counts as INVALIDATED); T1 (+1 ATR5) is noted on the way. The
//               confirmation time is the detector's own (its confirmedAt), with the close and ATR5 of that minute.
//   PREVIOUS SESSION  detected at or before this session's 09:00 open (including the last 15-minute candle of the
//               previous evening, whose end is stamped 00:00): never new, never merged with a warning detected
//               today, its original detection and level kept, checked from its detection candle on (the rest of
//               that session and every candle since the open), INVALIDATED if broken, never T1 / T2 / COMPLETED,
//               never the headline, listed separately
//   fading      not reported for 20 minutes -> no longer listed; INVALIDATED / COMPLETED stay listed for 90 minutes
//               (counted from the open at the earliest). Every opportunity is remembered for the whole session: an
//               ended one never comes back as active (nor does any set-up detected before it ended in the same
//               place), and one that faded and is reported again with the same detection keeps its ID and its
//               original confirmation, its candles checked again from where they stopped.

import { MCX_OPEN_MIN, sessionDayNumber } from "../mcxSession";
import type { Bar } from "../strategy/series";
import { sameMove } from "./collect";
import { anchorOf, RADAR, STATUS_RANK, type RadarItem, type RadarLife } from "./kit";

const MIN = 60_000;
const DAY = 86_400_000;
const IST = 5.5 * 3600_000;

export interface TrackedOpp {
  id: string;
  item: RadarItem;
  life: RadarLife;
  /** Detected at or before this session's open: a previous-session warning (never new, never T1/T2, never the
   *  headline, shown in its own list). */
  carried: boolean;
  /** MCX session day (mcxSession.sessionDayNumber) of the pass that started tracking it. */
  session: number;
  firstSeen: number;
  /** The pass (minute) that first listed it -- firstSeen is the detector's own time, which can be earlier. */
  listedAt: number;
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

/** Tracking state: `list` = what is shown; `gone` = no longer shown, remembered for the rest of the session (an
 *  ended set-up never returns, and an ID is never used twice). */
export interface TrackState {
  list: TrackedOpp[];
  gone: TrackedOpp[];
}

export interface TrackCtx {
  /** This session's 09:00 IST open (default: from `now`). */
  open?: number;
  /** ATR5 at an earlier minute (the replay keeps one per pass). Default: this pass's ATR5. */
  atrAt?: (ms: number) => number | null;
}

/** 09:00 IST of the MCX session an instant belongs to (an instant before 09:00 belongs to the previous day). */
export const sessionOpenOf = (ms: number) => sessionDayNumber(ms) * DAY + MCX_OPEN_MIN * MIN - IST;
/** Detected at or before the session open: a candle of the previous session (its end can be stamped 00:00). */
export const isCarried = (it: Pick<RadarItem, "detectedAt">, open: number) => it.detectedAt <= open;

/** The exchange's futures price step (Upstox instrument list: tick_size 100 / 10 paise). It only removes floating-
 *  point noise from the anchor; it never merges two different price levels the way a coarse bucket would. */
const PRICE_STEP: Record<string, number> = { CRUDEOIL: 1, NATURALGAS: 0.1 };

const hhmm = (ms: number) => new Date(ms + IST).toISOString().slice(11, 16).replace(":", "");
const fnv = (s: string) => {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
};
/** e.g. "CR-1342-CE-7K2Q": market, detection time (IST), side, and a short code of the setup group, the anchor and
 *  the detection minute. Depends only on the detection itself -- the same detection always gets the same ID. */
export function opportunityId(sym: string, it: RadarItem): string {
  const step = PRICE_STEP[sym] ?? 0.01;
  const code = (fnv(`${sym}|${it.side}|${it.group}|${Math.round(anchorOf(it) / step)}|${Math.floor(it.detectedAt / MIN)}`) % 1679616).toString(36).toUpperCase().padStart(4, "0");
  return `${sym === "NATURALGAS" ? "NG" : "CR"}-${hhmm(it.detectedAt)}-${it.side}-${code}`;
}

const terminal = (l: RadarLife) => l === "INVALIDATED" || l === "COMPLETED";
/** The ID without the "-2" / "-3" that keeps two different opportunities with the same code apart ("CR-1342-CE-7K2Q-2"
 *  -> "CR-1342-CE-7K2Q"; the code itself can be all digits, so the first four parts are kept, not a trailing number). */
const baseId = (id: string) => id.split("-").slice(0, 4).join("-");

/** The last 1-minute candle that had finished by `at` (bars in time order). */
function barEndingBy(bars1: Bar[], at: number): Bar | null {
  let lo = 0;
  let hi = bars1.length - 1;
  let k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (bars1[mid].t + MIN <= at) {
      k = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return k >= 0 ? bars1[k] : null;
}

/** Confirmation at the detector's own time: the close of that minute and the ATR5 then; candles since then are
 *  judged against the frozen level and the targets, also those checked while it was not yet confirmed. */
function confirm(t: TrackedOpp, bars1: Bar[], now: number, a5: number, ctx: TrackCtx) {
  const d = t.item.side === "CE" ? 1 : -1;
  const c = t.item.confirmedAt;
  const at = c !== null && c <= now ? c : now;
  const bar = barEndingBy(bars1, at);
  const ref = bar && at - (bar.t + MIN) < 5 * MIN ? bar.c : t.item.price;
  const then = ctx.atrAt?.(at) ?? null;
  const atr = then !== null && then > 0 ? then : a5;
  t.confirmedAt = at;
  t.refPrice = ref;
  t.t1 = ref + d * atr;
  t.t2 = ref + d * 2 * atr;
  if (t.checkedTo > at) t.checkedTo = at;
}

/** One tracking pass: the previous state, this minute's radar items and the finished 1-minute candles. */
export function stepOpportunities(prev: TrackState, items: RadarItem[], bars1: Bar[], now: number, a5: number, sym: string, ctx: TrackCtx = {}): TrackState {
  const open = ctx.open ?? sessionOpenOf(now);
  const session = sessionDayNumber(now);
  const list = prev.list.filter((t) => t.session === session).map((t) => ({ ...t }));
  const gone = prev.gone.filter((t) => t.session === session);
  const ids = new Set([...list, ...gone].map((t) => t.id));
  const taken = new Set<TrackedOpp>();
  for (const it of items) {
    const carried = isCarried(it, open);
    const base = opportunityId(sym, it);
    const open1 = (x: TrackedOpp) => !terminal(x.life) && !taken.has(x) && x.carried === carried;
    let t =
      list.find((x) => open1(x) && now - x.lastSeen <= RADAR.fadeMinutes * MIN && sameMove(x.item, it, a5)) ??
      // the same detection (same ID) whose details moved a little (trigger, stage) -- still the same opportunity
      list.find((x) => open1(x) && baseId(x.id) === base);
    if (!t) {
      // Already ended (INVALIDATED / COMPLETED) and a detector still shows that set-up, or one detected before the
      // end in the same place (whose level the end already broke or passed): keep the ending, no second entry --
      // also once it is no longer listed. Only a set-up DETECTED after the end (e.g. a sweep and reclaim of a
      // broken support) is a new opportunity. Never across the session open.
      if ([...list, ...gone].some((x) => terminal(x.life) && x.carried === carried && (sameMove(x.item, it, a5) || baseId(x.id) === base) && it.detectedAt <= x.lifeAt)) continue;
      // Faded (no longer listed, not ended) and reported again with the same detection: the same opportunity comes
      // back with its ID and original confirmation; its candles are checked again from where they stopped.
      const k = gone.findIndex((x) => open1(x) && baseId(x.id) === base);
      if (k >= 0) {
        t = { ...gone[k] };
        gone.splice(k, 1);
        list.push(t);
      }
    }
    if (t) {
      taken.add(t);
      t.lastSeen = now;
      // A previous-session warning keeps its original detection, level and stage.
      if (t.carried) continue;
      t.item = it;
      if (t.life !== it.status) {
        t.life = it.status;
        t.lifeAt = now;
      }
      if (t.confirmedAt === null) t.invalidation = it.invalidation;
      continue;
    }
    let id = base;
    if (ids.has(id)) {
      let k = 2;
      while (ids.has(`${id}-${k}`)) k++;
      id = `${id}-${k}`;
    }
    ids.add(id);
    const from = Math.min(it.detectedAt, now);
    const fresh: TrackedOpp = { id, item: it, life: it.status, carried, session, firstSeen: from, listedAt: now, lastSeen: now, lifeAt: now, confirmedAt: null, refPrice: null, t1: null, t2: null, t1Hit: false, invalidation: it.invalidation, checkedTo: from, note: "" };
    list.push(fresh);
    taken.add(fresh);
  }
  for (const t of list) {
    if (terminal(t.life)) continue;
    const d = t.item.side === "CE" ? 1 : -1;
    if (!t.carried && t.confirmedAt === null && (t.life === "CONFIRMED" || t.life === "EXTENDED")) confirm(t, bars1, now, a5, ctx);
    for (const b of bars1) {
      if (b.t < t.checkedTo || b.t + MIN > now) continue;
      const end = b.t + MIN;
      if (d * ((d === 1 ? b.l : b.h) - t.invalidation) <= 0) {
        t.life = "INVALIDATED";
        t.lifeAt = end;
        t.note = `traded through ${t.invalidation.toFixed(2)}${t.carried ? " (previous-session warning)" : ""}`;
        break;
      }
      if (!t.carried && t.confirmedAt !== null && b.t >= t.confirmedAt && t.t1 !== null && t.t2 !== null) {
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
  const shown = (t: TrackedOpp) => (terminal(t.life) ? now - Math.max(t.lifeAt, open) <= RADAR.keepMinutes * MIN : now - t.lastSeen <= RADAR.fadeMinutes * MIN);
  const kept = list.filter(shown);
  const order = (t: TrackedOpp) => (terminal(t.life) ? 0 : t.life === "EXTENDED" ? 1 : 1 + STATUS_RANK[t.life]);
  kept.sort((p, q) => Number(p.carried) - Number(q.carried) || Number(p.item.lowEvidence) - Number(q.item.lowEvidence) || order(q) - order(p) || q.item.strength - p.item.strength || q.lifeAt - p.lifeAt);
  return { list: kept, gone: [...gone, ...list.filter((t) => !shown(t))] };
}

/** The next shown list from the previous one (without the session memory -- the page uses replay.ts). */
export function trackOpportunities(prev: TrackedOpp[], items: RadarItem[], bars1: Bar[], now: number, a5: number, sym: string, ctx: TrackCtx = {}): TrackedOpp[] {
  return stepOpportunities({ list: prev, gone: [] }, items, bars1, now, a5, sym, ctx).list;
}

/** The list before the first tracking pass (no candles checked yet). Its IDs are NOT final: an opportunity may have
 *  been first seen earlier in the session with another detection, so the page hides them until the rebuild ends. */
export const provisional = (items: RadarItem[], sym: string, a5: number, now: number): TrackedOpp[] => trackOpportunities([], items, [], now, a5, sym);
