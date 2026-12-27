// AI-BEST radar paper log on this device (see utils/aiBestRadar/paper.ts): real option quotes at fixed moments of
// each radar opportunity -- paper, not fills. One device record per opportunity (utils/deviceKv.ts: IndexedDB, not
// the app's shared localStorage); only records that changed are written. The page holds the current session's
// records in memory; earlier sessions stay on the device for PAPER_KEEP_DAYS days and are read only for the CSV.
// Without device storage the log lives in page memory only (the panel says so). Nothing is shared with Ai Happy or
// sent anywhere.

import { create } from "zustand";
import type { BestSym } from "../utils/aiBest/kit";
import { closeEarlier, paperCsv, paperStep, PAPER_KEEP_DAYS, type PaperInput, type PaperRow } from "../utils/aiBestRadar/paper";
import { deviceKv, type DeviceKv } from "../utils/deviceKv";
import type { CostModel } from "../utils/strategy/costs";

const pad = (session: number) => String(Math.max(0, session)).padStart(6, "0");
const LO = "paper:";
const HI = "paper:\uffff";
const sessionLo = (s: number) => `paper:${pad(s)}:`;
const sessionHi = (s: number) => `paper:${pad(s)}:\uffff`;
export const paperKey = (r: Pick<PaperRow, "session" | "sym" | "id">) => `paper:${pad(r.session)}:${r.sym}:${r.id}`;

export interface PaperState {
  /** The loaded session's records (the market or markets viewed in it). */
  rows: PaperRow[];
  /** The session `rows` belongs to; null until loaded (passes are not recorded before that). */
  session: number | null;
  /** Records on this device, all sessions kept. */
  stored: number;
  /** Detection time of the oldest record kept. */
  since: number | null;
  /** Device storage works (null = not known yet; false = this log lasts only while the page is open). */
  kept: boolean | null;
  load: (session: number) => Promise<void>;
  /** One page pass (ignored until the session's records are loaded). */
  step: (x: PaperInput) => void;
  /** Every record kept on this device plus the ones in memory, as CSV. */
  csv: (lotOf: (sym: BestSym) => number, costs: CostModel) => Promise<string>;
}

export function createPaperStore(kv: DeviceKv | null) {
  return create<PaperState>()((set, get) => {
    let loading: { session: number; p: Promise<void> } | null = null;
    const write = (rows: PaperRow[]) => {
      if (!kv || rows.length === 0) return;
      void kv
        .put(rows.map((r) => ({ key: paperKey(r), value: r })))
        .catch(() => false)
        .then((ok) => {
          if (get().kept !== ok) set({ kept: ok });
        });
    };
    const load = (session: number): Promise<void> => {
      if (get().session === session) return Promise.resolve();
      if (loading?.session === session) return loading.p;
      const p = (async () => {
        // The page stayed open across the close: what the earlier session left open is closed and written first.
        const before = get().rows;
        const closed = closeEarlier(before, session);
        write(closed.filter((r, i) => r !== before[i]));
        let rows: PaperRow[] = [];
        let stored = 0;
        let since: number | null = null;
        let kept: boolean | null = kv ? get().kept : false;
        if (kv) {
          try {
            // A small test write: the panel says from the start whether this browser keeps the log.
            kept = await kv.put([{ key: "paper-check", value: session }]);
            await kv.remove(sessionLo(0), sessionHi(session - PAPER_KEEP_DAYS));
            rows = (await kv.range<PaperRow>(sessionLo(session), sessionHi(session))).map((e) => e.value);
            const keys = await kv.keys(LO, HI);
            stored = keys.length;
            const first = keys.length ? await kv.get<PaperRow>(keys[0]) : undefined;
            since = first?.firstSeen ?? null;
          } catch {
            kept = false;
          }
        }
        // Records of this session already in memory (taken while loading) win over the stored copies.
        const mem = new Map(get().rows.filter((r) => r.session === session).map((r) => [paperKey(r), r]));
        rows = [...rows.filter((r) => !mem.has(paperKey(r))), ...mem.values()];
        set({ rows, session, stored: Math.max(stored, rows.length), since: since ?? (rows.length ? Math.min(...rows.map((r) => r.firstSeen)) : null), kept });
      })().finally(() => {
        if (loading?.p === p) loading = null;
      });
      loading = { session, p };
      return p;
    };
    return {
      rows: [],
      session: null,
      stored: 0,
      since: null,
      kept: kv ? null : false,
      load,
      step: (x) => {
        const s = get();
        if (s.session !== x.session) {
          void load(x.session);
          return;
        }
        const next = paperStep(s.rows, x);
        if (!next) return;
        const had = new Set(s.rows);
        const added = next.length - s.rows.length;
        set({ rows: next, stored: s.stored + added, since: s.since ?? (added > 0 ? next[next.length - 1].firstSeen : null) });
        write(next.filter((r) => !had.has(r)));
      },
      csv: async (lotOf, costs) => {
        const s = get();
        const all = new Map<string, PaperRow>();
        if (kv) for (const e of await kv.range<PaperRow>(LO, HI).catch(() => [])) all.set(e.key, e.value);
        for (const r of s.rows) all.set(paperKey(r), r);
        const rows = [...all.values()];
        return paperCsv(s.session === null ? rows : closeEarlier(rows, s.session), lotOf, costs);
      },
    };
  });
}

export const useBestPaper = createPaperStore(deviceKv());
