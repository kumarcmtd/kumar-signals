// The AI CALL PERFORMANCE REPORT screen. Presentational only: it is handed the calls (utils/callReport/report.ts)
// and the state of each source, and never fetches, writes or changes a record.

import { useMemo, useState } from "react";
import {
  ALL_PAGES,
  dayRange,
  filterRows,
  groupSummaries,
  istDateTime,
  istDay,
  periodRange,
  RESULTS,
  rupees,
  summarize,
  SYM_NAME,
  SYMS,
  type BuiltReport,
  type CallResult,
  type CallRow,
  type Levels,
  type Period,
  type Summary,
  type Sym,
} from "../../utils/callReport/report";

export type SourceState<T> = { state: "loading" } | { state: "error"; message: string } | ({ state: "ok" } & T);

export interface ReportSources {
  ledger: SourceState<{ calls: number; since: number | null }>;
  cards: SourceState<{ calls: number }>;
  logs: { keys: number; calls: number };
  best: { calls: number };
}

export interface CallReportViewProps {
  built: BuiltReport;
  sources: ReportSources;
  now: number;
  /** Starting filters (the screen keeps its own afterwards). */
  initial?: { period?: Period | "dates"; sym?: Sym | "ALL"; page?: string };
}

const PAGE_SIZE = 40;

const RESULT_LOOK: Record<CallResult, { bg: string; fg: string }> = {
  "TARGET HIT": { bg: "#D1FAE5", fg: "#065F46" },
  "STOP LOSS HIT": { bg: "#FFE4E6", fg: "#9F1239" },
  PROFIT: { bg: "#DCFCE7", fg: "#166534" },
  LOSS: { bg: "#FEE2E2", fg: "#991B1B" },
  AMBIGUOUS: { bg: "#FEF3C7", fg: "#92400E" },
  OPEN: { bg: "#E0F2FE", fg: "#075985" },
  UNVERIFIED: { bg: "#F1F5F9", fg: "#334155" },
};

const PERIODS: [Period | "dates", string][] = [
  ["today", "Today"],
  ["7d", "7 days"],
  ["30d", "30 days"],
  ["90d", "90 days"],
  ["all", "All"],
  ["dates", "Dates"],
];

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? "" : "s"}`;
const num = (n: number | null) => (n === null ? "—" : n.toLocaleString("en-IN", { maximumFractionDigits: 2 }));
const tone = (n: number) => (n > 0 ? "text-emerald-600" : n < 0 ? "text-rose-600" : "text-slate-700");

function Chip({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={`rounded-full px-2.5 py-1 text-[11px] font-black ${on ? "bg-slate-800 text-white" : "bg-slate-100 text-slate-600"}`}>
      {label}
    </button>
  );
}

function Tile({ k, v, sub, cls }: { k: string; v: string | number; sub?: string; cls?: string }) {
  return (
    <div className="rounded-2xl bg-slate-50 px-1.5 py-1.5 text-center">
      <p className="text-[9px] font-black uppercase leading-tight text-slate-500">{k}</p>
      <p className={`whitespace-nowrap text-[15px] font-black ${cls ?? "text-slate-800"}`}>{v}</p>
      {sub ? <p className="text-[9px] leading-tight text-slate-500">{sub}</p> : null}
    </div>
  );
}

function SourceLine({ name, s }: { name: string; s: string }) {
  return (
    <li>
      <span className="font-black text-slate-700">{name}:</span> {s}
    </li>
  );
}

function sourceText(s: SourceState<{ calls: number; since?: number | null }>, what: string): string {
  if (s.state === "loading") return "loading…";
  if (s.state === "error") return `not available — ${s.message}`;
  return `${s.calls} ${what}${s.since ? ` (kept since ${istDateTime(s.since)})` : ""}`;
}

function SummaryBlock({ s }: { s: Summary }) {
  const futuresLevels = s.targetFutures + s.stopFutures;
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-4 gap-1">
        <Tile k="Total" v={s.total} />
        <Tile k="Target hit" v={s.counts["TARGET HIT"]} cls="text-emerald-700" sub={`${s.targetPremium} option · ${s.targetFutures} futures`} />
        <Tile k="Stop-loss hit" v={s.counts["STOP LOSS HIT"]} cls="text-rose-700" sub={`${s.stopPremium} option · ${s.stopFutures} futures`} />
        <Tile k="Ambiguous" v={s.counts.AMBIGUOUS} cls="text-amber-700" />
        <Tile k="Profitable" v={s.profitable} cls="text-emerald-700" />
        <Tile k="Loss-making" v={s.lossMaking} cls="text-rose-700" />
        <Tile k="Open" v={s.counts.OPEN} cls="text-sky-700" />
        <Tile k="Unverified" v={s.counts.UNVERIFIED} />
      </div>
      <div className="grid grid-cols-4 gap-1">
        <Tile k="Win rate" v={s.winPct === null ? "—" : `${s.winPct}%`} sub={`${s.profitable} of ${s.priced} priced`} />
        <Tile k="Gross profit" v={rupees(s.grossProfitRs)} cls="text-emerald-700" />
        <Tile k="Gross loss" v={rupees(s.grossLossRs)} cls="text-rose-700" />
        <Tile k="Charges" v={`₹${s.chargesRs.toLocaleString("en-IN")}`} />
      </div>
      <div className="grid grid-cols-2 gap-1">
        <Tile k="Net P&L after charges" v={rupees(s.netRs)} cls={tone(s.netRs)} sub={`${s.priced} priced calls · 1 lot each`} />
        <Tile
          k="Target vs stop (levels)"
          v={s.targetVsStopPct === null ? "—" : `${s.targetVsStopPct}%`}
          sub={`${s.counts["TARGET HIT"]} targets · ${s.counts["STOP LOSS HIT"]} stops`}
        />
      </div>
      <p className="text-[10.5px] leading-snug text-slate-600" data-testid="result-counts">
        <span className="font-black">Results:</span> {RESULTS.map((r) => `${r} ${s.counts[r]}`).join(" · ")} — together {s.total}
      </p>
      <p className="text-[10.5px] leading-snug text-slate-500">
        Rupees, wins and losses come only from the {s.priced} call{s.priced === 1 ? "" : "s"} with BOTH the option's entry and exit price recorded.
        {futuresLevels > 0
          ? ` ${futuresLevels} target/stop result${futuresLevels === 1 ? " was" : "s were"} decided on the futures price (Trade Card, AI-BEST, Ai Happy): a level hit, not option money unless priced.`
          : ""}{" "}
        Open, unverified and ambiguous calls are never counted as wins or losses.
      </p>
    </div>
  );
}

function GroupTable({ title, groups }: { title: string; groups: { key: string; s: Summary }[] }) {
  if (!groups.length) return null;
  return (
    <div className="space-y-1">
      <p className="text-[11px] font-black uppercase tracking-wide text-slate-500">{title}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[600px] text-[11px]">
          <thead>
            <tr className="text-left text-[9.5px] uppercase text-slate-400">
              <th className="font-bold">Name</th>
              <th className="text-right font-bold">Calls</th>
              <th className="text-right font-bold">Target</th>
              <th className="text-right font-bold">Stop</th>
              <th className="text-right font-bold">Profitable</th>
              <th className="text-right font-bold">Loss-making</th>
              <th className="text-right font-bold">Ambig.</th>
              <th className="text-right font-bold">Open</th>
              <th className="text-right font-bold">Unverif.</th>
              <th className="text-right font-bold">Win %</th>
              <th className="text-right font-bold">Net ₹</th>
            </tr>
          </thead>
          <tbody>
            {groups.map(({ key, s }) => (
              <tr key={key} className="border-t border-slate-100">
                <td className="py-0.5 font-bold text-slate-700">{key}</td>
                <td className="text-right text-slate-700">{s.total}</td>
                <td className="text-right text-emerald-700">{s.counts["TARGET HIT"]}</td>
                <td className="text-right text-rose-700">{s.counts["STOP LOSS HIT"]}</td>
                <td className="text-right text-emerald-700">{s.profitable}</td>
                <td className="text-right text-rose-700">{s.lossMaking}</td>
                <td className="text-right text-amber-700">{s.counts.AMBIGUOUS}</td>
                <td className="text-right text-sky-700">{s.counts.OPEN}</td>
                <td className="text-right text-slate-500">{s.counts.UNVERIFIED}</td>
                <td className="text-right font-black text-slate-800">{s.winPct === null ? "—" : `${s.winPct}%`}</td>
                <td className={`text-right font-black ${tone(s.netRs)}`}>{s.priced ? rupees(s.netRs) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LevelsLine({ l, label }: { l: Levels; label: string }) {
  return (
    <p className="text-[11px] text-slate-700">
      <span className="font-black">{label}:</span> Entry {num(l.entry)} · SL {num(l.stop)} · T1 {num(l.t1)} · T2 {num(l.t2)} · T3 {num(l.t3)}
      {l.note ? <span className="text-slate-500"> ({l.note})</span> : null}
    </p>
  );
}

const tick = (v: boolean | undefined) => (v === undefined ? "?" : v ? "✓" : "✗");
const LEVEL = ["t1", "t2", "t3"] as const;
/** "T1 ✓ · T2 ✗ · T3 —" (— = the call had no such level). */
function reachedText(r: CallRow): string {
  if (!r.reached) return "not recorded";
  return LEVEL.map((k, i) => `T${i + 1} ${r.plan[k] === null && (r.alt?.[k] ?? null) === null ? "—" : tick(r.reached?.[i])}`).join(" · ");
}

export function CallCard({ r }: { r: CallRow }) {
  const look = RESULT_LOOK[r.result];
  const unitLabel = (u: Levels["unit"]) => (u === "premium" ? "Option premium" : "Futures (reference)");
  return (
    <div className="space-y-0.5 rounded-2xl border border-slate-100 bg-white px-3 py-2 shadow-sm" data-result={r.result}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12px] font-black text-slate-800">
          {r.page} · {SYM_NAME[r.sym]} · {r.side} {r.strike === null ? "strike not recorded" : num(r.strike)} · {r.tf === "—" ? "TF not recorded" : r.tf}
          {r.practice ? <span className="ml-1 rounded bg-violet-100 px-1 text-[9.5px] text-violet-700">PRACTICE</span> : null}
        </p>
        <span className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black" style={{ background: look.bg, color: look.fg }}>
          {r.result}
        </span>
      </div>
      <p className="text-[10.5px] text-slate-500">
        {istDateTime(r.at)}
        {r.setup ? ` · ${r.setup}` : ""} · Expiry: {r.expiry ?? "not recorded"}
      </p>
      <LevelsLine l={r.plan} label={unitLabel(r.plan.unit)} />
      {r.alt ? <LevelsLine l={r.alt} label={unitLabel(r.alt.unit)} /> : null}
      <p className="text-[11px] text-slate-700">
        <span className="font-black">Targets reached:</span> {reachedText(r)} ·{" "}
        <span className="font-black">Exit:</span> {r.reason}
        {r.exitAt !== null ? ` · ${istDateTime(r.exitAt)}` : ""}
        {r.exitPremium !== null ? ` · option ${num(r.exitPremium)} (recorded)` : ""}
        {r.exitFut !== null ? ` · futures ${num(r.exitFut)}` : ""}
        {r.futPts !== null ? ` (${r.futPts > 0 ? "+" : r.futPts < 0 ? "−" : ""}${num(Math.abs(r.futPts))} pts in the call's favour)` : ""}
      </p>
      {r.money ? (
        <p className="text-[11px]">
          <span className="font-black text-slate-700">1 lot ({r.money.lotSize.toLocaleString("en-IN")}):</span> Gross <span className={tone(r.money.grossRs)}>{rupees(r.money.grossRs)}</span> · Charges ₹
          {r.money.chargesRs.toLocaleString("en-IN")} · Net <span className={`font-black ${tone(r.money.netRs)}`}>{rupees(r.money.netRs)}</span>
        </p>
      ) : (
        <p className="text-[11px] text-slate-500">
          <span className="font-black">P&amp;L:</span> {r.result === "OPEN" ? "still running" : "UNVERIFIED — no recorded option entry and exit price pair"}
        </p>
      )}
      <p className="text-[10px] leading-snug text-slate-500">{r.evidence}</p>
    </div>
  );
}

function BestCallCard({ r }: { r: CallRow }) {
  const money = r.money;
  if (!money) return null;
  const look = RESULT_LOOK[r.result];
  return (
    <div className="rounded-2xl border border-emerald-100 bg-white px-3 py-2.5 shadow-sm" data-testid="best-call-card" data-result={r.result}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[12px] font-black text-slate-800">{r.page} · {SYM_NAME[r.sym]}</p>
          <p className="text-[11px] font-bold text-slate-600">
            {r.side} {r.strike === null ? "strike not recorded" : num(r.strike)} · {r.tf === "—" ? "TF not recorded" : r.tf}
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className={`text-[15px] font-black ${tone(money.netRs)}`}>{rupees(money.netRs)}</p>
          <p className="text-[9px] font-bold text-slate-500">NET · 1 LOT</p>
        </div>
      </div>
      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[10px] text-slate-600">
        <span className="rounded-full px-2 py-0.5 font-black" style={{ background: look.bg, color: look.fg }}>{r.result}</span>
        <span>{istDateTime(r.at)}</span>
      </div>
      <p className="mt-1 text-[11px] font-semibold text-slate-700">
        Option entry ₹{num(r.plan.entry)} · exit ₹{num(r.exitPremium)}
      </p>
      <p className="text-[10px] text-slate-500">
        Gross {rupees(money.grossRs)} · charges ₹{money.chargesRs.toLocaleString("en-IN")} · {r.reason}
      </p>
    </div>
  );
}

/** Winners only when the report has a recorded option entry/exit pair and positive net after charges. */
export function bestCallRows(rows: readonly CallRow[]): CallRow[] {
  return rows
    .filter((r) => (r.result === "PROFIT" || r.result === "TARGET HIT") && r.money !== null && r.money.netRs > 0)
    .slice()
    .sort((a, b) => (b.money?.netRs ?? 0) - (a.money?.netRs ?? 0) || b.at - a.at);
}

export function CallReportView({ built, sources, now, initial }: CallReportViewProps) {
  const [period, setPeriod] = useState<Period | "dates">(initial?.period ?? "all");
  const [fromDay, setFromDay] = useState(istDay(now - 6 * 86_400_000));
  const [toDay, setToDay] = useState(istDay(now));
  const [sym, setSym] = useState<Sym | "ALL">(initial?.sym ?? "ALL");
  const [page, setPage] = useState<string>(initial?.page ?? ALL_PAGES);
  const [shown, setShown] = useState(PAGE_SIZE);
  const [showDetails, setShowDetails] = useState(false);

  const pages = useMemo(() => [...new Set(built.rows.map((r) => r.page))].sort((a, b) => a.localeCompare(b)), [built.rows]);
  const range = useMemo(() => (period === "dates" ? dayRange(fromDay, toDay) : periodRange(period, now)), [period, fromDay, toDay, now]);
  const rows = useMemo(() => filterRows(built.rows, { ...range, sym, page }), [built.rows, range, sym, page]);
  const bestRows = useMemo(() => bestCallRows(rows), [rows]);
  const bestShown = bestRows.slice(0, 5);
  const bestNet = bestRows.reduce((sum, r) => sum + (r.money?.netRs ?? 0), 0);
  const total = useMemo(() => summarize(rows), [rows]);
  const bySym = useMemo(() => groupSummaries(rows, (r) => SYM_NAME[r.sym]), [rows]);
  const byPage = useMemo(() => groupSummaries(rows, (r) => r.page), [rows]);

  return (
    <div className="-mx-4 -mt-4 min-h-screen space-y-3 px-3 pb-6 pt-3 text-slate-800" style={{ background: "linear-gradient(180deg,#EEF2FF 0%,#F8FAFC 50%,#F0FDF4 100%)" }}>
      <div className="rounded-3xl px-4 py-3 text-white shadow" style={{ background: "linear-gradient(135deg,#1E293B,#4338CA)" }}>
        <div className="flex items-start justify-between gap-2">
          <div>
            <h1 className="text-[17px] font-black tracking-wide">AI CALL PERFORMANCE REPORT</h1>
            <p className="text-[11px] leading-snug text-indigo-100">
              Every call the app recorded, scored only on recorded prices. Paper record — not broker fills, not a backtest.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-2 rounded-3xl bg-white px-3 py-3 shadow-sm" data-testid="best-calls-section">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-[12px] font-black uppercase tracking-wide text-slate-700">Best recorded calls</p>
            <p className="text-[10px] text-slate-500">
              {bestRows.length} verified profitable call{bestRows.length === 1 ? "" : "s"} · ranked by recorded option P&amp;L
            </p>
          </div>
          <div className="shrink-0 text-right">
            <p className={`text-[13px] font-black ${tone(bestNet)}`}>{rupees(bestNet)}</p>
            <p className="text-[9px] font-bold text-slate-500">TOTAL NET</p>
          </div>
        </div>
        {bestShown.length > 0 ? (
          <div className="space-y-2">
            {bestShown.map((r) => <BestCallCard key={r.uid} r={r} />)}
            {bestRows.length > bestShown.length ? (
              <p className="text-center text-[10px] text-slate-500">Showing the top {bestShown.length} of {bestRows.length} profitable calls.</p>
            ) : null}
          </div>
        ) : (
          <p className="rounded-xl bg-slate-50 px-3 py-3 text-center text-[11px] leading-snug text-slate-600">
            No verified profitable calls with a recorded option entry and exit premium in these filters. Futures-level target hits without recorded option P&amp;L are kept in the full report, not labelled as option profits.
          </p>
        )}
        <p className="text-[9.5px] leading-snug text-slate-500">
          Paper results from recorded last-traded premiums, one lot and standard MCX charges — not broker fills or a promise of future results.
        </p>
      </div>

      <button
        type="button"
        data-testid="toggle-report-details"
        aria-expanded={showDetails}
        onClick={() => setShowDetails((v) => !v)}
        className="flex w-full items-center justify-between rounded-2xl border border-slate-200 bg-white px-3 py-3 text-left shadow-sm"
      >
        <span>
          <span className="block text-[12px] font-black text-slate-800">{showDetails ? "Hide detailed report" : "Show full report"}</span>
          <span className="block text-[10px] text-slate-500">Sources, filters, performance summary and all recorded calls</span>
        </span>
        <span className="text-[18px] font-black text-slate-500">{showDetails ? "−" : "+"}</span>
      </button>

      {showDetails ? (
        <>
      <div className="rounded-3xl bg-white px-3 py-2.5 shadow-sm">
        <p className="text-[11px] font-black uppercase tracking-wide text-slate-500">Where the calls come from</p>
        <ul className="mt-1 space-y-0.5 text-[11px] text-slate-600">
          <SourceLine name="Permanent server ledger" s={sourceText(sources.ledger, "closed calls")} />
          <SourceLine name="Trade logs on this phone (synced)" s={`${sources.logs.calls} calls in ${sources.logs.keys} logs`} />
          <SourceLine name="Trade Card / Ai-Trust log (server)" s={sourceText(sources.cards, "calls")} />
          <SourceLine name="AI-BEST (this phone only)" s={`${sources.best.calls} signals — AI-BEST keeps its list on the device`} />
          {built.duplicates > 0 ? <SourceLine name="Not counted" s={`${built.duplicates} duplicate line${built.duplicates === 1 ? "" : "s"} (the same signal recorded twice)`} /> : null}
          {built.unattributed.length > 0 ? (
            <SourceLine
              name="Not shown"
              s={`${plural(built.unattributed.reduce((n, u) => n + u.calls, 0), "call")} in ${plural(built.unattributed.length, "older log")} no page report counts (${built.unattributed.map((u) => u.key).join(", ")})`}
            />
          ) : null}
          {built.unreadable > 0 ? <SourceLine name="Unreadable" s={`${built.unreadable} malformed record${built.unreadable === 1 ? "" : "s"} skipped`} /> : null}
        </ul>
      </div>

      <div className="space-y-2 rounded-3xl bg-white px-3 py-2.5 shadow-sm">
        <div className="flex flex-wrap gap-1">
          {PERIODS.map(([p, label]) => (
            <Chip key={p} on={period === p} label={label} onClick={() => setPeriod(p)} />
          ))}
        </div>
        {period === "dates" ? (
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
            <label>
              From <input type="date" value={fromDay} onChange={(e) => setFromDay(e.target.value)} className="rounded border border-slate-200 px-1 py-0.5" />
            </label>
            <label>
              To <input type="date" value={toDay} onChange={(e) => setToDay(e.target.value)} className="rounded border border-slate-200 px-1 py-0.5" />
            </label>
            <span className="text-slate-400">IST days, both included</span>
          </div>
        ) : null}
        <div className="flex flex-wrap gap-1">
          <Chip on={sym === "ALL"} label="Both markets" onClick={() => setSym("ALL")} />
          {SYMS.map((s) => (
            <Chip key={s} on={sym === s} label={SYM_NAME[s]} onClick={() => setSym(s)} />
          ))}
        </div>
        <label className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
          Page
          <select value={page} onChange={(e) => setPage(e.target.value)} className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px]">
            <option value={ALL_PAGES}>All pages</option>
            {pages.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="space-y-3 rounded-3xl bg-white px-3 py-2.5 shadow-sm">
        <p className="text-[11px] font-black uppercase tracking-wide text-slate-500">Performance summary</p>
        <SummaryBlock s={total} />
        <GroupTable title="By commodity" groups={bySym} />
        <GroupTable title="By page" groups={byPage} />
      </div>

      <div className="space-y-1.5">
        <p className="px-1 text-[11px] font-black uppercase tracking-wide text-slate-500">
          Calls ({rows.length}){rows.length > shown ? ` · showing the newest ${shown}` : ""}
        </p>
        {rows.length === 0 ? <p className="rounded-2xl bg-white px-3 py-3 text-center text-[12px] text-slate-500">No recorded calls match these filters.</p> : null}
        {rows.slice(0, shown).map((r) => (
          <CallCard key={r.uid} r={r} />
        ))}
        {rows.length > shown ? (
          <button type="button" onClick={() => setShown((n) => n + PAGE_SIZE)} className="w-full rounded-2xl bg-slate-800 py-2 text-[12px] font-black text-white">
            Show {Math.min(PAGE_SIZE, rows.length - shown)} more
          </button>
        ) : null}
      </div>

      <details className="rounded-3xl bg-white px-3 py-2.5 text-[11px] leading-snug text-slate-600 shadow-sm">
        <summary className="font-black text-slate-700">How to read this report</summary>
        <ul className="mt-1 list-disc space-y-1 pl-4">
          <li>
            <b>TARGET HIT / STOP LOSS HIT</b>: the call closed at its target or its original stop. On the trade-log pages that is decided on the option's own
            live price; on the Trade Card, AI-BEST and Ai Happy it is decided on the futures price.
          </li>
          <li>
            <b>PROFIT / LOSS</b>: closed another way (a trailing stop after a target, the day end, a timed exit) with both option prices recorded; above zero
            after charges is a PROFIT.
          </li>
          <li>
            <b>AMBIGUOUS</b>: the futures touched the stop and the target inside one candle, so the order is unknown. Only the Trade Card&apos;s record can show
            this. Ai Happy and AI-BEST book such a candle as a stop and keep no candle data, so their stops may include a few of these.
          </li>
          <li>
            <b>UNVERIFIED</b>: closed, but no exit price was recorded (a close by hand, a day-end close with no quote, excluded data), or a futures-decided
            call ended without reaching a level. Never counted as a win or a loss.
          </li>
          <li>
            <b>Rupees</b>: one lot at the recorded last traded prices (no quantity is recorded with these calls), less MCX charges: brokerage, exchange fee,
            CTT, stamp duty, SEBI fee and GST. These calls kept no cost snapshot, so the app&apos;s standard MCX cost model is applied to every one. The
            bid-ask spread is not included, so a real order would do somewhat worse.
          </li>
          <li>
            <b>Futures-decided calls</b> (Trade Card, AI-BEST) never get rupees: the Trade Card only estimates its option exit, and AI-BEST models it.
          </li>
          <li>
            <b>Expiry</b> is shown only where the record kept it (AI-BEST). The trade logs and the Trade Card do not record it, and it is never guessed.
          </li>
        </ul>
      </details>

        </>
      ) : null}
    </div>
  );
}
