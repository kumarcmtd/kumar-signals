// The data behind Ai Happy's quality report (components/happy/QualityReport.tsx), as three separate datasets
// that are never added together: the HISTORICAL BACKTEST as recorded (validated.ts), the INDEPENDENT
// VALIDATION (forensicFacts.ts) and the LIVE PAPER PERFORMANCE (liveMonitor's record of the paper calls).

import { FORENSIC } from "./forensicFacts";
import { configTag, type LiveRecord } from "../strategy/liveMonitor";
import { VALIDATED, type ValidatedConfig } from "../strategy/validated";

export interface QualityView {
  /** One line: withdrawn / passed / paper only. */
  status: string;
  withdrawn: ValidatedConfig["withdrawn"] | null;
  historical: { calls: number; periods: [string, number, number][]; oosNetRs: number } | null;
  independent: typeof FORENSIC;
  live: { available: boolean; calls: number; closed: number; unknown: number; pf: number | null; netRs: number | null; maxDD: number | null; winPct: number | null; status: string; reason: string };
}

export function qualityView(records: Record<string, LiveRecord>, configs: ValidatedConfig[] = VALIDATED): QualityView {
  const c = configs.find((x) => x.sym === "CRUDEOIL");
  const rec = c ? records[configTag(c)] : undefined;
  const has = !!rec && rec.closed > 0;
  return {
    status: c?.withdrawn ? "WITHDRAWN — NO TRADE" : FORENSIC.passed ? "Passed" : "Paper forward test only",
    withdrawn: c?.withdrawn ?? null,
    historical: c
      ? {
          calls: c.inSample.calls + (c.validation?.calls ?? 0) + c.outOfSample.calls,
          periods: [
            [c.isLabel ?? "Chosen on", c.inSample.calls, c.inSample.pf],
            ...(c.validation ? [["2021–2022", c.validation.calls, c.validation.pf] as [string, number, number]] : []),
            [c.oosLabel ?? "Judged on", c.outOfSample.calls, c.outOfSample.pf],
          ],
          oosNetRs: c.outOfSample.netRs,
        }
      : null,
    independent: FORENSIC,
    live: {
      available: has,
      calls: rec?.calls ?? 0,
      closed: rec?.closed ?? 0,
      unknown: rec?.unknown ?? 0,
      pf: has ? rec!.pf : null,
      netRs: has ? rec!.netRs : null,
      maxDD: has ? rec!.maxDD : null,
      winPct: has ? rec!.winPct : null,
      status: rec ? rec.status.toUpperCase() : "—",
      reason: rec?.reason ?? "—",
    },
  };
}
