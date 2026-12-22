// Ai Happy -- one page instead of many (v3, rebuilt after the strategy audit).
// It calls ONLY on a strategy that passed the audit (utils/strategy) when
// every live check holds; otherwise NO TRADE – CONDITIONS NOT FAVOURABLE.
// Its calls are recorded (HAPPY-<symbol>) and scored like every page's, and
// the AI STRATEGY PERFORMANCE AUDIT below scores every page's live calls --
// losers included -- next to what the backtest found.

import { useEffect, useMemo, useState } from "react";
import { useLedger, useMarketStatus, useTradeCardLog } from "../api/hooks";
import { useAppStore, type TradeLogEntry } from "../store/appStore";
import { mcxSessionAt, nextMcxOpen } from "../utils/mcxSession";
import { happyDay, istDay } from "../utils/happy/today";
import { collectCalls, type ArchivedEntry } from "../utils/audit/performance";
import { toLogEntry } from "../components/trust/TrustLiveCalls";
import type { CardCall } from "../utils/tradeCardLog";
import { useHappyEngines } from "../hooks/happy/useHappyEngines";
import { useValidatedMarket, type HappyShared } from "../hooks/happy/useValidatedMarket";
import { useHappyAlerts } from "../hooks/happy/useHappyAlerts";
import { useNewsMood } from "../hooks/happy/useNewsMood";
import { HappyHero } from "../components/happy/HappyHero";
import { ValidatedCard } from "../components/happy/ValidatedCard";
import { HappyAudit } from "../components/happy/HappyAudit";
import { TrendMap } from "../components/happy/TrendMap";
import { HappyHow, HappyNews, HappyToday } from "../components/happy/HappyPanels";

/** Ai-Trust's calls (the Trade Card's own record) as trade-log entries, like its page report reads them. */
function trustLogs(data: Partial<Record<"CRUDEOIL" | "NATURALGAS", CardCall[]>> | undefined): Record<string, TradeLogEntry[]> {
  const out: Record<string, TradeLogEntry[]> = {};
  for (const sym of ["CRUDEOIL", "NATURALGAS"] as const) {
    for (const c of data?.[sym] ?? []) {
      const e = toLogEntry(c);
      if (e) (out[`TRUST-${sym}-${c.tier ?? "card"}`] ??= []).push(e);
    }
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => a.openedAt - b.openedAt);
  return out;
}

/** A clock that ticks every 15 seconds and changes once a minute. */
function useMinute(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 60_000) * 60_000);
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 60_000) * 60_000), 15_000);
    return () => clearInterval(id);
  }, []);
  return now;
}

export function AiHappy() {
  // The main pages' engines keep running here, so their calls keep being recorded (and audited).
  useHappyEngines();
  const logs = useAppStore((s) => s.tradeLogs);
  const { data: market } = useMarketStatus();
  const now = useMinute();
  const session = mcxSessionAt(now);
  const marketOpen = market ? market.isOpen : session.isOpen;
  const today = useMemo(() => happyDay(logs, istDay(now)), [logs, now]);

  const shared: HappyShared = { logs, stopsToday: today.stopped, marketOpen, minutesToClose: session.isOpen ? session.closeMin - session.minutes : null, now };
  const crude = useValidatedMarket("CRUDEOIL", shared);
  const gas = useValidatedMarket("NATURALGAS", shared);
  useHappyAlerts(logs);
  const news = useNewsMood(now);

  // The audit: the permanent ledger first, then the live logs (and the Trade Card's calls).
  const trustQ = useTradeCardLog();
  const ledgerQ = useLedger(4);
  const cards = useMemo(() => trustLogs(trustQ.data), [trustQ.data]);
  const archived = useMemo<ArchivedEntry[]>(
    () =>
      (ledgerQ.data?.rows ?? []).flatMap((r) => {
        const e = r.kind === "log" ? r.e : toLogEntry(r.e);
        return e ? [{ k: r.k, e }] : [];
      }),
    [ledgerQ.data]
  );
  const calls = useMemo(() => collectCalls(archived, { ...logs, ...cards }), [archived, logs, cards]);

  return (
    <div className="-mx-4 -mt-4 min-h-screen space-y-3.5 px-3 pb-6 pt-3 text-slate-800" style={{ background: "linear-gradient(180deg,#FFF7ED 0%,#FDF2F8 45%,#EFF6FF 100%)" }}>
      <HappyHero now={now} marketOpen={marketOpen} closeLabel={session.closeLabel} nextOpen={nextMcxOpen(now).label} today={today} />
      <TrendMap now={now} />
      <ValidatedCard sym="CRUDEOIL" m={crude} />
      <ValidatedCard sym="NATURALGAS" m={gas} />
      <HappyToday today={today} />
      <HappyAudit calls={calls} since={ledgerQ.data?.since ?? null} ledgerOk={!!ledgerQ.data && !ledgerQ.error} now={now} />
      <HappyNews events={{ CRUDEOIL: crude.event, NATURALGAS: gas.event }} news={news} />
      <HappyHow />
    </div>
  );
}
