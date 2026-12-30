import type { BestMarket } from "../../hooks/aiBest/useAiBest";
import type { BestSym } from "../../utils/aiBest/kit";
import { freshness } from "../../utils/aiBest/freshness";

type MarketCall =
  | { kind: "active"; side: "CE" | "PE" }
  | { kind: "none" }
  | { kind: "stale" }
  | { kind: "loading" }
  | { kind: "closed" };

function marketCall(m: BestMarket, now: number): MarketCall {
  if (!m.view.session.open) return { kind: "closed" };
  if (m.loading) return { kind: "loading" };

  const latest = m.bars1.length ? m.bars1[m.bars1.length - 1].t : null;
  if (freshness(latest, now).stale) return { kind: "stale" };

  // Count only the visible V1 TRIGGERED setup when its option and complete risk plan exist.
  // WATCH, V2 detections, radar ideas and stale / closed-market readings are not live calls here.
  const decision = m.view.decision;
  if (m.view.verdict !== "TRIGGERED" || !decision?.plan || !m.view.option?.chosen) {
    return { kind: "none" };
  }
  return { kind: "active", side: decision.setup.side };
}

function MarketCallCard({ sym, call }: { sym: BestSym; call: MarketCall }) {
  const isCrude = sym === "CRUDEOIL";
  const name = isCrude ? "Crude Oil" : "Natural Gas";
  const border = isCrude ? "border-sky-200" : "border-orange-200";
  const accent = isCrude ? "text-blue-800" : "text-orange-800";

  let badge = "0 CE · 0 PE";
  let detail = "No confirmed AI-BEST V1 call right now.";
  let tone = "bg-slate-100 text-slate-700";
  if (call.kind === "active") {
    badge = call.side === "CE" ? "1 CE CALL" : "1 PE PUT";
    detail = "TRIGGERED · PAPER / WATCH ONLY";
    tone = call.side === "CE" ? "bg-emerald-100 text-emerald-900" : "bg-rose-100 text-rose-900";
  } else if (call.kind === "stale") {
    badge = "STALE DATA";
    detail = "Call count paused until fresh candles arrive.";
    tone = "bg-amber-100 text-amber-950";
  } else if (call.kind === "loading") {
    badge = "CHECKING";
    detail = "Waiting for the latest market data.";
    tone = "bg-sky-100 text-sky-900";
  } else if (call.kind === "closed") {
    badge = "MCX CLOSED";
    detail = "No current-session call is counted.";
    tone = "bg-slate-100 text-slate-700";
  }

  return (
    <div className={`min-w-0 rounded-2xl border ${border} bg-white p-3 shadow-sm`}>
      <div className="flex items-center justify-between gap-2">
        <p className={`text-[13px] font-black ${accent}`}>{isCrude ? "🛢️" : "🔥"} {name}</p>
        <span className={`shrink-0 rounded-full px-2 py-1 text-[9.5px] font-black ${tone}`}>{badge}</span>
      </div>
      <p className="mt-1 text-[10.5px] font-semibold leading-snug text-slate-600">{detail}</p>
    </div>
  );
}

export function CurrentCalls({ crude, gas, now }: { crude: BestMarket; gas: BestMarket; now: number }) {
  const crudeCall = marketCall(crude, now);
  const gasCall = marketCall(gas, now);
  const calls = [crudeCall, gasCall].filter((call) => call.kind === "active");
  const count = calls.length;
  const allNoCall = crudeCall.kind === "none" && gasCall.kind === "none";
  const allClosed = crudeCall.kind === "closed" && gasCall.kind === "closed";

  const headline = count > 0
    ? `${count} CURRENT PAPER CALL${count === 1 ? "" : "S"}`
    : allNoCall
      ? "NO LIVE CALLS RIGHT NOW"
      : allClosed
        ? "MCX SESSION CLOSED"
        : "WAITING FOR LIVE DATA";

  const subtitle = count > 0
    ? "Current AI-BEST V1 triggered setup(s), after the live option and risk checks."
    : allNoCall
      ? "No confirmed Crude Oil or Natural Gas CE / PE call is active at this moment."
      : "Call counts stay paused for any market with stale, loading or closed-session data.";

  return (
    <section className="overflow-hidden rounded-[24px] border border-indigo-200 bg-white shadow-md" aria-live="polite">
      <div className={`p-3.5 text-white ${count > 0 ? "bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600" : "bg-gradient-to-r from-blue-600 via-indigo-600 to-violet-600"}`}>
        <div className="flex items-center gap-2">
          <span className="text-[21px]" aria-hidden="true">{count > 0 ? "📣" : allNoCall ? "🔎" : "⏳"}</span>
          <div className="min-w-0">
            <p className="text-[9px] font-black uppercase tracking-[0.17em] text-white/80">AI-BEST · CURRENT CALL STATUS</p>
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
        Counts include only a fresh AI-BEST V1 TRIGGERED setup with a usable option and complete risk plan. Paper / watch analysis only — this is not a broker order.
      </p>
    </section>
  );
}
