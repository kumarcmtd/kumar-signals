// Ai Happy -- one page instead of many. It keeps the main pages' engines
// running, reads every page's running call (each weighted by its own record),
// the Trade Card, the news and the clock, and gives ONE answer per market:
// BUY CE / BUY PE with levels, or WAIT with the one reason that matters.
// Its own calls are recorded (HAPPY-<symbol>) and scored like every page's.

import { useEffect, useMemo, useState } from "react";
import { useMarketStatus, useTradeCardLog } from "../api/hooks";
import { useAppStore, type TradeLogEntry } from "../store/appStore";
import { mcxSessionAt, nextMcxOpen } from "../utils/mcxSession";
import { mergeScores, pageScores } from "../utils/callMarks";
import { trustOf } from "../utils/happy/votes";
import { happyDay, istDay } from "../utils/happy/today";
import { toLogEntry } from "../components/trust/TrustLiveCalls";
import type { CardCall } from "../utils/tradeCardLog";
import { useHappyEngines } from "../hooks/happy/useHappyEngines";
import { useHappyMarket, type HappyShared } from "../hooks/happy/useHappyMarket";
import { useHappyAlerts } from "../hooks/happy/useHappyAlerts";
import { HappyHero } from "../components/happy/HappyHero";
import { HappyCard } from "../components/happy/HappyCard";
import { HappyHow, HappyNews, HappyToday, HappyTrust } from "../components/happy/HappyPanels";

const DAY = 86_400_000;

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
  useHappyEngines();
  const logs = useAppStore((s) => s.tradeLogs);
  const { data: market } = useMarketStatus();
  const now = useMinute();
  const session = mcxSessionAt(now);
  const marketOpen = market ? market.isOpen : session.isOpen;
  const day = istDay(now);
  // 30 days back from the start of today (IST): steady all day.
  const since = useMemo(() => Date.parse(`${day}T00:00:00+05:30`) - 30 * DAY, [day]);

  const recent = useMemo(() => ({ CRUDEOIL: pageScores(logs, "CRUDEOIL", since), NATURALGAS: pageScores(logs, "NATURALGAS", since) }), [logs, since]);
  const allTime = useMemo(() => ({ CRUDEOIL: pageScores(logs, "CRUDEOIL", null), NATURALGAS: pageScores(logs, "NATURALGAS", null) }), [logs]);
  const trustQ = useTradeCardLog();
  const cards = useMemo(() => trustLogs(trustQ.data), [trustQ.data]);
  const cardTrust = useMemo(
    () => ({
      CRUDEOIL: trustOf("Ai-Trust", pageScores(cards, "CRUDEOIL", since), pageScores(cards, "CRUDEOIL", null)),
      NATURALGAS: trustOf("Ai-Trust", pageScores(cards, "NATURALGAS", since), pageScores(cards, "NATURALGAS", null)),
    }),
    [cards, since]
  );
  const today = useMemo(() => happyDay(logs, day), [logs, day]);

  const shared: HappyShared = { logs, recent, allTime, cardTrust, stopsToday: today.stopped, marketOpen, minutesToClose: session.isOpen ? session.closeMin - session.minutes : null, now };
  const crude = useHappyMarket("CRUDEOIL", shared);
  const gas = useHappyMarket("NATURALGAS", shared);
  useHappyAlerts(logs);

  const trustBoard = useMemo(() => mergeScores(recent.CRUDEOIL, recent.NATURALGAS), [recent]);

  return (
    <div className="-mx-4 -mt-4 min-h-screen space-y-3.5 px-3 pb-6 pt-3 text-slate-800" style={{ background: "linear-gradient(180deg,#FFF7ED 0%,#FDF2F8 45%,#EFF6FF 100%)" }}>
      <HappyHero now={now} marketOpen={marketOpen} closeLabel={session.closeLabel} nextOpen={nextMcxOpen(now).label} today={today} />
      <HappyCard sym="CRUDEOIL" m={crude} />
      <HappyCard sym="NATURALGAS" m={gas} />
      <HappyToday today={today} />
      <HappyNews events={{ CRUDEOIL: crude.event, NATURALGAS: gas.event }} news={{ CRUDEOIL: crude.news, NATURALGAS: gas.news }} />
      <HappyTrust scores={trustBoard} />
      <HappyHow />
    </div>
  );
}
