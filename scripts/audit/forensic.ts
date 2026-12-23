// Second-level forensic audit of Ai Happy (GitHub Actions only; audit only -- the app never runs this).
// Per market, the approved rule (EMA momentum, 4-hour candles, stop 1 ATR, target 1.5R; Crude CALL) and its
// PUT mirror. Natural Gas has no approved setting: the same rule is shown there for comparison only.
//   A  data construction: the yearly USDINR step in the harness's rupee prices, MCX full-closure holidays,
//      EIA reports moved by US holidays, a contract-roll gap diagnostic
//   B  look-ahead: every signal and every 10th 4-hour close recomputed from only the 5-minute candles known
//      at that moment (independent code); option volatility from the past only; entry and exit timing
//   C  execution reality: exact MCX expiry, smooth rupee prices, live timing, spread, slippage, IV shocks
//      (Black-76 MODELLED premiums -- no MCX option history exists)
//   D  loss autopsy, CALL and PUT apart: every losing trade in one of the requested categories
//   E  walk-forward by period, year, volatility and market regime, with confidence intervals; concentration
// Prints aggregates and loser rows without prices (the logs are public). LAB_MARKET · LAB_FROM / LAB_TO · LAB_SYNTH=1

import type { Bar } from "../../frontend/src/utils/strategy/series";
import { buildCtx } from "../../frontend/src/utils/strategy/context";
import { easternToInstant } from "../../frontend/src/utils/timeProfileEngine";
import { VALIDATED } from "../../frontend/src/utils/strategy/validated";
import { buildMarket } from "./market";
import { configKey, configSignals } from "./candidates";
import { dailyBars, tfBars } from "./existing";
import { daily, emaMomentum, fourHour, lowerBound, realizedIv, replay, type Calendar, type Own, type OwnSig, type ReplayOpt } from "./indep";
import { mcxOptionExpiryAfter, nymexExpiry, usHolidays } from "./expiry";
import { LOT, type Sym } from "./model";
import { loadMarket } from "./load";
import { fxSteps, smoothFx } from "./fx";
import { boot, classifyLoss, dayOf, istText, ivRankByDay, LOSS_RULES, regimeByDay, stats, STRESS_ONLY, wilson, yearOf, type LossRow, type Stats } from "./forensicLib";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as Sym;
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const SYNTH = process.env.LAB_SYNTH === "1";
const IST_MS = 5.5 * 3600_000;
const MIN = 60_000;
const DAY = 86_400_000;
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);
const say = (s = "") => console.log(s);
const CFG = VALIDATED.find((c) => c.sym === "CRUDEOIL")!;
const P = { stopAtr: CFG.stopAtr, targetR: CFG.targetR };
const PERIODS: [string, number, number][] = [
  ["2017–20 (train)", 2017, 2020],
  ["2021–22 (validation)", 2021, 2022],
  ["2023–26 (test)", 2023, 2026],
];
const SIDES = ["CE", "PE"] as const;
const sideName = (s: "CE" | "PE") => (s === "CE" ? "CALL" : "PUT");
const rs = (n: number | null) => (n === null ? "—" : `${n < 0 ? "−" : ""}₹${Math.abs(Math.round(n)).toLocaleString("en-IN")}`);
const pfT = (s: Stats) => (!s.n ? "—" : s.pf === null ? (s.net > 0 ? "∞" : "—") : String(s.pf));
const inYears = <T extends { openAt: number }>(t: T[], y0: number, y1: number) => t.filter((x) => yearOf(x.openAt) >= y0 && yearOf(x.openAt) <= y1);
const nets = (t: { net: number }[]) => t.map((x) => x.net);
const cell = (t: { net: number }[]) => {
  const s = stats(nets(t));
  return !s.n ? "0" : `${s.n} · ${s.wr}% · ${pfT(s)} · ${rs(s.avg)} · ${rs(s.net)} · ${rs(s.dd)}`;
};

interface DataSet {
  name: string;
  bars: Bar[];
  cal: Calendar;
  iv: number[];
  sigs: OwnSig[];
  harness: Map<number, { side: "CE" | "PE"; stop: number; target: number }>;
  c4: Bar[];
  days: Bar[];
  perYear: number;
}

function dataset(name: string, bars: Bar[], eventBlock: Uint8Array, releases: number[], from: number): DataSet {
  const ts = bars.map((b) => b.t);
  const m = buildMarket(SYM, bars, releases);
  const cal: Calendar = { ts, closeAt: m.closeAt, day: m.day, eventBlock };
  const c4 = fourHour(bars);
  const days = daily(bars);
  const { sigs } = emaMomentum(c4, days, from, P.stopAtr, P.targetR);
  const x = buildCtx(tfBars(bars, 240), 240, { bars: dailyBars(bars), tf: 1440 });
  const hs = configSignals(x, { key: configKey(CFG.id, 240, P), id: CFG.id, tf: 240, p: P }, from);
  const harness = new Map(hs.map((s) => [s.at, { side: s.side, stop: s.stop!, target: s.target! }]));
  const perYear = (bars.length / new Set(bars.map((b) => dayOf(b.t))).size) * 252;
  return { name, bars, cal, iv: realizedIv(bars, SYM), sigs, harness, c4, days, perYear };
}

const run = (d: DataSet, side: "CE" | "PE", o: ReplayOpt = {}) => replay(d.bars, d.cal, d.iv, SYM, d.sigs.filter((s) => s.side === side), o);

async function main() {
  log(`loading ${SYM}`);
  const L = await loadMarket(SYM, FROM, TO, SYNTH, log);
  const T = dataset("as tested", L.bars, L.m.eventBlock, L.releases, L.from);
  const S = dataset("smooth USDINR", smoothFx(L.bars), L.m.eventBlock, L.releases, L.from);
  const lastYear = yearOf(L.bars[L.bars.length - 1].t);
  const exact = (ms: number) => mcxOptionExpiryAfter(ms, SYM);
  const LIVE: ReplayOpt = { expiryFn: exact, entryDelay: 1, exitNextOpen: true };
  const out: Record<string, unknown> = { sym: SYM, synthetic: SYNTH, to: TO, candles: L.bars.length };
  say(`# Forensic audit — ${SYM}${SYNTH ? " — ⚠️ SYNTHETIC PRICES (harness test, NOT a result)" : ""}`);
  say();
  say(`${L.bars.length.toLocaleString("en-IN")} five-minute candles to ${TO}. Rule: EMA momentum (EMA 20 > 50 with RSI crossing 55; PUT mirror at 45; daily trend not against), 4-hour candles, stop ${P.stopAtr} ATR, target ${P.targetR}R, stop to cost at 1R, out 15 min before the close. ${SYM === "CRUDEOIL" ? "CALL is the approved side; PUT is shown for comparison." : "NOT approved for this market: shown for comparison only."} Option prices are MODELLED (Black-76); no MCX option history exists. Cells: calls · won % · PF · ₹/call · net ₹ · max DD ₹ (one lot, after spread and all charges).`);
  say();

  // ======================= A. data construction =======================
  say("## A. Data construction");
  say();
  const steps = fxSteps(yearOf(L.bars[0].t), lastYear);
  say(`**A1. The harness's rupee prices jump every 1 January** (each year is scaled by that year's average USDINR): ${steps.map(([y, p]) => `${y} ${p > 0 ? "+" : ""}${p}%`).join(" · ")}. A real MCX contract has no such jump.`);
  say();
  const key = (s: OwnSig) => `${s.at}|${s.side}`;
  const kt = new Set(T.sigs.map(key));
  const ks = new Set(S.sigs.map(key));
  const onlyT = T.sigs.filter((s) => !ks.has(key(s)));
  const onlyS = S.sigs.filter((s) => !kt.has(key(s)));
  const early = (at: number) => new Date(at + IST_MS).getUTCMonth() < 2;
  say(`**A2. Signals with and without the step:** ${T.sigs.length} vs ${S.sigs.length}; only with the step ${onlyT.length} (${onlyT.filter((s) => early(s.at)).length} in Jan–Feb; CALL ${onlyT.filter((s) => s.side === "CE").length}, PUT ${onlyT.filter((s) => s.side === "PE").length}); only without it ${onlyS.length} (${onlyS.filter((s) => early(s.at)).length} in Jan–Feb; CALL ${onlyS.filter((s) => s.side === "CE").length}, PUT ${onlyS.filter((s) => s.side === "PE").length}).`);
  say();
  const fxRows: unknown[] = [];
  say("| Side · period | With the step (as tested) | Without the step | Jan–Feb trades with / without |\n|---|---|---|---|");
  for (const side of SIDES) {
    const a = run(T, side);
    const b = run(S, side);
    for (const [n, y0, y1] of [...PERIODS, ["All years", 2017, 2026] as [string, number, number]]) {
      const ea = inYears(a, y0, y1).filter((t) => early(t.openAt));
      const eb = inYears(b, y0, y1).filter((t) => early(t.openAt));
      say(`| ${sideName(side)} ${n} | ${cell(inYears(a, y0, y1))} | ${cell(inYears(b, y0, y1))} | ${ea.length} (${rs(stats(nets(ea)).net)}) / ${eb.length} (${rs(stats(nets(eb)).net)}) |`);
      fxRows.push([side, n, stats(nets(inYears(a, y0, y1))), stats(nets(inYears(b, y0, y1))), ea.length, stats(nets(ea)).net, eb.length, stats(nets(eb)).net]);
    }
    const byY = (t: Own[]) => Object.fromEntries([...new Set(t.map((x) => yearOf(x.openAt)))].sort().map((y) => [y, stats(nets(inYears(t, y, y))).net]));
    const ya = byY(a);
    const yb = byY(b);
    say(`| ${sideName(side)} by year (net with → without) | ${Object.keys({ ...ya, ...yb }).map((y) => `${y}: ${rs(ya[y] ?? 0)} → ${rs(yb[y] ?? 0)}`).join(" · ")} | | |`);
  }
  say();
  out.fx = { steps, onlyTested: onlyT.length, onlySmooth: onlyS.length, rows: fxRows };

  // A3. MCX full-closure days (both sessions shut): 26 Jan, 15 Aug, 2 Oct, 25 Dec and Good Friday.
  const closed = (ms: number) => {
    const d = new Date(ms + IST_MS);
    const mo = d.getUTCMonth() + 1;
    const dd = d.getUTCDate();
    if ((mo === 1 && dd === 26) || (mo === 8 && dd === 15) || (mo === 10 && dd === 2) || (mo === 12 && dd === 25)) return true;
    const utcDay = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), dd);
    return d.getUTCDay() === 5 && (mo === 3 || mo === 4) && usHolidays(d.getUTCFullYear()).has(utcDay);
  };
  const closedSessions = new Set(L.bars.filter((b) => closed(b.t)).map((b) => dayOf(b.t))).size;
  const holiday: unknown[] = [];
  const hparts: string[] = [];
  for (const side of SIDES) {
    const a = run(T, side).filter((t) => closed(t.openAt));
    holiday.push([side, a.length, stats(nets(a)).net]);
    hparts.push(`${sideName(side)} ${a.length} trades (${rs(stats(nets(a)).net)})`);
  }
  say(`**A3. MCX full-closure days** (26 Jan, 15 Aug, 2 Oct, 25 Dec, Good Friday; both sessions shut): the data holds ${closedSessions} such sessions; trades on them: ${hparts.join(", ")}. Festival holidays that close only the morning session are not modelled (no reliable list offline).`);
  say();
  out.holidays = { closedSessions, trades: holiday };

  // A4. EIA reports moved by a US holiday (approximate rule): crude Wednesday 10:30 -> Thursday 11:00 ET when a holiday falls Mon-Wed;
  // gas Thursday 10:30 -> Friday 10:30 ET when one falls Mon-Thu (Thanksgiving week: Wednesday 12:00 ET).
  const moved: number[] = [];
  for (let y = yearOf(L.bars[0].t); y <= lastYear; y++) {
    for (const h of usHolidays(y)) {
      const wd = new Date(h).getUTCDay();
      if (wd === 0 || wd === 6) continue;
      const monday = h - (wd - 1) * DAY;
      const at = (offset: number, hh: number, mm: number) => {
        const d = new Date(monday + offset * DAY);
        return easternToInstant(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), hh, mm);
      };
      if (SYM === "CRUDEOIL" && wd <= 3) moved.push(at(3, 11, 0));
      if (SYM === "NATURALGAS" && wd <= 4) moved.push(new Date(h).getUTCMonth() === 10 && wd === 4 ? at(2, 12, 0) : at(4, 10, 30));
    }
  }
  const nearMoved = (ms: number) => moved.some((r) => ms >= r - 30 * MIN && ms <= r + 15 * MIN);
  const eia: unknown[] = [];
  const eparts: string[] = [];
  for (const side of SIDES) {
    const a = run(T, side).filter((t) => nearMoved(t.openAt));
    eia.push([side, a.length, stats(nets(a)).net]);
    eparts.push(`${sideName(side)} ${a.length} (${rs(stats(nets(a)).net)})`);
  }
  say(`**A4. EIA reports moved by a US holiday** (approximate rule, ${moved.length} moved reports): trades entered from 30 min before to 15 min after a moved report, which the backtest's fixed weekly window does not block: ${eparts.join(", ")}.`);
  say();
  out.eia = { moved: moved.length, trades: eia };

  // A5. Session-open gaps by distance to the NYMEX last trading day (a contract roll in the CFD would show as a spike).
  const gapBy = new Map<number, { n: number; sum: number; big: number }>();
  for (let i = 1; i < L.bars.length; i++) {
    if (T.cal.day[i] === T.cal.day[i - 1]) continue;
    const t = L.bars[i].t;
    const d = new Date(t + IST_MS);
    if (d.getUTCMonth() === 0 && d.getUTCDate() <= 7) continue; // the FX step, reported in A1
    let exp = nymexExpiry(SYM, d.getUTCFullYear(), d.getUTCMonth() + 1);
    if (dayOf(t) - dayOf(exp - IST_MS) > 7) {
      const nx = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      exp = nymexExpiry(SYM, nx.getUTCFullYear(), nx.getUTCMonth() + 1);
    }
    const off = Math.max(-12, Math.min(8, dayOf(t) - dayOf(exp - IST_MS)));
    const g = Math.abs(L.bars[i].o / L.bars[i - 1].c - 1);
    const x = gapBy.get(off) ?? { n: 0, sum: 0, big: 0 };
    x.n++;
    x.sum += g;
    if (g > 0.015) x.big++;
    gapBy.set(off, x);
  }
  const gapRows = [...gapBy.entries()].sort((a, b) => a[0] - b[0]).map(([off, x]) => [off, x.n, Math.round((x.sum / x.n) * 10000) / 100, x.big]);
  say(`**A5. Session-open gaps by calendar days from the NYMEX last trading day** (offset: mean |gap| % · gaps over 1.5%): ${gapRows.map(([o, , mean, big]) => `${o}: ${mean} · ${big}`).join(" | ")}. A contract roll inside the price series would show as a spike at one offset.`);
  say();
  out.gaps = gapRows;
  log("A done");

  // ======================= B. look-ahead and timestamps =======================
  say("## B. Look-ahead and timestamp checks");
  say();
  {
    const n = L.bars.length;
    const k4 = new Float64Array(n);
    const start4 = new Float64Array(n);
    const kd = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const t = L.bars[i].t;
      const ist = new Date(t + IST_MS);
      const since9 = ist.getUTCHours() * 60 + ist.getUTCMinutes() - 540;
      kd[i] = dayOf(t);
      k4[i] = kd[i] * 8 + Math.floor(since9 / 240);
      start4[i] = t - (since9 % 240) * MIN;
    }
    const prefixBars = (k: number) => {
      const c4: Bar[] = [];
      const dd: Bar[] = [];
      for (let i = 0; i < k; i++) {
        const b = L.bars[i];
        if (!c4.length || k4[i] !== k4[i - 1]) c4.push({ t: start4[i], o: b.o, h: b.h, l: b.l, c: b.c, v: b.v });
        else {
          const x = c4[c4.length - 1];
          x.h = Math.max(x.h, b.h);
          x.l = Math.min(x.l, b.l);
          x.c = b.c;
          x.v += b.v;
        }
        if (!dd.length || kd[i] !== kd[i - 1]) dd.push({ ...b });
        else {
          const x = dd[dd.length - 1];
          x.h = Math.max(x.h, b.h);
          x.l = Math.min(x.l, b.l);
          x.c = b.c;
          x.v += b.v;
        }
      }
      return { c4, dd };
    };
    const tests = new Set<number>(T.harness.keys());
    T.c4.forEach((b, i) => {
      const at = b.t + 240 * MIN;
      if (i % 10 === 0 && at >= L.from) tests.add(at);
    });
    let same = 0, sigs = 0, missing = 0, extra = 0, differ = 0;
    const bad: string[] = [];
    for (const at of [...tests].sort((a, b) => a - b)) {
      const k = lowerBound(T.cal.ts, at);
      const { c4, dd } = prefixBars(k);
      const own = emaMomentum(c4, dd, L.from, P.stopAtr, P.targetR).sigs.find((s) => s.at === at) ?? null;
      const h = T.harness.get(at) ?? null;
      if (h) sigs++;
      if (!h && !own) same++;
      else if (h && own && h.side === own.side && Math.abs(h.stop - own.stop) <= 0.011 && Math.abs(h.target - own.target) <= 0.011) same++;
      else {
        if (h && !own) missing++;
        else if (!h && own) extra++;
        else differ++;
        if (bad.length < 10) bad.push(istText(at));
      }
    }
    say(`**B1. Truncation test (independent code, 5-minute candles known at the decision only):** ${tests.size} four-hour closes (all ${sigs} harness signals + every 10th close). Same decision, side, stop and target: **${same} of ${tests.size}**; harness signal missing when truncated ${missing}; extra when truncated ${extra}; different ${differ}.${bad.length ? ` First differences: ${bad.join(", ")}.` : ""} The daily trend uses only days that had ended; a 4-hour candle is built only from 5-minute candles that had finished.`);
    say();
    out.truncation = { tests: tests.size, sigs, same, missing, extra, differ, bad };
    log("B1 done");

    // B2. Option volatility from the past only: recomputed on candles before entry.
    const tr = [...run(T, "CE"), ...run(T, "PE")];
    let maxRel = 0;
    let sumRel = 0;
    let over = 0;
    for (const t of tr) {
      const ivp = realizedIv(L.bars.slice(0, t.e), SYM)[t.e - 1];
      const rel = Math.abs(ivp / T.iv[t.e - 1] - 1);
      maxRel = Math.max(maxRel, rel);
      sumRel += rel;
      if (rel > 0.005) over++;
    }
    say(`**B2. Option volatility known before entry:** recomputed from the candles before each of ${tr.length} entries: mean difference ${((sumRel / Math.max(1, tr.length)) * 100).toFixed(3)}%, largest ${(maxRel * 100).toFixed(3)}%, over 0.5% on ${over}. Any difference comes from the annualizing constant (candles per session averaged over the WHOLE sample — a minor look-ahead in the volatility model).`);
    say();
    out.ivTruncation = { trades: tr.length, meanRel: sumRel / Math.max(1, tr.length), maxRel, over };

    // B3. Entry, completeness and exit timing.
    let entryOk = 0, incomplete = 0, gapStops = 0, bothTouch = 0, exitOk = 0;
    for (const t of tr) {
      const e0 = lowerBound(T.cal.ts, t.at);
      if (t.e === e0 && t.openAt >= t.at && t.openAt - t.at <= 15 * MIN && T.cal.day[t.e] === T.cal.day[t.e - 1]) entryOk++;
      if (L.bars[e0 - 1].t !== t.at - 5 * MIN) incomplete++;
      if (t.j >= t.e && t.closeAt <= T.cal.closeAt[t.e] - 10 * MIN && T.cal.day[t.j] === T.cal.day[t.e]) exitOk++;
      const dir = t.side === "CE" ? 1 : -1;
      const b = L.bars[t.j];
      if (t.outcome === "stop" || t.outcome === "breakeven") {
        const lvl = t.outcome === "breakeven" ? t.F0 : t.sig.stop;
        if (t.j > t.e && dir * (b.o - lvl) <= 0) gapStops++;
        else if (dir * ((dir > 0 ? b.h : b.l) - t.sig.target) >= 0) bothTouch++;
      }
    }
    say(`**B3. Entry and exit timing (${tr.length} trades):** entered at the open of the first 5-minute candle after the 4-hour close, same session, within 15 min: ${entryOk}; signal candle missing its last 5-minute candle (a live call would wait for it): ${incomplete}; exits after entry, same session, by the 15-minute cut: ${exitOk}. Stops filled at an opening gap beyond the stop (worse fill): ${gapStops}. Candles touching both stop and target, booked as the stop (conservative): ${bothTouch}.`);
    say();
    out.timing = { trades: tr.length, entryOk, incomplete, exitOk, gapStops, bothTouch };
  }
  log("B done");

  // ======================= C. execution reality grid =======================
  say("## C. Execution reality (modelled option prices)");
  say();
  type Scen = { key: string; label: string; d: DataSet; o: ReplayOpt };
  const SCEN: Scen[] = [
    { key: "tested", label: "As tested (approximate expiry, yearly USDINR)", d: T, o: {} },
    { key: "exact", label: "Exact MCX expiry rule", d: T, o: { expiryFn: exact } },
    { key: "fx", label: "Smooth USDINR (no 1 January step)", d: S, o: {} },
    { key: "corr", label: "Corrected data: exact expiry + smooth USDINR", d: S, o: { expiryFn: exact } },
    { key: "live", label: "Corrected + live timing (entry 5 min late, exits at the next candle's open)", d: S, o: LIVE },
    { key: "liq", label: "Corrected live + 2× spread + 1 tick slippage each side", d: S, o: { ...LIVE, spreadMult: 2, slip: 1 } },
    { key: "spr3", label: "Corrected live + 3× spread", d: S, o: { ...LIVE, spreadMult: 3 } },
    { key: "slip3", label: "Corrected live + 3 ticks slippage each side", d: S, o: { ...LIVE, slip: 3 } },
    { key: "late10", label: "Corrected live, entry 10 min late", d: S, o: { ...LIVE, entryDelay: 2 } },
    { key: "crush", label: "Corrected live, IV 10% lower at exit", d: S, o: { ...LIVE, exitIvMult: 0.9 } },
    { key: "pop", label: "Corrected live, IV 10% higher at exit", d: S, o: { ...LIVE, exitIvMult: 1.1 } },
    { key: "ivlo", label: "Corrected live, IV level −20%", d: S, o: { ...LIVE, ivMult: 0.8 } },
    { key: "ivhi", label: "Corrected live, IV level +20%", d: S, o: { ...LIVE, ivMult: 1.2 } },
  ];
  const res = new Map<string, Record<"CE" | "PE", Own[]>>();
  for (const s of SCEN) res.set(s.key, { CE: run(s.d, "CE", s.o), PE: run(s.d, "PE", s.o) });
  const grid: unknown[] = [];
  for (const side of SIDES) {
    say(`### ${sideName(side)}${SYM === "CRUDEOIL" && side === "CE" ? " (approved side)" : " (not approved)"}`);
    say();
    say(`| Scenario | ${PERIODS.map(([n]) => n).join(" | ")} | All years |\n|---|---|---|---|---|`);
    for (const s of SCEN) {
      const t = res.get(s.key)![side];
      say(`| ${s.label} | ${PERIODS.map(([, y0, y1]) => cell(inYears(t, y0, y1))).join(" | ")} | ${cell(t)} |`);
      grid.push([side, s.key, ...PERIODS.map(([, y0, y1]) => stats(nets(inYears(t, y0, y1)))), stats(nets(t))]);
    }
    say();
  }
  {
    const t = res.get("live")!.CE;
    const lot = LOT[SYM];
    const avgP = t.length ? t.reduce((a, x) => a + x.P0 * lot, 0) / t.length : 0;
    const avgC = t.length ? t.reduce((a, x) => a + x.costs, 0) / t.length : 0;
    const gross = t.reduce((a, x) => a + x.gross, 0);
    say(`Corrected live CALL, all years: average premium paid ${rs(avgP)} a lot (lot ${lot}), average spread + charges ${rs(avgC)} a call, gross ${rs(gross)} → net ${rs(stats(nets(t)).net)}.`);
    say();
    out.costsLive = { avgPremium: Math.round(avgP), avgCosts: Math.round(avgC), gross };
  }
  out.grid = grid;
  log("C done");

  // ======================= D. loss autopsy =======================
  say("## D. Every losing trade, CALL and PUT apart");
  say();
  say(`Categories, tried in this order (the first that fits is the main cause; every fit is also counted as a tag): ${LOSS_RULES.map(([, t]) => t).join("; ")}. ${STRESS_ONLY.join(", ")}: cannot happen in the base model, measured by re-running with the stress.`);
  say();
  const autopsy: Record<string, unknown> = {};
  for (const [dkey, d, label] of [["tested", T, "As tested"], ["live", S, "Corrected live"]] as const) {
    const rank = ivRankByDay(d.bars, d.iv);
    for (const side of SIDES) {
      const t = res.get(dkey)![side];
      const losers = t.filter((x) => x.net <= 0);
      const rows: LossRow[] = losers.map((x) => classifyLoss(x, d.bars, d.cal, d.perYear, LOT[SYM], rank.get(dayOf(x.openAt)) ?? null));
      say(`### ${label} — ${sideName(side)}: ${losers.length} of ${t.length} lost (${rs(stats(nets(losers)).net)})`);
      say();
      say(`| Category | Main cause: ${PERIODS.map(([n]) => n).join(" | ")} | All (₹) | As a tag |\n|---|---|---|---|---|---|`);
      const agg: unknown[] = [];
      for (const [k, txt] of LOSS_RULES) {
        const main = rows.filter((r) => r.primary === k);
        const tag = rows.filter((r) => r.tags.includes(k)).length;
        if (!main.length && !tag) continue;
        const per = PERIODS.map(([, y0, y1]) => main.filter((r) => yearOf(r.at) >= y0 && yearOf(r.at) <= y1).length);
        say(`| ${txt.split(":")[0]} | ${per.join(" | ")} | ${main.length} (${rs(main.reduce((a, r) => a + r.net, 0))}) | ${tag} |`);
        agg.push([k, per, main.length, main.reduce((a, r) => a + r.net, 0), tag]);
      }
      const theta = rows.reduce((a, r) => a + r.thetaRs, 0);
      say(`| (Time decay inside these losses, total) | | | | ${rs(theta)} | |`);
      say();
      autopsy[`${dkey}|${side}`] = { trades: t.length, losers: losers.length, lost: stats(nets(losers)).net, agg, theta };
      for (const r of rows) say(`LROW|${dkey}|${sideName(r.side)}|${istText(r.at)}|${r.outcome}|${r.mfeR}|${r.maeR}|${r.moveR}|${r.sessions}|${r.ivRank ?? "-"}|${r.net}|${r.primary}|${r.tags.join(",")}`);
    }
  }
  // The stress-only categories, on the corrected live run.
  const stress: unknown[] = [];
  for (const side of SIDES) {
    const live = res.get("live")![side];
    const byOpen = (t: Own[]) => new Map(t.map((x) => [x.openAt, x]));
    const pair = (a: Own[], b: Own[]) => {
      const mb = byOpen(b);
      return a.map((x) => [x, mb.get(x.openAt)] as const).filter((p): p is readonly [Own, Own] => !!p[1]);
    };
    const slip = pair(live, res.get("slip3")![side]).filter(([x]) => x.outcome === "stop" || x.outcome === "breakeven");
    const slipRs = slip.reduce((a, [x, y]) => a + (y.net - x.net), 0);
    const crush = pair(live, res.get("crush")![side]);
    const flips = crush.filter(([x, y]) => x.net > 0 && y.net <= 0).length;
    const crushRs = crush.reduce((a, [x, y]) => a + (y.net - x.net), 0);
    const instant = run(S, side, { expiryFn: exact });
    const next = pair(instant, run(S, side, { expiryFn: exact, exitNextOpen: true }));
    const lateLosers = next.filter(([x, y]) => y.net <= 0 && y.net < x.net - 100).length;
    const lateRs = next.reduce((a, [x, y]) => a + (y.net - x.net), 0);
    say(`- ${sideName(side)} stress-only: **SL slippage** 3 ticks a side on ${slip.length} stopped trades: ${rs(slipRs)}. **IV contraction** (exit IV −10%): ${flips} wins turn into losses, ${rs(crushRs)} in all. **Late exit** (next candle's open): ${lateLosers} trades lose ₹100+ more and end as losers, ${rs(lateRs)} in all.`);
    stress.push([side, slip.length, slipRs, flips, crushRs, lateLosers, lateRs]);
  }
  say();
  out.autopsy = autopsy;
  out.stressOnly = stress;
  log("D done");

  // ======================= E. walk-forward, regimes, confidence =======================
  say("## E. Walk-forward, regimes and confidence (CALL; PUT summary)");
  say();
  const regime = regimeByDay(S.days);
  const E: Record<string, unknown> = {};
  for (const [dkey, d, label] of [["tested", T, "As tested"], ["live", S, "Corrected live"]] as const) {
    const t = res.get(dkey)!.CE;
    const rank = ivRankByDay(d.bars, d.iv);
    say(`### ${label} — CALL`);
    say();
    say("| Period | Calls | Won % (95% CI) | PF (95% CI) | ₹/call (95% CI) | P(mean ≤ 0) | Net | Before costs | Max DD | Longest losing run |\n|---|---:|---|---|---|---:|---:|---:|---:|---:|");
    const per: unknown[] = [];
    for (const [n, y0, y1] of [...PERIODS, ["All years", 2017, 2026] as [string, number, number]]) {
      const x = inYears(t, y0, y1);
      const s = stats(nets(x));
      const w = wilson(s.wins, s.n);
      const b = boot(nets(x), 10_000, 17);
      say(`| ${n} | ${s.n} | ${s.wr ?? "—"} (${w ? `${w[0]}–${w[1]}` : "—"}) | ${pfT(s)} (${b ? `${b.pfLo ?? "—"}–${b.pfHi ?? "∞"}` : "—"}) | ${rs(s.avg)} (${b ? `${rs(b.meanLo)} to ${rs(b.meanHi)}` : "—"}) | ${b ? b.pNeg : "—"} | ${rs(s.net)} | ${rs(x.reduce((a, q) => a + q.gross, 0))} | ${rs(s.dd)} | ${s.streak} |`);
      per.push([n, s, w, b]);
    }
    say();
    const years = [...new Set(t.map((x) => yearOf(x.openAt)))].sort();
    say(`By year (calls · PF · net): ${years.map((y) => {
      const s = stats(nets(inYears(t, y, y)));
      return `${y} ${s.n} · ${pfT(s)} · ${rs(s.net)}`;
    }).join(" | ")}`);
    say();
    const roll = years.slice(0, -1).map((y) => {
      const s = stats(nets(inYears(t, y, y + 1)));
      return [`${y}–${String(y + 1).slice(2)}`, s] as const;
    });
    say(`Rolling two-year windows (PF · net): ${roll.map(([n, s]) => `${n} ${pfT(s)} · ${rs(s.net)}`).join(" | ")}`);
    say();
    const group = (f: (x: Own) => string, keys: string[]) =>
      keys.map((k) => {
        const all = t.filter((x) => f(x) === k);
        const oos = inYears(all, 2023, 2026);
        return [k, stats(nets(all)), stats(nets(oos))] as const;
      });
    const vol = group((x) => {
      const r = rank.get(dayOf(x.openAt));
      return r === undefined ? "unknown" : r < 1 / 3 ? "low IV" : r < 2 / 3 ? "normal IV" : "high IV";
    }, ["low IV", "normal IV", "high IV", "unknown"]);
    const mkt = group((x) => regime.get(dayOf(x.openAt)) ?? "unknown", ["bull", "bear", "sideways", "unknown"]);
    const half = group((x) => (new Date(x.openAt + IST_MS).getUTCMonth() < 6 ? "Jan–Jun" : "Jul–Dec"), ["Jan–Jun", "Jul–Dec"]);
    say("| Group | All years | 2023–26 |\n|---|---|---|");
    for (const [k, a, o] of [...vol, ...mkt, ...half]) if (a.n) say(`| ${k} | ${a.n} · PF ${pfT(a)} · ${rs(a.net)} | ${o.n} · PF ${pfT(o)} · ${rs(o.net)} |`);
    say();
    const sorted = [...nets(t)].sort((a, b) => b - a);
    const oosSorted = [...nets(inYears(t, 2023, 2026))].sort((a, b) => b - a);
    const without = (xs: number[], k: number) => xs.slice(k).reduce((a, b) => a + b, 0);
    say(`Concentration — net without the best 1 / 3 / 5 / 10 calls: all years ${[1, 3, 5, 10].map((k) => rs(without(sorted, k))).join(" / ")}; 2023–26 ${[1, 3, 5, 10].map((k) => rs(without(oosSorted, k))).join(" / ")}.`);
    const loo = years.map((y) => {
      const rest = t.filter((x) => yearOf(x.openAt) !== y);
      const s = stats(nets(rest));
      return `${y}: ${pfT(s)} · ${rs(s.net)}`;
    });
    say(`Leave one year out (PF · net of the other years): ${loo.join(" | ")}`);
    say();
    E[dkey] = { per, years: years.map((y) => [y, stats(nets(inYears(t, y, y)))]), roll, vol, mkt, half, without: [1, 3, 5, 10].map((k) => [without(sorted, k), without(oosSorted, k)]) };
  }
  for (const [dkey, label] of [["tested", "As tested"], ["live", "Corrected live"]] as const) {
    const t = res.get(dkey)!.PE;
    say(`- ${label} PUT: ${[...PERIODS, ["All years", 2017, 2026] as [string, number, number]].map(([n, y0, y1]) => `${n} ${cell(inYears(t, y0, y1))}`).join(" | ")}`);
  }
  say();
  out.E = E;
  const blob = JSON.stringify(out);
  const parts = Math.ceil(blob.length / 16_000);
  for (let k = 0; k < parts; k++) say(`XJSON|${k + 1}|${parts}|${blob.slice(k * 16_000, (k + 1) * 16_000)}`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
