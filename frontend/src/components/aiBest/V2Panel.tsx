// AI-BEST V2 comparison: the existing engine's verdict next to Engines A / B / C and the combined decision, the
// underlying signal kept apart from option execution (with the exact blocking reason), the full output for the
// best opportunity, the live-data audit and the replay results. Paper only -- an engine that did not pass its
// training replay is DETECTION ONLY and never executable.

import type { BestView } from "../../utils/aiBest/engine";
import type { BestSym } from "../../utils/aiBest/kit";
import { SETUP_LABEL } from "../../utils/aiBest/kit";
import type { V2View } from "../../utils/aiBestV2/engineV2";
import { AI_BEST_V2_FACTS } from "../../utils/aiBestV2/factsV2";
import { ENGINE_NAME, OPP_LABEL, type EngineId } from "../../utils/aiBestV2/kit";
import type { OppDecision } from "../../utils/aiBestV2/scanV2";
import { staleText, type Freshness } from "../../utils/aiBest/freshness";
import { checkIcon, clock, shownHeadline } from "./look";
import { V2Detail } from "./V2Detail";

const STATUS_LOOK: Record<string, string> = {
  "EXECUTABLE PAPER SIGNAL": "from-emerald-500 via-teal-500 to-cyan-500 text-white",
  "PRICE CONFIRMED — EXECUTION BLOCKED": "from-violet-500 via-fuchsia-500 to-pink-500 text-white",
  WATCH: "from-amber-300 via-orange-400 to-pink-400 text-amber-950",
  "EXTENDED — DO NOT CHASE": "from-slate-400 to-slate-500 text-white",
  "NO OPPORTUNITY": "from-sky-400 via-cyan-400 to-teal-400 text-white",
  "MCX CLOSED": "from-slate-300 to-slate-400 text-slate-800",
  "DATA UNAVAILABLE": "from-slate-300 to-slate-400 text-slate-800",
  "DATA INCOMPLETE": "from-rose-200 to-rose-300 text-rose-950",
};
const ENGINE_TINT: Record<EngineId, string> = { A: "from-orange-50 to-amber-50 ring-orange-200", B: "from-sky-50 to-indigo-50 ring-sky-200", C: "from-fuchsia-50 to-pink-50 ring-fuchsia-200" };

function Tile({ name, tint, status, what, score }: { name: string; tint: string; status: string; what: string; score: string }) {
  return (
    <div className={`rounded-2xl bg-gradient-to-br p-2 ring-1 ${tint}`}>
      <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">{name}</p>
      <p className="text-[11.5px] font-black leading-tight text-slate-900">{status}</p>
      <p className="text-[10.5px] font-semibold leading-tight text-slate-600">{what}</p>
      <p className="text-[10px] font-bold text-slate-500">{score}</p>
    </div>
  );
}

const oneLine = (x: OppDecision | null) => (x ? `${OPP_LABEL[x.opp.id]} · ${x.opp.side} · ${x.opp.tf}m` : "nothing forming");
const statusOf = (x: OppDecision | null) => (!x ? "—" : x.exec.executable ? "EXECUTABLE (paper)" : x.exec.status === "PRICE CONFIRMED — EXECUTION BLOCKED" ? "CONFIRMED · blocked" : x.exec.status === "WATCH" ? "WATCH" : "EXTENDED");
/** With stale data an old reading is history, never a current status. */
const shortStatus = (x: OppDecision | null, stale = false) => (x && stale ? `STALE · was ${statusOf(x)}` : statusOf(x));
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** stale = MCX open but the newest 1-minute candle is old: the last detection is shown only as history -- labelled
 *  STALE with its candle time, no trade plan, execution blocked. */
export function V2Panel({ sym, v1, v, stale = null }: { sym: BestSym; v1: BestView; v: V2View; stale?: Freshness | null }) {
  const c = v.combined;
  const facts = AI_BEST_V2_FACTS.markets[sym];
  const dir = c ? (c.opp.side === "CE" ? "BULLISH" : "BEARISH") : null;
  const stage = c ? (c.opp.stage === "CONFIRMED" ? (c.opp.extended ? "EXTENDED" : "CONFIRMED") : "WATCH") : null;
  const old = stale !== null;
  return (
    <div className="space-y-2.5">
      {stale ? (
        <div className="rounded-2xl bg-gradient-to-r from-amber-200 via-orange-200 to-amber-200 p-2.5 text-amber-950 shadow-md ring-2 ring-amber-400">
          <p className="text-[10px] font-black uppercase tracking-widest opacity-80">V2 combined · {facts.validated ? "replay passed (paper)" : "DETECTION ONLY — not validated"}</p>
          <p className="text-[14px] font-black leading-snug">⚠️ STALE — NOT A LIVE OPPORTUNITY</p>
          <p className="text-[11.5px] font-bold">{sentence(staleText(stale))}. Execution is blocked until fresh candles arrive.</p>
          <p className="mt-0.5 text-[11px] font-semibold opacity-80">Last reading (old, not now): {v.headline}</p>
        </div>
      ) : (
        <div className={`rounded-2xl bg-gradient-to-r p-2.5 shadow-md ${STATUS_LOOK[v.status] ?? STATUS_LOOK["NO OPPORTUNITY"]}`}>
          <p className="text-[10px] font-black uppercase tracking-widest opacity-80">V2 combined · {facts.validated ? "replay passed (paper)" : "DETECTION ONLY — not validated"}</p>
          <p className="text-[14px] font-black leading-snug">{v.headline}</p>
        </div>
      )}
      {c && (
        <div className={`grid grid-cols-1 gap-1 rounded-2xl bg-white p-2 ring-2 ${old ? "ring-amber-300" : "ring-violet-200"}`}>
          <p className="text-[12px] font-black text-slate-900">
            REFERENCE DIRECTION (not a futures call): <span className={c.opp.side === "CE" ? "text-emerald-700" : "text-rose-700"}>{`${dir} ${stage}`}</span>
            {stale && <span className="text-amber-700">{` — as of ${clock(stale.lastEnd)} IST, STALE`}</span>}
          </p>
          <p className="text-[12px] font-black text-slate-900">
            OPTION CALL STATUS: <span className={!old && c.exec.executable ? "text-emerald-700" : "text-fuchsia-700"}>{old ? "BLOCKED — stale data" : c.exec.executable ? "PAPER OPTION SETUP READY" : "NO OPTION CALL — BLOCKED"}</span>
          </p>
          {(old || !c.exec.executable) && <p className="text-[11.5px] font-bold text-slate-700">REASON: {stale ? (stale.ageMin === null ? "stale data — no 1-minute candles" : `stale data — the newest 1-minute candle closed ${stale.ageMin} min ago`) : (c.exec.blockedBy[0] ?? "—")}</p>}
        </div>
      )}
      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
        <Tile name="Existing engine (v1)" tint="from-slate-50 to-violet-50 ring-violet-200" status={v1.verdict === "CLOSED" ? "MCX CLOSED" : v1.verdict} what={v1.decision ? `${SETUP_LABEL[v1.decision.setup.id]} · ${v1.decision.setup.side} · ${v1.decision.setup.tf}m` : shownHeadline(v1.headline, false).slice(0, 60)} score={v1.decision ? `score ${v1.decision.score.total} (75+ needed)` : ""} />
        {(["A", "B", "C"] as const).map((e) => (
          <Tile key={e} name={`Engine ${e} · ${ENGINE_NAME[e]}`} tint={ENGINE_TINT[e]} status={shortStatus(v.byEngine[e], old)} what={oneLine(v.byEngine[e])} score={v.byEngine[e] ? `score ${v.byEngine[e]!.score.opportunity}` : e === "C" ? "needs news / weather / EIA + a reaction" : ""} />
        ))}
        <Tile name="V2 combined" tint="from-emerald-50 to-cyan-50 ring-emerald-200" status={shortStatus(c, old)} what={oneLine(c)} score={c ? `score ${c.score.opportunity}` : ""} />
      </div>
      {c && !old && <V2Detail x={c} sym={sym} atr5={v.atr5} rel={v.rel} />}
      {c && old && <p className="rounded-2xl bg-amber-50 p-2 text-[11px] font-bold text-amber-900">Trade plan hidden (entry, stop, targets, strike, premiums): it would be built on stale prices.</p>}
      {c && (
        <details className="rounded-2xl bg-slate-50 p-2">
          <summary className="text-[11.5px] font-black text-slate-700">🚦 Why / why not — every execution check</summary>
          <ul className="mt-1 space-y-0.5">
            {c.exec.checks.map((k) => (
              <li key={k.label} className={`text-[11px] font-semibold ${k.ok === true ? "text-slate-600" : "text-rose-700"}`}>
                {checkIcon(k.ok)} {k.label}
              </li>
            ))}
          </ul>
        </details>
      )}
      {v.all.length > 1 && (
        <details className="rounded-2xl bg-slate-50 p-2">
          <summary className="text-[11.5px] font-black text-slate-700">{stale ? `⚡ All V2 readings at ${clock(stale.lastEnd)} IST — STALE (${v.all.length})` : `⚡ All V2 opportunities now (${v.all.length})`}</summary>
          <ul className="mt-1 space-y-0.5">
            {v.all.slice(0, 12).map((x) => (
              <li key={`${x.opp.engine}-${x.opp.id}-${x.opp.side}-${x.opp.tf}-${x.opp.detectedAt}`} className="text-[11px] font-semibold text-slate-700">
                {x.opp.side === "CE" ? "🟢" : "🔴"} {x.opp.engine} · {OPP_LABEL[x.opp.id]} · {x.opp.tf}m — {shortStatus(x, old)} · score {x.score.opportunity}
              </li>
            ))}
          </ul>
        </details>
      )}
      <details className="rounded-2xl bg-teal-50 p-2">
        <summary className="text-[11.5px] font-black text-teal-800">🩺 Live data audit — execution is blocked when a critical row fails</summary>
        <ul className="mt-1 space-y-0.5">
          {v.rel.map((r) => (
            <li key={r.label} className="text-[11px] font-semibold text-slate-700">
              {checkIcon(r.ok)} {r.label}: {r.detail}
              {r.critical ? "" : " (info)"}
            </li>
          ))}
        </ul>
      </details>
      <div className="rounded-2xl bg-gradient-to-r from-orange-50 via-amber-50 to-yellow-50 p-2">
        <p className="text-[11.5px] font-black text-orange-800">🔬 V2 replay: {facts.verdict}</p>
        <p className="text-[10.5px] font-semibold text-slate-500">{AI_BEST_V2_FACTS.audited ? `${AI_BEST_V2_FACTS.period} · runs ${AI_BEST_V2_FACTS.runs} · rules ${AI_BEST_V2_FACTS.commit}. ${AI_BEST_V2_FACTS.rounds}` : "Replay not finished."}</p>
        <ul className="mt-0.5 space-y-0.5">
          {facts.lines.map((l) => (
            <li key={l} className="text-[11px] font-semibold text-slate-700">
              • {l}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
