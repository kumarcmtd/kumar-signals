// AI-BEST profit calculator and settings (kept on this phone under AI-BEST's own key). The target per lot, net or
// gross, lots, the daily loss and trade limits, the cool-down after a stop, and the trader's own charges. The lot
// sizes come from the exchange's instrument list; the calculator shows exactly what premium makes the target.

import { useState } from "react";
import { useAiBest } from "../../store/aiBestStore";
import type { BestSym } from "../../utils/aiBest/kit";
import { chargesFor, netRs, sellForNet } from "../../utils/aiBest/target";
import { DEFAULT_LOT } from "../../utils/aiBest/engine";
import { TICK_SIZE } from "../../utils/strategy/costs";
import { px, rs } from "./look";

function Num({ label, value, step = 1, tint = "bg-slate-50", onChange }: { label: string; value: number; step?: number; tint?: string; onChange: (n: number) => void }) {
  return (
    <label className={`flex flex-col rounded-2xl px-2 py-1 text-[10.5px] font-bold text-slate-500 ${tint}`}>
      {label}
      <input type="number" inputMode="decimal" step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full bg-transparent text-[13px] font-black text-slate-900 outline-none" />
    </label>
  );
}

const CONTRACTS = ["CRUDEOIL", "CRUDEOILM", "NATURALGAS", "NATGASMINI"] as const;

export function BestCalc({ sym, lots }: { sym: BestSym; lots: Record<string, number | null> | null }) {
  const { settings, costs, setSettings, setCosts } = useAiBest();
  const lot = lots?.[sym] ?? DEFAULT_LOT[sym];
  const [entry, setEntry] = useState(sym === "CRUDEOIL" ? 150 : 15);
  const qty = lot * settings.lots;
  const want = settings.targetRs * settings.lots;
  // As the live plan does: buy fill = ask + slippage; the bid to sell at = the fill that makes the target + slippage.
  const slip = costs.slipTicks * TICK_SIZE[sym];
  const buy = entry + slip;
  const sell = settings.mode === "net" ? sellForNet(buy, qty, want, costs) + slip : entry + want / qty;
  const net = netRs(buy, sell - slip, qty, costs);
  const charges = chargesFor(buy, sell - slip, qty, costs);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1.5">
        <Num tint="bg-emerald-50" label="🎯 Target ₹ / lot" value={settings.targetRs} step={100} onChange={(n) => setSettings({ targetRs: n })} />
        <label className="flex flex-col rounded-2xl bg-emerald-50 px-2 py-1 text-[10.5px] font-bold text-slate-500">
          Target is
          <select value={settings.mode} onChange={(e) => setSettings({ mode: e.target.value === "gross" ? "gross" : "net" })} className="bg-transparent text-[13px] font-black text-slate-900 outline-none">
            <option value="net">net of costs</option>
            <option value="gross">gross</option>
          </select>
        </label>
        <Num tint="bg-emerald-50" label="Lots" value={settings.lots} onChange={(n) => setSettings({ lots: n })} />
        <Num tint="bg-rose-50" label="🛡️ Daily loss limit ₹" value={settings.dailyLossRs} step={500} onChange={(n) => setSettings({ dailyLossRs: n })} />
        <Num tint="bg-rose-50" label="Trades a day" value={settings.maxTrades} onChange={(n) => setSettings({ maxTrades: n })} />
        <Num tint="bg-rose-50" label="Cool-down after stop (min)" value={settings.cooldownMin} onChange={(n) => setSettings({ cooldownMin: n })} />
        <Num tint="bg-sky-50" label="Brokerage ₹ / order" value={costs.brokeragePerOrder} onChange={(n) => setCosts({ brokeragePerOrder: n })} />
        <Num tint="bg-sky-50" label="Slippage ticks / side" value={costs.slipTicks} onChange={(n) => setCosts({ slipTicks: n })} />
        <Num tint="bg-sky-50" label="Exchange fee %" value={costs.exchangePct} step={0.001} onChange={(n) => setCosts({ exchangePct: n })} />
      </div>
      <div className="rounded-2xl bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-500 p-2.5 text-white shadow-md">
        <p className="text-[11.5px] font-black">🧮 Calculator — {sym === "CRUDEOIL" ? "Crude Oil" : "Natural Gas"} option, {qty} units</p>
        <div className="mt-1.5 grid grid-cols-2 gap-1.5">
          <Num tint="bg-white" label="Buy premium ₹ (the ask you pay)" value={entry} step={sym === "CRUDEOIL" ? 0.1 : 0.05} onChange={(n) => setEntry(n > 0 ? n : entry)} />
          <div className="rounded-2xl bg-white px-2 py-1">
            <p className="text-[10.5px] font-bold text-slate-500">Sell at (bid) for the target</p>
            <p className="text-[15px] font-black text-slate-900">₹{px(sell)}</p>
          </div>
        </div>
        <p className="mt-1.5 text-[11px] font-semibold text-white">
          Premium gain needed ₹{px(sell - entry)} per unit · gross {rs((sell - entry) * qty)} · charges {rs(charges)} · slippage {rs(2 * slip * qty)} · net {rs(net)}. The spread is in the prices: you pay the ask and sell at the bid.
        </p>
      </div>
      <p className="text-[10.5px] font-semibold text-slate-500">
        Lot sizes ({lots ? "exchange instrument list" : "usual exchange lots — list not loaded"}): {CONTRACTS.map((c) => `${c} ${lots?.[c] ?? (c in DEFAULT_LOT ? DEFAULT_LOT[c as BestSym] : "—")}`).join(" · ")}. AI-BEST suggests options only on CRUDEOIL and NATURALGAS: the app has no option chain for the mini contracts. Never a guaranteed profit.
      </p>
    </div>
  );
}
