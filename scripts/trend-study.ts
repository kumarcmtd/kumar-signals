// Trend-map study (GitHub Actions only; prints aggregates only -- the logs are
// public). For every finished 5-minute candle of 2017-2026 it reads the trend
// on 5m, 10m, 15m, 30m, 1h and 4h candles exactly as Ai Happy's trend map
// does (utils/strategy/context.ts trendOf: close and EMA20 above EMA50 = up,
// both below = down, else sideways; finished candles only), adds them up
// (-6 .. +6), and counts how often the futures price was HIGHER or LOWER one
// hour later and at the day's close. Those counts are the only percentages
// the page shows -- measured, not invented.
//   LAB_MARKET  CRUDEOIL | NATURALGAS     LAB_FROM / LAB_TO  dates

import type { Bar } from "../frontend/src/utils/strategy/series";
import { trendOf } from "../frontend/src/utils/strategy/context";
import { mcxCloseMinutes } from "../frontend/src/utils/mcxSession";
import { dukascopyStrict } from "./audit/data";
import { tfBars, toBar } from "./audit/existing";
import { synthBars } from "./audit/synth";

const SYM = (process.env.LAB_MARKET || "CRUDEOIL") as "CRUDEOIL" | "NATURALGAS";
const FROM = process.env.LAB_FROM || "2017-01-01";
const TO = process.env.LAB_TO || new Date().toISOString().slice(0, 10);
const TFS = [5, 10, 15, 30, 60, 240];
const IST_MS = 5.5 * 3600_000;
const istDay = (ms: number) => Math.floor((ms + IST_MS) / 86_400_000);
const year = (ms: number) => new Date(ms + IST_MS).getUTCFullYear();
const t0 = Date.now();
const log = (s: string) => console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`);

/** Sorted, one candle per time; sessions with under 70% of their candles or mostly flat ones are left out. */
function clean(raw: Bar[]): Bar[] {
  const bars = [...raw].sort((a, b) => a.t - b.t).filter((b, i, a) => i === 0 || b.t !== a[i - 1].t);
  const per = new Map<number, { n: number; flat: number; t: number }>();
  for (const b of bars) {
    const d = istDay(b.t);
    const x = per.get(d) ?? { n: 0, flat: 0, t: b.t };
    x.n++;
    if (b.h === b.l) x.flat++;
    per.set(d, x);
  }
  const bad = new Set<number>();
  for (const [d, x] of per) {
    const ist = new Date(x.t + IST_MS);
    const expected = (mcxCloseMinutes(ist.getUTCFullYear(), ist.getUTCMonth() + 1, ist.getUTCDate()) - 540) / 5;
    if (x.n < 0.7 * expected || x.flat > 0.3 * x.n) bad.add(d);
  }
  return bars.filter((b) => !bad.has(istDay(b.t)));
}

interface Cell {
  n: number;
  up1: number;
  dn1: number;
  mv1: number;
  nC: number;
  upC: number;
  dnC: number;
  mvC: number;
}
const cell = (): Cell => ({ n: 0, up1: 0, dn1: 0, mv1: 0, nC: 0, upC: 0, dnC: 0, mvC: 0 });
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 10 : null);

async function main() {
  log(`loading ${SYM} ${FROM}..${TO}`);
  // LAB_SYNTH=1: made-up prices, only to test this script (never a result).
  const raw = process.env.LAB_SYNTH === "1" ? synthBars(SYM, FROM, 120) : (await dukascopyStrict(SYM === "CRUDEOIL" ? "lightcmdusd" : "gascmdusd", FROM, TO, log)).map(toBar);
  const bars = clean(raw);
  const n = bars.length;
  const day = bars.map((b) => istDay(b.t));
  const dayEnd = new Array<number>(n);
  for (let i = n - 1; i >= 0; i--) dayEnd[i] = i + 1 < n && day[i + 1] === day[i] ? dayEnd[i + 1] : i;
  const series = TFS.map((tf) => {
    const tb = tfBars(bars, tf);
    return { tf, ends: tb.map((b) => b.t + tf * 60_000), trend: trendOf(tb), vol: tb.map((b) => b.v) };
  });
  log(`${n} candles, trends built`);

  // Buckets by score (-6..6): all years, 2017-21, 2022-26, and split by the 15m volume being high (1.2x its 20-candle average) or not.
  const all = new Map<number, Cell>();
  const byPeriod = { is: new Map<number, Cell>(), oos: new Map<number, Cell>() };
  const byVol = { hi: new Map<number, Cell>(), lo: new Map<number, Cell>() };
  const get = (m: Map<number, Cell>, k: number) => m.get(k) ?? (m.set(k, cell()), m.get(k)!);
  const ptr = TFS.map(() => 0);
  let used = 0;
  for (let i = 0; i < n; i++) {
    const T = bars[i].t + 5 * 60_000;
    let score = 0;
    let ok = true;
    let volHi = false;
    series.forEach((s, k) => {
      while (ptr[k] < s.ends.length && s.ends[ptr[k]] <= T) ptr[k]++;
      const p = ptr[k] - 1;
      // Warm-up: a few weeks of candles on every timeframe before a trend counts.
      if (p < 60) ok = false;
      else score += s.trend[p];
      if (s.tf === 15 && p >= 20) {
        let sum = 0;
        for (let q = p - 20; q < p; q++) sum += s.vol[q];
        volHi = sum > 0 && s.vol[p] >= 1.2 * (sum / 20);
      }
    });
    if (!ok) continue;
    const add = (c: Cell) => {
      const j = i + 12;
      if (j < n && day[j] === day[i]) {
        const mv = bars[j].c - bars[i].c;
        c.n++;
        c.mv1 += mv;
        if (mv > 0) c.up1++;
        else if (mv < 0) c.dn1++;
      }
      const k = dayEnd[i];
      if (k > i) {
        const mv = bars[k].c - bars[i].c;
        c.nC++;
        c.mvC += mv;
        if (mv > 0) c.upC++;
        else if (mv < 0) c.dnC++;
      }
    };
    add(get(all, score));
    add(get(year(bars[i].t) < 2022 ? byPeriod.is : byPeriod.oos, score));
    add(get(volHi ? byVol.hi : byVol.lo, score));
    used++;
  }
  log(`${used} moments counted`);

  const rows: Record<string, unknown>[] = [];
  console.log(`# Trend-map study — ${SYM}`);
  console.log();
  console.log(`${used.toLocaleString("en-IN")} moments (finished 5-minute candles), ${new Date(bars[0].t).toISOString().slice(0, 10)} .. ${new Date(bars[n - 1].t).toISOString().slice(0, 10)}. Score = timeframes up minus timeframes down (5m, 10m, 15m, 30m, 1h, 4h). "Up" = the futures price was higher 1 hour later / at the day's last candle.`);
  console.log();
  console.log("| Score | Moments | Up 1h % | Down 1h % | Avg 1h move ₹ | Up by close % | Down by close % | Up 1h % 2017–21 | Up 1h % 2022–26 | Up 1h % high 15m volume | Up 1h % normal volume |");
  console.log("|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|");
  for (let s = -6; s <= 6; s++) {
    const c = all.get(s) ?? cell();
    const is = byPeriod.is.get(s) ?? cell();
    const oos = byPeriod.oos.get(s) ?? cell();
    const hi = byVol.hi.get(s) ?? cell();
    const lo = byVol.lo.get(s) ?? cell();
    const r = {
      score: s,
      n: c.n,
      up1: pct(c.up1, c.n),
      dn1: pct(c.dn1, c.n),
      mv1: c.n ? Math.round((c.mv1 / c.n) * 100) / 100 : null,
      nC: c.nC,
      upC: pct(c.upC, c.nC),
      dnC: pct(c.dnC, c.nC),
      mvC: c.nC ? Math.round((c.mvC / c.nC) * 100) / 100 : null,
      isUp1: pct(is.up1, is.n),
      isN: is.n,
      oosUp1: pct(oos.up1, oos.n),
      oosN: oos.n,
      hiUp1: pct(hi.up1, hi.n),
      hiN: hi.n,
      loUp1: pct(lo.up1, lo.n),
      loN: lo.n,
    };
    rows.push(r);
    console.log(`| ${s > 0 ? "+" : ""}${s} | ${c.n} | ${r.up1 ?? "—"} | ${r.dn1 ?? "—"} | ${r.mv1 ?? "—"} | ${r.upC ?? "—"} | ${r.dnC ?? "—"} | ${r.isUp1 ?? "—"} | ${r.oosUp1 ?? "—"} | ${r.hiUp1 ?? "—"} (${hi.n}) | ${r.loUp1 ?? "—"} (${lo.n}) |`);
  }
  console.log();
  console.log(`<!-- TREND_JSON ${JSON.stringify({ sym: SYM, moments: used, rows })} -->`);
  log("done");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
