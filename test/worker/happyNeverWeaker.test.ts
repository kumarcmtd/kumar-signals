// AI-Happy's 2-hour NO TRADE stop is never weaker than production's (b1e8f80; its AI-Happy decision code is the same
// as development commit 3d516fd, where the BASELINE table below was recorded on 28 Dec 2026 with this very file's
// scenarios and mocks). The same raw Upstox rows go through the real server path (src/upstox.ts, src/candleRows.ts,
// src/signals.ts) into happyCron's real decision; only storage, notifications, the contract lookup and the option
// chain are simulated. The chain is a WORKING one, so a clean moment can make a real paper call (13:07 does) and
// every NO TRADE below is a real block, not a missing chain.
//
// For every scenario: (1) no paper call where the baseline made none; (2) where the baseline's data-quality or
// stale-feed stop fired, a stop fires here too; (3) on clean data, exactly the baseline's line. A stricter result
// (a stop the baseline did not have) is allowed; a weaker one fails the test.
import { afterEach, expect, test, vi } from "vitest";

const state = vi.hoisted(() => ({ key: 0, px: 5410 }));
vi.mock("../../frontend/src/utils/strategy/validated", async (importOriginal) => {
  const m = await importOriginal<typeof import("../../frontend/src/utils/strategy/validated")>();
  // As in happyCron.test.ts: the recording path is tested on the Crude setting as it was approved.
  return { ...m, VALIDATED: m.VALIDATED.map((c) => ({ ...c, withdrawn: undefined })) };
});
vi.mock("../../src/tradeLogStore", () => ({ pushTradeLogs: async () => {}, readTradeLogKey: async () => [] }));
vi.mock("../../src/notify", () => ({ NTFY_TOPIC_KV_KEY: "ntfy", sendNtfyNotification: async () => ({ ok: true }) }));
// One at-the-money row priced like a CRUDEOIL January option (expiry 15 Jan 2027): enough for the liquidity, expiry
// and option-price checks to pass, so the candles decide.
vi.mock("../../src/optionsAnalytics", () => ({
  computeOptionsAnalytics: async () => {
    const atm = Math.round(state.px / 50) * 50;
    return { symbol: "CRUDEOIL", atmStrike: atm, spot: state.px, expiry: "2027-01-15", rows: [{ strike: atm, call: { ltp: 150 + (state.px - atm) / 2, delta: 0.5, oi: 4000, volume: 900, iv: 0.27 }, put: { ltp: 140 - (state.px - atm) / 2, delta: -0.5, oi: 4000, volume: 900, iv: 0.27 } }] };
  },
}));
vi.mock("../../src/upstox", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/upstox")>()),
  // A new instrument for every scenario, so no cached candles carry over.
  getNearestFuture: async () => ({ instrument_key: `MCX_FO|${state.key}`, trading_symbol: "CRUDEOIL TEST FUT" }),
}));
import { runHappyCallCheck } from "../../src/happyCron";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const stamp = (d: string, m: number) => `${d}T${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}:00+05:30`;
function day(d: string, from: number, count: number, base: number): unknown[][] {
  const rows: unknown[][] = [];
  for (let i = 0; i < count; i++) {
    const o = base + Math.round(Math.sin(i / 7) * 9), c = o + ((i % 3) - 1) * 2;
    rows.push([stamp(d, from + i), o, Math.max(o, c) + 2, Math.min(o, c) - 2, c, 100 + (i % 7) * 10, 9000]);
  }
  return rows.reverse();
}
const PRIOR: unknown[][] = (() => {
  const out: unknown[][] = [];
  let t = Date.parse("2026-12-23T00:00:00+05:30"), n = 0;
  while (n < 20) {
    const wd = new Date(t + 5.5 * 3600e3).getUTCDay();
    if (wd !== 0 && wd !== 6) { out.push(...day(new Date(t + 5.5 * 3600e3).toISOString().slice(0, 10), 540, 870, 5400 - n * 6)); n++; }
    t -= 86_400_000;
  }
  return out;
})();
function dailyRows(): unknown[][] {
  const rows: unknown[][] = [];
  let t = Date.parse("2026-12-23T00:00:00+05:30");
  for (let i = 0; rows.length < 260; i++, t -= 86_400_000) {
    const wd = new Date(t + 5.5 * 3600e3).getUTCDay();
    if (wd === 0 || wd === 6) continue;
    const c = 5400 - rows.length * 3 + Math.round(Math.sin(rows.length / 5) * 40);
    const d = new Date(t + 5.5 * 3600e3).toISOString().slice(0, 10);
    rows.push([`${d}T00:00:00+05:30`, c - 10, c + 30, c - 30, c, 50000, 9000]);
  }
  return rows; // newest first, as Upstox sends
}
const at = (r: unknown[][], hhmm: string) => r.findIndex((x) => String(x[0]).includes(`T${hhmm}:00`));
type Dmg = (r: unknown[][]) => void;

async function cronLine(nowHHMM: string, dmg: Dmg, dmgDaily: Dmg = () => {}): Promise<string> {
  const NOW = Date.parse(`2026-12-24T${nowHHMM}:00+05:30`);
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.spyOn(console, "log").mockImplementation(() => {});
  const nowMin = Number(nowHHMM.slice(0, 2)) * 60 + Number(nowHHMM.slice(3));
  const today = day("2026-12-24", 540, nowMin - 540, 5410);
  state.px = Number((today[0] as unknown[])[4]);
  dmg(today);
  const daily = dailyRows();
  dmgDaily(daily);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const u = String(url);
    const candles = u.includes("/intraday/") ? today : u.includes("/1minute/") ? PRIOR : u.includes("/day/") ? daily : [];
    return new Response(JSON.stringify({ status: "success", data: { candles } }));
  }));
  state.key++;
  const m = new Map<string, string>([["access_token", "t"]]);
  const env = { COMMODITY_KV: { get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) } } as never;
  const lines = await runHappyCallCheck(env, NOW);
  return lines.find((l) => l.startsWith("Ai Happy Crude Oil:")) ?? lines.join(" | ");
}

const set = (hhmm: string, col: number, v: unknown): Dmg => (r) => { const i = at(r, hhmm); if (i >= 0) (r[i] as unknown[])[col] = v; };
const swapHL = (hhmm: string): Dmg => (r) => { const x = r[at(r, hhmm)] as number[]; [x[2], x[3]] = [x[3], x[2]]; };
const differ = (hhmm: string, first: boolean): Dmg => (r) => { const i = at(r, hhmm); const o = [...(r[i] as number[])]; o[4] = (o[4] as number) + 3; o[2] = Math.max(o[2] as number, o[4] as number); r.splice(first ? i : i + 1, 0, o); };
const bucket = (from: string, col: number, v: unknown): Dmg => (r) => { const [h, mm] = from.split(":").map(Number); for (let k = 0; k < 5; k++) set(`${String(h).padStart(2, "0")}:${String(mm + k).padStart(2, "0")}`, col, v)(r); };

const SCENARIOS: [string, string, Dmg, Dmg?][] = [
  ["clean", "13:02", () => {}],
  ["close null 12:14", "13:02", set("12:14", 4, null)],
  ["open null 12:14", "13:02", set("12:14", 1, null)],
  ["high below low 12:11", "13:02", swapHL("12:11")],
  ["negative volume 12:12", "13:02", set("12:12", 5, -5)],
  ["fractional volume 12:12", "13:02", set("12:12", 5, 10.5)],
  ["price as text 12:12", "13:02", set("12:12", 4, "abc")],
  ["sent twice, other copy no close 12:12", "13:02", (r) => { const i = at(r, "12:12"); const o = [...(r[i] as unknown[])]; o[4] = null; r.splice(i + 1, 0, o); }],
  ["sent twice, different values, other first 12:12", "13:02", differ("12:12", true)],
  ["sent twice, different values, other second 12:12", "13:02", differ("12:12", false)],
  ["identical repeat 12:12", "13:02", (r) => { const i = at(r, "12:12"); r.splice(i, 0, [...(r[i] as unknown[])]); }],
  ["unreadable time 12:12", "13:02", set("12:12", 0, "garbled")],
  ["time without offset 12:12", "13:02", set("12:12", 0, "2026-12-24T12:12:00")],
  ["time with Z 12:12", "13:02", set("12:12", 0, "2026-12-24T06:42:00Z")],
  ["future time in place of 12:12", "13:02", set("12:12", 0, "2026-12-24T14:30:00+05:30")],
  ["low 0 at 12:12 (kept)", "13:02", set("12:12", 3, 0)],
  ["negative prices at 12:12 (kept)", "13:02", (r) => { const x = r[at(r, "12:12")] as number[]; x[1] = -5; x[2] = -1; x[3] = -9; x[4] = -3; }],
  ["whole bucket 12:10-12:14 close null", "13:02", bucket("12:10", 4, null)],
  ["newest finished bucket 12:55-12:59 close null", "13:02", bucket("12:55", 4, null)],
  ["forming minute 13:01 close null", "13:02", set("13:01", 4, null)],
  ["boundary: close null 11:00 (oldest of last 24 candles)", "13:02", set("11:00", 4, null)],
  ["boundary: close null 10:59 (just outside)", "13:02", set("10:59", 4, null)],
  ["boundary: whole bucket 10:55-10:59 close null (just outside)", "13:02", bucket("10:55", 4, null)],
  ["old: close null 09:50 (3 h back)", "13:02", set("09:50", 4, null)],
  ["old: high below low 09:51 (3 h back)", "13:02", swapHL("09:51")],
  ["old: whole bucket 09:50-09:54 close null", "13:02", bucket("09:50", 4, null)],
  ["later: close null 15:04, now 17:02 (inside 2 h)", "17:02", set("15:04", 4, null)],
  ["later: close null 14:59, now 17:02 (just outside)", "17:02", set("14:59", 4, null)],
  ["sparse newest bucket: only 12:55 sent, malformed (12:56-12:59 absent)", "13:02", (r) => { for (const m of ["12:56", "12:57", "12:58", "12:59"]) r.splice(at(r, m), 1); set("12:55", 4, null)(r); }],
  ["sparse newest bucket, forming 13:00 bucket absent too", "13:02", (r) => { for (const m of ["13:01", "13:00", "12:56", "12:57", "12:58", "12:59"]) r.splice(at(r, m), 1); set("12:55", 4, null)(r); }],
  ["newest finished bucket 12:55-12:59 close null, now 13:06", "13:06", bucket("12:55", 4, null)],
  ["newest finished bucket 12:55-12:59 close null, now 13:00:30 (no 13:00 row yet)", "13:00", bucket("12:55", 4, null)],
  ["13:07: newest finished bucket 13:00-13:04 close null (forming 13:05 has rows)", "13:07", bucket("13:00", 4, null)],
  ["13:07: sparse, only 13:00 sent and malformed (13:01-13:04 absent)", "13:07", (r) => { for (const m of ["13:01", "13:02", "13:03", "13:04"]) r.splice(at(r, m), 1); set("13:00", 4, null)(r); }],
  ["13:07: high below low on all of 13:00-13:04", "13:07", (r) => { for (const m of ["13:00", "13:01", "13:02", "13:03", "13:04"]) swapHL(m)(r); }],
  ["13:09: newest finished bucket 13:00-13:04 close null", "13:09", bucket("13:00", 4, null)],
  ["13:11: bucket 13:00-13:04 close null (13:05 bucket now finished)", "13:11", bucket("13:00", 4, null)],
  ["13:07: clean", "13:07", () => {}],
  ["daily: newest daily close null", "13:02", () => {}, (d) => ((d[0] as unknown[])[4] = null)],
  ["daily: newest daily high below low", "13:02", () => {}, (d) => { const x = d[0] as number[]; [x[2], x[3]] = [x[3], x[2]]; }],
  ["daily: unreadable time on the newest daily row", "13:02", () => {}, (d) => ((d[0] as unknown[])[0] = "garbled")],
  ["daily: close null 10 sessions back", "13:02", () => {}, (d) => ((d[10] as unknown[])[4] = null)],
  // ---- extras (not in the v3 review's 42) ----
  ["extra 13:02: forming 13:00 bucket, both rows 13:00-13:01 close null", "13:02", (r) => { set("13:00", 4, null)(r); set("13:01", 4, null)(r); }],
  ["extra 13:07: newest finished bucket 13:00-13:04 high below low, forming 13:05 clean", "13:07", (r) => { for (const m of ["13:00", "13:01", "13:02", "13:03", "13:04"]) swapHL(m)(r); }],
  ["extra 13:07: two newest buckets 12:55-13:04 close null", "13:07", (r) => { bucket("12:55", 4, null)(r); bucket("13:00", 4, null)(r); }],
  ["extra 13:07: unreadable time on 13:03 (inside the newest finished bucket)", "13:07", set("13:03", 0, "garbled")],
  ["extra 13:07: forming minute 13:06 close null", "13:07", set("13:06", 4, null)],
  ["extra 17:02: whole bucket 14:55-14:59 close null (just outside)", "17:02", bucket("14:55", 4, null)],
  ["extra 17:02: whole bucket 15:00-15:04 close null (oldest inside)", "17:02", bucket("15:00", 4, null)],
  ["extra 17:07: clean", "17:07", () => {}],
];

/** Recorded on the production baseline (3d516fd): did it make a paper call, did its stop fire, and (clean data) its line. */
const BASELINE: Record<string, { call: boolean; stop: boolean; line?: string }> = {
  "clean": { call: false, stop: false, line: "Ai Happy Crude Oil: NO TRADE -- Reward after costs: 1 : 1.05 to the tested target after ₹208 costs a lot — below the 1 : 1.16 its tested 51% win rate needs." },
  "close null 12:14": { call: false, stop: true },
  "open null 12:14": { call: false, stop: false },
  "high below low 12:11": { call: false, stop: false },
  "negative volume 12:12": { call: false, stop: false },
  "fractional volume 12:12": { call: false, stop: false },
  "price as text 12:12": { call: false, stop: false },
  "sent twice, other copy no close 12:12": { call: false, stop: false },
  "sent twice, different values, other first 12:12": { call: false, stop: false },
  "sent twice, different values, other second 12:12": { call: false, stop: false },
  "identical repeat 12:12": { call: false, stop: false },
  "unreadable time 12:12": { call: false, stop: true },
  "time without offset 12:12": { call: false, stop: false },
  "time with Z 12:12": { call: false, stop: false },
  "future time in place of 12:12": { call: false, stop: false },
  "low 0 at 12:12 (kept)": { call: false, stop: true },
  "negative prices at 12:12 (kept)": { call: false, stop: true },
  "whole bucket 12:10-12:14 close null": { call: false, stop: true },
  "newest finished bucket 12:55-12:59 close null": { call: false, stop: true },
  "forming minute 13:01 close null": { call: false, stop: false },
  "boundary: close null 11:00 (oldest of last 24 candles)": { call: false, stop: false },
  "boundary: close null 10:59 (just outside)": { call: false, stop: false },
  "boundary: whole bucket 10:55-10:59 close null (just outside)": { call: false, stop: false },
  "old: close null 09:50 (3 h back)": { call: false, stop: false },
  "old: high below low 09:51 (3 h back)": { call: false, stop: false },
  "old: whole bucket 09:50-09:54 close null": { call: false, stop: false },
  "later: close null 15:04, now 17:02 (inside 2 h)": { call: false, stop: true },
  "later: close null 14:59, now 17:02 (just outside)": { call: false, stop: false },
  "sparse newest bucket: only 12:55 sent, malformed (12:56-12:59 absent)": { call: false, stop: true },
  "sparse newest bucket, forming 13:00 bucket absent too": { call: false, stop: true },
  "newest finished bucket 12:55-12:59 close null, now 13:06": { call: false, stop: true },
  "newest finished bucket 12:55-12:59 close null, now 13:00:30 (no 13:00 row yet)": { call: false, stop: true },
  "13:07: newest finished bucket 13:00-13:04 close null (forming 13:05 has rows)": { call: false, stop: true },
  "13:07: sparse, only 13:00 sent and malformed (13:01-13:04 absent)": { call: false, stop: true },
  "13:07: high below low on all of 13:00-13:04": { call: false, stop: true },
  "13:09: newest finished bucket 13:00-13:04 close null": { call: false, stop: true },
  "13:11: bucket 13:00-13:04 close null (13:05 bucket now finished)": { call: false, stop: true },
  "13:07: clean": { call: true, stop: false, line: "Ai Happy Crude Oil: 5400 CE @ Rs 151.5 -- write not confirmed (try 1) -- will retry on the next tick." },
  "daily: newest daily close null": { call: false, stop: false },
  "daily: newest daily high below low": { call: false, stop: false },
  "daily: unreadable time on the newest daily row": { call: false, stop: false },
  "daily: close null 10 sessions back": { call: false, stop: false },
  "extra 13:02: forming 13:00 bucket, both rows 13:00-13:01 close null": { call: false, stop: false },
  "extra 13:07: newest finished bucket 13:00-13:04 high below low, forming 13:05 clean": { call: false, stop: true },
  "extra 13:07: two newest buckets 12:55-13:04 close null": { call: false, stop: true },
  "extra 13:07: unreadable time on 13:03 (inside the newest finished bucket)": { call: false, stop: true },
  "extra 13:07: forming minute 13:06 close null": { call: false, stop: false },
  "extra 17:02: whole bucket 14:55-14:59 close null (just outside)": { call: false, stop: false },
  "extra 17:02: whole bucket 15:00-15:04 close null (oldest inside)": { call: false, stop: true },
  "extra 17:07: clean": { call: false, stop: false, line: "Ai Happy Crude Oil: NO TRADE -- Entry setup: No tested setup on the latest finished candle." },
};

const STOP = /Data quality:|feed looks stale|Daily trend: DATA INCOMPLETE/;
const isCall = (line: string) => line.includes(" @ Rs ");

test("the table covers every scenario, and the fixture CAN make a real call (so a NO TRADE here is a real block)", () => {
  expect(SCENARIOS.map((s) => s[0]).sort()).toEqual(Object.keys(BASELINE).sort());
  expect(SCENARIOS.length).toBe(50);
  expect(Object.values(BASELINE).filter((b) => b.call)).toHaveLength(1);
});

test.each(SCENARIOS.map((s) => [s[0], s] as const))("%s -- never weaker than the production baseline", async (name, [, now, dmg, dd]) => {
  const line = await cronLine(now, dmg, dd);
  const base = BASELINE[name];
  if (!base.call) expect(isCall(line), line).toBe(false);
  if (base.stop) expect(line, line).toMatch(STOP);
  if (base.line !== undefined) expect(line).toBe(base.line);
}, 30_000);

// The six cases the v3 review found WEAKER (a whole newest finished 5-minute block excluded, its mark carried by the
// still-forming candle), and a malformed row inside the forming candle itself: the stop fires at once, and says why.
test.each([
  "newest finished bucket 12:55-12:59 close null",
  "sparse newest bucket: only 12:55 sent, malformed (12:56-12:59 absent)",
  "13:07: newest finished bucket 13:00-13:04 close null (forming 13:05 has rows)",
  "13:07: sparse, only 13:00 sent and malformed (13:01-13:04 absent)",
  "13:07: high below low on all of 13:00-13:04",
  "13:09: newest finished bucket 13:00-13:04 close null",
  "forming minute 13:01 close null",
  "extra 13:07: forming minute 13:06 close null",
  "extra 13:07: two newest buckets 12:55-13:04 close null",
])("%s -- the excluded rows stop signals while their carrier candle is still forming", async (name) => {
  const s = SCENARIOS.find((x) => x[0] === name)!;
  const line = await cronLine(s[1], s[2], s[3]);
  expect(line).toMatch(/NO TRADE -- Data quality: 1 (candle with missing prices|impossible candle) in the last 2 hours \(the server excluded \d+ /);
  expect(isCall(line)).toBe(false);
}, 30_000);
