// Colours, names and number formats shared by the Ai Happy cards.

export type HappySym = "CRUDEOIL" | "NATURALGAS";

export const MARKET: Record<HappySym, { name: string; emoji: string; chip: string }> = {
  CRUDEOIL: { name: "Crude Oil", emoji: "🛢️", chip: "linear-gradient(135deg,#C2410C,#F59E0B)" },
  NATURALGAS: { name: "Natural Gas", emoji: "🔥", chip: "linear-gradient(135deg,#1D4ED8,#06B6D4)" },
};

export const LOT: Record<HappySym, number> = { CRUDEOIL: 100, NATURALGAS: 1250 };

export const inr = (n: number, d = 2) => `₹${n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d })}`;
export const signedRs = (n: number) => `${n >= 0 ? "+" : "−"}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`;

/** "in 45 min", "in 3 h 10 min", "in 2 d 5 h". */
export function countdown(min: number): string {
  if (min < 60) return `in ${Math.max(0, min)} min`;
  if (min < 24 * 60) return `in ${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ""}`;
  return `in ${Math.floor(min / 1440)} d ${Math.floor((min % 1440) / 60)} h`;
}

/** "Wed 23 Dec" in IST. */
export const istDate = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
