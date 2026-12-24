// 🧭 Structure engine audit: the new engine against the old radar and a random detector on the SAME 10-year
// history -- major moves seen early, late or missed (and why), false signals, and every detector x timeframe as
// modelled option trades after costs. Historical study on global CFD candles; nothing here is live, a call or a
// signal: the panel above is NOT VALIDATED – OBSERVATION ONLY.

import { STRUCTURE_AUDIT, type DetFacts } from "../../utils/structure/structureFacts";
import { Fold } from "./Fold";
import { MARKET } from "./happyStyle";

const det = (name: string, d: DetFacts) => `${name}: early ${d.earlyRate}% of major moves (late ${d.late}, missed ${d.missed}), ${d.left === null ? "" : `${Math.round(d.left * 100)}% of the move still ahead at confirmation, `}${d.perSession} confirmed a session, right ${d.hit}%.`;

export function StructureAudit() {
  const a = STRUCTURE_AUDIT;
  return (
    <Fold title="🧭 Structure engine audit" hint={a.run ? "NOT VALIDATED · old vs new vs random · 10 years" : "NOT VALIDATED · pending"}>
      {!a.run ? (
        <p className="text-[11px] text-slate-600">The historical audit has not been run yet. Until it is, every structure setup shows NOT VALIDATED and none can make a paper call.</p>
      ) : (
        (["CRUDEOIL", "NATURALGAS"] as const).map((sym) => {
          const f = a.markets[sym];
          if (!f) return null;
          return (
            <div key={sym} className="space-y-1 rounded-2xl bg-slate-50 p-2.5 text-[11px] leading-snug text-slate-700">
              <p className="text-[12.5px] font-black text-slate-800">{`${MARKET[sym].emoji} ${MARKET[sym].name} · ${f.moves} major moves`}</p>
              <p>{det("New engine", f.newEngine)}</p>
              <p>{det("Old radar", f.oldRadar)}</p>
              <p>{`Move by move: early by both ${f.cross.both} · only the new engine ${f.cross.newOnly} · only the old radar ${f.cross.oldOnly} · neither ${f.cross.neither}${f.cross.medianDeltaMin === null ? "" : ` · when both were early the new engine was a median ${Math.abs(f.cross.medianDeltaMin)} min ${f.cross.medianDeltaMin > 0 ? "later" : "earlier"}`}.`}</p>
              <p className="font-bold text-rose-700">{`A random detector with the same number of readings: early ${f.random.early}%, right ${f.random.hit}%. Chance (every hourly close): right ${f.chance}%. WATCH readings: ${f.watchPerSession} a session, right ${f.watchHit}%.`}</p>
              <p>{`Why moves were not caught early (new engine): ${f.why.map(([k, v]) => `${k} ${v}`).join(" · ")}.`}</p>
              <p>{`Tested as option trades (modelled premiums, every cost) — every bullish structure bought as a call: ${f.calls}; every bearish one as a put: ${f.puts}.`}</p>
              <p className="font-bold">{`${f.cellsPassed} of ${f.cells} detector × timeframe configurations passed every test${f.bestAdjP !== null ? ` (best search-corrected p ${f.bestAdjP})` : ""}.`}</p>
            </div>
          );
        })
      )}
      <p className="text-[10px] text-slate-500">{`Study data: ${a.data}.${a.run ? ` GitHub run ${a.run}, commit ${a.commit}, ${a.date}.` : ""} Moves: 3 one-hour ATRs within 12 hours from a swing point; "right" = 1.5 ATR its way before 1 ATR against within 12 hours.`}</p>
    </Fold>
  );
}
