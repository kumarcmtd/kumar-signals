// AI-BEST V2 — PHASE 1: why the existing engine failed (audit only). Replays the EXISTING engine exactly as the
// page runs it, on the TRAINING period only (to 31 Dec 2024 -- 2025 and 2026 stay untouched for V2), and records for
// every big move when the engine first saw it, how much of the move had gone, and which check blocked it; per
// setup, where its triggers die; and how far the trades' moves really went. Prints aggregates only (public logs).

import { makeSeries, trendAt, type Series } from "../../frontend/src/utils/radar/series";
import { DEFAULT_COSTS, TICK_SIZE } from "../../frontend/src/utils/strategy/costs";
import { decide, sessionBlocks, type DecideCtx } from "../../frontend/src/utils/aiBest/decide";
import { slotRelVol, type BestFrames, type Trend } from "../../frontend/src/utils/aiBest/frames";
import { SETUP_LABEL, type BestSym, type FastFrame, type Setup, type Side } from "../../frontend/src/utils/aiBest/kit";
import { allLevels, dayLevels, istDay, sessionVwap, zoneLevels } from "../../frontend/src/utils/aiBest/levels";
import { pickOption, type OptionPick } from "../../frontend/src/utils/aiBest/options";
import { DEFAULT_SETTINGS, riskBlocks, type DayState } from "../../frontend/src/utils/aiBest/risk";
import { bestFirst, scanFrame } from "../../frontend/src/utils/aiBest/scan";
import { bestSession, eiaCatalyst } from "../../frontend/src/utils/aiBest/session";
import { releaseTimes } from "../audit/existing";
import { ivSeries, LOT } from "../audit/model";
import { minuteBars, synthMinutes } from "../aibest/data";
import { BASE, lastDone, modelChain, resampleBars, simulate } from "../aibest/replay";
import { classify, legsOf, type Leg } from "./legs";

const MIN = 60_000;
const DAY = 86_400_000;
const IST = 5.5 * 3600_000;
const sym = (process.env.LAB_MARKET ?? "CRUDEOIL") as BestSym;
const synth = process.env.LAB_SYNTH === "1";
const TRAIN_END = Date.parse("2025-01-01T00:00:00+05:30");
const log = (s: string) => console.error(s);
const pct = (x: number, n: number) => (n ? `${Math.round((x / n) * 1000) / 10}%` : "—");
const med = (xs: number[]) => (xs.length ? [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] : NaN);

interface SetupStat {
  watch: number;
  trig: number;
  ext: number;
  pass: number;
  fails: Map<string, number>;
  parts: Map<string, number>;
  vwapWrong: number;
  ctxAgainst: number;
}

async function main() {
  const fromIso = process.env.LAB_FROM ?? "2022-09-01";
  const bars = synth ? synthMinutes(fromIso, Number(process.env.LAB_SYNTH_DAYS || 60), sym === "CRUDEOIL" ? 6000 : 300, sym === "CRUDEOIL" ? 4 : 0.4) : await minuteBars(sym === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", fromIso, "2024-12-31T23:59:00Z", log);
  const from = Math.max(bars[0].t + 40 * DAY, Date.parse(`${process.env.LAB_TRADE_FROM ?? "2023-01-01"}T00:00:00+05:30`));
  const to = Math.min(bars[bars.length - 1].t + MIN, TRAIN_END);
  const all5 = resampleBars(bars, 5);
  const days = new Set(all5.map((b) => istDay(b.t))).size;
  const iv5 = ivSeries(all5.map((b) => b.c), (all5.length / Math.max(1, days)) * 252, sym);
  const ivAt = (ms: number) => {
    const j = lastDone(all5, 5, ms);
    return j >= 0 && Number.isFinite(iv5[j]) ? iv5[j] : NaN;
  };
  const tIndex = (ms: number) => {
    let lo = 0;
    let hi = bars.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (bars[mid].t < ms) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  const eia = releaseTimes(sym, from, to);
  const stats = new Map<string, SetupStat>();
  const stat = (id: string) => {
    if (!stats.has(id)) stats.set(id, { watch: 0, trig: 0, ext: 0, pass: 0, fails: new Map(), parts: new Map(), vwapWrong: 0, ctxAgainst: 0 });
    return stats.get(id)!;
  };
  const watchT: Record<Side, { t: number }[]> = { CE: [], PE: [] };
  const trigT: Record<Side, { t: number; why: string; id: string }[]> = { CE: [], PE: [] };
  const passT: Record<Side, { t: number }[]> = { CE: [], PE: [] };
  const legs: Leg[] = [];
  const legBand: { old1m: boolean; atr5: boolean }[] = [];
  const trades: { netRs: number; exit: string; mfeAtr5: number; moveAtr5: number; id: string }[] = [];
  let sessions = 0;
  let openUntil = 0;
  const taken = new Set<string>();
  const day: DayState & { d: number; pnl: number } = { trades: 0, lossRs: 0, open: [], lastStop: {}, d: -1, pnl: 0 };
  for (let m0 = Date.UTC(new Date(from).getUTCFullYear(), new Date(from).getUTCMonth(), 1); m0 < to; ) {
    const m1 = Math.min(Date.UTC(new Date(m0).getUTCFullYear(), new Date(m0).getUTCMonth() + 1, 1), to);
    const lo = Math.max(m0, from);
    const pick = (back: number) => bars.slice(tIndex(lo - back * DAY), tIndex(m1));
    const w1 = pick(5);
    const src = pick(40);
    if (!w1.some((b) => b.t >= lo)) {
      m0 = m1;
      continue;
    }
    const b5 = resampleBars(src, 5);
    const b3 = resampleBars(w1, 3);
    const s1: Series = { ...makeSeries(w1, 1), relVol: slotRelVol(w1, 1, b5) };
    const s3: Series = { ...makeSeries(b3, 3), relVol: slotRelVol(b3, 3, b5) };
    const s5 = makeSeries(b5, 5);
    const b15 = resampleBars(src, 15);
    const s15 = makeSeries(b15, 15);
    const ctxTf = [30, 60, 240].map((tf) => {
      const b = resampleBars(pick(150), tf);
      return { tf, b, s: makeSeries(b, tf) };
    });
    const vw = sessionVwap(w1);
    const vwapAt = (ms: number) => {
      const k = lastDone(w1, 1, ms);
      return k >= 0 ? vw[k] : NaN;
    };
    const atr5At = (ms: number) => {
      const j = lastDone(b5, 5, ms);
      return j >= 0 ? s5.atr[j] : NaN;
    };
    const zoneMemo = new Map<number, ReturnType<typeof zoneLevels>>();
    const zonesAt = (j15: number) => {
      if (!zoneMemo.has(j15)) zoneMemo.set(j15, zoneLevels(s15, j15));
      return zoneMemo.get(j15)!;
    };
    // Big moves of this month, classified with what was known at their start.
    for (const g of legsOf(w1, lo, atr5At)) {
      const j15 = lastDone(b15, 15, g.start);
      const a5 = atr5At(g.start);
      const dl = dayLevels(w1, g.i0);
      const lv = allLevels(j15 >= 30 ? zonesAt(j15) : [], dl, vw[g.i0]);
      g.type = classify(g, w1, lv, a5, eia);
      legs.push(g);
      // Reversal legs: was the start inside the existing reversal detector's proximity band (0.5 x the 1-minute ATR)?
      if (/reversal|rejection|sweep/.test(g.type)) {
        const zone = lv.filter((l) => (g.dir === 1 ? ["support", "pdl", "dayLow"] : ["resistance", "pdh", "dayHigh"]).includes(l.kind)).sort((p, q) => Math.abs(p.price - g.p0) - Math.abs(q.price - g.p0))[0];
        const ext = g.dir === 1 ? w1[g.i0].l : w1[g.i0].h;
        const a1 = s1.atr[g.i0];
        if (zone) legBand.push({ old1m: g.dir * (ext - zone.price) <= 0.5 * a1 && g.dir * (ext - zone.price) >= -1.5 * a1, atr5: Math.abs(ext - zone.price) <= 0.5 * a5 });
      }
    }
    let hi = -Infinity;
    let lw = Infinity;
    let pdh: number | null = null;
    let pdl: number | null = null;
    let cur = -1;
    for (let i = 0; i < w1.length; i++) {
      const b = w1[i];
      const dd = istDay(b.t);
      if (dd !== cur) {
        if (cur >= 0) {
          pdh = hi;
          pdl = lw;
        }
        cur = dd;
        hi = -Infinity;
        lw = Infinity;
        if (b.t >= lo) sessions++;
      }
      hi = Math.max(hi, b.h);
      lw = Math.min(lw, b.l);
      if (b.t < lo || i < 60) continue;
      const now = b.t + MIN;
      if (day.d !== dd) Object.assign(day, { trades: 0, lossRs: 0, open: [], lastStop: {}, d: dd, pnl: 0 });
      const sess = bestSession(sym, now);
      if (!sess.open) continue;
      const j3 = lastDone(b3, 3, now);
      const j5 = lastDone(b5, 5, now);
      const j15 = lastDone(b15, 15, now);
      const atr5 = j5 >= 0 ? s5.atr[j5] : NaN;
      if (!(atr5 > 0) || j15 < 30) continue;
      const levels = allLevels(zonesAt(j15), { dayHigh: hi, dayLow: lw, pdh, pdl, dayStart: 0 }, vw[i]);
      const catalyst = eiaCatalyst(sym, sess, now);
      const frames: FastFrame[] = [{ tf: 1, s: s1, t: i }];
      if (j3 >= 40) frames.push({ tf: 3, s: s3, t: j3 });
      if (j5 >= 40) frames.push({ tf: 5, s: s5, t: j5 });
      const setups = frames.flatMap((f) => scanFrame(f, { levels, vwapAt, atr5, catalyst })).sort(bestFirst);
      for (const s of setups) {
        const st = stat(s.id);
        if (s.stage === "WATCH") st.watch++;
        else if (s.stage === "EXTENDED") st.ext++;
        else st.trig++;
      }
      for (const side of ["CE", "PE"] as const) if (setups.some((s) => s.side === side && s.stage === "WATCH")) watchT[side].push({ t: now });
      const trig = setups.filter((s) => s.stage === "TRIGGERED");
      if (!trig.length) continue;
      const iv = ivAt(now);
      if (!Number.isFinite(iv)) continue;
      const F = b.c;
      const chain = modelChain(sym, F, iv, now);
      const picks = new Map<Side, OptionPick>();
      const option = (side: Side) => {
        if (!picks.has(side)) picks.set(side, pickOption(sym, side, chain, now, F, now));
        return picks.get(side)!;
      };
      const context: { tf: number; trend: Trend }[] = [{ tf: 15, trend: trendAt(s15, j15) }, ...ctxTf.map((c) => ({ tf: c.tf, trend: ((k) => (k >= 30 ? trendAt(c.s, k) : "unknown"))(lastDone(c.b, c.tf, now)) as Trend }))];
      const fr: BestFrames = { fast: frames, s15, context, bars1: w1, bars5: b5, vwapAt, asOf1: now, asOf5: j5 >= 0 ? b5[j5].t + 5 * MIN : null };
      const dctx: DecideCtx = { sym, now, price: F, atr5, fr, all: setups, levels, catalyst, backdrop: 0, backdropLabel: "none", option, lot: LOT[sym], tick: TICK_SIZE[sym], costs: DEFAULT_COSTS, settings: DEFAULT_SETTINGS, minutesToClose: sess.minutesToClose ?? 0, blocks: sessionBlocks(sess, true, []) };
      const ds = trig.map((s) => decide(s, dctx)).sort((p, q) => q.score.total - p.score.total);
      for (const x of ds) {
        const st = stat(x.setup.id);
        const why = x.checks.find((k) => k.ok !== true)?.label.replace(/[\d.,]+/g, "#").replace(/: .*$/, "").slice(0, 60) ?? "passed";
        st.fails.set(why, (st.fails.get(why) ?? 0) + 1);
        if (x.pass) st.pass++;
        for (const p of x.score.parts) st.parts.set(p.label, (st.parts.get(p.label) ?? 0) + p.got);
        st.parts.set("total", (st.parts.get("total") ?? 0) + x.score.total);
        if (x.score.parts.find((p) => p.key === "levels")?.why[0]?.startsWith("wrong side")) st.vwapWrong++;
        const pw = x.score.parts.find((p) => p.key === "price")?.why.find((w) => w.startsWith("slower trends")) ?? "";
        const m = /(\d+) with, (\d+) against/.exec(pw);
        if (m && Number(m[2]) > Number(m[1])) st.ctxAgainst++;
      }
      for (const side of ["CE", "PE"] as const) {
        const first = ds.find((x) => x.setup.side === side);
        if (!first) continue;
        trigT[side].push({ t: now, why: first.checks.find((k) => k.ok !== true)?.label.replace(/[\d.,]+/g, "#").replace(/: .*$/, "").slice(0, 60) ?? "passed", id: first.setup.id });
        if (ds.some((x) => x.setup.side === side && x.pass)) passT[side].push({ t: now });
      }
      const go = ds.find((x) => x.pass);
      const e = tIndex(now);
      if (!go || e >= bars.length || bars[e].t - now > 5 * MIN) continue;
      const id = `${go.setup.id}|${go.setup.side}|${go.setup.tf}|${go.setup.triggerAt}`;
      if (now < openUntil || taken.has(id) || riskBlocks(sym, DEFAULT_SETTINGS, day, now).length) continue;
      taken.add(id);
      const o = option(go.setup.side).chosen!;
      const p = go.plan!;
      const f = simulate(sym, bars, e, go.setup.side, o.strike, o.ivPct! / 100, option(go.setup.side).expiry!, p.futStop, p.futTarget, p.timeExitMin, BASE);
      if (!f) continue;
      const dsign = go.setup.side === "CE" ? 1 : -1;
      let mfe = 0;
      for (let k = e; k < bars.length && bars[k].t < f.exitAt; k++) mfe = Math.max(mfe, dsign * ((dsign === 1 ? bars[k].h : bars[k].l) - bars[e].o));
      trades.push({ netRs: f.netRs, exit: f.exit, mfeAtr5: mfe / atr5, moveAtr5: p.moveAtr5, id: go.setup.id });
      openUntil = f.exitAt;
      day.trades++;
      day.pnl += f.netRs;
      day.lossRs = Math.max(0, -day.pnl);
      if (f.exit === "stop") day.lastStop = { [sym]: f.exitAt };
    }
    log(`${sym} ${new Date(lo).toISOString().slice(0, 7)}: ${legs.length} legs, ${trades.length} trades`);
    m0 = m1;
  }
  report(legs, legBand, stats, watchT, trigT, passT, trades, sessions);
}

/** Where along the leg a detection happened (0 = start, 1 = end), for the first detection inside it. */
function firstIn<T extends { t: number }>(list: T[], g: Leg): T | null {
  let lo = 0;
  let hi = list.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].t < g.start) lo = mid + 1;
    else hi = mid;
  }
  return lo < list.length && list[lo].t <= g.end ? list[lo] : null;
}
const fracAt = (g: Leg, t: number) => (t <= g.q25 ? 0.25 : t <= g.q50 ? 0.5 : t <= g.q75 ? 0.75 : 1);

function report(legs: Leg[], band: { old1m: boolean; atr5: boolean }[], stats: Map<string, SetupStat>, watchT: Record<Side, { t: number }[]>, trigT: Record<Side, { t: number; why: string; id: string }[]>, passT: Record<Side, { t: number }[]>, trades: { netRs: number; exit: string; mfeAtr5: number; moveAtr5: number; id: string }[], sessions: number) {
  const out: string[] = [];
  out.push(`## AI-BEST — why the existing engine failed: ${sym}${synth ? " (SYNTHETIC harness check — not a result)" : ""}`, "");
  out.push(`TRAINING period only (2023-01-01 to 2024-12-31, ${sessions} sessions). The existing engine replayed exactly as the page runs it (score 75+, every check, modelled options). 2025 and 2026 are not opened here.`, "");
  const types = [...new Set(legs.map((g) => g.type))].sort();
  out.push("### Big moves (3+ five-minute ATRs) and when the existing engine first saw them", "", "| Event type | Moves | Any WATCH before 50% | Raw TRIGGERED before 50% | Passed before 25% | Passed before 50% | Passed before 75% | Never passed |", "|---|---|---|---|---|---|---|---|");
  for (const ty of ["ALL", ...types]) {
    const gs = ty === "ALL" ? legs : legs.filter((g) => g.type === ty);
    const side = (g: Leg) => (g.dir === 1 ? "CE" : "PE") as Side;
    let w50 = 0;
    let t50 = 0;
    let p25 = 0;
    let p50 = 0;
    let p75 = 0;
    let none = 0;
    for (const g of gs) {
      const w = firstIn(watchT[side(g)], g);
      const tr = firstIn(trigT[side(g)], g);
      const ps = firstIn(passT[side(g)], g);
      if (w && w.t <= g.q50) w50++;
      if (tr && tr.t <= g.q50) t50++;
      if (ps && ps.t <= g.q25) p25++;
      if (ps && ps.t <= g.q50) p50++;
      if (ps && ps.t <= g.q75) p75++;
      if (!ps) none++;
    }
    out.push(`| ${ty} | ${gs.length} | ${pct(w50, gs.length)} | ${pct(t50, gs.length)} | ${pct(p25, gs.length)} | ${pct(p50, gs.length)} | ${pct(p75, gs.length)} | ${pct(none, gs.length)} |`);
  }
  // Why the earliest raw trigger inside each move did not pass.
  const why = new Map<string, number>();
  let noTrig = 0;
  const late: number[] = [];
  for (const g of legs) {
    const tr = firstIn(trigT[g.dir === 1 ? "CE" : "PE"], g);
    if (!tr) {
      noTrig++;
      continue;
    }
    late.push(fracAt(g, tr.t));
    if (tr.why !== "passed") why.set(`${SETUP_LABEL[tr.id as Setup["id"]]}: ${tr.why}`, (why.get(`${SETUP_LABEL[tr.id as Setup["id"]]}: ${tr.why}`) ?? 0) + 1);
  }
  out.push("", `Moves with no TRIGGERED setup of the right side at all: ${pct(noTrig, legs.length)}. Where one existed, the first came after 50% of the move in ${pct(late.filter((x) => x > 0.5).length, late.length)} of them.`, "");
  out.push("### Why the first TRIGGERED setup inside a big move was blocked (top 12)", "", "| Setup: first failed check | Moves |", "|---|---|");
  for (const [k, v] of [...why.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12)) out.push(`| ${k} | ${v} |`);
  out.push("", "### Each setup: how often it triggers, passes, and where it dies", "", "| Setup | WATCH min | TRIGGERED min | EXTENDED min | Passed | Mean score | Catalyst | Price | Vol/mom | Levels/VWAP | Option | Wrong side of VWAP | Slower trends against | Top failed check |", "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const [id, s] of [...stats.entries()].sort((a, b) => b[1].trig - a[1].trig)) {
    const m = (k: string) => (s.trig ? ((s.parts.get(k) ?? 0) / s.trig).toFixed(1) : "—");
    const top = [...s.fails.entries()].filter(([k]) => k !== "passed").sort((a, b) => b[1] - a[1])[0];
    out.push(`| ${SETUP_LABEL[id as Setup["id"]]} | ${s.watch} | ${s.trig} | ${s.ext} | ${pct(s.pass, s.trig)} | ${m("total")} | ${m("Catalyst")} | ${m("Price action")} | ${m("Volume / momentum")} | ${m("Levels / VWAP")} | ${m("Option liquidity")} | ${pct(s.vwapWrong, s.trig)} | ${pct(s.ctxAgainst, s.trig)} | ${top ? `${top[0]} (${pct(top[1], s.trig)})` : "—"} |`);
  }
  out.push("", "### Reversal moves: was the start inside the existing detector's proximity band?", "", `Moves that started at a support / resistance level: ${band.length}. Inside the existing band (0.5 × the frame's own ATR on 1m): ${pct(band.filter((b) => b.old1m).length, band.length)}. Inside 0.5 five-minute ATR: ${pct(band.filter((b) => b.atr5).length, band.length)}.`, "");
  const n = trades.length;
  const mfe = trades.map((t) => t.mfeAtr5);
  out.push("### The existing engine's trades: how far did the move really go?", "", `Trades: ${n}. Exits: ${["target", "stop", "time", "eod"].map((k) => `${k} ${pct(trades.filter((t) => t.exit === k).length, n)}`).join(", ")}. Median move the Rs 2,000 target needed: ${med(trades.map((t) => t.moveAtr5)).toFixed(2)} five-minute ATR. Median best move reached in the trade: ${med(mfe).toFixed(2)} ATR5.`, "");
  out.push("| Best move reached (five-minute ATRs) | ≥ 0.5 | ≥ 1 | ≥ 1.5 | ≥ 2 | ≥ 3 |", "|---|---|---|---|---|---|");
  out.push(`| Share of trades | ${[0.5, 1, 1.5, 2, 3].map((x) => pct(mfe.filter((m) => m >= x).length, n)).join(" | ")} |`, "");
  console.log(out.join("\n"));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
