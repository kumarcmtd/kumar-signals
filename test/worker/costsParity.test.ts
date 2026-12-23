import { expect, test } from "vitest";
import { chargesRs as appCharges, roundTripRs } from "../../frontend/src/utils/strategy/costs";
import { chargesRs as labCharges, halfSpread } from "../../scripts/audit/model";

// The app's cost model and the backtest's must charge the same rupees, or a NO TRADE rule would judge
// a call on different costs than the strategy was tested with.
test("app and backtest charge the same MCX costs and spread", () => {
  for (const sym of ["CRUDEOIL", "NATURALGAS"] as const) {
    for (const [buy, sell] of [[150, 210], [12.4, 9.8], [80, 80], [2.5, 4]]) {
      expect(appCharges(buy, sell, sym)).toBeCloseTo(labCharges(buy, sell, sym), 6);
      const lot = sym === "CRUDEOIL" ? 100 : 1250;
      expect(roundTripRs(buy, sell, sym)).toBe(Math.round((halfSpread(buy, sym) + halfSpread(sell, sym)) * lot + labCharges(buy, sell, sym)));
    }
  }
});
