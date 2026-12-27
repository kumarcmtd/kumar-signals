// AI-BEST radar paper log: the start of a forward, timestamped record of what the radar's opportunities were worth
// in REAL option prices (there is no reliable history of MCX option quotes to test against, so this collects it).
//
// For each radar opportunity (previous-session warnings excluded) it follows ONE CE / PE contract -- the radar's own
// choice from the live chain, fixed the first time a quote is taken -- and records that contract's bid, ask and last
// price from the live option chain at fixed moments: when the page first showed it, when it was confirmed, 5 / 15 /
// 30 / 60 minutes after it was first shown, and when it ended (INVALIDATED / COMPLETED). Each record keeps the time
// of the page pass and of the quote. Only the page's own live passes record: nothing is modelled, interpolated or
// rebuilt afterwards (a rebuild after a reload has no past quotes). A moment the page did not catch -- closed, in the
// background, stale data, no fresh chain -- is written down as missed. Paper, at quoted prices: not broker fills.
// Only the market on screen is followed (the page runs one market at a time). Kept on this device for
// PAPER_KEEP_DAYS days (store/aiBestPaperStore.ts; not part of the app's backup file -- the CSV download is the
// export). No server storage and no extra requests: it reads the chain the page already polls.
//
// Every futures price here is the radar's REFERENCE future (futContract). That is not necessarily the option's own
// underlying future: in some weeks the options already follow the next future (Natural Gas until its December future
// expires on 28 Dec 2026). The page never receives the underlying future's price, so it is never recorded --
// not taken from the chain's "spot" field, not implied from the option prices. Only the underlying's NAME is kept, as
// the chain reports it, and the CSV states on every row whose prices the futures columns are.

import type { OptionsAnalytics } from "../../types";
import type { CostModel } from "../strategy/costs";
import { pickOption } from "../aiBest/options";
import { chargesFor } from "../aiBest/target";
import type { BestSym, Side } from "../aiBest/kit";
import type { RadarLife } from "./kit";
import type { TrackedOpp } from "./lifecycle";

export type PaperPoint = "seen" | "confirmed" | "m5" | "m15" | "m30" | "m60" | "end";
export const PAPER_POINTS: PaperPoint[] = ["seen", "confirmed", "m5", "m15", "m30", "m60", "end"];
const HORIZON: Partial<Record<PaperPoint, number>> = { m5: 5, m15: 15, m30: 30, m60: 60 };
const MIN = 60_000;
/** A timed moment (5 / 15 / 30 / 60 min) counts as caught only if a live pass with a fresh chain comes this soon after. */
export const PAPER_WINDOW_MIN = 2;
/** The page can show a detection, confirmation or ending a few minutes after the detector's own time (the
 *  detectors report some set-ups late); later than this the page was not live then and the moment is missed. */
export const PAPER_LATE_MIN = 10;
/** The same freshness rule the radar's option layer uses. */
const CHAIN_MAX_AGE_MIN = 2;
/** Records are kept on the device this many days (store/aiBestPaperStore.ts). */
export const PAPER_KEEP_DAYS = 30;
/** Safety limit: past this many records for one market in one session no new ones are added (a real session had
 *  about 500 for Crude Oil and 400 for Natural Gas: 24 Dec 2026). Records already taken keep being followed. */
export const PAPER_SESSION_MAX = 3000;

export interface PaperQuote {
  /** The page pass that took the quote (for a missed moment: the moment itself). */
  at: number;
  /** The futures price at that pass (null when missed). */
  fut: number | null;
  bid: number | null;
  ask: number | null;
  ltp: number | null;
  /** When the page received that chain (the server shares a chain for at most 8 s); null when missed. */
  quoteAt: number | null;
  /** Why there is no quote, or what is unusual about it. */
  note: string | null;
}

export interface PaperRow {
  id: string;
  sym: BestSym;
  side: Side;
  kind: string;
  /** The stage when the page first recorded it. */
  firstStatus: RadarLife;
  /** MCX session day number. */
  session: number;
  /** The detector's own detection time. */
  firstSeen: number;
  /** The radar pass (minute) that first listed it: the "seen" moment. After a reload's rebuild this is the replayed
   *  minute, so an opportunity listed while the page was closed is recorded as missed, not quoted late. */
  listedAt: number;
  confirmedAt: number | null;
  life: RadarLife;
  lifeAt: number;
  /** Futures levels from the radar: invalidation (frozen at confirmation), T1 / T2 (set at confirmation). */
  invalidation: number;
  t1: number | null;
  t2: number | null;
  /** The radar's reference future: every futures price in the record is this contract's. */
  futContract: string | null;
  /** The one contract followed, fixed at the first quote; usable = it passed the radar's liquidity rules then.
   *  underlying = the futures contract the option chain belongs to (the option's own underlying), by name, as the
   *  chain reported it then; may differ from futContract. Absent in records made before it was kept. */
  option: { label: string; strike: number; expiry: string; usable: boolean; why: string | null; fixedAt: number; underlying?: string | null } | null;
  /** The alert as the radar described it on the tracking pass whose details the record copied when it was made: asOf
   *  is that pass's minute. The radar updates an opportunity's details on every pass that sees it, so this is the
   *  first listing only when the page recorded it then (not after a reload, stale data or the other market on
   *  screen). Prices: the reference future. Absent in records made before it was kept. */
  alert?: { trigger: string | null; triggerFut: number | null; alertFut: number | null; levelFut: number | null; levelLabel: string | null; asOf: number };
  caps: Partial<Record<PaperPoint, PaperQuote>>;
  /** Still listed by the radar at the last live pass (false = faded from the list). */
  followed: boolean;
  done: boolean;
}

export interface PaperInput {
  sym: BestSym;
  now: number;
  /** MCX session day number of `now`. */
  session: number;
  /** The radar is LIVE and its track is up to date (not rebuilding): only such passes record anything. */
  live: boolean;
  list: TrackedOpp[];
  /** The futures price of this pass. */
  price: number | null;
  futContract: string | null;
  chain: OptionsAnalytics | null;
  chainAt: number | null;
}

const real = (x: number | null | undefined) => (typeof x === "number" && Number.isFinite(x) && x > 0 ? x : null);
const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : null);
const text = (x: unknown) => (typeof x === "string" && x.trim() ? x.trim() : null);
const sameContract = (a: string, b: string) => a.replace(/\s+/g, " ").trim().toUpperCase() === b.replace(/\s+/g, " ").trim().toUpperCase();
/** The alert's own details, as the radar shows them now (see PaperRow.alert). */
const alertOf = (t: TrackedOpp): NonNullable<PaperRow["alert"]> => ({ trigger: text(t.item.trigger), triggerFut: num(t.item.triggerPrice), alertFut: num(t.item.price), levelFut: num(t.item.level?.price), levelLabel: text(t.item.level?.label), asOf: t.lastSeen });
const terminal = (l: RadarLife) => l === "INVALIDATED" || l === "COMPLETED";
const keyOf = (r: { sym: BestSym; id: string; session: number }) => `${r.sym}|${r.session}|${r.id}`;
const MISSED = (mins: number) => `missed: no live page pass with a fresh option chain within ${mins} min of it`;

/** When a moment falls due; null = it does not apply (yet). The timed moments count from the first quote. */
function dueAt(r: PaperRow, p: PaperPoint): number | null {
  if (p === "seen") return r.listedAt;
  if (p === "confirmed") return r.confirmedAt;
  if (p === "end") return terminal(r.life) ? r.lifeAt : null;
  const seen = r.caps.seen;
  if (!seen) return null;
  return seen.at + (HORIZON[p] ?? 0) * MIN;
}
const limitMin = (p: PaperPoint) => (HORIZON[p] ? PAPER_WINDOW_MIN : PAPER_LATE_MIN);

function quoteOf(chain: OptionsAnalytics, opt: NonNullable<PaperRow["option"]>, side: Side): Pick<PaperQuote, "bid" | "ask" | "ltp" | "note"> {
  const none = (note: string) => ({ bid: null, ask: null, ltp: null, note });
  if (chain.expiry && chain.expiry !== opt.expiry) return none(`the chain now shows the ${chain.expiry} expiry, not ${opt.expiry}`);
  const row = chain.rows.find((r) => r.strike === opt.strike);
  if (!row) return none("strike no longer in the chain's window");
  const leg = side === "CE" ? row.call : row.put;
  const bid = real(leg?.bid);
  const ask = real(leg?.ask);
  const note = bid === null || ask === null ? "no two-sided quote" : ask < bid ? "crossed quote (ask below bid)" : null;
  return { bid, ask, ltp: real(leg?.ltp), note };
}

/** All moments that can still happen are settled: done. Confirmation counts as settled when it ended unconfirmed. */
function settled(r: PaperRow): boolean {
  if (!terminal(r.life)) return false;
  return PAPER_POINTS.every((p) => !!r.caps[p] || (p === "confirmed" && r.confirmedAt === null));
}

/** Records from a session before `session` (of one market, or all) that are still open: what was not caught then
 *  never will be. Unchanged records keep their identity (the store writes only the changed ones). */
export function closeEarlier(rows: PaperRow[], session: number, sym?: BestSym): PaperRow[] {
  return rows.map((r) => {
    if (r.done || r.session >= session || (sym && r.sym !== sym)) return r;
    const w: PaperRow = { ...r, caps: { ...r.caps }, done: true };
    for (const p of PAPER_POINTS) {
      const due = dueAt(w, p);
      if (!w.caps[p] && due !== null) w.caps[p] = { at: due, fut: null, bid: null, ask: null, ltp: null, quoteAt: null, note: "missed: the session ended first" };
    }
    return w;
  });
}

/** One page pass. Returns the new list, or null when nothing changed (no store write). Unchanged records keep their
 *  identity. */
export function paperStep(rows: PaperRow[], x: PaperInput): PaperRow[] | null {
  // 1. This market's records from an earlier session are closed.
  const base = closeEarlier(rows, x.session, x.sym);
  let changed = base.some((r, i) => r !== rows[i]);
  const out = base.slice();
  const at = new Map(out.map((r, i) => [keyOf(r), i]));
  const edit = (i: number): PaperRow => {
    if (out[i] === base[i]) out[i] = { ...base[i], caps: { ...base[i].caps } };
    changed = true;
    return out[i];
  };
  if (!x.live) return changed ? out : null;
  // A record follows only passes on its own futures contract, so every futures price and level in it is that
  // contract's. Were the page's contract to change during a session, its records wait (a moment not caught is closed
  // as missed at the next session). A contract without a name is not compared.
  const ownFut = (r: PaperRow) => !r.futContract || !x.futContract || sameContract(r.futContract, x.futContract);
  let count = out.filter((r) => r.sym === x.sym && r.session === x.session).length;
  // 2. Follow the radar's list (a rebuild's list is not final, so only live passes).
  const listed = new Set<string>();
  for (const t of x.list) {
    if (t.carried) continue;
    const k = keyOf({ sym: x.sym, id: t.id, session: x.session });
    listed.add(k);
    const i = at.get(k);
    if (i === undefined) {
      if (count >= PAPER_SESSION_MAX) continue;
      count++;
      out.push({ id: t.id, sym: x.sym, side: t.item.side, kind: t.item.kind, firstStatus: t.life, session: x.session, firstSeen: t.firstSeen, listedAt: t.listedAt ?? t.firstSeen, confirmedAt: t.confirmedAt, life: t.life, lifeAt: t.lifeAt, invalidation: t.invalidation, t1: t.t1, t2: t.t2, futContract: x.futContract, option: null, alert: alertOf(t), caps: {}, followed: true, done: false });
      at.set(k, out.length - 1);
      changed = true;
      continue;
    }
    const r = out[i];
    if (r.done || !ownFut(r)) continue;
    if (r.life !== t.life || r.lifeAt !== t.lifeAt || r.confirmedAt !== t.confirmedAt || r.invalidation !== t.invalidation || r.t1 !== t.t1 || r.t2 !== t.t2 || !r.followed)
      Object.assign(edit(i), { life: t.life, lifeAt: t.lifeAt, confirmedAt: t.confirmedAt, invalidation: t.invalidation, t1: t.t1, t2: t.t2, followed: true });
  }
  // 3. Take the moments that are due, from this pass's chain; settle the ones that can no longer be caught.
  const fresh = !!x.chain && !x.chain.error && !!x.chain.rows?.length && x.chainAt !== null && x.now - x.chainAt <= CHAIN_MAX_AGE_MIN * MIN && x.price !== null;
  out.forEach((r, i) => {
    if (r.sym !== x.sym || r.session !== x.session || r.done || !ownFut(r)) return;
    if (!listed.has(keyOf(r)) && r.followed) edit(i).followed = false;
    for (const p of PAPER_POINTS) {
      const w0 = out[i];
      if (w0.caps[p]) continue;
      const due = dueAt(w0, p);
      if (due === null || x.now < due) continue;
      const late = x.now - due;
      if (late > limitMin(p) * MIN) {
        edit(i).caps[p] = { at: due, fut: null, bid: null, ask: null, ltp: null, quoteAt: null, note: MISSED(limitMin(p)) };
        continue;
      }
      if (!fresh) continue; // may still be caught by a later pass inside the window
      const w = edit(i);
      if (!w.option) {
        const pick = pickOption(x.sym, w.side, x.chain, x.chainAt, x.price!, x.now);
        const c = pick.chosen ?? pick.cands[0] ?? null;
        if (c && pick.expiry) w.option = { label: c.label, strike: c.strike, expiry: pick.expiry, usable: !!pick.chosen, why: pick.chosen ? null : (pick.reasons[0] ?? c.reasons[0] ?? "not liquid enough"), fixedAt: x.now, underlying: text(x.chain!.tradingSymbol) };
      }
      const q = w.option ? quoteOf(x.chain!, w.option, w.side) : { bid: null, ask: null, ltp: null, note: "no option in the chain to follow" };
      const lag = late > PAPER_WINDOW_MIN * MIN ? `taken ${Math.round(late / MIN)} min after it` : null;
      w.caps[p] = { at: x.now, fut: x.price, ...q, quoteAt: x.chainAt, note: [lag, q.note].filter(Boolean).join("; ") || null };
    }
    if (settled(out[i])) edit(i).done = true;
  });
  return changed ? out : null;
}

// ---- Export ----

const IST = 5.5 * 3600_000;
export const istStamp = (ms: number | null | undefined) => (typeof ms === "number" && Number.isFinite(ms) ? new Date(ms + IST).toISOString().slice(0, 19).replace("T", " ") : "");
const cell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Paper result of one lot: bought at one moment's ask, sold at a later moment's bid, after brokerage, exchange
 *  fees, CTT, stamp duty, SEBI fees and GST. Null unless both quotes exist and the sale is later. */
export function paperNet(r: PaperRow, buy: PaperPoint, sell: PaperPoint, lot: number, costs: CostModel): number | null {
  const b = r.caps[buy];
  const s = r.caps[sell];
  if (!b || !s || b.ask === null || s.bid === null || !(s.at > b.at)) return null;
  return Math.round(((s.bid - b.ask) * lot - chargesFor(b.ask, s.bid, lot, costs)) * 100) / 100;
}

const SELLS: PaperPoint[] = ["m5", "m15", "m30", "m60", "end"];

/** In words, for every row: whose prices the *_fut columns are. Always the radar's reference future, which is not
 *  necessarily the option's own underlying future; the underlying's price is never recorded. No commas, so the cell
 *  reads the same in any CSV tool. */
export function futPricesOf(r: PaperRow): string {
  const ref = r.futContract ? `${r.futContract} = the radar's reference future` : "the radar's reference future (its name was not recorded)";
  const und = r.option?.underlying ?? null;
  if (!r.option) return `${ref}; no option was fixed so the option's underlying future is unknown`;
  if (!und) return `${ref}; the option's underlying future was not recorded`;
  if (!r.futContract) return `${ref}; the option's underlying future is ${und} and may be a different contract whose price is not recorded`;
  return sameContract(r.futContract, und) ? `${ref}; it IS this option's underlying future` : `${ref}; it is NOT this option's underlying future ${und}; that future's price is not recorded`;
}

export function paperCsv(rows: PaperRow[], lotOf: (sym: BestSym) => number, costs: CostModel): string {
  const head = ["id", "market", "side", "kind", "first_status", "detected_ist", "first_listed_ist", "confirmed_ist", "final_state", "final_ist", "followed_to_end", "futures_contract", "option_underlying_contract", "all_fut_columns_are_prices_of", "option", "strike", "expiry", "option_usable_then", "option_note", "option_fixed_ist", "lot", "trigger", "trigger_fut", "alert_fut", "level_fut", "level_label", "alert_as_of_ist", "invalidation_fut", "t1_fut", "t2_fut"];
  for (const p of PAPER_POINTS) head.push(`${p}_pass_ist`, `${p}_fut`, `${p}_bid`, `${p}_ask`, `${p}_ltp`, `${p}_quote_ist`, `${p}_note`);
  for (const b of ["seen", "confirmed"] as PaperPoint[]) for (const s of SELLS) head.push(`paper_net_rs_buy_${b}_ask_sell_${s}_bid`);
  const lines = [head.join(",")];
  for (const r of [...rows].sort((a, b) => a.firstSeen - b.firstSeen)) {
    const lot = lotOf(r.sym);
    const al = r.alert;
    const v: unknown[] = [r.id, r.sym, r.side, r.kind, r.firstStatus, istStamp(r.firstSeen), istStamp(r.listedAt), istStamp(r.confirmedAt), r.life, terminal(r.life) ? istStamp(r.lifeAt) : "", r.followed ? "yes" : "no (faded from the list)", r.futContract, r.option?.underlying, futPricesOf(r), r.option?.label, r.option?.strike, r.option?.expiry, r.option ? (r.option.usable ? "yes" : "no") : "", r.option?.why, istStamp(r.option?.fixedAt), lot, al?.trigger, al?.triggerFut, al?.alertFut, al?.levelFut, al?.levelLabel, istStamp(al?.asOf), r.invalidation, r.t1, r.t2];
    for (const p of PAPER_POINTS) {
      const q = r.caps[p];
      v.push(istStamp(q?.at), q?.fut, q?.bid, q?.ask, q?.ltp, istStamp(q?.quoteAt), q?.note);
    }
    for (const b of ["seen", "confirmed"] as PaperPoint[]) for (const s of SELLS) v.push(paperNet(r, b, s, lot, costs));
    lines.push(v.map(cell).join(","));
  }
  return lines.join("\n") + "\n";
}
