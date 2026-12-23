// Colours and small formatters for the Opportunity Radar cards (RadarCard.tsx, RadarBox.tsx, RadarMissed.tsx).

import type { RadarItem } from "../../utils/radar/opportunityRadar";

export const LOOK = {
  green: { bg: "linear-gradient(135deg,#ECFDF5,#D1FAE5)", ink: "#065F46", chip: "#059669" },
  red: { bg: "linear-gradient(135deg,#FFF1F2,#FFE4E6)", ink: "#9F1239", chip: "#E11D48" },
  amber: { bg: "linear-gradient(135deg,#FFFBEB,#FEF3C7)", ink: "#92400E", chip: "#D97706" },
  blue: { bg: "linear-gradient(135deg,#EFF6FF,#DBEAFE)", ink: "#1E40AF", chip: "#2563EB" },
  purple: { bg: "linear-gradient(135deg,#F5F3FF,#EDE9FE)", ink: "#5B21B6", chip: "#7C3AED" },
  grey: { bg: "linear-gradient(135deg,#F8FAFC,#F1F5F9)", ink: "#334155", chip: "#64748B" },
} as const;

export function colourOf(x: Pick<RadarItem, "stage" | "state" | "family" | "bias">): keyof typeof LOOK {
  if (x.stage === "extended" || x.state === "INVALIDATED") return "grey";
  if (x.stage === "retest") return "blue";
  if (x.stage === "watch") return "amber";
  if (x.family === "momentum") return "purple";
  return x.bias === "PE" ? "red" : "green";
}

export const tfLabel = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
export const istTime = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Kolkata" });
