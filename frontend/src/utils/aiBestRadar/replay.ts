// AI-BEST Radar replay -- the radar's opportunity tracking, rebuilt the same way every time: one pass per finished
// minute from the session's 09:00 open, each pass seeing only what existed by then (1- and 5-minute candles that had
// finished, news published by then, weather snapshots fetched by then). The page advances it as new minutes arrive;
// after a reload, or for a market not opened before, it is rebuilt from the open, so the IDs and the endings are the
// same as in an unbroken session. A market-tab switch keeps the market's track (page memory). The page also keeps
// each market's track on this device (saveTrack / loadTrack below) so a reload continues it instead of rebuilding
// the whole session; nothing is sent anywhere, and nothing here can place an order.
//
// A pass waits until every feed covers its minute: the 1-minute feed's own data time, and for a minute on which a
// 5-minute candle ends, the 5-minute feed's data time -- so the pass the page makes live and the pass a later
// rebuild makes use the same candles. What a rebuild cannot reproduce: a candle the exchange corrected later, and a
// news story or weather snapshot that left (or arrived late in) its feed. Candles are the radar's main input; news
// and weather only add catalysts.
//
// Meanwhile (25-40 s after each 5-minute mark, while the 5-minute feed does not yet cover it) the live radar already
// has the newest 1-minute candle: previewPass below shows that minute on the panel with the pass's own matching and
// candle checks, on a copy, for display only -- never saved, recorded or carried into the next pass.

import type { Candle } from "../../types";
import type { BestSym } from "../aiBest/kit";
import { DEFAULT_SETTINGS } from "../aiBest/risk";
import type { BestWxPayload } from "../aiBest/weather";
import type { DeviceKv } from "../deviceKv";
import { completeCandles } from "../aiBestV2/reliability";
import { sessionDayNumber } from "../mcxSession";
import type { ScoredNewsArticle } from "../newsScoring";
import type { Bar } from "../strategy/series";
import { sessionOpenOf, stepOpportunities, type TrackedOpp, type TrackState } from "./lifecycle";
import { buildRadar, radarMemo, type RadarMemo, type RadarView } from "./radar";

const MIN = 60_000;
const FIVE = 5 * MIN;

/** The page's radar inputs (the same objects the live radar uses). */
export interface RadarFeeds {
  sym: BestSym;
  /** The contract of the 1-minute feed (a new contract starts a new track). */
  contract: string | null;
  m1?: Candle[];
  /** When the 1-minute data came from the exchange. */
  m1At: number | null;
  c5?: Candle[];
  c5At: number | null;
  c30?: Candle[];
  news?: ScoredNewsArticle[];
  wx?: BestWxPayload | null;
}

export interface RadarTrack {
  sym: BestSym;
  contract: string | null;
  session: number;
  open: number;
  /** The next minute to scan (a pass at minute m sees candles that finished by m). */
  next: number;
  /** The minute of the last LIVE pass (the shown list is as of then). */
  asOf: number | null;
  state: TrackState;
  /** ATR5 of each LIVE pass [minute, ATR5], for a confirmation the detectors report after its minute. */
  atr: [number, number][];
}

const floorMin = (ms: number) => Math.floor(ms / MIN) * MIN;
const floorFive = (ms: number) => Math.floor(ms / FIVE) * FIVE;
const ended = (l: TrackedOpp["life"]) => l === "INVALIDATED" || l === "COMPLETED";

export function newTrack(sym: BestSym, contract: string | null, now: number): RadarTrack {
  const open = sessionOpenOf(now);
  return { sym, contract, session: sessionDayNumber(now), open, next: open + MIN, asOf: null, state: { list: [], gone: [] }, atr: [] };
}

/** The last minute every feed fully covers (see the top of the file); null while a feed has no data time. */
export function readyUpTo(f: Pick<RadarFeeds, "m1At" | "c5At">, now: number): number | null {
  if (f.m1At === null || f.c5At === null) return null;
  let m = floorMin(Math.min(now, f.m1At));
  while (floorFive(m) > f.c5At) m = floorFive(m) - MIN;
  return m;
}

const newsAsOf = (a: ScoredNewsArticle[] | undefined, m: number) => a?.filter((x) => Date.parse(x.publishedAt) <= m);
const wxAsOf = (w: BestWxPayload | null | undefined, m: number) => (w ? { ...w, snapshots: (w.snapshots ?? []).filter((s) => s.at <= m) } : w);
const toBars = (c: Candle[]): Bar[] => c.map((x) => ({ t: Date.parse(x.date), o: x.open, h: x.high, l: x.low, c: x.close, v: x.volume ?? 0 }));

function atrAt(atr: [number, number][], ms: number): number | null {
  let lo = 0;
  let hi = atr.length - 1;
  let k = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (atr[mid][0] <= ms) {
      k = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return k >= 0 ? atr[k][1] : null;
}

// The passes over one set of feeds share a memo (radar.ts RadarMemo): the 5-minute side is computed once per
// 5-minute step instead of once per minute. The page keeps the same feeds object until new data arrives.
const MEMOS = new WeakMap<RadarFeeds, RadarMemo>();
function memoOf(f: RadarFeeds): RadarMemo {
  let m = MEMOS.get(f);
  if (!m) MEMOS.set(f, (m = radarMemo()));
  return m;
}

/** Scan the minutes from track.next up to `upTo`: all of them, at most `maxPasses`, or until `stop()` says so
 *  (checked after each pass). Returns a new track; the old one is not changed. */
export function advanceTrack(track: RadarTrack, f: RadarFeeds, upTo: number, opts: { maxPasses?: number; stop?: () => boolean } = {}): RadarTrack {
  if (track.next > upTo) return track;
  const bars1 = toBars(completeCandles(f.m1, 1, upTo, upTo));
  const atr = [...track.atr];
  const memo = memoOf(f);
  let { state, next, asOf } = track;
  let n = 0;
  while (next <= upTo && n < (opts.maxPasses ?? Infinity)) {
    const m = next;
    const v = buildRadar({ sym: f.sym, now: m, m1: f.m1, m1FetchedAt: m, m1TimeKnown: true, m1Error: null, c5: f.c5, c5FetchedAt: m, c30: f.c30, chain: null, chainAt: null, news: newsAsOf(f.news, m), wx: wxAsOf(f.wx, m), lot: null, settings: DEFAULT_SETTINGS, memo });
    if (v.status === "LIVE" && v.atr5) {
      atr.push([m, v.atr5]);
      state = stepOpportunities(state, v.items, bars1, m, v.atr5, f.sym, { open: track.open, atrAt: (ms) => atrAt(atr, ms) });
      asOf = m;
    }
    next = m + MIN;
    n++;
    if (opts.stop?.()) break;
  }
  return { ...track, state, next, asOf, atr };
}

/** The whole session from the open up to `upTo`, in one go (what a reload rebuilds). */
export const replaySession = (f: RadarFeeds, upTo: number): RadarTrack => advanceTrack(newTrack(f.sym, f.contract, upTo), f, upTo);

/** Bring a market's track up to date (a new session or contract starts over), spending about `budgetMs` of work;
 *  `more` = minutes are still waiting (call again after letting the page breathe). */
export function syncTrack(tracks: Map<string, RadarTrack>, f: RadarFeeds, now: number, budgetMs = 40, clock: () => number = () => performance.now()): { track: RadarTrack; more: boolean } {
  let tr = tracks.get(f.sym);
  if (!tr || tr.session !== sessionDayNumber(now) || tr.contract !== f.contract) tr = newTrack(f.sym, f.contract, now);
  const upTo = readyUpTo(f, now);
  if (upTo !== null && tr.next <= upTo) {
    const t0 = clock();
    tr = advanceTrack(tr, f, upTo, { stop: () => clock() - t0 >= budgetMs });
  }
  tracks.set(f.sym, tr);
  return { track: tr, more: upTo !== null && tr.next <= upTo };
}

/** The newest minute while its pass waits for the 5-minute feed: the track stepped once, on a copy, with the live
 *  radar's current items (which lack the same 5-minute candle the pass waits for), without endings. Display only:
 *  the next real pass starts from the track, not from this. `fresh` = IDs this step created: they are not final (the pass, with the
 *  finished 5-minute candle, may see the set-up differently), so the panel shows them without an ID. Null unless
 *  exactly the newest minute is waiting on a current track (a longer wait is a rebuild, shown as such). */
export function previewPass(tr: RadarTrack | undefined, f: RadarFeeds, v: RadarView, now: number): { list: TrackedOpp[]; asOf: number; fresh: Set<string> } | null {
  if (!tr || tr.asOf === null || f.m1At === null || v.status !== "LIVE" || !v.atr5 || v.sym !== tr.sym) return null;
  if (tr.session !== sessionDayNumber(now) || tr.contract !== f.contract) return null;
  const m = floorMin(Math.min(now, f.m1At));
  if (tr.next !== m) return null;
  const atr: [number, number][] = [...tr.atr, [m, v.atr5]];
  const state = stepOpportunities(tr.state, v.items, toBars(completeCandles(f.m1, 1, m, m)), m, v.atr5, f.sym, { open: tr.open, atrAt: (ms) => atrAt(atr, ms) });
  const held = new Map([...tr.state.list, ...tr.state.gone].map((t) => [t.id, t]));
  // Endings come only from passes (an ending is never taken back): one this step would make -- against a level that
  // the live radar's items set, which the pass may set differently -- is not shown; until the pass the opportunity
  // stays as it was before this minute, and a new one that would end at once is left out (the pass lists it).
  const list = state.list.flatMap((t) => {
    if (!ended(t.life)) return [t];
    const h = held.get(t.id);
    return !h ? [] : ended(h.life) ? [t] : [h];
  });
  return { list, asOf: m, fresh: new Set(list.filter((t) => !held.has(t.id)).map((t) => t.id)) };
}

/** What the panel shows from a track. `building` = more than two minutes are still to be scanned (a rebuild after a
 *  reload); the list is then not final and the panel says so. */
export function trackView(tr: RadarTrack | undefined, f: RadarFeeds, now: number): { list: TrackedOpp[]; asOf: number | null; building: { at: number; upTo: number; open: number } | null } {
  const upTo = readyUpTo(f, now);
  const current = !!tr && tr.session === sessionDayNumber(now) && tr.contract === f.contract;
  if (!current) {
    const open = sessionOpenOf(now);
    return { list: [], asOf: null, building: upTo !== null && upTo > open + MIN ? { at: open, upTo, open } : null };
  }
  const behind = upTo !== null && tr.next <= upTo - 2 * MIN;
  return { list: tr.state.list, asOf: tr.asOf, building: behind ? { at: tr.next - MIN, upTo, open: tr.open } : null };
}

// ---- Keeping a track across a reload (this device only) ----
// After a pass, the page saves the market's track on this device (utils/deviceKv.ts: IndexedDB, exact copies); a
// reload -- or reopening the app later in the session -- restores it when it is from the same session, the same
// contract and the same app build, and scans only the minutes since. That IS the state of the unbroken session, so
// IDs and endings do not change; it only skips the long rebuild (tens of seconds on a phone). Anything that does not
// match, or cannot be read, is dropped and the session is rebuilt from the open as before.

const trackKey = (sym: BestSym) => `radar-track:${sym}`;

export function saveTrack(kv: DeviceKv | null, tr: RadarTrack, build: string): Promise<boolean> {
  return kv ? kv.put([{ key: trackKey(tr.sym), value: { build, track: tr } }]).catch(() => false) : Promise.resolve(false);
}

export async function loadTrack(kv: DeviceKv | null, sym: BestSym, contract: string | null, now: number, build: string): Promise<RadarTrack | null> {
  if (!kv) return null;
  try {
    const v = await kv.get<{ build?: unknown; track?: RadarTrack }>(trackKey(sym));
    if (v === undefined) return null;
    const tr = v?.track;
    const ok =
      v?.build === build &&
      !!tr &&
      tr.sym === sym &&
      tr.contract === contract &&
      tr.session === sessionDayNumber(now) &&
      tr.open === sessionOpenOf(now) &&
      typeof tr.next === "number" &&
      tr.next > tr.open &&
      tr.next <= floorMin(now) + MIN &&
      Array.isArray(tr.atr) &&
      Array.isArray(tr.state?.list) &&
      Array.isArray(tr.state?.gone);
    if (!ok) {
      await kv.remove(trackKey(sym), trackKey(sym));
      return null;
    }
    return tr;
  } catch {
    return null;
  }
}
