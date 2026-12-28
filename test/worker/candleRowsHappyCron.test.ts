// happyCron end to end with the server's Upstox row check (Decision 2, variant b, revised): an Upstox reply goes through the
// real candle path (src/upstox.ts, src/signals.ts) into happyCron, and from there into the real decision function and
// data-quality gate (frontend/src/utils/strategy/live.ts, guards.ts). Only storage, notifications, the option chain and
// the contract lookup are simulated. The setting's withdrawal is lifted here, as in happyCron.test.ts, so the gate is
// reached: in today's list the only setting is withdrawn, and happyCron says so before it reads any candle.
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ key: 0 }));
vi.mock("../../frontend/src/utils/strategy/validated", async (importOriginal) => {
  const m = await importOriginal<typeof import("../../frontend/src/utils/strategy/validated")>();
  return { ...m, VALIDATED: m.VALIDATED.map((c) => ({ ...c, withdrawn: undefined })) };
});
vi.mock("../../src/tradeLogStore", () => ({ pushTradeLogs: async () => {}, readTradeLogKey: async () => [] }));
vi.mock("../../src/notify", () => ({ NTFY_TOPIC_KV_KEY: "ntfy", sendNtfyNotification: async () => ({ ok: true }) }));
vi.mock("../../src/optionsAnalytics", () => ({ computeOptionsAnalytics: async () => ({ error: "no option chain in this test" }) }));
vi.mock("../../src/upstox", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/upstox")>()),
  getNearestFuture: async () => ({ instrument_key: `MCX_FO|${state.key}`, trading_symbol: "CRUDEOIL TEST FUT" }),
}));

import { runHappyCallCheck } from "../../src/happyCron";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const stamp = (d: string, m: number) => `${d}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00+05:30`;
/** Upstox-format 1-minute rows, newest first. */
function day(d: string, from: number, count: number, base: number): unknown[][] {
  const rows: unknown[][] = [];
  for (let i = 0; i < count; i++) {
    const o = base + Math.round(Math.sin(i / 7) * 9), c = o + ((i % 3) - 1) * 2;
    rows.push([stamp(d, from + i), o, Math.max(o, c) + 2, Math.min(o, c) - 2, c, 100 + (i % 7) * 10, 9000]);
  }
  return rows.reverse();
}
const PRIOR = [...day("2026-12-23", 540, 870, 5400), ...day("2026-12-22", 540, 870, 5390), ...day("2026-12-21", 540, 870, 5380)];
const NOW = Date.parse("2026-12-24T13:02:00+05:30"); // 2 minutes after a 4-hour candle closed (13:00 IST)
const at = (r: unknown[][], hhmm: string) => r.findIndex((x) => String(x[0]).includes(`T${hhmm}:00`));

async function cronLine(damage: (today: unknown[][]) => void): Promise<string> {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  const today = day("2026-12-24", 540, 242, 5410); // 09:00-13:01
  damage(today);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    const candles = u.includes("/intraday/") ? today : u.includes("/1minute/") ? PRIOR : [];
    return new Response(JSON.stringify({ status: "success", data: { candles } }));
  }));
  state.key++;
  const m = new Map<string, string>([["access_token", "t"]]);
  const env = { COMMODITY_KV: { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) } } as never;
  const lines = await runHappyCallCheck(env, NOW);
  return lines.find((l) => l.startsWith("Ai Happy Crude Oil:")) ?? lines.join(" | ");
}

test("happyCron: a malformed Upstox row in the last 2 hours still stops AI-Happy (its existing 2-hour NO TRADE), with the reason", async () => {
  const clean = await cronLine(() => {});
  expect(clean).toMatch(/^Ai Happy Crude Oil: NO TRADE -- /); // other checks fail in this test (no option chain)
  expect(clean).not.toMatch(/Data quality/);
  const differ = (r: unknown[][], first: boolean) => {
    const i = at(r, "12:12");
    const other = [...(r[i] as number[])];
    other[4] = (other[4] as number) + 3;
    other[2] = Math.max(other[2] as number, other[4] as number);
    r.splice(first ? i : i + 1, 0, other);
  };
  const cases: [string, (r: unknown[][]) => void, string][] = [
    ["close null", (r) => ((r[at(r, "12:14")] as unknown[])[4] = null), "Data quality: 1 candle with missing prices in the last 2 hours (the server excluded 1 malformed Upstox row) — signals off until the feed is clean"],
    ["high below low", (r) => { const x = r[at(r, "12:11")] as number[]; [x[2], x[3]] = [x[3], x[2]]; }, "Data quality: 1 impossible candle in the last 2 hours (the server excluded 1 Upstox row with prices that do not fit, or a volume / OI that is not a count) — signals off until the feed is clean"],
    ["negative volume", (r) => ((r[at(r, "12:12")] as unknown[])[5] = -5), "Data quality: 1 impossible candle in the last 2 hours (the server excluded 1 Upstox row with prices that do not fit, or a volume / OI that is not a count) — signals off until the feed is clean"],
    ["sent twice, the other copy with no close", (r) => { const i = at(r, "12:12"); const other = [...(r[i] as unknown[])]; other[4] = null; r.splice(i + 1, 0, other); }, "Data quality: 1 candle with missing prices in the last 2 hours (the server excluded 1 malformed Upstox row) — signals off until the feed is clean"],
    ["sent twice, different values (other copy first)", (r) => differ(r, true), "Data quality: 1 duplicate candle in the last 2 hours (the server excluded 2 repeated Upstox rows) — signals off until the feed is clean"],
    ["sent twice, different values (other copy second)", (r) => differ(r, false), "Data quality: 1 duplicate candle in the last 2 hours (the server excluded 2 repeated Upstox rows) — signals off until the feed is clean"],
    ["unreadable time", (r) => ((r[at(r, "12:12")] as unknown[])[0] = "garbled"), "Data quality: 1 candle with missing prices in the last 2 hours (the server excluded 1 malformed Upstox row) — signals off until the feed is clean"],
    ["time without its offset", (r) => ((r[at(r, "12:12")] as unknown[])[0] = "2026-12-24T12:12:00"), "Data quality: 1 candle with missing prices in the last 2 hours (the server excluded 1 malformed Upstox row) — signals off until the feed is clean"],
    ["low 0 (kept, stops as before)", (r) => ((r[at(r, "12:12")] as unknown[])[3] = 0), "Data quality: 1 candle with missing prices in the last 2 hours — signals off until the feed is clean"],
  ];
  for (const [name, damage, text] of cases) {
    const line = await cronLine(damage);
    expect(line, name).toMatch(/^Ai Happy Crude Oil: NO TRADE -- /);
    expect(line, name).toContain(text);
  }
});

test("happyCron: an identical repeat is one candle (no stop, as before), and a malformed row 3 hours back does not stop", async () => {
  const same = await cronLine((r) => { const i = at(r, "12:12"); r.splice(i, 0, [...(r[i] as unknown[])]); });
  expect(same).not.toMatch(/Data quality/);
  const old = await cronLine((r) => ((r[at(r, "09:50")] as unknown[])[4] = null));
  expect(old).toMatch(/^Ai Happy Crude Oil: NO TRADE -- /);
  expect(old).not.toMatch(/Data quality/);
});
