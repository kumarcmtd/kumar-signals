import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, test } from "vitest";
import type { Candle } from "../types";
import type { Bar } from "../utils/strategy/series";
import { resampleCandles } from "../utils/candleResample";
import { sessionDayNumber } from "../utils/mcxSession";
import { mergeSignals } from "../utils/aiBestRadar/collect";
import type { RadarItem, RadarSignal } from "../utils/aiBestRadar/kit";
import type { ManualTrade } from "../utils/aiBestRadar/manual";
import { isCarried, opportunityId, sessionOpenOf, stepOpportunities, trackOpportunities, type TrackedOpp, type TrackState } from "../utils/aiBestRadar/lifecycle";
import { RadarPanel } from "../components/aiBest/RadarPanel";
import type { RadarView } from "../utils/aiBestRadar/radar";
import { advanceTrack, loadTrack, newTrack, previewPass, readyUpTo, replaySession, saveTrack, syncTrack, trackView, type RadarFeeds, type RadarTrack } from "../utils/aiBestRadar/replay";
import { memoryKv, type DeviceKv } from "../utils/deviceKv";
import { buildRadar, radarMemo, type RadarMemo } from "../utils/aiBestRadar/radar";
import { DEFAULT_SETTINGS } from "../utils/aiBest/risk";
import { RadarRow } from "../components/aiBest/RadarRow";
import { RadarTrade } from "../components/aiBest/RadarTrade";
import { dayTime } from "../components/aiBest/look";

// AI-BEST Radar session rules (J1 previous-session warnings, J2 deterministic tracking). Hand-made signals and
// candles, and a made-up random-walk market for the replay -- never results, never real prices.
const M = 60_000;
const at = (s: string) => Date.parse(`${s}+05:30`);
const OPEN = at("2026-12-24T09:00:00"); // Thursday's 09:00 IST open
const PREV = at("2026-12-23T23:30:00"); // Wednesday evening: close of the 23:15-23:30 15-minute candle
const MIDNIGHT = at("2026-12-24T00:00:00"); // the last 15-minute candle of Wednesday's session, stamped 00:00
const L = (price: number, label = "swept the low and reclaimed") => ({ price, label, strength: 70 });
const sig = (o: Partial<RadarSignal>): RadarSignal => ({ source: "V2", kind: "sweep", side: "CE", tf: 15, status: "DEVELOPING", detectedAt: PREV, confirmedAt: null, trigger: "made-up", triggerPrice: 326.4, price: 326.2, invalidation: 325.8, origin: 325.8, level: L(325.8), evidence: [{ label: "volume above normal", ok: true }], risks: ["made-up"], relVol: 1.5, body: 0.7, loc: 0.8, ...o });
const item = (o: Partial<RadarSignal>, a5 = 0.9): RadarItem => mergeSignals([sig(o)], [], a5, "unknown")[0];
const b1 = (t: number, h: number, l: number, c = (h + l) / 2): Bar => ({ t, o: c, h, l, c, v: 100 });
/** Wednesday 23:30-23:55 (the rest of that session) and Thursday from 09:00, every minute, inside [lo, hi]. */
function calm(lo: number, hi: number, todayMinutes: number): Bar[] {
  const out: Bar[] = [];
  for (let t = PREV; t < at("2026-12-23T23:55:00"); t += M) out.push(b1(t, hi, lo));
  for (let k = 0; k < todayMinutes; k++) out.push(b1(OPEN + k * M, hi, lo));
  return out;
}
const empty: TrackState = { list: [], gone: [] };
const step = (s: TrackState, items: RadarItem[], bars: Bar[], now: number, sym = "NATURALGAS", a5 = 0.9) => stepOpportunities(s, items, bars, now, a5, sym, { open: OPEN });

describe("J1 — previous-session warnings (detected at or before today's 09:00 open)", () => {
  test("1. a previous-session warning whose level breaks at the open is INVALIDATED at 09:01 (NG 325.80, 09:00 low 324.90)", () => {
    const bars = [...calm(326.0, 326.6, 0), b1(OPEN, 326.6, 324.9)];
    const s = step(empty, [item({})], bars, OPEN + M);
    expect(s.list).toHaveLength(1);
    const t = s.list[0];
    expect(t.carried).toBe(true);
    expect(t.id).toMatch(/^NG-2330-CE-[0-9A-Z]{4}$/);
    expect(t.life).toBe("INVALIDATED");
    expect(t.lifeAt).toBe(OPEN + M);
    expect(t.note).toBe("traded through 325.80 (previous-session warning)");
    expect([t.confirmedAt, t.t1, t.t2, t.t1Hit]).toEqual([null, null, null, false]);
  });
  test("…and a level that broke before the open (rest of the previous session) also counts", () => {
    const bars = [b1(PREV, 326.6, 326.0), b1(PREV + M, 326.1, 325.5), ...calm(326.0, 326.6, 2).slice(2)];
    const t = step(empty, [item({})], bars, OPEN + 2 * M).list[0];
    expect(t.life).toBe("INVALIDATED");
    expect(t.lifeAt).toBe(PREV + 2 * M);
  });
  test("2. one that holds stays listed as PREVIOUS SESSION with its original detection date and time", () => {
    const s = step(empty, [item({})], calm(326.0, 326.6, 5), OPEN + 5 * M);
    const t = s.list[0];
    expect([t.carried, t.life, t.invalidation, t.item.detectedAt]).toEqual([true, "DEVELOPING", 325.8, PREV]);
    const html = renderToStaticMarkup(createElement(RadarRow, { t, m: undefined, price: 326.3, open: true, onToggle: () => undefined }));
    expect(html).toContain("PREVIOUS SESSION");
    expect(html).toContain(`${dayTime(PREV)} IST (previous session)`);
    expect(dayTime(PREV)).toMatch(/^Wed, 23 Dec, 11:30\spm$/);
    expect(html).toContain("not a new opportunity");
    expect(html).not.toMatch(/Manual trading information|Underlying levels only/);
    expect(html).toContain("Previous-session warning — no manual trading information.");
  });
  test("3. a previous-session warning never gets T1, T2 or COMPLETED, even when price runs 3 ATR5 its way", () => {
    let s = step(empty, [item({ status: "CONFIRMED", confirmedAt: PREV })], calm(326.0, 326.6, 1), OPEN + M);
    const bars = [...calm(326.0, 326.6, 1), b1(OPEN + M, 329.5, 326.5), b1(OPEN + 2 * M, 330.0, 329.0)];
    s = step(s, [item({ status: "CONFIRMED", confirmedAt: PREV })], bars, OPEN + 3 * M);
    const t = s.list[0];
    expect(t.carried).toBe(true);
    expect(t.life).not.toBe("COMPLETED");
    expect([t.confirmedAt, t.t1, t.t2, t.t1Hit]).toEqual([null, null, null, false]);
  });
  test("4. the same set-up detected again today is a separate opportunity: own ID, never merged, listed first", () => {
    const today = item({ detectedAt: OPEN + 10 * M, confirmedAt: OPEN + 10 * M, status: "CONFIRMED", price: 326.5 });
    const s = step(empty, [item({}), today], calm(326.0, 326.6, 11), OPEN + 11 * M);
    expect(s.list).toHaveLength(2);
    expect(s.list.map((t) => t.carried)).toEqual([false, true]);
    expect(new Set(s.list.map((t) => t.id)).size).toBe(2);
    expect(s.list[0].id).toMatch(/^NG-0910-CE-/);
    expect(s.list[1].id).toMatch(/^NG-2330-CE-/);
    // a later pass with only today's reading never moves it onto the previous-session one (or back)
    const s2 = step(s, [today], calm(326.0, 326.6, 12), OPEN + 12 * M);
    expect(s2.list.find((t) => !t.carried)?.id).toBe(s.list[0].id);
    expect(s2.list.find((t) => t.carried)?.lastSeen).toBe(OPEN + 11 * M);
  });
  test("5. a 00:00 stamp is the previous MCX session's last 15-minute candle, not today's", () => {
    expect(sessionDayNumber(MIDNIGHT)).toBe(sessionDayNumber(PREV));
    expect(sessionDayNumber(OPEN + M)).toBe(sessionDayNumber(PREV) + 1);
    expect(sessionOpenOf(OPEN + 5 * M)).toBe(OPEN);
    expect(sessionOpenOf(MIDNIGHT)).toBe(at("2026-12-23T09:00:00"));
    expect(isCarried({ detectedAt: MIDNIGHT }, OPEN)).toBe(true);
    expect(isCarried({ detectedAt: OPEN }, OPEN)).toBe(true);
    expect(isCarried({ detectedAt: OPEN + M }, OPEN)).toBe(false);
    const t = step(empty, [item({ detectedAt: MIDNIGHT })], calm(326.0, 326.6, 5), OPEN + 5 * M).list[0];
    expect(t.carried).toBe(true);
    expect(t.id).toMatch(/^NG-0000-CE-/);
  });
});

describe("J2 — lasting IDs and a deterministic lifecycle", () => {
  test("6. the ID never depends on the ATR (Crude Oil 10.4 → 15.1, Natural Gas 0.605 → 1.229: the measured 24 Dec ranges)", () => {
    const T = at("2026-12-24T13:42:00");
    for (const [sym, lvl, a, b, step1] of [["CRUDEOIL", 7551.56, 10.4, 15.1, 1], ["NATURALGAS", 325.8, 0.605, 1.229, 0.1]] as const) {
      const o = { kind: "supportBounce" as const, detectedAt: T - 2 * M, confirmedAt: T, status: "CONFIRMED" as const, level: L(lvl, "support tested 3×"), origin: lvl, triggerPrice: lvl + 0.4 * a, price: lvl + 0.5 * a, invalidation: lvl - 0.6 * a };
      let tr = trackOpportunities([], [item(o, a)], [], T + M, a, sym, { open: OPEN });
      const id = tr[0].id;
      tr = trackOpportunities(tr, [item(o, b)], [], T + 2 * M, b, sym, { open: OPEN });
      expect(tr).toHaveLength(1);
      expect(tr[0].id).toBe(id);
      expect(opportunityId(sym, item(o, a))).toBe(opportunityId(sym, item(o, b)));
      // the exchange price step only removes floating-point noise; one step apart is a different level
      expect(opportunityId(sym, item({ ...o, level: L(lvl + 1e-9), origin: lvl + 1e-9 }, a))).toBe(id);
      expect(opportunityId(sym, item({ ...o, level: L(lvl + step1), origin: lvl + step1 }, a))).not.toBe(id);
      expect(id.startsWith(sym === "CRUDEOIL" ? "CR-1340-CE-" : "NG-1340-CE-")).toBe(true);
    }
  });
  test("9. a withdrawn (INVALIDATED) warning never comes back — not when the detector later confirms the same set-up, not after it leaves the list", () => {
    const T = at("2026-12-24T12:39:00");
    const o = { kind: "momentum" as const, tf: 1, detectedAt: T, confirmedAt: null, status: "DEVELOPING" as const, triggerPrice: 7560, price: 7558, invalidation: 7550, origin: 7552, level: null };
    const bars = [b1(T, 7556, 7549)]; // the first candle after the detection candle trades through 7550
    let s = stepOpportunities(empty, [item(o, 12)], [], T + 30_000, 12, "CRUDEOIL", { open: OPEN });
    s = stepOpportunities(s, [item(o, 12)], bars, T + M, 12, "CRUDEOIL", { open: OPEN });
    expect(s.list[0].life).toBe("INVALIDATED");
    const id = s.list[0].id;
    const again = item({ ...o, status: "CONFIRMED", confirmedAt: T + 3 * M }, 12);
    for (const now of [T + 3 * M, T + 4 * M, T + 5 * M]) s = stepOpportunities(s, [again], bars, now, 12, "CRUDEOIL", { open: OPEN });
    expect(s.list.map((t) => [t.id, t.life])).toEqual([[id, "INVALIDATED"]]);
    s = stepOpportunities(s, [], bars, T + 100 * M, 12, "CRUDEOIL", { open: OPEN });
    expect(s.list).toHaveLength(0);
    s = stepOpportunities(s, [again], bars, T + 101 * M, 12, "CRUDEOIL", { open: OPEN });
    expect(s.list).toHaveLength(0);
    expect(s.gone.map((t) => t.id)).toEqual([id]);
    // a set-up DETECTED after the end is a new opportunity with a new ID
    const later = item({ ...o, detectedAt: T + 102 * M, status: "EARLY" }, 12);
    s = stepOpportunities(s, [later], bars, T + 103 * M, 12, "CRUDEOIL", { open: OPEN });
    expect(s.list).toHaveLength(1);
    expect(s.list[0].id).not.toBe(id);
  });
  test("10. an INVALIDATED warning stays INVALIDATED (later candles reaching T2 change nothing)", () => {
    const T = at("2026-12-24T14:00:00");
    const o = { kind: "momentum" as const, tf: 1, detectedAt: T - M, confirmedAt: T - M, status: "CONFIRMED" as const, triggerPrice: 100, price: 100.2, invalidation: 99.2, origin: 99.5, level: null };
    const bars = [b1(T - M, 100.3, 100.0, 100.1), b1(T, 100.4, 99.1), b1(T + M, 103.5, 100.5), b1(T + 2 * M, 104, 103)];
    let tr = trackOpportunities([], [item(o, 1)], bars, T + M, 1, "CRUDEOIL", { open: OPEN });
    expect(tr[0].life).toBe("INVALIDATED");
    tr = trackOpportunities(tr, [item(o, 1)], bars, T + 3 * M, 1, "CRUDEOIL", { open: OPEN });
    expect(tr.map((t) => [t.life, t.note])).toEqual([["INVALIDATED", "traded through 99.20"]]);
  });
  test("confirmation uses the detector's own time with that minute's close and ATR5 — not the time the page saw it", () => {
    const T = at("2026-12-24T14:00:00");
    const o = { kind: "momentum" as const, tf: 1, detectedAt: T - M, confirmedAt: T, status: "CONFIRMED" as const, triggerPrice: 100, price: 100.9, invalidation: 99.2, origin: 99.5, level: null };
    const bars = [b1(T - 2 * M, 100, 99.8, 99.9), b1(T - M, 100.2, 99.9, 100.1), b1(T, 100.6, 100.1, 100.5), b1(T + M, 101, 100.4, 100.9)];
    const s = stepOpportunities(empty, [item(o, 1)], bars, T + 2 * M, 1, "CRUDEOIL", { open: OPEN, atrAt: (ms) => (ms <= T ? 2 : 3) });
    const t = s.list[0];
    expect(t.confirmedAt).toBe(T);
    expect(t.refPrice).toBe(100.1); // close of the minute that ended at T
    expect(t.t1).toBeCloseTo(102.1); // + 1 ATR5 as it was at T (2), not now (3)
    expect(t.t2).toBeCloseTo(104.1);
  });
  test("price checks start after the detection candle (a candle that ended at the detection time never counts)", () => {
    const T = at("2026-12-24T14:00:00");
    const o = { kind: "momentum" as const, tf: 1, detectedAt: T, confirmedAt: null, status: "DEVELOPING" as const, triggerPrice: 100, price: 100.2, invalidation: 99.2, origin: 99.5, level: null };
    const own = b1(T - M, 100.3, 99.0); // the detection candle itself (ended at T)
    let t = stepOpportunities(empty, [item(o, 1)], [own], T + 30_000, 1, "CRUDEOIL", { open: OPEN }).list[0];
    expect(t.life).toBe("DEVELOPING");
    t = stepOpportunities({ list: [t], gone: [] }, [item(o, 1)], [own, b1(T, 100.1, 99.1)], T + M, 1, "CRUDEOIL", { open: OPEN }).list[0];
    expect([t.life, t.lifeAt]).toEqual(["INVALIDATED", T + M]);
  });
  test("a faded opportunity reported again with the same detection keeps its ID and original confirmation; the gap's candles are checked", () => {
    const T = at("2026-12-24T15:00:00");
    const o = { kind: "momentum" as const, tf: 1, detectedAt: T - M, confirmedAt: T - M, status: "CONFIRMED" as const, triggerPrice: 100, price: 100.2, invalidation: 99.2, origin: 99.5, level: null };
    const bars = [b1(T - 2 * M, 100.1, 99.9, 100.0)];
    let s = stepOpportunities(empty, [item(o, 1)], bars, T, 1, "CRUDEOIL", { open: OPEN });
    const first = s.list[0];
    s = stepOpportunities(s, [], bars, T + 25 * M, 1, "CRUDEOIL", { open: OPEN });
    expect(s.list).toHaveLength(0);
    s = stepOpportunities(s, [item(o, 1)], bars, T + 30 * M, 1, "CRUDEOIL", { open: OPEN });
    expect(s.list).toHaveLength(1);
    expect([s.list[0].id, s.list[0].confirmedAt, s.list[0].refPrice]).toEqual([first.id, first.confirmedAt, first.refPrice]);
    expect(s.gone).toHaveLength(0);
    // gone again, and the price broke the level while it was not listed: INVALIDATED at that candle when it returns
    s = stepOpportunities(s, [], bars, T + 55 * M, 1, "CRUDEOIL", { open: OPEN });
    const gap = [...bars, b1(T + 40 * M, 100.2, 99.0)];
    s = stepOpportunities(s, [item(o, 1)], gap, T + 60 * M, 1, "CRUDEOIL", { open: OPEN });
    expect([s.list[0].id, s.list[0].life, s.list[0].lifeAt]).toEqual([first.id, "INVALIDATED", T + 41 * M]);
  });
  test("an opportunity from yesterday's session is never carried into today's tracking state", () => {
    const y = at("2026-12-23T15:00:00");
    const s = stepOpportunities(empty, [item({ kind: "momentum", tf: 1, detectedAt: y - M, confirmedAt: y - M, status: "CONFIRMED", triggerPrice: 100, price: 100.2, invalidation: 99.2, origin: 99.5, level: null }, 1)], [], y, 1, "CRUDEOIL");
    expect(s.list).toHaveLength(1);
    const next = stepOpportunities(s, [], [], OPEN + 5 * M, 1, "CRUDEOIL", { open: OPEN });
    expect([next.list.length, next.gone.length]).toEqual([0, 0]);
  });
});

// ---- Replay: a made-up random-walk market (Crude-like near 6000, NG-like near 325), the page's feeds as of `end`.
function market(endMs: number, seed0: number, scale: number): Candle[] {
  let seed = seed0;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
  const out: Candle[] = [];
  let p = 6000;
  let vel = 0;
  const IST = 5.5 * 3600_000;
  for (let d = 24; d >= 0; d--) {
    const day = Math.floor((endMs + IST) / 86_400_000) - d;
    const wd = new Date(day * 86_400_000).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const open = day * 86_400_000 - IST + 9 * 3600_000;
    for (let m = 0; m < 895; m++) {
      const t = open + m * M;
      if (t + M > endMs) break;
      const o = p;
      vel = 0.85 * vel + (rnd() - 0.5) * 4;
      p += vel;
      const r = (x: number) => Math.round(x * scale * 100) / 100;
      out.push({ date: new Date(t).toISOString(), open: r(o), high: r(Math.max(o, p) + rnd()), low: r(Math.min(o, p) - rnd()), close: r(p), volume: 100 + Math.round(rnd() * 400) });
    }
  }
  return out;
}
const SESSION_END = at("2026-12-24T10:00:00");
function feedsAt(sym: "CRUDEOIL" | "NATURALGAS", end: number, all: Candle[]): RadarFeeds {
  const done = all.filter((c) => Date.parse(c.date) + M <= end);
  const lastTwo = [...new Set(done.map((c) => sessionDayNumber(Date.parse(c.date))))].slice(-2);
  return { sym, contract: `${sym} FUT made-up`, m1: done.filter((c) => lastTwo.includes(sessionDayNumber(Date.parse(c.date)))), m1At: end, c5: resampleCandles(done, 5), c5At: end, c30: resampleCandles(done, 30), news: [], wx: null };
}
const CRUDE_ALL = market(SESSION_END, 11, 1);
const NG_ALL = market(SESSION_END, 29, 325 / 6000);
const snap = (tr: RadarTrack) => JSON.stringify({ asOf: tr.asOf, next: tr.next, list: tr.state.list, gone: tr.state.gone });

describe("J2 — the same candles always give the same radar: reloads, tab switches, chunked rebuilds", () => {
  test("7. a rebuild at 09:40 or 10:00 (a reload at any time) is identical to the unbroken minute-by-minute session, for both markets", () => {
    for (const [sym, all] of [["CRUDEOIL", CRUDE_ALL], ["NATURALGAS", NG_ALL]] as const) {
      const R1 = at("2026-12-24T09:40:00");
      const full = feedsAt(sym, SESSION_END, all);
      // unbroken: one pass per minute, each with only the candles that existed then (the live page)
      let live = newTrack(sym, full.contract, OPEN + M);
      const seen = new Map<string, string>();
      const ended = new Set<string>();
      let atR1 = "";
      for (let m = OPEN + M; m <= SESSION_END; m += M) {
        live = advanceTrack(live, feedsAt(sym, m, all), m);
        for (const t of live.state.list) {
          expect(ended.has(t.id) && t.life !== "INVALIDATED" && t.life !== "COMPLETED", `${t.id} came back`).toBe(false);
          if (t.life === "INVALIDATED" || t.life === "COMPLETED") ended.add(t.id);
          seen.set(t.id, t.life);
        }
        expect(new Set(live.state.list.map((t) => t.id)).size).toBe(live.state.list.length);
        if (m === R1) atR1 = snap(live);
      }
      expect(seen.size, `${sym}: the made-up session must produce opportunities for this test to mean anything`).toBeGreaterThan(0);
      // reload at 09:40 with the feeds of 09:40, then live again to 10:00
      const reload = replaySession(feedsAt(sym, R1, all), R1);
      expect(snap(reload)).toBe(atR1);
      let resumed = reload;
      for (let m = R1 + M; m <= SESSION_END; m += M) resumed = advanceTrack(resumed, feedsAt(sym, m, all), m);
      expect(snap(resumed)).toBe(snap(live));
      // reload at 10:00 with the full feeds (later candles in the feed change nothing for earlier minutes)
      expect(snap(replaySession(full, SESSION_END))).toBe(snap(live));
    }
  }, 120_000);
  test("8. Crude Oil → Natural Gas → Crude Oil keeps each market's IDs and outcomes (identical to never switching)", () => {
    const tracks = new Map<string, RadarTrack>();
    const t1 = at("2026-12-24T09:30:00");
    const t2 = SESSION_END;
    const run = (f: RadarFeeds, now: number) => {
      let r = syncTrack(tracks, f, now, 40);
      while (r.more) r = syncTrack(tracks, f, now, 40);
      return r.track;
    };
    run(feedsAt("CRUDEOIL", t1, CRUDE_ALL), t1);
    const ngAt1 = snap(run(feedsAt("NATURALGAS", t1, NG_ALL), t1));
    const crude = run(feedsAt("CRUDEOIL", t2, CRUDE_ALL), t2);
    expect(snap(crude)).toBe(snap(replaySession(feedsAt("CRUDEOIL", t2, CRUDE_ALL), t2)));
    expect(snap(tracks.get("NATURALGAS")!)).toBe(ngAt1);
    expect(snap(run(feedsAt("NATURALGAS", t2, NG_ALL), t2))).toBe(snap(replaySession(feedsAt("NATURALGAS", t2, NG_ALL), t2)));
  }, 120_000);
  test("a rebuild done in small slices (the page lets the phone breathe between them) equals the one-shot rebuild", () => {
    const tracks = new Map<string, RadarTrack>();
    const f = feedsAt("CRUDEOIL", SESSION_END, CRUDE_ALL);
    let ticks = 0;
    const clock = () => ticks++; // every pass "costs" one unit: budget 3 = about 3 passes a slice
    let r = syncTrack(tracks, f, SESSION_END, 3, clock);
    let slices = 1;
    expect(trackView(r.track, f, SESSION_END).building).not.toBeNull();
    while (r.more) {
      r = syncTrack(tracks, f, SESSION_END, 3, clock);
      slices++;
    }
    expect(slices).toBeGreaterThan(10);
    expect(snap(r.track)).toBe(snap(replaySession(f, SESSION_END)));
    expect(trackView(r.track, f, SESSION_END).building).toBeNull();
  }, 120_000);
  test("a new contract or a new session starts a new track; the page memory is per market", () => {
    const tracks = new Map<string, RadarTrack>();
    const f = feedsAt("CRUDEOIL", OPEN + 3 * M, CRUDE_ALL);
    const a = syncTrack(tracks, f, OPEN + 3 * M, 1e9).track;
    expect(a.open).toBe(OPEN);
    const b = syncTrack(tracks, { ...f, contract: "CRUDEOIL FUT next" }, OPEN + 3 * M, 1e9).track;
    expect(b).not.toBe(a);
    expect(b.contract).toBe("CRUDEOIL FUT next");
    const c = newTrack("CRUDEOIL", f.contract, at("2026-12-25T09:05:00"));
    expect(c.session).toBe(a.session + 1);
  });
  test("a pass waits until every feed covers its minute (1-minute data time; 5-minute data time on a 5-minute boundary)", () => {
    const now = at("2026-12-24T10:03:30");
    expect(readyUpTo({ m1At: now, c5At: now }, now)).toBe(at("2026-12-24T10:03:00"));
    expect(readyUpTo({ m1At: at("2026-12-24T10:02:10"), c5At: now }, now)).toBe(at("2026-12-24T10:02:00"));
    // the 5-minute feed's copy is from 09:59:50: the 10:00 candle is not in it yet, so no pass at 10:00 or later
    expect(readyUpTo({ m1At: now, c5At: at("2026-12-24T09:59:50") }, now)).toBe(at("2026-12-24T09:59:00"));
    expect(readyUpTo({ m1At: null, c5At: now }, now)).toBeNull();
    expect(readyUpTo({ m1At: now, c5At: null }, now)).toBeNull();
  });
});

describe("rebuild speed-up: what the passes reuse gives the same radar", () => {
  const pass = (f: RadarFeeds, m: number, memo?: RadarMemo) =>
    buildRadar({ sym: f.sym, now: m, m1: f.m1, m1FetchedAt: m, m1TimeKnown: true, m1Error: null, c5: f.c5, c5FetchedAt: m, c30: f.c30, chain: null, chainAt: null, news: [], wx: null, lot: null, settings: DEFAULT_SETTINGS, memo });
  const json = (x: unknown) => JSON.stringify(x);
  const minutes = (from: number, to: number) => Array.from({ length: (to - from) / M + 1 }, (_, k) => from + k * M);
  test("every minute 09:01-10:00 the radar is identical with and without the memo; the 5-minute side is made once per 5-minute step", () => {
    for (const [sym, all] of [["CRUDEOIL", CRUDE_ALL], ["NATURALGAS", NG_ALL]] as const) {
      const f = feedsAt(sym, SESSION_END, all);
      const memo = radarMemo();
      const made = new Set<unknown>();
      let live = 0;
      for (const m of minutes(OPEN + M, SESSION_END)) {
        const a = pass(f, m, memo);
        expect(json(a)).toBe(json(pass(f, m)));
        if (a.status === "LIVE") live++;
        made.add(memo.frames.slow?.v);
      }
      expect(live, `${sym}: the made-up session must be scanned for this test to mean anything`).toBeGreaterThan(30);
      expect(made.size).toBe(new Set(minutes(OPEN + M, SESSION_END).map((m) => Math.floor(m / (5 * M)))).size);
    }
  }, 15_000);
  test("nothing changes what is shared: frozen candles and frozen reused results, and every pass still matches", () => {
    const typed: [ArrayLike<number>, number[]][] = [];
    const freeze = (o: unknown, seen = new Set<unknown>()): void => {
      if (!o || typeof o !== "object" || seen.has(o)) return;
      seen.add(o);
      if (ArrayBuffer.isView(o)) {
        typed.push([o as unknown as ArrayLike<number>, Array.from(o as unknown as ArrayLike<number>)]);
        return;
      }
      Object.freeze(o);
      for (const v of Object.values(o)) freeze(v, seen);
    };
    expect(() => {
      const o = { a: [1] };
      freeze(o);
      o.a.push(2);
    }).toThrow(); // a write to a frozen object throws here (strict mode), so a write below would fail the test
    const f = feedsAt("CRUDEOIL", SESSION_END, CRUDE_ALL);
    freeze(f);
    const memo = radarMemo();
    for (const m of minutes(at("2026-12-24T09:31:00"), SESSION_END)) {
      const a = pass(f, m, memo);
      freeze(memo.frames.slow);
      freeze(memo.c5?.v);
      expect(json(a)).toBe(json(pass(f, m)));
    }
    expect(typed.every(([a, copy]) => a.length === copy.length && Array.from(a).every((x, i) => Object.is(x, copy[i])))).toBe(true);
  });
  test("candles off the 5-minute grid: the memo steps aside (made every time) and the radar is the same", () => {
    const f = feedsAt("NATURALGAS", SESSION_END, NG_ALL);
    const off = { ...f, c5: f.c5!.map((c) => ({ ...c, date: new Date(Date.parse(c.date) + M).toISOString() })) };
    const memo = radarMemo();
    for (const m of minutes(at("2026-12-24T09:41:00"), SESSION_END)) expect(json(pass(off, m, memo))).toBe(json(pass(off, m)));
    expect(memo.frames.slow).toBeNull();
  });
  test("new candle arrays (a data refresh) replace what was reused", () => {
    const memo = radarMemo();
    const m = at("2026-12-24T09:42:00");
    const early = feedsAt("CRUDEOIL", m, CRUDE_ALL);
    const later = feedsAt("CRUDEOIL", SESSION_END, CRUDE_ALL);
    expect(json(pass(early, m, memo))).toBe(json(pass(early, m)));
    const first = memo.frames.slow;
    expect(json(pass(later, m, memo))).toBe(json(pass(later, m)));
    expect(memo.frames.slow).not.toBe(first);
    expect(memo.c5!.src).toBe(later.c5);
  });
});

describe("options wording: the future is only the reference price", () => {
  const lvl = (fut: number) => ({ fut, prem: null, net: null });
  const noOption: ManualTrade = { option: null, optionUsable: false, optionNote: "Option chain unavailable — NO TRADE", qty: null, entry: { fut: 7552, prem: null, skipAbove: null }, stop: { ...lvl(7540), atr5: 1, wide: false }, t1: lvl(7564), t2: { ...lvl(7576), kind: "atr" }, ext: { fut: null, prem: null, net: null, atr5: null, note: "" }, maxLoss: null, rr: 2, holdMin: 30, restrictions: [] };
  test("without a usable option the card says no options trade plan can be verified and shows reference levels only", () => {
    const html = renderToStaticMarkup(createElement(RadarTrade, { m: noOption }));
    expect(html).toContain("Underlying levels only — options trade plan cannot be verified");
    expect(html).toContain("only the reference price — this is not a futures trade");
    expect(html).toContain("Option: DATA UNAVAILABLE");
    expect(html).toContain("Trigger (future, reference)");
    expect(html).not.toMatch(/Entry \(future|Reward : risk|Estimates from the live chain|max loss|units/);
    expect(html).not.toMatch(/\bBUY\b|\bSELL\b/);
  });
  test("with a usable option the existing option card is unchanged", () => {
    const withOption: ManualTrade = { ...noOption, optionUsable: true, optionNote: "", option: { label: "CRUDEOIL 7550 CE", moneyness: "ATM", bid: 120, ask: 122, spreadPct: 1.6, volume: 5000, oi: 20000, delta: 0.52, ivPct: 31, expiry: "2027-01-15" }, entry: { fut: 7552, prem: 122, skipAbove: 128 } };
    const html = renderToStaticMarkup(createElement(RadarTrade, { m: withOption }));
    expect(html).toContain("Manual trading information (option)");
    expect(html).toContain("Entry (future · premium)");
    expect(html).toContain("Estimates from the live chain");
    expect(html).not.toContain("cannot be verified");
  });
});

describe("J2 — the track kept on this device: a reload continues it exactly", () => {
  const kvAt = async (tr: RadarTrack, build = "B1") => {
    const kv = memoryKv();
    expect(await saveTrack(kv, tr, build)).toBe(true);
    return kv;
  };
  test("save, reload, continue = the unbroken session (both markets, reloads at 09:20, 09:40 and 09:59)", async () => {
    for (const [sym, all] of [["CRUDEOIL", CRUDE_ALL], ["NATURALGAS", NG_ALL]] as const) {
      const unbroken = replaySession(feedsAt(sym, SESSION_END, all), SESSION_END);
      expect(unbroken.state.list.length + unbroken.state.gone.length).toBeGreaterThan(0);
      for (const cut of [at("2026-12-24T09:20:00"), at("2026-12-24T09:40:00"), at("2026-12-24T09:59:00")]) {
        const f = feedsAt(sym, cut, all);
        const kv = await kvAt(replaySession(f, cut));
        const kept = await loadTrack(kv, sym, f.contract, cut + 30_000, "B1");
        expect(kept, `${sym} ${new Date(cut).toISOString()}`).not.toBeNull();
        expect(snap(advanceTrack(kept!, feedsAt(sym, SESSION_END, all), SESSION_END))).toBe(snap(unbroken));
      }
    }
  }, 120_000);
  test("a saved track that does not match is refused and removed: another build, contract or session, a minute later than the clock", async () => {
    const f = feedsAt("CRUDEOIL", at("2026-12-24T09:30:00"), CRUDE_ALL);
    const tr = replaySession(f, at("2026-12-24T09:30:00"));
    const now = at("2026-12-24T09:30:20");
    const cases: [string, (kv: DeviceKv) => Promise<RadarTrack | null>][] = [
      ["another app build", (kv) => loadTrack(kv, "CRUDEOIL", f.contract, now, "B2")],
      ["another contract", (kv) => loadTrack(kv, "CRUDEOIL", "CRUDEOIL FUT next", now, "B1")],
      ["the next session", (kv) => loadTrack(kv, "CRUDEOIL", f.contract, now + 86_400_000, "B1")],
      ["the clock went back", (kv) => loadTrack(kv, "CRUDEOIL", f.contract, now - 10 * M, "B1")],
    ];
    for (const [name, read] of cases) {
      const kv = await kvAt(tr);
      expect(await read(kv), name).toBeNull();
      expect(kv.data.size, `${name}: removed`).toBe(0);
    }
    const kv = await kvAt(tr);
    expect(await loadTrack(kv, "NATURALGAS", f.contract, now, "B1")).toBeNull(); // the other market's key
    expect(kv.data.size).toBe(1);
    const odd = memoryKv();
    await odd.put([{ key: "radar-track:CRUDEOIL", value: "not a track" }]);
    expect(await loadTrack(odd, "CRUDEOIL", f.contract, now, "B1")).toBeNull();
  });
  test("storage that fails or does not exist never breaks the page (nothing thrown; the session is rebuilt)", async () => {
    const f = feedsAt("CRUDEOIL", at("2026-12-24T09:30:00"), CRUDE_ALL);
    const tr = replaySession(f, at("2026-12-24T09:30:00"));
    const broken: DeviceKv = { get: () => Promise.reject(new Error("blocked")), range: () => Promise.reject(new Error("blocked")), keys: () => Promise.reject(new Error("blocked")), put: () => Promise.reject(new Error("full")), remove: () => Promise.reject(new Error("blocked")) };
    expect(await saveTrack(broken, tr, "B1")).toBe(false);
    expect(await loadTrack(broken, "CRUDEOIL", f.contract, at("2026-12-24T09:30:20"), "B1")).toBeNull();
    expect(await saveTrack(null, tr, "B1")).toBe(false);
    expect(await loadTrack(null, "CRUDEOIL", f.contract, at("2026-12-24T09:30:20"), "B1")).toBeNull();
  });
});

describe("the newest minute while its pass waits for the 5-minute feed: a display-only preview", () => {
  // At each 5-minute mark the pass for the newest minute waits until the 5-minute feed covers the mark (25-40 s); the
  // live radar already has the newest 1-minute candle. On the real 24 Dec session the preview showed a new
  // opportunity that the pass then also created at 44 (Crude Oil) and 37 (Natural Gas) of 178 marks:
  // deep-audit/perf/mark-lag.mts.
  const T = at("2026-12-24T09:40:00");
  const radarAt = (f: RadarFeeds, now: number, c5At = f.c5At) => buildRadar({ sym: f.sym, now, m1: f.m1, m1FetchedAt: f.m1At, m1TimeKnown: true, m1Error: null, c5: f.c5, c5FetchedAt: c5At, c30: f.c30, chain: null, chainAt: null, news: [], lot: null, settings: DEFAULT_SETTINGS });
  const over = (t: TrackedOpp) => t.life === "INVALIDATED" || t.life === "COMPLETED";
  test("with the same candles as the pass, the preview is the pass without this minute's endings (both markets, five 5-minute marks)", () => {
    for (const [sym, all] of [["CRUDEOIL", CRUDE_ALL], ["NATURALGAS", NG_ALL]] as const) {
      for (const mark of [at("2026-12-24T09:15:00"), at("2026-12-24T09:30:00"), T, at("2026-12-24T09:50:00"), SESSION_END]) {
        const f = feedsAt(sym, mark, all);
        const held = replaySession(f, mark - M);
        const before = snap(held);
        const pre = previewPass(held, f, radarAt(f, mark), mark + 7_000);
        const pass = advanceTrack(held, f, mark);
        expect(pre).not.toBeNull();
        const was = new Map([...held.state.list, ...held.state.gone].map((t) => [t.id, t]));
        // everything the pass shows, except that an ending made in this minute waits for the pass itself
        const expected = pass.state.list.flatMap((t) => (!over(t) ? [t] : !was.has(t.id) ? [] : over(was.get(t.id)!) ? [t] : [was.get(t.id)!]));
        expect(JSON.stringify(pre!.list)).toBe(JSON.stringify(expected));
        expect(pre!.asOf).toBe(mark);
        expect(snap(held)).toBe(before); // the track itself is untouched
        expect([...pre!.fresh].sort()).toEqual(expected.filter((t) => !was.has(t.id)).map((t) => t.id).sort());
        for (const t of pre!.list) if (over(t)) expect(over(was.get(t.id)!)).toBe(true); // never an ending of its own
      }
    }
  }, 15_000);
  test("an ending is never shown before a pass makes it: an opportunity the preview would end stays as before this minute; a new one that would end at once is left out", () => {
    const m = OPEN + 30 * M;
    const bars = calm(326.0, 326.6, 31);
    const a = item({ detectedAt: OPEN + 20 * M, status: "EARLY" }); // CE, wrong below 325.80: holds (lows 326.00)
    const held: RadarTrack = { sym: "NATURALGAS", contract: "C", session: sessionDayNumber(m), open: OPEN, next: m, asOf: m - M, state: step(empty, [a], bars, m - M), atr: [[m - M, 0.9]] };
    const f: RadarFeeds = { sym: "NATURALGAS", contract: "C", m1: bars.map((b) => ({ date: new Date(b.t).toISOString(), open: b.o, high: b.h, low: b.l, close: b.c, volume: b.v })), m1At: m + 5_000, c5: [], c5At: m - 18_000, c30: [], news: [], wx: null };
    const sameButTighter = item({ detectedAt: OPEN + 20 * M, status: "DEVELOPING", invalidation: 326.1 }); // the newest low 326.00 is through it
    const brokenAtOnce = item({ detectedAt: m - M, side: "PE", status: "EARLY", triggerPrice: 326.0, price: 326.3, invalidation: 326.5, origin: 326.5, level: L(326.5, "rejected the high") });
    const holds = item({ detectedAt: m - M, side: "PE", status: "EARLY", triggerPrice: 326.0, price: 326.3, invalidation: 327.2, origin: 327.2, level: L(327.2, "rejected the high") });
    const v = { sym: "NATURALGAS", now: m + 7_000, status: "LIVE", price: 326.3, atr5: 0.9, items: [sameButTighter, brokenAtOnce, holds], manual: {}, context: [], catalyst: null, rel: [] } as unknown as RadarView;
    // what a pass with these items would do: end the first (its new level) and the new one broken at once
    const raw = step(held.state, v.items, bars, m);
    expect(raw.list.filter(over).length).toBe(2);
    const pre = previewPass(held, f, v, m + 7_000)!;
    expect(pre.list.filter(over)).toEqual([]);
    expect(pre.list.find((t) => t.id === held.state.list[0].id)).toEqual(held.state.list[0]); // as before this minute
    expect(pre.list.filter((t) => pre.fresh.has(t.id)).map((t) => t.invalidation)).toEqual([327.2]);
  });
  test("only exactly the newest minute: none when caught up, during a rebuild, for another session, contract or market, or when not LIVE", () => {
    const f = feedsAt("CRUDEOIL", T, CRUDE_ALL);
    const v = radarAt(f, T);
    const held = replaySession(f, T - M);
    expect(previewPass(held, f, v, T + 7_000)).not.toBeNull();
    expect(previewPass(replaySession(f, T), f, v, T + 7_000)).toBeNull(); // caught up
    expect(previewPass(replaySession(f, T - 3 * M), f, v, T + 7_000)).toBeNull(); // more than one minute behind = a rebuild
    expect(previewPass(undefined, f, v, T + 7_000)).toBeNull();
    expect(previewPass({ ...held, contract: "other" }, f, v, T + 7_000)).toBeNull();
    expect(previewPass({ ...held, session: held.session - 1 }, f, v, T + 7_000)).toBeNull();
    expect(previewPass(held, f, { ...v, status: "DATA UNAVAILABLE" }, T + 7_000)).toBeNull();
    expect(previewPass(held, f, { ...v, sym: "NATURALGAS" }, T + 7_000)).toBeNull();
    expect(previewPass(held, { ...f, m1At: null }, v, T + 7_000)).toBeNull();
  });
  test("the hook adds the preview while the 5-minute feed does not cover the mark; the paper log's passes and the saved track never see it", () => {
    // the 5-minute copy is from 09:39:42: readyUpTo is 09:39, the live radar has the 09:39-09:40 candle
    const full = feedsAt("CRUDEOIL", T, CRUDE_ALL);
    const f: RadarFeeds = { ...full, c5At: T - 18_000 };
    expect(readyUpTo(f, T + 7_000)).toBe(T - M);
    const tracks = new Map<string, RadarTrack>();
    while (syncTrack(tracks, f, T + 7_000, 1e9).more);
    const tr = tracks.get("CRUDEOIL")!;
    expect(tr.next).toBe(T);
    const pre = previewPass(tr, f, radarAt(f, T + 7_000), T + 7_000)!;
    expect(pre.asOf).toBe(T);
    expect(tr.next).toBe(T); // still waiting: the preview moved nothing
    const v = trackView(tr, f, T + 7_000);
    expect(v.asOf).toBe(T - M);
  });
  test("the panel: preview entries keep their IDs, a new one shows \"ID in a moment\" until the pass; nothing of the kind once caught up", () => {
    const a = item({ detectedAt: OPEN + 20 * M, status: "DEVELOPING" });
    const other = item({ detectedAt: OPEN + 29 * M, side: "PE", status: "EARLY", triggerPrice: 326.0, price: 326.3, invalidation: 327.2, origin: 327.2, level: L(327.2, "rejected the high") });
    const bars = calm(326.0, 326.6, 31);
    const tracked = step(empty, [a], bars, OPEN + 29 * M);
    const pv = step(tracked, [a, other], bars, OPEN + 30 * M);
    const fresh = new Set(pv.list.filter((t) => !tracked.list.some((x) => x.id === t.id)).map((t) => t.id));
    expect(fresh.size).toBe(1);
    const view = { sym: "NATURALGAS", now: OPEN + 30 * M + 7_000, status: "LIVE", price: 326.3, atr5: 0.9, items: [a, other], manual: {}, context: [], catalyst: null, rel: [] } as unknown as RadarView;
    const html = renderToStaticMarkup(createElement(RadarPanel, { v: view, tracked: { list: tracked.list, asOf: OPEN + 29 * M, building: null, preview: { list: pv.list, asOf: OPEN + 30 * M, fresh } }, expanded: true }));
    expect(html).toContain(tracked.list[0].id);
    expect(html).not.toContain([...fresh][0]);
    expect(html.match(/ID in a moment/g)?.length).toBe(1); // the preview row only; early setups are no longer headline cards
    expect(html).toContain("1 new in the newest minute, shown without an ID");
    expect(html).toContain("0 confirmed · 1 developing · 1 early");
    const html2 = renderToStaticMarkup(createElement(RadarPanel, { v: view, tracked: { list: pv.list, asOf: OPEN + 30 * M, building: null }, expanded: true }));
    expect(html2).not.toContain("ID in a moment");
    expect(html2).not.toContain("new in the newest minute");
    expect(html2).toContain([...fresh][0]);
    expect(html2).toContain("0 confirmed · 1 developing · 1 early");
  });
});

describe("kept on this device only", () => {
  test("the radar modules never touch storage or the network; the page keeps its data only in the device store; nothing places orders", () => {
    const noNet = /fetch\(|XMLHttpRequest|sendBeacon|WebSocket|EventSource|placeOrder/;
    // code only: comments may name what is avoided
    const code = (f: string) => readFileSync(join(__dirname, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
    for (const f of ["../utils/aiBestRadar/replay.ts", "../utils/aiBestRadar/lifecycle.ts", "../utils/aiBestRadar/paper.ts"]) {
      const src = code(f);
      expect(src, f).not.toMatch(/localStorage|sessionStorage|indexedDB/);
      expect(src, f).not.toMatch(noNet);
    }
    for (const f of ["../hooks/aiBest/useRadarLifecycle.ts", "../hooks/aiBest/usePaperLog.ts", "../store/aiBestPaperStore.ts"]) {
      const src = code(f);
      expect(src, f).not.toMatch(/localStorage|sessionStorage|indexedDB|zustand\/middleware/); // never the app's shared localStorage
      expect(src, f).not.toMatch(noNet);
    }
    const kv = code("../utils/deviceKv.ts");
    expect(kv).not.toMatch(/localStorage|sessionStorage/);
    expect(kv).not.toMatch(noNet);
  });
});

// (type-only use, keeps the import list honest)
export type _T = TrackedOpp;
