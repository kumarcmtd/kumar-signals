// Data quality monitor: the live price and how old it is, the candle feed's
// integrity (missing, impossible, duplicate or missing candles), history, the
// option chain (and whether its price is stale), the news feed and the
// server ledger -- and whether Ai Happy's signals are on or off because of
// them. Reads the queries the page already makes; no extra calls.

import { useMemo } from "react";
import { useCandles, useHistory30m, useMarketStatus, useNewsTrade, useOptionsAnalytics } from "../../api/hooks";
import { candleHealth } from "../../utils/strategy/guards";
import { liveChain } from "../../utils/strategy/liveChain";
import type { ValidatedMarket } from "../../hooks/happy/useValidatedMarket";
import { Fold } from "./Fold";
import { inr, MARKET, type HappySym } from "./happyStyle";

type Level = "ok" | "warn" | "down";
const CHIP: Record<Level, string> = { ok: "bg-emerald-100 text-emerald-700", warn: "bg-amber-100 text-amber-800", down: "bg-rose-100 text-rose-700" };
const WORD: Record<Level, string> = { ok: "OK", warn: "CHECK", down: "DOWN" };
const hms = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: "2-digit", timeZone: "Asia/Kolkata" });
const ago = (ms: number, now: number) => {
  const m = Math.max(0, Math.round((now - ms) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`;
};

interface Row {
  k: string;
  level: Level;
  text: string;
}

function Rows({ rows }: { rows: Row[] }) {
  return (
    <ul className="space-y-0.5">
      {rows.map((r) => (
        <li key={r.k} className="flex items-start gap-1.5 text-[11px] leading-snug">
          <span className={`mt-px shrink-0 rounded-full px-1.5 py-px text-[9.5px] font-black ${CHIP[r.level]}`}>{WORD[r.level]}</span>
          <span className="min-w-0 text-slate-700">
            <b>{r.k}:</b> {r.text}
          </span>
        </li>
      ))}
    </ul>
  );
}

function useMarketRows(sym: HappySym, m: ValidatedMarket, now: number, open: boolean): Row[] {
  // The same marked 5-minute bars as the decision, so the "Candles" row names an excluded row (not "not answering").
  const c5Q = useCandles(sym, "5", { marked: true });
  const h30Q = useHistory30m(sym, true);
  const oQ = useOptionsAnalytics(sym);
  const c5 = c5Q.data?.candles;
  const o = oQ.data && !oQ.data.error ? oQ.data : undefined;
  return useMemo(() => {
    const rows: Row[] = [];
    const price = c5?.length ? c5[c5.length - 1].close : null;
    rows.push(c5Q.error || (c5Q.data && "error" in c5Q.data) ? { k: "Price feed", level: "down", text: "not answering — no calls until it is back" } : !c5?.length ? { k: "Price feed", level: "warn", text: c5Q.isLoading ? "loading…" : "no candles yet" } : { k: "Live price", level: "ok", text: `${inr(price!, price! < 1000 ? 2 : 0)} · refreshed ${c5Q.dataUpdatedAt ? hms(c5Q.dataUpdatedAt) : "—"} IST` });
    if (c5?.length) {
      const h = candleHealth(sym, c5, now, open);
      const crit = h.issues.filter((i) => i.level === "critical");
      const warn = h.issues.filter((i) => i.level === "warning");
      rows.push({ k: "Candles", level: crit.length ? "down" : warn.length ? "warn" : "ok", text: crit.length ? crit.map((i) => i.text).join("; ") : warn.length ? warn.map((i) => i.text).join("; ") : `${h.checked} recent candles clean — last closed ${h.ageMin ?? "—"} min ago` });
    }
    const c30 = h30Q.data?.candles;
    rows.push(h30Q.error ? { k: "History", level: "warn", text: "30-min history not received — the 4-hour strategy needs it" } : !c30?.length ? { k: "History", level: "warn", text: h30Q.isLoading ? "loading…" : "none yet" } : { k: "History", level: "ok", text: `${c30.length} candles of 30 min, from ${new Date(c30[0].date).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" })}` });
    const lc = o ? liveChain(o, price, now) : null;
    rows.push(oQ.error || oQ.data?.error ? { k: "Option chain", level: "down", text: `not available (${String(oQ.data?.error ?? "error")}) — no calls without real premiums` } : !o ? { k: "Option chain", level: "warn", text: oQ.isLoading ? "loading…" : "none yet" } : !lc ? { k: "Option chain", level: "warn", text: "received, but it cannot be read at the live price (expiry or strikes missing)" } : lc.staleSpot ? { k: "Option chain", level: "warn", text: `the shared chain's price is the previous close (${o.spot}) — Ai Happy re-reads it at ${lc.F} (ATM ${lc.atmStrike}, not ${o.atmStrike})` } : { k: "Option chain", level: "ok", text: `live · ATM ${lc.atmStrike} · expiry ${o.expiry}` });
    const blockers = (m.decision?.checks ?? []).filter((c) => !c.ok && (c.key === "data" || c.key === "quality" || c.key === "liquidity" || c.key === "premium"));
    rows.push(blockers.length ? { k: "Signals", level: "down", text: `OFF — ${blockers.map((c) => `${c.label}: ${c.text}`).join("; ")}` } : { k: "Signals", level: "ok", text: "data good enough — the strategy's own conditions decide" });
    return rows;
  }, [sym, c5, c5Q.error, c5Q.data, c5Q.isLoading, c5Q.dataUpdatedAt, h30Q.data, h30Q.error, h30Q.isLoading, o, oQ.error, oQ.data, oQ.isLoading, m.decision, now, open]);
}

export function DataHealth({ now, crude, gas, ledgerOk, ledgerLoading }: { now: number; crude: ValidatedMarket; gas: ValidatedMarket; ledgerOk: boolean; ledgerLoading: boolean }) {
  const ms = useMarketStatus();
  const open = ms.data ? ms.data.isOpen : false;
  const cr = useMarketRows("CRUDEOIL", crude, now, open);
  const ng = useMarketRows("NATURALGAS", gas, now, open);
  const news = useNewsTrade();
  const n = news.data?.news;
  const scanAt = n?.lastScan?.at ?? n?.builtAt ?? null;
  const shared: Row[] = [
    ms.error ? { k: "Market status", level: "warn", text: "not answering — the clock is used instead" } : { k: "Market status", level: "ok", text: ms.data ? (ms.data.isOpen ? "MCX open" : "MCX closed") : "loading…" },
    news.error || !n ? { k: "News feed", level: news.isLoading ? "warn" : "down", text: news.isLoading ? "loading…" : "not answering" } : !n.available ? { k: "News feed", level: "warn", text: "no stories available" } : { k: "News feed", level: scanAt && now - Date.parse(scanAt) > 30 * 60_000 ? "warn" : "ok", text: `${n.sourceStatus.filter((s) => s.ok).length}/${n.sourceStatus.length} sources answering · last scan ${scanAt ? ago(Date.parse(scanAt), now) : "—"}` },
    { k: "Server ledger", level: ledgerOk ? "ok" : ledgerLoading ? "warn" : "warn", text: ledgerOk ? "readable — closed calls are kept for good" : ledgerLoading ? "loading…" : "not readable (app key?) — the audit shows each page's last 200 calls only" },
  ];
  const all = [...cr, ...ng, ...shared];
  const bad = all.filter((r) => r.level === "down").length;
  const warn = all.filter((r) => r.level === "warn").length;
  return (
    <Fold title="🩺 Data health" hint={bad ? `${bad} problem${bad > 1 ? "s" : ""} — see why` : warn ? `${warn} to check` : "all good"}>
      {(["CRUDEOIL", "NATURALGAS"] as const).map((sym) => (
        <div key={sym} className="space-y-1 rounded-2xl bg-slate-50 p-2.5">
          <p className="text-[12px] font-black text-slate-800">{`${MARKET[sym].emoji} ${MARKET[sym].name}`}</p>
          <Rows rows={sym === "CRUDEOIL" ? cr : ng} />
        </div>
      ))}
      <div className="rounded-2xl bg-slate-50 p-2.5">
        <Rows rows={shared} />
      </div>
      <p className="text-[10px] leading-snug text-slate-400">A stale price (no new candle for 12 min while MCX is open), missing or impossible candles, duplicates, or more than 3 missing candles in the last 2 hours switch Ai Happy's signals off with the reason — it never trades on numbers it cannot trust.</p>
    </Fold>
  );
}
