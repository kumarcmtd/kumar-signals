// AI-BEST Radar, layer B -- manual trading information for ONE radar opportunity. It never removes the
// opportunity: with no usable option it still shows the underlying levels and says exactly what is missing.
//   stop     the setup's invalidation (widened to 0.5 ATR5 if closer; flagged as wide beyond 1.5 ATR5)
//   T1       1 five-minute ATR; T2 2 ATR5 (or just before a strong opposing zone)
//   extended where the option would make the trader's rupee target (Rs 2,000 net by default) -- shown with how far
//            the future must travel; never assumed reachable
// Premiums beyond the entry are Black-76 estimates at the live implied volatility, sold at the bid, after brokerage,
// exchange fees, taxes and slippage. Nothing here is advice; the trader decides.

import { b76 } from "../strategy/black76";
import type { CostModel } from "../strategy/costs";
import { expiryLabel, type OptionPick } from "../aiBest/options";
import type { BestSettings } from "../aiBest/risk";
import { futuresFor, netRs, sellForNet } from "../aiBest/target";
import type { RelRow } from "../aiBestV2/reliability";
import type { ZoneV2 } from "../aiBestV2/zones";
import type { RadarItem } from "./kit";

export interface Lvl {
  fut: number;
  prem: number | null;
  net: number | null;
}
export interface ManualTrade {
  option: { label: string; moneyness: string; bid: number | null; ask: number | null; spreadPct: number | null; volume: number | null; oi: number | null; delta: number | null; ivPct: number | null; expiry: string } | null;
  optionUsable: boolean;
  optionNote: string;
  qty: number | null;
  entry: { fut: number; prem: number | null; skipAbove: number | null };
  stop: Lvl & { atr5: number; wide: boolean };
  t1: Lvl;
  t2: Lvl & { kind: "atr" | "zone" };
  ext: { fut: number | null; prem: number | null; net: number | null; atr5: number | null; note: string };
  maxLoss: number | null;
  rr: number | null;
  holdMin: number;
  restrictions: string[];
}
export interface ManualEnv {
  price: number;
  atr5: number;
  pick: OptionPick | null;
  zones: ZoneV2[];
  lot: number;
  tick: number;
  costs: CostModel;
  settings: BestSettings;
  minutesToClose: number;
  session: { open: boolean; lastEntryPassed: boolean; eiaBlock: boolean };
  rel: RelRow[];
}

const YEAR_MIN = 870 * 252;
const r2 = (n: number) => Math.round(n * 100) / 100;
const holdFor = (dist: number, a: number) => Math.max(5, Math.min(30, Math.round((12 * dist) / a)));

export function manualTrade(item: RadarItem, env: ManualEnv): ManualTrade {
  const d = item.side === "CE" ? 1 : -1;
  const a = env.atr5;
  const entry = env.price;
  const restrictions: string[] = [];
  if (item.status === "EARLY" || item.status === "DEVELOPING") restrictions.push(`Not confirmed yet — wait for: ${item.trigger}`);
  if (item.status === "EXTENDED") restrictions.push("Already ran past its trigger — do not chase");
  let dist = d * (entry - item.invalidation);
  let stop = item.invalidation;
  if (dist <= 0) {
    restrictions.push("Price is already beyond the invalidation level");
    dist = 0.5 * a;
    stop = entry - d * dist;
  } else if (dist < 0.5 * a) {
    dist = 0.5 * a;
    stop = entry - d * dist;
  }
  const wide = dist > 1.5 * a;
  if (wide) restrictions.push(`Wide stop: ${(dist / a).toFixed(2)} ATR5 — size down or skip`);
  const t1 = entry + d * a;
  let t2 = entry + d * 2 * a;
  let t2Kind: "atr" | "zone" = "atr";
  const opp = env.zones.filter((z) => z.strength >= 40).map((z) => (d === 1 ? z.lower : z.upper)).filter((e) => d * (e - entry) > 0.1 * a && d * (e - entry) <= 3 * a).sort((p, q) => d * (p - q))[0];
  if (opp !== undefined) {
    const room = d * (opp - entry);
    if (room < a) restrictions.push(`A strong opposing level is ${(room / a).toFixed(2)} ATR5 away — little room before T1`);
    else if (room < 2 * a && room - 0.1 * a > 1.25 * a) {
      t2 = opp - d * 0.1 * a;
      t2Kind = "zone";
    }
  }
  if (!env.session.open) restrictions.push("MCX closed");
  else if (env.session.lastEntryPassed) restrictions.push("Last 30 minutes of the session — no new entries");
  if (env.session.eiaBlock) restrictions.push("EIA report in under 5 minutes");
  for (const r of env.rel) if (r.critical && r.ok !== true) restrictions.push(`${r.label}: ${r.detail}`);
  const o = env.pick?.chosen ?? null;
  const shown = o ?? env.pick?.cands[0] ?? null;
  const pickNote = env.pick ? (o ? `Liquid ${o.moneyness} option from the live chain` : (env.pick.reasons[0] ?? env.pick.cands.map((c) => `${c.moneyness}: ${c.reasons[0]}`).join("; ")) || "no liquid ATM / ITM option") : "No option chain loaded";
  if (!o) restrictions.push(`Option: ${pickNote}`);
  const base: ManualTrade = {
    option: shown ? { label: shown.label, moneyness: shown.moneyness, bid: shown.bid, ask: shown.ask, spreadPct: shown.spreadPct, volume: shown.volume, oi: shown.oi, delta: shown.delta, ivPct: shown.ivPct, expiry: expiryLabel(env.pick?.expiry) } : null,
    optionUsable: !!o,
    optionNote: pickNote,
    qty: null,
    entry: { fut: r2(entry), prem: null, skipAbove: null },
    stop: { fut: r2(stop), prem: null, net: null, atr5: r2(dist / a), wide },
    t1: { fut: r2(t1), prem: null, net: null },
    t2: { fut: r2(t2), prem: null, net: null, kind: t2Kind },
    ext: { fut: null, prem: null, net: null, atr5: null, note: "needs a liquid option to work out" },
    maxLoss: null,
    rr: null,
    holdMin: holdFor(Math.abs(t2 - entry), a),
    restrictions,
  };
  if (!o || o.ask === null || o.bid === null || o.ivPct === null || !env.pick?.T || !env.pick.F) return base;
  const qty = env.lot * Math.max(1, Math.round(env.settings.lots));
  const sigma = o.ivPct / 100;
  const T = env.pick.T;
  const basis = env.pick.F - entry;
  const h = (o.spreadPct ?? 0) / 200;
  const slip = env.costs.slipTicks * env.tick;
  const buy = o.ask + slip;
  const call = item.side === "CE";
  const bidAt = (F: number, mins: number) => Math.max(env.tick, b76(F + basis, o.strike, Math.max(1e-6, T - mins / YEAR_MIN), sigma, call) * (1 - h));
  const net = (prem: number) => Math.round(netRs(buy, Math.max(0, prem - slip), qty, env.costs));
  const stopPrem = Math.min(bidAt(stop, 0), o.bid);
  const t1Prem = bidAt(t1, holdFor(a, a) / 2);
  const t2Prem = bidAt(t2, base.holdMin);
  const want = env.settings.targetRs * Math.max(1, Math.round(env.settings.lots));
  const bidNeeded = env.settings.mode === "net" ? sellForNet(buy, qty, want, env.costs) + slip : o.ask + want / qty;
  const extFut = futuresFor(bidNeeded / (1 - h), item.side, o.strike, Math.max(1e-6, T - 30 / YEAR_MIN), sigma, basis, entry);
  const extAtr5 = extFut === null ? null : Math.abs(extFut - entry) / a;
  const maxLoss = Math.max(0, -net(stopPrem));
  const t2Net = net(t2Prem);
  return {
    ...base,
    qty,
    entry: { fut: r2(entry), prem: r2(buy), skipAbove: r2(buy + 0.25 * Math.max(0, t2Prem - buy)) },
    stop: { ...base.stop, prem: r2(stopPrem), net: -maxLoss },
    t1: { ...base.t1, prem: r2(t1Prem), net: net(t1Prem) },
    t2: { ...base.t2, prem: r2(t2Prem), net: t2Net },
    ext:
      extFut === null || extAtr5 === null
        ? { fut: null, prem: null, net: null, atr5: null, note: `₹${env.settings.targetRs.toLocaleString("en-IN")} is out of reach for this option today` }
        : { fut: r2(extFut), prem: r2(bidNeeded), net: want, atr5: Math.round(extAtr5 * 10) / 10, note: extAtr5 <= 2 ? "within a normal fast move" : extAtr5 <= 3 ? "needs a strong move" : "needs a trend day — a stretch" },
    maxLoss,
    rr: maxLoss > 0 ? Math.round((t2Net / maxLoss) * 100) / 100 : null,
  };
}
