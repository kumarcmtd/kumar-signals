// Edit the trading costs used for the money in Ai Happy's trade plan.

import { useCosts } from "../../store/costStore";
import { DEFAULT_COSTS, type CostModel } from "../../utils/strategy/costs";

const FIELDS: [keyof CostModel | "crudeSpread" | "gasSpread", string, number][] = [
  ["brokeragePerOrder", "Brokerage ₹ per order", 1],
  ["exchangePct", "Exchange fee % of premium turnover", 0.0001],
  ["crudeSpread", "Half bid-ask spread %, Crude", 0.05],
  ["gasSpread", "Half bid-ask spread %, Natural Gas", 0.05],
  ["slipTicks", "Slippage ticks each side", 1],
];

export function CostSettings() {
  const { costs, setCosts, reset } = useCosts();
  const value = (k: (typeof FIELDS)[number][0]) => (k === "crudeSpread" ? costs.halfSpreadPct.CRUDEOIL : k === "gasSpread" ? costs.halfSpreadPct.NATURALGAS : (costs[k] as number));
  const change = (k: (typeof FIELDS)[number][0], v: number) =>
    k === "crudeSpread" ? setCosts({ halfSpreadPct: { ...costs.halfSpreadPct, CRUDEOIL: v } }) : k === "gasSpread" ? setCosts({ halfSpreadPct: { ...costs.halfSpreadPct, NATURALGAS: v } }) : setCosts({ [k]: v } as Partial<CostModel>);
  return (
    <div className="space-y-1.5 rounded-2xl bg-slate-50 p-2.5 text-[11px] text-slate-700">
      <p className="text-[12px] font-black text-slate-800">My trading costs</p>
      {FIELDS.map(([k, label, step]) => (
        <label key={k} className="flex items-center gap-2">
          <span className="min-w-0 flex-1">{label}</span>
          <input type="number" inputMode="decimal" step={step} min={0} value={value(k)} onChange={(e) => change(k, Number(e.target.value))} className="w-20 rounded-lg border border-slate-200 bg-white px-2 py-1 text-right font-bold" />
        </label>
      ))}
      <p className="text-[10px] leading-snug text-slate-500">{`Fixed by law and kept as tested: CTT ${DEFAULT_COSTS.cttSellPct}% on the sell side, stamp duty ${DEFAULT_COSTS.stampBuyPct}% on the buy side, SEBI ₹${DEFAULT_COSTS.sebiPerCrore} a crore, GST ${DEFAULT_COSTS.gstPct}%. Defaults = Upstox's published charges (₹20 an order, exchange 0.05%; MCX's own rate is 0.0418%). These change the money in your trade plan only — Ai Happy's NO TRADE rules use the tested defaults so the server and the app agree.`}</p>
      <button type="button" onClick={reset} className="rounded-full bg-white px-3 py-1 text-[11px] font-black text-slate-600 shadow-sm">
        Back to the defaults
      </button>
    </div>
  );
}
