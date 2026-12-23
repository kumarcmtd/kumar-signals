// The quant re-audit, as found (utils/audit/quantFacts.ts): which of the 192
// versions per market passed, the CALL/PUT x timeframe grid, the one that
// passed with every check, the old live setting re-judged, the option-pricing
// check, the loss autopsy and the data checks. Backtest facts only.

import { QUANT, QUANT_RUN, type QCell, type QMarket } from "../../utils/audit/quantFacts";
import { REALITY } from "../../utils/audit/realityFacts";
import { STRATEGIES, type StrategyId } from "../../utils/strategy/strategies";
import { MARKET, signedRs, type HappySym } from "./happyStyle";

const TFS = [5, 10, 15, 30, 60, 240];
const tfl = (tf: number) => (tf >= 60 ? `${tf / 60}h` : `${tf}m`);
const SHORT: Record<string, string> = { APPROVED: "✓", "✗ training": "·", "✗ validation": "val", "✗ out of sample": "oos", "✗ random": "rnd" };
const brief = (n: number, pf: number | null, net: number) => `${n} · PF ${pf ?? "—"} · ${signedRs(net)}`;

function Grid({ m }: { m: QMarket }) {
  const ids = [...new Set(m.cells.map((c) => c[0]))];
  const cell = (id: string, tf: number, side: string): QCell | undefined => m.cells.find((c) => c[0] === id && c[1] === tf && c[2] === side && c[3] === "base");
  return (
    <table className="w-full text-[10px]">
      <thead>
        <tr className="text-slate-400">
          <th className="text-left font-bold">Strategy</th>
          <th className="font-bold">Side</th>
          {TFS.map((tf) => (
            <th key={tf} className="font-bold">
              {tfl(tf)}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {ids.flatMap((id) =>
          (["CE", "PE"] as const).map((side) => (
            <tr key={`${id}${side}`} className={side === "CE" ? "border-t border-slate-100" : ""}>
              <td className="py-0.5 font-bold text-slate-700">{side === "CE" ? STRATEGIES[id as StrategyId]?.name ?? id : ""}</td>
              <td className="text-center text-slate-500">{side === "CE" ? "CALL" : "PUT"}</td>
              {TFS.map((tf) => {
                const c = cell(id, tf, side);
                const v = c?.[9] ?? "—";
                return (
                  <td key={tf} className={`text-center font-black ${v === "APPROVED" ? "rounded bg-emerald-100 text-emerald-700" : v === "✗ training" ? "text-slate-300" : "text-amber-700"}`}>
                    {SHORT[v] ?? v.replace("✗ ", "")}
                  </td>
                );
              })}
            </tr>
          )),
        )}
      </tbody>
    </table>
  );
}

function Market({ sym }: { sym: HappySym }) {
  const m = QUANT[sym];
  const a = m.approved;
  const passed = (stage: number) => m.cells.filter((c) => c[3] === "base" && (stage === 0 ? c[4] !== null : stage === 1 ? c[9] !== "✗ training" && c[9] !== "✗ validation" : c[9] === "APPROVED")).length;
  return (
    <div className="space-y-1.5 rounded-2xl bg-slate-50 p-2.5 text-[11px] leading-snug text-slate-700">
      <p className="text-[12.5px] font-black text-slate-800">{`${MARKET[sym].emoji} ${MARKET[sym].name} — ${m.cells.length} versions tested, ${m.funnel.find(([g]) => g === "APPROVED")?.[1] ?? 0} passed`}</p>
      <p>{`Where they stopped: ${m.funnel.filter(([, n]) => n > 0).map(([g, n]) => `${g} ${n}`).join(" · ")}`}</p>
      <Grid m={m} />
      <p className="text-[10px] text-slate-500">✓ passed every check · val / oos / rnd = failed 2021–22 / 2023–26 / the random-timing test · dot = no setting made money on 2017–20. "As designed" versions shown; with the regime filter none passed.</p>
      <p>{`By timeframe (as designed): ${TFS.map((tf) => `${tfl(tf)} ${m.cells.filter((c) => c[1] === tf && c[3] === "base" && c[4] !== null).length}/${m.cells.filter((c) => c[1] === tf && c[3] === "base").length} made money on 2017–20`).join(" · ")}. Passed 2021–22 too: ${passed(1)}. Passed everything: ${passed(2)}.`}</p>
      {a && (
        <div className="space-y-0.5 rounded-xl bg-emerald-50 p-2 text-emerald-950">
          <p className="font-black">{`✓ ${STRATEGIES[a.id as StrategyId]?.name ?? a.id} ${tfl(a.tf)} ${a.side === "CE" ? "CALL" : "PUT"} · stop ${a.p.stopAtr} ATR · target ${a.p.targetR}R`}</p>
          <p>{`Chosen on 2017–20: ${brief(a.train.n, a.train.pf, a.train.net)} · checked 2021–22: ${brief(a.val.n, a.val.pf, a.val.net)}`}</p>
          <p className="font-bold">{`Judged 2023–26: ${a.oos.n} calls, won ${a.oos.win}%, PF ${a.oos.pf}, ${signedRs(a.oos.exp ?? 0)} a call, net ${signedRs(a.oos.net)}, max drawdown ${signedRs(-a.oos.dd)}, ${a.oos.streak} losses in a row; costs ${signedRs(-a.oos.costs)} of ${signedRs(a.oos.gross)} gross`}</p>
          <p>{`Avg win ${signedRs(a.oos.avgW ?? 0)} · avg loss ${signedRs(a.oos.avgL ?? 0)} · walk-forward 2020–26: ${a.wf.n} calls, PF ${a.wf.pf ?? "—"}, ${signedRs(a.wf.net)}`}</p>
          <p>{`By year: ${a.years.map(([y, n, net]) => `${y} ${signedRs(net)} (${n})`).join(" · ")}`}</p>
          <p>{`Trend market: PF ${a.trend.pf} (${a.trend.n}) · sideways: PF ${a.sideways.pf} (${a.sideways.n})`}</p>
          <p>{`Costs & slippage (2023–26 net): ${a.stress.map(([k, v]) => `${k} ${signedRs(v)}`).join(" · ")}`}</p>
          <p>{`Bootstrap 5th percentile of the mean call: ${signedRs(a.lower5 ?? 0)} · random-timing p = ${REALITY.randomTiming.p} with ${REALITY.randomTiming.runs.toLocaleString("en-IN")} runs (this run's 200 could not go below ${a.p_}) — not significant once all ${m.cells.length} versions tried are counted (that needs p ≤ ${REALITY.randomTiming.bonferroni192})`}</p>
          <p>{`Reality audit (${REALITY.date}): an independent re-implementation matched all ${REALITY.reproduced.crudeCall[0]} CALL trades; with MCX's exact expiry dates 2023–26 falls to ${REALITY.exactExpiry.calls} calls, PF ${REALITY.exactExpiry.pf}, ${signedRs(REALITY.exactExpiry.netRs)}; the best 10 calls made ${Math.round(REALITY.best10Share * 100)}% of the 10-year net.`}</p>
          <p className="font-bold text-amber-800">Weak spots: 2017–20 made only ₹70 a call; most profit came in 2022 and 2026; the confidence bound is just above zero. A paper forward test — not a real-money signal.</p>
        </div>
      )}
      {m.validated && (
        <div className="space-y-0.5 rounded-xl bg-white p-2">
          <p className="font-black">The previous live setting (stop 2 ATR, 3R, both sides), re-judged</p>
          <p>{`Reproduced: 2017–21 ${m.validated.is.n} calls, PF ${m.validated.is.pf}, ${signedRs(m.validated.is.net)}${m.validated.reproducedIs ? "" : " (one call fewer than first recorded: the shock skip added later)"} · 2022–26 ${m.validated.oos.n} calls, PF ${m.validated.oos.pf}, ${signedRs(m.validated.oos.net)} — ${m.validated.reproducedOos ? "identical to the record" : "different"}. Independent re-simulation: ${m.validated.reSim.identical} of ${m.validated.reSim.trades} trades identical.`}</p>
          {(["CE", "PE"] as const).map((sd) => {
            const s = m.validated!.sides[sd];
            return <p key={sd}>{`${sd === "CE" ? "CALL" : "PUT"} alone: 2017–20 ${brief(s.train.n, s.train.pf, s.train.net)} · 2021–22 ${brief(s.val.n, s.val.pf, s.val.net)} · 2023–26 ${brief(s.oos.n, s.oos.pf, s.oos.net)} · bootstrap low ${signedRs(s.lower5 ?? 0)} · random p ${s.pRandom ?? "—"}`}</p>;
          })}
          <p className="font-bold">Failed the new gate: CALL lost money on 2017–20; PUT failed 2021–22, the confidence bound and the random test. Replaced by the setting above.</p>
        </div>
      )}
      {m.deltaError && (
        <div className="rounded-xl bg-white p-2">
          <p className="font-black">Option targets: "delta × move" against Black-76 (this strategy's trades)</p>
          <p>{`The shortcut's error at stop / T1 / T2 / T3: ${m.deltaError.now.map((x) => `${x}%`).join(" / ")} if reached at once; ${m.deltaError.end.map((x) => `${x}%`).join(" / ")} at the exit time. Ai Happy now prices every level with Black-76.`}</p>
        </div>
      )}
      <div className="rounded-xl bg-white p-2">
        <p className="font-black">Loss autopsy of the chosen settings (2017–2026)</p>
        {(["CE", "PE"] as const).map((sd) => {
          const au = m.autopsy[sd];
          if (!au) return null;
          const top = [...au.how].sort((x, y) => x[2] - y[2]).slice(0, 3);
          const worse = au.cond.filter((c) => c[2] - c[3] >= 5 && c[1] >= 20).sort((x, y) => y[2] - y[3] - (x[2] - x[3])).slice(0, 2);
          return (
            <p key={sd}>
              {`${sd === "CE" ? "CALL" : "PUT"}: ${au.total} trades, ${au.losers} lost, net ${signedRs(au.net)}. Biggest losses: ${top.map(([k, n]) => `${k} (${n})`).join(", ")}. `}
              {worse.length ? `Conditions that lost more often: ${worse.map((c) => `${c[0]} ${c[2]}% vs ${c[3]}%`).join(", ")}.` : "No entry condition clearly raised the loss rate."}
            </p>
          );
        })}
      </div>
      <p className="text-[10px] text-slate-500">{`Look-ahead check: ${m.lookAhead.checked} calls and their indicators recomputed with later candles cut off — ${m.lookAhead.mismatches + m.lookAhead.indicatorMismatches} differences. Data: ${m.candles.toLocaleString("en-IN")} five-minute candles; incomplete sessions take no trades.`}</p>
    </div>
  );
}

export function QuantReport() {
  return (
    <div className="space-y-2">
      <p className="text-[11.5px] font-semibold leading-snug text-slate-700">8 strategies × 6 timeframes × CALL and PUT separately × with and without a regime filter = 192 versions per market. Each one's setting was chosen on 2017–20 only, then it had to make money on 2021–22 AND 2023–26 (profit factor 1.2+), pass a walk-forward, keep its drawdown under its profit, stay positive without its best year, survive wider spreads, slippage and late entries or exits, have a bootstrap bound above zero and beat random timing.</p>
      <Market sym="CRUDEOIL" />
      <Market sym="NATURALGAS" />
      <p className="text-[10px] leading-snug text-slate-400">{`Run ${QUANT_RUN.id}, ${QUANT_RUN.date}. 2023–26 had been seen by earlier audits, so it is out-of-sample for this choice but not pristine — live paper trading is the only truly untouched test. Option prices are modelled (no MCX option history); every cost and the spread both ways are charged.`}</p>
    </div>
  );
}
