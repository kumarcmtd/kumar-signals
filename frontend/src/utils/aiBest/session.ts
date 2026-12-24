// AI-BEST session clock, IST. MCX opens 9:00 and closes 23:30 while the US is on daylight time, else 23:55 (from
// the app's MCX calendar; exchange holidays are not in it -- a holiday shows as no fresh candles, which blocks).
// The busy windows of the day (open, Europe, US data, NYMEX, EIA reports) come from the app's session clock; the
// weather-model release times for Natural Gas are approximate public schedules. The EIA report is a scheduled
// catalyst with no direction until price shows one: no new entry in the 5 minutes before it.

import { mcxSessionAt } from "../mcxSession";
import { WINDOWS } from "../sessionClock";
import type { Catalyst } from "./impulse";
import { BEST, type BestSym } from "./kit";

export interface BestWindow {
  label: string;
  why: string;
  startMin: number;
  minutes: number;
  now: boolean;
}
export interface BestSession {
  open: boolean;
  date: string;
  minutes: number;
  minutesToClose: number | null;
  closeLabel: string;
  windows: BestWindow[];
  active: string | null;
  lastEntryPassed: boolean;
  eiaAt: number | null;
  eiaBlock: boolean;
}

/** Approximate arrival of the main weather-model runs in IST (GFS every 6 h, ECMWF twice a day). */
const WX_WINDOWS = [
  { label: "GFS 00z run arriving", startMin: 9 * 60 + 15, minutes: 75 },
  { label: "ECMWF 00z run arriving", startMin: 11 * 60 + 30, minutes: 75 },
  { label: "GFS 06z run arriving", startMin: 15 * 60, minutes: 75 },
  { label: "GFS 12z run arriving", startMin: 21 * 60, minutes: 75 },
  { label: "ECMWF 12z run arriving", startMin: 23 * 60 + 15, minutes: 40 },
];
const hm = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

export function bestSession(sym: BestSym, now: number): BestSession {
  const s = mcxSessionAt(now);
  const dayStart = Date.parse(`${s.date}T00:00:00+05:30`);
  const windows: BestWindow[] = [];
  let eiaAt: number | null = null;
  for (const w of WINDOWS) {
    if (!w.markets.includes(sym)) continue;
    const start = w.startFor(s.date);
    if (start === null) continue;
    if (w.id.startsWith("eia_")) eiaAt = dayStart + start * 60_000;
    windows.push({ label: `${w.label} · ${hm(start)}`, why: w.why, startMin: start, minutes: w.minutes, now: s.minutes >= start && s.minutes < start + w.minutes });
  }
  if (sym === "NATURALGAS")
    for (const w of WX_WINDOWS) windows.push({ label: `${w.label} · ~${hm(w.startMin)}`, why: "New forecast run: degree-day revisions can move gas (approximate time).", startMin: w.startMin, minutes: w.minutes, now: s.minutes >= w.startMin && s.minutes < w.startMin + w.minutes });
  windows.sort((a, b) => a.startMin - b.startMin);
  const toClose = s.isOpen ? s.closeMin - s.minutes : null;
  return {
    open: s.isOpen,
    date: s.date,
    minutes: s.minutes,
    minutesToClose: toClose,
    closeLabel: s.closeLabel,
    windows,
    active: windows.find((w) => w.now)?.label ?? null,
    lastEntryPassed: toClose !== null && toClose <= BEST.lastEntryMin,
    eiaAt,
    eiaBlock: eiaAt !== null && now >= eiaAt - 5 * 60_000 && now < eiaAt,
  };
}

/** The EIA report as a catalyst for the 30 minutes after its release (direction 0: price decides). */
export function eiaCatalyst(sym: BestSym, sess: BestSession, now: number): Catalyst | null {
  if (sess.eiaAt === null || now < sess.eiaAt || now - sess.eiaAt > BEST.catalystMin * 60_000) return null;
  return { at: sess.eiaAt, dir: 0, label: sym === "CRUDEOIL" ? "EIA crude inventory report" : "EIA gas storage report", strength: 70 };
}
