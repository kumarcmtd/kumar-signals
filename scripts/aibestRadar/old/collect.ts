// FROZEN COPY of frontend/src/utils/aiBestRadar at commit d12a69f (the radar before this fix), kept ONLY so the audit can
// replay the old and the new radar on the same minutes. Not used by the app. Do not edit.
// AI-BEST Radar: turns the existing detections into radar signals and merges those that describe the same move.
// V1 scanner setups and V2 opportunities are taken BEFORE any score gate, option check or risk rule -- the radar
// shows the underlying opportunity; execution questions are answered separately (manual.ts). V1's "far from VWAP"
// extension rule is not used: the radar applies one do-not-chase rule to every setup (1 ATR5 past the trigger, or
// 2 ATR5 past where the move began).

import type { Trend } from "../../../frontend/src/utils/aiBest/frames";
import { candle, closeTime, type FastFrame, type Setup, type SetupId } from "../../../frontend/src/utils/aiBest/kit";
import type { Opp } from "../../../frontend/src/utils/aiBestV2/kit";
import { GROUP_OF, headlineOf, kindLabel, RADAR, STAGE_ORDER, STATUS_RANK, type RadarItem, type RadarKind, type RadarSignal, type RadarSource } from "./kit";
import { strengthOf } from "./strength";

const V1_KIND: Record<SetupId, RadarKind> = { supportReversal: "supportBounce", resistanceRejection: "resistanceRejection", breakout: "rangeBreak", breakdown: "rangeBreak", retest: "retest", vwapReclaim: "vwap", vwapRejection: "vwap", momentum: "momentum", impulse: "news" };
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
    origin: s.level?.price ?? s.confirm,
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

/** Same move: same side and group, and the same level (within 0.3 ATR5) -- or, without levels, the same kind. */
function sameMove(a: RadarSignal, b: RadarSignal, a5: number): boolean {
  if (a.side !== b.side || GROUP_OF[a.kind] !== GROUP_OF[b.kind]) return false;
  const g = GROUP_OF[a.kind];
  if (g === "momentum" || g === "continuation") return true;
  if (g === "catalyst") return a.kind === b.kind;
  if (a.level && b.level) return Math.abs(a.level.price - b.level.price) <= RADAR.mergeAtr5 * a5;
  return !a.level && !b.level && a.kind === b.kind;
}

export function mergeSignals(signals: RadarSignal[], frames: FastFrame[], a5: number, trend15: Trend): RadarItem[] {
  const scored = signals.map((s) => ({ s, st: strengthOf(s, frames.find((f) => f.tf === s.tf), a5, trend15) }));
  scored.sort((p, q) => STAGE_ORDER[q.s.status] - STAGE_ORDER[p.s.status] || q.st.value - p.st.value);
  const groups: (typeof scored)[] = [];
  for (const x of scored) {
    const g = groups.find((gr) => sameMove(gr[0].s, x.s, a5));
    if (g) g.push(x);
    else groups.push([x]);
  }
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
    const item: RadarItem = {
      ...s,
      evidence,
      risks,
      key: `${s.side}|${group}|${s.level ? Math.round(s.level.price / Math.max(1e-9, 0.25 * a5)) : s.kind}`,
      label: kindLabel(s.kind, s.side),
      group,
      sources,
      frames,
      headline: headlineOf(s.status, group, s.side, strong),
      strength,
      parts: st.parts,
      why: [s.trigger, ...evidence.filter((e) => e.ok === true).map((e) => e.label).slice(0, 3), `seen on ${frames.map((t) => `${t}m`).join(" · ")} by ${sources.join(" + ")}`],
    };
    return item;
  });
  return items.sort((p, q) => STATUS_RANK[q.status] - STATUS_RANK[p.status] || q.strength - p.strength || (q.confirmedAt ?? q.detectedAt) - (p.confirmedAt ?? p.detectedAt));
}
