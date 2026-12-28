// Rings for Ai Happy's own paper calls while the page is open: a new call, 1R
// reached (stop to cost), and how it ended. Same alert list, sound and
// phone-notification settings as every other alert (the Alerts page). Ai Happy
// is a paper forward test, so nothing here reads as a real-money instruction.

import { useEffect, useRef } from "react";
import { useAppStore, type AlertEntry } from "../../store/appStore";
import { DEFAULT_ALERT_SECONDS, DEFAULT_ALERT_TONE, DEFAULT_ALERT_VOLUME, fireBrowserNotification, playAlertSound } from "../../utils/notify";
import type { TradeLogEntry } from "../../utils/tradeLogCore";
import { exitPriceFor } from "../../utils/tradeLogPnl";
import { isPricedExit } from "../../utils/strategy/liveMonitor";
import { happyKey, type HappySym } from "./useValidatedMarket";

const NAME: Record<HappySym, string> = { CRUDEOIL: "Crude Oil", NATURALGAS: "Natural Gas" };
const SYMS: HappySym[] = ["CRUDEOIL", "NATURALGAS"];
const rs = (n: number) => `₹${n.toFixed(2)}`;
const ENDED: Record<string, string> = {
  target3_hit: "🏆 Target hit",
  stopped_after_t1: "✅ Out at T1 after T2",
  stopped_breakeven: "😐 Back to cost after 1R",
  sl_hit: "🛑 Stop hit",
  closed_eod: "🔔 Closed at day end",
  closed_manual: "Closed by hand",
  data_unknown: "⚠️ Result unknown (data incomplete)",
};

export interface Seen {
  id: string;
  closed: boolean;
  t1: boolean;
}

/** What changed on a market's latest Ai Happy call since the last look, as an alert (or null). */
export function happyAlertFor(sym: HappySym, prev: Seen | undefined, last: TradeLogEntry, now: number): Omit<AlertEntry, "read"> | null {
  const base = { createdAt: now, source: "Happy" as const, symbol: sym, tfLabel: "Ai Happy", bearish: last.optSide === "PE" };
  const leg = `${NAME[sym]} ${last.strike} ${last.optSide}`;
  if (!prev || prev.id !== last.id) {
    // A call that synced in late (or already closed) is nothing to act on now.
    if (last.closed || now - last.openedAt > 10 * 60_000) return null;
    const g = last.manage === "futures" ? last.signal : undefined;
    const levels = g ? `futures stop ${g.stopU} · 1R ${g.targetsU[0]} → stop to cost · target ${g.targetsU[2]}` : `stop ${rs(last.stop)} · T1 ${rs(last.targets[0])}`;
    return { ...base, id: `happy-${last.id}-open`, title: `😄 Ai Happy paper test: ${leg}`, detail: `Paper entry ${rs(last.entry)} · ${levels}` };
  }
  if (!prev.closed && last.closed) return { ...base, id: `happy-${last.id}-end`, title: `${ENDED[last.status] ?? "Closed"} — Ai Happy ${leg}`, detail: `Paper entry ${rs(last.entry)} · out at ${last.status === "data_unknown" ? "no result: an Upstox candle row inside the call's life was excluded (not scored)" : isPricedExit(last) ? rs(exitPriceFor(last)) : "no live price (not scored)"}` };
  if (!prev.t1 && last.targetsHit[0] && !last.closed) return { ...base, id: `happy-${last.id}-t1`, title: `🎯 ${last.manage === "futures" ? "1R reached" : "T1 hit"} — Ai Happy ${leg}`, detail: "Paper call: the stop moves to cost." };
  return null;
}

export function useHappyAlerts(logs: Record<string, TradeLogEntry[]>): void {
  const settings = useAppStore((s) => s.alertSettings);
  const addAlerts = useAppStore((s) => s.addAlerts);
  const seen = useRef(new Map<HappySym, Seen>());
  const first = useRef(true);

  useEffect(() => {
    const now = Date.now();
    const fresh: AlertEntry[] = [];
    for (const sym of SYMS) {
      const log = logs[happyKey(sym)];
      const last = log?.[log.length - 1];
      if (!last) continue;
      const prev = seen.current.get(sym);
      seen.current.set(sym, { id: last.id, closed: last.closed, t1: last.targetsHit[0] });
      // The first look only notes what is already there -- opening the page replays nothing.
      if (first.current) continue;
      const a = happyAlertFor(sym, prev, last, now);
      if (a) fresh.push({ ...a, read: false });
    }
    first.current = false;
    if (!fresh.length || !settings.enabled || settings.sources.happy === false) return;
    addAlerts(fresh);
    if (settings.browserNotifications) for (const a of fresh) fireBrowserNotification(a.title, a.detail);
    if (settings.soundEnabled) playAlertSound(settings.soundVolume ?? DEFAULT_ALERT_VOLUME, settings.soundSeconds ?? DEFAULT_ALERT_SECONDS, settings.soundTone ?? DEFAULT_ALERT_TONE);
  }, [logs, settings, addAlerts]);
}
