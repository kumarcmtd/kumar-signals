// The trend map at the top of Ai Happy: each market's trend on 5m, 10m, 15m,
// 30m, 1h and 4h candles (green up, red down, yellow sideways) with volume,
// and how often the price was higher or lower an hour later when the trends
// lined up like this -- counted on 10 years of history, not estimated.
// LIVE: the candles refresh every 15 seconds; each cell shows the candle
// forming now (its move and volume pace) and counts down to its close. The
// colour itself changes only when a candle closes, so it never flip-flops.

import { useEffect, useMemo, useState } from "react";
import { useCandles, useHistory30m, useOptionsAnalytics } from "../../api/hooks";
import { formingCandle, readTrend, type FormingCandle, type TrendCell } from "../../utils/happy/trendMap";
import { mcxSessionAt } from "../../utils/mcxSession";
import { resampleCandles } from "../../utils/candleResample";
import { computePriceSpeed } from "../../utils/priceSpeed";
import { TREND_MEASURED } from "../../utils/happy/trendFacts";
import { inr, MARKET, type HappySym } from "./happyStyle";

const LOOK = {
  up: { bg: "linear-gradient(135deg,#047857,#10B981)", word: "▲ UP" },
  down: { bg: "linear-gradient(135deg,#BE123C,#F43F5E)", word: "▼ DOWN" },
  flat: { bg: "linear-gradient(135deg,#D97706,#FBBF24)", word: "◆ FLAT" },
  none: { bg: "linear-gradient(135deg,#94A3B8,#CBD5E1)", word: "…" },
};

/** A clock that ticks every second while the map is on screen. */
function useSecond(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}` : `${m}:${String(s % 60).padStart(2, "0")}`;
};
const pts = (n: number, dec: number) => `${n >= 0 ? "+" : "−"}${Math.abs(n).toFixed(dec)}`;

function Cell({ c, f, now, dec }: { c: TrendCell; f: FormingCandle | null; now: number; dec: number }) {
  const look = c.state === 1 ? LOOK.up : c.state === -1 ? LOOK.down : c.state === 0 ? LOOK.flat : LOOK.none;
  const hi = c.vol !== null && c.vol >= 1.2;
  return (
    <div className="rounded-2xl px-2.5 py-2 text-white shadow-sm" style={{ background: look.bg }}>
      <p className="flex items-baseline justify-between text-[12px] font-black">
        <span className="opacity-90">{c.label}</span>
        {f && <span className="text-[10.5px] tabular-nums opacity-90">{mmss(f.endsAt - now)}</span>}
      </p>
      <p className="text-[19px] font-black leading-tight">{look.word}</p>
      <p className={`text-[10.5px] font-bold ${hi ? "" : "opacity-80"}`}>{c.state === null ? "more history needed" : c.vol === null ? "volume —" : `Vol ${c.vol}×${hi ? " ↑ high" : ""}`}</p>
      {f && f.move !== null && (
        <p className="mt-0.5 rounded-md bg-black/15 px-1 text-[10.5px] font-black tabular-nums">{`now ${f.move > 0 ? "▲" : f.move < 0 ? "▼" : "•"} ${pts(f.move, dec)}${f.pace !== null ? ` · vol ${f.pace}×` : ""}`}</p>
      )}
    </div>
  );
}

function Market({ sym, now }: { sym: HappySym; now: number }) {
  const c5Q = useCandles(sym, "5");
  const h30Q = useHistory30m(sym, true);
  const c5 = c5Q.data?.candles;
  // Candles close on whole minutes: the trend is worked out again each minute and on every refresh.
  const minute = Math.floor(now / 60_000) * 60_000;
  const read = useMemo(() => (c5?.length ? readTrend(sym, c5, h30Q.data?.candles, minute) : null), [sym, c5, h30Q.data, minute]);
  const open = mcxSessionAt(now).isOpen;
  const forming = useMemo(() => (open && c5?.length && read ? read.cells.map((c) => formingCandle(c5, c.tf, minute, c.avgVol)) : null), [open, c5, read, minute]);
  const updated = c5Q.dataUpdatedAt ? new Date(c5Q.dataUpdatedAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" }) : null;
  const mk = MARKET[sym];
  const price = c5?.length ? c5[c5.length - 1].close : null;
  const s = read?.score ?? null;
  const verdict = s === null ? null : s >= 3 ? { t: `Trend UP · ${read!.up} of 6`, c: "text-emerald-700" } : s <= -3 ? { t: `Trend DOWN · ${read!.down} of 6`, c: "text-rose-600" } : { t: `Mixed · ${read!.up} up, ${read!.down} down`, c: "text-amber-700" };
  const f = read?.fact ?? null;
  // The speed card's numbers, from the same calculation as AI-Shoot's meter: 15-minute candles (the one
  // forming now included) and the at-the-money call's delta for the premium swing.
  const optionsQ = useOptionsAnalytics(sym);
  const o = optionsQ.data && !optionsQ.data.error ? optionsQ.data : undefined;
  const atmDelta = o?.atmStrike != null ? (o.rows.find((r) => r.strike === o.atmStrike)?.call.delta ?? null) : null;
  const speed = useMemo(() => (c5?.length ? computePriceSpeed(resampleCandles(c5, 15), atmDelta) : null), [c5, atmDelta]);
  const dec = price !== null && price < 1000 ? 2 : 0;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className="rounded-full px-3 py-1 text-[12px] font-black text-white shadow" style={{ background: mk.chip }}>{`${mk.emoji} ${mk.name}`}</span>
        {price !== null && <span className="text-[15px] font-black text-slate-800">{inr(price, dec)}</span>}
      </div>
      {speed && (
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <div className="rounded-xl px-1 py-1.5 text-white" style={{ background: speed.color }}>
            <p className="text-[9.5px] font-black uppercase opacity-90">Speed</p>
            <p className="text-[18px] font-black leading-none tabular-nums">{speed.score}</p>
            <p className="text-[9.5px] font-black uppercase">{speed.label}</p>
          </div>
          <div className="rounded-xl bg-slate-100 px-1 py-1.5">
            <p className="text-[9.5px] font-black uppercase text-slate-500">ATR 15m</p>
            <p className="text-[14px] font-black leading-tight text-slate-800 tabular-nums">{inr(speed.atrValue, 2)}</p>
            <p className="text-[10px] font-bold text-slate-500">{`${speed.atrPct}%`}</p>
          </div>
          <div className="rounded-xl bg-slate-100 px-1 py-1.5">
            <p className="text-[9.5px] font-black uppercase text-slate-500">Last candle</p>
            <p className="text-[14px] font-black leading-tight text-slate-800 tabular-nums">{inr(speed.lastRange, dec === 2 ? 2 : 0)}</p>
            <p className="text-[10px] font-bold text-slate-500">15-min range</p>
          </div>
          <div className="rounded-xl bg-slate-100 px-1 py-1.5">
            <p className="text-[9.5px] font-black uppercase text-slate-500">Premium</p>
            <p className="text-[14px] font-black leading-tight text-slate-800 tabular-nums">{speed.estPremiumSwing === null ? "—" : `±${inr(speed.estPremiumSwing, 2)}`}</p>
            <p className="text-[10px] font-bold text-slate-500">swing / candle</p>
          </div>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        {updated && (
          <p className="flex items-center gap-1.5 text-[10.5px] font-bold text-slate-500">
            {open ? <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500 motion-reduce:animate-none" aria-hidden="true" /> : <span className="h-2 w-2 rounded-full bg-slate-400" aria-hidden="true" />}
            {open ? `LIVE · updated ${updated} · every 15 s` : `MCX closed · last candles as of ${updated}`}
          </p>
        )}
        {verdict && <span className={`ml-auto text-[13px] font-black ${verdict.c}`}>{verdict.t}</span>}
      </div>
      {!read ? (
        <p className="text-[12px] text-slate-500">{c5Q.isLoading ? "Reading the candles…" : "No live candles right now — nothing to show, nothing guessed."}</p>
      ) : (
        <>
          <div className="grid grid-cols-3 gap-1.5">
            {read.cells.map((c, i) => (
              <Cell key={c.tf} c={c} f={forming?.[i] ?? null} now={now} dec={dec} />
            ))}
          </div>
          {f ? (
            <div className="rounded-2xl bg-slate-50 p-2.5">
              <p className="text-[11px] font-black text-slate-600">{`Next hour, when the trends lined up like this (${f.n.toLocaleString("en-IN")} times, ${TREND_MEASURED}):`}</p>
              <div className="mt-1.5 flex h-8 overflow-hidden rounded-xl text-[12.5px] font-black text-white">
                <div className="flex items-center bg-emerald-500 pl-2" style={{ width: `${f.up1}%` }}>{`Higher ${Math.round(f.up1)}%`}</div>
                <div className="flex-1 bg-slate-300" />
                <div className="flex items-center justify-end bg-rose-500 pr-2" style={{ width: `${f.dn1}%` }}>{`Lower ${Math.round(f.dn1)}%`}</div>
              </div>
              <p className="mt-1.5 text-[11.5px] font-semibold text-slate-600">Close to a coin flip: the trend so far does not tell where the next hour goes.</p>
            </div>
          ) : (
            <p className="text-[11.5px] text-slate-500">Odds appear once every timeframe has enough finished candles.</p>
          )}
        </>
      )}
    </div>
  );
}

export function TrendMap() {
  const now = useSecond();
  return (
    <section className="rounded-3xl bg-white p-3.5 shadow-md space-y-3.5">
      <p className="text-[13px] font-black text-slate-800">📊 Trend map · 5 min to 4 hours</p>
      <Market sym="CRUDEOIL" now={now} />
      <Market sym="NATURALGAS" now={now} />
      <p className="text-[10px] leading-snug text-slate-400">
        Speed = the last three 15-minute ranges against the 40 before them (50 = its usual pace, 100 = twice as fast) — the same numbers as AI-Shoot's meter. ATR 15m = the average 15-minute range (14 candles). Last candle = the latest 15-minute candle's range. Premium swing = that range × the at-the-money option's delta, roughly how far its premium moves in one candle. Green = up (price and EMA20 above EMA50), red = down, yellow = sideways — on finished candles, so a colour changes only when its candle closes (the clock in each box counts down to that). "now" = the candle forming at this moment: how far price has moved since it opened and how busy it is so far. Vol = the last finished candle's volume against its 20-candle average. The odds are counted on 10 years of history with this same rule; high volume did not change them, and the day's close was much the same. This is price direction only, not a trade call — an option buyer must also beat time decay and costs.
      </p>
    </section>
  );
}
