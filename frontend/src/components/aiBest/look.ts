// AI-BEST display helpers: rupees, prices, clock times (IST), colours per verdict and side.

import type { Verdict } from "../../utils/aiBest/engine";
import type { BestSym } from "../../utils/aiBest/kit";

export const MARKET_NAME: Record<BestSym, string> = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" };
export const rs = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : `₹${Math.round(n).toLocaleString("en-IN")}`);
export const px = (n: number | null | undefined, d = 2) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d }));
export const pct = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : `${n > 0 ? "+" : ""}${n.toFixed(2)}%`);
export const clock = (ms: number | null | undefined) => (ms === null || ms === undefined || !Number.isFinite(ms) ? "—" : new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }));
export const dayClock = (ms: number) => new Date(ms).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
/** Weekday, date and time in IST (e.g. "Thu, 24 Dec, 11:45 pm") -- for a time that may belong to another day. */
export const dayTime = (ms: number) => new Date(ms).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
export const ago = (now: number, t: number | null | undefined) => (t === null || t === undefined ? "—" : `${Math.max(0, Math.round((now - t) / 60_000))} min ago`);

export const VERDICT_LOOK: Record<Verdict, { bg: string; ring: string; text: string; label: string }> = {
  TRIGGERED: { bg: "bg-emerald-600", ring: "ring-emerald-300", text: "text-white", label: "TRIGGERED" },
  WATCH: { bg: "bg-amber-400", ring: "ring-amber-200", text: "text-amber-950", label: "WATCH" },
  "NO TRADE": { bg: "bg-slate-600", ring: "ring-slate-300", text: "text-white", label: "NO TRADE" },
  CLOSED: { bg: "bg-slate-400", ring: "ring-slate-200", text: "text-white", label: "MCX CLOSED" },
};
/** The headline as shown: a market whose rule failed the backtest gets a PAPER signal, never "BUY". */
export const shownHeadline = (headline: string, validated: boolean) => (validated ? headline : headline.replace(/^BUY /, "PAPER SIGNAL (not validated) — "));
export const sideLook = (side: "CE" | "PE") => (side === "CE" ? "bg-emerald-100 text-emerald-800" : "bg-rose-100 text-rose-800");
export const checkIcon = (ok: boolean | null) => (ok === true ? "✅" : ok === false ? "❌" : "⚪");
