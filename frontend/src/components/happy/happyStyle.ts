// Colours, names and number formats shared by the Ai Happy cards.

import type { HappyDecision } from "../../utils/happy/decide";

export type HappySym = "CRUDEOIL" | "NATURALGAS";

export const MARKET: Record<HappySym, { name: string; emoji: string; chip: string }> = {
  CRUDEOIL: { name: "Crude Oil", emoji: "🛢️", chip: "linear-gradient(135deg,#C2410C,#F59E0B)" },
  NATURALGAS: { name: "Natural Gas", emoji: "🔥", chip: "linear-gradient(135deg,#1D4ED8,#06B6D4)" },
};

export const LOT: Record<HappySym, number> = { CRUDEOIL: 100, NATURALGAS: 1250 };

export const inr = (n: number, d = 2) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const signedRs = (n: number) => `${n >= 0 ? "+" : "−"}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;

export interface Look {
  bg: string;
  ink: string;
  /** A see-through panel on the card. */
  soft: string;
  emoji: string;
  glow?: string;
}

/** How a card looks for each answer: green CE, red PE, warm yellow WAIT, night CLOSED. */
export function lookFor(d: HappyDecision): Look {
  const ce = d.side === "CE";
  switch (d.fresh ? "BUY" : d.action) {
    case "BUY":
      return ce
        ? { bg: "linear-gradient(135deg,#047857 0%,#10B981 55%,#84CC16 100%)", ink: "#FFFFFF", soft: "rgba(255,255,255,.2)", emoji: "😄", glow: "0 0 0 3px #A7F3D0, 0 12px 28px -12px #059669" }
        : { bg: "linear-gradient(135deg,#BE123C 0%,#F43F5E 55%,#FB923C 100%)", ink: "#FFFFFF", soft: "rgba(255,255,255,.2)", emoji: "😄", glow: "0 0 0 3px #FECDD3, 0 12px 28px -12px #E11D48" };
    case "RUNNING":
      return ce
        ? { bg: "linear-gradient(135deg,#4338CA 0%,#7C3AED 50%,#059669 100%)", ink: "#FFFFFF", soft: "rgba(255,255,255,.18)", emoji: "🤩" }
        : { bg: "linear-gradient(135deg,#4338CA 0%,#7C3AED 50%,#E11D48 100%)", ink: "#FFFFFF", soft: "rgba(255,255,255,.18)", emoji: "🤩" };
    case "CLOSED":
      return { bg: "linear-gradient(135deg,#1E1B4B 0%,#312E81 60%,#5B21B6 100%)", ink: "#FFFFFF", soft: "rgba(255,255,255,.14)", emoji: "😴" };
    case "DONE":
      return { bg: "linear-gradient(135deg,#334155 0%,#64748B 100%)", ink: "#FFFFFF", soft: "rgba(255,255,255,.16)", emoji: "🙏" };
    default:
      return { bg: "linear-gradient(135deg,#FEF9C3 0%,#FDE68A 55%,#FBCFE8 100%)", ink: "#78350F", soft: "rgba(255,255,255,.55)", emoji: d.title.startsWith("GET READY") ? "👀" : "🙂" };
  }
}

/** "in 45 min", "in 3 h 10 min", "in 2 d 5 h". */
export function countdown(min: number): string {
  if (min < 60) return `in ${Math.max(0, min)} min`;
  if (min < 24 * 60) return `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
  return `in ${Math.floor(min / 1440)} d ${Math.floor((min % 1440) / 60)} h`;
}

/** "Wed 23 Dec" in IST. */
export const istDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
