// 🔎 MISSED MOVE INTELLIGENCE -- OBSERVATION ONLY. Under the Base panel on Ai Happy: rallies, reversals and fast
// breakdowns that do not need a base -- support reversals, resistance rejections, early impulses, stair-step trends,
// fast breaks and failed breaks -- on 5m to 4h, each timeframe on its own. Crude Oil and Natural Gas on tabs, bullish
// and bearish apart, filters for timeframe, detector and stage. It never makes a CALL or PUT signal and has no link
// to the validated strategy engine; the server records the same readings as paper observations.

import { useState } from "react";
import type { RadarMarket } from "../../hooks/happy/useRadar";
import { useMissedMarket, useMissedRecords } from "../../hooks/happy/useMissedMove";
import { dedupeMoves, type MissedItem } from "../../utils/missedMove/engine";
import type { MoveStage } from "../../utils/missedMove/kit";
import { paperSummary } from "../../utils/missedMove/lifecycle";
import { MISSED_AUDIT } from "../../utils/missedMove/facts";
import { MARKET } from "./happyStyle";
import { Fold } from "./Fold";
import { MissedMoveCard } from "./MissedMoveCard";
import { MissedAutopsy } from "./MissedAutopsy";
import { DETECTORS, MOVE_STEPS, SHORT_MOVE, stampIst, verdictLabel } from "./missedLook";
import { LOOK, tfLabel } from "./radarLook";

type Sym = "CRUDEOIL" | "NATURALGAS";
const TFS = [5, 10, 15, 30, 60, 240];
const ARROW = { up: "▲ up", down: "▼ down", range: "▬ sideways", unknown: "· unclear" } as const;
const chip = (on: boolean) => `shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-black ${on ? "bg-slate-800 text-white" : "bg-white text-slate-600 shadow-sm"}`;

function Side({ title, tone, list, empty, dec, now }: { title: string; tone: string; list: MissedItem[]; empty: string; dec: number; now: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? list : list.slice(0, 4);
  return (
    <div className="space-y-1">
      <p className={`text-[11.5px] font-black ${tone}`}>{`${title}${list.length ? ` (${list.length})` : ""}`}</p>
      {list.length === 0 ? <p className="rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px] font-bold text-slate-500">{empty}</p> : shown.map((x, i) => <MissedMoveCard key={`${x.tf}|${x.key}`} x={x} dec={dec} now={now} defaultOpen={i === 0} />)}
      {list.length > 4 && (
        <button type="button" onClick={() => setAll((a) => !a)} className="text-[10.5px] font-black text-slate-500 underline">
          {all ? "Show fewer" : `Show all ${list.length}`}
        </button>
      )}
    </div>
  );
}

export function MissedMoveBox({ crude, gas, now, marketOpen }: { crude: RadarMarket; gas: RadarMarket; now: number; marketOpen: boolean }) {
  const [sym, setSym] = useState<Sym>("CRUDEOIL");
  const [side, setSide] = useState<"both" | "bull" | "bear">("both");
  const [tf, setTf] = useState<number | null>(null);
  const [det, setDet] = useState<number | null>(null);
  const [stage, setStage] = useState<MoveStage | null>(null);
  const m = sym === "CRUDEOIL" ? crude : gas;
  const { view: v, loading } = useMissedMarket(sym, m, now, marketOpen);
  const rec = useMissedRecords();
  const dec = sym === "CRUDEOIL" ? 0 : 1;
  const n = (x: number | null) => (x === null ? "—" : `₹${x.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`);
  const pick = (dir: 1 | -1) => {
    const xs = (v?.all ?? []).filter((x) => x.dir === dir && (tf === null || x.tf === tf) && (det === null || x.detector === det) && (stage === null || x.stage === stage));
    return tf === null ? dedupeMoves(xs) : xs;
  };
  const store = rec.data?.[sym] ?? null;
  const paper = store ? paperSummary(store.records) : null;
  return (
    <section className="space-y-2.5 rounded-3xl p-3.5 shadow-lg" style={{ background: "linear-gradient(135deg,#F0F9FF 0%,#FDF4FF 55%,#FFFBEB 100%)" }}>
      <div className="space-y-1">
        <h2 className="text-[19px] font-black tracking-tight text-slate-900">🔎 MISSED MOVE INTELLIGENCE</h2>
        <p className="inline-block rounded-full bg-slate-900 px-3 py-1 text-[12px] font-black tracking-wide text-white">{verdictLabel()}</p>
        <p className="text-[11px] font-bold text-slate-500">Moves that do not wait for a base: reversals at strong support or resistance, early impulses, stair-step trends, fast breakdowns and failed breaks — on 5m–4h, as they form: Watch → Early evidence → Confirmed structure → Extended (do not chase). Never a CALL or PUT signal, and it does not touch the validated strategy below.</p>
      </div>
      <div className="flex gap-1.5">
        {(["CRUDEOIL", "NATURALGAS"] as const).map((s) => (
          <button key={s} type="button" onClick={() => setSym(s)} className="rounded-full px-3 py-1 text-[12px] font-black" style={sym === s ? { background: MARKET[s].chip, color: "white" } : { background: "white", color: "#475569" }}>{`${MARKET[s].emoji} ${MARKET[s].name}`}</button>
        ))}
        {v?.price !== null && v?.price !== undefined && <span className="ml-auto self-center text-[13px] font-black text-slate-800">{n(v.price)}</span>}
      </div>
      <div className="flex gap-1 overflow-x-auto pb-0.5">
        {([["both", "Both sides"], ["bull", "🟢 Bullish"], ["bear", "🔴 Bearish"]] as const).map(([k, l]) => (
          <button key={k} type="button" onClick={() => setSide(k)} className={chip(side === k)}>{l}</button>
        ))}
      </div>
      <div className="flex gap-1 overflow-x-auto pb-0.5">
        <button type="button" onClick={() => setTf(null)} className={chip(tf === null)}>All TFs</button>
        {TFS.map((t) => (
          <button key={t} type="button" onClick={() => setTf(t)} className={chip(tf === t)}>{tfLabel(t)}</button>
        ))}
      </div>
      <div className="flex gap-1.5">
        <select aria-label="Detector" value={det ?? ""} onChange={(e) => setDet(e.target.value ? Number(e.target.value) : null)} className="min-w-0 flex-1 rounded-full bg-white px-2 py-1 text-[11px] font-bold text-slate-700 shadow-sm">
          <option value="">All detectors</option>
          {DETECTORS.map(([k, l]) => (
            <option key={k} value={k}>{l}</option>
          ))}
        </select>
        <select aria-label="Stage" value={stage ?? ""} onChange={(e) => setStage((e.target.value || null) as MoveStage | null)} className="min-w-0 flex-1 rounded-full bg-white px-2 py-1 text-[11px] font-bold text-slate-700 shadow-sm">
          <option value="">All stages</option>
          {MOVE_STEPS.map((st) => (
            <option key={st} value={st}>{SHORT_MOVE[st]}</option>
          ))}
        </select>
      </div>
      {!v ? (
        <p className="text-[11.5px] font-bold text-slate-500">{loading ? "Reading MCX candles…" : "MCX candles unavailable — DATA UNAVAILABLE."}</p>
      ) : (
        <div className="space-y-2 rounded-2xl bg-white/85 p-2.5 shadow-sm">
          <p className="text-[10.5px] font-bold text-slate-500">{v.asOf ? `Data: last finished 5-minute candle ${stampIst(v.asOf, now)} IST (${Math.max(0, Math.round((now - v.asOf) / 60_000))} min ago)${v.stale ? " — STALE" : ""}${v.data.missing ? ` · ${v.data.missing} missing candles` : ""}` : "Data: no finished candle yet"}</p>
          {v.warnings.map((w) => (
            <p key={w} className="rounded-xl bg-amber-50 px-2.5 py-1 text-[10.5px] font-bold text-amber-800">{`⚠ ${w}`}</p>
          ))}
          {v.stale ? (
            <p className="rounded-xl px-2.5 py-2 text-[11.5px] font-bold" style={{ background: LOOK.grey.bg, color: LOOK.grey.ink }}>{v.note}</p>
          ) : (
            <>
              {side !== "bear" && <Side title="🟢 Bullish — support reversals, impulses, stair-steps, breakouts, failed breakdowns" tone="text-emerald-800" list={pick(1)} empty="No bullish reading with these filters." dec={dec} now={now} />}
              {side !== "bull" && <Side title="🔴 Bearish — resistance rejections, impulses, stair-steps, breakdowns, failed breakouts" tone="text-rose-800" list={pick(-1)} empty="No bearish reading with these filters." dec={dec} now={now} />}
              <div className="overflow-hidden rounded-xl bg-slate-50 text-[10.5px] font-bold text-slate-600">
                {v.rows.map((r) => (
                  <div key={r.tf} className="flex items-center gap-1.5 border-b border-white px-2 py-1 last:border-0">
                    <span className="w-7 shrink-0 text-slate-400">{tfLabel(r.tf)}</span>
                    <span className={`w-[68px] shrink-0 ${r.trend === "up" ? "text-emerald-600" : r.trend === "down" ? "text-rose-600" : "text-slate-400"}`}>{ARROW[r.trend]}</span>
                    <span className="min-w-0 flex-1 truncate">{r.bars ? `S ${n(r.support)} · R ${n(r.resistance)}${r.latest ? ` · ${stampIst(r.latest, now)}` : ""}` : "not enough candles yet"}</span>
                    <span className="shrink-0">{`${r.bull ? `▲ ${SHORT_MOVE[r.bull.stage]}` : "▲ —"} ${r.bear ? `▼ ${SHORT_MOVE[r.bear.stage]}` : "▼ —"}`}</span>
                  </div>
                ))}
              </div>
              <p className="text-[10px] text-slate-400">Each timeframe on its own (never forced to agree) · S / R = nearest support and resistance · time = that timeframe's latest finished candle (IST).</p>
            </>
          )}
        </div>
      )}
      <p className="rounded-xl bg-white/70 px-2.5 py-1.5 text-[10.5px] font-bold text-slate-600">
        {!store ? (rec.isLoading ? "Live paper record: loading…" : "Live paper record: none yet — the server starts recording every 5 minutes in market hours once this is deployed.") : `Live paper record (server, every 5 min, app closed too — the only genuinely unseen test): ${paper!.entries} entries · ${paper!.open} open · +1.5 ATR first ${paper!.target} · −1 ATR first ${paper!.stop} · neither in 12 h ${paper!.timeout} · watches that never reached EARLY ${paper!.noEntry}${paper!.hit === null ? " · a hit rate is shown from 30 finished entries" : ` · right way first ${paper!.hit}%`}.`}
      </p>
      <Fold title="🧪 Missed move autopsy" hint="recent big moves: seen early, late or missed?">
        <MissedAutopsy c5={m.c5} c30={m.c30} now={now} dec={dec} />
      </Fold>
      <p className="rounded-xl bg-white/70 px-2.5 py-1.5 text-[10.5px] font-bold text-rose-700">{MISSED_AUDIT.headline}</p>
    </section>
  );
}
