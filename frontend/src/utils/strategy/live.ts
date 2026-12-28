// The live signal filter. A call is made ONLY when a strategy that passed the
// audit (validated.ts) fires on its own timeframe's latest finished candle
// AND every condition it was tested under holds right now: enough fresh data,
// market open with an hour left, no report due, not expiry day, a liquid
// option, no second validated strategy pointing the other way, nothing
// already running. Anything else -> NO TRADE, with the reasons.

//
// Pro checks (added, nothing above removed): the candles' integrity, the
// option's price against the volatility it was tested at, the reward left
// after costs, and -- only for a config whose own test passed them -- the
// 1-hour regime and a volatility shock (validated.ts).

import type { Candle, OptionLeg } from "../../types";
import { resampleCandles } from "../candleResample";
import { buildCtx } from "./context";
import type { Bar } from "./series";
import { STRATEGIES, type Signal } from "./strategies";
import { VALIDATED, type ValidatedConfig } from "./validated";
import { candleHealth, premiumVsTested, volatilityShock, PREMIUM_MAX_RATIO, type PremiumCheck } from "./guards";
import { netReward, type NetReward } from "./costs";
import { regimeAt } from "./regime";
import { optionLevels, type OptionLevels } from "./optionLevels";
import { configTag } from "./liveMonitor";
import { dailyBarsFrom, MIN_DAILY_FOR_TREND } from "./dailyTrend";
import { quoteSnap, type QuoteSnap } from "./quotes";

export type Sym = "CRUDEOIL" | "NATURALGAS";
export const HIGHER_TF: Record<number, number> = { 5: 30, 10: 60, 15: 60, 30: 240, 60: 240, 240: 1440 };
/** A signal is good for 15 minutes after its candle closes (as tested). */
export const SIGNAL_LIFE_MIN = 15;
export const LAST_ENTRY_MIN = 60;
export const EVENT_BEFORE_MIN = 30;
export const EVENT_AFTER_MIN = 15;
const TICK: Record<Sym, number> = { CRUDEOIL: 0.1, NATURALGAS: 0.05 };
const MIN_OPTION_VOLUME = 100;
const MIN_OPTION_OI = 100;
const MAX_CANDLE_AGE_MIN = 12;

/** Kept for older readers: the floor of minNetRr. */
export const MIN_NET_RR = 1;
/**
 * The reward : risk (after costs, at today's option prices) a call needs: at the strategy's own tested
 * win rate w it must still make money with a 10% margin -- w x RR - (1 - w) >= 0.1 -- and never under 1.
 * Tied to the tested record, not to a round number the strategy was never tested against.
 */
export function minNetRr(c: ValidatedConfig): number {
  const w = Math.min(0.9, Math.max(0.1, c.outOfSample.winPct / 100));
  return Math.max(MIN_NET_RR, Math.round(((1 - w + 0.1) / w) * 100) / 100);
}

export interface Check {
  key: "strategy" | "data" | "session" | "event" | "expiry" | "running" | "setup" | "conflict" | "liquidity" | "chase" | "quality" | "premium" | "rr" | "regime" | "shock" | "live";
  label: string;
  ok: boolean;
  text: string;
}

export interface LiveInput {
  sym: Sym;
  now: number;
  /** 5-minute candles, oldest first; a still-forming last candle is ignored. */
  c5: Candle[];
  /** Older 30-minute candles for the slow timeframes (optional). */
  c30?: Candle[];
  /** The server's long daily history (one candle a session): the daily trend is read from it. Absent = the older 30-minute window. */
  daily?: Candle[];
  /** Set when the daily history was withheld (DATA INCOMPLETE: Upstox rows excluded from its newest candles,
   *  utils/candleQuality.ts): the daily trend gives no reading, and this is the reason given. */
  dailyWithheld?: string | null;
  marketOpen: boolean;
  minutesToClose: number | null;
  event: { name: string; minutesAway: number | null; minutesSince: number | null } | null;
  daysToExpiry: number | null;
  /** The at-the-money option of each side from the live chain; null = no chain. */
  chain: { strike: number; ce: OptionLeg | null; pe: OptionLeg | null; live?: ChainLive } | null;
  /** A validated call is already running for this market. */
  running: boolean;
  configs?: ValidatedConfig[];
  /** Each approved setting's live paper record (liveMonitor.ts), by configTag: a suspended one makes no calls. */
  records?: Record<string, { status: "proving" | "holding" | "suspended"; reason: string }>;
}

export interface LiveSignal {
  config: ValidatedConfig;
  sym: Sym;
  side: "CE" | "PE";
  strategy: string;
  regime: string;
  tf: number;
  /** When the signal candle closed. */
  at: number;
  underlying: number;
  entryZone: [number, number];
  stop: number;
  /** T1 = 1R: the stop moves to cost there (as tested). T2 = the tested target. */
  t1: number;
  t2: number;
  rr: number;
  option: { strike: number; premium: number; delta: number; stop: number; t1: number; t2: number } | null;
  reasons: string[];
  higher: string;
  risks: string[];
  // ---- Pro additions (optional, so older readers are unaffected) ----
  /** T1 / T2 / T3 on futures and premium: 1R, 2R and the tested target. */
  levels?: { futures: [number, number, number]; premium: [number, number, number]; t2Locks: boolean };
  /** Per lot, after costs, to the tested target. */
  reward?: NetReward | null;
  premiumCheck?: PremiumCheck | null;
  /** How the premium levels were worked out; Black-76 gives each level a low-high range (IV -15%..+15%, reached now..at the exit). */
  pricing?: { method: "black76"; iv: number; sessionsLeft: number; basis: number; ranges: Record<"stop" | "t1" | "t2" | "t3", [number, number]> } | { method: "delta" };
  /** The 1-hour regime when the signal candle closed. */
  regime1h?: string | null;
  /** When the last finished 5-minute candle closed. */
  dataAt?: number | null;
  /** The indicators on the signal candle and the option's Greeks at entry (for the strategy autopsy). */
  snapshot?: EntrySnapshot & { iv: number | null; delta: number | null; gamma: number | null; thetaSession: number | null; vega: number | null };
  /** Futures price when the call was made (the stop moves here at 1R). */
  entryU?: number;
  /** The option's live quote and the backtest model's premium at entry. */
  quote?: QuoteSnap | null;
}

/** Ai Happy's live re-reading of the chain (liveChain.ts): IV and delta worked out at the live price. */
export interface ChainLive {
  F: number;
  source: "options" | "futures";
  staleSpot: boolean;
  T: number;
}

export type LiveDecision = { kind: "SIGNAL"; signal: LiveSignal; checks: Check[] } | { kind: "NO_TRADE"; checks: Check[]; qualified: number };

const toBar = (c: Candle): Bar => ({ t: Date.parse(c.date), o: c.open, h: c.high, l: c.low, c: c.close, v: c.volume ?? 0 });
const r2 = (n: number) => Math.round(n * 100) / 100;
const IST_MS = 5.5 * 3600_000;

/** Finished candles of `tf` minutes (1440 = one per IST day) from 5-minute candles plus older 30-minute ones. */
export function finishedBars(c5: Candle[], c30: Candle[] | undefined, tf: number, now: number): Bar[] {
  const done5 = c5.filter((c) => Date.parse(c.date) + 5 * 60_000 <= now);
  let src: Candle[];
  if (tf < 30 || !c30?.length) src = tf === 5 ? done5 : resampleCandles(done5, Math.min(tf, 240));
  else {
    // Old 30-minute candles up to where the 5-minute ones begin, then the 5-minute ones bucketed.
    const first5 = done5.length ? Date.parse(done5[0].date) : Infinity;
    const recent30 = resampleCandles(done5, 30);
    const firstFull = recent30.find((c) => Date.parse(c.date) >= first5);
    const cut = firstFull ? Date.parse(firstFull.date) : Infinity;
    const merged = [...c30.filter((c) => Date.parse(c.date) < cut), ...recent30.filter((c) => Date.parse(c.date) >= cut)];
    src = tf === 30 ? merged : resampleCandles(merged, Math.min(tf, 240));
  }
  if (tf === 1440) {
    const days: Bar[] = [];
    let day = NaN;
    for (const b of src.map(toBar)) {
      const d = Math.floor((b.t + IST_MS) / 86_400_000);
      if (d !== day) {
        day = d;
        days.push({ ...b });
      } else {
        const x = days[days.length - 1];
        x.h = Math.max(x.h, b.h);
        x.l = Math.min(x.l, b.l);
        x.c = b.c;
        x.v += b.v;
      }
    }
    // Today's (unfinished) day is left out.
    const today = Math.floor((now + IST_MS) / 86_400_000);
    return days.filter((b) => Math.floor((b.t + IST_MS) / 86_400_000) < today);
  }
  return src.map(toBar).filter((b) => b.t + tf * 60_000 <= now);
}

/**
 * The candles a timeframe's trend filter reads: for the daily filter, the long daily history when it was
 * given (null bars + a reason when it is too short to read the tested trend); otherwise finished candles
 * from the 5- and 30-minute feeds.
 */
export function higherBars(input: Pick<LiveInput, "c5" | "c30" | "daily" | "dailyWithheld" | "now">, tf: number): { bars: Bar[] | null; short: string | null } {
  const htf = HIGHER_TF[tf];
  if (htf !== 1440 || input.daily === undefined) return { bars: finishedBars(input.c5, input.c30, htf, input.now), short: null };
  if (input.dailyWithheld) return { bars: null, short: `Daily trend: ${input.dailyWithheld}` };
  const days = dailyBarsFrom(input.daily, input.now) ?? [];
  return days.length >= MIN_DAILY_FOR_TREND ? { bars: days, short: null } : { bars: null, short: `Daily trend needs ${MIN_DAILY_FOR_TREND} daily candles of history — only ${days.length} available` };
}

interface Fired {
  c: ValidatedConfig;
  s: Signal;
  at: number;
  atr: number;
  htf: number;
  /** Daily candles the daily trend was read from (null = the older 30-minute window). */
  dailyN: number | null;
  /** The indicators on the signal candle, kept with the call for its autopsy. */
  snap: EntrySnapshot;
}

/** What the market looked like when a call was made (recorded with it, for the strategy autopsy). */
export interface EntrySnapshot {
  rsi: number | null;
  adx: number | null;
  atr: number | null;
  /** ATRs past EMA20 in the call's direction (late entry above ~1.5). */
  ext: number | null;
  /** 1 above VWAP, -1 below. */
  vwapSide: number;
  volRatio: number | null;
  /** Higher-timeframe trend: 1 up, -1 down, 0 flat. */
  htf: number;
}

/** What each validated config says on its latest finished candle (if that candle closed within the signal's life). */
function fire(input: LiveInput, configs: ValidatedConfig[]): { fired: Fired[]; short: string[]; offSide: string[] } {
  const fired: Fired[] = [];
  const short: string[] = [];
  const offSide: string[] = [];
  let have5: Set<number> | null = null;
  for (const c of configs) {
    const bars = finishedBars(input.c5, input.c30, c.tf, input.now);
    if (bars.length < 80) {
      short.push(`${STRATEGIES[c.id].name} ${c.tf}m needs more history (${bars.length} candles)`);
      continue;
    }
    const i = bars.length - 1;
    const at = bars[i].t + c.tf * 60_000;
    // Read a candle only once it has been closed a minute (the feed's last minute can lag), and act on it for SIGNAL_LIFE_MIN.
    if (input.now - at < 60_000 || input.now - at > SIGNAL_LIFE_MIN * 60_000) continue;
    // A candle is finished by the clock, but read only once its LAST 5-minute candle has arrived (a late feed
    // would otherwise close it early, at an older price).
    have5 ??= new Set(input.c5.map((k) => Date.parse(k.date)));
    if (c.tf > 5 && !have5.has(bars[i].t + (c.tf - 5) * 60_000)) {
      short.push(`${STRATEGIES[c.id].name} ${c.tf}m: the candle's last 5 minutes have not arrived yet — waiting`);
      continue;
    }
    const higher = higherBars(input, c.tf);
    if (!higher.bars) {
      short.push(higher.short!);
      continue;
    }
    const x = buildCtx(bars, c.tf, { bars: higher.bars, tf: HIGHER_TF[c.tf] });
    const s = STRATEGIES[c.id].fn(x, i, { stopAtr: c.stopAtr, targetR: c.targetR });
    // CALL and PUT are approved separately: a setup on a side that did not pass is not a call.
    if (s && c.sides && !c.sides.includes(s.side)) offSide.push(`${STRATEGIES[c.id].name} ${c.tf}m → ${s.side === "CE" ? "CALL" : "PUT"} setup, but only ${c.sides.map((x) => (x === "CE" ? "CALL" : "PUT")).join(" and ")} passed the audit`);
    else if (s) {
      const fin = (n: number) => (Number.isFinite(n) ? Math.round(n * 100) / 100 : null);
      const dir = s.side === "CE" ? 1 : -1;
      const snap: EntrySnapshot = { rsi: fin(x.rsi[i]), adx: fin(x.adx[i]), atr: fin(x.atr[i]), ext: x.atr[i] > 0 ? fin((dir * (x.close[i] - x.ema20[i])) / x.atr[i]) : null, vwapSide: Math.sign(x.close[i] - x.vwap[i]) || 0, volRatio: x.volAvg[i] > 0 ? fin(bars[i].v / x.volAvg[i]) : null, htf: x.htf[i] };
      fired.push({ c, s, at, atr: x.atr[i], htf: x.htf[i], dailyN: HIGHER_TF[c.tf] === 1440 && input.daily !== undefined ? higher.bars.length : null, snap });
    }
  }
  return { fired, short, offSide };
}

export function liveDecision(input: LiveInput): LiveDecision {
  const listed = (input.configs ?? VALIDATED).filter((c) => c.sym === input.sym);
  // A setting withdrawn by a later audit makes no call and is never replaced by another one.
  const withdrawn = listed.filter((c) => c.withdrawn);
  const all = listed.filter((c) => !c.withdrawn);
  // A setting whose live paper record fell clearly below its test is suspended -- no calls, never swapped for another.
  const suspended = all.filter((c) => input.records?.[configTag(c)]?.status === "suspended");
  const configs = all.filter((c) => !suspended.includes(c));
  const checks: Check[] = [];
  const add = (key: Check["key"], label: string, ok: boolean, text: string) => checks.push({ key, label, ok, text });

  const gone = withdrawn[0]?.withdrawn;
  add("strategy", "Tested strategy", all.length > 0, all.length ? `${all.length} passed the audit for this market — a paper forward test` : gone ? `No strategy is currently qualified for live trading — the last one was withdrawn on ${gone.on}: it ${gone.reason}` : "No strategy is currently qualified for live trading");
  if (all.length) {
    const recs = all.map((c) => input.records?.[configTag(c)]).filter((r): r is NonNullable<typeof r> => !!r);
    add("live", "Live paper record", configs.length > 0, suspended.length ? `SUSPENDED — ${input.records![configTag(suspended[0])].reason}` : recs.length ? recs.map((r) => r.reason).join("; ") : "—");
  }

  const done5 = input.c5.filter((c) => Date.parse(c.date) + 5 * 60_000 <= input.now);
  const last5 = done5[done5.length - 1];
  const ageMin = last5 ? Math.round((input.now - Date.parse(last5.date) - 5 * 60_000) / 60_000) : null;
  const dataOk = done5.length >= 300 && ageMin !== null && (!input.marketOpen || ageMin <= MAX_CANDLE_AGE_MIN);
  add("data", "Price data", dataOk, !last5 ? "No candles yet" : done5.length < 300 ? `Only ${done5.length} finished candles` : !dataOk ? `Last candle is ${ageMin} min old — feed looks stale` : `Fresh (last candle ${Math.max(0, ageMin ?? 0)} min ago)`);
  // Integrity of the recent candles (freshness is the check above).
  const health = last5 ? candleHealth(input.sym, input.c5, input.now, input.marketOpen) : null;
  add("quality", "Data quality", !!health?.intact, !health ? "—" : health.intact ? "No missing, impossible or duplicate candles in the last 2 hours" : `${health.integrity[0]} — signals off until the feed is clean`);

  const sessionOk = input.marketOpen && input.minutesToClose !== null && input.minutesToClose > LAST_ENTRY_MIN;
  add("session", "Market time", sessionOk, !input.marketOpen ? "MCX is closed" : !sessionOk ? `Last ${LAST_ENTRY_MIN} min of the day — no new calls` : `${input.minutesToClose} min to the close`);

  const ev = input.event;
  const near = ev && ((ev.minutesAway !== null && ev.minutesAway <= EVENT_BEFORE_MIN) || (ev.minutesSince !== null && ev.minutesSince < EVENT_AFTER_MIN));
  add("event", "News event", !near, near ? `${ev!.name} ${ev!.minutesAway !== null && ev!.minutesAway <= EVENT_BEFORE_MIN ? `in ${ev!.minutesAway} min` : `${ev!.minutesSince} min ago`} — price can jump either way` : "No report due within 30 min");

  const expiryOk = input.daysToExpiry !== null && input.daysToExpiry >= 1;
  add("expiry", "Expiry", expiryOk, input.daysToExpiry === null ? "Expiry unknown (no option chain)" : expiryOk ? `${Math.floor(input.daysToExpiry)} day${Math.floor(input.daysToExpiry) === 1 ? "" : "s"} to expiry` : "Expiry day — premiums melt, no new calls");

  add("running", "One call at a time", !input.running, input.running ? "An Ai Happy call is already running" : "Nothing running");

  const { fired, short, offSide } = configs.length ? fire(input, configs) : { fired: [], short: [], offSide: [] };
  const sides = new Set(fired.map((f) => f.s.side));
  add("setup", "Entry setup", fired.length > 0, fired.length ? fired.map((f) => `${STRATEGIES[f.c.id].name} ${f.c.tf}m → ${f.s.side}`).join("; ") : offSide[0] ?? short[0] ?? (configs.length ? "No tested setup on the latest finished candle" : "—"));
  add("conflict", "No conflict", sides.size <= 1, sides.size > 1 ? "Tested strategies disagree (CE and PE) — stay out" : "No disagreement");

  // The best-evidenced call when several agree.
  const pick = [...fired].sort((a, b) => b.c.outOfSample.pf - a.c.outOfSample.pf)[0];
  const leg = pick && input.chain ? (pick.s.side === "CE" ? input.chain.ce : input.chain.pe) : null;
  const liquid = !!leg && leg.ltp !== null && leg.ltp >= 10 * TICK[input.sym] && (leg.volume ?? 0) >= MIN_OPTION_VOLUME && (leg.oi ?? 0) >= MIN_OPTION_OI;
  add("liquidity", "Option liquidity", liquid, !pick ? "—" : !input.chain ? "Option prices not available — no call without a real premium" : !leg || leg.ltp === null ? "No live premium for the at-the-money option" : liquid ? `ATM ${pick.s.side} traded ${leg.volume} lots, OI ${leg.oi}` : `ATM ${pick.s.side} too thin (volume ${leg.volume ?? 0}, OI ${leg.oi ?? 0})`);

  const price = last5?.close ?? null;
  const dir = pick?.s.side === "CE" ? 1 : -1;
  const chaseOk = !!pick && price !== null && dir * (price - pick.s.ref) <= 0.3 * pick.atr && dir * (price - pick.s.stop) > 0;
  add("chase", "Price still near entry", chaseOk, !pick || price === null ? "—" : chaseOk ? "Within 0.3 ATR of the signal price" : dir * (price - pick.s.stop) <= 0 ? "Price is already through the stop" : "Price ran more than 0.3 ATR past the signal — don't chase");

  // ---- Pro checks, once there is a setup to price ----
  const R = pick ? Math.abs(pick.s.ref - pick.s.stop) : 0;
  const delta = Math.min(0.9, Math.max(0.2, Math.abs(leg?.delta ?? 0.5)));
  const P = leg?.ltp ?? null;
  const mid = pick ? (1 + pick.c.targetR) / 2 : 2;
  // Premium at each level by Black-76 (strike, live IV, sessions left, basis); "premium + delta x move" only
  // when the live chain could not be read (older callers) -- and then it says so.
  const ol: OptionLevels | null =
    pick && leg && P !== null && P > 0 && input.chain?.live && leg.iv != null && price !== null
      ? optionLevels({
          side: pick.s.side,
          strike: input.chain.strike,
          ivPct: leg.iv,
          T: input.chain.live.T,
          Fopt: input.chain.live.F,
          Ffut: price,
          minutesToExit: (input.minutesToClose ?? 0) - 15,
          levels: { stop: pick.s.stop, t1: pick.s.ref + dir * R, t2: pick.s.ref + dir * mid * R, t3: pick.s.target },
          tick: TICK[input.sym],
        })
      : null;
  const opt = ol
    ? { stop: ol.stop.base, t1: ol.t1.base, t2: ol.t2.base, t3: ol.t3.base }
    : pick && P !== null && P > 0
      ? { stop: r2(Math.max(TICK[input.sym], P - delta * R)), t1: r2(P + delta * R), t2: r2(P + delta * mid * R), t3: r2(P + delta * pick.c.targetR * R) }
      : null;

  // The option's own volatility (worked out at the live price) against what the backtest paid.
  const pc = pick && leg && input.chain?.live ? premiumVsTested(input.sym, leg.iv != null ? leg.iv / 100 : null, input.c5, input.now) : null;
  if (pick && input.chain?.live) {
    const pct = (f: number) => `${Math.round(f * 100)}%`;
    add("premium", "Option price vs tested", !!pc && pc.ratio <= PREMIUM_MAX_RATIO, !leg ? "—" : !pc ? "Could not compare the option's price with the tested level — no call" : `IV ${pct(pc.iv)} vs ${pct(pc.tested)} the backtest paid (${pc.ratio}×) — ${pc.ratio > PREMIUM_MAX_RATIO ? "too expensive for the tested edge" : pc.verdict}`);
  }

  // The 1-hour regime when the signal candle closed: recorded with every call; a gate only where tested.
  let trend1h: string | null = null;
  let regime1h: string | null = null;
  if (pick) {
    const b60 = finishedBars(input.c5, input.c30, 60, pick.at);
    const rg = b60.length >= 60 ? regimeAt(buildCtx(b60, 60, { bars: finishedBars(input.c5, input.c30, 240, pick.at), tf: 240 }), b60.length - 1) : null;
    trend1h = rg?.trend ?? null;
    regime1h = rg ? `${rg.label} (ADX ${Math.round(rg.adx)})` : null;
  }
  if (pick?.c.skipSideways1h) add("regime", "1-hour regime", trend1h !== "sideways", trend1h === "sideways" ? `Sideways (${regime1h}) — trend calls failed most here` : regime1h ? `${regime1h} — not sideways` : "Not enough 1-hour history to read (passes, as tested)");
  if (pick?.c.skipShock) {
    const sh = volatilityShock(input.c5, pick.at);
    add("shock", "No volatility shock", !sh.shock, sh.shock ? `A 5-min candle ${sh.ratio}× ATR just before the signal — wait for calm` : "No 5-min candle over 4 ATR before the signal");
  }

  const reward = pick && opt && P !== null ? netReward(input.sym, P, opt.stop, opt.t3) : null;
  const needRr = pick ? minNetRr(pick.c) : MIN_NET_RR;
  if (pick) add("rr", "Reward after costs", !!reward && reward.rr >= needRr, !opt ? "—" : !reward ? "The levels don't fit this premium — no call" : `1 : ${reward.rr} to the tested target after ₹${reward.costRs.toLocaleString("en-IN")} costs a lot${reward.rr < needRr ? ` — below the 1 : ${needRr} its tested ${pick.c.outOfSample.winPct}% win rate needs` : ` (needs 1 : ${needRr} at its tested ${pick.c.outOfSample.winPct}% win rate)`}`);

  // Checks that cannot apply yet (no setup to price or chase) are left out of what is shown.
  if (!pick || checks.some((c) => !c.ok)) return { kind: "NO_TRADE", checks: checks.filter((c) => c.text !== "—"), qualified: configs.length };

  const t1 = r2(pick.s.ref + dir * R);
  const ev2 = input.event;
  const risks = [
    "Backtest option prices were modelled (no MCX option history exists) — real fills can be worse",
    `Even this strategy lost on ${100 - pick.c.outOfSample.winPct}% of its ${pick.c.oosLabel ?? "out-of-sample"} backtest calls — a paper forward test, not a real-money signal`,
    ...(input.daysToExpiry !== null && input.daysToExpiry < 4 ? [`${Math.floor(input.daysToExpiry)} days to expiry — time decay is fast`] : []),
    ...(ev2 && ev2.minutesAway !== null && ev2.minutesAway < 180 ? [`${ev2.name} in ${ev2.minutesAway} min — exit or tighten before it`] : []),
    ...(leg!.iv != null && leg!.iv > 0 ? [`Option IV ${Math.round(leg!.iv > 3 ? leg!.iv : leg!.iv * 100)}% — a fall in IV can cut the premium even if price moves your way`] : []),
    ...(pc && pc.verdict === "dearer than tested" ? [`The option is dearer than the backtest paid (${pc.ratio}× its volatility) — less room for profit`] : []),
  ];
  return {
    kind: "SIGNAL",
    checks,
    signal: {
      config: pick.c,
      sym: input.sym,
      side: pick.s.side,
      strategy: STRATEGIES[pick.c.id].name,
      regime: STRATEGIES[pick.c.id].regime,
      tf: pick.c.tf,
      at: pick.at,
      underlying: pick.s.ref,
      entryZone: dir > 0 ? [r2(pick.s.ref - 0.2 * pick.atr), r2(pick.s.ref + 0.3 * pick.atr)] : [r2(pick.s.ref - 0.3 * pick.atr), r2(pick.s.ref + 0.2 * pick.atr)],
      stop: pick.s.stop,
      t1,
      t2: pick.s.target,
      rr: pick.c.targetR,
      option: { strike: input.chain!.strike, premium: P!, delta: r2(delta), stop: opt!.stop, t1: opt!.t1, t2: opt!.t3 },
      reasons: pick.s.reasons,
      higher: `${HIGHER_TF[pick.c.tf] === 1440 ? "Daily" : `${HIGHER_TF[pick.c.tf]}m`} trend ${pick.htf > 0 ? "up — agrees" : pick.htf < 0 ? "down — agrees" : "flat — not against"}${pick.dailyN ? ` (from ${pick.dailyN} daily candles)` : ""}`,
      risks,
      levels: { futures: [t1, r2(pick.s.ref + dir * mid * R), pick.s.target], premium: [opt!.t1, opt!.t2, opt!.t3], t2Locks: !!pick.c.lockR },
      reward,
      premiumCheck: pc,
      pricing: ol ? { method: "black76", iv: ol.iv, sessionsLeft: ol.sessionsLeft, basis: ol.basis, ranges: { stop: [ol.stop.low, ol.stop.high], t1: [ol.t1.low, ol.t1.high], t2: [ol.t2.low, ol.t2.high], t3: [ol.t3.low, ol.t3.high] } } : { method: "delta" },
      regime1h,
      dataAt: health?.lastAt ?? null,
      snapshot: { ...pick.snap, iv: leg!.iv ?? null, delta: leg!.delta ?? null, gamma: leg!.gamma ?? null, thetaSession: leg!.theta ?? null, vega: leg!.vega ?? null },
      entryU: price!,
      quote: quoteSnap({ at: input.now, ltp: P, bid: leg!.bid, ask: leg!.ask, ivPct: leg!.iv, F: input.chain?.live?.F ?? price, K: input.chain!.strike, T: input.chain?.live?.T ?? null, modelIv: pc?.tested ?? null, call: pick.s.side === "CE" }),
    },
  };
}
