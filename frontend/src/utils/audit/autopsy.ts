// The Strategy Autopsy of Ai Happy's own closed calls: what the market and the
// option looked like at entry (recorded with the call), how it ended, why it
// won or lost in plain words, how it compares with what the strategy was
// tested on -- and, over the last 7 days, which conditions cost the most.
// It explains; it never changes a validated setting (any change must pass the
// 10-year audit first).

import { outcomeUnknown, type TradeLogEntry } from "../tradeLogCore";
import { liveNetRs } from "../strategy/liveMonitor";

type Sym = "CRUDEOIL" | "NATURALGAS";
const IST_MS = 5.5 * 3600_000;

export interface Autopsy {
  id: string;
  sym: Sym;
  side: "CE" | "PE";
  strike: number;
  openedAt: number;
  closedAt: number;
  netRs: number;
  result: "won" | "lost" | "flat";
  /** How it ended, in plain words. */
  how: string;
  /** Conditions at entry known to hurt (from the backtest autopsy and common sense), when recorded. */
  flags: string[];
  vsTested: string[];
  entry: NonNullable<TradeLogEntry["signal"]>["entry"] | null;
  regime: string | null;
  pricing: string | null;
}

const mins = (ms: number) => {
  const m = Math.round(ms / 60_000);
  return m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
};

export function autopsyOf(e: TradeLogEntry, sym: Sym): Autopsy | null {
  // Unknown result (an excluded candle minute in its life): nothing to dissect -- never a loss.
  if (!e.closed || outcomeUnknown(e)) return null;
  const net = liveNetRs(e, sym);
  const closedAt = e.closedAt ?? e.openedAt;
  const held = closedAt - e.openedAt;
  const hw = e.highWaterMark ?? e.entry;
  const halfway = hw >= e.entry + 0.5 * (e.targets[0] - e.entry);
  const how =
    e.status === "target3_hit"
      ? "Reached the target"
      : e.status === "stopped_after_t1"
        ? "Reached T2, then stopped at T1 (profit kept)"
        : e.status === "stopped_breakeven"
          ? "Reached T1, then came back to cost"
          : e.status === "sl_hit"
            ? held < 15 * 60_000
              ? "Stopped within 15 min — noise around the entry"
              : halfway
                ? "Went halfway to T1, then reversed to the stop"
                : "Never went our way — stopped"
            : e.status === "closed_eod"
              ? net > 0
                ? "Closed at the day's end in profit"
                : hw < e.targets[0]
                  ? "Day-end exit at a loss — never reached T1; time decay took the premium"
                  : "Day-end exit below the entry after reaching T1"
              : "Closed by hand";
  const s = e.signal;
  const x = s?.entry ?? null;
  const dir = e.optSide === "CE" ? 1 : -1;
  const flags: string[] = [];
  if (x) {
    if (dir * x.htf < 0) flags.push("Against the higher-timeframe trend");
    if (x.ext !== null && x.ext > 1.5) flags.push(`Late entry (${x.ext} ATR past EMA20)`);
    if (x.adx !== null && x.adx < 20) flags.push(`Weak momentum (ADX ${Math.round(x.adx)})`);
    if (dir * x.vwapSide < 0) flags.push(e.optSide === "CE" ? "Bought below VWAP" : "Bought a PUT above VWAP");
  }
  if (s?.regime?.startsWith("Sideways")) flags.push("Sideways 1-hour market");
  if (s?.premiumRatio != null && s.premiumRatio > 1.25) flags.push(`Option dear vs tested (${s.premiumRatio}×)`);
  const hour = new Date(e.openedAt + IST_MS).getUTCHours();
  if (hour === 9) flags.push("First hour of the session");
  if (hour === 18 || hour === 19) flags.push("Around the US open");
  const vsTested: string[] = [];
  if (s) {
    vsTested.push(`Tested: won ${s.testedWinPct}% of ${s.testedCalls} calls — ${net > 0 ? "this one won" : `a loss like this is expected about ${100 - s.testedWinPct}% of the time`}`);
    if (s.netRr !== null) vsTested.push(`Planned reward 1 : ${s.netRr} after costs`);
    if (s.premiumRatio !== null) vsTested.push(`Option price ${s.premiumRatio}× what the backtest paid`);
  }
  vsTested.push(`Held ${mins(held)} (tested exit: target, stop or 15 min before the close)`);
  return { id: e.id, sym, side: e.optSide, strike: e.strike, openedAt: e.openedAt, closedAt, netRs: net, result: net > 0 ? "won" : net < 0 ? "lost" : "flat", how, flags, vsTested, entry: x, regime: s?.regime ?? null, pricing: s?.pricing ?? null };
}

export interface WeeklyReport {
  from: number;
  to: number;
  closed: number;
  lost: number;
  netRs: number;
  /** Conditions at entry: [label, losing calls with it, calls with it, rupees lost on those losers]. Worst first. */
  conditions: [string, number, number, number][];
  /** How the losers lost: [how, count, rupees]. */
  hows: [string, number, number][];
}

/** The last 7 days' closed calls: which conditions and which kinds of loss cost the most. */
export function weeklyReport(list: Autopsy[], now: number): WeeklyReport {
  const from = now - 7 * 86_400_000;
  const week = list.filter((a) => a.closedAt >= from && a.closedAt <= now);
  const cond = new Map<string, [number, number, number]>();
  const hows = new Map<string, [number, number]>();
  for (const a of week) {
    for (const f of a.flags) {
      const key = f.replace(/ \(.*\)$/, "");
      const r = cond.get(key) ?? [0, 0, 0];
      r[1]++;
      if (a.result === "lost") {
        r[0]++;
        r[2] += a.netRs;
      }
      cond.set(key, r);
    }
    if (a.result === "lost") {
      const h = hows.get(a.how) ?? [0, 0];
      h[0]++;
      h[1] += a.netRs;
      hows.set(a.how, h);
    }
  }
  return {
    from,
    to: now,
    closed: week.length,
    lost: week.filter((a) => a.result === "lost").length,
    netRs: week.reduce((s, a) => s + a.netRs, 0),
    conditions: [...cond.entries()].map(([k, [l, n, rs]]) => [k, l, n, rs] as [string, number, number, number]).sort((a, b) => a[3] - b[3]),
    hows: [...hows.entries()].map(([k, [n, rs]]) => [k, n, rs] as [string, number, number]).sort((a, b) => a[2] - b[2]),
  };
}
