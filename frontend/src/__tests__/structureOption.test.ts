import { describe, expect, test } from "vitest";
import type { OptionsAnalytics, OptionLeg } from "../types";
import type { StructItem } from "../utils/structure/engine";
import { optionIntel } from "../utils/structure/optionIntel";

// Option execution intelligence on a hand-made chain (made-up quotes, never results).
const NOW = Date.parse("2026-11-03T06:30:00Z");
const leg = (ltp: number, delta: number, x: Partial<OptionLeg> = {}): OptionLeg => ({ ltp, oi: 5000, iv: 32, volume: 8000, change: null, changePercent: null, bid: ltp - 0.5, ask: ltp + 0.5, delta, gamma: 0.002, theta: -3.1, vega: 4.2, ...x });
function chain(x: Partial<OptionLeg> = {}): OptionsAnalytics {
  const rows = [5900, 5950, 6000, 6050, 6100].map((k) => {
    const m = (6000 - k) / 100;
    return { strike: k, call: leg(Math.max(20, 150 + m * 60), Math.min(0.9, Math.max(0.1, 0.5 + m * 0.3)), x), put: leg(Math.max(20, 150 - m * 60), -Math.min(0.9, Math.max(0.1, 0.5 - m * 0.3)), x) };
  });
  return { symbol: "CRUDEOIL", tradingSymbol: "CRUDEOIL26NOVFUT", expiry: "2026-11-16", spot: 6000, atmStrike: 6000, pcr: 1, bias: "NEUTRAL", support: null, resistance: null, maxPain: null, rows } as unknown as OptionsAnalytics;
}
const item = (x: Partial<StructItem> = {}) => ({ stage: "CANDIDATE", dir: 1, trigger: 6000, stop: 5960, targets: [6050, 6100, 6150], atr: 20, ...x }) as unknown as StructItem;

describe("structure engine option layer", () => {
  test("a WATCH is never priced, and EXTENDED is never chased", () => {
    expect(optionIntel("CRUDEOIL", item({ stage: "WATCH" }), chain(), NOW, NOW, 6000, 300).strikes).toEqual([]);
    expect(optionIntel("CRUDEOIL", item({ stage: "EXTENDED" }), chain(), NOW, NOW, 6000, 300).headline).toMatch(/Do not chase/);
  });
  test("no chain: NOT VERIFIED, nothing invented", () => {
    const v = optionIntel("CRUDEOIL", item(), null, NOW, NOW, 6000, 300);
    expect(v.verified).toBe(false);
    expect(v.reasons.join(" ")).toMatch(/DATA UNAVAILABLE/);
  });
  test("ATM and an in-the-money strike by delta, with Greeks, estimates, costs and net reward/risk", () => {
    const v = optionIntel("CRUDEOIL", item(), chain(), NOW, NOW, 6005, 300);
    expect(v.verified).toBe(true);
    const [atm, itm] = v.strikes;
    expect(atm.kind).toBe("ATM");
    expect(atm.strike).toBe(6000);
    expect(itm.kind).toBe("ITM");
    expect(itm.strike).toBeLessThan(6000);
    expect(Math.abs(itm.delta!)).toBeGreaterThanOrEqual(0.55);
    expect(atm.gamma).toBe(0.002);
    expect(atm.vega).toBe(4.2);
    expect(atm.atT1!).toBeGreaterThan(atm.atStop!);
    expect(atm.costRs!).toBeGreaterThan(0);
    expect(atm.netRrT2).not.toBeNull();
  });
  test("a PUT setup prices puts, in-the-money above the money", () => {
    const v = optionIntel("CRUDEOIL", item({ dir: -1, trigger: 6000, stop: 6040, targets: [5950, 5900, 5850] }), chain(), NOW, NOW, 5995, 300);
    expect(v.strikes.every((s) => s.side === "PE")).toBe(true);
    expect(v.strikes[1].strike).toBeGreaterThan(6000);
  });
  test("stale quotes, late entries, wide spreads and missing bid/ask are rejected", () => {
    expect(optionIntel("CRUDEOIL", item(), chain(), NOW - 6 * 60_000, NOW, 6005, 300).reasons.join(" ")).toMatch(/stale/);
    expect(optionIntel("CRUDEOIL", item(), chain(), NOW, NOW, 6030, 300).reasons.join(" ")).toMatch(/late/);
    const wide = optionIntel("CRUDEOIL", item(), chain({ bid: 130, ask: 170 }), NOW, NOW, 6005, 300);
    expect(wide.strikes[0].ok).toBe(false);
    expect(wide.verified).toBe(false);
    const noBook = optionIntel("CRUDEOIL", item(), chain({ bid: null, ask: null }), NOW, NOW, 6005, 300);
    expect(noBook.strikes[0].reasons.join(" ")).toMatch(/no bid\/ask/);
  });
});
