// AI CALL PERFORMANCE REPORT (/ai-call-report): every call the app recorded, scored only on recorded evidence
// (utils/callReport/report.ts). READ ONLY: it reads the permanent ledger and the Trade Card log (GETs the app already
// makes elsewhere), the trade logs already synced to this phone and AI-BEST's list on this phone. It writes nothing,
// re-resolves nothing and changes no page, strategy or record. Not one of the always-live pages (config/livePages.ts):
// it refreshes like any other page, under the app's auto-update switch and its Update button (layout/LiveControl.tsx).

import { useMemo } from "react";
import { useLedger, useTradeCardLog } from "../api/hooks";
import { CallReportView, type ReportSources } from "../components/callReport/CallReportView";
import { useAppStore } from "../store/appStore";
import { useAiBest as useAiBestStore } from "../store/aiBestStore";
import { buildReport, SYMS } from "../utils/callReport/report";

/** The ledger route's own maximum (src/routes.ts): every month it has kept. */
const LEDGER_MONTHS = 24;

export function AiCallReport() {
  const tradeLogs = useAppStore((s) => s.tradeLogs);
  const best = useAiBestStore((s) => s.signals);
  const ledgerQ = useLedger(LEDGER_MONTHS);
  const cardsQ = useTradeCardLog();
  // "Today" and the other periods are measured from the latest update of the server records.
  const stamp = Math.max(ledgerQ.dataUpdatedAt, cardsQ.dataUpdatedAt);
  const now = useMemo(() => Math.max(Date.now(), stamp), [stamp]);

  const ledgerRows = ledgerQ.data && Array.isArray(ledgerQ.data.rows) ? ledgerQ.data.rows : null;
  const cards = cardsQ.data && typeof cardsQ.data === "object" ? cardsQ.data : null;
  const built = useMemo(() => buildReport({ ledger: ledgerRows, logs: tradeLogs, cards, best }), [ledgerRows, tradeLogs, cards, best]);

  const cardCalls = cards ? SYMS.reduce((n, s) => n + (Array.isArray(cards[s]) ? cards[s]!.length : 0), 0) : 0;
  // A failed update after an earlier load keeps the last copy on screen, and says so.
  const failed = (e: Error, kept: number | null) => `${e.message}${kept !== null ? ` (showing the ${kept} calls loaded earlier)` : ""}`;
  const sources: ReportSources = {
    ledger: ledgerQ.error
      ? { state: "error", message: failed(ledgerQ.error, ledgerRows ? ledgerRows.length : null) }
      : ledgerRows
        ? { state: "ok", calls: ledgerRows.length, since: ledgerQ.data?.since ?? null }
        : { state: "loading" },
    cards: cardsQ.error ? { state: "error", message: failed(cardsQ.error, cards ? cardCalls : null) } : cards ? { state: "ok", calls: cardCalls } : { state: "loading" },
    logs: { keys: Object.keys(tradeLogs).length, calls: Object.values(tradeLogs).reduce((n, l) => n + (l?.length ?? 0), 0) },
    best: { calls: best.length },
  };

  return <CallReportView built={built} sources={sources} now={now} />;
}
