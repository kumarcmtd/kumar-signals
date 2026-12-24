// STRUCTURE ENGINE -- market structure & early reversals, OBSERVATION ONLY. A separate module beside the
// Opportunity Radar (which it does not change). Six detectors (reversal.ts, breaks.ts, failed.ts) on graded zones
// (grade.ts) with early warnings (early.ts), on all six timeframes, scored 0-100 (score.ts). It shows bullish
// and bearish structure as it forms -- WATCH, then CONFIRMED structure -- plus the strong support and
// resistance levels. It NEVER makes a CALL or PUT signal: there is no approval path and no option pricing here,
// it never reads strategy/validated.ts, and it never records, pushes or calls. Its 10-year audit found it NOT
// VALIDATED (structureFacts.ts). Finished candles only; a stale feed pauses it. The page and the audit
// (scripts/audit/structureAudit.ts) use this same code.

import type { Candle } from "../../types";
import { finishedBars } from "../strategy/live";
import { makeSeries, trendAt, type Series } from "../radar/series";
import { zonesAt, type Zone } from "../radar/zones";
import { mtfFor, RADAR_STALE_MIN, RADAR_TFS, type Mtf } from "../radar/opportunityRadar";
import { gradeAll, type ZoneGrade } from "./grade";
import { warningsAt, type Warning } from "./early";
import { reversal } from "./reversal";
import { breakSetup } from "./breaks";
import { failedBreak } from "./failed";
import { scoreOf, type Score } from "./score";
import type { Setup } from "./kit";
import { cellEvidence, type CellEvidence } from "./structureFacts";

export type Sym = "CRUDEOIL" | "NATURALGAS";
/** WATCH = the WATCH, EARLY and EXTENDED stages; CONFIRMED = a confirmed structure. Neither is a trade signal. */
export type Category = "WATCH" | "CONFIRMED";
const MIN_BARS = 60;

export interface StructItem extends Setup {
  sym: Sym;
  category: Category;
  score: Score;
  mtf: Mtf;
  higher: { tf: number; trend: string }[];
  conflict: string | null;
  nearestSupport: number | null;
  nearestResistance: number | null;
  ageBars: number;
  /** Early warnings on its own timeframe pointing its way. */
  warnings: string[];
  evidence: CellEvidence;
}
export interface StructRow {
  tf: number;
  trend: "up" | "down" | "range" | "unknown";
  strong: number;
  moderate: number;
  weak: number;
  bars: number;
}
/** A STRONG support (below price) or resistance (above price) zone, from the timeframe it was found on. */
export interface KeyLevel {
  lower: number;
  upper: number;
  tf: number;
  tests: number;
  distAtr: number;
}
export interface StructView {
  sym: Sym;
  contract: string | null;
  asOf: number | null;
  price: number | null;
  stale: boolean;
  note: string | null;
  /** The best readings overall (one per structure), and every reading. */
  items: StructItem[];
  all: StructItem[];
  /** One per structure, per direction: rallies from support / reversals from resistance first. */
  bullish: StructItem[];
  bearish: StructItem[];
  /** STRONG zones around the latest price, across the six timeframes: below it, above it, and any it is inside. */
  levels: { supports: KeyLevel[]; resistances: KeyLevel[]; inside: KeyLevel[] };
  warnings: (Warning & { tf: number })[];
  rows: StructRow[];
}

export interface SeriesScan {
  zones: Zone[];
  grades: Map<string, ZoneGrade>;
  warns: Warning[];
  setups: Setup[];
}

/** Zones, grades, early warnings and setups of one series at bar t (the single implementation every caller uses). */
export function scanStructure(s: Series, t: number): SeriesScan {
  const a = s.atr[t];
  if (!(a > 0) || t < 30) return { zones: [], grades: new Map(), warns: [], setups: [] };
  const zones = zonesAt(s.bars, s.r, s.piv, a, t);
  const grades = gradeAll(s, t, zones);
  const warns = warningsAt(s, t, zones, grades);
  const setups = [reversal(s, t, zones, grades, warns, 1), reversal(s, t, zones, grades, warns, -1), breakSetup(s, t, zones, grades, 1), breakSetup(s, t, zones, grades, -1), failedBreak(s, t, zones, grades, 1), failedBreak(s, t, zones, grades, -1)];
  return { zones, grades, warns, setups: setups.filter((x): x is Setup => x !== null) };
}

const STAGE_RANK = { CANDIDATE: 4, EARLY: 3, WATCH: 2, EXTENDED: 1 } as const;
const TREND_WORD: Record<string, string> = { up: "up", down: "down", range: "sideways", unknown: "unknown" };

/** The conflict with higher timeframes, said plainly (shown, never used to hide a setup). */
export function conflictOf(dir: 1 | -1, higher: { tf: number; trend: string }[]): string | null {
  const against = higher.filter((h) => h.trend === (dir === 1 ? "down" : "up"));
  if (!against.length) return null;
  const tfs = against.map((h) => (h.tf >= 60 ? `${h.tf / 60}h` : `${h.tf}m`)).join(", ");
  return `${against.length === higher.length ? "Counter-trend" : "Partly counter-trend"}: ${tfs} ${against.length > 1 ? "trend" : "trends"} ${dir === 1 ? "down" : "up"} — the bigger trend points the other way.`;
}

/** Nearest first, overlapping zones from several timeframes kept once (the higher timeframe's). */
function nearest(levels: KeyLevel[], below: boolean): KeyLevel[] {
  const sorted = [...levels].sort((p, q) => (below ? q.upper - p.upper : p.lower - q.lower) || q.tf - p.tf);
  const kept: KeyLevel[] = [];
  for (const z of sorted) {
    const same = kept.findIndex((k) => k.lower <= z.upper && z.lower <= k.upper);
    if (same < 0) kept.push(z);
    else if (z.tf > kept[same].tf) kept[same] = z;
  }
  return kept.slice(0, 2);
}

export interface StructInput {
  sym: Sym;
  now: number;
  c5: Candle[];
  c30?: Candle[];
  contract?: string | null;
  marketOpen: boolean;
}

export function structureEngine(input: StructInput): StructView {
  const done5 = input.c5.filter((c) => Date.parse(c.date) + 5 * 60_000 <= input.now);
  const last = done5[done5.length - 1];
  const asOf = last ? Date.parse(last.date) + 5 * 60_000 : null;
  const base = { sym: input.sym, contract: input.contract ?? null, asOf, price: last ? last.close : null };
  const empty = { items: [], all: [], bullish: [], bearish: [], levels: { supports: [], resistances: [], inside: [] }, warnings: [] };
  if (!last) return { ...base, ...empty, stale: true, note: "No MCX candles yet — DATA UNAVAILABLE.", rows: [] };
  const stale = input.marketOpen && input.now - asOf! > RADAR_STALE_MIN * 60_000;
  const trends: Record<number, string> = {};
  const scans: { s: Series; t: number; scan: SeriesScan }[] = [];
  const rows: StructRow[] = [];
  for (const tf of RADAR_TFS) {
    const bars = finishedBars(input.c5, input.c30, tf, input.now).filter((b) => b.t + tf * 60_000 <= input.now);
    if (bars.length < MIN_BARS) {
      rows.push({ tf, trend: "unknown", strong: 0, moderate: 0, weak: 0, bars: bars.length });
      continue;
    }
    const s = makeSeries(bars, tf);
    const t = bars.length - 1;
    const scan = scanStructure(s, t);
    trends[tf] = trendAt(s, t);
    const gs = [...scan.grades.values()];
    rows.push({ tf, trend: trendAt(s, t), strong: gs.filter((g) => g.grade === "STRONG").length, moderate: gs.filter((g) => g.grade === "MODERATE").length, weak: gs.filter((g) => g.grade === "WEAK").length, bars: bars.length });
    scans.push({ s, t, scan });
  }
  const all: StructItem[] = [];
  const warnings: (Warning & { tf: number })[] = [];
  // Levels are placed against the LATEST price (the last finished 5-minute close), not each timeframe's own
  // last close -- a 4-hour candle can be hours old.
  const px = last.close;
  const strong: { below: KeyLevel[]; above: KeyLevel[]; inside: KeyLevel[] } = { below: [], above: [], inside: [] };
  for (const { s, t, scan } of scans) {
    const a = s.atr[t];
    const below = scan.zones.filter((z) => z.upper < px).sort((x, y) => y.upper - x.upper)[0];
    const above = scan.zones.filter((z) => z.lower > px).sort((x, y) => x.lower - y.lower)[0];
    for (const z of scan.zones) {
      if (scan.grades.get(z.id)?.grade !== "STRONG") continue;
      const dist = z.upper < px ? px - z.upper : z.lower > px ? z.lower - px : 0;
      const lv = { lower: Math.round(z.lower * 100) / 100, upper: Math.round(z.upper * 100) / 100, tf: s.tf, tests: z.tests, distAtr: a > 0 ? Math.round((dist / a) * 100) / 100 : 0 };
      (z.upper < px ? strong.below : z.lower > px ? strong.above : strong.inside).push(lv);
    }
    for (const w of scan.warns) if (w.idx >= t - 1) warnings.push({ ...w, tf: s.tf });
    for (const x of scan.setups) {
      const mtf = mtfFor(x.dir, s.tf, trends);
      const higher = [30, 60, 240].filter((h) => h > s.tf).map((h) => ({ tf: h, trend: TREND_WORD[trends[h] ?? "unknown"] }));
      all.push({ ...x, sym: input.sym, category: x.stage === "CANDIDATE" ? "CONFIRMED" : "WATCH", score: scoreOf(s, t, x, mtf, scan.warns), mtf, higher, conflict: conflictOf(x.dir, higher), nearestSupport: below ? Math.round(below.upper * 100) / 100 : null, nearestResistance: above ? Math.round(above.lower * 100) / 100 : null, ageBars: t - x.idx, warnings: scan.warns.filter((w) => w.dir === x.dir).map((w) => w.kind), evidence: cellEvidence(`${x.family}|${input.sym}|${s.tf}`) });
    }
  }
  // One card per structure: same direction and overlapping zones across timeframes keep the most advanced,
  // best-scored reading (the higher timeframe on a tie).
  const sorted = [...all].sort((p, q) => STAGE_RANK[q.stage] - STAGE_RANK[p.stage] || q.score.total - p.score.total || q.tf - p.tf);
  const kept: StructItem[] = [];
  for (const x of sorted) {
    const pad = 0.25 * x.atr;
    if (kept.some((k) => k.dir === x.dir && k.zone.lower - pad <= x.zone.upper && x.zone.lower - pad <= k.zone.upper)) continue;
    kept.push(x);
  }
  // Per direction: rallies from support (reversals from resistance) first at the same stage, as the trader asked.
  const side = (d: 1 | -1, lead: string) => kept.filter((x) => x.dir === d).sort((p, q) => STAGE_RANK[q.stage] - STAGE_RANK[p.stage] || Number(q.family === lead) - Number(p.family === lead) || q.score.total - p.score.total).slice(0, 3);
  const seen = new Set<string>();
  const warnTop = warnings.sort((p, q) => q.tf - p.tf).filter((w) => (seen.has(`${w.kind}|${w.dir}`) ? false : (seen.add(`${w.kind}|${w.dir}`), true))).slice(0, 4);
  const levels = { supports: nearest(strong.below, true), resistances: nearest(strong.above, false), inside: nearest(strong.inside, true) };
  if (stale) return { ...base, ...empty, stale, note: `Live data is ${Math.round((input.now - asOf!) / 60_000)} min old — paused until fresh candles arrive.`, rows };
  return { ...base, stale, note: null, items: kept.slice(0, 4), all, bullish: side(1, "supportReversal"), bearish: side(-1, "resistanceReversal"), levels, warnings: warnTop, rows };
}
