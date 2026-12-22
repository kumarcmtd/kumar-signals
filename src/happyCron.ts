// Ai Happy on the server (FAST, every 5 min), so a validated call is recorded
// and pushed even with the app closed -- the live record must not depend on
// someone having the page open. It runs the SAME pure filter the page shows
// (frontend/src/utils/strategy/live.ts) only in the 15 minutes after a
// candle of a validated timeframe closes, records the call under
// HAPPY-<symbol> (a paper call), and the trade-log cron then follows it to
// target / stop / day end; the ledger keeps it for good.

import { liveDecision, SIGNAL_LIFE_MIN } from "../frontend/src/utils/strategy/live";
import { VALIDATED } from "../frontend/src/utils/strategy/validated";
import { atmLegs, daysToExpiryOf, happyEntry, happyKey, stopsToday } from "../frontend/src/utils/strategy/record";
import { scheduledEvents } from "../frontend/src/utils/timeProfileEngine";
import { mcxSessionAt } from "../frontend/src/utils/mcxSession";
import type { TradeLogEntry } from "../frontend/src/utils/tradeLogCore";
import { cachePut, type Env, getMarketStatus, type Symbol } from "./env";
import { NTFY_TOPIC_KV_KEY, sendNtfyNotification } from "./notify";
import { computeOptionsAnalytics } from "./optionsAnalytics";
import { getCandlesForTF } from "./signals";
import { getHistorical30mCandles, GAP_STUDY_DAYS } from "./gapStudy";
import { pushTradeLogs, readTradeLogKey } from "./tradeLogStore";
import { getNearestFuture } from "./upstox";

const NAME = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" } as const;
type Sym = keyof typeof NAME;

/** True in the first SIGNAL_LIFE_MIN minutes after a `tf`-minute candle (anchored at 9:00 IST) closes. */
export function justClosed(tf: number, now: number): boolean {
  const ist = new Date(now + 5.5 * 3600_000);
  const m = ist.getUTCHours() * 60 + ist.getUTCMinutes() - 9 * 60;
  if (m < tf) return false;
  return m - Math.floor(m / tf) * tf < SIGNAL_LIFE_MIN;
}

export async function runHappyCallCheck(env: Env, now: number = Date.now()): Promise<string[]> {
  if (!getMarketStatus().isOpen) return ["MCX is closed -- no Ai Happy call."];
  const syms = [...new Set(VALIDATED.map((c) => c.sym))] as Sym[];
  if (!syms.length) return ["No strategy is currently qualified -- Ai Happy makes no calls."];
  const report: string[] = [];
  const token = await env.COMMODITY_KV.get("access_token");
  if (!token) return ["Not logged in to Upstox today -- no live data to check."];
  const session = mcxSessionAt(now);
  for (const sym of syms) {
    const say = (t: string) => report.push(`Ai Happy ${NAME[sym]}: ${t}`);
    try {
      const configs = VALIDATED.filter((c) => c.sym === sym);
      if (!configs.some((c) => justClosed(c.tf, now))) {
        say("no validated timeframe closed in the last 15 min.");
        continue;
      }
      const fut = await getNearestFuture(token, sym as Symbol);
      if (!fut) {
        say("no futures contract found.");
        continue;
      }
      const c5 = await getCandlesForTF(env, token, fut, "5");
      if ("error" in c5) {
        say(`no 5-minute candles (${c5.error}).`);
        continue;
      }
      const c30 = configs.some((c) => c.tf >= 30) ? await getHistorical30mCandles(env, token, fut.instrument_key, GAP_STUDY_DAYS) : undefined;
      const optionsResult = await computeOptionsAnalytics(env, token, sym as Symbol);
      const options = "error" in optionsResult ? undefined : optionsResult;
      const key = happyKey(sym);
      const log = await readTradeLogKey(env, key);
      const other = await readTradeLogKey(env, happyKey(sym === "CRUDEOIL" ? "NATURALGAS" : "CRUDEOIL"));
      const last = log[log.length - 1];
      const ev = scheduledEvents(now).find((e) => e.affects === sym);
      const d = liveDecision({
        sym,
        now,
        c5,
        c30,
        marketOpen: true,
        minutesToClose: session.isOpen ? session.closeMin - session.minutes : null,
        event: ev ? { name: ev.name, minutesAway: ev.minutesAway, minutesSince: ev.minutesSince } : null,
        daysToExpiry: daysToExpiryOf(options?.expiry, now),
        chain: atmLegs(options, { price: c5.length ? c5[c5.length - 1].close : null, now }),
        running: !!last && (!last.closed || now - last.openedAt < (SIGNAL_LIFE_MIN + 5) * 60_000),
      });
      if (d.kind !== "SIGNAL") {
        say(`NO TRADE -- ${d.checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.text}`).join("; ")}.`);
        continue;
      }
      if (stopsToday({ [key]: log, [happyKey(sym === "CRUDEOIL" ? "NATURALGAS" : "CRUDEOIL")]: other }, now) >= 2) {
        say("NO TRADE -- two stop-losses today.");
        continue;
      }
      const mark = `notified:${key}`;
      if ((await env.COMMODITY_KV.get(mark)) === String(d.signal.at)) {
        say("this signal was already handled.");
        continue;
      }
      const entry = happyEntry(d.signal, now);
      if (!entry) {
        say("signal, but no live option premium -- nothing recorded.");
        continue;
      }
      // Marker first: if it cannot be saved, acting anyway would repeat the call next tick.
      if (!(await cachePut(env.COMMODITY_KV, mark, String(d.signal.at), { expirationTtl: 86_400 }))) {
        say("signal found, but the already-handled marker could not be saved -- skipped so it cannot repeat.");
        continue;
      }
      await pushTradeLogs(env, { [key]: [entry] });
      say(`${entry.strike} ${entry.optSide} @ Rs ${entry.entry} -- paper call recorded; ${await pushCall(env, sym, entry, d.signal)}`);
    } catch (e: any) {
      say(`check failed (${e?.message ?? "error"}).`);
    }
  }
  return report;
}

async function pushCall(env: Env, sym: Sym, e: TradeLogEntry, s: Parameters<typeof happyEntry>[0]): Promise<string> {
  const topic = await env.COMMODITY_KV.get(NTFY_TOPIC_KV_KEY);
  if (!topic) return "no ntfy topic saved -- not pushed.";
  const ev = s.config.outOfSample;
  const title = `😊 Ai Happy (paper): BUY ${sym === "CRUDEOIL" ? "Crude" : "NG"} ${e.strike} ${e.optSide} @ Rs ${e.entry}`;
  const body = [
    `${s.strategy} on ${s.tf}-minute candles · ${s.higher}.`,
    `Tested exit: the MCX close (15 min before the bell). Safety stop Rs ${e.stop} (futures ${s.stop}). T1 Rs ${e.targets[0]} -> stop to cost.`,
    `Tested 2022-2026: won ${ev.winPct}% of ${ev.calls} calls, avg Rs ${ev.avgRs} a call after costs. Option prices in the test were modelled.`,
    "PAPER TRADE: validated on history, now proving itself live. Not a promise.",
  ].join("\n");
  const sent = await sendNtfyNotification(topic, title, body, "urgent", { token: env.NTFY_TOKEN });
  return sent.ok ? "pushed." : `push failed: ${sent.error ?? "unknown error"}.`;
}
