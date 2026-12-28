// Ai Happy on the server (FAST, every 5 min), so a validated call is recorded
// and pushed even with the app closed -- the live record must not depend on
// someone having the page open. It runs the SAME pure filter the page shows
// (frontend/src/utils/strategy/live.ts) only in the 15 minutes after a
// candle of a validated timeframe closes, records the call under
// HAPPY-<symbol> (a paper forward test), and the trade-log cron then follows
// it with its tested futures exits (src/happyTrack.ts); the ledger keeps it.

import { HIGHER_TF, liveDecision, SIGNAL_LIFE_MIN } from "../frontend/src/utils/strategy/live";
import { VALIDATED } from "../frontend/src/utils/strategy/validated";
import { configTag, liveMonitor } from "../frontend/src/utils/strategy/liveMonitor";
import { atmLegs, daysToExpiryOf, happyEntry, happyKey, stopsToday } from "../frontend/src/utils/strategy/record";
import { scheduledEvents } from "../frontend/src/utils/timeProfileEngine";
import { mcxSessionAt } from "../frontend/src/utils/mcxSession";
import type { TradeLogEntry } from "../frontend/src/utils/tradeLogCore";
import { type Env, getMarketStatus, type Symbol } from "./env";
import { NTFY_TOPIC_KV_KEY, sendNtfyNotification } from "./notify";
import { computeOptionsAnalytics } from "./optionsAnalytics";
import { getCandlesForTF } from "./signals";
import { isIncomplete } from "../frontend/src/utils/candleQuality";
import { getHistorical30mCandles, GAP_STUDY_DAYS } from "./gapStudy";
import { readTradeLogKey } from "./tradeLogStore";
import { getNearestFuture } from "./upstox";
import { claim, happyId, needsWork, readPending, settle, type PendingCall } from "./happyRecord";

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
  const runId = `${now}-${Math.random().toString(36).slice(2, 10)}`;
  for (const sym of syms) {
    const say = (t: string) => report.push(`Ai Happy ${NAME[sym]}: ${t}`);
    try {
      // First, finish a call whose write or push did not go through on an earlier tick.
      const pending = await readPending(env, sym);
      if (pending && needsWork(pending, now)) say(`retrying ${pending.entry.strike} ${pending.entry.optSide}: ${await settle(env, pending, (t, b) => sendTo(env, t, b), runId, now)}`);
      // A setting withdrawn by a later audit makes no call (a call already pending above is still finished).
      const configs = VALIDATED.filter((c) => c.sym === sym && !c.withdrawn);
      if (!configs.length) {
        say("NO TRADE -- no qualified strategy (the last one was withdrawn by the forensic audit).");
        continue;
      }
      if (!configs.some((c) => justClosed(c.tf, now))) {
        say("no validated timeframe closed in the last 15 min.");
        continue;
      }
      const fut = await getNearestFuture(token, sym as Symbol);
      if (!fut) {
        say("no futures contract found.");
        continue;
      }
      // The 5-minute bars come WITH their excluded-row marks: AI-Happy's own data-quality rule (guards.ts
      // candleHealth, inside liveDecision) counts them and keeps its 2-hour NO TRADE stop.
      const c5 = await getCandlesForTF(env, token, fut, "5", { marked: true });
      if ("error" in c5) {
        say(`no 5-minute candles (${c5.error}).`);
        continue;
      }
      // The 30-minute history ends at the previous close and is used only BEFORE the 5-minute bars begin (20 days
      // back, live.ts finishedBars), so its excluded rows are old history: used as it is, as on the page.
      const c30 = configs.some((c) => c.tf >= 30) ? await getHistorical30mCandles(env, token, fut.instrument_key, GAP_STUDY_DAYS) : undefined;
      // The daily trend is read from the long daily history (cached per day); a failed fetch gives none -> no call.
      const dailyRes = configs.some((c) => HIGHER_TF[c.tf] === 1440) ? await getCandlesForTF(env, token, fut, "1D").catch(() => ({ error: "daily history failed" })) : undefined;
      const daily = dailyRes === undefined ? undefined : "error" in dailyRes ? [] : dailyRes;
      // Withheld daily candles (DATA INCOMPLETE) give no daily trend either -- with that reason, not "too short".
      const dailyWithheld = dailyRes !== undefined && "error" in dailyRes && isIncomplete(dailyRes.error) ? dailyRes.error : null;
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
        daily,
        dailyWithheld,
        marketOpen: true,
        minutesToClose: session.isOpen ? session.closeMin - session.minutes : null,
        event: ev ? { name: ev.name, minutesAway: ev.minutesAway, minutesSince: ev.minutesSince } : null,
        daysToExpiry: daysToExpiryOf(options?.expiry, now),
        chain: atmLegs(options, { price: c5.length ? c5[c5.length - 1].close : null, now }),
        running: !!last && (!last.closed || now - last.openedAt < (SIGNAL_LIFE_MIN + 5) * 60_000),
        // The live paper record of each approved setting: a suspended one makes no call (same rule as the page).
        records: Object.fromEntries(configs.map((c) => [configTag(c), liveMonitor(c, log)])),
      });
      if (d.kind !== "SIGNAL") {
        say(`NO TRADE -- ${d.checks.filter((c) => !c.ok).map((c) => `${c.label}: ${c.text}`).join("; ")}.`);
        continue;
      }
      if (stopsToday({ [key]: log, [happyKey(sym === "CRUDEOIL" ? "NATURALGAS" : "CRUDEOIL")]: other }, now) >= 2) {
        say("NO TRADE -- two stop-losses today.");
        continue;
      }
      const id = happyId(sym, d.signal.at);
      const pend = await readPending(env, sym);
      if (pend?.id === id || (await env.COMMODITY_KV.get(`notified:${key}`)) === String(d.signal.at)) {
        say("this signal was already handled.");
        continue;
      }
      const made = happyEntry(d.signal, now);
      if (!made) {
        say("signal, but no live option premium -- nothing recorded.");
        continue;
      }
      // One id per signal: a retry or an overlapping run can never make a second call.
      const entry: TradeLogEntry = { ...made, id };
      const topic = await env.COMMODITY_KV.get(NTFY_TOPIC_KV_KEY);
      const p: PendingCall = { id, key, sym, signalAt: d.signal.at, entry, createdAt: now, attempts: 0, confirmed: false, pushed: false, pushAttempts: 0, push: topic ? callMessage(sym, entry, d.signal) : null };
      // Pending first, claimed by this run (written, then read back): if it cannot be saved, or another
      // run claimed the same signal in between, this run leaves it -- a repeat is worse than a wait.
      if (!(await claim(env, p, runId))) {
        say("signal found, but another run holds it or the pending record could not be saved -- left alone so it cannot repeat.");
        continue;
      }
      say(`${entry.strike} ${entry.optSide} @ Rs ${entry.entry} -- ${await settle(env, p, (t, b) => sendTo(env, t, b), runId, now)}`);
    } catch (e: any) {
      say(`check failed (${e?.message ?? "error"}).`);
    }
  }
  return report;
}

/** The push for a new call, built once and kept with the pending record (so a retry sends the same words). */
function callMessage(sym: Sym, e: TradeLogEntry, s: Parameters<typeof happyEntry>[0]): { title: string; body: string } {
  const ev = s.config.outOfSample;
  const title = `😊 Ai Happy paper test: ${sym === "CRUDEOIL" ? "Crude" : "NG"} ${e.strike} ${e.optSide} @ Rs ${e.entry}`;
  const body = [
    `${s.strategy} on ${s.tf}-minute candles · ${s.higher}.`,
    `${s.config.exitNote} Futures stop ${s.stop}, 1R ${s.t1} -> stop to cost, target ${s.t2}.`,
    `Backtest ${s.config.oosLabel ?? "out of sample"}: won ${ev.winPct}% of ${ev.calls} calls, avg Rs ${ev.avgRs} a call after costs, with modelled option prices.`,
    "PAPER FORWARD TEST, not a real-money signal: the backtest edge is thin and not significant once every version tried is counted.",
  ].join("\n");
  return { title, body };
}

async function sendTo(env: Env, title: string, body: string): Promise<{ ok: boolean; error?: string }> {
  const topic = await env.COMMODITY_KV.get(NTFY_TOPIC_KV_KEY);
  if (!topic) return { ok: false, error: "no ntfy topic saved" };
  return sendNtfyNotification(topic, title, body, "urgent", { token: env.NTFY_TOKEN });
}
