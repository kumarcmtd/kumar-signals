import type { BestMarket } from "../../hooks/aiBest/useAiBest";
import type { BestSym } from "../../utils/aiBest/kit";
import { freshness } from "../../utils/aiBest/freshness";
import { SETUP_LABEL } from "../../utils/aiBest/kit";

type CallEvidence = {
  probability: BestMarket["targetProbability"];
  optionLabel?: string;
  entry?: number;
  stop?: number;
  target?: number;
  midpoint?: number;
  live?: number | null;
  bid?: number | null;
  premiumMove?: number;
  netRs?: number;
  lots?: number;
};

type MarketCall =
  | ({ kind: "active"; side: "CE" | "PE"; setup: string } & CallEvidence)
  | ({ kind: "blocked"; side: "CE" | "PE"; setup: string; reason: string } & CallEvidence)
  | { kind: "watch"; side: "CE" | "PE"; setup: string; reason: string }
  | { kind: "extended"; side: "CE" | "PE"; setup: string; reason: string }
  | { kind: "none" }
  | { kind: "stale" }
  | { kind: "loading" }
  | { kind: "closed" };

function marketCall(m: BestMarket, now: number): MarketCall {
  if (!m.view.session.open) return { kind: "closed" };
  if (m.loading) return { kind: "loading" };

  const latest = m.bars1.length ? m.bars1[m.bars1.length - 1].t : null;
  if (freshness(latest, now).stale) return { kind: "stale" };

  const decisions = m.view.decisions ?? (m.view.decision ? [m.view.decision] : []);
  const active = m.view.verdict === "TRIGGERED"
    ? (decisions.find((d) => d.pass) ?? m.view.decision)
    : null;
  const blocked = active ? null : decisions
    .filter((d) => d.setup.stage === "TRIGGERED")
    .sort((a, b) => b.score.total - a.score.total)[0];
  const candidate = active ?? blocked;
  const option = m.view.option?.chosen;
  const plan = candidate?.plan;
  const evidence: CallEvidence = {
    probability: m.targetProbability,
    optionLabel: option?.label,
    entry: plan?.buy,
    stop: plan?.stop,
    target: plan?.target,
    midpoint: plan?.t1,
    live: option?.ltp,
    bid: option?.bid,
    premiumMove: plan ? plan.target - plan.buy : undefined,
    netRs: plan?.netRs,
    lots: plan?.lots,
  };

  if (active && plan && option) {
    return { kind: "active", side: active.setup.side, setup: `${SETUP_LABEL[active.setup.id]} · ${active.setup.tf}m`, ...evidence };
  }

  if (blocked) {
    const failed = blocked.checks.filter((k) => k.ok !== true).map((k) => k.label);
    return {
      kind: "blocked",
      side: blocked.setup.side,
      setup: `${SETUP_LABEL[blocked.setup.id]} · ${blocked.setup.tf}m`,
      reason: failed.slice(0, 2).join(" · ") || "A required execution check did not pass.",
      ...evidence,
    };
  }

  const watch = m.view.setups.find((s) => s.stage === "WATCH");
  if (watch) return { kind: "watch", side: watch.side, setup: `${SETUP_LABEL[watch.id]} · ${watch.tf}m`, reason: `Waiting for: ${watch.trigger}` };

  const extended = m.view.setups.find((s) => s.stage === "EXTENDED");
  if (extended) return { kind: "extended", side: extended.side, setup: `${SETUP_LABEL[extended.id]} · ${extended.tf}m`, reason: "The move has already travelled too far beyond its trigger. Do not chase." };

  return { kind: "none" };
}

function MarketCallCard({ sym, call }: { sym: BestSym; call: MarketCall }) {
  const isCrude = sym === "CRUDEOIL";
  const name = isCrude ? "Crude Oil" : "Natural Gas";
  const border = isCrude ? "border-sky-200" : "border-orange-200";
  const accent = isCrude ? "text-blue-800" : "text-orange-800";
  const active = call.kind === "active";

  let badge = "NO SETUP DETECTED";
  let detail = "No current fast setup has been identified.";
  let tone = "bg-slate-100 text-slate-700";
  if (active) {
    badge = call.side === "CE" ? "CE OPTION CANDIDATE" : "PE OPTION CANDIDATE";
    detail = `All strict checks passed · ${call.setup} · paper analysis for your decision`;
    tone = call.side === "CE" ? "bg-emerald-100 text-emerald-900" : "bg-rose-100 text-rose-900";
  } else if (call.kind === "blocked") {
    badge = `${call.side} CANDIDATE · CHECKS FAILED`;
    detail = `${call.setup}: ${call.reason}`;
    tone = "bg-amber-100 text-amber-950";
  } else if (call.kind === "watch") {
    badge = `${call.side} · WAIT FOR TRIGGER`;
    detail = `${call.setup}: ${call.reason}`;
    tone = "bg-sky-100 text-sky-900";
  } else if (call.kind === "extended") {
    badge = `${call.side} · EXTENDED`;
    detail = `${call.setup}: ${call.reason}`;
    tone = "bg-orange-100 text-orange-950";
  } else if (call.kind === "stale") {
    badge = "STALE DATA";
    detail = "No option call is shown until fresh underlying candles arrive.";
    tone = "bg-amber-100 text-amber-950";
  } else if (call.kind === "loading") {
    badge = "CHECKING";
    detail = "Waiting for the latest market and option-chain data.";
    tone = "bg-sky-100 text-sky-900";
  } else if (call.kind === "closed") {
    badge = "MCX CLOSED";
    detail = "No current-session option call is counted.";
    tone = "bg-slate-100 text-slate-700";
  }

  return (
    <div className={`min-w-0 rounded-2xl border ${border} bg-white p-3 shadow-sm`}>
      <div className="flex items-center justify-between gap-2">
        <p className={`text-[13px] font-black ${accent}`}>{isCrude ? "🛢️" : "🔥"} {name}</p>
        <span className={`shrink-0 rounded-full px-2 py-1 text-[9.5px] font-black ${tone}`}>{badge}</span>
      </div>
      <p className="mt-1 text-[10.5px] font-semibold leading-snug text-slate-600">{detail}</p>
      {(call.kind === "active" || call.kind === "blocked") && call.optionLabel && call.entry !== undefined && call.stop !== undefined && call.target !== undefined && (
        <div className="mt-2 rounded-xl border border-indigo-100 bg-indigo-50/70 p-2">
          <p className="text-[11px] font-black leading-snug text-slate-900">{call.optionLabel}</p>
          <div className="mt-1 grid grid-cols-2 gap-1.5">
            <p className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-slate-600">Entry (ask) ₹{call.entry.toFixed(2)}</p>
            <p className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-rose-700">Stop ₹{call.stop.toFixed(2)}</p>
            <p className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-slate-600">Live LTP / bid ₹{call.live?.toFixed(2) ?? "—"} / ₹{call.bid?.toFixed(2) ?? "—"}</p>
            <p className="rounded-lg bg-white px-2 py-1 text-[10px] font-bold text-emerald-700">Main T1 ₹{call.target.toFixed(2)}</p>
          </div>
          {call.midpoint !== undefined && <p className="mt-1 text-[9px] font-semibold text-slate-500">Halfway mark ₹{call.midpoint.toFixed(2)} · main T1 is the per-lot rupee objective.</p>}
          {call.premiumMove !== undefined && call.netRs !== undefined && call.lots !== undefined && (
            <p className="mt-1 text-[9.5px] font-bold text-emerald-800">
              Premium move +{call.premiumMove.toFixed(2)} points · modelled net ₹{Math.round(call.netRs).toLocaleString("en-IN")} for {call.lots} lot{call.lots === 1 ? "" : "s"}
            </p>
          )}

        </div>
      )}
      {(call.kind === "active" || call.kind === "blocked") && call.probability && (
        <div className="mt-2 rounded-lg border border-slate-200 bg-white px-2.5 py-2">
          {call.probability.probabilityPct !== null ? (
            <>
              <p className="text-[11px] font-black text-indigo-900">Observed T1-before-stop rate: {call.probability.probabilityPct}%</p>
              <p className="text-[9px] font-semibold text-slate-500">
                {call.probability.wins}/{call.probability.samples} completed {call.probability.label} calls · 95% range {call.probability.lower95Pct}–{call.probability.upper95Pct}%{call.probability.unknownSamples ? ` · ${call.probability.unknownSamples} unknown excluded` : ""}
              </p>
            </>
          ) : (
            <>
              <p className="text-[10.5px] font-black text-slate-700">Probability not calibrated yet</p>
              <p className="text-[9px] font-semibold text-slate-500">
                {call.probability.samples}/{call.probability.samples + call.probability.needed} completed live-option outcomes · collecting at least 30 before showing a percentage.{call.probability.unknownSamples ? ` ${call.probability.unknownSamples} unknown excluded.` : ""}
              </p>
            </>
          )}
        </div>
      )}
    </div>
  );
}

export function CurrentCalls({ crude, gas, now }: { crude: BestMarket; gas: BestMarket; now: number }) {
  const crudeCall = marketCall(crude, now);
  const gasCall = marketCall(gas, now);
  const count = [crudeCall, gasCall].filter((call) => call.kind === "active").length;
  const allNoCall = crudeCall.kind === "none" && gasCall.kind === "none";
  const allClosed = crudeCall.kind === "closed" && gasCall.kind === "closed";

  const headline = count > 0
    ? `${count} CURRENT OPTION CALL${count === 1 ? "" : "S"}`
    : allNoCall
      ? "NO SETUP DETECTED"
      : allClosed
        ? "MCX SESSION CLOSED"
        : "NO ACTIVE OPTION CALLS";

  const subtitle = count > 0
    ? "Calls are option candidates, not instructions. Each shows its live premium, configured ₹2,000-per-lot target, stop and observed T1 hit rate when enough outcomes exist."
    : allNoCall
      ? "No current fast setup has been detected on either market."
      : "The market cards below show whether a setup was detected, is waiting for a trigger, is extended, or was blocked by an execution check.";

  return (
    <section className="overflow-hidden rounded-[24px] border border-indigo-200 bg-white shadow-md" aria-live="polite">
      <div className={`p-3.5 text-white ${count > 0 ? "bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600" : "bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600"}`}>
        <div className="flex items-center gap-2">
          <span className="text-[21px]" aria-hidden="true">{count > 0 ? "📣" : allNoCall ? "🔎" : "⏳"}</span>
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.17em] text-white/80">AI-BEST · OPTIONS ONLY · CURRENT CALLS</p>
            <h2 className="text-[17px] font-black leading-tight">{headline}</h2>
          </div>
          <span className="ml-auto rounded-full border border-white/30 bg-white/15 px-2 py-1 text-[10px] font-black">{count} / 2</span>
        </div>
        <p className="mt-1 text-[10.5px] font-semibold leading-snug text-white/90">{subtitle}</p>
      </div>
      <div className="grid grid-cols-1 gap-2 bg-gradient-to-br from-sky-50 via-white to-violet-50 p-2.5 sm:grid-cols-2">
        <MarketCallCard sym="CRUDEOIL" call={crudeCall} />
        <MarketCallCard sym="NATURALGAS" call={gasCall} />
      </div>
      <p className="px-3 pb-3 text-[9.5px] font-semibold leading-snug text-slate-500">
        Paper option tracking samples each market's selected contract bid about every 8 seconds while AI-BEST is open. Percentages are observed T1-before-stop rates from completed samples, not forecasts or guarantees; missed quote intervals can be unobserved. No broker order is placed.
      </p>
    </section>
  );
}
