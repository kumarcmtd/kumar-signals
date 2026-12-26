// AI-BEST Radar colours: one look per headline and per stage (literal class names so Tailwind keeps them).

import type { RadarHeadline, RadarLife } from "../../utils/aiBestRadar/kit";

export const HEADLINE_LOOK: Record<RadarHeadline, string> = {
  "STRONG BULLISH OPPORTUNITY": "bg-gradient-to-r from-emerald-500 via-green-500 to-teal-500 text-white",
  "STRONG BEARISH OPPORTUNITY": "bg-gradient-to-r from-rose-500 via-red-500 to-pink-500 text-white",
  "BULLISH OPPORTUNITY": "bg-gradient-to-r from-emerald-400 to-teal-400 text-white",
  "BEARISH OPPORTUNITY": "bg-gradient-to-r from-rose-400 to-pink-400 text-white",
  "EARLY BULLISH SETUP": "bg-gradient-to-r from-lime-200 to-emerald-200 text-emerald-900",
  "EARLY BEARISH SETUP": "bg-gradient-to-r from-orange-200 to-rose-200 text-rose-900",
  "BREAKOUT FORMING": "bg-gradient-to-r from-teal-200 to-cyan-200 text-teal-900",
  "BREAKDOWN FORMING": "bg-gradient-to-r from-orange-200 to-amber-200 text-orange-900",
  "MOMENTUM EXPANSION": "bg-gradient-to-r from-violet-400 to-fuchsia-400 text-white",
  "POSSIBLE REVERSAL": "bg-gradient-to-r from-amber-200 to-yellow-200 text-amber-900",
  "EXTENDED — DO NOT CHASE": "bg-slate-300 text-slate-700",
};

export const STATUS_LOOK: Record<RadarLife, string> = {
  EARLY: "bg-sky-100 text-sky-800",
  DEVELOPING: "bg-amber-100 text-amber-800",
  CONFIRMED: "bg-emerald-600 text-white",
  EXTENDED: "bg-slate-200 text-slate-600",
  INVALIDATED: "bg-rose-100 text-rose-700 line-through",
  COMPLETED: "bg-teal-100 text-teal-800",
};

export const STATUS_HELP: Record<RadarLife, string> = {
  EARLY: "first sign — price at the level / compressing",
  DEVELOPING: "trigger fired, confirming evidence still missing",
  CONFIRMED: "trigger and evidence on finished candles",
  EXTENDED: "already ran — do not chase",
  INVALIDATED: "price traded through its invalidation level",
  COMPLETED: "T2 (+2 five-minute ATRs) reached after confirmation",
};

export const PHASE_LOOK: Record<string, string> = {
  "EARLY REVERSAL": "bg-amber-50 text-amber-800 ring-1 ring-amber-200",
  "CONFIRMED REVERSAL": "bg-emerald-50 text-emerald-800 ring-1 ring-emerald-200",
  "TREND CONTINUATION": "bg-indigo-50 text-indigo-800 ring-1 ring-indigo-200",
  BREAKOUT: "bg-teal-50 text-teal-800 ring-1 ring-teal-200",
  "MOMENTUM BURST": "bg-fuchsia-50 text-fuchsia-800 ring-1 ring-fuchsia-200",
  "CATALYST REACTION": "bg-orange-50 text-orange-800 ring-1 ring-orange-200",
};
