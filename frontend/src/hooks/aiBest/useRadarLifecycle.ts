// AI-BEST Radar lifecycle on the page: each market's track (utils/aiBestRadar/replay.ts) lives in page memory for
// the whole visit, so switching between the Crude Oil and Natural Gas tabs keeps every ID and ending. The track is
// also kept on this device after each pass (utils/deviceKv.ts), so a reload continues it -- same session, contract
// and app build -- and scans only the minutes since. Without a usable saved track (first visit of the session,
// another build, storage blocked) the session is rebuilt from the 09:00 open -- in small slices, so the page stays
// responsive -- which gives the same IDs and endings as an unbroken session. Nothing is sent anywhere.

import { useEffect, useMemo, useReducer } from "react";
import type { BestSym } from "../../utils/aiBest/kit";
import type { TrackedOpp } from "../../utils/aiBestRadar/lifecycle";
import type { RadarView } from "../../utils/aiBestRadar/radar";
import { loadTrack, previewPass, saveTrack, syncTrack, trackView, type RadarFeeds, type RadarTrack } from "../../utils/aiBestRadar/replay";
import { deviceKv } from "../../utils/deviceKv";
import { sessionDayNumber } from "../../utils/mcxSession";

const TRACKS = new Map<string, RadarTrack>();
const KV = deviceKv();
const BUILD = typeof __APP_BUILD__ !== "undefined" ? __APP_BUILD__ : "dev";
/** One restore attempt per market, session and contract (the effect re-runs while it is under way). */
const RESTORES = new Map<string, Promise<boolean>>();
/** The page waits at most this long for the saved track, then rebuilds; a saved track that arrives later and is
 *  further along still takes over (it is the same session state, only further). */
const RESTORE_WAIT_MS = 2_000;

const isCurrent = (tr: RadarTrack | undefined, f: RadarFeeds, now: number) => !!tr && tr.session === sessionDayNumber(now) && tr.contract === f.contract;

function restore(f: RadarFeeds, now: number): Promise<boolean> {
  const key = `${f.sym}|${sessionDayNumber(now)}|${f.contract}`;
  let p = RESTORES.get(key);
  if (!p) {
    const load = loadTrack(KV, f.sym, f.contract, now, BUILD).then((kept) => {
      const cur = TRACKS.get(f.sym);
      if (!kept || (isCurrent(cur, f, now) && cur!.next >= kept.next)) return false;
      TRACKS.set(f.sym, kept);
      return true;
    });
    p = Promise.race([load, new Promise<boolean>((done) => setTimeout(() => done(false), RESTORE_WAIT_MS))]);
    RESTORES.set(key, p);
  }
  return p;
}

export interface RadarLifecycle {
  list: TrackedOpp[];
  /** The minute of the last tracking pass: an opportunity is "reported now" when it was seen in that pass. */
  asOf: number | null;
  /** Still rebuilding the session from the open (minute reached, minute to reach, the open), else null. */
  building: { at: number; upTo: number; open: number } | null;
  /** For display only, while the newest minute's pass waits for the 5-minute feed (replay.ts previewPass); absent
   *  otherwise. Never saved or recorded: the paper log and the saved track use the passes above. */
  preview?: { list: TrackedOpp[]; asOf: number; fresh: Set<string> };
}

export function useRadarLifecycle(sym: BestSym, feeds: RadarFeeds | null, radar: RadarView | null, now: number): RadarLifecycle {
  const [, bump] = useReducer((x: number) => x + 1, 0);
  const live = radar?.status === "LIVE";
  useEffect(() => {
    if (!feeds || !live) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // While a rebuild runs, the page is redrawn about twice a second (the progress note) instead of after every slice
    // of work (hundreds of whole-page redraws per rebuild); always when the track is up to date. The track is saved
    // whenever it is up to date, and every few seconds during a rebuild (a reload then resumes the rebuild).
    let shown = 0;
    let dirty = false;
    let savedAt = 0;
    let unsaved = false;
    const run = () => {
      if (stop) return;
      const before = TRACKS.get(feeds.sym);
      const r = syncTrack(TRACKS, feeds, now);
      if (r.track !== before) {
        dirty = true;
        unsaved = true;
      }
      if (unsaved && (!r.more || performance.now() - savedAt >= 5_000)) {
        unsaved = false;
        savedAt = performance.now();
        void saveTrack(KV, r.track, BUILD);
      }
      if (dirty && (!r.more || performance.now() - shown >= 500)) {
        dirty = false;
        shown = performance.now();
        bump();
      }
      if (r.more) timer = setTimeout(run, 0);
    };
    if (isCurrent(TRACKS.get(feeds.sym), feeds, now)) run();
    else
      void restore(feeds, now).then((restored) => {
        if (restored) dirty = true;
        run();
      });
    return () => {
      stop = true;
      if (timer) clearTimeout(timer);
    };
  }, [feeds, live, now]);
  const tr = feeds && live ? TRACKS.get(sym) : undefined;
  const view = useMemo(() => (feeds && live ? trackView(tr, feeds, now) : null), [tr, feeds, live, now]);
  const preview = useMemo(() => (feeds && radar && view && view.building === null ? previewPass(tr, feeds, radar, now) : null), [tr, feeds, radar, view, now]);
  if (!view) return { list: [], asOf: null, building: null };
  return preview ? { ...view, preview } : view;
}
