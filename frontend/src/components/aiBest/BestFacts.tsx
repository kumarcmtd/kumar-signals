// AI-BEST's backtest, exactly as the GitHub Actions run printed it (utils/aiBest/facts.ts) -- results, the gate,
// and what the test could not check. No accuracy figure appears anywhere else on the page.

import { AI_BEST_FACTS } from "../../utils/aiBest/facts";
import type { BestSym } from "../../utils/aiBest/kit";

export function BestFacts({ sym }: { sym: BestSym }) {
  const f = AI_BEST_FACTS;
  const m = f.markets[sym];
  return (
    <div className="space-y-1.5">
      <p className={`rounded-2xl px-2.5 py-1.5 text-[12.5px] font-black ${m.validated ? "bg-emerald-50 text-emerald-700" : "bg-gradient-to-r from-orange-50 to-amber-50 text-orange-700"}`}>{m.validated ? "✅ " : "🧪 "}{m.verdict}</p>
      <p className="text-[10.5px] font-semibold text-slate-500">{f.audited ? `Period ${f.period} · GitHub Actions run ${f.run} · rules at commit ${f.commit}.` : "The backtest has not finished yet."}</p>
      <ul className="space-y-0.5">
        {m.lines.map((l) => (
          <li key={l} className="text-[11.5px] font-semibold text-slate-700">
            • {l}
          </li>
        ))}
      </ul>
      {f.caveats.length > 0 && (
        <ul className="space-y-0.5">
          {f.caveats.map((c) => (
            <li key={c} className="text-[10.5px] font-semibold text-slate-500">
              ⚠ {c}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
