// AI-BEST weather intelligence for Natural Gas: what the latest forecast runs ADD or REMOVE in US gas demand, not
// whether it is cold. The server stores a snapshot of each model's 15-day forecast (GFS and ECMWF IFS, from
// Open-Meteo) every few hours, as gas-weighted heating and cooling degree days for a basket of big gas-consuming
// US cities (an approximation of where demand is, not an official index). Here: the 5 / 7 / 10 / 14-day totals, their
// change against the snapshot ~24 hours earlier and the previous one, for the same calendar days, model agreement,
// and the demand direction. One model alone is never confirmation.

import type { Catalyst } from "./impulse";

export type WxModel = "gfs" | "ecmwf";
export const WX_NAME: Record<WxModel, string> = { gfs: "NOAA GFS", ecmwf: "ECMWF IFS" };
export interface WxDay {
  date: string;
  hdd: number;
  cdd: number;
}
export interface WxSnapshot {
  /** When the server fetched it (the newest run the source served then). */
  at: number;
  models: Partial<Record<WxModel, WxDay[]>>;
  /** Model run (initialisation) time when the source reports it; null = not reported. */
  runs?: Partial<Record<WxModel, number | null>>;
}
export interface BestWxPayload {
  snapshots: WxSnapshot[];
  basket: string;
  source: string;
  error?: string;
}
export interface WxHorizon {
  days: number;
  hdd: number;
  cdd: number;
  /** Change in HDD + CDD for the same calendar days: vs ~24 h earlier, and vs the previous snapshot. */
  d24: number | null;
  dPrev: number | null;
}
export interface WxView {
  latestAt: number | null;
  dayAgoAt: number | null;
  prevAt: number | null;
  models: { model: WxModel; name: string; run: number | null; horizons: WxHorizon[] }[];
  /** Mean 14-day demand change across models vs ~24 h earlier (degree days); direction only when both models agree. */
  demand14: number | null;
  agree: boolean | null;
  dir: 1 | -1 | 0;
  strength: number;
  summary: string;
  notes: string[];
}

const HORIZONS = [5, 7, 10, 14];
const DAY_MS = 86_400_000;
const r1 = (n: number) => Math.round(n * 10) / 10;

function sumOver(days: WxDay[] | undefined, dates: string[]): { hdd: number; cdd: number } | null {
  if (!days) return null;
  const by = new Map(days.map((d) => [d.date, d]));
  if (!dates.every((d) => by.has(d))) return null;
  return dates.reduce((a, d) => ({ hdd: a.hdd + by.get(d)!.hdd, cdd: a.cdd + by.get(d)!.cdd }), { hdd: 0, cdd: 0 });
}

/** Demand change (HDD + CDD) between two runs over the days of the window BOTH cover (an older run ends a day
 *  sooner); null when fewer than all but two of the window's days overlap. */
function revision(now: WxDay[] | undefined, old: WxDay[] | undefined, dates: string[]): number | null {
  if (!now || !old) return null;
  const have = new Set(old.map((d) => d.date));
  const both = dates.filter((d) => have.has(d));
  if (both.length < dates.length - 2) return null;
  const a = sumOver(now, both);
  const b = sumOver(old, both);
  return a && b ? r1(a.hdd + a.cdd - b.hdd - b.cdd) : null;
}

export function weatherView(p: BestWxPayload | null | undefined): WxView {
  const snaps = [...(p?.snapshots ?? [])].sort((a, b) => a.at - b.at);
  const latest = snaps[snaps.length - 1];
  const empty: WxView = { latestAt: null, dayAgoAt: null, prevAt: null, models: [], demand14: null, agree: null, dir: 0, strength: 0, summary: p?.error ? `Weather models unavailable: ${p.error}` : "No weather-model snapshot yet — DATA UNAVAILABLE.", notes: [] };
  if (!latest) return empty;
  const prev = snaps.length > 1 ? snaps[snaps.length - 2] : null;
  // The snapshot closest to 24 h before the latest (12 to 36 h older).
  const dayAgo =
    snaps
      .filter((s) => latest.at - s.at >= 12 * 3600_000 && latest.at - s.at <= 36 * 3600_000)
      .sort((a, b) => Math.abs(latest.at - a.at - 24 * 3600_000) - Math.abs(latest.at - b.at - 24 * 3600_000))[0] ?? null;
  // "Today" is the first day of the latest run as the source dated it; the horizons are the days after it.
  const firstDate = (latest.models.gfs ?? latest.models.ecmwf ?? [])[0]?.date;
  const day0 = firstDate ? Date.parse(`${firstDate}T00:00:00Z`) : Math.floor(latest.at / DAY_MS) * DAY_MS;
  const datesFor = (h: number) => Array.from({ length: h }, (_, i) => new Date(day0 + (i + 1) * DAY_MS).toISOString().slice(0, 10));
  const models = (Object.keys(WX_NAME) as WxModel[])
    .filter((m) => latest.models[m]?.length)
    .map((m) => ({
      model: m,
      name: WX_NAME[m],
      run: latest.runs?.[m] ?? null,
      horizons: HORIZONS.map((h) => {
        const dates = datesFor(h);
        const now = sumOver(latest.models[m], dates);
        return { days: h, hdd: now ? r1(now.hdd) : NaN, cdd: now ? r1(now.cdd) : NaN, d24: dayAgo ? revision(latest.models[m], dayAgo.models[m], dates) : null, dPrev: prev ? revision(latest.models[m], prev.models[m], dates) : null };
      }),
    }));
  const d14 = models.map((m) => m.horizons.find((h) => h.days === 14)?.d24 ?? null).filter((x): x is number => x !== null);
  const notes: string[] = [];
  if (models.length < 2) notes.push("Only one weather model available — one model is never confirmation.");
  if (!dayAgo) notes.push("No snapshot from ~24 hours earlier yet: revisions start once the server has a day of history.");
  // Agreement is only judged when both models moved at least 2 degree days; smaller changes are noise.
  const agree = d14.length === 2 && Math.abs(d14[0]) >= 2 && Math.abs(d14[1]) >= 2 ? Math.sign(d14[0]) === Math.sign(d14[1]) : null;
  if (d14.length === 2 && agree === false) notes.push(`Models disagree: GFS ${d14[0] > 0 ? "+" : ""}${d14[0]} vs ECMWF ${d14[1] > 0 ? "+" : ""}${d14[1]} degree days over 14 days.`);
  const demand14 = d14.length ? r1(d14.reduce((a, b) => a + b, 0) / d14.length) : null;
  const dir: 1 | -1 | 0 = agree && demand14 !== null ? (demand14 > 0 ? 1 : -1) : 0;
  const strength = dir === 0 || demand14 === null ? 0 : Math.min(1, Math.abs(demand14) / 15);
  const summary =
    demand14 === null
      ? "Waiting for a second day of model runs to measure the revision."
      : dir === 0
        ? `14-day demand revision ${demand14 > 0 ? "+" : ""}${demand14} degree days — models do not agree strongly enough to call it.`
        : `${dir === 1 ? "Colder / more demand" : "Warmer / less demand"}: ${demand14 > 0 ? "+" : ""}${demand14} gas-weighted degree days over 14 days vs a day earlier, and both models agree — ${dir === 1 ? "bullish" : "bearish"} for Natural Gas if price confirms.`;
  return { latestAt: latest.at, dayAgoAt: dayAgo?.at ?? null, prevAt: prev?.at ?? null, models, demand14, agree, dir, strength, summary, notes };
}

/** A weather catalyst: an agreed revision of meaningful size, first seen in the last 6 hours. */
export function weatherCatalyst(v: WxView, now: number): Catalyst | null {
  if (v.dir === 0 || v.strength < 0.3 || v.latestAt === null || now - v.latestAt > 6 * 3600_000) return null;
  return { at: v.latestAt, dir: v.dir, label: `${v.dir === 1 ? "colder" : "warmer"} forecast revision (${v.demand14! > 0 ? "+" : ""}${v.demand14} DD, GFS and ECMWF agree)`, strength: Math.round(v.strength * 100) };
}
