// AI-BEST Radar: turns the existing detections into radar signals and merges those that describe the same move.
// V1 scanner setups and V2 opportunities are taken BEFORE any score gate, option check or risk rule -- the radar
// shows the underlying opportunity; execution questions are answered separately (manual.ts). V1's "far from VWAP"
// extension rule is not used: the radar applies one do-not-chase rule to every setup (1 ATR5 past the trigger, or
// 2 ATR5 past where the move began).

import type { Trend } from "../aiBest/frames";
import { candle, closeTime, type BestSym, type FastFrame, type Setup, type SetupId } from "../aiBest/kit";
import type { Opp } from "../aiBestV2/kit";
import { anchorOf, GROUP_OF, headlineOf, kindLabel, phaseOf, RADAR, STAGE_ORDER, STATUS_RANK, type RadarItem, type RadarKind, type RadarSignal, type RadarSource } from "./kit";
import { isLowEvidence } from "./evidence";
import { strengthOf } from "./strength";

const V1_KIND: Record<SetupId, RadarKind> = { supportReversal: "supportBounce", resistanceRejection: "resistanceRejection", breakout: "rangeBreak", breakdown: "rangeBreak", retest: "retest", vwapReclaim: "vwap", vwapRejection: "vwap", momentum: "momentum", impulse: "news", rapidContinuation: "momentum" };
const GROUP_RISK: Record<string, string> = {
  reversal: "a level can still break on the next push",
  breakout: "a close back inside the range makes it a failed break",
  momentum: "momentum fades fast into the next level",
  continuation: "the last push of a long run can be the end of it",
  catalyst: "headlines and forecasts get revised or priced in",
};

/** Level strength for V1 levels (V1 counts tests; V2 zones carry their own 0-100 strength). */
const v1LevelStrength = (l: NonNullable<Setup["level"]>) => (l.kind === "support" || l.kind === "resistance" ? Math.min(100, 35 + 15 * l.tests) : l.kind === "pdh" || l.kind === "pdl" ? 65 : l.kind === "vwap" ? 50 : 55);

export function fromV1(s: Setup, a5: number, catalystKind: "news" | "weather" | "eia" | null, f?: FastFrame): RadarSignal {
  const d = s.side === "CE" ? 1 : -1;
  const kind: RadarKind = s.id === "impulse" ? (catalystKind ?? "news") : V1_KIND[s.id];
  const status =
    s.triggerAt !== null
      ? d * (s.price - s.confirm) > RADAR.chaseAtr5 * a5 || (s.level !== null && d * (s.price - s.level.price) > RADAR.farAtr5 * a5)
        ? "EXTENDED"
        : "CONFIRMED"
      : s.id === "momentum" || d * (s.price - s.confirm) > 0
        ? "DEVELOPING"
        : "EARLY";
  let body = 0;
  let loc = 0.5;
  let origin = s.level?.price ?? s.confirm;
  if (f && s.id === "momentum" && f.t >= 6) origin = f.s.bars[f.t - 6].c;
  if (f) {
    let k = f.t;
    if (s.triggerAt !== null) for (let j = f.t; j >= Math.max(0, f.t - 3); j--) if (closeTime(f, j) === s.triggerAt) k = j;
    const c = candle(f, k, d);
    body = c.body;
    loc = c.loc;
  }
  return {
    source: "V1",
    kind,
    side: s.side,
    tf: s.tf,
    status,
    detectedAt: s.watchAt ?? s.triggerAt ?? 0,
    confirmedAt: s.triggerAt,
    trigger: s.trigger,
    triggerPrice: s.confirm,
    price: s.price,
    invalidation: s.invalidation,
    origin,
    level: s.level ? { price: s.level.price, label: s.level.label, strength: v1LevelStrength(s.level) } : null,
    evidence: s.evidence,
    risks: [GROUP_RISK[GROUP_OF[kind]]],
    relVol: s.relVol,
    body,
    loc,
  };
}

const V2_DEVELOPING = new Set(["ignition", "sweep", "rejection", "eia"]);

export function fromV2(o: Opp): RadarSignal {
  const d = o.side === "CE" ? 1 : -1;
  const kind: RadarKind =
    o.id === "levelBreak" ? (/previous session/.test(o.level?.label ?? "") ? "prevDayBreak" : "dayExtremeBreak") : o.id === "squeeze" ? "rangeBreak" : o.id === "ignition" ? "momentum" : o.id === "flag" ? "pullback" : o.id === "rejection" ? (o.side === "CE" ? "supportBounce" : "resistanceRejection") : o.id;
  const status = o.stage === "CONFIRMED" ? (o.extended ? "EXTENDED" : "CONFIRMED") : V2_DEVELOPING.has(o.id) || d * (o.price - o.triggerPrice) > 0 ? "DEVELOPING" : "EARLY";
  return { source: "V2", kind, side: o.side, tf: o.tf, status, detectedAt: o.detectedAt, confirmedAt: o.confirmedAt, trigger: o.trigger, triggerPrice: o.triggerPrice, price: o.price, invalidation: o.invalidation, origin: o.origin, level: o.level, evidence: o.evidence, risks: o.risks, relVol: o.relVol, body: o.body, loc: o.loc };
}

const MIN = 60_000;

/** The latest event of a signal: its confirmation, else when it was first seen. */
export const eventAt = (s: RadarSignal) => s.confirmedAt ?? s.detectedAt;

/**
 * Same move -- observations to group into ONE opportunity (e.g. one rally seen on 1m, 3m and 5m, or by V1 and V2):
 * the same side and setup group (and the same catalyst), anchors within 0.5 ATR5 (anchorOf: the level, else where
 * the move began; the trigger for momentum and continuation), triggers within 0.75 ATR5, close in time (their
 * latest events within 30 minutes -- or both still waiting for their trigger), and not a fresh EARLY reading next
 * to one that already ran. Independent rallies, sell-offs, breakouts and reversals fail at least one of these and
 * stay separate. (Before: every momentum / continuation signal of a side merged, and level-less signals merged by
 * type alone, whatever their price or time -- and the most advanced stage won, so a fresh move could sit hidden
 * inside an older EXTENDED one.)
 */
export function sameMove(a: RadarSignal, b: RadarSignal, a5: number): boolean {
  if (a.side !== b.side || GROUP_OF[a.kind] !== GROUP_OF[b.kind]) return false;
  if (GROUP_OF[a.kind] === "catalyst" && a.kind !== b.kind) return false;
  if (Math.abs(anchorOf(a) - anchorOf(b)) > RADAR.mergeAtr5 * a5) return false;
  if (Math.abs(a.triggerPrice - b.triggerPrice) > RADAR.mergeTriggerAtr5 * a5) return false;
  const pending = a.confirmedAt === null && b.confirmedAt === null;
  if (!pending && Math.abs(eventAt(a) - eventAt(b)) > RADAR.mergeMinutes * MIN) return false;
  if ((a.status === "EXTENDED" && b.status === "EARLY") || (b.status === "EXTENDED" && a.status === "EARLY")) return false;
  return true;
}

export function mergeSignals(signals: RadarSignal[], frames: FastFrame[], a5: number, trend15: Trend, sym?: BestSym): RadarItem[] {
  const scored = signals.map((s) => ({ s, st: strengthOf(s, frames.find((f) => f.tf === s.tf), a5, trend15) }));
  scored.sort((p, q) => STAGE_ORDER[q.s.status] - STAGE_ORDER[p.s.status] || q.st.value - p.st.value);
  const groups: (typeof scored)[] = [];
  for (const x of scored) {
    const g = groups.find((gr) => sameMove(gr[0].s, x.s, a5));
    if (g) g.push(x);
    else groups.push([x]);
  }
  const used = new Set<string>();
  const items = groups.map((gr) => {
    const { s, st } = gr[0];
    const sources = [...new Set(gr.map((x) => x.s.source))] as RadarSource[];
    const frames = [...new Set(gr.map((x) => x.s.tf))].sort((a, b) => a - b);
    const evidence = [...new Map(gr.flatMap((x) => x.s.evidence).map((e) => [e.label, e])).values()];
    const risks = [...new Set(gr.flatMap((x) => x.s.risks))];
    const strength = Math.min(100, Math.max(...gr.map((x) => x.st.value)) + 5 * (sources.length - 1) + 3 * (frames.length - 1));
    const okCount = evidence.filter((e) => e.ok === true).length;
    const strong = s.status === "CONFIRMED" && strength >= RADAR.strongMin && gr.some((x) => x.st.volumeOrExpansion) && okCount >= 2;
    const group = GROUP_OF[s.kind];
    const low = isLowEvidence(sym, s.kind, s.status);
    // A key unique within this moment (the lifecycle tracker gives the lasting opportunity ID).
    let key = `${s.side}|${group}|${s.kind}|${Math.round(anchorOf(s) / Math.max(1e-9, 0.1 * a5))}|${Math.floor(s.detectedAt / MIN)}`;
    for (let n = 2; used.has(key); n++) key = `${key.split("#")[0]}#${n}`;
    used.add(key);
    const item: RadarItem = {
      ...s,
      evidence,
      risks,
      key,
      label: kindLabel(s.kind, s.side),
      group,
      sources,
      frames,
      headline: headlineOf(s.status, group, s.side, strong && !low),
      phase: phaseOf(group, s.status, s.side, trend15),
      lowEvidence: low,
      strength,
      parts: st.parts,
      why: [s.trigger, ...evidence.filter((e) => e.ok === true).map((e) => e.label).slice(0, 3), `seen on ${frames.map((t) => `${t}m`).join(" · ")} by ${sources.join(" + ")}`],
    };
    return item;
  });
  return items.sort((p, q) => Number(p.lowEvidence) - Number(q.lowEvidence) || STATUS_RANK[q.status] - STATUS_RANK[p.status] || q.strength - p.strength || (q.confirmedAt ?? q.detectedAt) - (p.confirmedAt ?? p.detectedAt));
}
