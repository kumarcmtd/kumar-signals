// One market's Ai Happy answer: a big colourful card -- BUY CE / BUY PE /
// WAIT / RUNNING / CLOSED -- with the levels, the money per lot, why, and who
// says what right now.

import { Link } from "react-router-dom";
import type { HappyMarket } from "../../hooks/happy/useHappyMarket";
import type { HappyPlan } from "../../utils/happy/decide";
import type { TradeLogEntry } from "../../utils/tradeLogCore";
import { StarBadge } from "../aichart/ChartPanels";
import { PriceScale } from "../CallCardKit";
import { inr, LOT, lookFor, MARKET, signedRs, type HappySym, type Look } from "./happyStyle";

/** A BUY not yet recorded, shaped like a call so the Price Scale can draw it. */
const asCall = (p: HappyPlan): TradeLogEntry => ({ id: "happy-plan", strike: p.strike, optSide: p.side, entry: p.entry, targets: p.targets, stop: p.stop, targetsHit: [false, false, false], status: "running", closed: false, openedAt: 0, closedAt: null });

function Stars({ n }: { n: number }) {
  return (
    <span className="whitespace-nowrap text-[16px] leading-none" aria-label={`Strength ${n} of 5`}>
      <span className="text-yellow-300 drop-shadow-sm">{"★".repeat(n)}</span>
      <span className="opacity-40">{"☆".repeat(5 - n)}</span>
      <span className="ml-1 text-[11px] font-black">{`${n}/5`}</span>
    </span>
  );
}

function Levels({ plan, look }: { plan: HappyPlan; look: Look }) {
  const cells: [string, number][] = [
    ["Stop", plan.stop],
    ["T1", plan.targets[0]],
    ["T2", plan.targets[1]],
  ];
  if (plan.targets[2] > plan.targets[1]) cells.push(["T3", plan.targets[2]]);
  return (
    <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${cells.length}, minmax(0, 1fr))` }}>
      {cells.map(([k, v]) => (
        <div key={k} className="rounded-xl px-1 py-1.5 text-center" style={{ background: look.soft }}>
          <p className="text-[9.5px] font-black uppercase opacity-80">{k}</p>
          <p className="text-[13px] font-black">{inr(v)}</p>
        </div>
      ))}
    </div>
  );
}

const CARD_SAYS: Record<string, string> = {
  TRADE_CE: "✓ TRADE CE",
  TRADE_PE: "✓ TRADE PE",
  WAIT_CE: "wait · CE side",
  WAIT_PE: "wait · PE side",
  AVOID: "avoid",
  CLOSED: "closed",
  NO_DATA: "no data",
};

function WhoSays({ m }: { m: HappyMarket }) {
  return (
    <div className="flex flex-wrap gap-1">
      {m.votes.map((v) => (
        <span key={v.page} className="flex items-center gap-1 rounded-full bg-white/90 py-0.5 pl-0.5 pr-2 text-[10.5px] font-black text-slate-700">
          <StarBadge code={v.code} side={v.side} size={18} />
          {`${v.tag} ${v.side} · ${v.proven && v.winPct !== null ? `${v.winPct}%${v.profitable ? "" : " · losing"}` : "new"}`}
        </span>
      ))}
      {m.mixed.map((p) => (
        <span key={p} className="rounded-full bg-white/70 px-2 py-0.5 text-[10.5px] font-bold text-slate-500">{`${p}: CE & PE`}</span>
      ))}
      <span className="rounded-full bg-white/90 px-2 py-0.5 text-[10.5px] font-black text-indigo-700">{`Trade Card: ${CARD_SAYS[m.verdict.action]}`}</span>
      {!m.votes.length && <span className="rounded-full bg-white/70 px-2 py-0.5 text-[10.5px] font-bold text-slate-500">no page has a call now</span>}
    </div>
  );
}

function Money({ sym, m, plan }: { sym: HappySym; m: HappyMarket; plan: HappyPlan }) {
  const lot = LOT[sym];
  if (m.decision.action === "RUNNING" && !m.decision.fresh) {
    const live = m.ltp(plan.strike, plan.side);
    const steps: [string, boolean][] = [
      ["Bought", true],
      ["T1", !!plan.hits?.[0]],
      ["T2", !!plan.hits?.[1]],
    ];
    return (
      <div className="space-y-1.5">
        {live !== null && <p className="text-[22px] font-black leading-none">{`${signedRs((live - plan.entry) * lot)} a lot now`}</p>}
        <div className="flex gap-1">
          {steps.map(([k, done]) => (
            <span key={k} className={`rounded-full px-2 py-0.5 text-[10.5px] font-black ${done ? "bg-white text-violet-700" : "bg-white/20"}`}>{`${done ? "✓ " : ""}${k}`}</span>
          ))}
        </div>
      </div>
    );
  }
  const risk = (plan.entry - plan.stop) * lot;
  return <p className="text-[11.5px] font-bold opacity-95">{`Risk −₹${Math.round(risk).toLocaleString("en-IN")} a lot · at T1 ${signedRs((plan.targets[0] - plan.entry) * lot)} · at T2 ${signedRs((plan.targets[1] - plan.entry) * lot)}`}</p>;
}

export function HappyCard({ sym, m }: { sym: HappySym; m: HappyMarket }) {
  const d = m.decision;
  const look = lookFor(d);
  const mk = MARKET[sym];
  const dec = m.livePrice !== null && m.livePrice < 1000 ? 2 : 0;
  const zones = [m.verdict.buyerZone && `🟢 Buyer zone ${inr(m.verdict.buyerZone.low, dec)}–${inr(m.verdict.buyerZone.high, dec)}`, m.verdict.sellerZone && `🔴 Seller zone ${inr(m.verdict.sellerZone.low, dec)}–${inr(m.verdict.sellerZone.high, dec)}`].filter(Boolean);
  const reading = m.verdict.action === "NO_DATA" && m.loading;
  const noData = m.verdict.action === "NO_DATA" && !!m.error && !m.loading;

  return (
    <section className="rounded-3xl p-4 space-y-3 shadow-lg" style={{ background: look.bg, color: look.ink, boxShadow: look.glow }}>
      <div className="flex items-center gap-2">
        <span className="rounded-full px-3 py-1 text-[12px] font-black text-white shadow" style={{ background: mk.chip }}>{`${mk.emoji} ${mk.name}`}</span>
        {m.livePrice !== null && <span className="text-[13px] font-black opacity-90">{inr(m.livePrice, dec)}</span>}
        <span className="ml-auto text-[30px] leading-none" aria-hidden="true">
          {look.emoji}
        </span>
      </div>

      <div className="space-y-1.5">
        <h2 className="text-[29px] font-black leading-none tracking-tight">
          {reading ? "Reading…" : d.plan && (d.action === "BUY" || d.fresh) ? `BUY ${d.plan.strike} ${d.plan.side}` : d.plan && d.action === "RUNNING" ? `${d.plan.strike} ${d.plan.side} ▶` : d.title}
          {d.fresh && <span className="ml-2 rounded-full bg-white px-2 py-0.5 align-middle text-[11px] font-black text-rose-600">NEW</span>}
        </h2>
        {(d.action === "BUY" || d.fresh) && d.stars > 0 && <Stars n={d.stars} />}
      </div>
      <p className="text-[13px] font-bold leading-snug">{reading ? "Reading every page for this market…" : noData ? "Live data unavailable right now — no call. Ai Happy never guesses." : d.reason}</p>

      {d.plan && (d.action === "BUY" || d.action === "RUNNING") && (
        <>
          <Levels plan={d.plan} look={look} />
          <Money sym={sym} m={m} plan={d.plan} />
          {/* SL, entry, the live premium (and its best so far) against the three targets -- the same scale as every page's call. */}
          <div className="text-slate-800">
            <PriceScale entry={d.action === "RUNNING" && m.running ? m.running : asCall(d.plan)} current={m.ltp(d.plan.strike, d.plan.side)} className="" />
          </div>
        </>
      )}

      {d.why.length > 0 && (
        <ul className="space-y-1 text-[12px] font-semibold leading-snug">
          {d.why.slice(0, 4).map((w) => (
            <li key={w} className="flex gap-1.5">
              <span aria-hidden="true">•</span>
              <span>{w}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="rounded-2xl p-2 space-y-1.5" style={{ background: look.soft }}>
        <p className="text-[10px] font-black uppercase tracking-wide opacity-80">Who says what now</p>
        <WhoSays m={m} />
      </div>

      {zones.length > 0 && <p className="text-[11px] font-bold opacity-90">{zones.join(" · ")}</p>}
      <Link to="/ai-chart" className="inline-block text-[11.5px] font-black underline underline-offset-2 opacity-90">
        See it on the chart →
      </Link>
    </section>
  );
}
