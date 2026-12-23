// One market's Ai Happy answer after the strategy audit: a paper forward-test
// call with every detail -- or NO TRADE – CONDITIONS NOT FAVOURABLE with the
// conditions that are not met. A running call shows its progress on the price scale.

import { Link } from "react-router-dom";
import type { ValidatedMarket } from "../../hooks/happy/useValidatedMarket";
import type { Check, LiveSignal } from "../../utils/strategy/live";
import { PriceScale } from "../CallCardKit";
import { inr, LOT, MARKET, signedRs, type HappySym } from "./happyStyle";
import { RiskPlanBox } from "./RiskPlanBox";
import { REALITY } from "../../utils/audit/realityFacts";

const istTime = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
const LOOK = {
  CE: { bg: "linear-gradient(135deg,#047857 0%,#10B981 55%,#84CC16 100%)", glow: "0 0 0 3px #A7F3D0, 0 12px 28px -12px #059669" },
  PE: { bg: "linear-gradient(135deg,#BE123C 0%,#F43F5E 55%,#FB923C 100%)", glow: "0 0 0 3px #FECDD3, 0 12px 28px -12px #E11D48" },
  RUN: "linear-gradient(135deg,#4338CA 0%,#7C3AED 50%,#0EA5E9 100%)",
  WAIT: "linear-gradient(135deg,#FEF9C3 0%,#FDE68A 55%,#FBCFE8 100%)",
  NIGHT: "linear-gradient(135deg,#1E1B4B 0%,#312E81 60%,#5B21B6 100%)",
};

function Cell({ k, v, soft }: { k: string; v: string; soft: string }) {
  return (
    <div className="rounded-xl px-1 py-1.5 text-center" style={{ background: soft }}>
      <p className="text-[9.5px] font-black uppercase opacity-80">{k}</p>
      <p className="text-[12.5px] font-black leading-tight">{v}</p>
    </div>
  );
}

function Checks({ checks }: { checks: Check[] }) {
  return (
    <ul className="space-y-1">
      {checks.map((c) => (
        <li key={c.label} className="flex gap-1.5 text-[11.5px] leading-snug">
          <span className={`font-black ${c.ok ? "text-emerald-700" : "text-rose-600"}`}>{c.ok ? "✓" : "✗"}</span>
          <span>
            <b>{c.label}:</b> {c.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

function SignalBody({ sym, s }: { sym: HappySym; s: LiveSignal }) {
  const o = s.option!;
  const soft = "rgba(255,255,255,.2)";
  const lot = LOT[sym];
  const dec = s.underlying < 1000 ? 2 : 0;
  const ev = s.config.outOfSample;
  return (
    <>
      <p className="text-[12.5px] font-bold">{`${s.strategy} · ${s.tf}-min candles · ${s.side === "CE" ? "Bullish" : "Bearish"} · ${istTime(s.at)} IST`}</p>
      <div className="grid grid-cols-4 gap-1.5">
        <Cell k="Paper entry" v={inr(o.premium)} soft={soft} />
        <Cell k="Stop" v={inr(o.stop)} soft={soft} />
        <Cell k="T1" v={inr(o.t1)} soft={soft} />
        <Cell k="T2" v={inr(o.t2)} soft={soft} />
      </div>
      <p className="text-[11.5px] font-bold opacity-95">{`Risk −₹${Math.round((o.premium - o.stop) * lot).toLocaleString("en-IN")} a lot · at T1 ${signedRs((o.t1 - o.premium) * lot)} · at T2 ${signedRs((o.t2 - o.premium) * lot)} · reward 1 : ${s.rr}`}</p>
      <p className="rounded-2xl bg-white/90 px-2.5 py-1.5 text-[12px] font-black text-slate-800">{`⏰ ${s.config.exitNote}`}</p>
      <RiskPlanBox sym={sym} s={s} />
      <div className="rounded-2xl p-2 text-[11.5px] font-semibold leading-snug" style={{ background: soft }}>
        <p>{`Futures ${inr(s.underlying, dec)} · enter while it is between ${inr(s.entryZone[0], dec)} and ${inr(s.entryZone[1], dec)}`}</p>
        <p>{`Exit if futures reach ${inr(s.stop, dec)} (stop) · T1 ${inr(s.t1, dec)} → stop to cost · T2 ${inr(s.t2, dec)} → exit`}</p>
        <p className="opacity-90">{`Option ${o.strike} ${s.side}; premium levels are estimates (delta ${o.delta}).`}</p>
      </div>
      <div className="rounded-2xl bg-white/90 p-2 text-slate-800">
        <p className="text-[10px] font-black uppercase tracking-wide text-slate-500">Backtest record — modelled option prices, not a forecast</p>
        <p className="text-[12.5px] font-black">{`Won ${ev.winPct}% of ${ev.calls} calls (${s.config.oosLabel ?? "out of sample"}) · avg ${signedRs(ev.avgRs)} a call after costs · profit factor ${ev.pf}`}</p>
        <p className="text-[11px] font-semibold text-slate-600">{`Random-timing p = ${REALITY.randomTiming.p} — not significant once all ${REALITY.reproduced.versions[0]} versions tried are counted. With MCX's exact expiry dates: PF ${REALITY.exactExpiry.pf}.`}</p>
      </div>
      <ul className="space-y-0.5 text-[11.5px] font-semibold leading-snug">
        {[...s.reasons, s.higher].map((r) => (
          <li key={r}>{`• ${r}`}</li>
        ))}
      </ul>
      <div className="rounded-2xl p-2 text-[11px] leading-snug" style={{ background: "rgba(0,0,0,.18)" }}>
        <p className="font-black">⚠️ Main risks</p>
        {s.risks.map((r) => (
          <p key={r}>{`• ${r}`}</p>
        ))}
      </div>
    </>
  );
}

export function ValidatedCard({ sym, m }: { sym: HappySym; m: ValidatedMarket }) {
  const mk = MARKET[sym];
  const d = m.decision;
  const dec = m.livePrice !== null && m.livePrice < 1000 ? 2 : 0;
  const run = m.running;
  const signal = d?.kind === "SIGNAL" ? d.signal : null;
  const closed = d?.checks.find((c) => c.key === "session" && !c.ok && c.text === "MCX is closed");
  const look = run ? { bg: LOOK.RUN, ink: "#FFFFFF" } : signal ? { ...LOOK[signal.side], ink: "#FFFFFF" } : closed ? { bg: LOOK.NIGHT, ink: "#FFFFFF" } : { bg: LOOK.WAIT, ink: "#78350F" };
  const noStrategy = d?.checks.find((c) => c.key === "strategy" && !c.ok);
  // The first condition not met, said in one line (the full list is below it).
  const why = !signal && !run && !closed && !noStrategy ? (d?.checks.find((c) => !c.ok) ?? null) : null;
  const lot = LOT[sym];
  const live = run ? m.ltp(run.strike, run.optSide) : null;

  return (
    <section className="rounded-3xl p-4 space-y-3 shadow-lg" style={{ background: look.bg, color: look.ink, boxShadow: signal ? LOOK[signal.side].glow : undefined }}>
      <div className="flex items-center gap-2">
        <span className="rounded-full px-3 py-1 text-[12px] font-black text-white shadow" style={{ background: mk.chip }}>{`${mk.emoji} ${mk.name}`}</span>
        {m.livePrice !== null && <span className="text-[13px] font-black opacity-90">{inr(m.livePrice, dec)}</span>}
        <span className="ml-auto text-[30px] leading-none" aria-hidden="true">
          {run ? "🤩" : signal ? "😄" : closed ? "😴" : "🙂"}
        </span>
      </div>

      {run ? (
        <>
          <h2 className="text-[27px] font-black leading-none">
            {`${run.strike} ${run.optSide} ▶ running`}
            {run.practice && <span className="ml-2 rounded-full bg-white px-2 py-0.5 align-middle text-[11px] font-black text-amber-700">PAPER TEST</span>}
          </h2>
          <p className="text-[12.5px] font-bold">{run.meta?.label ?? "Ai Happy call"}</p>
          {live !== null && <p className="text-[22px] font-black leading-none">{`${signedRs((live - run.entry) * lot)} a lot now`}</p>}
          <div className="text-slate-800">
            <PriceScale entry={run} current={live} className="" />
          </div>
          {run.manage === "futures" && run.signal ? (
            <p className="text-[11.5px] font-semibold">{`Paper-tracked with the tested exits on the futures: stop ${inr(run.signal.stopU, dec)} · 1R ${inr(run.signal.targetsU[0], dec)} → stop to cost${run.targetsHit[0] ? " (reached — stop now at cost)" : ""} · target ${inr(run.signal.targetsU[2], dec)} · closed 15 min before the MCX bell at the live premium.`}</p>
          ) : (
            <p className="text-[11.5px] font-semibold">Close it 15 min before the MCX bell (the tested exit), or earlier at the stop. At T1 the stop moves to cost.</p>
          )}
        </>
      ) : signal ? (
        <>
          <h2 className="text-[29px] font-black leading-none tracking-tight">
            {`${signal.option!.strike} ${signal.side}`}
            <span className="ml-2 rounded-full bg-white px-2 py-0.5 align-middle text-[11px] font-black text-amber-700">PAPER TEST</span>
          </h2>
          <p className="text-[11.5px] font-bold">Paper forward test — not a real-money signal. It passed the 10-year backtest audit, but its edge is thin; only these live paper calls can show whether it is real.</p>
          <SignalBody sym={sym} s={signal} />
        </>
      ) : (
        <>
          <h2 className="text-[25px] font-black leading-tight tracking-tight">{m.loading || !d ? "Reading…" : "NO TRADE"}</h2>
          {d && <p className="text-[13px] font-black uppercase">Conditions not favourable</p>}
          {why && <p className="text-[12px] font-bold">{`Main reason: ${why.label} — ${why.text}`}</p>}
          {noStrategy && <p className="rounded-2xl bg-white/70 px-3 py-2 text-[12.5px] font-black text-rose-700">No strategy is currently qualified for live trading.</p>}
          {m.error && !m.loading && <p className="text-[12px] font-bold">Live data unavailable right now — no call. Ai Happy never guesses.</p>}
          {d && (
            <div className="rounded-2xl p-2.5" style={{ background: closed ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.55)" }}>
              <Checks checks={d.checks} />
            </div>
          )}
        </>
      )}

      {signal && d && (
        <details className="rounded-2xl bg-white/15 p-2">
          <summary className="cursor-pointer text-[11px] font-black uppercase tracking-wide">All checks passed</summary>
          <div className="mt-1.5">
            <Checks checks={d.checks} />
          </div>
        </details>
      )}
      <Link to="/ai-chart" className="inline-block text-[11.5px] font-black underline underline-offset-2 opacity-90">
        See it on the chart →
      </Link>
    </section>
  );
}
