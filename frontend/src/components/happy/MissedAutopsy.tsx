// MISSED MOVE AUTOPSY (inside a fold: computed only when opened). The recent major moves (3 one-hour ATRs within
// 12 hours) and regular moves (1.5 within 6 hours) on the live MCX candles, each checked against the missed-move
// engine replayed candle by candle: seen before 25 / 50 / 75% of the move, late or missed, by which detector, and
// why not when it was not early. It describes what happened; it never claims every big move was predictable.

import { useEffect, useState } from "react";
import type { Candle } from "../../types";
import { missedAutopsy, type MissedAutopsy as Autopsy, type MoveTally } from "../../utils/missedMove/autopsy";
import { stampIst } from "./missedLook";
import { tfLabel } from "./radarLook";

const STATUS_TONE: Record<string, string> = { "before 25%": "bg-emerald-600", "before 50%": "bg-emerald-500", "before 75%": "bg-sky-600", late: "bg-amber-600", missed: "bg-rose-600" };

function Tally({ name, t }: { name: string; t: MoveTally }) {
  return <p className="text-[11px] font-bold text-slate-600">{t.n ? `${name}: ${t.n} — seen before 25% ${t.b25} · before 50% ${t.b50} · before 75% ${t.b75} · late ${t.late} · missed ${t.missed}` : `${name}: none in this window.`}</p>;
}

export function MissedAutopsy({ c5, c30, now, dec }: { c5: Candle[] | undefined; c30: Candle[] | undefined; now: number; dec: number }) {
  const bucket = Math.floor(now / 300_000) * 300_000;
  // Computed just after the fold paints (about half a second of replay), so the tap itself stays responsive.
  const [a, setA] = useState<Autopsy | null | undefined>(undefined);
  useEffect(() => {
    if (!c5) return;
    const id = setTimeout(() => setA(missedAutopsy(c5, c30, bucket)), 30);
    return () => clearTimeout(id);
  }, [c5, c30, bucket]);
  const n = (v: number) => `₹${v.toLocaleString("en-IN", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
  if (!c5) return <p className="text-[11.5px] font-bold text-slate-500">MCX candles unavailable — DATA UNAVAILABLE.</p>;
  if (a === undefined) return <p className="text-[11.5px] font-bold text-slate-500">Replaying the recent candles…</p>;
  if (!a) return <p className="text-[11.5px] font-bold text-slate-500">Not enough one-hour history yet for an autopsy (it needs 120 one-hour candles).</p>;
  return (
    <div className="space-y-2">
      <p className="text-[11px] font-semibold text-slate-500">{`Last ${a.days} days, replayed candle by candle on 15m, 30m and 1h (finished candles only). "Before 50%" = the first EARLY or CONFIRMED reading came before the move reached half of its size.`}</p>
      <Tally name="Major moves (3 ATR within 12 hours)" t={a.major} />
      <Tally name="Regular moves (1.5 ATR within 6 hours)" t={a.regular} />
      {a.rows.map((r) => (
        <div key={`${r.dir}${r.startT}`} className="space-y-0.5 rounded-xl bg-slate-50 px-2.5 py-1.5 text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-black text-slate-800">{`${r.dir === 1 ? "🟢 Rally" : "🔴 Sell-off"} ${r.size} ATR from ${n(r.startPrice)} · ${stampIst(r.startT, now)} IST`}</span>
            <span className={`ml-auto rounded-full px-1.5 py-0.5 text-[10px] font-black text-white ${STATUS_TONE[r.status]}`}>{r.status}</span>
          </div>
          <p className="font-semibold text-slate-600">{`Looked like: ${r.shape} · meant for: ${r.should}`}</p>
          <p className="font-semibold text-slate-700">{r.first ? `First seen: ${r.first.label} (${tfLabel(r.first.tf)}) ${r.first.stage === "EARLY" ? "early evidence" : "confirmed"} at ${stampIst(r.first.at, now)} IST — ${r.first.candles} ${tfLabel(r.first.tf)} candle${r.first.candles === 1 ? "" : "s"} after the start` : "Not seen at EARLY or CONFIRMED during the move."}</p>
          <p className="font-semibold text-slate-500">{[r.entryPossible ? "an entry was still possible" : "no entry possible in time", r.extended && "already extended when seen", r.sessionGap && "began at a session open", r.dataGap && "candles missing during it"].filter(Boolean).join(" · ")}</p>
          {r.why && <p className="font-bold text-amber-800">{`Why: ${r.why}`}</p>}
        </div>
      ))}
    </div>
  );
}
