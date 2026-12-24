// 🔎 Missed opportunities & radar audit: the biggest moves the Opportunity Radar did NOT confirm in time and
// why -- on recent LIVE MCX candles (computed here, when opened) and in the 10-year historical study
// (utils/radar/radarFacts.ts). Detection quality and trading quality are reported apart; nothing is hidden.

import { useMemo } from "react";
import type { RadarMarket } from "../../hooks/happy/useRadar";
import { RADAR_AUDIT } from "../../utils/radar/radarFacts";
import { recentMisses } from "../../utils/radar/recent";
import { halfHourOf } from "../../utils/finishedCandles";
import { useFinished } from "../../hooks/happy/useFinished";
import { Fold } from "./Fold";
import { MARKET } from "./happyStyle";
import { istTime } from "./radarLook";

const day = (ms: number) => new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

function Recent({ m, now }: { m: RadarMarket; now: number }) {
  // Its moves and detections use 30-minute and 1-hour candles only, which finish on half-hour boundaries: replayed
  // once per half hour instead of on every refresh (the same answer either way).
  const at = halfHourOf(now);
  const c5 = useFinished(m.c5, at);
  const r = useMemo(() => (c5 ? recentMisses(c5, m.c30, at) : null), [c5, m.c30, at]);
  if (!r) return <p className="text-[11px] text-slate-500">Recent MCX history too short to judge — DATA UNAVAILABLE.</p>;
  const row = (x: typeof r.biggestRally, label: string) => (x ? <p>{`Biggest ${label} missed: ${day(x.ev.startT)} ${istTime(x.ev.startT)} IST, ${x.ev.size} ATR — ${x.reason}.`}</p> : <p>{`No ${label} of 3+ ATR was missed.`}</p>);
  return (
    <div className="space-y-0.5 text-[11px] leading-snug text-slate-700">
      <p>{`Last ${r.days} days of MCX candles: ${r.stats.n} major moves; confirmed early ${r.stats.early}, late ${r.stats.late}, missed ${r.stats.missed}.`}</p>
      {row(r.biggestRally, "rally")}
      {row(r.biggestSelloff, "sell-off")}
    </div>
  );
}

export function RadarMissed({ crude, gas, now }: { crude: RadarMarket; gas: RadarMarket; now: number }) {
  return (
    <Fold title="🔎 Missed opportunities & radar audit" hint="what it failed to see, and why">
      {(["CRUDEOIL", "NATURALGAS"] as const).map((sym) => {
        const f = RADAR_AUDIT.markets[sym];
        return (
          <div key={sym} className="space-y-1.5 rounded-2xl bg-slate-50 p-2.5 text-[11px] leading-snug text-slate-700">
            <p className="text-[12.5px] font-black text-slate-800">{`${MARKET[sym].emoji} ${MARKET[sym].name}`}</p>
            <p className="font-black text-slate-800">RECENT · live MCX candles</p>
            <Recent m={sym === "CRUDEOIL" ? crude : gas} now={now} />
            <p className="pt-1 font-black text-slate-800">10-YEAR STUDY · historical (global CFD data)</p>
            <p>{`Rallies: ${f.moves.rallies[0]} major moves — early ${f.moves.rallies[1]}, late ${f.moves.rallies[2]}, missed ${f.moves.rallies[3]} (recall ${f.recall[0]}%, median ${Math.round(f.medianLeadMin[0] / 60)} h before the move ended). Sell-offs: ${f.moves.selloffs[0]} — early ${f.moves.selloffs[1]}, late ${f.moves.selloffs[2]}, missed ${f.moves.selloffs[3]} (recall ${f.recall[1]}%).`}</p>
            <p className="font-bold text-rose-700">{`But the readings are many (${f.perSession} confirmed a session) and right only ${f.precision}% of the time — the same as picking any hour at random (${f.chance}%). Readings labelled Strong were right ${f.byQuality.Strong}%, Weak ${f.byQuality.Weak}%: the label describes the chart; it does not predict.`}</p>
            <p>{`Why moves were missed: ${f.missedWhy.map(([k, n]) => `${k} ${n}`).join(" · ")}.`}</p>
            <p>{`Biggest misses: ${f.bigMissed.map((x) => `${x.at} ${x.dir} ${x.atr} ATR (${x.reason})`).join(" · ")}.`}</p>
            <p>{`As option trades (modelled premiums, every charge): ${f.cells} setup × timeframe × side versions tried; none significant once the search is counted (adjusted p ${f.adjustedP}).${f.steadyCells.length ? ` Profitable in all three periods: ${f.steadyCells.join("; ")}.` : " None was profitable in all three periods."}`}</p>
          </div>
        );
      })}
      <p className="text-[10px] text-slate-500">{`Rule: ${RADAR_AUDIT.moveRule}. Study data: ${RADAR_AUDIT.data}. GitHub run ${RADAR_AUDIT.run}, ${RADAR_AUDIT.date}.`}</p>
    </Fold>
  );
}
