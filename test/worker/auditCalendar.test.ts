import { expect, test } from "vitest";
import { KNOWN, mcxExpiryDates, mcxOptionExpiryAfter } from "../../scripts/audit/expiry";

// The MCX expiry rule the forensic audit's corrected backtest uses (scripts/audit/expiry.ts): checked against
// published dates. One broker page lists Natural Gas futures on 27 Mar 2026 where the rule gives 26 Mar.
test("the exact MCX expiry rule matches 10 of 11 published dates", () => {
  const miss = KNOWN.filter((k) => new Date(mcxExpiryDates(k.sym, k.y, k.m)[k.kind]).getUTCDate() !== k.d);
  expect(KNOWN).toHaveLength(11);
  expect(miss.map((k) => `${k.sym} ${k.y}-${k.m} ${k.kind}`)).toEqual(["NATURALGAS 2026-3 futures"]);
});

test("the next option expiry: 23:30 IST on the expiry date, never one already past", () => {
  const ist = (s: string) => Date.parse(`${s}+05:30`);
  // Crude December 2026 options expire on 16 Dec.
  expect(mcxOptionExpiryAfter(ist("2026-12-01T10:00:00"), "CRUDEOIL")).toBe(ist("2026-12-16T23:30:00"));
  // On expiry evening, after 23:30, the next month's expiry is the next one.
  const next = mcxOptionExpiryAfter(ist("2026-12-16T23:45:00"), "CRUDEOIL");
  expect(next).toBeGreaterThan(ist("2026-12-31T00:00:00"));
  expect(new Date(next + 5.5 * 3600_000).getUTCMonth()).toBe(0);
});
