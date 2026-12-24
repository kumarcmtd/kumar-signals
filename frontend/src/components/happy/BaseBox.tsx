// 🚀 BASE ACCUMULATION & EARLY RALLY INTELLIGENCE -- NOT VALIDATED – OBSERVATION ONLY. Under the Structure Engine on
// Ai Happy: for Crude Oil and Natural Gas apart, bases forming on strong support (and distribution under strong
// resistance), early rallies and breakdowns out of tight ranges, and failed breaks -- on 5m to 4h, each timeframe
// judged on its own. It never makes a CALL or PUT signal and has no link to the validated strategy engine.

import { useState } from "react";
import type { RadarMarket } from "../../hooks/happy/useRadar";
import { useBaseMarket } from "../../hooks/happy/useBase";
import type { BaseItem, BaseTfRow } from "../../utils/base/engine";
import { BASE_AUDIT } from "../../utils/base/baseFacts";
import { MARKET } from "./happyStyle";
import { BaseCard } from "./BaseCard";
import { baseLook, NOT_VALIDATED, SHORT_STEP } from "./baseLook";
import { istTime, LOOK, tfLabel } from "./radarLook";

const ARROW = { up: "▲", down: "▼", range: "▬", unknown: "·" } as const;
const TREND = { up: "up", down: "down", range: "sideways", unknown: "unclear" } as const;

function Side({ title, tone, list, empty, dec, now }: { title: string; tone: string; list: BaseItem[]; empty: string; dec: number; now: number }) {
  return (
    <div className="space-y-1">
      <p className={`text-[11.5px] font-black ${tone}`}>{title}</p>
      {list.length === 0 ? <p className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-500">{empty}</p> : list.map((x, i) => <BaseCard key={`${x.family}${x.tf}${x.anchor}`} x={x} dec={dec} now={now} defaultOpen={i === 0} />)}
    </div>
  );
}

/** One timeframe on its own: trend, nearest levels, and its own bullish / bearish reading (tap to open it). */
function TfRow({ r, n, dec, now }: { r: BaseTfRow; n: (v: number | null) => string; dec: number; now: number }) {
  const [open, setOpen] = useState<BaseItem | null>(null);
  const chip = (x: BaseItem | null, side: string) => {
    if (!x) return <span className="w-[84px] shrink-0 whitespace-nowrap rounded-full bg-white px-1.5 py-0.5 text-center text-slate-300">{`${side} —`}</span>;
    const look = baseLook(x);
    return (
      <button type="button" onClick={() => setOpen((o) => (o === x ? null : x))} className="w-[84px] shrink-0 whitespace-nowrap rounded-full px-1.5 py-0.5 text-center text-white" style={{ background: look.chip }}>
        {`${side} ${SHORT_STEP[x.stage]}`}
      </button>
    );
  };
  return (
    <div className="border-b border-white last:border-0">
      <div className="flex items-center gap-1.5 px-2 py-1">
        <div className="min-w-0 flex-1">
          <p>
            <span className="text-slate-400">{tfLabel(r.tf)}</span>{" "}
            <span className={r.trend === "up" ? "text-emerald-600" : r.trend === "down" ? "text-rose-600" : "text-slate-400"}>{`${ARROW[r.trend]} ${TREND[r.trend]}`}</span>
          </p>
          <p className="truncate text-[10px] text-slate-500">{r.bars ? `S ${n(r.support)} · R ${n(r.resistance)}` : "not enough candles yet"}</p>
        </div>
        {chip(r.bull, "▲")}
        {chip(r.bear, "▼")}
      </div>
      {open && (
        <div className="px-1 pb-1.5">
          <BaseCard x={open} dec={dec} now={now} defaultOpen />
        </div>
      )}
    </div>
  );
}

function Market({ sym, m, now, marketOpen }: { sym: "CRUDEOIL" | "NATURALGAS"; m: RadarMarket; now: number; marketOpen: boolean }) {
  const b = useBaseMarket(sym, m, now, marketOpen);
  const v = b.view;
  const mk = MARKET[sym];
  const dec = sym === "CRUDEOIL" ? 0 : 1;
  const n = (x: number | null) => (x === null ? "—" : `₹${x.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);
  return (
    <div className="space-y-2 rounded-2xl bg-white/85 p-2.5 shadow-sm">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="rounded-full px-2.5 py-0.5 text-[12px] font-black text-white" style={{ background: mk.chip }}>{`${mk.emoji} ${mk.name}`}</span>
        {v?.price !== null && v?.price !== undefined && <span className="ml-auto text-[13px] font-black text-slate-800">{n(v.price)}</span>}
      </div>
      {!v ? (
        <p className="text-[11.5px] font-bold text-slate-500">{b.loading ? "Reading MCX candles…" : "MCX candles unavailable — DATA UNAVAILABLE."}</p>
      ) : (
        <>
          <p className="text-[10.5px] font-bold text-slate-500">{v.asOf ? `Data: last finished 5-minute candle ${istTime(v.asOf)} IST (${Math.max(0, Math.round((now - v.asOf) / 60_000))} min ago)${v.stale ? " — STALE" : ""}` : "Data: no finished candle yet"}</p>
          {v.warnings.map((w) => (
            <p key={w} className="rounded-xl bg-amber-50 px-2.5 py-1 text-[10.5px] font-bold text-amber-800">{`⚠ ${w}`}</p>
          ))}
          {v.stale ? (
            <p className="rounded-xl px-2.5 py-2 text-[11.5px] font-bold" style={{ background: LOOK.grey.bg, color: LOOK.grey.ink }}>{v.note}</p>
          ) : (
            <>
              <Side title="🟢 Bullish — bases on support, early rallies, failed breakdowns" tone="text-emerald-800" list={v.bullish} empty="No bullish base or early rally right now." dec={dec} now={now} />
              <Side title="🔴 Bearish — rejection at resistance, early breakdowns, failed breakouts" tone="text-rose-800" list={v.bearish} empty="No bearish rejection or early breakdown right now." dec={dec} now={now} />
              <div className="overflow-hidden rounded-xl bg-slate-50 text-[10.5px] font-bold text-slate-600">
                {v.rows.map((r) => (
                  <TfRow key={r.tf} r={r} n={n} dec={dec} now={now} />
                ))}
              </div>
              <p className="text-[10px] text-slate-400">Each timeframe on its own (they are not forced to agree) · S / R = nearest support and resistance · ▲ bullish / ▼ bearish reading — tap to open.</p>
            </>
          )}
        </>
      )}
    </div>
  );
}

export function BaseBox({ crude, gas, now, marketOpen }: { crude: RadarMarket; gas: RadarMarket; now: number; marketOpen: boolean }) {
  const a = BASE_AUDIT;
  return (
    <section className="space-y-2.5 rounded-3xl p-3.5 shadow-lg" style={{ background: "linear-gradient(135deg,#FFF7ED 0%,#F0F9FF 55%,#F0FDF4 100%)" }}>
      <div className="space-y-1">
        <h2 className="text-[19px] font-black tracking-tight text-slate-900">🚀 BASE ACCUMULATION & EARLY RALLY INTELLIGENCE</h2>
        <p className="inline-block rounded-full bg-slate-900 px-3 py-1 text-[12px] font-black tracking-wide text-white">{NOT_VALIDATED}</p>
        <p className="text-[11px] font-bold text-slate-500">Bases building on strong support, early rallies out of tight ranges, rejections at strong resistance, early breakdowns and failed breaks — on 5m–4h, as they form: Watch → Early evidence → Confirmed structure. No big prior move is needed. Never a CALL or PUT signal, and it does not touch the validated strategy below.</p>
      </div>
      <Market sym="CRUDEOIL" m={crude} now={now} marketOpen={marketOpen} />
      <Market sym="NATURALGAS" m={gas} now={now} marketOpen={marketOpen} />
      <p className="rounded-xl bg-white/70 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-700">{a.headline}</p>
      <p className="text-[10px] font-semibold text-slate-500">{a.scoreOk ? "Evidence rank = this reading's place among the 2017–20 readings by weights fitted on those years — not a win probability." : `No score shown: ${a.scoreNote}`}</p>
    </section>
  );
}
