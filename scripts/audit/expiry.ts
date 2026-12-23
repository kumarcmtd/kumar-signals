// The MCX option expiry RULE, for a robustness re-check of the backtest (reality audit, fix 9; audit only
// -- the backtest's default stays the documented approximation, so recorded results are unchanged).
//   NYMEX WTI: trading ends 3 business days before the 25th of the month before delivery (4 if the 25th is
//   not a business day). NYMEX Henry Hub gas: the 3rd-last business day of that month.
//   MCX futures expire one business day before NYMEX; MCX options two business days before MCX futures.
// Business days skip weekends, US exchange holidays (computed by rule, Good Friday included) and the
// fixed-date Indian holidays (26 Jan, 15 Aug, 2 Oct, 25 Dec). Moving Indian holidays (Holi, Diwali, ...) are
// not modelled. Checked against published dates: Crude options 17 Mar 2026 and 16 Dec 2026, Crude futures
// 16 Jan and 19 Feb 2026, Gas options 22 Jan and 20 Feb 2026 all match; one broker page lists Gas futures
// on 27 Mar 2026 where the rule gives 26 Mar.

import type { Sym } from "./model";

const DAY = 86_400_000;
const IST_MS = 5.5 * 3600_000;
const ymd = (y: number, m: number, d: number) => Date.UTC(y, m - 1, d);
const wd = (t: number) => new Date(t).getUTCDay();
const nthWeekday = (y: number, m: number, weekday: number, n: number) => {
  let t = ymd(y, m, 1);
  while (wd(t) !== weekday) t += DAY;
  return t + (n - 1) * 7 * DAY;
};
const lastWeekday = (y: number, m: number, weekday: number) => {
  let t = ymd(y, m + 1, 1) - DAY;
  while (wd(t) !== weekday) t -= DAY;
  return t;
};
/** Easter Sunday (anonymous Gregorian algorithm). */
function easter(y: number): number {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return ymd(y, Math.floor((h + l - 7 * m + 114) / 31), ((h + l - 7 * m + 114) % 31) + 1);
}
/** A fixed-date US holiday moved to Friday / Monday when it falls on a weekend. */
const observed = (t: number) => (wd(t) === 6 ? t - DAY : wd(t) === 0 ? t + DAY : t);

const usCache = new Map<number, Set<number>>();
export function usHolidays(y: number): Set<number> {
  let s = usCache.get(y);
  if (s) return s;
  const days = [
    wd(ymd(y, 1, 1)) === 0 ? ymd(y, 1, 2) : ymd(y, 1, 1), // a Saturday New Year is not moved
    nthWeekday(y, 1, 1, 3), // Martin Luther King Jr. Day
    nthWeekday(y, 2, 1, 3), // Presidents' Day
    easter(y) - 2 * DAY, // Good Friday
    lastWeekday(y, 5, 1), // Memorial Day
    ...(y >= 2022 ? [observed(ymd(y, 6, 19))] : []), // Juneteenth
    observed(ymd(y, 7, 4)),
    nthWeekday(y, 9, 1, 1), // Labor Day
    nthWeekday(y, 11, 4, 4), // Thanksgiving
    observed(ymd(y, 12, 25)),
  ];
  s = new Set(days);
  usCache.set(y, s);
  return s;
}
const INDIA = [[1, 26], [8, 15], [10, 2], [12, 25]] as const;
const usBusiness = (t: number) => wd(t) !== 0 && wd(t) !== 6 && !usHolidays(new Date(t).getUTCFullYear()).has(t);
const mcxBusiness = (t: number) => {
  if (!usBusiness(t)) return false;
  const d = new Date(t);
  return !INDIA.some(([m, dd]) => d.getUTCMonth() + 1 === m && d.getUTCDate() === dd);
};
const back = (t: number, n: number, ok: (t: number) => boolean) => {
  let x = t;
  for (let k = 0; k < n; ) {
    x -= DAY;
    if (ok(x)) k++;
  }
  return x;
};

/** NYMEX last trading day in calendar month (y, m) for the contract that delivers next month. */
export function nymexExpiry(sym: Sym, y: number, m: number): number {
  if (sym === "CRUDEOIL") {
    const d25 = ymd(y, m, 25);
    return back(d25, usBusiness(d25) ? 3 : 4, usBusiness);
  }
  return back(ymd(y, m + 1, 1), 3, usBusiness);
}

/** MCX futures and option expiry dates (UTC midnight of the IST date) for the contract expiring in (y, m). */
export function mcxExpiryDates(sym: Sym, y: number, m: number): { futures: number; options: number } {
  const futures = back(nymexExpiry(sym, y, m), 1, mcxBusiness);
  return { futures, options: back(futures, 2, mcxBusiness) };
}

/** The first MCX option expiry (23:30 IST on its date) after `ms`, by the rule. */
export function mcxOptionExpiryAfter(ms: number, sym: Sym): number {
  const ist = new Date(ms + IST_MS);
  for (let k = 0; k < 3; k++) {
    const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth() + k, 1));
    const at = mcxExpiryDates(sym, d.getUTCFullYear(), d.getUTCMonth() + 1).options + 23.5 * 3600_000 - IST_MS;
    if (at > ms) return at;
  }
  return ms + 30 * DAY;
}

/** Published dates the rule is checked against (sources: broker bulletins and expiry calendars). */
export const KNOWN: { sym: Sym; y: number; m: number; kind: "futures" | "options"; d: number }[] = [
  { sym: "CRUDEOIL", y: 2026, m: 3, kind: "options", d: 17 },
  { sym: "CRUDEOIL", y: 2026, m: 12, kind: "options", d: 16 },
  { sym: "CRUDEOIL", y: 2026, m: 12, kind: "futures", d: 18 },
  { sym: "CRUDEOIL", y: 2026, m: 1, kind: "futures", d: 16 },
  { sym: "CRUDEOIL", y: 2026, m: 2, kind: "futures", d: 19 },
  { sym: "CRUDEOIL", y: 2026, m: 3, kind: "futures", d: 19 },
  { sym: "NATURALGAS", y: 2026, m: 1, kind: "options", d: 22 },
  { sym: "NATURALGAS", y: 2026, m: 2, kind: "options", d: 20 },
  { sym: "NATURALGAS", y: 2026, m: 1, kind: "futures", d: 27 },
  { sym: "NATURALGAS", y: 2026, m: 2, kind: "futures", d: 24 },
  { sym: "NATURALGAS", y: 2026, m: 3, kind: "futures", d: 27 },
];
