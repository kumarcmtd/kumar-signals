// AI-BEST Radar colours: one look per headline and per stage (literal class names so Tailwind keeps them).

import type { RadarHeadline, RadarStatus } from "../../utils/aiBestRadar/kit";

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

export const STATUS_LOOK: Record<RadarStatus, string> = {
  EARLY: "bg-sky-100 text-sky-800",
  DEVELOPING: "bg-amber-100 text-amber-800",
  CONFIRMED: "bg-emerald-600 text-white",
  EXTENDED: "bg-slate-200 text-slate-600",
};

export const STATUS_HELP: Record<RadarStatus, string> = {
  EARLY: "first sign — price at the level / compressing",
  DEVELOPING: "trigger fired, confirming evidence still missing",
  CONFIRMED: "trigger and evidence on finished candles",
  EXTENDED: "already ran — do not chase",
};
