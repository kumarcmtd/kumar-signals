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
// Ai Happy Pro: independent add-on panels (nothing above is removed or changed in what it shows).
import { DataHealth } from "../components/happy/DataHealth";
import { MarketStructure } from "../components/happy/MarketStructure";
import { OptionsPanel } from "../components/happy/OptionsPanel";
import { SignalAudit } from "../components/happy/SignalAudit";
import { PerformancePro } from "../components/happy/PerformancePro";
import { StrategyLab } from "../components/happy/StrategyLab";
import { QualityReport } from "../components/happy/QualityReport";
// Opportunity Radar: market-structure observations, kept apart from the validated paper calls.
import { RadarBox } from "../components/happy/RadarBox";
import { RadarMissed } from "../components/happy/RadarMissed";
import { useRadarMarket } from "../hooks/happy/useRadar";
// Early reversal & structure engine: a separate module under the radar (observations only), guarded so an error pauses only it.
import { ModuleGuard } from "../components/happy/ModuleGuard";
import { StructureBox } from "../components/happy/StructureBox";
import { StructureAudit } from "../components/happy/StructureAudit";
import { BaseBox } from "../components/happy/BaseBox";
import { MissedMoveBox } from "../components/happy/MissedMoveBox";
import { NewsEvents } from "../components/happy/NewsEvents";
import { Fold } from "../components/happy/Fold";
import { MyPlanPanel } from "../components/twentyV3/MyPlanPanel";
import { happyEntries, happySignals } from "../utils/audit/signals";
import { autopsyOf, weeklyReport, type Autopsy } from "../utils/audit/autopsy";
import { StrategyAutopsy } from "../components/happy/StrategyAutopsy";
import { CostSettings } from "../components/happy/CostSettings";
import { STRATEGIES, type StrategyId } from "../utils/strategy/strategies";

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
  const radarCrude = useRadarMarket("CRUDEOIL", now, marketOpen);
  const radarGas = useRadarMarket("NATURALGAS", now, marketOpen);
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
  // Pro: Ai Happy's own signal record (read-only) and each call's recorded 1-hour regime.
  const signals = useMemo(() => happySignals(archived, logs), [archived, logs]);
  // The strategy autopsy of every closed Ai Happy call, and the 7-day report.
  const autopsies = useMemo(
    () =>
      happyEntries(archived, logs)
        .map((x) => autopsyOf(x.e, x.sym))
        .filter((a): a is Autopsy => a !== null)
        .sort((a, b) => b.closedAt - a.closedAt),
    [archived, logs]
  );
  const week = useMemo(() => weeklyReport(autopsies, now), [autopsies, now]);
  const strategyById = useMemo(() => {
    const m = new Map<string, string>();
    const pretty = (tag: string) => {
      const [id, tf, stop, target] = tag.split("|");
      const n = Number(tf);
      return `${STRATEGIES[id as StrategyId]?.name ?? id} ${n >= 60 ? `${n / 60}h` : `${n}m`} · stop ${stop} ATR · ${target}R`;
    };
    for (const x of happyEntries(archived, logs)) m.set(`${x.key}:${x.e.id}`, x.e.signal?.config ? pretty(x.e.signal.config) : `${x.e.meta?.label?.replace(/^Ai Happy · /, "") ?? "Ai Happy"} (earlier setting)`);
    return m;
  }, [archived, logs]);
  const regimeById = useMemo(() => new Map(signals.map((r) => [`${r.key}:${r.id}`, r.regime?.replace(/ \(ADX \d+\)$/, "") ?? "not recorded"])), [signals]);

  return (
    <div className="-mx-4 -mt-4 min-h-screen space-y-3.5 px-3 pb-6 pt-3 text-slate-800" style={{ background: "linear-gradient(180deg,#FFF7ED 0%,#FDF2F8 45%,#EFF6FF 100%)" }}>
      <HappyHero now={now} marketOpen={marketOpen} closeLabel={session.closeLabel} nextOpen={nextMcxOpen(now).label} today={today} />
      <RadarBox crude={radarCrude} gas={radarGas} now={now} />
      <ModuleGuard name="Early reversal & structure engine">
        <StructureBox crude={radarCrude} gas={radarGas} now={now} marketOpen={marketOpen} />
      </ModuleGuard>
      <ModuleGuard name="Base accumulation & early rally intelligence">
        <BaseBox crude={radarCrude} gas={radarGas} now={now} marketOpen={marketOpen} />
      </ModuleGuard>
      <ModuleGuard name="Missed move intelligence">
        <MissedMoveBox crude={radarCrude} gas={radarGas} now={now} marketOpen={marketOpen} />
      </ModuleGuard>
      <RadarMissed crude={radarCrude} gas={radarGas} now={now} />
      <ModuleGuard name="Structure engine audit">
        <StructureAudit />
      </ModuleGuard>
      <TrendMap />
      <MarketStructure now={now} />
      <ValidatedCard sym="CRUDEOIL" m={crude} />
      <ValidatedCard sym="NATURALGAS" m={gas} />
      <QualityReport records={crude.records} />
      <OptionsPanel now={now} />
      <DataHealth now={now} crude={crude} gas={gas} ledgerOk={!!ledgerQ.data && !ledgerQ.error} ledgerLoading={ledgerQ.isLoading} />
      <HappyToday today={today} />
      <SignalAudit rows={signals} />
      <StrategyAutopsy list={autopsies} week={week} />
      <HappyAudit calls={calls} since={ledgerQ.data?.since ?? null} ledgerOk={!!ledgerQ.data && !ledgerQ.error} now={now} />
      <PerformancePro calls={calls} regimeOf={(c) => (c.key.startsWith("HAPPY-") ? (regimeById.get(`${c.key}:${c.id}`) ?? "not recorded") : null)} strategyOf={(c) => (c.key.startsWith("HAPPY-") ? (strategyById.get(`${c.key}:${c.id}`) ?? "not recorded") : null)} now={now} />
      <StrategyLab />
      <HappyNews events={{ CRUDEOIL: crude.event, NATURALGAS: gas.event }} news={news} />
      <NewsEvents now={now} />
      <Fold title="💰 My money rules" hint="capital · risk · costs">
        <MyPlanPanel />
        <CostSettings />
      </Fold>
      <HappyHow />
    </div>
  );
}
