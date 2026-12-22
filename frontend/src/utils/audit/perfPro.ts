// The performance dashboard's extra views on the same recorded calls the
// audit scores (performance.ts): profit factor, expectancy, the equity curve
// and its drawdown, and results by IST hour, day, week and month. Actual
// recorded results only -- nothing projected, nothing backfilled.

import { statsOf, type AuditCall, type AuditStats } from "./performance";

export interface ProStats extends AuditStats {
  /** Money won / money lost on closed calls (null with no losses or nothing closed). */
  pf: number | null;
  /** Average net rupees per closed call. */
  expectancy: number | null;
  /** Deepest fall from a running peak of the equity curve, rupees (0 = never below a peak). */
  maxDD: number;
}

const closedOf = (calls: AuditCall[]) => calls.filter((c) => c.netRs !== null).sort((a, b) => (a.closedAt ?? a.openedAt) - (b.closedAt ?? b.openedAt));

export interface EquityPoint {
  at: number;
  eq: number;
  /** Below the running peak (<= 0). */
  dd: number;
  netRs: number;
  id: string;
}

export function equityCurve(calls: AuditCall[]): EquityPoint[] {
  let eq = 0;
  let peak = 0;
  return closedOf(calls).map((c) => {
    eq += c.netRs!;
    peak = Math.max(peak, eq);
    return { at: c.closedAt ?? c.openedAt, eq: Math.round(eq), dd: Math.round(eq - peak), netRs: Math.round(c.netRs!), id: c.id };
  });
}

export function proStats(calls: AuditCall[]): ProStats {
  const s = statsOf(calls);
  const closed = closedOf(calls);
  const won = closed.filter((c) => c.netRs! > 0).reduce((a, c) => a + c.netRs!, 0);
  const lost = -closed.filter((c) => c.netRs! < 0).reduce((a, c) => a + c.netRs!, 0);
  const curve = equityCurve(calls);
  return {
    ...s,
    pf: closed.length && lost > 0 ? Math.round((won / lost) * 100) / 100 : null,
    expectancy: s.avgRs,
    maxDD: curve.length ? -Math.min(0, ...curve.map((p) => p.dd)) : 0,
  };
}

const IST_MS = 5.5 * 3600_000;
const ist = (ms: number) => new Date(ms + IST_MS);
const pad = (n: number) => String(n).padStart(2, "0");
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "14:00–15:00" IST, by the hour the call opened. */
export const hourLabel = (c: AuditCall) => {
  const h = ist(c.openedAt).getUTCHours();
  return `${pad(h)}:00–${pad((h + 1) % 24)}:00`;
};
export const dayLabel = (c: AuditCall) => {
  const d = ist(c.openedAt);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
};
/** The Monday that starts the IST week. */
export const weekLabel = (c: AuditCall) => {
  const d = ist(c.openedAt);
  const back = (d.getUTCDay() + 6) % 7;
  const m = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - back));
  return `wk of ${m.getUTCFullYear()}-${pad(m.getUTCMonth() + 1)}-${pad(m.getUTCDate())}`;
};
export const monthLabel = (c: AuditCall) => {
  const d = ist(c.openedAt);
  return `${d.getUTCFullYear()} ${MONTHS[d.getUTCMonth()]}`;
};

/** Stats per group; "time" groups newest first (dates sort as text), others by label. */
export function groupStats(calls: AuditCall[], label: (c: AuditCall) => string | null, order: "label" | "newest" = "label"): [string, ProStats][] {
  const m = new Map<string, AuditCall[]>();
  for (const c of calls) {
    const k = label(c);
    if (k === null) continue;
    const l = m.get(k);
    if (l) l.push(c);
    else m.set(k, [c]);
  }
  const rows = [...m.entries()].map(([k, v]) => [k, proStats(v)] as [string, ProStats]);
  if (order === "newest") return rows.sort((a, b) => Math.max(...m.get(b[0])!.map((c) => c.openedAt)) - Math.max(...m.get(a[0])!.map((c) => c.openedAt)));
  return rows.sort((a, b) => a[0].localeCompare(b[0]));
}
