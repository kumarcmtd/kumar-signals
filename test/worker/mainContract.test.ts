import { afterEach, beforeEach, expect, test, vi } from "vitest";

// J4 -- the main (standard) MCX futures contract, never a mini / lite one, and fail closed when it is missing.
// Records are copied from Upstox's public MCX instrument list (downloaded 26 Dec 2026): the keys and expiry times
// are real, used here only as test data -- the code has no instrument IDs written into it. The futures contract is
// only the reference price; the options checks at the end show its choice never picks the option series.
const IST = (s: string) => Date.parse(`${s}+05:30`);
const rec = (trading_symbol: string, key: string, expiry: number, underlying: string, lot: number) => ({ instrument_key: `MCX_FO|${key}`, trading_symbol, expiry, instrument_type: "FUT", underlying_symbol: underlying, asset_symbol: underlying, lot_size: lot, exchange: "MCX" });
const NG_DEC = rec("NATURALGAS FUT 28 DEC 26", "578249", 1798482599000, "NATURALGAS", 1250);
const NGMINI_DEC = rec("NATGASMINI FUT 28 DEC 26", "578250", 1798482599000, "NATGASMINI", 250);
const NG_JAN = rec("NATURALGAS FUT 25 JAN 27", "581135", 1800901799000, "NATURALGAS", 1250);
const NGMINI_JAN = rec("NATGASMINI FUT 25 JAN 27", "581136", 1800901799000, "NATGASMINI", 250);
const NGLITE_JAN = rec("NATGASLITE FUT 25 JAN 27", "598357", 1800901799000, "NATGASLITE", 500);
const NG_FEB = rec("NATURALGAS FUT 23 FEB 27", "583829", 1803407399000, "NATURALGAS", 1250);
const CR_JAN = rec("CRUDEOIL FUT 19 JAN 27", "580377", 1800383399000, "CRUDEOIL", 100);
const CRM_JAN = rec("CRUDEOILM FUT 19 JAN 27", "580378", 1800383399000, "CRUDEOILM", 10);
const THU = IST("2026-12-24T12:00:00");
const AFTER_DEC = IST("2026-12-29T10:00:00");

let calls: string[] = [];
function upstox(search: Record<string, unknown[]>, extra: (url: string) => Response | null = () => null) {
  calls = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const url = decodeURIComponent(String(input));
    calls.push(url);
    if (url.includes("instruments/search")) {
      const q = new URL(String(input)).searchParams.get("query") ?? "";
      return new Response(JSON.stringify({ status: "success", data: search[q] ?? [] }), { status: 200 });
    }
    const r = extra(url);
    if (r) return r;
    throw new Error(`unexpected request ${url}`);
  });
}
async function fresh() {
  vi.resetModules();
  return import("../../src/upstox");
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(THU);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const permutations = <T,>(xs: T[]): T[][] => (xs.length <= 1 ? [xs] : xs.flatMap((x, i) => permutations([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p])));

test("Natural Gas on Thu 24 Dec: NATURALGAS FUT 28 DEC 26 (578249) in every order — never NATGASMINI with the same expiry", async () => {
  const { pickMainFuture } = await fresh();
  for (const list of permutations([NGMINI_DEC, NG_DEC, NGMINI_JAN, NGLITE_JAN, NG_JAN])) {
    const p = pickMainFuture(list, "NATURALGAS", THU);
    expect(p.fut?.instrument_key).toBe("MCX_FO|578249");
    expect(p.list.map((f) => f.instrument_key)).toEqual(["MCX_FO|578249", "MCX_FO|581135"]);
  }
});
test("Natural Gas after the December expiry: NATURALGAS FUT 25 JAN 27 (581135) — never NATGASMINI 581136 or NATGASLITE 598357 (same expiry)", async () => {
  const { pickMainFuture } = await fresh();
  for (const list of permutations([NGLITE_JAN, NGMINI_JAN, NG_JAN, NG_DEC, NGMINI_DEC])) {
    expect(pickMainFuture(list, "NATURALGAS", AFTER_DEC).fut?.instrument_key).toBe("MCX_FO|581135");
  }
});
test("Crude Oil: CRUDEOIL FUT 19 JAN 27 (580377) — never CRUDEOILM 580378 with the same expiry", async () => {
  const { pickMainFuture } = await fresh();
  expect(pickMainFuture([CRM_JAN, CR_JAN], "CRUDEOIL", THU).fut?.instrument_key).toBe("MCX_FO|580377");
  expect(pickMainFuture([CR_JAN, CRM_JAN], "CRUDEOIL", THU).fut?.instrument_key).toBe("MCX_FO|580377");
});
test("the same through the real request path, with Upstox's date-string expiry format too", async () => {
  const asText = (r: typeof NG_DEC, d: string) => ({ ...r, expiry: d });
  upstox({ NATURALGAS: [asText(NGMINI_DEC, "2026-12-28"), asText(NG_DEC, "2026-12-28"), asText(NG_JAN, "2027-01-25")], CRUDEOIL: [CRM_JAN, CR_JAN] });
  const { getNearestFuture, getUpcomingFutures } = await fresh();
  expect((await getNearestFuture("t", "NATURALGAS"))?.trading_symbol).toBe("NATURALGAS FUT 28 DEC 26");
  expect((await getUpcomingFutures("t", "NATURALGAS", 3)).map((f) => f.trading_symbol)).toEqual(["NATURALGAS FUT 28 DEC 26", "NATURALGAS FUT 25 JAN 27"]);
  expect((await getNearestFuture("t", "CRUDEOIL"))?.trading_symbol).toBe("CRUDEOIL FUT 19 JAN 27");
  expect(calls.filter((u) => u.includes("instruments/search"))).toHaveLength(2);
  expect(new URL(calls[0]).searchParams.get("records")).toBe("10"); // the request itself is unchanged
});
test("main contract missing (only mini / lite listed): fail closed — no substitute, MAIN CONTRACT NOT FOUND with the reason", async () => {
  upstox({ NATURALGAS: [NGMINI_DEC, NGMINI_JAN, NGLITE_JAN] });
  const { getNearestFuture, getUpcomingFutures, mainContractError, NO_MAIN_CONTRACT } = await fresh();
  expect(await getNearestFuture("t", "NATURALGAS")).toBeNull();
  expect(await getUpcomingFutures("t", "NATURALGAS", 3)).toEqual([]);
  const msg = mainContractError("NATURALGAS");
  expect(NO_MAIN_CONTRACT).toBe("MAIN CONTRACT NOT FOUND — DATA UNAVAILABLE");
  expect(msg.startsWith("MAIN CONTRACT NOT FOUND — DATA UNAVAILABLE: ")).toBe(true);
  expect(msg).toContain("NATGASMINI FUT 28 DEC 26");
  expect(msg).toMatch(/mini and lite contracts are never used instead/);
});
test("AI-BEST fails closed too: no candles, no price, the main-contract message — and no candle request is made", async () => {
  upstox({ NATURALGAS: [NGMINI_DEC, NGLITE_JAN] });
  vi.resetModules();
  const { computeAiBestBars } = await import("../../src/aiBest");
  const kv = { get: async () => null, put: async () => undefined };
  const out = (await computeAiBestBars({ COMMODITY_KV: kv } as never, "t", "NATURALGAS", null, THU)) as { error?: string; candles?: unknown };
  expect(out.candles).toBeUndefined();
  expect(out.error).toMatch(/^MAIN CONTRACT NOT FOUND — DATA UNAVAILABLE: /);
  expect(calls.every((u) => u.includes("instruments/search"))).toBe(true);
});
test("every standard contract expired: fail closed with that reason", async () => {
  const { pickMainFuture } = await fresh();
  const p = pickMainFuture([NG_DEC, NGMINI_DEC], "NATURALGAS", IST("2026-12-29T10:00:00"));
  expect(p.fut).toBeNull();
  expect(p.reason).toMatch(/every standard NATURALGAS futures contract listed has expired/);
});
test("the nearest month missing from the reply (next standard one 61 days away): fail closed, never price a far month", async () => {
  const { pickMainFuture, MAX_NEAREST_EXPIRY_DAYS } = await fresh();
  expect(MAX_NEAREST_EXPIRY_DAYS.NATURALGAS).toBe(45);
  expect(MAX_NEAREST_EXPIRY_DAYS.CRUDEOIL).toBe(45);
  const p = pickMainFuture([NG_FEB, NGMINI_DEC], "NATURALGAS", THU);
  expect(p.fut).toBeNull();
  expect(p.reason).toMatch(/NATURALGAS FUT 23 FEB 27\) expires in 61 days — a nearer month is missing/);
});
// Gold and Silver (Live Prices page) expire every two to three months, so their limit follows their own calendar.
const GOLD_FEB = rec("GOLD FUT 05 FEB 27", "559933", 1801852199000, "GOLD", 1);
const GOLD_APR = rec("GOLD FUT 05 APR 27", "569424", 1806949799000, "GOLD", 1);
const GOLD_VARIANTS = [rec("GOLDM FUT 05 JAN 27", "578779", 1799173799000, "GOLDM", 100), rec("GOLDPETAL FUT 31 DEC 26", "578631", 1798741799000, "GOLDPETAL", 1), rec("GOLDGUINEA FUT 31 DEC 26", "578630", 1798741799000, "GOLDGUINEA", 8), rec("GOLDTEN FUT 31 DEC 26", "578629", 1798741799000, "GOLDTEN", 10)];
const SILVER_MAR = rec("SILVER FUT 05 MAR 27", "564619", 1804271399000, "SILVER", 30);
const SILVER_SEP = rec("SILVER FUT 03 SEP 27", "585027", 1819996199000, "SILVER", 30);
const SILVER_DEC27 = rec("SILVER FUT 03 DEC 27", "596829", 1827858599000, "SILVER", 30);
const SILVER_VARIANTS = [rec("SILVER100 FUT 31 DEC 26", "578641", 1798741799000, "SILVER100", 100), rec("SILVERM FUT 26 FEB 27", "564620", 1803666599000, "SILVERM", 5), rec("SILVERMIC FUT 26 FEB 27", "574843", 1803666599000, "SILVERMIC", 1)];
test("Gold and Silver: the standard contract even when variants expire sooner, and their 2-3 month cycle never fails closed by itself", async () => {
  const { pickMainFuture, MAX_NEAREST_EXPIRY_DAYS } = await fresh();
  expect(MAX_NEAREST_EXPIRY_DAYS.GOLD).toBe(75); // largest gap 62 days + 12
  expect(MAX_NEAREST_EXPIRY_DAYS.SILVER).toBe(105); // largest gap 91 days + 12 (rounded up)
  // Sun 27 Dec 2026: GOLDTEN / GOLDPETAL / GOLDGUINEA (31 Dec) and GOLDM (5 Jan) expire first -- never used.
  const SUN = IST("2026-12-27T12:00:00");
  for (const list of permutations([...GOLD_VARIANTS, GOLD_FEB])) expect(pickMainFuture(list, "GOLD", SUN).fut?.trading_symbol).toBe("GOLD FUT 05 FEB 27");
  // Silver's nearest standard contract is 68 days away on 27 Dec: still the right one (the old 45-day limit refused it).
  for (const list of permutations([...SILVER_VARIANTS, SILVER_MAR])) expect(pickMainFuture(list, "SILVER", SUN).fut?.trading_symbol).toBe("SILVER FUT 05 MAR 27");
  // The day after a Gold expiry the next one is ~58 days away; the day after Silver's September expiry, ~90 days.
  expect(pickMainFuture([GOLD_APR, ...GOLD_VARIANTS], "GOLD", IST("2027-02-06T10:00:00")).fut?.trading_symbol).toBe("GOLD FUT 05 APR 27");
  expect(pickMainFuture([SILVER_DEC27, SILVER_SEP], "SILVER", IST("2027-09-04T10:00:00")).fut?.trading_symbol).toBe("SILVER FUT 03 DEC 27");
  // A month missing beyond that still fails closed (Silver: only September listed on 27 Dec, 250 days away).
  const far = pickMainFuture([SILVER_SEP, ...SILVER_VARIANTS], "SILVER", SUN);
  expect(far.fut).toBeNull();
  expect(far.reason).toMatch(/SILVER FUT 03 SEP 27\) expires in 250 days — a nearer month is missing/);
  // Only variants listed: no substitute.
  expect(pickMainFuture(GOLD_VARIANTS, "GOLD", SUN).fut).toBeNull();
});
test("invalid records are never used: wrong family, options, odd symbols, missing or foreign keys, bad expiry", async () => {
  const { isStandardFuture, pickMainFuture } = await fresh();
  const bad = [
    null,
    "NATURALGAS FUT 28 DEC 26",
    { ...NG_DEC, instrument_type: "CE" },
    { ...NG_DEC, underlying_symbol: "NATGASMINI" },
    { ...NG_DEC, trading_symbol: "NATURALGAS FUT 28 DEC 26 X" },
    { ...NG_DEC, trading_symbol: "NATURALGAS26DECFUT" },
    { ...NG_DEC, trading_symbol: "NATURALGASM FUT 28 DEC 26" },
    { ...NG_DEC, instrument_key: "" },
    { ...NG_DEC, instrument_key: "NSE_FO|578249" },
    { ...NG_DEC, instrument_key: undefined },
    { ...NG_DEC, expiry: "soon" },
    { ...NG_DEC, expiry: undefined },
  ];
  for (const b of bad) expect(isStandardFuture(b, "NATURALGAS"), JSON.stringify(b)).toBe(false);
  expect(isStandardFuture(NG_DEC, "NATURALGAS")).toBe(true);
  expect(isStandardFuture({ instrument_key: NG_DEC.instrument_key, expiry: "2026-12-28", trading_symbol: NG_DEC.trading_symbol }, "NATURALGAS")).toBe(true); // a cached 3-field entry
  expect(isStandardFuture({ ...NG_DEC, underlying_symbol: "NATURAL GAS" }, "NATURALGAS")).toBe(true);
  expect(pickMainFuture([...bad, NG_JAN], "NATURALGAS", THU).fut?.instrument_key).toBe("MCX_FO|581135");
});
test("an old cached list (written before this check) holding a mini contract is filtered on read", async () => {
  const store = new Map<string, string>([["futures:list:v1:NATURALGAS", JSON.stringify([NGMINI_DEC, NG_DEC].map(({ instrument_key, expiry, trading_symbol }) => ({ instrument_key, expiry, trading_symbol })))]]);
  upstox({});
  const m = await fresh();
  m.bindSharedCache({ COMMODITY_KV: { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => void store.set(k, v) } } as never);
  expect((await m.getNearestFuture("t", "NATURALGAS"))?.instrument_key).toBe("MCX_FO|578249");
  expect(calls).toHaveLength(0);
  // only mini entries cached: refetched from Upstox, never served
  store.set("futures:list:v1:NATURALGAS", JSON.stringify([NGMINI_DEC, NGMINI_JAN]));
  upstox({ NATURALGAS: [NGMINI_DEC, NG_DEC] });
  const m2 = await fresh();
  m2.bindSharedCache({ COMMODITY_KV: { get: async (k: string) => store.get(k) ?? null, put: async (k: string, v: string) => void store.set(k, v) } } as never);
  expect((await m2.getNearestFuture("t", "NATURALGAS"))?.instrument_key).toBe("MCX_FO|578249");
  expect(calls).toHaveLength(1);
});

// ---- Options are chosen on their own: the future is only the reference price.
const optionContracts = (underlying: string, expiry: string, prefix: string) =>
  [320, 325, 330].flatMap((k) => (["CE", "PE"] as const).map((t) => ({ instrument_key: `MCX_FO|${prefix}${k}${t}`, strike_price: k, instrument_type: t, expiry, underlying_key: underlying, trading_symbol: `NATURALGAS ${k} ${t} 21 JAN 27`, lot_size: 1250 })));
test("NG on 24 Dec: the reference stays the December future while the option series comes from Upstox's own option list (January, 21 Jan 27); no mini / lite request", async () => {
  const jan = optionContracts("MCX_FO|581135", "2027-01-21", "J");
  upstox({ NATURALGAS: [NGMINI_DEC, NG_DEC, NGMINI_JAN, NGLITE_JAN, NG_JAN] }, (url) => {
    const q = new URL(url.replace("|", "%7C")).searchParams;
    const key = decodeURIComponent(q.get("instrument_key") ?? "");
    if (url.includes("option/contract")) {
      // the December series has already expired (none listed on 26 Dec in Upstox's list)
      const data = key === "MCX_FO|581135" ? jan.filter((c) => !q.get("expiry_date") || c.expiry === q.get("expiry_date")) : [];
      return new Response(JSON.stringify({ status: "success", data }), { status: 200 });
    }
    if (url.includes("market-quote/quotes")) {
      const data = Object.fromEntries(key.split(",").map((k) => [k, { instrument_token: k, last_price: 10, oi: 100, volume: 50, depth: { buy: [{ price: 9.9 }], sell: [{ price: 10.1 }] } }]));
      return new Response(JSON.stringify({ status: "success", data }), { status: 200 });
    }
    return null;
  });
  vi.resetModules();
  const up = await import("../../src/upstox");
  const { resolveOptionChainAcrossFutures, resolveOptionExpiryCandidates } = await import("../../src/optionChain");
  const ref = await up.getNearestFuture("t", "NATURALGAS");
  expect(ref?.trading_symbol).toBe("NATURALGAS FUT 28 DEC 26");
  const r = await resolveOptionChainAcrossFutures("t", "NATURALGAS", ref!, 326, []);
  expect(r.fut.trading_symbol).toBe("NATURALGAS FUT 25 JAN 27");
  expect(r.expiry).toBe("2027-01-21"); // the option series' own expiry -- not the future's 25 Jan, not December
  expect(r.chain?.map((row) => row.strike_price)).toEqual([320, 325, 330]);
  expect(r.chain?.every((row) => row.call_options && row.put_options)).toBe(true);
  expect((await up.getNearestFuture("t", "NATURALGAS"))?.trading_symbol).toBe("NATURALGAS FUT 28 DEC 26"); // reference unchanged
  expect(calls.some((u) => /578250|581136|598357/.test(u))).toBe(false);
  // Crude Oil: the options expiry is the series' own (15 Jan), not the future's (19 Jan)
  upstox({}, (url) => (url.includes("option/contract") ? new Response(JSON.stringify({ status: "success", data: [{ expiry: "2027-01-15", instrument_key: "MCX_FO|C1", strike_price: 7550, instrument_type: "CE" }] }), { status: 200 }) : null));
  expect(await resolveOptionExpiryCandidates("t", { instrument_key: CR_JAN.instrument_key, expiry: "2027-01-19", trading_symbol: CR_JAN.trading_symbol })).toEqual(["2027-01-15"]);
});
