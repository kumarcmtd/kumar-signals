// Market regime & timeframes: each market's regime (1h, with 4h) read from
// several indicators together, and every timeframe's trend, momentum,
// strength, volatility and support/resistance, with where they agree or
// conflict. Finished candles only. A reading, never a signal.

import { useMemo } from "react";
import { useCandles, useHistory30m } from "../../api/hooks";
import { readTimeframes, type MtfRead, type TfRead } from "../../utils/happy/mtf";
import type { Regime } from "../../utils/strategy/regime";
import { Fold } from "./Fold";
import { MARKET, type HappySym } from "./happyStyle";

const TREND = {
  1: { t: "▲ Up", c: "bg-emerald-100 text-emerald-800" },
  0: { t: "◆ Flat", c: "bg-amber-100 text-amber-800" },
  [-1]: { t: "▼ Down", c: "bg-rose-100 text-rose-700" },
} as const;

const tone = (r: Regime | null) => (!r ? "text-slate-500" : r.trend.includes("bull") ? "text-emerald-700" : r.trend.includes("bear") ? "text-rose-600" : "text-amber-700");
const num = (n: number | null, d = 0) => (n === null ? "—" : n.toFixed(d));

function useMtf(sym: HappySym, now: number): MtfRead | null {
  const c5 = useCandles(sym, "5").data?.candles;
  const c30 = useHistory30m(sym, true).data?.candles;
  return useMemo(() => (c5?.length ? readTimeframes(c5, c30, now) : null), [c5, c30, now]);
}

function Row({ t, dec }: { t: TfRead; dec: number }) {
  const tr = t.trend === null ? null : TREND[t.trend];
  return (
    <tr className="border-t border-slate-100">
      <td className="py-1 font-black text-slate-700">{t.label}</td>
      <td>{tr ? <span className={`rounded-md px-1 py-0.5 text-[10.5px] font-black ${tr.c}`}>{tr.t}</span> : <span className="text-slate-400">—</span>}</td>
      <td className={`text-right ${t.rsi !== null && (t.rsi >= 70 || t.rsi <= 30) ? "font-black text-rose-600" : "text-slate-700"}`}>{num(t.rsi)}</td>
      <td className={`text-right ${t.adx !== null && t.adx >= 25 ? "font-black text-slate-800" : "text-slate-500"}`}>{num(t.adx)}</td>
      <td className="text-right text-slate-700">{num(t.atrPct, 2)}</td>
      <td className="text-right tabular-nums text-slate-600">{t.support === null || t.resistance === null ? "—" : `${t.support.toFixed(dec)}–${t.resistance.toFixed(dec)}`}</td>
    </tr>
  );
}

function MarketBody({ sym, m }: { sym: HappySym; m: MtfRead | null }) {
  const mk = MARKET[sym];
  if (!m) return <p className="text-[11.5px] text-slate-500">{`${mk.emoji} ${mk.name}: reading the candles…`}</p>;
  const r1 = m.regime1h;
  const price = m.tfs[0].resistance ?? 1000;
  const dec = price < 1000 ? 2 : 0;
  return (
    <div className="space-y-1.5 rounded-2xl bg-slate-50 p-2.5">
      <p className="text-[12.5px] font-black text-slate-800">
        {`${mk.emoji} ${mk.name} · `}
        <span className={tone(r1)}>{r1 ? `1h ${r1.label}` : "1h regime needs more history"}</span>
        {m.regime4h && <span className={`text-[11.5px] ${tone(m.regime4h)}`}>{` · 4h ${m.regime4h.label}`}</span>}
      </p>
      {r1 && (
        <div className="flex flex-wrap gap-1">
          {r1.evidence.map((e) => (
            <span key={e} className="rounded-full bg-white px-2 py-0.5 text-[10.5px] font-bold text-slate-600 shadow-sm">
              {e}
            </span>
          ))}
        </div>
      )}
      <table className="w-full text-[11px]">
        <thead>
          <tr className="text-left text-[9.5px] uppercase text-slate-400">
            <th className="font-bold">TF</th>
            <th className="font-bold">Trend</th>
            <th className="text-right font-bold">RSI</th>
            <th className="text-right font-bold">ADX</th>
            <th className="text-right font-bold">ATR %</th>
            <th className="text-right font-bold">Support–Resist.</th>
          </tr>
        </thead>
        <tbody>
          {m.tfs.map((t) => (
            <Row key={t.tf} t={t} dec={dec} />
          ))}
        </tbody>
      </table>
      <p className={`text-[11.5px] font-black ${m.bias > 0 ? "text-emerald-700" : m.bias < 0 ? "text-rose-600" : "text-amber-700"}`}>{`Agreement: ${m.agreement}`}</p>
      {m.warnings.length > 0 && (
        <ul className="space-y-0.5 rounded-xl bg-amber-50 p-2 text-[11px] font-semibold leading-snug text-amber-900">
          {m.warnings.map((w) => (
            <li key={w}>{`⚠ ${w}`}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function MarketStructure({ now }: { now: number }) {
  const crude = useMtf("CRUDEOIL", now);
  const gas = useMtf("NATURALGAS", now);
  const short = (m: MtfRead | null) => m?.regime1h?.label ?? "…";
  return (
    <Fold title="🧭 Market regime & timeframes" hint={`Crude ${short(crude)} · NG ${short(gas)}`}>
      <MarketBody sym="CRUDEOIL" m={crude} />
      <MarketBody sym="NATURALGAS" m={gas} />
      <p className="text-[10px] leading-snug text-slate-400">
        Regime = EMA 20/50/200 stack, ADX, RSI, ATR rank, VWAP, volume and higher-highs/lower-lows read together — never one indicator. Strong trend needs ADX ≥ 25 with the EMAs stacked; sideways is ADX below 18. Support/resistance = the last 20 candles' low/high. Finished candles only — nothing repaints. A reading, not a signal: only the tested strategy makes a (paper) call.
      </p>
    </Fold>
  );
}
