// Radar paper log: real quotes only, at the right moments, nothing invented. Made-up prices and quotes -- never results.
import { describe, expect, test } from "vitest";
import type { OptionsAnalytics } from "../types";
import { b76 } from "../utils/strategy/black76";
import { DEFAULT_COSTS } from "../utils/strategy/costs";
import { chargesFor } from "../utils/aiBest/target";
import { sessionDayNumber } from "../utils/mcxSession";
import type { TrackedOpp } from "../utils/aiBestRadar/lifecycle";
import { PAPER_KEEP_DAYS, PAPER_SESSION_MAX, closeEarlier, futPricesOf, istStamp, paperCsv, paperNet, paperStep, type PaperInput, type PaperRow } from "../utils/aiBestRadar/paper";
import { pickOption } from "../utils/aiBest/options";
import { createPaperStore, paperKey } from "../store/aiBestPaperStore";
import { memoryKv, type DeviceKv } from "../utils/deviceKv";

const NOW = Date.parse("2026-12-22T08:30:00Z"); // Tuesday 14:00 IST, MCX open
const MIN = 60_000;
const EXPIRY = "2027-01-15";
const SESSION = sessionDayNumber(NOW);

function chain(F: number, opts: { expiry?: string; bump?: number } = {}): OptionsAnalytics {
  const T = 15 / 252;
  const rows = Array.from({ length: 11 }, (_, i) => {
    const K = Math.round(F / 50) * 50 + (i - 5) * 50;
    const leg = (call: boolean) => {
      const p = b76(F, K, T, 0.35, call) + (opts.bump ?? 0);
      return { ltp: p, oi: 8000, iv: 35, volume: 5000, change: 0, changePercent: 0, bid: p * 0.998, ask: p * 1.002 };
    };
    return { strike: K, call: leg(true), put: leg(false) };
  });
  return { symbol: "CRUDEOIL", tradingSymbol: "CRUDEOIL FUT", expiry: opts.expiry ?? EXPIRY, spot: F, atmStrike: null, pcr: null, bias: "neutral", support: null, resistance: null, maxPain: null, rows } as unknown as OptionsAnalytics;
}

function opp(over: Partial<TrackedOpp> = {}): TrackedOpp {
  return { id: "CR-1400-CE-AB12", item: { side: "CE", kind: "supportBounce" } as TrackedOpp["item"], life: "EARLY", carried: false, session: SESSION, firstSeen: NOW, listedAt: NOW, lastSeen: NOW, lifeAt: NOW, confirmedAt: null, refPrice: null, t1: null, t2: null, t1Hit: false, invalidation: 5950, checkedTo: NOW, note: "", ...over };
}

const pass = (now: number, list: TrackedOpp[], over: Partial<PaperInput> = {}): PaperInput => ({ sym: "CRUDEOIL", now, session: SESSION, live: true, list, price: 6000, futContract: "CRUDEOIL FUT 19 JAN 27", chain: chain(6000), chainAt: now - 20_000, ...over });

/** CSV rows as any spreadsheet reads them (a quoted cell may hold commas and doubled quotes). */
function parseCsv(s: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (s[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n") {
      row.push(cell);
      out.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell || row.length) out.push([...row, cell]);
  return out;
}

describe("radar paper log", () => {
  test("first live pass: the real quote of the radar's own contract, with the pass and quote times", () => {
    const rows = paperStep([], pass(NOW, [opp()]))!;
    expect(rows).toHaveLength(1);
    const r = rows[0];
    expect(r.option).not.toBeNull();
    expect(r.option!.usable).toBe(true);
    expect(r.option!.expiry).toBe(EXPIRY);
    const leg = chain(6000).rows.find((x) => x.strike === r.option!.strike)!.call;
    expect(r.caps.seen).toEqual({ at: NOW, fut: 6000, bid: leg.bid, ask: leg.ask, ltp: leg.ltp, quoteAt: NOW - 20_000, note: null });
    expect(r.done).toBe(false);
  });

  test("nothing is recorded while the page is not live, and the same pass twice changes nothing", () => {
    expect(paperStep([], pass(NOW, [opp()], { live: false }))).toBeNull();
    const rows = paperStep([], pass(NOW, [opp()]))!;
    expect(paperStep(rows, pass(NOW, [opp()]))).toBeNull();
  });

  test("a detection the page was not live for is MISSED, never filled in later", () => {
    // listed 40 minutes ago by the rebuild after a reload: the page was not there to see a quote
    const old = opp({ firstSeen: NOW - 40 * MIN, listedAt: NOW - 40 * MIN });
    const r = paperStep([], pass(NOW, [old]))![0];
    expect(r.caps.seen).toMatchObject({ at: NOW - 40 * MIN, bid: null, ask: null, ltp: null, quoteAt: null });
    expect(r.caps.seen!.note).toMatch(/^missed/);
    // the detector's own time is old (e.g. a retest of an earlier touch) but the radar listed it just now: quoted
    const late = paperStep([], pass(NOW, [opp({ firstSeen: NOW - 45 * MIN, listedAt: NOW - MIN })]))![0];
    expect(late.caps.seen).toMatchObject({ at: NOW, note: null });
    expect(late.caps.seen!.ask).not.toBeNull();
    // a stale chain inside the window: wait, do not quote
    const s = paperStep([], pass(NOW, [opp()], { chainAt: NOW - 5 * MIN }))!;
    expect(s[0].caps.seen).toBeUndefined();
  });

  test("timed moments quote the SAME contract after the price moved; outside the window they are missed", () => {
    let rows = paperStep([], pass(NOW, [opp()]))!;
    const strike = rows[0].option!.strike;
    rows = paperStep(rows, pass(NOW + 5 * MIN + 30_000, [opp()], { price: 6120, chain: chain(6120) }))!;
    const leg = chain(6120).rows.find((x) => x.strike === strike)!.call;
    expect(rows[0].option!.strike).toBe(strike);
    expect(rows[0].caps.m5).toMatchObject({ fut: 6120, bid: leg.bid, ask: leg.ask, note: null });
    // the next pass is 8 minutes after the 15-minute moment: missed, not quoted
    rows = paperStep(rows, pass(NOW + 23 * MIN, [opp()]))!;
    expect(rows[0].caps.m15!.note).toMatch(/^missed/);
    expect(rows[0].caps.m15!.bid).toBeNull();
  });

  test("confirmation and ending are recorded; the record closes when every moment is settled", () => {
    let rows = paperStep([], pass(NOW, [opp()]))!;
    rows = paperStep(rows, pass(NOW + 3 * MIN, [opp({ life: "CONFIRMED", confirmedAt: NOW + 2 * MIN, lifeAt: NOW + 2 * MIN, t1: 6030, t2: 6060 })]))!;
    expect(rows[0].caps.confirmed).toMatchObject({ at: NOW + 3 * MIN, note: null });
    expect(rows[0].t1).toBe(6030);
    for (const k of [5, 15, 30, 60]) rows = paperStep(rows, pass(NOW + k * MIN + 15_000, [opp({ life: "CONFIRMED", confirmedAt: NOW + 2 * MIN, lifeAt: NOW + 2 * MIN })]))!;
    expect(rows[0].done).toBe(false);
    rows = paperStep(rows, pass(NOW + 61 * MIN, [opp({ life: "INVALIDATED", confirmedAt: NOW + 2 * MIN, lifeAt: NOW + 61 * MIN - 30_000 })]))!;
    expect(rows[0].caps.end).toMatchObject({ at: NOW + 61 * MIN });
    expect(rows[0].done).toBe(true);
    expect(paperStep(rows, pass(NOW + 70 * MIN, []))).toBeNull();
  });

  test("a new expiry in the chain or a strike outside its window gives no quote, with the reason", () => {
    let rows = paperStep([], pass(NOW, [opp()]))!;
    rows = paperStep(rows, pass(NOW + 5 * MIN, [opp()], { chain: chain(6000, { expiry: "2027-02-16" }) }))!;
    expect(rows[0].caps.m5).toMatchObject({ bid: null, ask: null });
    expect(rows[0].caps.m5!.note).toMatch(/2027-02-16 expiry/);
    rows = paperStep(rows, pass(NOW + 15 * MIN, [opp()], { price: 7000, chain: chain(7000) }))!;
    expect(rows[0].caps.m15!.note).toMatch(/no longer in the chain/);
  });

  test("previous-session warnings are not followed; an earlier session's open record is closed as missed", () => {
    expect(paperStep([], pass(NOW, [opp({ carried: true })]))).toBeNull();
    const rows = paperStep([], pass(NOW, [opp()]))!;
    const next = paperStep(rows, pass(NOW + 86_400_000, [], { session: SESSION + 1 }))!;
    expect(next[0].done).toBe(true);
    expect(next[0].caps.m5!.note).toBe("missed: the session ended first");
  });

  test("export: IST times, quotes as recorded, paper net per lot after all charges; blanks where a quote is missing", () => {
    let rows = paperStep([], pass(NOW, [opp()]))!;
    rows = paperStep(rows, pass(NOW + 15 * MIN, [opp()], { price: 6040, chain: chain(6040) }))!;
    const r = rows[0];
    const buy = r.caps.seen!.ask!;
    const sell = r.caps.m15!.bid!;
    const want = Math.round(((sell - buy) * 100 - chargesFor(buy, sell, 100, DEFAULT_COSTS)) * 100) / 100;
    expect(paperNet(r, "seen", "m15", 100, DEFAULT_COSTS)).toBe(want);
    expect(paperNet(r, "seen", "m30", 100, DEFAULT_COSTS)).toBeNull();
    const csv = paperCsv(rows, () => 100, DEFAULT_COSTS).trim().split("\n");
    expect(csv).toHaveLength(2);
    const head = csv[0].split(",");
    const row = csv[1].split(",");
    const col = (name: string) => row[head.indexOf(name)];
    expect(col("detected_ist")).toBe("2026-12-22 14:00:00");
    expect(col("first_listed_ist")).toBe("2026-12-22 14:00:00");
    expect(col("seen_quote_ist")).toBe("2026-12-22 13:59:40");
    expect(Number(col("seen_ask"))).toBe(buy);
    expect(Number(col("paper_net_rs_buy_seen_ask_sell_m15_bid"))).toBe(want);
    expect(col("paper_net_rs_buy_seen_ask_sell_m30_bid")).toBe("");
    expect(istStamp(null)).toBe("");
  });

  test("safety limit: past PAPER_SESSION_MAX records for a market in one session no new ones are added; nothing is dropped", () => {
    const base: PaperRow = paperStep([], pass(NOW, [opp()]))![0];
    const full: PaperRow[] = Array.from({ length: PAPER_SESSION_MAX }, (_, i) => ({ ...base, id: `CR-X-${i}` }));
    const out = paperStep(full, pass(NOW, [opp({ id: "CR-NEW" }), opp({ id: "CR-X-7" })]));
    expect(out === null || out.length === PAPER_SESSION_MAX).toBe(true);
    expect((out ?? full).some((r) => r.id === "CR-NEW")).toBe(false);
    // another session (or the other market) is not affected
    const other = paperStep(full, pass(NOW + 86_400_000, [opp({ id: "CR-NEW", session: SESSION + 1 })], { session: SESSION + 1 }))!;
    expect(other.filter((r) => r.session === SESSION + 1).map((r) => r.id)).toEqual(["CR-NEW"]);
    expect(other).toHaveLength(PAPER_SESSION_MAX + 1);
  });

  test("the alert's trigger, key level and frame price are kept as the radar described them, with the minute they are from", () => {
    const trigger = "5m close above 6010.00 after the retest of PDH, the prior day's high";
    const item = { side: "CE", kind: "zoneBreak", trigger, triggerPrice: 6010, price: 6012.5, level: { price: 6005, label: "PDH", strength: 3 } } as unknown as TrackedOpp["item"];
    const rows = paperStep([], pass(NOW, [opp({ item })]))!;
    expect(rows[0].alert).toEqual({ trigger, triggerFut: 6010, alertFut: 6012.5, levelFut: 6005, levelLabel: "PDH", asOf: NOW });
    // listed while the page was not recording (a reload, stale data, the other market on screen): the radar updates an
    // opportunity's details on every pass, so these are from a later minute -- and the CSV says which, not the listing
    const later = paperStep([], pass(NOW, [opp({ item, firstSeen: NOW - 30 * MIN, listedAt: NOW - 30 * MIN, lastSeen: NOW - MIN })]))!;
    const [head, row] = parseCsv(paperCsv(later, () => 100, DEFAULT_COSTS));
    const col = (name: string) => row[head.indexOf(name)];
    expect(col("first_listed_ist")).toBe("2026-12-22 13:30:00");
    expect(col("alert_as_of_ist")).toBe("2026-12-22 13:59:00");
    expect(col("trigger")).toBe(trigger);
    expect([col("trigger_fut"), col("alert_fut"), col("level_fut"), col("level_label")]).toEqual(["6010", "6012.5", "6005", "PDH"]);
    // an alert without a key level: blank, nothing made up
    const bare = paperStep([], pass(NOW, [opp({ item: { ...item, level: null } })]))!;
    expect(bare[0].alert).toMatchObject({ levelFut: null, levelLabel: null });
  });

  test("every row says whose prices the futures columns are; the option's underlying future is named, its price never recorded", () => {
    // Natural Gas on 28 Dec 2026: the radar follows the December future while the options already follow January
    // (contract names as the production feeds reported them on 26 Dec 2026). This chain is priced off 312 while the
    // December future is at 300, and its "spot" field is 987.65: neither January figure may appear in the CSV.
    const jan = { ...chain(312, { expiry: "2027-01-21" }), symbol: "NATURALGAS", tradingSymbol: "NATURALGAS FUT 25 JAN 27", spot: 987.65 } as OptionsAnalytics;
    const ng = (now: number) => pass(now, [opp({ id: "NG-300-CE-AB12" })], { sym: "NATURALGAS", price: 300, futContract: "NATURALGAS FUT 28 DEC 26", chain: jan });
    let rows = paperStep([], ng(NOW))!;
    rows = paperStep(rows, ng(NOW + 5 * MIN + 20_000))!;
    expect(rows[0].option).toMatchObject({ underlying: "NATURALGAS FUT 25 JAN 27", fixedAt: NOW, expiry: "2027-01-21" });
    const implied = pickOption("NATURALGAS", "CE", jan, NOW - 20_000, 300, NOW).F; // the January price the options imply
    expect(Math.abs(implied! - 300)).toBeGreaterThan(5);
    const [head, row] = parseCsv(paperCsv(rows, () => 1250, DEFAULT_COSTS));
    const col = (name: string) => row[head.indexOf(name)];
    expect(col("futures_contract")).toBe("NATURALGAS FUT 28 DEC 26");
    expect(col("option_underlying_contract")).toBe("NATURALGAS FUT 25 JAN 27");
    expect(col("all_fut_columns_are_prices_of")).toBe("NATURALGAS FUT 28 DEC 26 = the radar's reference future; it is NOT this option's underlying future NATURALGAS FUT 25 JAN 27; that future's price is not recorded");
    expect(col("option_fixed_ist")).toBe("2026-12-22 14:00:00");
    expect([col("seen_fut"), col("m5_fut")]).toEqual(["300", "300"]);
    for (const cell of row) expect([987.65, implied]).not.toContain(Number(cell));
    expect(head.filter((h) => /underlying/.test(h))).toEqual(["option_underlying_contract"]);
    // the same contract: Crude Oil on Monday (its options follow the January future, which the radar also follows)
    const cr = paperStep([], pass(NOW, [opp()], { chain: { ...chain(6000), tradingSymbol: "CRUDEOIL FUT 19 JAN 27" } as OptionsAnalytics }))!;
    expect(futPricesOf(cr[0])).toBe("CRUDEOIL FUT 19 JAN 27 = the radar's reference future; it IS this option's underlying future");
    // no option fixed yet (no fresh chain); a record kept before the underlying's name and the alert were
    const none = paperStep([], pass(NOW, [opp()], { chainAt: NOW - 5 * MIN }))!;
    expect(futPricesOf(none[0])).toBe("CRUDEOIL FUT 19 JAN 27 = the radar's reference future; no option was fixed so the option's underlying future is unknown");
    const { underlying: _gone, ...older } = cr[0].option!;
    const old: PaperRow = { ...cr[0], option: older, alert: undefined };
    expect(futPricesOf(old)).toBe("CRUDEOIL FUT 19 JAN 27 = the radar's reference future; the option's underlying future was not recorded");
    const [h2, r2] = parseCsv(paperCsv([old], () => 100, DEFAULT_COSTS));
    for (const name of ["option_underlying_contract", "trigger", "trigger_fut", "alert_fut", "level_fut", "level_label", "alert_as_of_ist"]) expect(r2[h2.indexOf(name)]).toBe("");
    expect(r2[h2.indexOf("option_fixed_ist")]).toBe("2026-12-22 14:00:00");
  });

  test("a record takes prices and levels only from passes on its own futures contract", () => {
    let rows = paperStep([], pass(NOW, [opp()]))!; // CRUDEOIL FUT 19 JAN 27
    // the page's futures contract changed during the session: nothing of the other contract enters the record
    const other = pass(NOW + 5 * MIN + 20_000, [opp({ life: "CONFIRMED", confirmedAt: NOW + 5 * MIN, lifeAt: NOW + 5 * MIN, invalidation: 5990, t1: 6030, t2: 6060 })], { futContract: "CRUDEOILM FUT 19 JAN 27", price: 6003 });
    expect(paperStep(rows, other)).toBeNull();
    // a new opportunity on that contract gets its own record, with that contract's name
    const fresh = paperStep(rows, { ...other, list: [opp({ id: "CR-1402-CE-ZZ99" })] })!;
    expect(fresh.find((r) => r.id === "CR-1402-CE-ZZ99")).toMatchObject({ futContract: "CRUDEOILM FUT 19 JAN 27", caps: { seen: { fut: 6003 } } });
    expect(fresh.find((r) => r.id === "CR-1400-CE-AB12")).toBe(rows[0]);
    // back on its own contract inside the window: the moment is taken there
    rows = paperStep(rows, pass(NOW + 6 * MIN, [opp()]))!;
    expect(rows[0].caps.m5).toMatchObject({ at: NOW + 6 * MIN, fut: 6000, note: null });
    expect(rows[0]).toMatchObject({ invalidation: 5950, life: "EARLY", futContract: "CRUDEOIL FUT 19 JAN 27" });
  });

  test("export columns: the contract, option and alert details come before the moments; 89 columns, none twice", () => {
    const [head] = parseCsv(paperCsv([], () => 100, DEFAULT_COSTS));
    expect(head.slice(11, 30)).toEqual(["futures_contract", "option_underlying_contract", "all_fut_columns_are_prices_of", "option", "strike", "expiry", "option_usable_then", "option_note", "option_fixed_ist", "lot", "trigger", "trigger_fut", "alert_fut", "level_fut", "level_label", "alert_as_of_ist", "invalidation_fut", "t1_fut", "t2_fut"]);
    expect(head).toHaveLength(89);
    expect(new Set(head).size).toBe(89);
  });

  test("closing an earlier session keeps unchanged records as they are (only changed ones are written)", () => {
    const rows = paperStep([], pass(NOW, [opp()]))!;
    expect(closeEarlier(rows, SESSION)[0]).toBe(rows[0]);
    const closed = closeEarlier(rows, SESSION + 1);
    expect(closed[0]).not.toBe(rows[0]);
    expect(closed[0].done).toBe(true);
    expect(rows[0].done).toBe(false);
  });
});

describe("radar paper log on the device (one record per opportunity, not the shared localStorage)", () => {
  const load = async (kv: DeviceKv | null) => {
    const store = createPaperStore(kv);
    await store.getState().load(SESSION);
    return store;
  };

  test("nothing is recorded before the session's records are loaded; then each record is its own device entry", async () => {
    const kv = memoryKv();
    const store = createPaperStore(kv);
    store.getState().step(pass(NOW, [opp()])); // starts the load, records nothing
    expect(store.getState().rows).toHaveLength(0);
    await store.getState().load(SESSION);
    store.getState().step(pass(NOW, [opp()]));
    await new Promise((done) => setTimeout(done, 0)); // the write reports back after it lands
    const r = store.getState().rows[0];
    expect([...kv.data.keys()].filter((k) => k.startsWith("paper:"))).toEqual([paperKey(r)]);
    expect(kv.data.get("paper-check")).toBe(SESSION); // the load's test write
    expect(paperKey(r)).toMatch(/^paper:\d{6}:CRUDEOIL:CR-1400-CE-AB12$/);
    expect(kv.data.get(paperKey(r))).toEqual(r);
    expect(store.getState()).toMatchObject({ stored: 1, since: NOW, kept: true });
  });

  test("a reload continues the same records: captures kept, no duplicates, the next moment lands on the same record", async () => {
    const kv = memoryKv();
    const a = await load(kv);
    a.getState().step(pass(NOW, [opp()]));
    await Promise.resolve();
    const b = await load(kv); // the page reloaded
    expect(b.getState().rows).toEqual(a.getState().rows);
    b.getState().step(pass(NOW + 5 * MIN + 20_000, [opp()]));
    await Promise.resolve();
    const records = [...kv.data.entries()].filter(([k]) => k.startsWith("paper:"));
    expect(records).toHaveLength(1);
    const saved = records[0][1] as PaperRow;
    expect(saved.caps.seen).toEqual(a.getState().rows[0].caps.seen);
    expect(saved.caps.m5?.ask).not.toBeNull();
  });

  test("only records that changed are written", async () => {
    const kv = memoryKv();
    const writes: number[] = [];
    const counting: DeviceKv = { ...kv, put: (e) => (e.some((x) => x.key.startsWith("paper:")) && writes.push(e.length), kv.put(e)) };
    const store = await load(counting);
    store.getState().step(pass(NOW, [opp(), opp({ id: "CR-1401-PE-CD34", item: { side: "PE", kind: "sweep" } as TrackedOpp["item"] })]));
    store.getState().step(pass(NOW + 20_000, [opp(), opp({ id: "CR-1401-PE-CD34", item: { side: "PE", kind: "sweep" } as TrackedOpp["item"] })])); // nothing due
    store.getState().step(pass(NOW + 40_000, [opp({ life: "DEVELOPING" }), opp({ id: "CR-1401-PE-CD34", item: { side: "PE", kind: "sweep" } as TrackedOpp["item"] })]));
    expect(writes).toEqual([2, 1]);
  });

  test("records older than PAPER_KEEP_DAYS days are removed at load; the CSV has every record kept, earlier open ones closed as missed", async () => {
    const kv = memoryKv();
    const base = paperStep([], pass(NOW, [opp()]))![0];
    const old = { ...base, id: "CR-OLD", session: SESSION - PAPER_KEEP_DAYS - 1, firstSeen: NOW - 40 * 86_400_000, listedAt: NOW - 40 * 86_400_000 };
    const yest = { ...base, id: "CR-YEST", session: SESSION - 1, firstSeen: NOW - 86_400_000, listedAt: NOW - 86_400_000 };
    await kv.put([old, yest].map((r) => ({ key: paperKey(r), value: r })));
    const store = await load(kv);
    expect(kv.data.has(paperKey(old))).toBe(false);
    expect(kv.data.has(paperKey(yest))).toBe(true);
    expect(store.getState().rows).toHaveLength(0); // only this session's records are held in memory
    expect(store.getState()).toMatchObject({ stored: 1, since: NOW - 86_400_000 });
    store.getState().step(pass(NOW, [opp()]));
    const csv = (await store.getState().csv(() => 100, DEFAULT_COSTS)).trim().split("\n");
    expect(csv).toHaveLength(3);
    const head = csv[0].split(",");
    const line = csv.find((l) => l.startsWith("CR-YEST"))!.split(",");
    expect(line[head.indexOf("m5_note")]).toBe("missed: the session ended first");
    expect(csv.some((l) => l.startsWith("CR-1400-CE-AB12"))).toBe(true);
  });

  test("without device storage it works in page memory and says it is not kept; a failed write is reported, never thrown", async () => {
    const none = await load(null);
    expect(none.getState().kept).toBe(false);
    none.getState().step(pass(NOW, [opp()]));
    expect(none.getState().rows).toHaveLength(1);
    const failing: DeviceKv = { ...memoryKv(), put: async () => false };
    const f = await load(failing);
    expect(() => f.getState().step(pass(NOW, [opp()]))).not.toThrow();
    await new Promise((r) => setTimeout(r, 0));
    expect(f.getState().kept).toBe(false);
    expect(f.getState().rows).toHaveLength(1);
  });
});
